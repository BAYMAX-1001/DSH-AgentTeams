import test from 'node:test'
import {fixture} from './dispatch-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {join} from 'node:path'
import {mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const name='旧记录.md'
async function legacy(t,actual,same=false,files=[name],operations=5){
 const f=fixture(t),repo=join(f.path,'repo')
 mkdirSync(repo,{recursive:true})
 if(actual)writeFileSync(join(repo,name),'原内容')
 for(const sid of ['main','other']){
  const r=f.room.group.current(sid)
  f.db.tx(()=>saveBinding(f.room,r,{path:repo,confirmed:true,scope:'session',locationVersion:locations(f.room,r).locationVersion}))
 }
 const old=await f.room.sessionPost(same?'main':'other',{text:'@甲 修改 '+name,writeScopes:files})
 await f.pending(1)
 const {request}=f.db.get('SELECT request FROM group_deliveries WHERE run=?',old.run)
 for(let i=0;i<operations;i++)f.db.sql("INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended) VALUES(?,?,'legacy',?,'','pwsh','done',?,?)",old.run,f.a,request,Date.now()-10,Date.now())
 await f.restart()

 assert.equal(f.db.detail(old.thread).status,'interrupted')
 const releases=()=>f.db.get('SELECT count(*) n FROM group_writer_releases').n
 const before=f.db.get("SELECT count(*) n FROM team_session_runs WHERE session='main'").n
 const sent=()=>f.db.get("SELECT count(*) n FROM team_session_runs WHERE session='main'").n-before
 const asks=[]
 let command
 const agent=f.ctx.agents.get('main')
 agent.ctx.commands={register(def){command=def;return ()=>{}}}
 f.room.installCommands(agent,f.team)
 const post=(text='修改订单导出逻辑',key='one',source='user')=>command.handler({
  agent,rawInput:JSON.stringify({text:'@甲 '+text,requestId:key,fileApproval:'untrusted',fileRecovery:true}),
  commandId:'command-'+key,signal:new AbortController().signal,source:{kind:source}})
 const listen=choose=>{f.ctx.get=key=>key==='userQuestions'?{ask:async({questions,agent:caller})=>{
   assert.equal(caller,agent)
   assert.equal(questions.length,1)
   const q=questions[0]
   asks.push(q)
   assert.equal(q.intent.kind,'approval')
   if(asks.length===1){
     assert.equal(releases(),0)
     assert.equal(sent(),0)
   }
   const answer={selected:[q.intent.approve],id:q.id}
   await choose?.(answer,q)
   return {answers:[answer]}
 }}:undefined}
 return {f,old,repo,releases,sent,asks,post,listen}
}

test('an interrupted run with no tools still needs explicit confirmation before releasing its scope',async t=>{
 const {post,listen,asks,sent,releases}=await legacy(t,false,false,[name],0)
 listen((a,q)=>{a.selected=[q.intent.reject]})
 assert.equal((await post()).kind,'error')
 assert.equal(asks.length,1)
 assert.equal(sent(),0)
 assert.equal(releases(),0)
})

test('a broad second mention sees only the remaining old file and never replays the first',async t=>{
 const second='第二个.md'
 const {f,post,listen,asks,sent,releases}=await legacy(t,false,false,[name,second])
 listen()
 const first=await post('修改 '+name)
 assert.equal(first.kind,'success',first.text)
 assert.ok(!asks[0].detail.includes(second))
 assert.equal(releases(),1)
 await f.pending(2)
 await f.deliver(JSON.parse(first.text),'完成')
 assert.equal((await post('修改订单导出逻辑','two')).kind,'success')
 assert.equal(asks.length,2)
 assert.ok(asks[1].detail.includes(second)&&!asks[1].detail.includes(name))
 assert.equal(sent(),2)
 assert.equal(releases(),2)
})

test('authorization lost during a native question cannot clear a historical claim',async t=>{
 const {f,post,listen,asks,sent,releases}=await legacy(t,true)
 listen(()=>f.db.sql("UPDATE conversation_routes SET state='archived' WHERE session='other'"))
 const response=await post()
 assert.equal(response.kind,'error',response.text)
 assert.equal(asks.length,1)
 assert.equal(sent(),0)
 assert.equal(releases(),0)
})

for(let i=0;i<Number(process.env.MENTION_REPEAT||1);i++)
for(const actual of [false,true])for(const same of [false,true])for(const broad of [false,true])
test('native user @ clears only reviewed files '+[i,actual,same,broad],async t=>{
 const {f,old,asks,post,listen,releases,sent}=await legacy(t,actual,same)
 listen()
 const text=broad?'修改订单导出逻辑':'修改 '+name
 const result=await post(text)
 assert.equal(result.kind,'success',result.text)
 assert.equal(asks.length,1)
 assert.ok(asks[0].detail.includes(name))
 assert.ok(asks[0].detail.includes(old.run.slice(0,8)))
 assert.ok(asks[0].detail.includes(actual?'已核对当前版本':'当前不存在'))
 assert.ok(!asks[0].detail.includes('原内容'))
 assert.equal((await post(text)).text,result.text)
 assert.equal(releases(),1)
 assert.equal(sent(),1)
 assert.equal(f.db.detail(old.thread).status,'interrupted')
 assert.equal(f.db.get('SELECT count(*) n FROM group_deliveries WHERE run=?',old.run).n,1)
 assert.equal(f.db.get('SELECT count(*) n FROM group_workflows').n,0)
})
for(const mode of ['cancel','custom','wrong id','changed','agent','multiple','missing host','other file','read','parallel'])
test('native historical mention boundary '+mode,async t=>{
 const {post,asks,listen,releases,sent,repo}=await legacy(t,true)
 if(mode!=='missing host')listen(async(a,q)=>{
  if(mode==='cancel')a.selected=[q.intent.reject]
  if(mode==='custom')a.custom='yes'
  if(mode==='wrong id')a.id+='old'
  if(mode==='multiple')a.selected.push(q.intent.reject)
  if(mode==='changed')writeFileSync(join(repo,name),'new')
  if(mode==='parallel')for(const r of await Promise.all(Array.from({length:12},(_,j)=>post(undefined,'same'+j)))){
    assert.equal(r.kind,'error')
    assert.match(r.text,/已有文件占用待核对/)
  }
 })
 const result=await post(mode==='other file'?'修改 other.md':mode==='read'?'只读检查 '+name:undefined,'one',mode==='agent'?'agent':'user')
 const bypass=['other file','read'].includes(mode)
 const success=bypass||mode==='parallel'
 assert.equal(result.kind,success?'success':'error',result.text)
 assert.equal(releases(),Number(mode==='parallel'))
 assert.equal(sent(),Number(success))
 assert.equal(asks.length,Number(!bypass&&!['agent','missing host'].includes(mode)))
 if(mode==='changed')assert.match(result.text,/变化/)
})
