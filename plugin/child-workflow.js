import {createHash} from 'node:crypto'
import {need,field,route} from './store.js'
import {gate,veto,signature} from './policy.js'
import {taskOperations} from './operation-scope.js'

// Leaf sessions run on the regular team runtime, never on an activation
// slot held by the waiting plan. No queue, timers or DB scan at startup.
const schedulers=new WeakMap()
const expired='父分工、成员或授权已变化，不能继续派发子任务。'
const unknown='原子任务没有已核实的成功交付，请在任务面板核对原记录和文件。不会自动重派。'
const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
function scheduler(group){
  let queue=schedulers.get(group)
  if(queue)return queue
  const waiting=new Set(),slots=new Map(),jobs=new Map()
  let running=0
  function drain(){
    for(const item of waiting){
      if(running>=12)break
      const {owner,signal,resolve,reject,run}=item
      const count=slots.get(owner)||0
      if(count>=3)continue
      waiting.delete(item)
      signal.removeEventListener('abort',item.cancel)
      running++
      slots.set(owner,count+1)
      Promise.resolve().then(run).then(resolve,reject).finally(()=>{
        running--
        const count=slots.get(owner)-1
        if(count)slots.set(owner,count)
        else slots.delete(owner)
        drain()
      })
    }
  }
  queue=(owner,request,signal,run,recorded)=>{
    signal.throwIfAborted()
    const existing=jobs.get(request)
    if(existing){
      // Detaching a second caller never cancels the original submission.
      const waiter=Promise.withResolvers()
      const cancel=()=>waiter.reject(signal.reason)
      signal.addEventListener('abort',cancel,{once:true})
      existing.then(waiter.resolve,waiter.reject)
      return waiter.promise.finally(()=>signal.removeEventListener('abort',cancel))
    }
    // A recorded submission may only read its original delivery or fail
    // closed. An active job above still owns the only in-flight result.
    if(recorded)return run()
    const item={...Promise.withResolvers(),owner,signal,run}
    item.cancel=()=>{
      if(waiting.delete(item))item.reject(signal.reason)
    }
    signal.addEventListener('abort',item.cancel,{once:true})
    const done=item.promise.finally(()=>jobs.delete(request))
    jobs.set(request,done)
    waiting.add(item)
    drain()
    return done
  }
  schedulers.set(group,queue)
  return queue
}

