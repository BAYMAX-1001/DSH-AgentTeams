import {appendFile,cp,writeFile,mkdir} from 'node:fs/promises'
import {resolve,join,sep} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {demo} from '../examples/browser-portal/server.mjs'
export async function checkPortal({home,team,api}){
  const {pairs}=await api('workspacePairs')
  const {workspaceId}=pairs.find(r=>r.preset==='agentteams-team-'+team)
  const {sessionId:session,bindingId}=await api('bindWorkspace',{workspaceId,team})
  const root=(await api('workspaceInfo')).workspaces.find(w=>w.id===workspaceId).path
  assert.ok(resolve(root).startsWith(resolve(home)+sep))
  await cp(resolve('examples/browser-portal'),root,{recursive:true})
  await appendFile(join(root,'regression.feature'),'\n    And GET /api/overview 响应包含字段 data\n')
  const call=(op,params)=>api('browserCheck',{op,team,session,bindingId,...params})
  const {plan}=await call('scan',{requirement:''})
  assert.equal(plan.design.tests.length,1)
  assert.equal(plan.design.docs.length,1)
  assert.equal(plan.design.resources.length,2)
  assert.deepEqual(plan.design.resources.find(x=>x.root==='/api/overview').keys.sort(),['count','data'])
  const d=await demo()
  try{
    const config={...(await call('status')).config,url:d.url,auto:false}
    let {version}=await call('save',{config,hash:plan.hash,version:'',confirmed:true})
    const run=async()=>{
      await call('run',{version})
      for(let i=0;i<100;i++){
        await delay(400)
        const status=await call('status')
        if(!status.running)return status
      }
      throw Error('timeout')
    }
    for(const round of ['first','replay','recovered']){
      d.state.rename=round==='recovered'
      const result=await run()
      const row=result.history[0]
      assert.equal(row.status,'通过',row.note)
      assert.ok(result.learned>=10)
      const dest=resolve('.sandbox/browser-acceptance/portal',round)
      await mkdir(dest,{recursive:true})
      for(const name of ['design.md','cases.md','report.html','report.md','evidence.json']){
        const {text}=await call('report',{name,id:row.id})
        assert.doesNotMatch(text,/do-not-store|已有事项/)
        if(name==='design.md')assert.match(text,/regression.feature/)
        if(name==='evidence.json'){
          const {items}=JSON.parse(text).rounds[0]
          const nav=items.find(x=>x.key==='open'&&x.root==='/api/issues')
          assert.deepEqual(nav.actions.map(a=>a.key),['nav0','nav1'])
          assert.equal(nav.actions[0].mode,round==='first'?'learned':'replay')
          assert.equal(items.find(x=>x.key==='create').actions.at(-1).mode,round==='first'?'learned':round)
          assert.ok(items.find(x=>x.key==='api-edit').requests.some(q=>q.method==='PATCH'))
          console.log(round,items.length,'steps',result.learned,'locators',nav.actions.map(a=>a.locator.label))
        }
        await writeFile(join(dest,name),text)
      }
      assert.deepEqual(d.rows,[{id:'20',name:'已有事项'}])
    }
    await writeFile(join(root,'regression.feature'),'Scenario: 校验返回结构\nThen GET /api/overview 响应包含字段 missingField')
    const bad=(await run()).history[0]
    assert.equal(bad.status,'未通过')
    assert.match(bad.note,/missingField/)
    const evidence=JSON.parse((await call('report',{name:'evidence.json',id:bad.id})).text)
    assert.ok(evidence.rounds[0].items.some(i=>i.root==='/api/overview'&&i.layer==='API'&&!i.ok))
    assert.ok(evidence.rounds[0].items.some(i=>i.root==='/api/overview'&&i.layer==='UI'&&i.ok))
    console.log('Changed local assertion caught by API, independent page test passed')
    d.state.home=html=>html.replace('<nav>','<div data-testid="role">项目管理员</div><nav><a href="/work/issues">我的事项</a>')
    const fresh=await call('scan',{requirement:''})
    const profile={environment:'local',role:'项目管理员',marker:'role',resource:'/api/issues',entry:'/work/issues',expected:'事项管理',pageVersion:'2'}
    const withGuard=await call('save',{config:{...config,profile},hash:fresh.plan.hash,version,confirmed:true})
    version=withGuard.version
    assert.equal(withGuard.learned,0)
    const guarded=(await run()).history[0]
    const log=JSON.parse((await call('report',{name:'evidence.json',id:guarded.id})).text)
    const {items,coverage}=log.rounds[0]
    assert.equal(coverage.missingGuard,false,guarded.note)
    assert.deepEqual(items.slice(0,2).map(i=>i.key),['identity','entry'])
    assert.ok(items.some(i=>i.key==='entry'&&i.ok&&i.actions.some(a=>a.mode==='configured')))
    assert.ok(items.some(i=>i.key==='api-create'&&i.ok))
    assert.deepEqual(d.rows,[{id:'20',name:'已有事项'}])
    console.log('Role, entry, assertion and scoped memory OK')
    await writeFile(join(root,'new.js'),"app.get('/api/orders',handler)")
    const review=await run()
    assert.equal(review.paused,true)
    assert.match(review.history[0].note,/接口范围/)
    const cleared=await call('forget',{version})
    assert.equal(cleared.learned,0)
    console.log('New contract paused, memory reset OK')
  }finally{d.server.close()}
}
