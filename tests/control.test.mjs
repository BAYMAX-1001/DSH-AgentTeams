import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
import {Store} from '../plugin/store.js'
import {Flow} from '../plugin/flow.js'
import {normalizeScopes,overlap} from '../plugin/control.js'
import {projectTools} from '../plugin/collab.js'

function gate(){
  const {promise,resolve}=Promise.withResolvers()
  return {open:resolve,wait:signal=>Promise.race([promise,new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))])}
}
async function until(check){
  for(let i=0;i<300;i++){if(check())return;await delay(5)}
  assert.fail('condition not reached')
}
function fixture(t,plan,{approval=false,work,review}={}){
  const dir=mkdtempSync(join(tmpdir(),'dsh-control-'))
  const db=new Store(dir)
  const models=['L','A','B','C','D','E'].map(model=>({provider:'mock',model,efforts:[]}))
  const ids=Object.fromEntries(models.map(({model})=>[model,db.save({kind:'agent',name:model,model,provider:'mock'},models)]))
  const owner=db.save({kind:'team',name:'团队',leader:ids.L,members:Object.values(ids).map(id=>({id}))},models)
  const tasks=plan.map(([member,after=[],writeScopes=[]])=>({member,after,writeScopes,task:'任务'+member}))
  const calls=[]
  const runtime={request:async(task,a,text,pic,signal,key,meta)=>{
    if(text.includes('仅规划，不执行'))return {text:JSON.stringify({tasks})}
    if(text.includes('核对交付依据'))return {text:JSON.stringify(review?.(text,meta)||{decision:'accept',answer:'合格'})}
    const args={task,a,text,signal,key,meta,db}
    calls.push(args)
    const result=await work?.(args)
    return typeof result==='object'?result:{text:result??a.name+'的成果'}
  }}
  const flow=new Flow(db,runtime)
  t.after(async()=>{await flow.close();db.close();rmSync(dir,{recursive:true,force:true})})
  const id=flow.start({owner,text:'协作任务',approval},models)
  const detail=()=>flow.collab.decorate(db.detail(id))
  const done=async()=>{await flow.active.get(id)?.job;return detail()}
  const task=(n,d=detail())=>d.stages.find(s=>s.todo==='任务'+n)
  const cmd=(name,d=detail())=>({id,run:d.run,round:d.collab.round,revision:d.collab.revision,...(name?{slot:task(name,d).slot,agent:task(name,d).agent}:{})})
  const update=(name,op,options={})=>flow.collab.control({...cmd(name),op,...options})
  const approve=async()=>{const d=detail();flow.approve(id,d.run,d.waiting.slot,true);return done()}
  return {db,ids,flow,id,detail,done,task,cmd,update,approve,calls}
}

test('write scopes normalize Windows directory boundaries without treating adjacent names as aliases',()=>{
  assert.deepEqual(normalizeScopes(['./Shared\\资料//./','shared/资料','中文 名称.md']),['Shared/资料','中文 名称.md'])
  const matches=(x,y)=>overlap({writeScopes:normalizeScopes([x])},{writeScopes:normalizeScopes([y])})
  assert.ok(matches('Shared','shared/abc.md'))
  assert.ok(matches('Shared/ABC.md','shared/abc.md'))
  assert.ok(matches('shared/abc.md','.'))
  assert.equal(matches('shared/src','shared/src2'),undefined)
  for(const path of ['../a','a/../x','C:out','C:\\work','/var/file','\\\\host\\name','src/*','file.txt:meta','AUX.in','x\ny','x. /y','','x'.repeat(301)]){
    assert.throws(()=>normalizeScopes([path]),path)
  }
  assert.throws(()=>normalizeScopes(Array(17).fill('x')))
  assert.throws(()=>normalizeScopes('src'))
})

