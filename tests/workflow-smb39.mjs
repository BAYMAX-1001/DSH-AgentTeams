// Opt-in only. Set DSH_BIN and DSH_SMB_ROOT (an existing UNC scratch folder).
// Each child runs a separate DSH workflow, SQLite store and native file pipeline.
// No host filesystem adapter or path substitution participates in the write.
import assert from 'node:assert/strict'
import {fork} from 'node:child_process'
import {once} from 'node:events'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename,dirname,join,resolve} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import test from 'node:test'
import {setTimeout as sleep} from 'node:timers/promises'
import {exercise,file,lines,format,entry,done} from './workflow-write-fixture.mjs'

const root=process.env.DSH_SMB_ROOT
const alias=process.env.DSH_SMB_ALIAS
const mode=process.argv[2]
const target=repo=>join(repo,file)
const locks=repo=>join(dirname(target(repo)),'.dsh-agentteams-locks')
function sidecar(repo){
  const files=readdirSync(locks(repo))
  assert.equal(files.length,1)
  const path=join(locks(repo),files[0])
  assert.equal(statSync(path).size,0)
  return path
}
async function barrier(repo,step,size,slot){
  writeFileSync(join(repo,step+slot),'ok')
  const deadline=Date.now()+30000
  for(let n=0;n<size;n++)while(!existsSync(join(repo,step+n))){
    assert.ok(Date.now()<deadline,'missing '+step+n)
    await sleep(10)
  }
}

// The coordinator probes the same physical lock, optionally through an alias,
// from a different process while the workflow is inside the DSH file primitive.
function probe(repo){
  const db=new DatabaseSync(sidecar(repo))
  try{
    assert.throws(()=>db.exec('PRAGMA busy_timeout=0; PRAGMA journal_mode=MEMORY; BEGIN IMMEDIATE'),
      error=>error.errcode===5)
  }finally{db.close()}
}

async function member(t,{repo,size,slot,scenario,nested}){
  const index=scenario==='conflict'?1:slot+1
  const field=lines[index].split('=')[0],value=field+'='+(slot+1)
  const task=nested?'核对 '+file+' 并安排乙修改对应行。':'必须修改 '+file+' 的 '+field+' 行'
  const report={pid:process.pid,slot}
  const stats=await exercise(t,{sharedRepo:repo,task,unbound:scenario==='unbound',allowConflict:['conflict','unbound'].includes(scenario)},
    async({f,db,parents:[parent],actor,connect,script,child,count})=>{
      const batch=nested?await script(parent,[entry('乙',field)]):null
      const writer=batch?(await child(parent,1,batch))[0]:parent
      const agent=actor(writer),compact=await connect(writer)
      const retries=[]
      const resend=()=>{
        if(batch)for(let i=0;i<4;i++){
          const receipt=batch.submit()
          receipt.catch(()=>{})
          retries.push(receipt)
        }
      }
      const read=async()=>format((await f.ok(agent,'read')).meta.lines.map(line=>line.text))
      resend()
      assert.equal(await read(),format(lines))
      await compact();await compact();await compact()
      resend()
      await barrier(repo,'read',size,slot)
      if(scenario==='gap'&&slot===1){
        // Two distant changes have landed. A different reader on this
        // backend sees both before the middle writer submits its old draft.
        const deadline=Date.now()+30000
        while(![0,2].every(i=>existsSync(join(repo,'wrote'+i)))){
          assert.ok(Date.now()<deadline)
          await sleep(10)
        }
        const latest=await f.ok(f.main,'read')
        assert.equal(latest.meta.lines[1].text,'orders=1')
        assert.equal(latest.meta.lines[3].text,lines[3].replace('=0','=3'))
      }
      f.hold=async()=>{
        const check=once(process,'message')
        process.send('probe')
        const [verified]=await check
        assert.equal(verified,true)
        await sleep(80)
      }
      const [name,args]=slot%2?['write',{content:format(lines.with(index,value))}]:
        ['edit',{old_string:lines[index],new_string:value}]
      const result=await f.run(agent,name,args,AbortSignal.timeout(40000))
      report.ok=!result.isError
      if(scenario==='unbound'){
        assert.equal(report.ok,false)
        assert.match(result.error.message,/无法安全锁定共享文件/)
      }else if(!report.ok){
        assert.equal(scenario,'conflict',result.error?.message)
        assert.match(result.error.message,/冲突/)
      }
      assert.equal(count().commits,Number(report.ok))
      await barrier(repo,'wrote',size,slot)
      if(scenario==='external'){
        if(slot===0){
          assert.equal(f.text().split('\n')[1],'orders=1')
          writeFileSync(f.pathname,f.text().replace('orders=1\n','orders=external\n'))
        }
        await barrier(repo,'overwritten',size,slot)
      }
      await compact()
      assert.equal(await read(),f.text())
      resend()
      if(scenario==='replay'){
        const repeat=await f.run(agent,name,args)
        assert.ok(repeat.isError)
        assert.match(repeat.error.message,/重复执行/)
        assert.equal(count().commits,1)
      }
      const accepted=report.ok&&!(scenario==='external'&&slot===0)
      const delivered=await done(f,writer)
      assert.equal(delivered.status,accepted?'done':'blocked',delivered.audit[0]?.detail)
      if(batch){
        const replies=await Promise.allSettled([batch.promise,...retries])
        assert.equal(replies.length,13)
        for(const r of replies){
          assert.equal(r.status,accepted?'fulfilled':'rejected')
          assert.deepEqual(r.value,replies[0].value)
          assert.equal(r.reason?.message,replies[0].reason?.message)
        }
        if(accepted)await batch.finish()
        await done(f,parent)
      }
      const expected=nested?2:1
      assert.equal(f.calls.length,expected)
      assert.equal(db.get('SELECT sum(attempt) n FROM stages').n,expected)
      report.store=f.path
    })
  process.send({...report,...stats})
}

