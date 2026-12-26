import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const sources=['chat/round-index.mjs','chat/reading.js','chat/contract.js']
  .map(path=>readFileSync(new URL('../frontend/'+path,import.meta.url),'utf8').replace(/export \{.*\}/,'')).join('\n')
const h=(type,props,...children)=>({type,props:props||{},children})
const all=n=>Array.isArray(n)?n.flatMap(all):n?.type?[n,...all(n.children)]:[]
const by=(n,name)=>all(n).filter(el=>el.props.className?.split(' ').includes('at93-'+name))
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
