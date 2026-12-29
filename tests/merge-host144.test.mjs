import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const base='const title = "Orders";\nconst limit = 10;\nconst detail = true;\n'
const first='const title = "Sales";',second='const limit = 20;'
const beforeA='const title = "Orders";',beforeB='const limit = 10;'
const left=base.replace(beforeA,first),right=base.replace(beforeB,second)
const both=left.replace(beforeB,second)
const change=(kind,from,to,file=base)=>kind==='edit'?{old_string:from,new_string:to}:{content:file.replace(from,to)}
const checkDone=f=>assert.equal(f.db.get('SELECT count(*) n FROM group_writer_checks').n,0)
function bothHosts(name,run){
  for(const nativePolicy of [true,false]){
    const label=nativePolicy?'DSH ':'DSH without observation policy '
    test(label+name,hostOptions,t=>run(t,nativePolicy))
  }
}
async function readers(t,initial=base,secondRead={},nativePolicy=true){
  const f=await mergeHost(t,{base:initial,nativePolicy})
  const jobs=await f.send(['甲','乙'].map((member,i)=>({member,task:'修改 '+f.file+(i?' 中的分页':' 中的标题'),writeScopes:[f.file]})))
  await f.pending(2)
  const [a,b]=jobs.map(f.agent)
  await Promise.all([f.ok(a,'read'),f.ok(b,'read',secondRead)])
  assert.equal(f.text(),initial)
  return {f,a,b,jobs}
}
function track(f){
  const writes=[]
  for(const key of ['writeText','editText']){
    const native=f.fs[key].bind(f.fs)
    f.fs[key]=async(target,body,expected,...rest)=>{
      assert.ok(expected?.version,'a write to an existing file must use DSH version checking')
      const result=await native(target,body,expected,...rest)
      writes.push({prior:expected.version,after:result.version,body})
      return result
    }
  }
  return writes
}

for(const opA of ['edit','write'])for(const opB of ['edit','write']){
  bothHosts('simultaneous '+opA+'/'+opB+' preserves disjoint changes before either member delivers',async(t,nativePolicy)=>{
    const {f,a,b}=await readers(t,base,{},nativePolicy)
    const writes=track(f)
    await Promise.all([f.ok(a,opA,change(opA,beforeA,first)),f.ok(b,opB,change(opB,beforeB,second))])
    assert.equal(f.text(),both)
    assert.equal(writes.length,2)
    assert.equal(writes[0].after,writes[1].prior)
    assert.equal(f.calls.length,2)
    if(opA===opB&&opB==='write')assert.equal(f.audit.filter(event=>event.phase==='nested'&&event.name==='write').length,1)
    checkDone(f)
  })
}

for(const op of ['edit','write']){
  test('DSH competing '+op+' on one line cannot overwrite the accepted change',hostOptions,async t=>{
    const {f,a,b}=await readers(t)
    const writes=track(f)
    const targets=['const title = "Alpha";','const title = "Beta";']
    const results=await Promise.all([a,b].map((actor,i)=>f.run(actor,op,change(op,beforeA,targets[i]))))
    assert.equal(results.filter(r=>!r.isError).length,1)
    const index=results.findIndex(r=>!r.isError)
    assert.equal(f.text(),base.replace(beforeA,targets[index]))
    assert.equal(writes.length,1)
    assert.ok(results[1-index].error?.message)
    checkDone(f)
  })

  test('DSH '+op+' merge requires rereading before the same agent republishes its old view',hostOptions,async t=>{
    const {f,a,b}=await readers(t)
    await f.ok(a,'edit',change('edit',beforeA,first))
    await f.ok(b,op,change(op,beforeB,second))
    assert.equal(f.text(),both)
    const stale=await f.run(b,'write',{content:right})
    assert.equal(stale.isError,true)
    assert.equal(f.text(),both)
    await f.ok(b,'read')
    await f.ok(b,'write',{content:both.replace('true','false')})
    assert.equal(f.text(),both.replace('true','false'))
    checkDone(f)
  })
}

test('DSH external modifications cannot be classified as a coordinated team update',hostOptions,async t=>{
  const {f,a,b}=await readers(t)
  await f.ok(a,'edit',change('edit',beforeA,first))
  const outside=left.replace('true','false')
  writeFileSync(f.pathname,outside)
  const stale=await f.run(b,'write',{content:right})
  assert.equal(stale.isError,true)
  assert.equal(f.text(),outside)
  await f.ok(b,'read')
  await f.ok(b,'edit',change('edit',beforeB,second))
  assert.equal(f.text(),both.replace('true','false'))
  checkDone(f)
})

