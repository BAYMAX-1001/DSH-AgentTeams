import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFileSync,mkdirSync,writeFileSync,statSync,mkdtempSync,appendFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes,randomUUID} from 'node:crypto'
import {constants,zstdCompressSync} from 'node:zlib'
import {tailHint} from '../plugin/sidebar-tail.js'
import {fixture} from './dispatch-fixture.mjs'
import {listActivity} from '../plugin/session-activity.js'

const source=readFileSync(new URL('../frontend/sessions/activity.js',import.meta.url),'utf8')
test('folding preserves paint only, no bindings, menus, room reads or extended lease',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  let result,now
  const ui=runInNewContext(source+';({watchActivity56,pollActivity56,followActions143,initialBadge56,activity56})',{
    document:Object.assign(new EventTarget(),{hidden:true}),AbortController,setTimeout,clearTimeout,Date,
    api:async()=>result,localStorage:{getItem(){},setItem(){}}
  })
  const mount=()=>ui.watchActivity56('test',v=>now=v)
  const saved={session:'test',team:'SECRET',bindingId:'route',state:'done',badgeVersion:'a'.repeat(64),items:[{name:'SECRET'}]}
  const send=async row=>{
    result={background:true,entries:row?[row]:[]}
    await ui.pollActivity56()
  }
  let off=mount()
  assert.equal(now.loading,true)
  await send(saved)
  off()
  assert.equal(ui.activity56.size,0)
  for(let i=0;i<10;i++){
    off=mount()
    assert.equal(now.preview.state,'done')
    assert.doesNotMatch(JSON.stringify(now),/SECRET|route/)
    assert.equal(ui.followActions143({sessionId:'test'}).length,0)
    off()
    t.mock.timers.tick(6000)
  }
  assert.equal(ui.initialBadge56('test').preview,undefined)
  off=mount()
  const quick={...saved,state:'checking',preview:{state:'done',pending:0,provisional:true}}
  await send(quick)
  off()
  assert.equal(ui.initialBadge56('test').preview?.provisional,true)
  t.mock.timers.tick(15001)
  assert.equal(ui.initialBadge56('test').preview,undefined)
  for(const row of [null,{...saved,state:'running'},{...saved,state:'checking',discardBadge:true},
    {...saved,state:'checking',historyUnavailable:true},{...saved,state:'checking',badgeVersion:'b'.repeat(64)}]){
    off=mount();await send(saved);off()
    off=mount();assert.equal(now.preview.state,'done')
    await send(row);off()
    assert.equal(ui.initialBadge56('test').preview,undefined)
  }
})

test('a removed workspace returns only the optional detached marker and archives stay hidden',async t=>{
  const f=fixture(t)
  const stored=f.ctx.workspaceRegistry
  f.ctx.workspaceRegistry={get(){},archivedSessionIds:[]}
  const poll=async(...args)=>(await listActivity(f.room,['main'],true,...args)).entries
  assert.deepEqual(await poll(false,true),[])
  assert.deepEqual(await poll(true),[])
  assert.deepEqual(await poll(true,true),[{session:'main',state:'detached',items:[]}])
  f.ctx.workspaceRegistry.archivedSessionIds.push('main')
  assert.deepEqual(await poll(true,true),[])
  f.ctx.workspaceRegistry=stored
})

test('bounded JSONL preview accepts only a stable checked local cut, falls back on truncation, paths, limits and gaps',async t=>{
  const root=mkdtempSync(join(tmpdir(),'sidebar26-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const id='session-'+randomUUID(),dir=join(root,'project',id)
  mkdirSync(dir,{recursive:true})
  const path=join(dir,'session.v4.jsonl.zstd'),header={id}
  const pack=s=>zstdCompressSync(s,{params:{[constants.ZSTD_c_checksumFlag]:1}})
  const previous=pack(randomBytes(72000))
  const data=seq=>pack(JSON.stringify({type:'turn/end',seq})+'\n')
  const put=last=>writeFileSync(path,Buffer.concat([previous,data(44),last]))
  put(data(45))
  const info=()=>{
    const s=statSync(path,{bigint:true})
    return {location:{kind:'jsonl',path},sizeBytes:Number(s.size),header,revision:[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':')}
  }
  const signal=new AbortController().signal
  const run=(meta=info(),cut=root)=>tailHint({root:cut,stat:async()=>meta},id,signal,r=>r.length)
  assert.equal(await run(),2)
  assert.equal(await run({...info(),header:{id,parentSession:'other'}}),undefined)
  assert.equal(await run(info(),join(root,'wrong')),undefined)
  const stale=info()
  appendFileSync(path,data(46))
  assert.equal(await run(stale),undefined)
  put(data(47))
  assert.equal(await run(),undefined)
  put(data(45).subarray(0,-3))
  assert.equal(await run(),undefined)
  put(pack(JSON.stringify({seq:45,type:'step/start',text:'x'.repeat(530000)})+'\n'))
  assert.equal(await run(),undefined)
})

test('leader distinguishes full access from task scope and does not repeatedly ask for granted operations',t=>{
  const f=fixture(t)
  const g=f.room.group,r=g.current('main')
  const prompt=()=>g.leaderPrompt(f.team,'main',r.bindingId)
  let mode='danger-full-access'
  const get=f.ctx.get?.bind(f.ctx)
  f.ctx.get=name=>name==='permissionPresets'?{current:()=>mode}:get?.(name)
  assert.match(prompt(),/完全访问不扩大任务范围/)
  assert.doesNotMatch(prompt(),/遇到敏感操作、权限、预算/)
  mode='read-only'
  assert.doesNotMatch(prompt(),/当前 DSH 为完全访问/)
  assert.match(prompt(),/保留 awaitingUser/)
})