function eligible(group,agent,branch,signal){
  signal.throwIfAborted()
  const now=group.scope(agent,branch)
  const {sid,parent,anchor,actor,snap}=now
  const row=group.control.row(sid,parent)
  need(row&&!row.parent,'团队委派最多两级。请直接交付，其他分工交给负责人。')
  need(!group.room.closing&&!group.room.flow.closing&&row.member===actor.id&&parent===branch.task.run&&
    actor.id!==snap.leader&&snap.leader===branch.task.snap.leader&&
    !/^\["(?:automation|verify-only|remaining-only|self-check|leader-review|user-repair)",/.test(row.command)&&
    !group.review.spec(parent)?.cycle&&!veto(actor,'workflow',{})&&!veto(actor,'group_mention',{}),expired)
  const leader=snap.agents.find(m=>m.id===snap.leader)
  need(actor.allowDelegate!==false,'本成员未开启工作流委派，请把依赖交给负责人。')
  need(!veto(leader,'team_dispatch',{}),'负责人未获委派授权，请交给负责人核对。')
  group.control.assertDispatch(sid,anchor,parent)
  group.validateExecution(branch.task,actor)
  return now
}

function available(scope,original,id){
  const m=scope.snap.agents.find(a=>a.id===id),old=original.agents.find(a=>a.id===id)
  return m?.enabled&&old?.enabled&&m.revision===old.revision&&
    signature(scope.snap,m)===signature(original,old)&&m
}

// The parent run (not a tool-call ID or the guest's step ID) is the durable
// operation boundary. A lost receipt never authorizes an automatic replay.
export async function submitChildren(group,agent,branch,requests,signal){
  return (await submitChildBatch(group,agent,branch,requests,signal)).receipts
}

export async function submitChildBatch(group,agent,branch,requests,signal){
  signal=AbortSignal.any([branch.signal,signal].filter(Boolean))
  const initial=eligible(group,agent,branch,signal)
  const {sid,anchor,actor,parent,binding,snap}=initial
  const {db,room}=group
  const owner=JSON.stringify([sid,binding,actor.id])
  need(Array.isArray(requests)&&requests.length>0&&requests.length<=16,'一个父分工最多安排 16 项子任务。')
  const catalog=await room.runtime.catalog()
  const validate=()=>{
    const live=eligible(group,agent,branch,signal)
    need(live.sid===sid&&live.anchor===anchor&&live.parent===parent&&live.binding===binding&&
      live.snap.id===snap.id&&live.actor.id===actor.id&&live.snap.leader===snap.leader&&
      available(live,branch.task.snap,actor.id)&&available(live,branch.task.snap,snap.leader),expired)
    return live
  }
  const verify=(scope,item)=>{
    const {member,text}=item
    const current=available(scope,branch.task.snap,member.id)
    need(current&&current.name===member.name&&current.revision===member.revision&&!gate(db,scope.snap,current),expired)
    const model=route(current,catalog)
    need(!current.vision||model.image,expired)
    const node={member:current.id,task:text}
    need(!taskOperations(node).length,'子任务不能执行需要单独授权的操作，请交给负责人统一安排。')
    group.instructions.assert(group.instructions.list(sid,anchor,binding),current.id,node)
  }
  const scope=validate()
  const items=requests.map(entry=>{
    const names=snap.agents.filter(m=>m.name===entry.member)
    const member=names[0],text=field(entry.task,4000)
    need(names.length===1&&member.id!==snap.leader,'请指定唯一的固定成员，不能委派给负责人。')
    const hash=digest([member.id,text])
    const request=JSON.stringify(['group',anchor,parent,actor.id,'workflow-child',hash])
    const item={member,text,hash,request}
    verify(scope,item)
    return item
  })
  const prior=item=>db.get('SELECT thread,run,member,fingerprint FROM team_session_runs WHERE session=? AND request=?',sid,item.request)
  const count=()=>db.get('SELECT count(*) n FROM group_jobs WHERE session=? AND parent=?',sid,parent).n
  for(const item of items)item.saved=prior(item)
  need(count()+new Set(items.filter(t=>!t.saved).map(t=>t.request)).size<=16,'一个父分工最多安排 16 项子任务。')
  let agentsStarted=0
  const run=async item=>{
    verify(validate(),item)
    const {member,text,request,hash}=item
    // A new submission may have waited in the queue. Recheck it on admission.
    const saved=item.saved??prior(item)
    if(!saved)need(count()<16,'一个父分工最多安排 16 项子任务。')
    else need(saved.member===member.id&&saved.fingerprint===hash,unknown)
    const thread=saved?saved.thread:room.flow.start({owner:snap.id,target:member.id,targetName:member.name,text},catalog,null,{
      parentSession:sid,groupTarget:true,onBegin:task=>{
        room.sessions.record(task,sid,'group',member.id,request,hash,{anchor,text,workflowParent:parent})
        db.sql('INSERT INTO group_jobs VALUES(?,?,?,?,?,?)',task.run,sid,anchor,parent,actor.id,
          JSON.stringify([snap.leader,actor.id,member.id]))
      }
    })
    if(!saved){
      agentsStarted++
      await waitForChild(room.flow,thread,signal,()=>verify(validate(),item))
    }
    verify(validate(),item)
    const d=db.detail(thread)
    const receipt=group.control.summary(sid,d.run)
    const reply=d.messages.findLast(m=>m.run===d.run&&m.kind==='reply'&&m.agentId===member.id)
    need((!saved||saved.run===d.run)&&d.status==='done'&&receipt?.state==='done'&&receipt.accepted&&
      !!reply?.text?.trim()&&!db.get("SELECT 1 FROM group_marks WHERE session=? AND item=?",sid,'m:'+reply.seq),
      d.status==='approval'?'子任务等待用户审批，请在任务面板核对，勿重复派单。':unknown)
    return reply.text
  }
  const enqueue=scheduler(group)
  const outcomes=await Promise.allSettled(items.map(item=>enqueue(owner,item.request,signal,()=>run(item),!!item.saved)))
  signal.throwIfAborted()
  const failure=outcomes.find(r=>r.status==='rejected')
  if(failure)throw failure.reason
  return {agentsStarted,receipts:requests.map((r,i)=>({...r,result:outcomes[i].value}))}
}

// A DSH approval ends the current execution job. Await the decision, then
// follow the resumed job under the same parent signal and concurrency slot.
async function waitForChild(flow,thread,signal,validate){
  const {run}=flow.db.get('SELECT run FROM threads WHERE id=?',thread)
  let waiting
  const stop=()=>{
    flow.active.get(thread)?.controller.abort('parent')
    waiting?.resolve()
  }
  signal.addEventListener('abort',stop,{once:true})
  try{
    for(;;){
      if(signal.aborted)stop()
      await flow.active.get(thread)?.job
      if(signal.aborted){
        flow.expireChildApproval(thread,run)
        signal.throwIfAborted()
      }
      if(!flow.db.get("SELECT 1 FROM threads WHERE id=? AND run=? AND status='approval'",thread,run))return
      waiting=Promise.withResolvers()
      flow.childApprovals??=new Map()
      flow.childApprovals.set(run,{validate,wake:waiting.resolve})
      try{await waiting.promise}finally{flow.childApprovals.delete(run)}
      waiting=undefined
    }
  }finally{signal.removeEventListener('abort',stop)}
}