test('DSH original approval refusal prevents tool dispatch and any substitute write',hostOptions,async t=>{
  const {f,a,b}=await readers(t)
  await f.ok(a,'edit',change('edit',beforeA,first))
  const writes=track(f)
  f.gate=async()=>({kind:'ask',reason:'Confirm file modification'})
  f.approve=async()=>'rejected'
  const result=await f.run(b,'write',{content:right})
  assert.equal(result.isError,true)
  assert.match(result.error.message,/rejected/)
  assert.equal(f.audit.filter(r=>r.phase==='approval').length,1)
  assert.equal(f.audit.filter(r=>r.phase==='nested'&&r.name==='write').length,0)
  assert.equal(writes.length,0)
  assert.equal(f.text(),left)
  checkDone(f)
})

test('DSH merged write re-enters permission checks with merged text and honors its rejection',hostOptions,async t=>{
  const {f,a,b}=await readers(t)
  await f.ok(a,'edit',change('edit',beforeA,first))
  const writes=track(f),inputs=[]
  f.gate=async(exec,next)=>{
    if(exec.name!=='write')return next()
    inputs.push(exec.arguments.content)
    return {kind:'ask',reason:'Confirm file modification'}
  }
  f.approve=async()=>inputs.length===1?'allowed-once':'rejected'
  const result=await f.run(b,'write',{content:right})
  assert.equal(result.isError,true)
  assert.deepEqual(inputs,[right,both])
  assert.equal(f.audit.filter(r=>r.phase==='approval').length,2)
  assert.equal(writes.length,0)
  assert.equal(f.text(),left)
  checkDone(f)
})

test('DSH cancellation while approving the combined write cannot publish either proposal',hostOptions,async t=>{
  const {f,a,b}=await readers(t)
  await f.ok(a,'edit',change('edit',beforeA,first))
  const stop=new AbortController()
  f.gate=async(exec,next)=>exec.arguments.content===both?{kind:'ask',reason:'Confirm merged file'}:next()
  f.approve=async()=>{
    stop.abort()
    return 'cancelled'
  }
  const result=await f.run(b,'write',{content:right},stop.signal)
  assert.equal(stop.signal.aborted,true)
  assert.equal(result.isError,true)
  assert.equal(f.text(),left)
  checkDone(f)
})

test('DSH sandbox failure does not fall back to an unguarded overwrite',hostOptions,async t=>{
  const {f,a,b}=await readers(t)
  await f.ok(a,'edit',change('edit',beforeA,first))
  let denied=0
  f.fs.writeText=async()=>{
    denied++
    throw Object.assign(new Error('Sandbox refused this write'),{code:'EACCES'})
  }
  const result=await f.run(b,'write',{content:right})
  assert.equal(result.isError,true)
  assert.equal(denied,1)
  assert.equal(f.text(),left)
  checkDone(f)
})

bothHosts('CAS still rejects a file changed between the validated read and native commit',async(t,nativePolicy)=>{
  const {f,a,b}=await readers(t,base,{},nativePolicy)
  await f.ok(a,'edit',change('edit',beforeA,first))
  const outside=left.replace('true','false')
  const native=f.fs.writeText.bind(f.fs)
  let attempts=0
  f.fs.writeText=async(...args)=>{
    attempts++
    writeFileSync(f.pathname,outside)
    return native(...args)
  }
  assert.equal((await f.run(b,'write',{content:right})).isError,true)
  assert.equal(attempts,1)
  assert.equal(f.text(),outside)
  checkDone(f)
})


test('DSH windowed read cannot justify a merged whole-file overwrite',hostOptions,async t=>{
  const {f,a,b}=await readers(t,base,{offset:2,limit:1})
  await f.ok(a,'edit',change('edit',beforeA,first))
  const result=await f.run(b,'write',{content:right})
  assert.equal(result.isError,true)
  assert.equal(f.text(),left)
  checkDone(f)
})

test('DSH truncated lines do not count as a full read even when all line numbers are present',hostOptions,async t=>{
  const tail='// '+('z'.repeat(5000))+'\n'
  const {f,a,b}=await readers(t,base+tail)
  const result=await f.ok(b,'read')
  assert.equal(result.meta.lines.length,result.meta.totalLines)
  assert.ok(result.meta.lines.at(-1).text.length<tail.length)
  await f.ok(a,'edit',change('edit',beforeA,first))
  const output=await f.run(b,'write',{content:right+tail})
  assert.equal(output.isError,true)
  assert.equal(f.text(),left+tail)
  checkDone(f)
})