test('a plan edit invalidates old approvals, preserves task identity and reworks only downstream slots',async t=>{
  const {id,flow,ids,task,detail,cmd,update,approve,done,calls,db}=fixture(t,[['A'],['B',['A']],['C',['B']],['D']],{approval:true})
  const first=await done()
  const initial=cmd('A')
  assert.equal(first.waiting.slot,'plan')
  assert.equal(task('A').claimed,true)
  assert.ok(!task('A').candidates.includes(ids.L))
  for(const args of [{revision:undefined},{round:0},{run:'old'},{target:ids.L},{target:'unknown'},{target:ids.A}]){
    assert.throws(()=>flow.collab.control({...initial,op:'assign',target:ids.B,...args}))
  }
  update('A','assign',{target:ids.B})
  assert.equal(task('A').slot,initial.slot)
  assert.equal(task('A').agent,ids.B)
  assert.equal(task('A').model,'B')
  assert.equal(task('B').agent,ids.A)
  assert.deepEqual(task('B').after,['B'])
  assert.deepEqual(task('C').after,['A'])
  assert.equal(task('D').revision,1)
  assert.equal(task('C').revision,2)
  assert.match(detail().waiting.details,/B · 任务A/)
  assert.throws(()=>flow.approve(id,first.run,'plan',true),/过期/)
  assert.throws(()=>flow.collab.control({...initial,op:'release'}),/刷新/)
  update('B','release')
  assert.equal(task('B').claimed,false)
  assert.deepEqual(new Set(task('B').candidates),new Set([ids.A,ids.E]))
  assert.throws(()=>update('B','claim',{target:ids.B}))
  update('B','claim',{target:ids.E})
  assert.deepEqual(task('C').after,['E'])
  const prev=detail().waiting.slot
  update('B','scopes',{writeScopes:['shared\\文件.md']})
  assert.notEqual(detail().waiting.slot,prev)
  assert.match(detail().waiting.details,/shared\/文件.md/)
  assert.throws(()=>update('C','scopes',{writeScopes:['../x']}))
  assert.equal((await approve()).waiting.slot,'final')
  assert.equal((await approve()).status,'done')
  assert.ok(!calls.some(c=>c.a.name==='A'))
  assert.match(calls.find(c=>c.a.name==='E').text,/B：B的成果/)
  assert.match(calls.find(c=>c.a.name==='C').text,/E：E的成果/)
  assert.throws(()=>flow.collab.rework({...cmd('B'),revision:initial.revision,text:'旧操作'}),/刷新/)
  const redo=cmd('B')
  flow.collab.rework({...redo,text:'核实数据'})
  assert.equal((await done()).waiting.slot,'plan-2')
  assert.equal(task('B').slot,redo.slot)
  assert.notEqual(task('B').stageSlot,redo.slot)
  assert.equal(task('C').version,2)
  assert.equal(task('A').version,1)
  assert.equal(task('D').version,1)
  update('B','assign',{target:ids.A})
  assert.equal((await approve()).waiting.slot,'final-2')
  assert.equal((await approve()).status,'done')
  assert.equal(calls.filter(c=>c.a.name==='D').length,1)
  assert.match(calls.filter(c=>c.a.name==='C').at(-1).text,/A：A的成果/)
  assert.equal(db.get('SELECT agent FROM stages WHERE run=? AND slot=?',redo.run,redo.slot).agent,ids.E)
  assert.equal(db.get('SELECT agent FROM stages WHERE run=? AND slot=?',redo.run,task('B').stageSlot).agent,ids.A)
})

test('overlapping writes queue while independent tasks and their dependants progress',async t=>{
  const hold=gate()
  const {calls,task,update,done}=fixture(t,[['A',[],['shared/src']],['B',[],['SHARED\\src\\index.js']],['C',[],['shared/src2']],['D',['C']]],{
    work:async({a,signal})=>{if(a.name==='A')await hold.wait(signal)}
  })
  await until(()=>calls.some(c=>c.a.name==='D'))
  assert.deepEqual(calls.map(c=>c.a.name),['A','C','D'])
  assert.equal(task('B').state,'pending')
  assert.match(task('B').conflicts[0],/A · SHARED\/src\/index.js/)
  assert.throws(()=>update('A','release'))
  assert.throws(()=>update('B','assign',{target:task('A').agent}))
  hold.open()
  assert.equal((await done()).status,'done')
  assert.deepEqual(calls.map(c=>c.a.name),['A','C','D','B'])
})

