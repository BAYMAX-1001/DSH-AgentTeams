import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync,renameSync,realpathSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {fixture,item} from './dispatch-fixture.mjs'
import {locations,saveLocation} from '../plugin/browser-locations.js'
import {repositoryBinding,repositoryHint} from '../plugin/repository-binding.js'
import {gitAddress,repository,rememberCheckout} from '../plugin/browser-locations.js'
import {gitRun,syncRepository} from '../plugin/repository-git.js'

const git='https://example.invalid/team/sample.git'
const folder=(f,name)=>{
  const dir=join(f.path,name)
  mkdirSync(dir)
  return realpathSync.native(dir)
}
function setup(t){
  const f=fixture(t)
  const route=(id='main')=>f.room.group.current(id)
  const target=id=>{
    const r=route(id)
    return {session:r.session,bindingId:r.bindingId,team:r.team}
  }
  const read=(id='main')=>repositoryBinding(f.room,{op:'status',...target(id)})
  const save=async(scope,p,id='main')=>repositoryBinding(f.room,{op:'save',...target(id),scope,
    revision:(await read(id)).revision,confirmed:true,...p})
  return {f,route,read,save,target}
}

test('chat > workspace > git, shared homepage and no cross-chat promotion on save or restart',async t=>{
  const {f,read,save,target,route}=setup(t)
  const a=folder(f,'本地 A'),b=folder(f,'工作区 B')
  const call=async(op,p)=>{
    const r=f.room.group.current('main')
    f.db.tx(()=>saveLocation(f.room,r,{...p,op}))
    return locations(f.room,r)
  }
  assert.equal((await read()).source,'none')
  assert.equal((await save('workspace',{git,repo:''})).source,'git')
  assert.throws(()=>repository(f.room,route()),/Git/)
  const stale=await read('other')
  assert.equal((await save('workspace',{git,path:b})).current.path,b)
  await assert.rejects(save('session',{revision:stale.revision,path:a},'other'),/变化/)
  const selected=await save('session',{path:a})
  assert.equal(selected.current.url,git)
  assert.equal(selected.current.path,a)
  assert.equal(repository(f.room,route('other')),b)
  assert.equal(repository(f.room,route()),a)
  const url='http://localhost:4080/'
  const state=await call('saveLocation',{locationVersion:selected.locationVersion,url,repo:selected.repo,confirmed:true})
  assert.equal(state.workspaceRepo,selected.workspaceRepo)
  assert.equal((await read('other')).homeUrl,url)
  await assert.rejects(call('removeLocation',{locationVersion:state.locationVersion,repo:selected.repo,confirmed:true}),/会话绑定/)
  await f.restart()
  assert.equal((await read()).current.path,a)
  assert.equal((await read('other')).current.path,b)
  assert.equal((await save('session',{repo:''})).current.path,b)
  const remote=await save('workspace',{git,repo:''})
  assert.equal(remote.source,'git')
  f.db.tx(()=>rememberCheckout(f.room,route(),git,a))
  assert.equal(repository(f.room,route('other')),a)
  assert.equal((await read()).current.url,git)
  assert.equal((await save('workspace',{git:git+'2',repo:''})).current.path,undefined)
  assert.equal((await read()).homeUrl,url)
})

test('role and version fences refuse other sessions, inaccessible paths and implicit fallback',async t=>{
  const {f,read,save,target,route}=setup(t)
  const a=folder(f,'temporary'),before=await read()
  await assert.rejects(save('session',{confirmed:false,path:a}))
  await assert.rejects(repositoryBinding(f.room,{...target(),op:'status',team:'foreign'}))
  await assert.rejects(save('session',{path:a,revision:before.revision},'other'))
  await save('workspace',{repo:'',git})
  await save('session',{path:a})
  renameSync(a,a+'-moved')
  assert.equal((await read()).current.unavailable,true)
  assert.throws(()=>repository(f.room,route()),/不存在/)
  assert.match(repositoryHint(f.room,route()),/已失效/)
  assert.equal((await save('session',{repo:''})).source,'git')
})

test('leader and member inherit only their own chat repository, no model-supplied path or forced updates',async t=>{
  const {f,save,route}=setup(t)
  const a=folder(f,'my-project')
  writeFileSync(join(a,'index.js'),'console.log(1)')
  await save('workspace',{git,repo:''})
  await save('session',{path:a})
  f.user('request','分析代码，不要拉取代码')
  assert.deepEqual(await f.call('group_repository',{op:'status'}),{path:a,source:'session',url:git})
  await assert.rejects(f.call('group_repository',{op:'pull'}),/未授权/)
  assert.ok(f.room.group.leaderContext(f.ctx.agents.get('main').session).includes(JSON.stringify(a)))
  assert.ok(!repositoryHint(f.room,route('other')).includes(JSON.stringify(a)))
  await f.send([item('核对代码')])
  await f.pending(1)
  assert.ok(f.calls[0].prompt.includes(JSON.stringify(a)))
  f.calls[0].output.resolve('已核对')
  await f.end('已接单')
})

