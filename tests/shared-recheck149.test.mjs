import test from 'node:test'
import assert from 'node:assert/strict'
import {realpathSync,mkdirSync,writeFileSync,linkSync,renameSync} from 'node:fs'
import {join} from 'node:path'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {planContinuations144} from '../frontend/composer/continue-plan.mjs'
const file='src/orders.js'
import {Notice} from '../plugin/store.js'
for(const kind of ['private','shared','canonical','newRepo','newRepoChanged','external','merged-write','merged-edit','rebound','alias','spoof'])test('interrupted repository write '+kind,hostOptions,async t=>{
 const base='const a=10;\nconst b=15;\n'
 const f=await mergeHost(t,{base})
 const newRepo=kind.startsWith('newRepo');const target=newRepo?'src/new.js':file
 const merged=kind.startsWith('merged')
 const flow=body=>f.room.group.workflow.act({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true,...body})
 const draft=await flow({op:'draft',goal:'更新后再复核',tasks:[
   ...[f.a,...(merged?[f.b]:[])].map((member,i)=>({id:'X'+i,task:'修改 '+target,member,writeScopes:[target]})),
   {id:'Z',task:'复核更新',member:f.a,after:merged?['X0','X1']:['X0']} ]})
 await flow({...draft,op:'confirm',stepwise:false})
 const jobs=f.room.group.workflow.runs(draft.id).sort((a,b)=>a.node.localeCompare(b.node))
 assert.equal(jobs.length,merged?2:1)
 await f.pending(jobs.length)
 const job=jobs.at(-1),a=f.agent(job)
 const {branch,member,request,output}=f.calls.at(-1)
 const path=kind==='private'?join(a.session.header.cwd,'deliverables/report.txt'):
   kind==='canonical'?realpathSync.native(join(f.repo,target)):join(f.repo,target)
 const call=kind==='merged-edit'?'edit':'write'
 const args=call==='edit'?{file_path:path,old_string:'b=15',new_string:'b=22'}:{file_path:path,content:base.replace('b=15','b=22')}
 if(!newRepo&&kind!=='private')await f.ok(a,'read')
 if(merged){
   await f.ok(f.agent(jobs[0]),'read')
   await f.ok(f.agent(jobs[0]),'edit',{old_string:'a=10',new_string:'a=11'})
 }
 const changes=[]
 const native=f.fs[call+'Text'].bind(f.fs)
 f.fs[call+'Text']=async(...args)=>{const result=await native(...args);changes.push(result.version);return result}
 await f.ok(a,call,args)
 const events=[
    {seq:0,type:'turn/start',data:{turn:1}},
    {seq:1,type:'user/message',surfaceOp:'append',data:{source:{kind:'user',rpcId:request},role:'user',content:[{type:'text',text:'check'}]}},
    {seq:2,type:'tool/call',data:{name:call,arguments:JSON.stringify(args)}},
    {seq:3,type:'turn/end',data:{turn:1}}]
 a.session.snapshotEvents=()=>events
 a.status='idle';a.inbox={nextTurn:[],nextStep:[]}
 f.ctx.agents.set(branch,a)
 if(kind==='rebound'){
   const route=f.room.group.current('main'),repo=join(f.path,'other')
   mkdirSync(repo)
   f.db.tx(()=>saveBinding(f.room,route,{path:repo,confirmed:true,scope:'session',
     locationVersion:locations(f.room,route).locationVersion}))
 }
 if(kind==='alias'){
   renameSync(path,path+'.old')
   linkSync(path+'.old',path)
 }
 if(kind==='spoof')events[2].data.arguments=JSON.stringify({...args,file_path:join(f.repo,'src/unrelated.js')})
 if(kind==='external'||kind==='newRepoChanged')writeFileSync(path,'external change\n')
 output.resolve(Object.assign(new Notice('test'),{interruption:'NETWORK',writes:{issue:'busy'}}))
 const end=await f.wait(job)
 const info=async ()=>(await f.room.sessionInfo('main')).projects.find(p=>p.run===job.run)
 const p=await info()
 const choice=planContinuations144(await f.room.sessionInfo('main')).find(x=>x.w.id===draft.id)
 const result=p.receipt.mayRecheckWrites&&await f.room.group.control.act({op:'recheckWrites',confirmed:true,request,member:member.id,thread:job.thread,run:job.run,team:f.team,session:'main',bindingId:f.room.workspace.route('main').bindingId,version:p.receipt.version})
 const q=await info()
 const proofs=f.db.all("select e.name,e.state,p.event from workspace_tool_events e left join workspace_write_proofs p on p.event=e.id where e.run=? and e.name in ('write','edit')",job.run)
 assert.equal(choice.kind,'check')
 assert.equal(changes.length,1)
 assert.equal(proofs.length,1)
 assert.ok(proofs[0].event)
 if(kind==='merged-write')assert.equal(f.db.get("SELECT count(*) n FROM events WHERE thread=? AND action='合并写入复核'",job.thread).n,1)
 assert.equal(end.status,'blocked')
 assert.equal(p.receipt.mayRecheckWrites,true)
 const changed=['external','newRepoChanged'].includes(kind)
 const rejected=['alias','spoof','rebound'].includes(kind)
 assert.equal(result.verified,!changed&&!rejected,JSON.stringify(result))
 const writes=q.execution.monitor.checkpoint.writes
 assert.equal(writes.changed,1)
 assert.equal(writes.checked,rejected?0:1)
 assert.equal(writes.drifted,changed?1:0)
 if(!rejected&&kind!=='private')assert.equal(writes.shared,true)
 if(kind!=='private')assert.ok(!q.receipt.actions.includes('remaining'))
 assert.equal(f.calls.length,jobs.length)
})
