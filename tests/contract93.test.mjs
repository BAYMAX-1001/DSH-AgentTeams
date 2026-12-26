import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {attachLeaderTasks} from '../plugin/leader-tasks.js'

const sources=['chat/round-index.mjs','chat/reading.js','chat/contract.js']
  .map(path=>readFileSync(new URL('../frontend/'+path,import.meta.url),'utf8').replace(/export \{.*\}/,'')).join('\n')
const h=(type,props,...children)=>({type,props:props||{},children})
const all=n=>Array.isArray(n)?n.flatMap(all):n?.type?[n,...all(n.children)]:[]
const by=(n,name)=>all(n).filter(el=>el.props.className?.split(' ').includes('at93-'+name))
const checklist=(n,name)=>all(n).filter(el=>el.props.className?.split(' ').includes('at97-'+name))
const label=n=>Array.isArray(n)?n.map(label).join(''):n?.type?label(n.children):typeof n==='string'?n:''
const click=(n,name)=>by(n,name)[0].props.onClick()
const original='u:original'
function room(state='recorded'){
  const intent={state,source:original,anchor:original,kind:'task',origin:'leader',goal:'核对分页',
    scope:['导出'],acceptance:['覆盖第二页'],prohibitions:['不改库'],next:['查日志'],updatedAt:1}
  return {sessionId:'s',kind:'team',team:'t',bindingId:'b',canPost:true,active:true,members:[],projects:[],
    group:[{key:original,mine:true,text:'相同问题',intent},{key:'u:other',mine:true,text:'相同问题'}]}
}
function fixture(data){
  let cursor=0,live=data
  const calls=[],values=[],draft={phase:'plain',draft:'',draftRev:7}
  const {TaskContract93}=runInNewContext(sources+';({TaskContract93})',{
    h,useState(value){const i=cursor++;return [values[i]??value,v=>values[i]=v]},
    span:(className,...parts)=>h('span',{className},...parts),box:(className,...parts)=>h('div',{className},...parts),
    btn:(text,onClick,className,disabled)=>h('button',{onClick,className,disabled},text),statusName:String,
    format:()=>'12月3日',activeFlow75:()=>live?.bindingId===data.bindingId?live:null,
    locate43:(sid,data,key)=>calls.push(key),openRun:(sid,p)=>calls.push(p.run),topics79:()=>[],
    api:async(action,args)=>calls.push([action,{...args}]),refresh:async()=>calls.push('refresh'),
    facade:()=>({state:{getSnapshot:()=>draft},focus:()=>calls.push('focus'),
      insertText:(text,span)=>calls.push([text,{...span}]),submit:()=>assert.fail('must not submit')})
  })
  const render=()=>{
    cursor=0
    return TaskContract93({sid:'s',data,item:data.group[0]})
  }
  return {calls,draft,render,open:()=>{click(render(),'toggle');return render()},setLive:v=>{live=v}}
}

test('only the original, unmodified user message in a bound team owns the contract',()=>{
  for(const patch of [{mine:false},{edited:true},{deleted:true},{intent:null},
    {intent:{source:'u:other',anchor:original}},{followup:{anchor:'u:other'}},{followup:{state:'choose'}}]){
    const data=room()
    Object.assign(data.group[0],patch)
    assert.equal(fixture(data).render(),null)
  }
  const d=room()
  assert.equal(fixture({...d,bindingId:null}).render(),null)
  assert.equal(fixture({...d,group:[...d.group,d.group[0]]}).render(),null)
})

test('registration, blocking, waiting, real dispatch and final states remain distinct across snapshots',async()=>{
  const d=room(),f=fixture(d)
  assert.match(label(f.render()),/已登记 · 未派发/)
  assert.equal(by(f.render(),'body').length,0)
  const view=f.open()
  assert.match(label(view),/核对分页.*导出.*覆盖第二页.*不改库.*查日志.*登记不会授予执行权限/)
  await click(view,'cancel')
  assert.deepEqual(f.calls,[['groupIntent',{op:'cancel',session:'s',team:'t',bindingId:'b',source:original,confirmed:true}],'refresh'])
  for(const [status,text] of [['pending','待派发'],['started','已派发'],['blocked','接续受阻']]){
    const x=room()
    x.group[0].scheduler={state:status,reason:'核对权限'}
    const v=fixture(x).open()
    assert.ok(label(v).includes(text))
    assert.equal(v.props['data-attention'],status==='blocked')
    if(status==='started')assert.equal(by(v,'cancel').length,0)
  }
  for(const state of ['held','cancelled','done','expired']){
    const view=fixture(room(state)).open()
    assert.equal(view.props['data-state'],state)
    assert.equal(by(view,'cancel').length,0)
  }
})

