import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {Store,Notice} from '../plugin/store.js'
import {ExternalLibrary,parseWorkflowCommand} from '../plugin/external-library.js'

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'workflow-library-'))
  const stores=new Set()
  const open=()=>{
    const db=new Store(root)
    stores.add(db)
    return new ExternalLibrary(db)
  }
  t.after(()=>{
    for(const db of stores)db.close()
    rmSync(root,{recursive:true,force:true,maxRetries:3})
  })
  return {lib:open(),open}
}
const name='订单审核'
const source="phase('核对')\nreturn await parallel([async()=>args.input])"
const a='甲团队',b='乙团队'
const enabled=true

test('team library isolates scripts by team, with no script text in list projections',t=>{
  const {lib}=fixture(t)
  const first=lib.save(a,{name,source,enabled,team:b})
  assert.equal(first.enabled,false)
  assert.equal(first.version,1)
  assert.equal(first.team,a)
  assert.deepEqual(lib.read(a,first.id),first)
  assert.deepEqual(lib.byName(a,name),first)
  assert.equal(lib.read(b,first.id),undefined)
  assert.equal(lib.byName(b,name),undefined)
  assert.deepEqual(lib.list(b),[])
  const {source:body,...brief}=first
  assert.equal(body,source)
  assert.deepEqual(lib.list(a),[brief])
  assert.ok(!JSON.stringify(lib.list(a)).includes('phase'))
  const other=lib.save(b,{name,source:'return "public result"'})
  assert.notEqual(first.id,other.id)
  assert.deepEqual(lib.byName(b,name),other)
  assert.throws(()=>lib.save(b,first),Notice)
  assert.throws(()=>lib.toggle(b,{...first,enabled}),Notice)
  assert.throws(()=>lib.remove(b,first),Notice)
  assert.deepEqual(lib.read(a,first.id),first)
  for(const bad of [null,undefined,' ','\0','\n甲团队',{},42]){
    assert.throws(()=>lib.list(bad),Notice)
    assert.throws(()=>lib.save(bad,{name,source}),Notice)
  }
})

test('renaming or changing a script disarms it, including at restart',t=>{
  const {lib,open}=fixture(t)
  const draft=lib.save(a,{name,source})
  const active=lib.toggle(a,{...draft,enabled})
  assert.equal(active.enabled,true)
  assert.equal(active.version,2)
  const next=open()
  assert.deepEqual(next.byName(a,name),active)
  const renamed=next.save(a,{...active,name:'新版订单'})
  assert.equal(renamed.enabled,false)
  assert.equal(renamed.version,3)
  assert.equal(lib.byName(a,name),undefined)
  const reenabled=lib.toggle(a,{...renamed,enabled})
  const changed=next.save(a,{...reenabled,source:'return 42'})
  assert.equal(changed.enabled,false)
  assert.equal(changed.id,draft.id)
  assert.equal(changed.source,'return 42')
  const on=lib.toggle(a,{...changed,enabled})
  const off=next.toggle(a,{...on,enabled:false})
  assert.equal(off.enabled,false)
  assert.deepEqual(lib.remove(a,off),{id:draft.id,version:off.version,removed:true})
  assert.deepEqual(next.list(a),[])
  assert.throws(()=>next.remove(a,off),Notice)
  const recreated=lib.save(a,{name:off.name,source})
  assert.notEqual(recreated.id,draft.id)
  assert.throws(()=>next.toggle(a,{...off,enabled}),Notice)
})

test('only one of many simultaneous version claims can take effect',async t=>{
  const {lib,open}=fixture(t)
  const clients=[lib,open(),open(),open()]
  let row=lib.save(a,{name,source})
  for(let j=0;j<24;j++){
    const edits=Array.from({length:48},async(_,i)=>{
      const client=clients[(i+j)%clients.length]
      const stale={id:row.id,version:row.version}
      await Promise.resolve()
      return i%2?client.toggle(a,{...stale,enabled}):client.save(a,{...stale,name,source:'return '+i})
    })
    const results=await Promise.allSettled(edits)
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
    assert.equal(results.filter(r=>r.reason instanceof Notice).length,47)
    assert.throws(()=>lib.remove(a,row),Notice)
    const current=lib.read(a,row.id)
    assert.equal(current.version,row.version+1)
    assert.deepEqual(results.find(r=>r.status==='fulfilled').value,current)
    row=current
  }
  for(const bad of ['1',false,0,null,undefined,1.2,Number.MAX_VALUE]){
    const p={...row,version:bad}
    assert.throws(()=>lib.remove(a,p),Notice)
    assert.throws(()=>lib.save(a,p),Notice)
    assert.throws(()=>lib.toggle(a,p),Notice)
  }
  assert.throws(()=>lib.toggle(a,{...row,enabled:'1'}),Notice)
  assert.deepEqual(lib.read(a,row.id),row)
})