async function run(t,{size,scenario,nested}){
  assert.ok(/^\\\\[^\\]+\\[^\\]+/.test(root),'DSH_SMB_ROOT must be a UNC scratch directory')
  const repo=mkdtempSync(join(root,'agentteams-smb39-'))
  const other=alias?join(alias,basename(repo)):repo
  const local=mkdtempSync(join(tmpdir(),'agentteams-smb39-'))
  t.after(()=>{
    for(const [folder,parent] of [[repo,root],[local,tmpdir()]]){
      assert.equal(dirname(resolve(folder)),resolve(parent))
      assert.ok(/^agentteams-smb39-[\da-zA-Z]{6}$/.test(basename(folder)))
      rmSync(folder,{recursive:true,force:true,maxRetries:4})
    }
  })
  mkdirSync(dirname(target(repo)))
  writeFileSync(target(repo),format(lines))
  if(scenario==='unbound')writeFileSync(locks(repo),'existing file')
  assert.equal(readFileSync(target(other),'utf8'),format(lines))
  const reports=await Promise.all(Array.from({length:size},async(_,slot)=>{
    const tmp=join(local,String(slot))
    mkdirSync(tmp)
    const env={...process.env,TMP:tmp,TEMP:tmp,DSH_HOME:join(tmp,'dsh')}
    delete env.NODE_TEST_CONTEXT
    const child=fork(import.meta.filename,['member'],{silent:true,windowsHide:true,timeout:90000,
      execArgv:['--no-warnings'],env})
    let output='',report,failed,probes=0
    for(const stream of [child.stdout,child.stderr])stream.on('data',data=>output+=data)
    child.on('message',message=>{
      if(message==='ready')child.send({repo:slot%2?other:repo,size,slot,scenario,nested})
      else if(message==='probe'){
        try{probe(slot%2?repo:other);probes++}
        catch(error){failed=error}
        child.send(!failed)
      }else report=message
    })
    const [code]=await once(child,'close')
    return {code,output,report,failed,probes}
  }))
  const errors=reports.filter(r=>r.code!==0).map(r=>r.output)
  assert.equal(errors.length,0,errors.join('\n'))
  for(const {code,output,failed,report,probes} of reports){
    if(failed)throw failed
    assert.equal(code,0,output)
    assert.ok(report,output)
    assert.equal(report.commits,probes)
    assert.equal(report.fallback,0)
  }
  const all=reports.map(r=>r.report)
  for(const key of ['pid','store'])assert.equal(new Set(all.map(r=>r[key])).size,size)
  const successful=all.filter(r=>r.ok)
  assert.equal(successful.length,scenario==='unbound'?0:scenario==='conflict'?1:size)
  const expected=lines.slice()
  for(const {slot} of successful){
    const i=scenario==='conflict'?1:slot+1
    expected[i]=lines[i].replace('=0','='+(slot+1))
  }
  if(scenario==='external')expected[1]='orders=external'
  assert.equal(readFileSync(target(repo),'utf8'),format(expected))
  if(scenario==='unbound')assert.equal(readFileSync(locks(repo),'utf8'),'existing file')
  else sidecar(repo)
  t.diagnostic(JSON.stringify({size,nested,scenario,commits:successful.length,compactions:size*4,replays:nested?size*12:0}))
}

if(mode==='member'&&process.send){
  test('39 independent DSH member',{timeout:85000},async t=>{
    const job=once(process,'message')
    process.send('ready')
    try{await member(t,(await job)[0])}
    finally{process.disconnect()}
  })
}else{
  const skip=process.platform!=='win32'||!root||!process.env.DSH_BIN?'Set DSH_BIN and DSH_SMB_ROOT on Windows':false
  for(let round=0;round<Number(process.env.DSH_SMB_ROUNDS||1);round++)
    for(const [size,scenario,nested] of [[2,'unbound',false],[3,'gap',false],[2,'merge',false],[4,'merge',true],[2,'replay',true],[2,'conflict',true],[2,'external',true]])
      test('39 UNC '+scenario+' '+size+' round '+round,{skip,timeout:120000},t=>run(t,{size,scenario,nested}))
}