test('DSH merge rejects ambiguous literal edits when a new matching line appears',hostOptions,async t=>{
  const {f,a,b}=await readers(t)
  const copy=base+'// '+beforeB+'\n'
  await f.ok(a,'write',{content:copy})
  const result=await f.run(b,'edit',{...change('edit',beforeB,second),replace_all:true})
  assert.equal(result.isError,true)
  assert.equal(f.text(),copy)
  checkDone(f)
})

test('DSH two valid JavaScript edits cannot publish a merged duplicate declaration',hostOptions,async t=>{
  const {f,a,b}=await readers(t)
  const firstName=first.replace('title','exportValue')
  const secondName=second.replace('limit','exportValue')
  await f.ok(a,'edit',change('edit',beforeA,firstName))
  const result=await f.run(b,'edit',change('edit',beforeB,secondName))
  assert.equal(result.isError,true)
  assert.equal(f.text(),base.replace(beforeA,firstName))
  checkDone(f)
})

test('DSH a new native observation after a refused merge permits a corrected submission',hostOptions,async t=>{
  const {f,a,b}=await readers(t)
  await f.ok(a,'edit',change('edit',beforeA,first))
  const refused=await f.run(b,'write',{content:base.replace(beforeA,'const title = "Invoices";')})
  assert.equal(refused.isError,true)
  await f.ok(b,'read')
  await f.ok(b,'write',{content:both})
  assert.equal(f.text(),both)
  checkDone(f)
})

test('DSH cancellation releases the pending file reservation before the next native call',hostOptions,async t=>{
  const {f,a,b}=await readers(t)
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  const native=f.fs.editText.bind(f.fs)
  f.fs.editText=async(...args)=>{
    started.resolve()
    await release.promise
    return native(...args)
  }
  const write=f.ok(a,'edit',change('edit',beforeA,first))
  await started.promise
  const stop=new AbortController()
  const cancelled=f.run(b,'write',{content:right},stop.signal)
  await new Promise(resolve=>setImmediate(resolve))
  stop.abort()
  try{
    assert.equal((await cancelled).isError,true)
    assert.equal(f.text(),base)
  }finally{release.resolve()}
  await write
  await f.ok(b,'edit',change('edit',beforeB,second))
  assert.equal(f.text(),both)
  checkDone(f)
})

test('DSH external replacement after native mutation but before result cannot be attributed to the writer',hostOptions,async t=>{
  const {f,a,b}=await readers(t)
  const outside=left.replace('true','false')
  const listener=f.hooks['tools/result']
  f.hooks['tools/result']=(exec,result)=>{
    if(exec.agent===a&&exec.name==='edit'&&!result.isError)writeFileSync(f.pathname,outside)
    listener(exec,result)
  }
  await f.ok(a,'edit',change('edit',beforeA,first))
  const stale=await f.run(b,'write',{content:right})
  assert.equal(stale.isError,true)
  assert.equal(f.text(),outside)
  checkDone(f)
})

test('DSH CRLF edits preserve original line endings and non-ASCII text',hostOptions,async t=>{
  const source=('// 订单 📦\n'+base).replaceAll('\n','\r\n')
  const {f,a,b}=await readers(t,source)
  await f.ok(a,'edit',change('edit',beforeA,first))
  await f.ok(b,'edit',change('edit',beforeB,second))
  assert.equal(f.text(),source.replace(beforeA,first).replace(beforeB,second))
  checkDone(f)
})

bothHosts('an unread existing target cannot be overwritten using another member’s observation',async(t,nativePolicy)=>{
  const f=await mergeHost(t,{base,nativePolicy})
  const jobs=await f.send(['甲','乙'].map(member=>({member,task:'修改 '+f.file,writeScopes:[f.file]})))
  await f.pending(2)
  const [a,b]=jobs.map(f.agent)
  await f.ok(a,'read')
  await f.ok(a,'edit',change('edit',beforeA,first))
  assert.equal((await f.run(b,'write',{content:right})).isError,true)
  assert.equal((await f.run(b,'edit',change('edit',beforeB,second))).isError,true)
  assert.equal(f.text(),left)
  checkDone(f)
})

test('a rejected merge cannot be hidden by a completed text reply',hostOptions,async t=>{
  const {f,a,b,jobs}=await readers(t)
  await f.ok(a,'write',{content:left})
  assert.equal((await f.run(b,'edit',change('edit',beforeA,'const title = "Returns";'))).isError,true)
  await f.deliver(jobs[1],'已完成')
  const row=f.db.get('SELECT * FROM threads WHERE run=?',jobs[1].run)
  assert.equal(row.status,'blocked')
  assert.match(JSON.stringify(f.db.detail(row.id).messages),/文件合并待核对.*orders.js/)
  assert.equal(f.text(),left)
})

