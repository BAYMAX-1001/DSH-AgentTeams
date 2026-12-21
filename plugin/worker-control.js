import {audit,gate,veto} from './policy.js'
import {field,need} from './store.js'
import {bumpWindow,normalizeScopes,pending,project,refreshAssignments,saveNodes,stageKey} from './control.js'

const changed='任务进度已变更，请刷新后重试'

// Record the stop before notifying the runtime. The task and every in-flight
// answer that depends on it stay reserved until their own requests have exited.
export function requestStop(db,d,p,n,running){
  const key=stageKey(n)
  const current=running.get(n.id)
  need(current?.slot===key&&!current.controller.signal.aborted,changed)
  const slots=new Set([key])
  for(const m of db.all("SELECT id FROM project_mail WHERE run=? AND round=? AND (src=? OR dst=?) AND state IN ('queued','answered')",
    p.run,p.round,n.id,n.id)){
    db.sql("UPDATE project_mail SET state='cancelled',answer=NULL WHERE id=?",m.id)
    slots.add('answer-'+m.id)
    slots.add('apply-'+m.id)
  }
  const draining=[]
  for(const slot of slots){
    const result=db.sql("UPDATE stages SET state='stopping',ts=? WHERE run=? AND slot=? AND state='running'",Date.now(),p.run,slot)
    if(slot===key)need(result.changes,changed)
    if(result.changes)draining.push(slot)
  }
  n.workerState='stopping'
  n.draining=draining
  n.held=false
  n.revision++
  saveNodes(db,p)
  return [...running.values()].filter(entry=>slots.has(entry.slot))
}

// The stage request and its side-session link are both sealed off. Retire
// the link only after the DSH turn has drained, so usage still gets billed.
// A future retry then starts in a clean branch without stale steered inputs.
export function finishStops(db,id,run,running){
  db.tx(()=>{
    const p=project(db,run)
    if(!p)return
    const busy=new Set([...running.values()].map(e=>e.slot))
    let changed=false
    for(const n of p.nodes){
      if(n.workerState!=='stopping')continue
      const slots=n.draining||[stageKey(n)]
      if(slots.some(slot=>busy.has(slot)))continue
      for(const slot of slots){
        const row=db.get("SELECT s.agent,s.request,l.session FROM stages s LEFT JOIN links l ON l.thread=? AND l.agent=s.agent "+
          "WHERE s.run=? AND s.slot=? AND s.state='stopping'",id,run,slot)
        need(row,'无法核对已停止的执行，请检查原会话')
        const main=slot===stageKey(n)
        const state=main?'stopped':'cancelled'
        db.sql('UPDATE stages SET state=?,ts=? WHERE run=? AND slot=?',state,Date.now(),run,slot)
        db.sql('UPDATE work_times SET ended=?,error=? WHERE run=? AND slot=? AND request=?',
          Date.now(),main?'用户已停止此成员':'相关成员已停止，消息处理已取消',run,slot,row.request)
        if(row.session){
          db.sql('DELETE FROM links WHERE thread=? AND agent=? AND session=?',id,row.agent,row.session)
          audit(db,id,'调度器','结束成员分支',row.session)
        }
      }
      n.workerState='stopped'
      delete n.draining
      n.revision++
      changed=true
      db.log(id,{run,kind:'notice',text:n.name+' 已停止，可重试或改派。已写入的文件仍保留。'})
      audit(db,id,'调度器','成员已停止',n.name)
    }
    if(changed){
      saveNodes(db,p)
      db.sql('UPDATE threads SET updated=? WHERE id=? AND run=?',Date.now(),id,run)
    }
  })
}

function memberAllowed(db,snap,live,a){
  need(live.leader===snap.leader&&a&&a.id!==snap.leader&&live.agents.some(m=>m.id===a.id),'负责人或成员授权已改变，请核对原任务')
  const why=gate(db,snap,a)
  need(!why,why)
}

export function restartWorker(db,d,p,n,row,cmd){
  const retry=cmd.op==='retry'
  need(retry?row.canRetry&&cmd.target==null:cmd.op==='assign'&&row.canReassign&&row.workerCandidates.includes(cmd.target),
    '原执行尚未退出或接手成员不可用，请刷新后重试')
  const snap=d.snapshot,live=db.snapshot(snap.id)
  const a=snap.agents.find(a=>a.id===(retry?n.id:cmd.target))
  memberAllowed(db,snap,live,a)
  if(n.addedRound)appendAllowed(db,snap,live)
  const before=n.name
  Object.assign(n,{id:a.id,name:a.name,version:n.version+1,round:p.round,held:false,restarted:true})
  delete n.workerState
  pending(db,p,snap)
  refreshAssignments(db,d,p,new Set([n]))
  if(p.approval||live.approval)db.sql('UPDATE projects SET approval=1,planRevision=planRevision+1 WHERE run=?',p.run)
  saveNodes(db,p)
  return (retry?'重试 '+before:before+' 的任务改派给 '+a.name)+' · '+n.todo.slice(0,150)
}

