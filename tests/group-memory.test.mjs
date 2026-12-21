import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Store,Notice,need} from '../plugin/store.js'
import {GroupMemory} from '../plugin/group-memory.js'

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'group-knowledge-'))
  const db=new Store(root)
  t.after(()=>{db.close();rmSync(root,{recursive:true,force:true})})
  const catalog=[{model:'test',provider:'mock',efforts:[]}]
  const [a,b]=['甲','乙'].map(name=>db.save({...catalog[0],name,kind:'agent'},catalog))
  const [team,other]=['一组','二组'].map(name=>db.save({name,kind:'team',leader:a,members:[{id:a},{id:b}]},catalog))
  const current=(session,binding)=>{
    need(['main','second','third'].includes(session)&&(!binding||binding===session),'会话已变更')
    return {session,team:session==='third'?other:team,bindingId:session,kind:'team'}
  }
  const room={workspace:{checkSource:current},sessions:{check:async session=>({session}),current:(id,sid)=>id===sid,binding:id=>id}}
  const memory=new GroupMemory({db,current,room})
  const save=(text,extra={})=>memory.act({...current('main'),title:'进度记录',text,op:'save',confirmed:true,...extra})
  return {a,b,team,other,memory,save,room,current}
}

test('only explicitly shared knowledge crosses roots and a member note stays with one member in one root',async t=>{
  const {a,b,memory,save}=fixture(t)
  await save('本群资料')
  await save('全队资料',{scope:'team'})
  await save('甲的经验',{scope:'member',member:a})
  assert.equal(memory.list('main','main').length,3)
  assert.deepEqual(memory.list('second','second').map(x=>x.text),['全队资料'])
  assert.deepEqual(memory.list('third','third'),[])
  assert.match(memory.prompt('main',a),/甲的经验/)
  assert.doesNotMatch(memory.prompt('main',b),/甲的经验/)
  assert.doesNotMatch(memory.prompt('second',a),/甲的经验|本群资料/)
  assert.equal(memory.prompt('third',a),'')
  assert.equal(memory.prompt('main','unknown'),'')
  assert.throws(()=>memory.list('main','second'),Notice)
})

test('search paginates older notes within the current actor and team only',async t=>{
  const {memory,a,b,save}=fixture(t)
  await save('成员经验',{scope:'member',member:a})
  await save('跨群规范',{scope:'team'})
  for(let i=0;i<5;i++)await save(String(i).repeat(1950))
  assert.doesNotMatch(memory.prompt('main',a),/跨群规范/)
  assert.equal(memory.find('main',a,{query:'经验'}).total,1)
  assert.equal(memory.find('main',b,{query:'经验'}).total,0)
  assert.equal(memory.find('main',b,{query:'进度',offset:3}).items.length,3)
  assert.equal(memory.find('second',b,{query:'进度'}).total,1)
  assert.equal(memory.find('third',b,{query:'进度'}).total,0)
  assert.throws(()=>memory.find('main',a,{query:'进度',offset:-1}),Notice)
})

test('knowledge mutations require confirmation, current binding, scope, member and exact version',async t=>{
  const {memory,save,current,room}=fixture(t)
  await assert.rejects(save('资料',{confirmed:false}),Notice)
  await assert.rejects(save('资料',{scope:'member',member:'outsider'}),Notice)
  await assert.rejects(save('资料',{title:'长'.repeat(81)}),Notice)
  await assert.rejects(save('字'.repeat(2001)),Notice)
  const {id}=await save('文本')
  await assert.rejects(save('更新',{...current('second'),id,version:1}),Notice)
  await assert.rejects(save('更新',{scope:'team',id,version:1}),Notice)
  await save('更新',{id,version:1})
  await assert.rejects(save('重复更新',{id,version:1}),Notice)
  await assert.rejects(save('',{op:'delete',id,version:1}),Notice)
  assert.equal(memory.list('main','main')[0].text,'更新')
  await save('',{op:'delete',id,version:2})
  assert.deepEqual(memory.list('main','main'),[])
  room.sessions.current=()=>false
  await assert.rejects(save('会话已变更'),Notice)
})

test('large knowledge lists use bounded prompts without a partial JSON record',async t=>{
  const {a,memory,save}=fixture(t)
  const first=await save('最早的成员经验',{scope:'member',member:a})
  for(let i=1;i<60;i++)await save(String(i)+'文'.repeat(1800))
  assert.equal(memory.list('main','main').length,60)
  await assert.rejects(save('超限'),Notice)
  for(let i=0;i<60;i++)await save(String(i)+'资料'.repeat(900),{scope:'team'})
  await assert.rejects(save('超限',{scope:'team'}),Notice)
  const all=memory.list('main','main')
  assert.equal(all.length,120)
  assert.ok(all.some(row=>row.id===first.id))
  assert.equal(memory.list('second','second').length,60)
  await save('更新成员经验',{id:first.id,version:1})
  const prompt=memory.prompt('main',a)
  assert.ok(prompt.length<=8000)
  assert.match(prompt,/参考资料/)
  assert.ok(prompt.split('\n').slice(1).every(row=>JSON.parse(row).text))
})
