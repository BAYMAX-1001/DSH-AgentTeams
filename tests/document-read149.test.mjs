import test from 'node:test'
import assert from 'node:assert/strict'
import {linkSync,mkdirSync,symlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const tail='最后一段，已核对。'
const document='文'.repeat(1999)+'🐟'+'章'.repeat(28000)+tail
const setup=(t,base=document,options={})=>mergeHost(t,{base,file:'src/doc.md',nativeReadLimits:true,...options})
async function member(f){
  const [job]=await f.send([{task:'查看文档 '+f.file,member:'甲'}])
  await f.pending(1)
  return f.agent(job)
}
function complete(out,expected,n=0){
  assert.equal(out.isError,false)
  assert.equal(out.value.lines[n].text,expected)
  assert.equal(out.meta.lines[n].text,expected)
  assert.ok(out.content[0].text.includes(expected))
}
function incomplete(out){
  assert.equal(out.isError,false)
  assert.match(out.meta.lines[0].text,/line truncated to \d+ chars/)
  assert.ok(!out.content[0].text.includes(tail))
}

for(const nativePolicy of [true,false])test('native long Markdown in leader and member reads, observed policy='+nativePolicy,hostOptions,async t=>{
  const f=await setup(t,document+'\n',{nativePolicy})
  const worker=await member(f)
  for(const a of [f.main,worker]){
    const out=await f.ok(a,'read')
    complete(out,document)
    assert.ok(!out.content[0].text.includes('line truncated'))
    assert.equal(out.meta.totalLines,1)
  }
  const path=join(worker.session.header.cwd,'deliverables','报告.txt')
  mkdirSync(join(worker.session.header.cwd,'deliverables'),{recursive:true})
  writeFileSync(path,document)
  complete(await f.ok(worker,'read',{file_path:path}),document)
})

test('line limits and CRLF windows are preserved, including an emoji split by DSH truncation',hostOptions,async t=>{
  const f=await setup(t,['之前不需要',document,'小节','后续不要暴露'].join('\r\n')+'\r\n',{file:'src/notes.csv'})
  const out=await f.ok(await member(f),'read',{offset:2,limit:2})
  complete(out,document)
  assert.equal(out.value.lines[1].text,'小节')
  assert.equal(out.meta.offset,2)
  assert.equal(out.meta.totalLines,4)
  assert.equal(out.meta.lines.length,2)
  assert.doesNotMatch(out.content[0].text,/之前不需要|后续不要暴露/)
  assert.match(out.content[0].text,/offset=4/)
})

test('ordinary text, similar literal markers and missing reads do not cause an extra read',hostOptions,async t=>{
  const text='这里展示工具示例... (line truncated to 2000 chars)'
  const f=await setup(t,text)
  const calls=t.mock.method(f.fs,'readBytes')
  complete(await f.ok(f.main,'read'),text)
  assert.equal((await f.run(f.main,'read',{offset:5})).isError,true)
  assert.equal(calls.mock.callCount(),0)
})

test('byte-capped native windows preserve their first unseen line and real marker-like text',hostOptions,async t=>{
  const literal='x'.repeat(2000)+'... (line truncated to 2000 chars)'
  const f=await setup(t,[literal,...Array(50).fill('x'.repeat(1999)),tail].join('\r\n'))
  const out=await f.ok(f.main,'read')
  complete(out,literal)
  assert.ok(out.meta.lines.length>1&&out.meta.lines.length<out.meta.totalLines)
  assert.ok(!out.content[0].text.includes(tail))
  assert.ok(out.content[0].text.includes('offset='+(out.meta.lines.length+1)))
  const rest=await f.ok(f.main,'read',{offset:out.meta.totalLines})
  complete(rest,tail)
})

test('an allowed native read outside member and bound roots receives no additional text',hostOptions,async t=>{
  const f=await setup(t)
  const agent=await member(f)
  const path=join(f.path,'outside.md')
  writeFileSync(path,document)
  const calls=t.mock.method(f.fs,'readBytes')
  incomplete(await f.ok(agent,'read',{file_path:path}))
  assert.equal(calls.mock.callCount(),0)
})

test('bounded output and input retain the original truncation marker',hostOptions,async t=>{
  const f=await setup(t,'a'.repeat(262145)+tail)
  incomplete(await f.ok(f.main,'read'))
  writeFileSync(f.pathname,document+'\n'+'x'.repeat(2100000))
  const calls=t.mock.method(f.fs,'readBytes')
  incomplete(await f.ok(f.main,'read',{limit:1}))
  assert.equal(calls.mock.callCount(),0)
})

for(const kind of ['unobserved','changed','during','revoked','cancel','denied'])test('document safety '+kind,hostOptions,async t=>{
  const f=await setup(t)
  const observed=f.hooks['fs/observed'],read=f.fs.readBytes.bind(f.fs)
  const c=new AbortController()
  let reads=0
  f.fs.readBytes=async(...args)=>{
    reads++
    const data=await read(...args)
    if(kind==='during')writeFileSync(f.pathname,'same prefix? '+document)
    return data
  }
  f.hooks['fs/observed']=(...args)=>{
    if(kind==='unobserved')return
    observed(...args)
    if(kind==='changed')writeFileSync(f.pathname,document.replace(tail,'other tail'))
    if(kind==='revoked')f.db.sql("UPDATE profiles SET data=json_set(data,'$.policy','none') WHERE id=?",f.leader)
    if(kind==='cancel')c.abort()
  }
  if(kind==='denied')f.gate=async()=>({kind:'ask',reason:'confirm read'})
  const out=await f.run(f.main,'read',{},c.signal)
  if(['cancel','denied'].includes(kind))assert.equal(out.isError,true)
  else incomplete(out)
  assert.equal(reads,kind==='during'?1:0)
})

test('a hidden target or a second hard link is never expanded',hostOptions,async t=>{
  const f=await setup(t)
  const hidden=join(f.repo,'src','.private.txt')
  writeFileSync(hidden,document)
  const calls=t.mock.method(f.fs,'readBytes')
  incomplete(await f.ok(f.main,'read',{file_path:hidden}))
  linkSync(f.pathname,join(f.repo,'src','alias.md'))
  incomplete(await f.ok(f.main,'read'))
  assert.equal(calls.mock.callCount(),0)
})

test('unchanged native output for a path redirected by a directory junction',hostOptions,async t=>{
  const f=await setup(t)
  const source=join(f.path,'other'),folder=join(f.repo,'linked')
  mkdirSync(source)
  writeFileSync(join(source,'file.md'),document)
  try{symlinkSync(source,folder,'junction')}catch(e){
    if(e.code!=='EPERM')throw e
    return t.skip('No junctions in sandbox')
  }
  const calls=t.mock.method(f.fs,'readBytes')
  const out=await f.run(f.main,'read',{file_path:join(folder,'file.md')})
  if(!out.isError)incomplete(out)
  assert.equal(calls.mock.callCount(),0)
})

test('concurrent reads of separate document windows never mix results',hostOptions,async t=>{
  const rows=Array.from({length:24},(_,i)=>document.slice(0,24000)+i)
  const f=await setup(t,rows.join('\n'),{file:'src/orders.jsonl'})
  const agent=await member(f)
  const outputs=await Promise.all(rows.map((row,i)=>f.ok(i%2?f.main:agent,'read',{offset:i+1,limit:1})))
  for(const [i,out] of outputs.entries()){
    complete(out,rows[i])
    assert.equal(out.meta.lines[0].number,i+1)
    assert.equal(out.meta.lines.length,1)
  }
  assert.equal(f.text(),rows.join('\n'))
})