test('user mail keeps the actual assignee, rejects stale changes, and retries once per request',async t=>{
  const hold=gate()
  const {ids,flow,task,cmd,update,done,calls,db,detail}=fixture(t,[['A'],['B',['A']],['C',['B']]],{
    work:async({a,text,signal})=>{if(a.name==='A')await hold.wait(signal);if(text.includes('补充说明'))return '修订成功'}
  })
  await until(()=>calls.length===1)
  const old=cmd('B')
  update('B','release')
  assert.throws(()=>flow.collab.direct({...cmd('B'),text:'给未认领者'}))
  assert.throws(()=>flow.collab.hold({...old,paused:true}),/刷新/)
  update('B','claim',{target:ids.E})
  assert.throws(()=>flow.collab.direct({...old,text:'发旧消息'}),/刷新/)
  const send={...cmd('B'),text:'补充说明',requestId:'test-request-1'}
  const mail=flow.collab.direct(send)
  assert.equal(typeof mail,'string')
  assert.equal(flow.collab.direct(send),mail)
  assert.throws(()=>flow.collab.direct({...send,text:'重复键不同内容'}),/不一致/)
  assert.throws(()=>flow.collab.direct({...send,requestId:'other'}),/刷新/)
  assert.equal(task('B').canAssign,false)
  assert.throws(()=>update('B','assign',{target:ids.D}))
  assert.ok(!task('C').candidates.includes(ids.E))
  assert.equal(db.get('SELECT count(*) n FROM project_mail').n,1)
  assert.equal(db.get('SELECT dst FROM project_mail').dst,ids.E)
  hold.open()
  assert.equal((await done()).status,'done')
  assert.equal(detail().messages.find(m=>m.mailId===mail).to,'E')
  assert.equal(db.get('SELECT state FROM project_mail').state,'done')
  assert.match(calls.find(c=>c.a.name==='C').text,/E：修订成功/)
  assert.equal(flow.collab.direct(send),mail)
})

test('a running peer cannot send a stale prompt to the new owner of a different task',async t=>{
  const hold=gate()
  let send
  const {ids,update,done,db}=fixture(t,[['A'],['B',['A']],['C',['A']]],{
    work:async({task,a,key,meta,signal,db})=>{
      if(a.name!=='A')return
      const session={id:'isolated-A'}
      db.sql('INSERT INTO links VALUES(?,?,?)',task.id,a.id,session.id)
      const agent={session,ctx:{tools:{register(tool){
        if(tool.name==='team_send')send=()=>tool.execute({member:'B',text:'旧分工问题'},{agent,callId:'test-peer'})
        return ()=>{}
      }}}}
      const dispose=projectTools(db,agent,task,a,key,meta,signal)
      try{await hold.wait(signal)}finally{dispose()}
    }
  })
  await until(()=>send)
  update('B','assign',{target:ids.C})
  await assert.rejects(send(),/分工已变更/)
  assert.equal(db.get('SELECT count(*) n FROM project_mail').n,0)
  hold.open()
  assert.equal((await done()).status,'done')
})

test('legacy projects recover unclaimed work and preserve finished steps across restart',async t=>{
  const {id,flow,db,ids,task,update,done,detail,calls}=fixture(t,[['A'],['B',['A']]],{approval:true})
  const {run}=await done()
  const old=JSON.parse(db.get('SELECT nodes FROM projects WHERE run=?',run).nodes)
    .map(({slot,depends,revision,claimed,writeScopes,...node})=>node)
  db.sql('UPDATE projects SET nodes=? WHERE run=?',JSON.stringify(old),run)
  assert.equal(task('B').revision,1)
  update('B','release')
  flow.approve(id,run,detail().waiting.slot,true)
  await until(()=>task('A').state==='done')
  assert.equal(task('B').state,'pending')
  await flow.close()
  const next=new Flow(db,flow.runtime)
  try{
    await next.recover()
    const view=()=>next.collab.decorate(db.detail(id))
    const d=view()
    assert.equal(task('B',d).claimed,false)
    next.collab.control({id,run,slot:task('B',d).slot,revision:d.collab.revision,round:1,op:'claim',target:ids.D})
    await next.active.get(id).job
    assert.equal(view().waiting.slot,'final')
    next.approve(id,run,'final',true)
    await next.active.get(id).job
    assert.equal(view().status,'done')
    assert.deepEqual(calls.map(c=>c.a.name),['A','D'])
  }finally{await next.close()}
})

