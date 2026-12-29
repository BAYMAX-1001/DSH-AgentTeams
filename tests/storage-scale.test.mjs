import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,mkdirSync,readFileSync,realpathSync,rmSync,writeFileSync,renameSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {storageRoots} from '../plugin/storage.js'
import {Store} from '../plugin/store.js'
import {prepare} from '../plugin/files.js'

function paths(t){
  const home=realpathSync(mkdtempSync(join(tmpdir(),'at-storage-test-')))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const settings=join(home,'agent-teams-storage.json')
  const set=value=>writeFileSync(settings,JSON.stringify(value))
  const files=join(home,'生成与交付'),database=join(home,'数据库')
  for(const dir of [files,database])mkdirSync(dir)
  return {home,set,settings,files,database}
}
test('opt-in database and file roots persist independently, never fall back to a blank database',t=>{
  const {home,set,files,database,settings}=paths(t)
  const state=join(home,'agent-teams-local')
  assert.deepEqual(storageRoots(home),{files:state,database:state,state})
  for(const bad of [{files:'../escape'},{database:'relative'},{db:database},{files:join(home,'missing')}]){
    set(bad)
    assert.throws(()=>storageRoots(home))
  }
  set({files,database})
  const paths1=storageRoots(home)
  const db=new Store(paths1.files,paths1.database)
  paths1.pin()
  db.sql("INSERT INTO profiles VALUES('self','agent','self',1,'{}')")
  db.setPortrait('self','face-2')
  const output=join(prepare(db,{id:'test',snap:{kind:'team',id:'t'}}),'deliverables','结果.txt')
  writeFileSync(output,'verified')
  assert.equal(output,join(files,'workspaces','teams','t','test','deliverables','结果.txt'))
  db.close()
  const keys=storageRoots(home)
  const check=new Store(keys.files,keys.database)
  assert.equal(check.portrait('self'),'face-2')
  assert.equal(readFileSync(output,'utf8'),'verified')
  check.close()
  assert.equal(existsSync(join(state,'teams.sqlite')),false)
  set({files})
  assert.throws(()=>storageRoots(home))
  renameSync(settings,settings+'.off')
  assert.throws(()=>storageRoots(home))
  renameSync(settings+'.off',settings)
  set({files,database})
  renameSync(join(database,'teams.sqlite'),join(database,'away.sqlite'))
  assert.throws(()=>storageRoots(home))
})
test('a populated default root cannot silently switch stores',t=>{
  const {home,set,files,database}=paths(t)
  const {state}=storageRoots(home)
  const db=new Store(state)
  prepare(db,{id:'test',snap:{kind:'team',id:'t'}})
  db.close()
  for(const config of [{database},{files},{files,database}]){
    set(config)
    assert.throws(()=>storageRoots(home),/原数据库|旧工作目录/)
  }
})
test('a process exiting in an open SQLite transaction preserves only committed receipts',t=>{
  const {home}=paths(t)
  const base=join(home,'state')
  const attempts=Number(process.env.CRASH_PRESSURE||2)
  assert.ok(Number.isInteger(attempts)&&attempts>=1&&attempts<=128)
  const script=[
    "import {Store} from "+JSON.stringify(new URL('../plugin/store.js',import.meta.url).href),
    "const db=new Store(process.argv[1])",
    "const insert=id=>db.sql('INSERT INTO profiles VALUES(?,?,?,?,?)',id,'agent',id,1,'{}')",
    "db.tx(()=>insert('done'+process.argv[2]))",
    "db.tx(()=>{insert('interrupted');process.exit(81)})"
  ].join('\n')
  for(let i=0;i<attempts;i++){
    const child=spawnSync(process.execPath,['--input-type=module','-e',script,base,String(i)],{encoding:'utf8',windowsHide:true,timeout:20000})
    assert.equal(child.status,81,child.stderr)
    const db=new Store(base)
    try{
      assert.equal(db.get('PRAGMA integrity_check').integrity_check,'ok')
      assert.equal(db.get("SELECT 1 FROM profiles WHERE id='interrupted'"),undefined)
      for(let j=0;j<=i;j++)assert.equal(db.get('SELECT revision FROM profiles WHERE id=?','done'+j).revision,1)
    }finally{db.close()}
  }
  t.diagnostic('SQLite WAL interruptions: '+attempts)
})

test('a full database reports SQLITE_FULL after automatic rollback and accepts later transactions',t=>{
  const {home}=paths(t)
  const db=new Store(join(home,'state'))
  try{
    const n=db.get('PRAGMA page_count').page_count
    db.db.exec('PRAGMA max_page_count='+n)
    const insert=id=>db.sql('INSERT INTO profiles VALUES(?,?,?,?,?)',id,'agent',id,1,'{}')
    assert.throws(()=>db.tx(()=>{
      insert('first')
      db.sql("INSERT INTO profiles VALUES('large','agent','large',1,zeroblob(2097152))")
    }),e=>e.errcode===13)
    assert.equal(db.get("SELECT 1 FROM profiles WHERE id='first'"),undefined)
    db.db.exec('PRAGMA max_page_count='+(n+100))
    db.tx(()=>insert('restored'))
    assert.equal(db.get("SELECT revision FROM profiles WHERE id='restored'").revision,1)
    assert.equal(db.get('PRAGMA integrity_check').integrity_check,'ok')
  }finally{db.close()}
})