const MAX_ADDITIONS=2,MAX_STEPS=3,MAX_TOTAL=25
function appendAllowed(db,snap,live){
  const lead=snap.agents.find(a=>a.id===snap.leader)
  need(live.leader===snap.leader,'负责人已变更，禁止追加任务')
  const why=veto(lead,'team_dispatch_batch',{})||veto(live.agents.find(a=>a.id===live.leader),'team_dispatch_batch',{})||gate(db,snap,lead)
  need(!why,why)
}
export function validateDispatch(db,snap,n){
  if(!n.restarted&&!n.addedRound)return
  const live=db.snapshot(snap.id)
  if(n.addedRound)appendAllowed(db,snap,live)
  memberAllowed(db,snap,live,snap.agents.find(a=>a.id===n.id))
}
const additions=p=>new Set(p.nodes.map(n=>n.addedRound).filter(Boolean)).size
export function appendPrompt(db,snap,p){
  const leader=snap.agents.find(a=>a.id===snap.leader)
  if(additions(p)>=MAX_ADDITIONS||p.nodes.length>=MAX_TOTAL||veto(leader,'team_dispatch_batch',{}))return ''
  const live=db.snapshot(snap.id)
  if(live.leader!==snap.leader||veto(live.agents.find(a=>a.id===live.leader),'team_dispatch_batch',{}))return ''
  const members=snap.agents.filter(a=>a.id!==snap.leader&&live.agents.some(m=>m.id===a.id&&m.enabled)).map(a=>a.name)
  if(!members.length)return ''
  return '确需补充新步骤时可返回 {"decision":"append","answer":"追加原因","tasks":[{"member":"成员名","task":"新步骤","after":[],"writeScopes":[]}]}。'+
    '最多追加 '+(MAX_ADDITIONS-additions(p))+' 轮，本轮最多 '+Math.min(MAX_STEPS,MAX_TOTAL-p.nodes.length,members.length)+' 步。保留已完成成果，不得重复旧任务。'+
    '每人本轮最多一次，after 只能引用本轮前序成员或未参与本轮的历史成员，按名字取最近交付。仅限原名单执行成员 '+JSON.stringify(members)+'。'
}

// Every append is a new, bounded plan. Freeze previous slots for evidence and
// resolve dependency names once, before any later reassignment can change them.
export function appendPlan(db,d,p,tasks,reason){
  const snap=d.snapshot,live=db.snapshot(snap.id)
  appendAllowed(db,snap,live)
  need(additions(p)<MAX_ADDITIONS,'已达到追加轮数上限')
  need(Array.isArray(tasks)&&tasks.length&&tasks.length<=MAX_STEPS&&p.nodes.length+tasks.length<=MAX_TOTAL,'追加步骤数量无效或超出上限')
  const names=new Set(tasks.map(t=>t?.member))
  need(names.size===tasks.length,'追加分工不能重复派给同一成员')
  const available=new Map(p.nodes.filter(n=>!names.has(n.name)).map(n=>[n.name,n.slot]))
  const round=p.round+1
  const nodes=tasks.map((t,i)=>{
    const a=snap.agents.find(a=>a.name===t?.member)
    memberAllowed(db,snap,live,a)
    const after=t.after??[]
    need(Array.isArray(after)&&new Set(after).size===after.length&&after.every(name=>available.has(name)),
      '追加分工依赖不存在、重复或顺序错误')
    const slot='append-'+round+'-'+(i+1)+'-执行任务-1'
    const todo=field(t.task,4000)
    need(!p.nodes.some(n=>n.name===a.name&&n.todo===todo),'追加步骤不能重复原任务')
    const depends=after.map(name=>available.get(name))
    available.set(a.name,slot)
    return {id:a.id,name:a.name,todo,after,depends,slot,round,version:1,revision:1,addedRound:round,appendReason:reason,
      claimed:true,held:false,writeScopes:normalizeScopes(t.writeScopes??[])}
  })
  for(const n of p.nodes)n.archived=true
  p.nodes.push(...nodes)
  p.round=round
  bumpWindow(db,d)
  db.sql("UPDATE projects SET round=?,paused=0,phase='plan',planRevision=1,approval=? WHERE run=?",round,Number(!!(p.approval||live.approval)),p.run)
  saveNodes(db,p)
  pending(db,p,snap)
  const text='第 '+round+' 轮 · 追加 '+nodes.length+' 个步骤，已完成的工作保留。'+reason
  db.log(d.id,{run:p.run,kind:'notice',text})
  audit(db,d.id,'负责人','追加步骤',text)
}
