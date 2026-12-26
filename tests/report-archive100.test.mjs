import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdirSync,writeFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {acceptanceLibrary} from '../plugin/report-archive.js'
import {getTeamsState,setTeamsState} from '../plugin/state.js'

test('fresh workspace has no scheduled checks and does not create old tables by listing files',async t=>{
  const f=fixture(t),r=f.room.group.current('main')
  assert.deepEqual(await acceptanceLibrary(f.room,r),{items:[],more:false})
  assert.equal(f.db.get("SELECT count(*) n FROM sqlite_master WHERE name IN ('qa_deliveries','qa_assignments','browser_checks','browser_projects','requirement_reviews')").n,0)
})
test('read-only archive returns persisted files, scopes records, merges duplicate ids and rejects invalid paths',async t=>{
  const f=fixture(t),r=f.room.group.current('main'),key=JSON.stringify([r.workspaceId,r.workspace,r.team])
  f.db.db.exec(`CREATE TABLE qa_documents(id TEXT PRIMARY KEY,scope TEXT,session TEXT,binding TEXT,cases_md TEXT,design_md TEXT);
    CREATE TABLE qa_deliveries(id TEXT PRIMARY KEY,scope TEXT,session TEXT,binding TEXT,checked INTEGER,content TEXT);
    CREATE TABLE browser_checks(id TEXT PRIMARY KEY,scope TEXT,summary TEXT);
    CREATE TABLE browser_report_text(id TEXT,name TEXT,content TEXT,PRIMARY KEY(id,name));`)
  const fetch=(fields={})=>acceptanceLibrary(f.room,{...r,...fields})
  f.db.sql('INSERT INTO qa_documents VALUES(?,?,?,?,?,?)','doc',key,r.session,r.bindingId,'用例','设计')
  for(const id of ['doc','a'])f.db.sql('INSERT INTO qa_deliveries VALUES(?,?,?,?,?,?)',id,key,r.session,r.bindingId,3,JSON.stringify({id}))
  for(const id of ['a','b','foreign']){
    f.db.sql('INSERT INTO browser_checks VALUES(?,?,?)',id,key,JSON.stringify({id,session:id==='foreign'?'elsewhere':r.session,bindingId:r.bindingId,started:1,design:true,status:'done',rounds:[]}))
  }
  f.db.sql('INSERT INTO browser_report_text VALUES(?,?,?)','a','report.md','历史结果')
  const dir=join(f.db.base,'browser-reports','b')
  mkdirSync(dir,{recursive:true})
  writeFileSync(join(dir,'report.html'),'<h1>历史</h1>')
  assert.deepEqual((await fetch()).items.map(i=>i.id),['doc','a','b'])
  assert.equal((await fetch({id:'a',name:'report.md'})).text,'历史结果')
  assert.equal((await fetch({id:'b',name:'report.html'})).text,'<h1>历史</h1>')
  assert.equal((await fetch({id:'doc',name:'cases.md'})).text,'用例')
  for(const fields of [{bindingId:'bad'},{team:'bad'},{id:'foreign',name:'report.md'},{id:'a',name:'../report.md'},{id:'../b',name:'report.html'}])await assert.rejects(fetch(fields))
  assert.equal(f.calls.length,0)
})
test('duplicate load marker never exposes the team database or runtime to other plugins',()=>{
  const state={db:{},team:{},version:'local'}
  try{
    setTeamsState(state)
    assert.equal(getTeamsState(),state)
    assert.deepEqual(globalThis[Symbol.for('dsh.agent-teams-local.state')],{version:'local'})
  }finally{setTeamsState(undefined)}
  const plugin=new URL('../plugin/',import.meta.url)
  for(const name of readdirSync(plugin).filter(n=>n.endsWith('.js'))){
    const src=readFileSync(new URL(name,plugin),'utf8')
    assert.equal(/dsh\.browser\.acceptance|group_acceptance|dsh-browser-local|测试工程师模板|需求审查智能体|测试与验收/.test(src),false,name)
  }
})
