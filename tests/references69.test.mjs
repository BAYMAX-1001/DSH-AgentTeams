import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdirSync,writeFileSync} from 'node:fs'
import {prepare} from '../plugin/files.js'
import {fixture,item} from './dispatch-fixture.mjs'
import {repositoryBinding} from '../plugin/repository-binding.js'
import {workspaceResources} from '../plugin/workspace-resources.js'
import {projectReferences} from '../plugin/project-references.js'

function setup(t){
  const f=fixture(t),r=f.room.group.current('main')
  const identity={session:r.session,team:r.team,bindingId:r.bindingId}
  const resources=(op,values={})=>workspaceResources(f.room,{...identity,op,confirmed:true,...values})
  const memory=(op,values={})=>f.room.group.memory.act({...identity,op,confirmed:true,...values})
  const refs=(args={})=>projectReferences(f.room,{...identity,anchor:'u:q',...args})
  const prompt=()=>f.room.group.leaderContext(f.main.session)
  const repo=async()=>{
    const path=join(f.path,'src')
    mkdirSync(path)
    const {revision}=await repositoryBinding(f.room,{...identity,op:'status'})
    await repositoryBinding(f.room,{...identity,op:'save',scope:'session',confirmed:true,revision,path})
    return path
  }
  return {f,identity,resources,memory,refs,prompt,repo}
}

test('task sources distinguish hints from reads and persist scoped, revision-checked excerpts',async t=>{
  const {f,refs,prompt,repo}=setup(t)
  const path=join(await repo(),'refund.ts')
  writeFileSync(path,'export const refund=123')
  f.user('q','检查 refund.ts 代码')
  assert.doesNotMatch(prompt(),/refund=123/)
  const [hint]=(await refs()).items
  assert.equal(hint.name,'refund.ts')
  assert.equal(hint.read,false)
  assert.equal(hint.preview,false)
  assert.equal((await refs({id:hint.id})).detail.text,'')
  const read=(extra={})=>f.call('group_project',{op:'read',file:hint.name,...extra})
  await assert.rejects(read(),/授权/)
  f.ctx.permissionPresets={current:()=>'danger-full-access'}
  await assert.rejects(read({repo:'not-authorized'}),/仓库/)
  await assert.rejects(read({file:'../refund.ts'}),/相对文件名/)
  const result=await read()
  assert.match(result.text,/refund=123/)
  assert.equal(result.version,hint.version)
  assert.equal((await refs()).items.length,1)
  const detail=async()=>(await refs({id:hint.id})).detail
  assert.ok((await detail()).read)
  assert.ok((await detail()).preview)
  assert.match((await detail()).text,/refund=123/)
  await assert.rejects(refs({id:hint.id,anchor:'u:other'}))
  await assert.rejects(refs({id:hint.id,bindingId:'wrong'}))
  assert.deepEqual((await refs({session:'other',bindingId:f.room.group.current('other').bindingId})).items,[])
  await f.end()
  await f.restart()
  assert.equal((await detail()).status,'current')
  writeFileSync(path,'export const refund=444444')
  assert.equal((await detail()).status,'changed')
  assert.equal((await detail()).preview,false)
  assert.equal((await detail()).text,'')
})