test('a refused writer cannot overwrite external truncation when the file stops being mergeable',hostOptions,async t=>{
  const {f,a,b,jobs}=await readers(t,base,{},false)
  await f.ok(a,'edit',change('edit',beforeA,first))
  assert.equal((await f.run(b,'edit',change('edit',beforeA,'const title = "Returns";'))).isError,true)
  await f.deliver(jobs[0],'标题已改')
  writeFileSync(f.pathname,'')
  const attempt=await f.run(b,'write',{content:right})
  assert.equal(f.text(),'')
  assert.equal(attempt.isError,true)
  assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,1)
})

test('an explicit fresh read and corrected write on the same target resolve a merge conflict',hostOptions,async t=>{
  const {f,a,b,jobs}=await readers(t)
  await f.ok(a,'edit',change('edit',beforeA,first))
  assert.equal((await f.run(b,'write',{content:base.replace(beforeA,'const title = "Returns";')})).isError,true)
  await f.ok(b,'read')
  await f.ok(b,'edit',change('edit',beforeB,second))
  assert.equal(f.text(),both)
  assert.equal(f.db.get('SELECT count(*) n FROM group_merge_conflicts').n,0)
  await f.deliver(jobs[1],'保留标题，修改分页')
  assert.equal(f.db.get('SELECT status FROM threads WHERE run=?',jobs[1].run).status,'done')
})

for(const tool of ['edit','write'])test('a new read and a rebased '+tool+' can resolve a conflict without admitting stale corrections',hostOptions,async t=>{
  const f=await mergeHost(t,{base})
  const jobs=await f.send(['甲','乙','丙'].map(member=>({member,task:'修改 '+f.file,writeScopes:[f.file]})))
  await f.pending(3)
  const [a,b,c]=jobs.map(f.agent)
  await Promise.all([a,b,c].map(agent=>f.ok(agent,'read')))
  await f.ok(a,'edit',change('edit',beforeA,first))
  await Promise.all([b,c].map(async agent=>{
    assert.equal((await f.run(agent,'edit',change('edit',beforeA,'const title = "Other";'))).isError,true)
    assert.equal((await f.run(agent,tool,change(tool,beforeB,second))).isError,true)
  }))
  const outstanding=()=>f.db.get('SELECT count(*) n FROM group_merge_conflicts').n
  assert.equal(outstanding(),2)
  assert.equal(f.text(),left)
  await Promise.all([b,c].map(agent=>f.ok(agent,'read')))
  await f.ok(b,'edit',change('edit',beforeB,second))
  assert.equal(outstanding(),1)
  await f.ok(c,tool,change(tool,'const detail = true;','const detail = false;',left))
  assert.equal(outstanding(),0)
  assert.equal(f.text(),both.replace('true','false'))
  await Promise.all(jobs.map(row=>f.deliver(row,'已核对交付')))
  for(const {run} of jobs)assert.equal(f.db.get('SELECT status FROM threads WHERE run=?',run).status,'done')
})

test('one plan step can start two independent writers and a reader before either delivery',hostOptions,async t=>{
  const f=await mergeHost(t,{base,nativePolicy:false})
  const plan=await f.call('group_plan',{op:'draft',goal:'核对订单数据',tasks:[
    {id:'a',task:'调整订单',members:['甲','乙','丙'],kind:'develop',acceptance:['验证分页'],
      duties:['修改 '+f.file+' 标题','修改 '+f.file+' 分页','只读查看 '+f.file],writeScopes:[f.file]}]})
  await f.pending(3)
  const jobs=f.room.group.workflow.runs(plan.id)
  assert.equal(jobs.length,3)
  const [a,b,c]=jobs.map(f.agent)
  await Promise.all([a,b,c].map(actor=>f.ok(actor,'read')))
  await Promise.all([f.ok(a,'edit',change('edit',beforeA,first)),f.ok(b,'write',{content:right})])
  assert.equal(f.text(),both)
  checkDone(f)
})

test('a partial read cannot be the first whole-file update in a shared assignment',hostOptions,async t=>{
  const {f,b}=await readers(t,base,{offset:2,limit:1})
  const result=await f.run(b,'write',{content:second})
  assert.equal(result.isError,true)
  assert.equal(f.text(),base)
  checkDone(f)
})
