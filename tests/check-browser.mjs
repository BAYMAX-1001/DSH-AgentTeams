import {cp,readFile,writeFile,mkdir} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {demo} from '../examples/browser-tasks/server.mjs'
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
      const config={...start.config,requirement,url:d.url,auto:false}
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
              assert.deepEqual(items.filter(x=>x.layer==='UI').map(x=>x.key),['open','create','detail','edit','search','empty','page','delete','cleanup'])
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
  await call('disable',{version})
  console.log('DSH Web + isolated Chrome OK',dest)
}