test('explicit test repo, knowledge and exclusions are respected in actual context and tools',async t=>{
  const {f,refs,prompt,repo,resources,memory}=setup(t)
  const path=await repo()
  writeFileSync(join(path,'refund.ts'),'export const refund=888')
  const dir=join(f.path,'check')
  mkdirSync(dir)
  writeFileSync(join(dir,'old.spec.js'),'assert.equal(sum,100)')
  const {id}=await memory('save',{scope:'team',title:'支付约定',text:'按元展示金额'})
  const omit=await memory('save',{scope:'team',title:'退款规则',text:'退款按尾款计算'})
  const original=await resources('catalog')
  const other=await resources('register',{path:dir,locationVersion:original.locationVersion})
  const {version,locationVersion,repo:main,knowledge}=await resources('catalog')
  const file=(await resources('files',{repo:main})).files.find(x=>x.name==='refund.ts')
  const [spec]=(await resources('files',{repo:other.repo,role:'test'})).files
  const config={version,locationVersion,repos:[{id:other.repo,role:'test'}],environments:[],
    include:[spec,knowledge.find(x=>x.id===id)],exclude:[file,knowledge.find(x=>x.id===omit.id)]}
  const saved=await resources('save',config)
  f.ctx.permissionPresets={current:()=>'danger-full-access'}
  f.user('q','根据退款规则验收 refund.ts 代码')
  const text=prompt()
  assert.match(text,/按元展示金额/)
  assert.match(text,/sum,100/)
  assert.doesNotMatch(text,/refund=888|退款按尾款计算/)
  const list=(await refs()).items
  assert.deepEqual(list.map(f=>f.kind).sort(),['knowledge','test'])
  assert.ok(list.every(f=>f.provided&&!f.read&&f.status==='current'))
  await assert.rejects(f.call('group_project',{op:'read',file:'refund.ts'}),/索引/)
  assert.equal((await f.call('group_knowledge',{query:'退款规则'})).total,0)
  assert.match((await f.call('group_project',{op:'read',repo:other.repo,file:spec.name})).text,/sum,100/)
  await resources('save',{...config,include:[],exclude:[...config.exclude,...config.include],
    version:saved.version,locationVersion:saved.locationVersion})
  assert.ok((await refs()).items.every(x=>x.status==='unavailable'))
  assert.doesNotMatch(prompt(),/按元展示金额|sum,100|退款按尾款计算/)
})

test('fully authorized prompts use small excerpts, separate member tasks, and respect opt-out',async t=>{
  const {f,refs,prompt,repo,memory}=setup(t)
  const path=await repo()
  writeFileSync(join(path,'refund.ts'),'export const refund=987')
  writeFileSync(join(path,'refund.test.ts'),'const password="do-not-recall"')
  writeFileSync(join(path,'refund-page.ts'),'const sample="<b>仅供手动核对</b>"')
  await memory('save',{scope:'team',title:'退款说明',text:'退款只能以原币种执行。'})
  f.ctx.permissionPresets={current:()=>'danger-full-access'}
  f.user('stop','不要读取代码，检查 refund.ts')
  assert.doesNotMatch(prompt(),/refund=987/)
  await f.end()
  f.user('q','核对退款接口 refund.ts 代码及测试')
  assert.match(prompt(),/refund=987/)
  assert.doesNotMatch(prompt(),/do-not-recall/)
  await assert.rejects(f.call('group_project',{op:'read',file:'refund.test.ts'}),/凭据/)
  await f.call('group_project',{op:'read',file:'refund-page.ts'})
  const sensitive=(await refs()).items.find(x=>x.name==='refund-page.ts')
  assert.ok(sensitive.read&&!sensitive.preview)
  assert.equal((await refs({id:sensitive.id})).detail.text,'')
  const [job]=await f.send([item('核对退款接口 refund.ts 代码')])
  await f.pending(1)
  const list=(await refs({run:job.run,anchor:undefined})).items
  assert.ok(list.some(x=>x.kind==='knowledge'&&x.provided&&!x.read))
  assert.ok(list.some(x=>x.name==='refund.ts'&&!x.read))
  assert.ok((await refs()).items.every(x=>!x.run))
  await f.deliver(job,'已核对')
})

