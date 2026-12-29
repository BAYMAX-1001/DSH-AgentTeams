import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

// Mount the source component, including its real DAG, round and review
// renderers. This fixture does not need a native DSH workspace or a bundle.
const load=name=>readFileSync(new URL('../frontend/'+name+'.js',import.meta.url),'utf8')
const reviewText=runInNewContext(load('delivery/preview')+'\nreviewText')
const controls=load('shared/controls').split('\n').filter(l=>/^const (btn|box|span|opts)=/u.test(l)).join('\n')
const source=[controls,...['workflow/layout','workflow/rounds','workflow/plan'].map(load),'WorkflowPanel'].join('\n')
const rows=v=>Array.isArray(v)?v.flatMap(rows):v?.type?[v,...v.children.flatMap(rows)]:[]
const label=v=>Array.isArray(v)?v.map(label).join(''):v?.type?label(v.children):typeof v==='string'?v:''
const task=(id,extra={})=>({id,task:'步骤 '+id,after:[],status:'queued',acceptance:[],kind:'general',tools:[],versions:[],...extra})
const plan=(next=['B'])=>({id:'plan',anchor:'u:original',goal:'核对订单号',version:3,state:next.length?'active':'done',
  tasks:[task('A',{run:'r',status:'done'}),...next.map(id=>task(id,{after:['A']}))],draft:[],
  focus:{phase:'A',stage:'字段',following:true,ready:true,accepted:false,revision:4,stamp:'v4',keys:[],stageReview:true,
    next:next.map(id=>({id,name:'步骤 '+id}))}})
function mount(w,options={}){
  let at=0,nodes
  const calls=[],state=[]
  const data={team:'t',bindingId:'b',canPost:true,groupDelegate:true,members:[{id:'m',name:'甲',enabled:true}],
    group:[],projects:[],workflows:w?[w]:[]}
  const panel=runInNewContext(source,{
    React:{Fragment:'fragment'},WorkflowGraph:'graph',GroupFeed:'feed',glyph:()=>null,
    stepDecision:()=>null,reviewText,deliveryBody:({text})=>text,roundExcerpt37:text=>text,
    useState(value){
      const i=at++
      if(!(i in state))state[i]=typeof value==='function'?value():value
      return [state[i],next=>{state[i]=typeof next==='function'?next(state[i]):next}]
    },
    useRef(value){return state[at++]??={current:value}},
    useEffect(effect){if(options.observeEffects)effect()},requestAnimationFrame:f=>f(),refresh:async()=>{},
    h:(type,props,...children)=>({type,props:props||{},children}),
    api:async(name,p)=>{
      assert.equal(name,'groupWorkflow')
      calls.push(JSON.parse(JSON.stringify(p)))
      return p.op==='stageReport'?{stamp:'materials',items:[],edges:[]}:{id:'plan'}
    }
  })
  const render=()=>{
    at=0
    nodes=rows(panel({sid:'s',data,dialog:true,chain:w?{workflow:w}:undefined,onSaved:()=>{},...options}))
  }
  const attr=name=>nodes.find(n=>n.props[name]==='')
  const byText=(type,text)=>nodes.find(n=>n.type===type&&label(n)===text)
  const fill=(name,value)=>{
    const node=nodes.find(n=>n.props['aria-label']===name)
    assert.ok(node,name)
    node.props.onChange({target:{value}})
    render()
  }
  const open=async()=>{
    attr('data-step-review').props.onToggle({currentTarget:{open:true}})
    await new Promise(resolve=>setImmediate(resolve))
    render()
  }
  const click=async name=>{
    const el=byText('button',name)
    assert.ok(el&&!el.props.disabled,name+' unavailable')
    await el.props.onClick()
    render()
  }
  render()
  return {calls,render,attr,open,fill,click,data,byText,nodes:()=>nodes}
}

test('144 the original question opens directly in a draft editor, retaining all source deliveries and version',async()=>{
  const origin={key:'u:root',version:5,text:'订单导出'}
  const ui=mount(null,{origin,sources:[{run:'X',member:'m',title:'分页'},{run:'Y',member:'m',title:'金额'}]})
  assert.equal(ui.nodes().find(n=>n.props['aria-label']==='本次总目标').props.value,origin.text)
  assert.match(label(ui.nodes()[0]),/沿用原问题的 2 项交付/)
  assert.doesNotMatch(label(ui.nodes()[0]),/手动编排|新建计划|收起新建/)
  ui.fill('T1 要求','验收剩余交付')
  ui.byText('label','逐步验收').children[0].props.onChange({target:{checked:true}})
  ui.render()
  assert.equal(ui.calls.length,0)
  await ui.click('保存草案')
  const [p]=ui.calls
  assert.equal(p.anchor,origin.key)
  assert.equal(p.anchorVersion,origin.version)
  assert.equal(p.op,'draft')
  assert.equal(p.stepwise,true)
  assert.equal(p.fromRun,undefined)
  assert.equal(p.tasks[0].task,'验收剩余交付')
})

