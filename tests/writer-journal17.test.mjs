import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'
import {Store} from '../plugin/store.js'
import {writerHistory} from '../plugin/writer-history.js'

const file='src/orders.txt',base='first=old\nmiddle\nlast=old\n'
const first=base.replace('first=old','first=new')
const last=text=>text.replace('last=old','last=new')
async function peer(t,{cross=false,nativePolicy=true}={}){
  const f=await mergeHost(t,{file,base,nativePolicy})
  const session=cross?'other':'main'
  if(cross){
    const route=f.room.group.current(session)
    f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
      locationVersion:locations(f.room,route).locationVersion}))
  }
  const job=await f.room.sessionPost(session,{text:'@甲 修改 '+file+' 的首行',writeScopes:[file]})
  await f.pending(1)
  const actor=f.agent(job)
  actor.session.header.parentSession=session
  await Promise.all([f.ok(f.main,'read'),f.ok(actor,'read')])
  const file_path=join(f.repo,'src','notes.txt')
  writeFileSync(file_path,'private notes\n')
  await f.ok(actor,'read',{file_path})
  if(nativePolicy)await f.ok(actor,'edit',{old_string:'first=old',new_string:'first=new'})
  else await f.ok(actor,'write',{content:first})
  assert.equal((await f.deliver(job,'首行已更新')).status,'done')
  await f.end('已更新')
  assert.equal(f.text(),first)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_readers').n,1)
  assert.equal(f.db.get('SELECT count(*) n FROM group_writer_journal').n,1)
  return {f,job}
}

for(const cross of [false,true])for(const nativePolicy of [false,true])
test('17 restarted leader preserves delivered edits '+JSON.stringify({cross,nativePolicy}),hostOptions,async t=>{
  const {f,job}=await peer(t,{cross,nativePolicy})
  await f.restart()
  assert.equal(f.db.get('SELECT status FROM threads WHERE run=?',job.run).status,'done')
  const stale=()=>f.run(f.main,'write',{content:last(base)})
  assert.match((await stale()).error.message,/先用 read/)
  await f.ok(f.main,'read',{limit:1})
  assert.match((await stale()).error.message,/完整读取/)
  await f.ok(f.main,'read',{offset:2})
  assert.match((await stale()).error.message,/edit/)
  assert.equal(f.text(),first)
  await f.ok(f.main,'write',{content:last(first)})
  assert.equal(f.text(),last(first))
  await f.restart()
  await f.ok(f.main,'read')
  assert.match((await stale()).error.message,/edit/)
  assert.equal(f.text(),last(first))
  await f.ok(f.main,'edit',{old_string:'first=new',new_string:'first=reviewed'})
  assert.equal(f.text(),last(first).replace('first=new','first=reviewed'))
})

for(const leader of [true,false])
test('17 reading 514 targets still admits fresh reads and preserves peers, leader='+leader,
  {...hostOptions,timeout:120000},async t=>{
    const {f}=await peer(t)
    let actor=f.main
    if(!leader){
      const job=await f.room.sessionPost('main',{text:'@乙 修改 '+file+' 的末行',writeScopes:[file]})
      await f.pending(2)
      actor=f.agent(job)
    }
    const address=i=>join(f.repo,'src','other'+i+'.txt')
    for(let i=1;i<=514;i++){
      const file_path=address(i)
      writeFileSync(file_path,'old\n')
      await f.ok(actor,'read',{file_path})
      if(leader&&i>=511){
        await f.ok(actor,'write',{file_path,content:'new\n'})
        assert.equal(readFileSync(file_path,'utf8'),'new\n')
      }
    }
    if(leader){
      await f.ok(actor,'read')
      assert.match((await f.run(actor,'write',{content:base})).error.message,/edit/)
      assert.equal(f.text(),first)
      // The in-process leader still has a verified origin and can merge.
      const merged=await f.ok(actor,'write',{content:last(base)})
      assert.match(JSON.stringify(merged.content),/已自动合并/)
      assert.equal(f.text(),last(first))
    }
    const file_path=leader?address(1):f.pathname
    for(let i=0;i<3;i++){
      const content=(leader?'':first)+'revision '+i+'\n'
      await f.ok(actor,'read',{file_path})
      await f.ok(actor,'write',{file_path,content})
      assert.equal(readFileSync(file_path,'utf8'),content)
    }
  })

const oldReader={target:'hidden/path/orders.txt',stamp:'version-one',owner:'main:private',session:{}}
const writer={...oldReader,owner:'private-member',token:7}
const readerId='private-binding'
for(const committed of [true,false])
test('17 a process exits '+(committed?'after':'during')+' a range receipt',t=>{
  const path=mkdtempSync(join(tmpdir(),'journal17-'))
  const child=[
    "import {Store} from "+JSON.stringify(new URL('../plugin/store.js',import.meta.url).href),
    "import {writerHistory} from "+JSON.stringify(new URL('../plugin/writer-history.js',import.meta.url).href),
    "const db=new Store(process.argv[1]),journal=writerHistory(db)",
    "const p="+JSON.stringify(writer)+",exec={name:'write'}",
    "journal.observe("+JSON.stringify(oldReader)+","+JSON.stringify(readerId)+")",
    "journal.observe(p,'worker')",
    "if(!journal.prepare(p,'worker',exec,"+JSON.stringify(base)+","+JSON.stringify(first)+"))process.exit(1)",
    "db.tx(()=>journal.reserve(p))",
    "db.tx(()=>{journal.record(p,exec,{...p,stamp:'version-two'});if(!"+committed+")process.exit(72)})",
    "process.exit(71)"
  ].join('\n')
  let db
  t.after(()=>{db?.close();rmSync(path,{recursive:true,force:true})})
  const result=spawnSync(process.execPath,['--input-type=module','-e',child,path],{encoding:'utf8',windowsHide:true,timeout:20000})
  assert.equal(result.status,committed?71:72,result.stderr)
  db=new Store(path)
  const h=writerHistory(db),p={...oldReader,stamp:'version-two',session:{}}
  const ranges=db.all('SELECT * FROM group_writer_ranges')
  assert.equal(ranges.length,committed?1:0)
  assert.equal(db.get('SELECT pending FROM group_writer_journal').pending,committed?null:writer.token)
  const records=[ranges,db.all('SELECT * FROM group_writer_journal'),db.all('SELECT * FROM group_writer_readers')]
  assert.doesNotMatch(JSON.stringify(records),/private|hidden|orders|version-|first=|middle|last=/)
  for(let i=0;i<514;i++)h.observe({...p,target:'file-'+i},'id-'+i)
  h.observe(p,readerId)
  const mayWrite=text=>h.prepare(p,readerId,{name:'write'},first,text)
  assert.equal(mayWrite(last(base)),false)
  assert.equal(mayWrite(last(first)),committed)
  assert.equal(h.prepare(p,readerId,{name:'edit'},first,base),true)
  if(committed){
    db.sql('DELETE FROM group_writer_ranges')
    h.observe(p,readerId)
    assert.equal(mayWrite(last(first)),false)
    assert.equal(mayWrite(last(base)),false)
  }
})