test('the same request id can be reused in a fresh round and a verified inline delivery is not applied twice',async t=>{
  const hold=[gate(),gate()]
  const mail=[]
  const {flow,cmd,db,done,calls}=fixture(t,[['A'],['B',['A']]],{
    work:async({a,meta,signal})=>{
      if(a.name!=='A')return
      const index=meta.round-1
      await hold[index].wait(signal)
      return {text:'已整合第'+meta.round+'轮',applied:[mail[index]]}
    },
    review:(_,meta)=>meta.round===1?{decision:'revise',member:'A',answer:'核实'}:undefined
  })
  for(let index=0;index<2;index++){
    const current=()=>calls.find(c=>c.a.name==='A'&&c.meta.round===index+1)
    await until(current)
    const send={...cmd('A'),requestId:'same',text:'补充说明'}
    mail.push(flow.collab.direct(send))
    db.sql("INSERT INTO live_mail VALUES(?,?,?,'accepted')",mail[index],current().key,'fake-session')
    assert.equal(flow.collab.direct(send),mail[index])
    hold[index].open()
  }
  assert.equal((await done()).status,'done')
  assert.notEqual(mail[0],mail[1])
  assert.equal(db.get("SELECT count(*) n FROM project_mail WHERE state='done'").n,2)
  assert.deepEqual(calls.map(c=>c.a.name),['A','B','A','B'])
  assert.match(calls.at(-1).text,/已整合第2轮/)
})

test('an edited scope wakes blocked work, and no released task can claim an occupied or disabled role',async t=>{
  const hold=gate()
  const {db,flow,ids,update,task,calls,done}=fixture(t,[['A',[],['shared/图.md']],['B',[],['Shared\\图.md']],['C',['B']]],{
    work:async({a,signal})=>{if(a.name==='A')await hold.wait(signal)}
  })
  await until(()=>calls.length===1)
  update('C','release')
  db.sql("UPDATE profiles SET data=json_set(data,'$.enabled',0) WHERE id=?",ids.E)
  assert.deepEqual(task('C').candidates.sort(),[ids.C,ids.D].sort())
  assert.throws(()=>update('C','claim',{target:ids.E}))
  update('B','scopes',{writeScopes:['shared/说明.md']})
  await until(()=>task('B').state==='done')
  assert.equal(task('A').state,'running')
  assert.equal(task('B').conflicts.length,0)
  update('C','claim')
  await until(()=>task('C').state==='done')
  hold.open()
  assert.equal((await done()).status,'done')
  assert.equal(flow.active.size,0)
})

test('a directed revision of completed work cannot collide with a running writer',async t=>{
  const hold=gate()
  const {flow,cmd,task,calls,done}=fixture(t,[['A',[],['shared/chart']],['B',[],['SHARED/chart/x.svg']]],{
    work:async({a,signal})=>{if(a.name==='B')await hold.wait(signal)}
  })
  await until(()=>task('B')?.state==='running')
  assert.equal(task('A').state,'done')
  assert.deepEqual(task('B').conflicts,[])
  flow.collab.direct({...cmd('A'),text:'调整图例'})
  assert.match(task('B').conflicts[0],/A · SHARED\/chart\/x.svg/)
  await delay(5)
  assert.equal(calls.length,2)
  hold.open()
  assert.equal((await done()).status,'done')
  assert.deepEqual(calls.map(c=>c.a.name),['A','B','A'])
})

test('recovery checks an unfinished writer before starting an earlier pending task with the same scope',async t=>{
  const hold=gate()
  const {db,flow,id,detail,done,task,update,calls}=fixture(t,[['A',[],['shared/chart']],['B',[],['shared/chart/y.svg']]],{
    approval:true,work:async({a,signal})=>{if(a.name==='B')await hold.wait(signal)}
  })
  const {run}=await done()
  update('A','release')
  flow.approve(id,run,detail().waiting.slot,true)
  await until(()=>task('B').state==='running')
  update('A','claim')
  await flow.close()
  assert.equal(detail().status,'recovering')
  assert.equal(task('A').state,'pending')
  assert.equal(task('B').state,'running')
  const next=new Flow(db,flow.runtime)
  try{
    await next.recover()
    await until(()=>calls.length===2)
    assert.equal(calls.at(-1).a.name,'B')
    assert.equal(calls[0].key,calls[1].key)
    hold.open()
    await next.active.get(id).job
    assert.equal(detail().waiting.slot,'final')
    assert.deepEqual(calls.map(c=>c.a.name),['B','B','A'])
  }finally{await next.close()}
})