test('144 template selection preserves the goal and does not dispatch',async()=>{
  const ui=mount(null)
  ui.data.workflowTemplates=[{id:'template',name:'导出模板',tasks:[task('A')]}]
  ui.fill('本次总目标','新目标')
  await ui.click('导出模板')
  assert.equal(ui.calls.length,0)
  await ui.click('保存草案')
  assert.equal(ui.calls[0].goal,'新目标')
  assert.equal(ui.calls[0].tasks[0].task,'步骤 A')
})

for(const [text,after,next] of [['验收并继续','advance',['B']],['验收并完成','finish',[]],['仅验收',undefined,['B']]])
  test('144 '+text+' validates the selected review and submits just one decision',async()=>{
    const ui=mount(plan(next))
    assert.equal(ui.attr('data-step-accept'),undefined)
    assert.equal(ui.calls.length,0)
    await ui.open()
    assert.ok(ui.attr('data-step-only'))
    assert.ok(ui.attr('data-step-accept'))
    await ui.click(text)
    assert.deepEqual(ui.calls.map(p=>p.op),['stageReport','acceptStep'])
    assert.deepEqual(ui.calls[1],{session:'s',bindingId:'b',team:'t',id:'plan',phase:'A',version:3,revision:4,
      confirmed:true,stamp:'v4',op:'acceptStep',materialStamp:'materials',...after&&{afterAccept:after},...after==='advance'&&{target:'B'}})
  })

test('144 multiple destinations require an explicit choice scoped to this revision',async()=>{
  const w=plan(['B','C']),ui=mount(w)
  await ui.open()
  assert.equal(ui.attr('data-step-accept').props.disabled,true)
  assert.equal(ui.attr('data-step-only').props.disabled,false)
  ui.fill('选择下一步','C')
  assert.equal(ui.attr('data-step-accept').props.disabled,false)
  w.focus.revision++
  ui.render()
  assert.equal(ui.attr('data-step-accept'),undefined)
  await ui.open()
  assert.equal(ui.attr('data-step-target').props.value,'')
  ui.fill('选择下一步','B')
  await ui.click('验收并继续')
  assert.equal(ui.calls.at(-1).target,'B')
})

test('144 each draft can start stepwise even while another task awaits review',async()=>{
  const w={...plan(),focus:undefined,tasks:[],draft:[task('X')],policy:{stepwise:true}}
  const ui=mount(w)
  ui.data.workflows.push({...plan(),id:'other'})
  ui.render()
  assert.ok(ui.byText('label','逐步验收').children[0].props.checked)
  await ui.click('确认并启动')
  assert.equal(ui.calls[0].id,w.id)
  assert.equal(ui.calls[0].stepwise,true)
})

test('144 unknown legacy settings require an explicit action before resuming',async()=>{
  for(const [label,stepwise] of [['逐步验收并继续',true],['按依赖自动继续',false]]){
    const ui=mount({...plan(),focus:undefined,policy:{unknown:true}})
    assert.ok(ui.attr('data-plan-recovery'))
    assert.equal(ui.calls.length,0)
    await ui.click(label)
    assert.deepEqual(ui.calls,[{session:'s',bindingId:'b',team:'t',id:'plan',version:3,op:'resumePending',stepwise,confirmed:true}])
  }
})

test('144 adjustment opens a preview editor without a mutation, while the sidebar remains read-only',()=>{
  const ui=mount(plan(),{adjust:true})
  assert.equal(ui.nodes().find(n=>n.props.className==='at143-edit').props.open,true)
  assert.equal(ui.calls.length,0)
  const sidebar=mount(plan(),{graphOnly:true,dialog:false})
  assert.equal(sidebar.attr('data-step-review'),undefined)
  assert.equal(sidebar.nodes().find(n=>n.type==='textarea'),undefined)
  assert.equal(sidebar.calls.length,0)
})

test('144 resume a paused step directly, but never offer a closed step for resumption',async()=>{
  const w=plan()
  w.focus.following=false
  const ui=mount(w)
  assert.match(label(ui.nodes()[0]),/先继续归入，再核对并验收本步/u)
  assert.equal(ui.attr('data-step-review'),undefined)
  await ui.click('继续归入')
  assert.deepEqual(ui.calls,[{session:'s',bindingId:'b',team:'t',id:'plan',version:3,op:'followStep',phase:'A',revision:4,confirmed:true}])
  w.focus.accepted=true
  ui.render()
  assert.match(label(ui.nodes()[0]),/已保留验收结果/u)
  assert.ok(!ui.byText('button','推进下一步'))
  w.focus.notice='已归档'
  ui.render()
  assert.ok(!ui.byText('button','继续归入'))
})

test('144 the sidebar only reads historical rounds on request',()=>{
  const w=plan([])
  Object.assign(w.tasks[0],{round:2,phaseRound:2})
  const ui=mount(w,{graphOnly:true,dialog:false,observeEffects:true})
  assert.equal(ui.calls.length,0)
  ui.attr('data-flow-plan').props.onClick()
  ui.render()
  assert.equal(ui.calls.length,0)
  ui.byText('button','展开历史轮次').props.onClick()
  ui.render()
  assert.deepEqual(ui.calls.map(p=>p.op),['history'])
  const detail=mount(w,{graphOnly:true,dialog:false,observeEffects:true})
  detail.attr('data-flow-history').props.onClick()
  detail.render()
  assert.deepEqual(detail.calls.map(p=>p.op),['history'])
})