test('duplicate names and malformed bodies never replace an enabled script',t=>{
  const {lib}=fixture(t)
  const row=lib.toggle(a,{...lib.save(a,{name:' 订单　Ａ ',source}),enabled})
  assert.equal(row.name,'订单 A')
  assert.equal(lib.byName(a,'订\u200b单 A'),undefined)
  assert.deepEqual(lib.byName(a,' 订单  a '),row)
  assert.throws(()=>lib.save(a,{name:'订单 a',source}),/同名/)
  const another=lib.save(a,{name:'计划B',source})
  assert.throws(()=>lib.save(a,{...row,name:another.name}),/同名/)
  for(const bad of ['../orders.workflow.js','x\\y','\u202e订单','x\n','x\0y','  ','.','工'.repeat(65)]){
    assert.throws(()=>lib.save(a,{...row,name:bad}),Notice)
  }
  for(const bad of [' ','function','x\0y','\uFFFD','\ud800','return 1 } ; {','export default async()=>42','import fs from "fs"']){
    assert.throws(()=>lib.save(a,{...row,source:bad}),Notice)
  }
  assert.deepEqual(lib.read(a,row.id),row)
})

test('validate UTF-8 bytes and async function syntax without evaluating source',t=>{
  const {lib}=fixture(t)
  const marker='test-'+randomUUID()
  const code='globalThis["'+marker+'"]=true\nawait Promise.resolve()\nreturn 7'
  const row=lib.save(a,{name,source:'\ufeff'+code})
  assert.equal(row.source,code)
  lib.toggle(a,{...row,enabled})
  assert.equal(globalThis[marker],undefined)
  const bytes='//'+'汉'.repeat(21844)+'xx'
  assert.equal(Buffer.byteLength(bytes),65536)
  const full=lib.save(a,{name:'最大脚本',source:bytes})
  assert.equal(full.source,bytes)
  assert.throws(()=>lib.save(a,{...full,source:bytes+'a'}),/64 KiB/)
})

test('outer transaction rollback and deleting a team clean up only that team',t=>{
  const {lib}=fixture(t)
  lib.db.sql('INSERT INTO profiles VALUES(?,?,?,?,?)',a,'team',a,1,'{}')
  assert.throws(()=>lib.db.tx(()=>{
    lib.save(a,{name,source})
    throw Error('transaction cancelled')
  }),/cancelled/)
  assert.deepEqual(lib.list(a),[])
  lib.save(a,{name,source})
  const survivor=lib.save(b,{name,source})
  lib.db.sql('DELETE FROM profiles WHERE id=?',a)
  assert.deepEqual(lib.list(a),[])
  assert.deepEqual(lib.read(b,survivor.id),survivor)
})

test('recognize only direct calls to a named workflow, preserving request text',()=>{
  for(const [text,workflow=name,input=''] of [
    ['使用「订单审核」工作流，处理今天的订单文件。',name,'处理今天的订单文件。'],
    ['请帮我执行工作流「订单审核」 核对数量',name,'核对数量'],
    ['运行工作流「订单审核」 输入',name,'输入'],
    ['启动工作流：订单审核'],
    ['使用订单审核工作流。'],
    ['调用《订单审核》工作流！'],
    ['使用订单审核工作流，核对不同地区的订单',name,'核对不同地区的订单'],
    ['运行工作流 订单审核 不同地区的订单',name,'不同地区的订单'],
    ['使用「订单审核」工作流，核对订单，不完整的只列出',name,'核对订单，不完整的只列出'],
    ['运行“订单审核”工作流'],
    ['/工作流 订单审核'],
    ['/工作流 订单审核 整理昨日\n的结果',name,'整理昨日\n的结果'],
    ['/workflow "Review 2" {"rows":3}','Review 2','{"rows":3}'],
    ['/工作流 「跨区 订单」 参数','跨区 订单','参数'],
  ])assert.deepEqual(parseWorkflowCommand(text),{name:workflow,input},text)
})

test('examples, quotations, negation, ambiguous wording and questions do not dispatch',()=>{
  for(const text of [
    undefined,null,'','/工作流','运行工作流','请你看看工作流','/工作流程 订单审核',
    '使用工作流，处理今天的订单文件','你会使用「订单审核」工作流吗',
    '示例：使用「订单审核」工作流，处理今天的订单文件。','“运行工作流「订单审核」”',
    '> /工作流 订单审核','聊天记录：\n运行工作流「订单审核」','~~~\n/工作流 订单审核\n~~~',
    '请不要使用「订单审核」工作流','暂时别运行工作流「订单审核」',
    '使用「订单审核」工作流，先不要执行。','运行工作流「订单审核」 先不运行',
    '运行工作流「订单审核」还有哪些步骤','使用订单审核工作流的说明是什么',
    '运行工作流「订单审核」 有何影响','运行工作流「订单审核」 只是举例',
    '使用「订单审核」工作流，处理今天的订单文件吗？','/工作流 「订单审核」 先别执行',
    '运行工作流前请先核对','运行工作流的方法','运行工作流 需要审批吗','使用这个工作流',
    '使用「订单审核」工作流，不执行，只发给我看','使用「订单审核」工作流，先看看不要真的运行',
    '使用「订单审核」工作流，处理今天订单。仅作示例。','运行工作流「订单审核」 仅供参考',
    '使用「订单审核」工作流，能否修改数据','使用「订单审核」工作流，请解释一下',
    '/工作流 订单审核\n/工作流 库存核对','使用「订单审核」工作流，运行工作流「第二个」',
    '/工作流 ../a.js','运行工作流「订单审核』 输入','使用「」工作流','/工作流 work\u0000flow'
  ])assert.equal(parseWorkflowCommand(text),undefined,String(text))
})
