import {cp,readFile,writeFile,mkdir} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {demo} from '../examples/browser-tasks/server.mjs'
import {createServer} from 'node:http'
export async function checkBrowser({home,team,api}){
  const {pairs}=await api('workspacePairs')
  const {workspaceId}=pairs.find(r=>r.preset==='agentteams-team-'+team)
  const {sessionId:session,bindingId}=await api('bindWorkspace',{workspaceId,team})
  const root=(await api('workspaceInfo')).workspaces.find(w=>w.id===workspaceId).path
  assert.ok(resolve(root).startsWith(resolve(home)))
  await cp(resolve('examples/browser-tasks'),root,{recursive:true})
  const call=(op,params)=>api('browserCheck',{op,team,session,bindingId,...params})
  const requirement='创建任务，支持增删改查、分页、模糊搜索'
  const {plan}=await call('scan',{requirement})
  assert.equal(plan.steps.length,6)
  assert.equal(plan.api,'/api/tasks')
  assert.ok(plan.front.includes('index.html')&&plan.back.includes('server.mjs'))
  const start=await call('status')
  assert.equal(start.version,'')
  await assert.rejects(call('run',{version:''}))
  const dest=resolve('.sandbox/browser-acceptance')
  await mkdir(dest,{recursive:true})
  let version='',recent
  for(const broken of [false,true]){
    const d=await demo(0,{broken})
    try{
      const config={...start.config,requirement,url:d.url,auto:false,profile:{expected:'任务列表',pageVersion:'v61'}}
      if(!broken){
        for(const [profile,status] of [[{role:'管理员',marker:'absent'},'环境阻塞'],[{access:'read'},'覆盖不全']]){
          version=(await call('save',{config:{...config,profile},hash:plan.hash,version,confirmed:true})).version
          await call('run',{version})
          let result
          for(let i=0;i<80;i++){
            await delay(500)
            result=await call('status')
            if(!result.running)break
          }
          const row=result.history[0]
          assert.equal(row.status,status,JSON.stringify(row))
          const {rounds}=JSON.parse((await call('report',{name:'evidence.json',id:row.id})).text)
          assert.ok(rounds[0].items.every(it=>it.requests.every(req=>req.method==='GET')))
          assert.equal(rounds[0].coverage.missingGuard,!!profile.role)
          assert.deepEqual(d.rows.map(x=>x.id),['1','2'])
          console.log('Profile checked',row.status)
        }
      }
      const save=await call('save',{config,hash:plan.hash,version,confirmed:true})
      version=save.version
      const running=await call('run',{version})
      assert.ok(running.running)
      for(let i=0;i<100;i++){
        await delay(500)
        const result=await call('status')
        if(result.running)continue
        const row=result.history[0]
        assert.ok(row&&!result.waiting&&row.id!==recent,JSON.stringify(result))
        recent=row.id
        console.log('DSH browser report',row)
        assert.equal(row.status,broken?'未通过':'通过')
        const output=join(dest,broken?'failure':'success')
        await mkdir(output,{recursive:true})
        for(const name of ['report.html','report.md','evidence.json']){
          const {text}=await call('report',{name,id:row.id})
          assert.doesNotMatch(text,/mock-private-value|产品评审|整理会议纪要/)
          if(name==='evidence.json'){
            const {items}=JSON.parse(text).rounds[0]
            assert.equal(items.at(-1).key,'cleanup')
            assert.ok(items.at(-1).ok)
            if(broken)assert.ok(items.find(x=>x.key==='edit'&&!x.ok))
            else {
              assert.deepEqual(items.filter(x=>x.layer==='UI').map(x=>x.key),['entry','open','create','detail','edit','search','empty','page','delete','cleanup'])
              assert.deepEqual(items.filter(x=>x.layer==='API').map(x=>x.key),['api-list','api-create','api-detail','api-edit','api-search','api-page','api-delete','api-cleanup'])
              const validation=items.at(-1).requests.at(-1)
              assert.equal(validation.method,'GET')
              assert.equal(validation.output.data.total,0)
            }
          }else assert.match(text,/data:image\/jpeg;base64,/)
          await writeFile(join(output,name),text)
        }
        assert.deepEqual(d.rows.map(x=>x.id),['1','2'])
        break
      }
      assert.equal((await call('status')).running,undefined)
    }finally{d.server.close()}
  }
  await assert.rejects(call('report',{name:'../teams.sqlite',id:recent}))
  const pending=await demo(0,{lostReceipt:true})
  try{
    const config={...start.config,url:pending.url,requirement,auto:false}
    version=(await call('save',{config,version,hash:plan.hash,confirmed:true})).version
    await call('run',{version})
    let result
    for(let i=0;i<60;i++){
      await delay(500)
      result=await call('status')
      if(!result.running)break
    }
    assert.ok(result.paused&&result.barrier)
    const row=result.history[0]
    assert.match(row.note,/只读查询发现同名记录/)
    const {rounds}=JSON.parse((await call('report',{name:'evidence.json',id:row.id})).text)
    assert.deepEqual(rounds[0].items.flatMap(i=>i.requests.map(r=>r.method)).filter(m=>m!=='GET'),['POST'])
    assert.equal(rounds[0].items.at(-1).key,'api-reconcile')
    await assert.rejects(call('run',{version}))
    assert.equal(pending.rows.length,3)
    assert.ok(pending.rows[0].title.startsWith(result.barrier.tag+'-'))
    pending.rows.shift()
    version=(await call('acknowledge',{version,tag:result.barrier.tag,confirmed:true})).version
    console.log('Unconfirmed create guarded and reconciled with GET, one POST only')
  }finally{pending.server.close()}
  await call('disable',{version})
  const traffic=[]
  const page=createServer((req,res)=>{
    traffic.push([req.method,req.url])
    res.writeHead(200,{'content-type':'text/html; charset=utf-8'})
    res.end('<title>本地测试</title><main>首页可见性测试</main>')
  })
  await new Promise(resolve=>page.listen(0,'127.0.0.1',resolve))
  try{
    const url='http://127.0.0.1:'+page.address().port+'/'
    const {revision}=await call('projectIndex')
    const range=await call('saveModules',{revision,confirmed:true,paths:[]})
    const job=await call('generate',{url,revision:range.revision})
    let result
    for(let i=0;i<60;i++){
      await delay(300)
      result=await call('generation',{id:job.id})
      if(result.error||result.plan)break
    }
    assert.equal(result.plan?.ai.mode,'homepage',result.error)
    const config={...start.config,url,auto:false}
    const current=await call('status')
    const saved=await call('save',{config,version:current.version,locationVersion:current.locationVersion,
      id:job.id,hash:result.plan.hash,confirmed:true})
    await call('run',{version:saved.version})
    for(let i=0;i<60;i++){
      await delay(300)
      result=await call('status')
      if(!result.running)break
    }
    const {rounds}=JSON.parse((await call('report',{name:'evidence.json',id:result.history[0].id})).text)
    assert.deepEqual(rounds[0].items.map(x=>[x.key,x.ok]),[['home',true]])
    assert.ok(traffic.some(([method,path])=>method==='GET'&&path==='/'))
    assert.ok(traffic.every(([method,path])=>method==='GET'&&['/','/favicon.ico'].includes(path)))
    await call('disable',{version:result.version})
    console.log('Homepage-only review opened the actual page without API calls or mutations')
  }finally{page.close()}
  console.log('DSH Web + isolated Chrome OK',dest)
}
