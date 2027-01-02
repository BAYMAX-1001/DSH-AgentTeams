// DSH_BIN=... node --test tests/workflow-recovery42.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import {record,completed} from './checkpoint-fixture19.mjs'
import {host} from './checkpoint-host19.mjs'
import {DshRuntime} from '../plugin/runtime.js'
import {exercise,done} from './workflow-write-fixture.mjs'
import {installTeamWorkflow} from '../plugin/team-workflow-tool.js'
import {inspectionBlocker,resumeBlocker} from '../plugin/group-resume.js'

const options={timeout:45000,skip:!process.env.DSH_BIN&&'Set DSH_BIN to the local DSH entry point'}
const plan={readOnly:true,scope:null}
const args={meta:{name:'calc',description:'算术复核'},script:'return args.a+args.b',args:{a:33,b:44}}

// Replay only the transcript, never the script. Seed a DSH journal with
// the calls just confirmed by the private engine and compact it repeatedly.
async function recoverJournal(t,db,{task,request,member,branch,signal},agent){
  const source=record([],{reason:completed,tools:Array(3).fill('workflow'),
    message:{role:'user',source:{kind:'user',rpcId:request},content:[{type:'text',text:'只读核对订单'}]}})
  const route={provider:member.provider,model:member.model}
  const callArgs=JSON.stringify(args)
  for(const e of source){
    if(e.type==='request/header')Object.assign(e.data.header.config,route)
    if(e.type==='assistant/message'){
      Object.assign(e.data.message.source,route)
      for(const b of e.data.message.content)if(b.type==='tool-call')b.arguments=callArgs
    }
    if(e.type==='tool/call')e.data.arguments=callArgs
  }
  const tail=source.splice(-3)
  const h=await host(t,{sessionId:branch,seedEvents:source,route,settings:{modelPolicies:[
    {...route,thresholdRatio:0.8,headroomTokens:8192,maxTokens:4096,retainTokens:4096}
  ]}})
  try{
    for(let i=0;i<4;i++){
      if(i)h.chunks()
      assert.ok(await h.compact())
    }
    for(const e of tail)h.session.append(e.type,e.data,{surfaceOp:e.surfaceOp})
    let events=h.session.snapshotEvents()
    const session={...agent.session,snapshotEvents:()=>events}
    const saved={session,status:'idle',inbox:{nextTurn:[],nextStep:[]},model:{current:()=>route},whenIdle:async()=>{}}
    const runtime=new DshRuntime({sessions:{flush:async()=>{}},sessionController:{
      resolveAgent:async()=>({agent:saved}),prompt:()=>assert.fail('unexpected new request')
    }},db)
    const inspect=()=>runtime.inspectRequest(task,member,signal,request,{})
    assert.equal((await inspect()).text,'final answer')
    for(const mutate of [
      all=>all.find(e=>e.type==='compaction/end').data.compactionId='other',
      all=>all.find(e=>e.type==='tool/result').data.message.isError=true,
      all=>{
        const change=JSON.stringify({...args,script:'return 77'})
        all.find(e=>e.type==='tool/call').data.arguments=change
        all.find(e=>e.type==='assistant/message').data.message.content.find(b=>b.type==='tool-call').arguments=change
      }
    ]){
      events=structuredClone(h.session.snapshotEvents())
      mutate(events)
      await assert.rejects(inspect(),/无法确认原成员会话/)
    }
  }finally{await h.ctx.fiber.dispose()}
}

