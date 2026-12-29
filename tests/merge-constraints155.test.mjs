import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeRules,mergeVerdict} from '../plugin/merge-constraints.js'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {locations,saveBinding} from '../plugin/browser-locations.js'

const file='src/limits.js'
const text=(lo=1,hi=80)=>'const minQty = '+lo+';\n\nconst defaultQty = 30;\n\nconst maxQty = '+hi+';\n'
const range='业务约束 minQty <= defaultQty <= maxQty'

test('literal chains validate every adjacent pair, including the strict and reversed variants',()=>{
  const verdict=(constraint,value)=>mergeVerdict(mergeRules(constraint),file,value)
  for(const rule of [range,'maxQty ≥ defaultQty ≥ minQty','业务约束 "minQty" <= "defaultQty" <= "maxQty"']){
    assert.equal(verdict(rule,text(30,30)),'passed')
    assert.equal(verdict(rule,text(31,40)),'conflict')
    assert.equal(verdict(rule,text(10,29)),'conflict')
  }
  assert.equal(verdict('minQty <= defaultQty < maxQty',text(30,30)),'conflict')
  const check=rule=>mergeVerdict(mergeRules('业务约束 '+rule),'ranges.json','{"a":1,"b":2,"c":3}')
  for(const bad of ['a <= b <=','a <= b <= getMax()','a <= b <= c + 1','a + b <= c',
    Array(18).fill('a').join(' <= ')])assert.equal(check(bad),'unknown',bad)
  assert.equal(check('a < b <= c'),'passed')
})

async function setup(t,mode){
  const f=await mergeHost(t,{file,base:text()}),wf=f.room.group.workflow
  const run=async(sid,args)=>{
    const invoke=op=>wf.act({session:sid,team:f.team,bindingId:f.room.workspace.route(sid).bindingId,confirmed:true,...op})
    const draft=await invoke({op:'draft',...args})
    await invoke({...draft,op:'confirm',stepwise:false})
    return draft.id
  }
  const a={id:'A',member:f.a,task:'必须修改 '+file+' 调整下限',writeScopes:[file]}
  const b={id:'B',member:f.b,task:'必须修改 '+file+' 调整上限',writeScopes:[file]}
  const c={id:'C',member:f.a,task:'核对清单',after:['A']}
  const cross=mode.startsWith('cross')
  let left,right
  if(cross){
    const route=f.room.group.current('other')
    f.db.tx(()=>saveBinding(f.room,route,{path:f.repo,confirmed:true,scope:'session',
      locationVersion:locations(f.room,route).locationVersion}))
    left=await run('main',{goal:range,tasks:[a,c]})
    right=await run('other',{goal:'调整数量',tasks:[b,{...c,after:['B']}]})
  }else{
    if(mode!=='independent')c.after.push('B')
    left=right=await run('main',{goal:range,tasks:[a,b,c]})
  }
  await f.pending(2)
  const first=wf.runs(left).find(r=>r.node==='A'),second=wf.runs(right).find(r=>r.node==='B')
  const x=f.agent(first),y=f.agent(second)
  if(cross)y.session.header.parentSession='other'
  await f.ok(x,'read')
  if(mode!=='serial')await f.ok(y,'read')
  await f.ok(x,'edit',{old_string:'minQty = 1',new_string:'minQty = 15'})
  if(mode==='cross-finished'){
    assert.equal((await f.deliver(first,'已完成')).status,'done')
    await f.pending(3)
    await f.deliver(wf.runs(left).find(r=>r.node==='C'),'已核对')
    await wf.wake('main')
    assert.equal(wf.read(left).state,'done')
  }else if(!['independent','cross-live'].includes(mode)){
    assert.equal((await f.deliver(first,'已完成')).status,'done')
  }
  if(['serial','reread','cross-reread','cross-finished'].includes(mode))await f.ok(y,'read')
  await f.ok(y,'edit',{old_string:'maxQty = 80',new_string:'maxQty = 20'})
  assert.equal(f.text(),text(15,20))
  return {f,wf,left,right,first,second,y}
}

for(const mode of ['merge','serial','reread','independent','cross-live','cross-reread','cross-finished','cross-fix'])
test('range checks follow current version, active domain and dependent readers, '+mode,hostOptions,async t=>{
  const {f,wf,left,right,first,second,y}=await setup(t,mode)
  if(mode==='independent'||mode==='cross-live'){
    assert.equal((await f.deliver(first,'已完成')).status,'blocked')
    assert.ok(!wf.runs(left).some(r=>r.node==='C'))
  }
  if(mode==='cross-fix'){
    await f.ok(y,'read')
    await f.ok(y,'edit',{old_string:'maxQty = 20',new_string:'maxQty = 45'})
    assert.equal(f.text(),text(15,45))
  }
  const valid=mode==='cross-finished'||mode==='cross-fix'
  const verdict=await f.deliver(second,'成员报告已完成')
  assert.equal(verdict.status,valid?'done':'blocked')
  if(!valid){
    assert.match(JSON.stringify(verdict.messages),/合并业务待核对/)
    assert.doesNotMatch(JSON.stringify(verdict.messages),/minQty|defaultQty|maxQty/)
  }
  await Promise.all(Array.from({length:8},()=>wf.wake(right===left?'main':'other')))
  assert.equal(wf.runs(right).filter(r=>r.node==='C').length,Number(valid))
})
