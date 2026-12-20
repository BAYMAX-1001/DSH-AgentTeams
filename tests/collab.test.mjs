import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
import {Store} from '../plugin/store.js'
import {Flow} from '../plugin/flow.js'
import {projectTools} from '../plugin/collab.js'
import {veto} from '../plugin/policy.js'

const models=[{provider:'test',model:'local',efforts:[]}]
const accepted=JSON.stringify({decision:'accept',answer:'合并完成'})
function setup(t,work,request=async(_task,a)=>a.name+'交付'){
  const dir=mkdtempSync(join(tmpdir(),'dsh-project-'))
  const db=new Store(dir)
  const agent=name=>db.save({kind:'agent',name,provider:'test',model:'local'},models)
  const lead=agent('总监')
  const members=Object.fromEntries(Object.keys(work).map(n=>[n,agent(n)]))
  const team=db.save({kind:'team',name:'团队',leader:lead,members:[lead,...Object.values(members)].map(id=>({id}))},models)
  const tasks=Object.entries(work).map(([member,after])=>({member,task:'工作'+member,after}))
  const calls=[]
  const runtime={request:async(task,a,text,pic,signal,key,meta)=>{
    calls.push({name:a.name,text,meta})
    if(text.includes('仅规划，不执行'))return {text:JSON.stringify({tasks})}
    if(text.includes('核对交付依据'))return {text:accepted}
    return {text:await request(task,a,text,signal,key,meta,db)}
  }}
  const flow=new Flow(db,runtime)
  t.after(async()=>{await flow.close();db.close();rmSync(dir,{recursive:true,force:true})})
  const detail=id=>flow.collab.decorate(db.detail(id))
  const done=async id=>{await flow.active.get(id)?.job;return detail(id)}
  const start=(p={})=>flow.start({owner:team,text:'测试协作',...p},models)
  return {db,members,lead,flow,detail,done,start,calls}
}
async function until(check){
  for(let i=0;i<200;i++){if(check())return;await delay(5)}
  assert.fail('condition not reached')
}
function barrier(){
  const {promise,resolve}=Promise.withResolvers()
  return {release:resolve,wait:signal=>Promise.race([promise,new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))])}
}
test('three worker slots fill independently and dependants wait only for their own inputs',async t=>{
  const locks=Array.from({length:5},barrier),started=[]
  let count=0,peak=0
  const {start,done}=setup(t,{A:[],B:[],C:[],D:['B'],E:['A','C']},async(_,a,text,signal)=>{
    started.push(a.name)
    peak=Math.max(++count,peak)
    await locks[a.name.charCodeAt(0)-65].wait(signal)
    count--
    return a.name+'结果'
  })
  const id=start()
  await until(()=>started.length===3)
  assert.deepEqual(started,['A','B','C'])
  locks[1].release()
  await until(()=>started.includes('D'))
  assert.equal(started.length,4)
  locks.forEach(b=>b.release())
  assert.equal((await done(id)).status,'done')
  assert.equal(peak,3)
  assert.deepEqual(started,['A','B','C','D','E'])
})
test('hold, directed updates, resume and stop use live run and worker identity',async t=>{
  let lock=barrier()
  const {flow,start,detail,done,members,calls,lead}=setup(t,{A:[],B:['A']},async(_,a,text,signal)=>{
    if(a.name==='A')await lock.wait(signal)
    return text.includes('改为蓝色')?'改好颜色':'初稿'
  })
  const id=start(),key={id,run:detail(id).run},control=flow.collab
  await until(()=>detail(id).collab?.canPause)
  assert.throws(()=>control.hold({...key,run:'old',paused:true}))
  assert.throws(()=>control.direct({...key,agent:lead,text:'越权'}))
  control.hold({...key,agent:members.B,paused:true})
  control.hold({...key,paused:true})
  control.direct({...key,agent:members.A,text:'改为蓝色'})
  lock.release()
  await until(()=>detail(id).stages.some(s=>s.agent===members.A&&s.state==='done'))
  assert.ok(detail(id).collab.paused)
  assert.equal(calls.length,2)
  control.hold({...key,paused:false})
  await until(()=>detail(id).messages.some(m=>m.delivery==='已送达'))
  assert.ok(detail(id).stages.find(s=>s.agent===members.B).held)
  assert.ok(!calls.some(c=>c.name==='B'))
  control.hold({...key,agent:members.B,paused:false})
  assert.equal((await done(id)).status,'done')
  assert.ok(calls.find(c=>c.name==='B').text.includes('改好颜色'))
  assert.throws(()=>control.direct({...key,agent:members.A,text:'已完成'}))
  lock=barrier()
  const second=start()
  await until(()=>detail(second).collab?.canPause)
  control.hold({id:second,run:detail(second).run,paused:true})
  lock.release()
  await until(()=>detail(second).stages.some(s=>s.agent===members.A&&s.state==='done'))
  flow.stop(second)
  assert.equal((await done(second)).status,'interrupted')
})
test('rework closes over dependencies, keeps unrelated evidence, and requires new approvals',async t=>{
  const {flow,start,members,done,calls}=setup(t,{A:[],B:['A'],C:['B'],D:[]})
  const id=start({approval:true})
  const {run}=await done(id)
  const approve=async slot=>{flow.approve(id,run,slot,true);return done(id)}
  assert.equal((await approve('plan')).waiting.slot,'final')
  assert.equal((await approve('final')).status,'done')
  const cmd={id,run,round:1,agent:members.A,text:'修订来源'}
  flow.collab.rework(cmd)
  assert.equal((await done(id)).waiting.slot,'plan-2')
  assert.throws(()=>flow.approve(id,run,'plan',true))
  assert.equal((await approve('plan-2')).waiting.slot,'final-2')
  const d=await approve('final-2')
  assert.equal(d.status,'done')
  assert.equal(d.collab.round,2)
  assert.equal(d.stages.filter(s=>s.phase==='验收').length,1)
  assert.deepEqual(Object.fromEntries(d.stages.filter(s=>s.phase==='执行任务').map(s=>[s.name,s.version])),{A:2,B:2,C:2,D:1})
  assert.equal(calls.filter(c=>c.name==='D').length,1)
  assert.ok(calls.filter(c=>c.text.includes('修订来源')).length>=3)
  assert.throws(()=>flow.collab.rework(cmd))
})
test('same-project tool calls are idempotent, scoped and bounded, even across dependencies',async t=>{
  const seen=[], leaked=[]
  const {start,done,calls,db}=setup(t,{A:[],B:['A']},async(task,a,text,signal,key,meta,db)=>{
    const session={id:'session-'+a.name}
    db.sql('INSERT OR IGNORE INTO links VALUES(?,?,?)',task.id,a.id,session.id)
    const tools=new Map()
    const agent={session,ctx:{tools:{register:def=>{tools.set(def.name,def);return ()=>tools.delete(def.name)}}}}
    const dispose=projectTools(db,agent,task,a,key,meta,signal)
    const invoke=(name,args,callId='tool',actor=agent)=>tools.get(name).execute(args,{agent:actor,callId})
    try{
      if(a.name==='A'&&meta.send){
        const args={member:'B',text:'查什么？'}
        await assert.rejects(invoke('team_send',args,'wrong',{session:{id:'other'}}))
        await assert.rejects(invoke('team_send',{...args,member:'A'}))
        await assert.rejects(invoke('team_send',{...args,member:'总监'}))
        await assert.rejects(invoke('team_send',{...args,member:'外人'}))
        const receipt=await invoke('team_send',args)
        assert.equal(receipt,await invoke('team_send',args))
        await assert.rejects(invoke('team_send',{...args,text:'不同参数'}))
        seen.push(...JSON.parse(await invoke('team_inbox',{})))
        const captured=tools.get('team_send')
        leaked.push(()=>captured.execute(args,{agent,callId:'old'}))
        return 'A初稿'
      }
      if(meta.replyTo){
        assert.ok(!tools.has('team_send'))
        assert.equal(JSON.parse(await invoke('team_inbox',{}))[0].text,'查什么？')
        await assert.rejects(invoke('team_reply',{mailId:'wrong',text:'错误'}))
        await invoke('team_reply',{mailId:meta.replyTo,text:'查图例'})
        return '已经作答'
      }
      if(a.name==='A')return text.includes('查图例')?'A终稿':'错误'
      return 'B稿'
    }finally{dispose();assert.equal(tools.size,0)}
  })
  const d=await done(start())
  assert.equal(d.status,'done')
  assert.equal(seen.length,1)
  assert.equal(db.get('SELECT count(*) n FROM project_mail').n,1)
  await assert.rejects(leaked[0]())
  const peers=d.messages.filter(m=>m.kind==='peer')
  assert.deepEqual(peers.map(m=>[m.name,m.to,m.delivery]),[['A','B','已答复'],['B','A','已送达']])
  assert.equal(peers[0].mailId,peers[1].replyTo)
  assert.ok(calls.filter(c=>c.name==='B').at(-1).text.includes('A终稿'))
  assert.ok(calls.at(-1).text.includes('A终稿'))
})
test('no communication or scheduling permissions leak into a restricted profile',async t=>{
  for(const name of ['team_send','team_reply','team_inbox','team_dispatch_batch']){
    assert.ok(veto({enabled:true,policy:'none'},name,{}))
    assert.ok(veto({enabled:true,policy:'custom',tools:[]},name,{}))
  }
  assert.ok(veto({enabled:true,policy:'inherit'},'send_message',{}))
  const {start,done,members,flow}=setup(t,{A:[],B:[]})
  const d=await done(start({target:members.A}))
  assert.equal(d.collab,undefined)
  assert.throws(()=>flow.collab.hold({id:d.id,run:d.run,paused:true}))
  assert.equal((await done(start({mode:'room'}))).collab,undefined)
})
test('recovery retains the queue and held tasks without repeating completed requests',async t=>{
  const lock=barrier()
  const {start,flow,db,detail,members,calls}=setup(t,{A:[],B:['A']},async(_,a,text,signal)=>{
    if(a.name==='A'&&!text.includes('更新要求'))await lock.wait(signal)
    return text.includes('更新要求')?'新版':'初稿'
  })
  const id=start(),key={id,run:detail(id).run}
  await until(()=>detail(id).collab?.canPause)
  flow.collab.hold({...key,paused:true})
  flow.collab.direct({...key,agent:members.A,text:'更新要求'})
  lock.release()
  await until(()=>detail(id).stages.some(s=>s.agent===members.A&&s.state==='done'))
  await flow.close()
  assert.equal(detail(id).status,'recovering')
  const next=new Flow(db,flow.runtime)
  try{
    await next.recover()
    const pending=next.collab.decorate(db.detail(id))
    assert.equal(pending.collab.paused,true)
    assert.equal(pending.messages.find(m=>m.mailId).delivery,'待处理')
    next.collab.hold({...key,paused:false})
    await next.active.get(id).job
    const result=next.collab.decorate(db.detail(id))
    assert.equal(result.status,'done')
    assert.equal(result.messages.find(m=>m.mailId).delivery,'已送达')
    assert.equal(calls.filter(c=>c.name==='A').length,2)
    assert.equal(calls.filter(c=>c.name==='B').length,1)
    assert.ok(calls.find(c=>c.name==='B').text.includes('新版'))
    next.start({thread:id,target:members.A,text:'更新要求'},models)
    await next.active.get(id).job
    assert.equal(next.collab.decorate(db.detail(id)).messages.find(m=>m.mailId).delivery,'已送达')
  }finally{await next.close()}
})
