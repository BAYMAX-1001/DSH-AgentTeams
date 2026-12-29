import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'
import {join} from 'node:path'
import {mkdirSync,writeFileSync} from 'node:fs'
const name='旧记录.md'
for (const actual of [false,true])for(const same of [false,true])for(const kind of ['specific','broad'])test('continue '+[actual,same,kind],async t=>{
 const f=fixture(t),repo=join(f.path,'repo')
 mkdirSync(repo,{recursive:true})
 if(actual)writeFileSync(join(repo,name),'原内容')
 for(const sid of ['main','other']){
  const r=f.room.group.current(sid)
  f.db.tx(()=>saveBinding(f.room,r,{path:repo,confirmed:true,scope:'session',locationVersion:locations(f.room,r).locationVersion}))
 }
 const old=await f.room.sessionPost(same?'main':'other',{text:'@甲 修改 '+name})
 await f.pending(1)
 const {request}=f.db.get('SELECT request FROM group_deliveries WHERE run=?',old.run)
 for(let i=0;i<5;i++)f.db.sql("INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended) VALUES(?,?,'legacy',?,'','pwsh','done',?,?)",old.run,f.a,request,Date.now()-10,Date.now())
 await f.restart()
 const wf=f.room.group.workflow
 const flow=body=>wf.act({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true,...body})
 const draft=await flow({op:'draft',goal:'处理订单',tasks:[{id:'N0',member:f.b,task:kind==='specific'?'修改 '+name:'修改订单导出逻辑',...(kind==='specific'?{writeScopes:[name]}:{})}]})
 await flow({...draft,op:'confirm',stepwise:false})
 const command=async()=>continueAction144(planContinuations144(await f.room.sessionInfo('main')).find(x=>x.w.id===draft.id)).body
 const check=async extra=>flow({...await command(),fileRecovery:true,...extra})
 let res=await check()
 const rec={actual,same,kind,block:res.fileBlock?.code,why:res.fileBlock?.reason,inspect:!!res.fileBlock?.canInspect,review:!!res.fileReview}
 if(res.fileBlock?.canInspect)res=await check({fileInspect:res.fileBlock.inspectToken})
 if(res.fileReview){
  const r=res.fileReview
  const op={...await command(),fileRecovery:true,fileInspect:r.inspectToken,fileApproval:r.token}
  await Promise.allSettled(Array.from({length:4},()=>flow(op)))
  rec.after=wf.runs(draft.id).length
  rec.released=f.db.get('select count(*) n from group_writer_releases').n
  if(rec.after){
    await f.pending(2)
    await f.deliver(wf.runs(draft.id)[0],'完成')
    for(const q of ['修改 '+name,'修改订单导出逻辑']){
      try{const j=await f.room.sessionPost('main',{text:'@甲 '+q});rec[q]='sent';if(j.run){await f.pending(3+Number(!q.includes(name)));await f.deliver(j,'核对完成')}}catch(e){rec[q]=e.message}
    }
  }
 }
 assert.equal(rec.review,true)
 assert.equal(rec.after,1)
 assert.equal(rec.released,1)
 assert.equal(rec['修改 '+name],'sent')
 assert.equal(rec['修改订单导出逻辑'],'sent')
 assert.equal(f.db.detail(old.thread).status,'interrupted')
 assert.equal(f.db.get('select count(*) n from group_deliveries where run=?',old.run).n,1)
})