test('clarifying writes only to an empty native draft and stale actions never target a replacement binding',async()=>{
  const d=room('confirm')
  d.group[0].intent.question='是否允许写入？'
  const f=fixture(d),view=f.open()
  assert.match(label(view),/待确认.*是否允许写入/)
  f.draft.draft='保留已有文字'
  await click(view,'clarify')
  assert.match(label(f.render()),/原内容已保留/)
  assert.equal(f.draft.draft,'保留已有文字')
  f.draft.draft=''
  f.setLive({...d,bindingId:'changed'})
  await click(view,'clarify')
  await click(view,'cancel')
  f.setLive(room('started'))
  await click(view,'cancel')
  assert.deepEqual(f.calls,[])
  f.setLive(d)
  await click(view,'clarify')
  assert.deepEqual(f.calls,[['关于12月3日的问题，我想补充，',{start:0,end:0,draftRev:7}],'focus'])
})

test('task memory links only explicit human sources, matched steps and accepted deliveries',async()=>{
  const d=room('pending')
  const step={run:'one',anchor:original,thread:'th',member:'m',name:'开发',status:'done',receipt:{state:'done',accepted:true,replySeq:1}}
  d.group[0].leaderPlan={title:'排查根因',stage:'diagnose',next:'等待负责人验收'}
  d.projects.push(step,{...step,run:'other',anchor:'u:other'})
  d.group.push({key:'u:extra',mine:true,text:'检查分页',followup:{anchor:original}},
    {key:'u:removed',mine:true,text:'不再可见',deleted:true},
    {key:'m:1',kind:'reply',run:'one',thread:'th',anchor:original,agent:'m',text:'交付结果'})
  d.taskContexts=[{anchor:original,sources:['u:extra','u:removed','m:1'],runs:1,records:2,deliveries:1,checks:3}]
  const f=fixture(d),view=f.open()
  assert.match(label(view),/已派发.*排查根因.*等待负责人验收.*1 项分工.*2 条记录.*1 条交付.*3 项验收条件/)
  assert.deepEqual(by(view,'source').map(n=>n.props['data-source']),[original,'u:extra'])
  assert.deepEqual(by(view,'step').map(n=>n.props['data-run']),['one'])
  for(const el of [...by(view,'source'),...by(view,'job'),...by(view,'delivery')])await el.props.onClick()
  assert.deepEqual(f.calls,[original,'u:extra','one','m:1'])
  for(const patch of [{agent:'stranger'},{anchor:'u:other'},{thread:'other'},{edited:true},{deleted:true}]){
    const x=structuredClone(d)
    Object.assign(x.group.at(-1),patch)
    assert.equal(by(fixture(x).open(),'delivery').length,0)
    f.setLive(x)
    await click(view,'delivery')
    assert.equal(f.calls.length,4)
  }
})

