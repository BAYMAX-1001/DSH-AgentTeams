import {cp} from 'node:fs/promises'
import {resolve,sep} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {demo} from '../examples/browser-portal/server.mjs'

export async function checkTester({home,team,api,a}){
  const {workspaceId}=(await api('workspacePairs')).pairs.find(r=>r.preset==='agentteams-team-'+team)
  const {sessionId:session,bindingId}=await api('bindWorkspace',{workspaceId,team})
  const root=(await api('workspaceInfo')).workspaces.find(w=>w.id===workspaceId).path
  assert.ok(resolve(root).startsWith(resolve(home)+sep))
  await cp(resolve('examples/browser-portal'),root,{recursive:true})
  const access={session,bindingId,team}
  const call=(op,p)=>api('browserCheck',{...access,op,...p})
  const d=await demo()
  try{
    const {choices,project}=await call('sources',{repo:workspaceId})
    const source=name=>[{id:choices.find(x=>x.name===name).id}]
    const {id}=await call('generate',{tester:a,repo:workspaceId,revision:project.revision,url:d.url,
      design:source('design.md'),tests:source('regression.feature')})
    let result
    for(let i=0;i<120;++i){
      await delay(200)
      result=await call('generation',{id})
      assert.ok(!result.error,result.error)
      if(result.plan)break
    }
    assert.equal(result.plan.ai.tester,a)
    const current=await call('status')
    const config={...current.config,url:d.url,auto:false,tester:a}
    await call('save',{config,locationVersion:current.locationVersion,version:current.version,hash:result.plan.hash,confirmed:true,id})
    const request={...access,target:a,targetName:'看图',text:'TESTER72-CONFIRMED 执行已确认的浏览器验收',requestId:'run-tester72'}
    const posted=await api('sessionPost',request)
    assert.deepEqual(await api('sessionPost',request),posted)
    const run=posted.run||posted.steps[0].run
    for(let i=0;i<160;++i){
      await delay(400)
      const state=await api('sessionInfo',{session})
      const task=state.projects.find(p=>p.run===run)
      if(!task||['running','queued','recovering'].includes(task.status))continue
      assert.equal(task.status,'done')
      const {items}=await api('acceptanceLibrary',{...access,run})
      assert.equal(items.length,1)
      assert.equal(items[0].tester,a)
      assert.equal(items[0].status,'通过',items[0].note)
      const trace=await call('trace',{id:items[0].id})
      assert.equal(trace.steps.length,19)
      assert.ok(trace.steps.every(s=>s.ok))
      assert.deepEqual(d.rows,[{id:'20',name:'已有事项'}])
      console.log('Confirmed member task → DSH tool → Chrome → scoped report OK',task.receipt.toolCount,trace.steps.length)
      return
    }
    assert.fail('Tester task did not finish')
  }finally{d.server.close()}
}
