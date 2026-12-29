import test from 'node:test'
import assert from 'node:assert/strict'
import {missingMember} from '../plugin/merge-shape.js'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const program=(fields,access)=>'export function load(){return {'+fields+'}}\n\nfunction count(){return load().'+access+'}\n'

test('static check distinguishes missing keys from optional, opaque and unrelated code',()=>{
  for(let i=0;i<1024;i++){
    const key='items'+i, props='entries:[1,2],title:"内容",'+key+':[1]'
    const ref=key+'.length'
    assert.equal(missingMember('data.js',program('rows:[1]',ref)),true)
    assert.equal(missingMember('data.ts',program(props,ref)),false)
    assert.equal(missingMember('data.cjs',program('rows:[1]',key+'?.length')),false)
    assert.equal(missingMember('data.mjs',program('...state',ref)),false)
  }
  const invalid=program('rows:[]','entries.length')
  for(const s of ['/* '+invalid+' */',JSON.stringify(invalid),'const other = 1;\n'+invalid,
    program('rows:[]','toString()'),program('rows:[]','entries'),invalid.repeat(2000),
    invalid.replace('load()','load(x)'),invalid.replace('rows:[]','get entries(){return []}')])
    assert.equal(missingMember('data.js',s),false)
  assert.equal(missingMember('readme.md',invalid),false)
  assert.equal(missingMember('data.js',invalid,true),true)
  assert.equal(missingMember('data.js',invalid.replace('rows','entries'),true),false)
  assert.equal(missingMember('data.js',program('...state','entries.length'),true),undefined)
})

for(const mode of ['write','edit'])for(const order of [[0,1],[1,0]])for(const repair of [false,true])
test('merged producer and consumer must agree before delivery '+[mode,order,repair],hostOptions,async t=>{
  const file='src/order.js',base=program('rows:[1],items:[1]','rows.length')
  const f=await mergeHost(t,{file,base}), wf=f.room.group.workflow
  const p=await f.call('group_plan',{op:'draft',goal:'改订单并出报告',tasks:[
    {id:'A',member:'甲',task:'整理返回字段',writeScopes:[file]},
    {id:'B',member:'乙',task:'统一计数方式',writeScopes:[file]},
    {id:'C',member:'丙',task:'出报告',after:['A','B']}]})
  await f.pending(2)
  const jobs=['A','B'].map(id=>wf.runs(p.id).find(j=>j.node===id))
  const agents=jobs.map(f.agent)
  await Promise.all(agents.map(a=>f.ok(a,'read')))
  for(const i of order){
    const old_string=i?'rows.length':'rows:[1],items:[1]',new_string=i?'items.length':'rows:[1]'
    await f.ok(agents[i],mode,mode==='edit'?{old_string,new_string}:{content:base.replace(old_string,new_string)})
  }
  assert.equal(f.text(),program('rows:[1]','items.length'))
  const last=agents[order[1]]
  await f.ok(last,'read')
  if(repair)await f.ok(last,'edit',{old_string:'rows:[1]',new_string:'rows:[1],items:[1,2]'})
  assert.equal((await f.deliver(jobs[order[0]],'已完成')).status,'done')
  assert.equal((await f.deliver(jobs[order[1]],'已完成')).status,repair?'done':'blocked')
  await wf.wake('main')
  await f.pending(repair?3:2)
  assert.equal(wf.runs(p.id).some(j=>j.node==='C'),repair)
})