test('project context ranks nested code paths without loading contents, hidden paths or another chat repository',async t=>{
  const {f,save}=setup(t)
  const a=folder(f,'active'),b=folder(f,'fallback')
  for(const dir of ['src','node_modules','.git','secrets']){
    mkdirSync(join(a,dir))
    writeFileSync(join(a,dir,'refundController.ts'),'private-body')
  }
  writeFileSync(join(a,'index.js'),'private-body')
  writeFileSync(join(b,'refundOther.ts'),'other')
  await save('workspace',{git,path:b})
  await save('session',{path:a})
  const prompt=()=>f.room.group.leaderContext(f.ctx.agents.get('main').session)
  f.user('msg','分析 refund 接口代码')
  assert.match(prompt(),/paths":\["src\/refundController.ts"/)
  assert.doesNotMatch(prompt(),/private-body|node_modules|\.git\/|secrets|refundOther/)
  await f.send([item('检查 refund 的代码')])
  await f.pending(1)
  assert.match(f.calls[0].prompt,/src\/refundController.ts/)
  f.calls[0].output.resolve('已核对')
  await f.end('已接单')
  f.user('skip','不用查仓库，分析 refund 方案')
  assert.doesNotMatch(prompt(),/refundController/)
})

test('sync tool requires a current direct request, honors DSH permission, revalidates after approval',async t=>{
  const {f,save}=setup(t)
  const a=folder(f,'local')
  writeFileSync(join(a,'x.txt'),'keep')
  await save('workspace',{git,path:a})
  f.user('query','分析代码')
  await assert.rejects(f.call('group_repository',{op:'pull'}),/本轮明确/)
  await assert.rejects(f.call('group_repository',{op:'prepare'}),/授权/)
  f.ctx.permissionPresets={current:()=>'read-only'}
  await assert.rejects(f.call('group_repository',{op:'prepare'}),/只读/)
  f.ctx.permissionPresets.current=()=>'workspace-write'
  f.ctx.approval={async request(){
    await save('session',{repo:'work'})
    return 'allowed-once'
  }}
  await assert.rejects(f.call('group_repository',{op:'prepare'}),/变化/)
  await f.end('回答')
  await assert.rejects(f.call('group_repository',{op:'prepare'}),/本轮/)
  f.user('pull','修改代码前先拉取最新的代码')
  await save('session',{repo:''})
  f.ctx.permissionPresets.current=()=>'danger-full-access'
  await assert.rejects(f.call('group_repository',{op:'pull'}),/非空/)
  assert.equal(readFileSync(join(a,'x.txt'),'utf8'),'keep')
  await f.end('已中止')
  f.user('unrelated','总结今天的会议')
  await assert.rejects(f.call('group_repository',{op:'prepare'}),/本轮没有/)
  await f.end('已总结')
  f.user('edit','更新代码里的文案')
  await assert.rejects(f.call('group_repository',{op:'pull'}),/本轮明确/)
  await f.end('已检查')
  f.user('negative','不需要拉最新代码')
  await assert.rejects(f.call('group_repository',{op:'pull'}),/未授权/)
})

test('git addresses allow HTTPS and SSH but not credentials, local paths, arguments or shell syntax',()=>{
  for(const url of [git,'ssh://git@example.org:2222/org/project','git@example.org:org/project.git',''])assert.equal(gitAddress(url),url)
  for(const url of ['file:///tmp/repo','https://name:pass@example.org/org/repo','https://example.org/r?a=abc',
    'https://example.org/repo#target','--help','git@host:/../foo','git@host:repo;pwd','https://example.org/abc%0afoo',
    'ssh://git:pass@example.org/repo','ext::command'])assert.throws(()=>gitAddress(url),/HTTPS/)
})

test('real Git clone, fast-forward, idempotent pull, mismatches, dirty and divergent trees',async t=>{
  const {f}=setup(t)
  const origin=folder(f,'remote')
  const run=(cwd,...args)=>execFileSync('git',['-c','user.name=test','-c','user.email=test@example.invalid','-c','commit.gpgSign=false',...args],{
    cwd,windowsHide:true,stdio:['ignore','pipe','pipe'],encoding:'utf8'}).trim()
  run(origin,'init','-b','main')
  function commit(cwd,text){
    writeFileSync(join(cwd,'file.txt'),text)
    run(cwd,'add','file.txt');run(cwd,'commit','-m',text)
    return run(cwd,'rev-parse','HEAD')
  }
  const initial=commit(origin,'start')
  // Substitute only the remote transport. No network, system credentials or
  // other repository is used. Local inspections and merges run through gitRun.
  const local=async(cwd,args,signal)=>{
    if(args[0]==='clone'||args[0]==='fetch'){
      const text=run(cwd,...args.map(v=>v===git?origin:v))
      if(args[0]==='clone')run(cwd,'remote','set-url','origin',git)
      return text
    }
    return gitRun(cwd,args,signal)
  }
  const sync=(path,op='pull',url=git)=>syncRepository(f.path,'fixture',{path,url},op,()=>{},undefined,local)
  const {path,head}=await sync(undefined,'prepare')
  assert.equal(head,initial)
  const latest=commit(origin,'updated')
  await sync(path,'prepare')
  assert.equal(run(path,'rev-parse','HEAD'),initial)
  await assert.rejects(sync(path,'pull',git+'2'),/不一致/)
  assert.equal((await sync(path)).head,latest)
  assert.equal(readFileSync(join(path,'file.txt'),'utf8'),'updated')
  assert.match((await sync(path)).status,/已是最新/)
  commit(origin,'third')
  writeFileSync(join(path,'file.txt'),'manual')
  await assert.rejects(sync(path),/未提交/)
  assert.equal(readFileSync(join(path,'file.txt'),'utf8'),'manual')
  const own=commit(path,'my-commit')
  await assert.rejects(sync(path),/分叉/)
  assert.equal(run(path,'rev-parse','HEAD'),own)
  const empty=folder(f,'空目录')
  assert.equal((await sync(empty,'prepare')).path,empty)
  run(empty,'checkout','--detach')
  await assert.rejects(sync(empty),/未检出/)
})
