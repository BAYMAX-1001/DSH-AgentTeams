import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {validateMergedText as sync,validateMergedTextAsync as check} from '../plugin/group-merge-check.js'
import {mergeText} from '../plugin/group-text-merge.js'

const accepted=reply=>assert.deepEqual(reply,{ok:true})
function rejected(reply,rule){
  assert.equal(reply.ok,false)
  assert.match(reply.reason,rule)
}

test('bounded merge checks preserve UTF-8, BOM, line endings and non-code text',async()=>{
  for(const text of ['订单\r\n修改项 🐟\r\n','标题\n=======\n','\ufeff一行\n二行','\t前缀\n','', 'x'.repeat(1024*1024)]){
    accepted(sync('文档.md',text,text))
    accepted(await check('文档.md',text,text))
  }
  for(const bad of ['a\0b','abc\ufffd','\ud800','\udc00','\x01','\x1b[31m']){
    rejected(await check('x.txt',bad,'原文'),/编码/)
    rejected(sync('x.txt','原文',bad),/编码/)
  }
  rejected(await check('x.txt','订单'.repeat(180000),''),/1 MiB/)
  rejected(sync('x.txt','a','b'.repeat(1024*1024+1)),/1 MiB/)
  rejected(await check('x.txt','x','\ufeffx'),/编码/)
  rejected(sync('x.txt','\ufeffx','x'),/编码/)
  rejected(sync('x.txt',' \r\n','内容'),/清空/)
  rejected(sync('x.txt',undefined,'内容'),/文本/)
  rejected(sync('x.txt','内容',null),/文本/)
  rejected(sync('', '内容','内容'),/文件名/)
})

test('unresolved conflicts stay visible to the caller even in unparsed file types',async()=>{
  for(const mark of ['<<<<<<< HEAD','  ||||||| ancestor','>>>>>>> branch','\t<<<<<<<<<<']){
    rejected(sync('document.txt','甲\r\n'+mark+'\r\n乙','甲'),/冲突/)
    rejected(await check('notes.unknown',mark+'\ntext','text'),/冲突/)
    rejected(await check('a.txt','\ufeff'+mark+'\ntext','\ufefftext'),/冲突/)
  }
  accepted(await check('notes.txt','A <<<<<<< B','A'))
})

test('JSON duplicate fields cannot silently discard a sibling change',async()=>{
  for(const text of [
    '{"id":1,"id":2}','{"a":0,"nested":{"a":"x","a":false}}',
    '{"x":[{"id":1,"\\u0069d":2}]}','{"\\\\":3,"\\u005c":2}',
    '{"\\u4ef7\\u683c" :10, "价格"\n:11}', '{"__proto__":true,"__proto__":false}',
    '{"":null,"":4}', '{"\\\"":0,"\\u0022":true}', '{"🐟":"ok","\\ud83d\\udc1f":0}'
  ]){
    rejected(sync('orders.JSON',text,'{}'),/同名字段/)
    rejected(await check('orders.json',text,'{}'),/同名字段/)
  }
  for(const invalid of ['{"x":1,}','{"bad":"a}','{"a":true}{"b":false}',"['js']"]){
    rejected(await check('orders.json',invalid,'{}'),/语法/)
  }
  rejected(await check('x.json','{"x":'.repeat(513)+'0'+'}'.repeat(513),'{}'),/嵌套/)
  for(const valid of [
    '{"a":1,"b":[{"a":2},{"a":"}{"}],"c":{"a":"\\\"b\\\":"}}',
    '{"__proto__":{},"constructor":{"constructor":"ok"}}','[1,2,"{}",true,null]','false','"text"',
    '\ufeff{"a":null}\r\n'
  ])accepted(await check('orders.json',valid,valid))
})

test('JavaScript checks parse exact source and cannot execute top-level code or import project dependencies',async()=>{
  const script='globalThis.__mergeExecuted=true;throw Error("must not run")'
  for(const [file,text] of [
    ['a.cjs','#!/usr/bin/env node\n'+script+';return 1'],
    ['a.js','module.exports = require("./does-not-exist");'+script],
    ['a.JS','import {x} from "./not-found.js"; export const a=x;'+script],
    ['a.mjs','import "./does-not-exist.js"; await Promise.reject(Error("test"));'+script],
    ['a.mjs','\ufeffexport const url=import.meta.url;\r\n'],
    ['a.js','for(;;){}']
  ]){
    accepted(sync(file,text,text))
    accepted(await check(file,text,text))
  }
  assert.equal(globalThis.__mergeExecuted,undefined)
  assert.equal(await check('a.mjs','export const ok = true','').then(r=>r.ok),true)
})

test('incompatible JavaScript edits fail without echoing file contents',async()=>{
  for(const [file,text] of [
    ['x.js','const x=1;\nconst x=2;'],['x.js','if(x){'],['x.cjs','export default 1'],
    ['x.cjs','const require=1;'],['x.mjs','return 1;'],['x.mjs','export const a=1; export {a}'],
    ['x.mjs','import y from "secret";export const password=;']
  ]){
    for(const reply of [sync(file,text,''),await check(file,text,'')]){
      rejected(reply,/语法/)
      assert.doesNotMatch(reply.reason,/secret|password/)
    }
  }
})

test('disjoint edits can be valid in isolation but conflict after merging',async()=>{
  for(const [file,base,rule] of [
    ['order.json','{\n "alpha": 1,\n "mid": 2,\n "omega": 3\n}',/同名字段/],
    ['order.mjs','const alpha=0\nconst mid=1\nexport const omega=2',/语法/]
  ]){
    const a=base.replace('alpha','renamed'),b=base.replace('omega','renamed')
    accepted(await check(file,a,base))
    accepted(await check(file,b,base))
    for(const [left,right] of [[a,b],[b,a]]){
      const result=mergeText(base,left,right)
      assert.equal(result.ok,true)
      rejected(await check(file,result.text,base),rule)
    }
    const compatible=mergeText(base,a,base.replace('omega','other'))
    assert.equal(compatible.text,a.replace('omega','other'))
    accepted(await check(file,compatible.text,base))
  }
})

test('concurrent syntax checks retain result identity across failures, idle shutdown and a new burst',{timeout:20000},async()=>{
  const burst=async n=>{
    const jobs=Array.from({length:n},(_,i)=>{
      const input=[
        ['a.mjs','export const f'+i+'=0'],
        ['a.json','{"x":'+i+',"x":2}'],
        ['a.cjs','module.exports = '+i],
        ['a.mjs','export const broken = ']
      ][i%4]
      return check(...input,'')
    })
    let ticks=0
    const timer=setInterval(()=>ticks++,1)
    try{
      const results=await Promise.all(jobs)
      for(const [i,result] of results.entries()){
        if(i%2===0)accepted(result)
        else rejected(result,i%4===1?/同名字段/:/语法/)
      }
      assert.ok(ticks>0,'host event loop stayed live')
    }finally{clearInterval(timer)}
  }
  await burst(1024)
  await wait(1200)
  await burst(512)
})

test('parser queue overload rejects the job in excess of the limit and recovers',async()=>{
  const pending=Array.from({length:1025},()=>check('order.json','{"a":1}','{}'))
  rejected(await pending.at(-1),/检查暂时不可用/)
  for(const result of await Promise.all(pending.slice(0,-1)))accepted(result)
  accepted(await check('x.json','{}','{}'))
})