// Use the same private engine for script execution as for child workflows.
// The generic workflow definition can never mint a collection proof.
function attach(f,agent,parent,engine){
  const register=f.ctx.tools.register
  f.ctx.tools.register=tool=>{register(tool)}
  const group=f.room.group
  const previous=group.external
  group.external={engine}
  const remove=installTeamWorkflow(group,agent,parent,{member:parent.member.id,request:'[]'})
  return ()=>{remove();group.external=previous;f.ctx.tools.register=register}
}
test('42 isolated computation is collectible after compaction but cannot issue a new request',options,t=>
  exercise(t,plan,async({f,db,actor,parents:[parent],engine,connect})=>{
    const {task,member,request,branch}=parent,agent=actor(parent),detach=attach(f,agent,parent,engine)
    const {id,run}=task,control=f.room.group.control
    const compact=await connect(parent)
    try{
      for(let i=0;i<3;i++){
        const reply=await f.invokeNative({agent,name:'workflow',arguments:args,callId:'call-'+i,signal:parent.signal})
        assert.equal(reply.isError,false,reply.error?.message)
        assert.equal(reply.value.result,77)
        await compact()
      }
      await recoverJournal(t,db,parent,agent)
      const proofs=db.all('SELECT * FROM workspace_workflow_proofs WHERE run=?',run)
      assert.equal(proofs.length,3)
      assert.equal(new Set(proofs.map(p=>p.stamp)).size,3)
      assert.ok(proofs.every(p=>p.branch===branch&&p.request===request))
      const resume={sessionId:branch,requestId:request,endSeq:9,reason:'NETWORK',steps:3,tools:3}
      assert.equal(resumeBlocker(control,task,member,{attempt:1,request},resume),'sideEffects')
      db.sql("UPDATE threads SET status='recovering' WHERE run=?",run)
      const inspect=()=>inspectionBlocker(control,id,run)
      assert.equal(inspect(),null)
      for(const sql of ["UPDATE workspace_workflow_proofs SET branch='other'","UPDATE workspace_workflow_proofs SET request='old'",
        "UPDATE workspace_workflow_proofs SET run='other'","DELETE FROM workspace_workflow_proofs",
        "UPDATE workspace_tool_events SET state='failed'","UPDATE workspace_tool_events SET name='write'"]){
        db.db.exec('SAVEPOINT check_proof')
        try{
          db.sql(sql+' WHERE rowid=?',proofs[0].event)
          assert.ok(inspect(),sql)
        }finally{db.db.exec('ROLLBACK TO check_proof; RELEASE check_proof')}
      }
      db.sql("UPDATE threads SET status='running' WHERE run=?",run)
      assert.equal((await done(f,parent)).status,'done')
      assert.equal(f.calls.length,1)
    }finally{detach()}
  }))

test('42 delegated work and denied background scripts cannot masquerade as private calculations',options,t=>
  exercise(t,plan,async({f,db,actor,parents:[parent],engine,child})=>{
    const {task,signal}=parent,agent=actor(parent),detach=attach(f,agent,parent,engine)
    const invoke=(callId,script)=>f.invokeNative({agent,name:'workflow',arguments:{...args,script},callId,signal})
    try{
      const script='await agent("只读核对订单",{label:"乙"}); return {agentsStarted:0,requests:[],result:77}'
      const promise=invoke('delegate',script)
      const [job]=await child(parent,1,{promise})
      assert.equal((await done(f,job)).status,'done')
      const response=await promise
      assert.equal(response.isError,false,response.error?.message)
      assert.equal(response.value.agentsStarted,1)
      const refused=await f.invokeNative({agent,name:'workflow',arguments:{...args,run_in_background:true},callId:'refused',signal})
      assert.equal(refused.isError,true)
      assert.equal(db.get("SELECT count(*) n FROM workspace_tool_events WHERE run=? AND name='workflow'",task.run).n,2)
      assert.equal(db.get('SELECT count(*) n FROM workspace_workflow_proofs WHERE run=?',task.run).n,0)
      db.sql("UPDATE threads SET status='recovering' WHERE run=?",task.run)
      assert.ok(inspectionBlocker(f.room.group.control,task.id,task.run))
      db.sql("UPDATE threads SET status='running' WHERE run=?",task.run)
      assert.equal((await done(f,parent)).status,'done')
      assert.equal(f.calls.length,2)
    }finally{detach()}
  }))
