// Run separately with DSH_BIN set. The subprocess exits deliberately,
// leaving its real SQLite WAL and the temporary project for the parent.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {host} from './compaction-host.mjs'
import {Store} from '../plugin/store.js'
import {actionGuard} from '../plugin/compaction-actions.js'

const base='one=0\n保留\ntwo=0\n',file='src/shared.txt'
const first=base.replace('one=0','one=1'),last=s=>s.replace('two=0','two=1')
const points=['before','after','receipt']
if(process.argv[2]==='child'){
  const point=process.argv[3]
  assert.ok(points.includes(point))
  const f=await mergeHost({after(){}},{file,base})
  const h=await host(null,{f})
  const [job]=await f.send([{member:'甲',task:'必须修改 '+file+' 首行',writeScopes:[file]}])
  await f.pending(1)
  const member=f.agent(job)
  await Promise.all([f.ok(f.main,'read'),f.ok(member,'read')])
  await f.ok(member,'edit',{old_string:'one=0',new_string:'one=1'})
  for(let i=0;i<6;i++){
    if(i)h.chunks()
    assert.ok(await h.compact())
  }
  h.sync()
  const link={scope:'ws-team',owner:f.team,agent:f.leader,
    workspace:{kind:'team',bindingId:f.room.workspace.route('main').bindingId}}
  const args={file_path:f.pathname,content:last(base)}
  writeFileSync(join(f.path,'context.json'),JSON.stringify({events:f.events,link,args,header:f.main.session.header}))
  const write=f.fs.writeText.bind(f.fs)
  f.fs.writeText=async(...params)=>{
    if(point==='before')process.exit(81)
    const result=await write(...params)
    if(point==='after')process.exit(82)
    return result
  }
  await f.ok(f.main,'write',args)
  process.exit(83)
}else for(let i=0;i<3;i++)for(const [index,point] of points.entries()){
  test('34 leader exits '+point+' round '+i,hostOptions,t=>{
    const root=mkdtempSync(join(tmpdir(),'leader-exit-'))
    t.after(()=>rmSync(root,{recursive:true,force:true}))
    const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'child',point],
      {env:{...process.env,TEMP:root,TMP:root,TMPDIR:root},encoding:'utf8',windowsHide:true,timeout:25000})
    assert.equal(child.status,81+index,child.stderr)
    const dirs=readdirSync(root).filter(name=>/^team-dispatch41-[a-z0-9]{6}$/i.test(name))
    assert.equal(dirs.length,1)
    const path=join(root,dirs[0])
    const {events,link,args,header}=JSON.parse(readFileSync(join(path,'context.json'),'utf8'))
    const actor={session:{id:'main',header,snapshotEvents:()=>events}}
    const expected=point==='before'?first:last(first)
    for(let r=0;r<2;r++){
      const db=new Store(path)
      try{
        assert.equal(db.get('PRAGMA integrity_check').integrity_check,'ok')
        assert.equal(db.get('SELECT count(*) n FROM group_writer_checks WHERE run IS NULL').n,point==='receipt'?0:1)
        const guard=actionGuard(db)
        for(let j=0;j<32;j++){
          const denied=guard.check(link,{agent:actor,name:'write',arguments:args,callId:'new-'+j})
          assert.match(denied,point==='receipt'?/已有成功回执/:/未确认/)
        }
        assert.equal(readFileSync(join(path,'repo',file),'utf8'),expected)
      }finally{db.close()}
    }
  })
}