test('published delivery reads are scoped and withdrawn material cannot be recovered from snapshots',async t=>{
  const {f,identity,prompt,refs}=setup(t)
  const job=await f.room.sessionPost('main',{...identity,target:f.a,text:'编写验收约定'})
  await f.pending(1)
  const name='退款设计.md'
  writeFileSync(join(prepare(f.db,f.calls[0].task),'deliverables',name),'订单可全额退款')
  await f.deliver(job,'deliverables/'+name)
  const m=(await f.room.group.feed('main')).find(m=>m.kind==='reply'&&m.run===job.run)
  f.user('q','请核对交付的退款设计.md')
  assert.match(prompt(),/订单可全额退款/)
  const [file]=(await refs()).items
  assert.equal(file.kind,'delivery')
  assert.equal(file.version,'第 1 版')
  assert.ok(file.provided&&!file.read)
  assert.equal(file.status,'current')
  assert.match((await refs({id:file.id})).detail.text,/全额退款/)
  await f.room.group.mark({...identity,key:m.key,op:'delete',version:m.version,confirmed:true})
  const changed=(await refs({id:file.id})).detail
  assert.equal(changed.status,'unavailable')
  assert.equal(changed.text,'')
})

test('nested repository exclusions apply to the same file via the parent and to in-flight approvals',async t=>{
  const {f,resources,repo,prompt,refs}=setup(t)
  const path=await repo(),dir=join(path,'nested')
  mkdirSync(dir)
  writeFileSync(join(dir,'refund.spec.ts'),'const hidden=3131')
  const {locationVersion}=await resources('catalog')
  const extra=await resources('register',{path:dir,locationVersion})
  const current=await resources('catalog')
  const [file]=(await resources('files',{repo:extra.repo,role:'test'})).files
  const config={version:current.version,locationVersion:current.locationVersion,repos:[{role:'test',id:extra.repo}],
    include:[],exclude:[file],environments:[]}
  f.user('q','检查退款接口代码和 refund.spec.ts')
  f.ctx.approval={request:async()=>{
    await resources('save',config)
    return 'allowed-once'
  }}
  const read=(name,repo)=>f.call('group_project',{op:'read',file:name,repo})
  await assert.rejects(read('nested/refund.spec.ts',current.repo),/已变化/)
  f.ctx.permissionPresets={current:()=>'danger-full-access'}
  assert.doesNotMatch(prompt(),/hidden=3131/)
  assert.deepEqual((await refs()).items,[])
  await assert.rejects(read('nested/refund.spec.ts',current.repo),/索引/)
  await assert.rejects(read('refund.spec.ts',extra.repo),/索引/)
})

test('explicit reads paginate through a long file without splitting unicode or replaying prior pages',async t=>{
  const {f,repo}=setup(t)
  const path=await repo()
  const text='测试文本'.repeat(2999)+'abc🚀完成'
  writeFileSync(join(path,'refund.md'),text)
  f.user('q','查看仓库内的 refund.md 文档')
  f.ctx.permissionPresets={current:()=>'danger-full-access'}
  const read=offset=>f.call('group_project',{op:'read',file:'refund.md',offset})
  const first=await read(0),second=await read(first.next)
  assert.equal(first.next,11999)
  assert.equal(second.next,undefined)
  assert.equal(first.text+second.text,text)
  await assert.rejects(read(12000),/位置/)
})

test('pinning a specific user delivery keeps the selected original, not the newest namesake',async t=>{
  const {f,resources,identity,prompt,refs}=setup(t)
  const name='验收资料.md'
  async function post(body){
    const n=f.calls.length
    const job=await f.room.sessionPost('main',{...identity,target:f.a,text:'记录文档',file:{name,data:Buffer.from(body).toString('base64')}})
    await f.pending(n+1)
    await f.deliver(job,'已收到')
  }
  await post('首版内容')
  await post('新版内容')
  const {version,locationVersion,deliveries}=await resources('catalog')
  const pinned=deliveries.find(d=>d.name===name&&d.ordinal===1)
  assert.ok(pinned)
  await resources('save',{version,locationVersion,repos:[],environments:[],include:[pinned],exclude:[]})
  f.user('q','请核对交付的验收资料.md')
  const result=prompt()
  assert.match(result,/首版内容/)
  assert.doesNotMatch(result,/新版内容/)
  const [ref]=(await refs()).items
  assert.equal(ref.version,'第 1 版')
  assert.equal(ref.status,'current')
})
