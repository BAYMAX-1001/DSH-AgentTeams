import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {DshRuntime} from '../plugin/runtime.js'
import {Store} from '../plugin/store.js'
import {TeamRoom} from '../plugin/teamroom.js'

test('two workers share one visible leader but keep independent blank DSH branches, presets and models',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'dsh-side-')),db=new Store(dir)
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})})
  const models=['main','code','vision'].map(model=>({provider:'test',model,efforts:[]}))
  const [lead,one,two]=models.map(m=>db.save({kind:'agent',name:m.model,model:m.model,provider:m.provider},models))
  const team=db.save({kind:'team',name:'team',leader:lead,members:[lead,one,two].map(id=>({id}))},models)
  const visible=[],side=[],mounted=[]
  const ctx={
    sessionController:{
      async create(options){visible.push(options);return {sessionId:'root'}},
      async rename(){},async resolveAgent(){return {agent:{status:'idle'}}}
    },
    agentPresets:{resolve:async id=>({id}),mount:async(scope,preset)=>{mounted.push([scope,preset])}},
    agents:{async create(options){
      side.push(options)
      await options.setup(options.sessionId)
      return {agent:{session:{header:{id:options.sessionId,...options.meta,isSeeded:false}}}}
    }}
  }
  const presets={ensureTeamById:async id=>'team-'+id,ensureAgentById:async id=>'worker-'+id}
  const runtime=new DshRuntime(ctx,db,presets)
  const room=new TeamRoom(db,runtime,presets,ctx)
  runtime.team=room
  const [a,b]=await Promise.all([room.ensureMemberSession(team,one),room.ensureMemberSession(team,two)])
  assert.notEqual(a.sessionId,b.sessionId)
  assert.equal(visible.length,1)
  assert.equal(visible[0].agentPreset,'team-'+team)
  assert.equal(side.length,2)
  for(const [id,worker,model] of [[a.sessionId,one,'code'],[b.sessionId,two,'vision']]){
    const call=side.find(s=>s.sessionId===id)
    assert.deepEqual(call.meta,{cwd:realpathSync(room.workspacePath(team)),parentSession:'root',origin:'side',agentPreset:'worker-'+worker})
    assert.equal(call.agentOptions.model,model)
    assert.ok(mounted.some(([scope,preset])=>scope===id&&preset==='worker-'+worker))
    assert.equal(room.identity(id).speaker.id,worker)
    assert.equal((await room.ensureMemberSession(team,worker)).sessionId,id)
  }
  assert.equal(side.length,2)
  assert.equal(visible.length,1)
})
test('a missing preset, wrong parent or inherited messages cannot silently become a normal team session',async()=>{
  const ctx={agentPresets:{resolve:async id=>({id}),mount:async()=>{}},agents:{}}
  const r=new DshRuntime(ctx,null)
  const create=()=>r.createBranch('leader',process.cwd(),'profile',{provider:'test',model:'vision'})
  await assert.rejects(create(),/独立的团队分支/)
  for(const patch of [{origin:undefined},{parentSession:'other'},{isSeeded:true},{agentPreset:'different'}]){
    ctx.agents.create=async options=>({agent:{session:{header:{id:options.sessionId,...options.meta,...patch}}}})
    await assert.rejects(create(),/成员分支身份/)
  }
  ctx.agentPresets.resolve=async()=>({id:'different'})
  await assert.rejects(create(),/预设不可用/)
})