test('live dispatches and follow-ups share one compact checklist under their original question',async()=>{
  const d=room('started')
  d.projects.push(
    {run:'run1',thread:'th1',anchor:original,name:'小周',member:'z',dispatchState:'sent',status:'running',
      execution:{task:'排查根因'}},
    {run:'run2',thread:'th2',anchor:original,name:'小王',member:'w',dispatchState:'failed',status:'blocked',
      execution:{task:'核查边界'},receipt:{advice:'需要复现步骤'}},
    {run:'run3',thread:'th3',anchor:'u:other',name:'小周',member:'z',dispatchState:'sent',status:'running',
      execution:{task:'另一个问题的分工'}})
  d.group.push({key:'u:add',mine:true,text:'还要回归',
    followup:{anchor:original,kind:'repair',state:'pending',regression:true}})
  attachLeaderTasks(d)
  const f=fixture(d),collapsed=f.render()
  assert.equal(by(collapsed,'contract').length,1)
  assert.equal(checklist(collapsed,'task').length,0)
  assert.equal(collapsed.props['data-attention'],true)
  assert.match(label(collapsed),/受阻.*剩余 4 项.*小王.*需要复现步骤/)
  const full=f.open()
  assert.equal(checklist(full,'task').length,4)
  assert.equal(checklist(full,'inspect').length,2)
  assert.match(label(full),/受阻.*小王.*核查边界.*需要复现步骤.*执行中.*小周.*排查根因.*待推进.*修复与自测.*独立回归/)
  assert.doesNotMatch(label(full),/另一个问题的分工/)
  assert.equal(by(full,'job').length,0)
  const action=checklist(full,'inspect')[0]
  await action.props.onClick()
  assert.deepEqual(f.calls,['run2'])
  for(const patch of [{thread:'new'},{anchor:'u:other'},{execution:{task:null}},{receipt:{nextRun:'retry'}}]){
    const next=structuredClone(d)
    Object.assign(next.projects[1],patch)
    f.setLive(next)
    await action.props.onClick()
  }
  const next=structuredClone(d)
  next.group[0].leaderTasks.items.find(t=>t.run==='run2').state='done'
  f.setLive(next)
  await action.props.onClick()
  assert.deepEqual(f.calls,['run2'])
  assert.match(label(f.render()),/任务已更新/)
})

test('workflow previews work without an intent and completed or cancelled records add no extra panels',()=>{
  const d=room()
  attachLeaderTasks(d)
  const proposal=fixture(d).open()
  assert.match(label(proposal),/已登记 · 未派发.*待推进/)
  assert.equal(checklist(proposal,'inspect').length,0)
  delete d.group[0].intent
  delete d.group[0].leaderTasks
  assert.equal(fixture(d).render(),null)
  d.members.push({id:'x',name:'张工'})
  d.workflows=[{id:'w',anchor:original,tasks:[],draft:[
    {id:'a',task:'核对原始资料',member:'x'},{id:'b',task:'评估影响',member:'x'}
  ]}]
  attachLeaderTasks(d)
  assert.match(label(fixture(d).open()),/任务进度待你确认.*剩余 2 项.*张工.*计划草案待用户确认/)
  const item=d.group[0]
  item.leaderTasks={state:'paused',items:[
    {id:'1',state:'done',title:'已交付'},
    {id:'2',state:'cancelled',title:'已撤销'},
    {id:'3',state:'paused',title:'核对报告',reason:'等待恢复'},
    ...Array.from({length:6},(_,n)=>({id:'p'+n,state:'pending',title:'任务 '+n}))
  ]}
  const panel=fixture(d).open()
  assert.match(label(panel),/已暂停.*剩余 7 项.*等待恢复.*已完成 1 项.*已停止 1 项/)
  assert.match(label(panel),/其余 3 项/)
  assert.equal(checklist(panel,'inspect').length,0)
  item.leaderTasks.items=item.leaderTasks.items.slice(0,2)
  assert.equal(fixture(d).render(),null)
  item.intent={kind:'task',source:original,anchor:original,state:'done',goal:'清理旧记录'}
  assert.equal(checklist(fixture(d).open(),'remaining').length,0)
})

test('invalid links and edited additions cannot contribute checklist text or assignment controls',()=>{
  const d=room()
  const extra={key:'u:extra',mine:true,followup:{anchor:original}}
  d.group.push(extra)
  d.projects.push({run:'foreign',thread:'x',anchor:'u:other',status:'queued'})
  d.group[0].leaderTasks={state:'review',items:[
    {id:'a',state:'review',title:'等待核对',source:extra.key},
    {id:'b',state:'waiting',title:'不应跨问题出现',run:'foreign'},
    {id:'c',state:'pending',title:'不应复用已删除来源',source:'u:missing'}
  ]}
  const panel=fixture(d).open()
  assert.match(label(panel),/待负责人核对.*剩余 1 项.*等待核对/)
  assert.doesNotMatch(label(panel),/不应/)
  for(const patch of [{edited:true},{deleted:true},{mine:false},{followup:{anchor:'u:other'}},{followup:{anchor:original,state:'choose'}}]){
    const next=structuredClone(d)
    Object.assign(next.group.at(-1),patch)
    assert.equal(checklist(fixture(next).open(),'remaining').length,0)
  }
})
