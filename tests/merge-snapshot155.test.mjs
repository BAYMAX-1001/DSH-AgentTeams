import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mergeBridge} from '../plugin/group-merge-bridge.js'
import {hostOptions,mergeHost} from './merge-host-fixture.mjs'

const padding='x'.repeat(1023)+'\n'
const body=padding.repeat(960)
const file='src/orders.txt'
const names=[...'甲乙丙丁戊己庚辛壬']

test('155 a shared 960 KiB base survives nine readers, but their observed line ranges do not combine',
  {...hostOptions,timeout:90000},async t=>{
    const rows=names.map((_,i)=>'row['+i+']=before')
    const contents=()=>body+rows.join('\n')+'\n'
    const f=await mergeHost(t,{base:contents(),file,extras:names.slice(2)})
    const jobs=[]
    for(let i=0;i<names.length;i+=3)
      jobs.push(...await f.send(names.slice(i,i+3).map(member=>({member,task:'修改 '+file+' 中的第 '+names.indexOf(member)+' 项',writeScopes:[file]}))))
    await f.pending(names.length)
    const actors=jobs.map(f.agent)
    for(const [i,a] of actors.entries())await f.ok(a,'read',i?{offset:961,limit:9}:{})
    const fresh=contents()
    // The oldest reader must be able to advance the chain. A second
    // reader cannot borrow its full-file proof even on the same version.
    const denied=await f.run(actors[1],'write',{content:fresh.replace(rows[1],'overwrite')})
    assert.equal(denied.isError,true)
    assert.equal(f.text()===fresh,true)
    for(const [i,a] of actors.entries()){
      const old_string=rows[i],new_string='row['+i+']=after'
      await f.ok(a,'edit',{old_string,new_string})
      rows[i]=new_string
      assert.equal(f.text()===contents(),true,'edit '+i)
    }
    assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,0)
  })

// Test cache eviction using witnessed provider reads without creating
// separate SQLite stores for each domain. Intentionally omit cover() so
// evidence() can come only from each reader's retained, authorized base.
function cache(t){
  const root=realpathSync.native(mkdtempSync(join(tmpdir(),'merge-snapshot-')))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const target=join(root,'orders.txt'),data=Buffer.from(body)
  writeFileSync(target,data)
  const provider={targetKey:target}
  const fs={resolve:async()=>provider,stat:async()=>({type:'file',size:data.length,version:'version'}),
    processPath:()=>target,readBytes:async()=>data}
  const ctx={fs,tools:{execute(){}},emit(){},waterfall(){},on(name,cb){
    if(name==='fs/observed')this.observe=cb
  }}
  const bridge=mergeBridge(ctx,p=>!p.denied)
  const add=async(owner,domain='shared')=>{
    const p={owner,reader:'reader-'+owner,sid:'session-'+owner,mergeDomain:domain,key:root,root,target,
      original:target,observed:'orders.txt',stamp:target+'\0version\0'}
    const exec={name:'read',signal:new AbortController().signal,agent:{}}
    ctx.observe(provider,{kind:'present',version:'version'},exec)
    assert.equal((await bridge.capture(p,exec,{},()=>p))===body,true)
    return p
  }
  return {add,has:p=>bridge.evidence(p,{},true),bridge}
}

test('155 each reader is private, the last release recovers capacity and unrelated domains stay separate',async t=>{
  const {add,has,bridge}=cache(t)
  const a=await add('a'),b=await add('b')
  assert.equal(has({...a,reader:'unknown'}),false)
  assert.equal(has({...a,mergeDomain:'foreign'}),false)
  assert.equal(has({...a,sid:b.sid}),false)
  bridge.invalidate(a)
  assert.equal(has(a),false)
  assert.equal(has(b),true)
  for(let i=0;i<12;i++){
    const c=await add('temporary','isolated-'+i)
    bridge.forget(c.owner)
    assert.equal(has(c),false)
  }
  const peers=[]
  for(let i=0;i<7;i++)peers.push(await add('peer'+i,'domain'+i))
  assert.equal(has(b),true)
  await add('extra','domain7')
  assert.equal(has(b),false)
  assert.equal(peers.every(has),true)
})

test('155 reader slot bound is retained even for one shared body and a repeated reader refresh',async t=>{
  const {add,has,bridge}=cache(t)
  const first=await add('0'),second=await add('1')
  for(let i=2;i<256;i++)await add(String(i))
  await add('0')
  assert.equal(has(second),true)
  await add('256')
  assert.equal(has(second),false)
  assert.equal(has(first),true)
  bridge.forget(first.owner)
  assert.equal(has(first),false)
})
