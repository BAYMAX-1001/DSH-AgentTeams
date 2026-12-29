import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const load=name=>readFileSync(new URL('../frontend/'+name+'.js',import.meta.url),'utf8')
const controls=load('shared/controls').split('\n').filter(line=>/^const (btn|box|span|opts)=/.test(line)).join('\n')
const source=[controls,...['workflow/layout','workflow/rounds','workflow/plan'].map(load),'WorkflowPanel'].join('\n')
const h=(type,props,...children)=>({type,props:props||{},children})
const nodes=tree=>Array.isArray(tree)?tree.flatMap(nodes):tree?.type?[tree,...nodes(tree.children)]:[]
const text=tree=>Array.isArray(tree)?tree.map(text).join(''):tree?.type?text(tree.children):typeof tree==='string'?tree:''
const task=id=>({id,member:'m',task:'分工 '+id,run:'run'+id,thread:'thread'+id,status:'done',after:[],acceptance:[],tools:[]})

// Capture the contract with the DSH factory separately from the reading
// surface. The host owns the actual card, its keyboard handling and styling.
function mount({draft=false,native=true,recheck=false}={}){
  const w={id:'plan',version:2,goal:'核对退款',anchor:'u:root',state:draft?'draft':'active',
    tasks:draft?[]:[task('A'),task('B')],draft:draft?[task('A')]:[],
    focus:draft?undefined:{phase:'B',stage:'验收退款',stamp:'stamp',revision:7,keys:[],following:true,stageReview:true,
      ready:true,previous:{id:'A',name:'需求确认'},canBack:true,next:[]}}
  const data={team:'team',bindingId:'binding',canPost:true,groupDelegate:true,leader:'lead',workflows:[w],
    members:[{id:'m',name:'执行人',enabled:true,revision:3}],group:[],projects:[]}
  if(recheck){
    const t=w.tasks[1]
    t.quality={status:'failed',version:3}
    t.versions=[{run:t.run,current:true,available:true,status:'done',ordinal:1,excerpt:'核对退款',files:[]}]
  }
  let cursor,tree,live=data,failure
  const values=[],calls=[],offered=[]
  const offer=node=>{offered.push(node);return null}
  if(native)offer.approval=options=>h('approval',options)
  const panel=runInNewContext(source,{
    h,React:{Fragment:'fragment'},WorkflowGraph:'graph',glyph:()=>null,stepDecision:()=>null,format:String,
    RecoveryDetails143:'details',QualityReview:'quality',statusName:String,roundExcerpt37:String,followHint:'',advanceHint:()=>'',
    elapsed:()=>'',memberTokens:()=>'',ProjectReferences:'references',
    teamUi146:{Checkbox:'checkbox'},requestAnimationFrame:fn=>fn(),useEffect(){},onLayout:fn=>fn(),
    useState(value){
      const i=cursor++
      if(!(i in values))values[i]=typeof value==='function'?value():value
      return [values[i],next=>{values[i]=typeof next==='function'?next(values[i]):next}]
    },
    useRef(value){return values[cursor++]??={current:value}},
    activeFlow75:()=>live,refresh:async()=>{},
    async api(action,p){
      assert.equal(action,'groupWorkflow')
      calls.push(JSON.parse(JSON.stringify(p)))
      if(failure)throw failure
      if(p.op==='previewRerun'){
        const source={...w.tasks[1].versions[0],id:'B',task:'分工 B'}
        return structuredClone({...p,source,affected:[source],preserved:['A'],token:'preview'})
      }
      if(p.op==='rerun')return {id:w.id,version:3}
      return {id:w.id}
    }
  })
  const render=()=>{
    cursor=0;offered.length=0
    tree=panel({sid:'s',data,chain:{workflow:w},dialog:true,offer})
  }
  const button=label=>nodes([tree,offered]).find(n=>n.type==='button'&&text(n)===label)
  const click=async label=>{
    const node=button(label)
    assert.ok(node&&!node.props.disabled,label)
    await node.props.onClick();render()
  }
  const fill=(label,value)=>{
    nodes(tree).find(n=>n.props['aria-label']===label).props.onChange({target:{value}})
    render()
  }
  const card=()=>{
    const matched=nodes(offered).filter(n=>n.type==='approval')
    assert.ok(matched.length<=1)
    return matched[0]?.props
  }
  render()
  return {w,data,render,calls,button,click,fill,card,body:()=>text(tree),fields:()=>nodes(tree),
    setLive:room=>{live=room},fail:error=>{failure=error}}
}

test('draft alternatives remain separate from the explicit discard decision',async()=>{
  const ui=mount({draft:true})
  for(const label of ['确认并启动','调整分工','本次跳过计划','丢弃草案'])assert.ok(ui.button(label))
  assert.ok(ui.fields().find(n=>n.type==='checkbox'&&n.props.label==='逐步验收'))
  assert.equal(ui.card(),undefined)
  await ui.click('丢弃草案')
  assert.equal(ui.card().allowLabel,'确认丢弃')
  assert.match(ui.body(),/已启动的工作会保留/)
  ui.card().reject();ui.render()
  assert.equal(ui.calls.length,0)
  assert.ok(ui.button('确认并启动'))
  await ui.click('丢弃草案')
  const stale=ui.card()
  ui.w.version++
  assert.equal(await stale.allow(),false)
  ui.render()
  assert.equal(ui.card(),undefined)
  assert.ok(ui.button('确认丢弃').props.disabled)
  assert.equal(ui.calls.length,0)
})

test('rejecting a return cancels locally and an approved return checks the exact phase and target',async()=>{
  const ui=mount()
  await ui.click('回退上一步')
  assert.match(ui.body(),/保留文件和历史轮次，不自动重跑/)
  assert.equal(ui.card().allowLabel,'确认回退')
  ui.card().reject();ui.render()
  assert.ok(!ui.card()&&ui.button('回退上一步'))
  assert.equal(ui.calls.length,0)
  await ui.click('回退上一步')
  const card=ui.card()
  for(const patch of [{stamp:'new'},{revision:8},{phase:'C'},{canBack:false},{previous:{id:'C'}}]){
    ui.setLive({...ui.data,workflows:[{...ui.w,focus:{...ui.w.focus,...patch}}]})
    assert.equal(await card.allow(),false)
  }
  ui.setLive(undefined)
  assert.equal(card.ready(),false)
  ui.setLive(ui.data)
  const send=card.allow()
  assert.equal(await card.allow(),false)
  await send
  assert.deepEqual(ui.calls,[{session:'s',team:'team',bindingId:'binding',id:'plan',version:2,
    phase:'B',revision:7,stamp:'stamp',op:'backStep',target:'A',confirmed:true}])
})

test('an incomplete change stays cancellable, and a failed native save retains the form for retry',async()=>{
  const ui=mount()
  await ui.click('登记变更')
  assert.equal(ui.card(),undefined)
  assert.ok(ui.button('保存变更').props.disabled)
  ui.fill('变更内容与原因','补充跨月退款')
  ui.fill('预期交付物（可选）','核对表')
  const card=ui.card()
  assert.equal(card.allowLabel,'保存变更')
  assert.doesNotMatch(JSON.stringify(card),/补充跨月退款|核对表/)
  ui.fail(Error('未能保存'))
  assert.equal(await card.allow(),false)
  ui.render()
  assert.equal(ui.card().ready(),true)
  assert.match(ui.body(),/未能保存/)
  ui.fail(null)
  await ui.card().allow();ui.render()
  assert.equal(ui.card(),undefined)
  assert.equal(ui.calls.length,2)
  assert.deepEqual(ui.calls[0],ui.calls[1])
  assert.equal(ui.calls[1].note,'补充跨月退款')
  assert.equal(ui.calls[1].deliverable,'核对表')
  assert.equal(ui.calls[1].op,'stageChange')
})

test('reuse is bound to the checked delivery, without accepting the step',async()=>{
  const ui=mount()
  ui.w.focus.changes=[{seq:6,note:'核对金额'}]
  ui.w.focus.changeImpact=[{id:'A',run:'runA',seq:6,state:'recheck'}]
  ui.render()
  await ui.click('核对后沿用')
  assert.ok(ui.button('确认沿用').props.disabled)
  ui.fill('核对依据','金额一致')
  assert.equal(ui.card().allowLabel,'确认沿用')
  await ui.card().allow()
  assert.deepEqual(ui.calls.map(({op,seq,node,run,choice,evidence})=>({op,seq,node,run,choice,evidence})),
    [{op:'stageCheck',seq:6,node:'A',run:'runA',choice:'kept',evidence:'金额一致'}])
})

test('a change draft survives a revision update but cannot be saved against the newer step',async()=>{
  const ui=mount()
  await ui.click('登记变更')
  ui.fill('变更内容与原因','修改金额')
  const stale=ui.card()
  ui.w.focus.revision++
  ui.render()
  assert.equal(await stale.allow(),false)
  assert.equal(ui.card(),undefined)
  assert.ok(ui.button('保存变更').props.disabled)
  assert.ok(ui.fields().some(n=>n.props.value==='修改金额'))
  assert.equal(ui.calls.length,0)
})

test('reminding a member requires the same supplement receipt and rejection never sends it',async()=>{
  const ui=mount()
  const job={run:'runA',thread:'threadA',member:'m',receipt:{version:'r1',actions:['supplement']}}
  ui.data.projects.push(job)
  ui.w.focus.changes=[{seq:6,note:'核对金额'}]
  ui.w.focus.changeImpact=[{id:'A',run:'runA',seq:6,state:'notify'}]
  ui.render()
  await ui.click('提醒成员')
  assert.equal(ui.card().allowLabel,'确认提醒')
  ui.card().reject();ui.render()
  assert.equal(ui.calls.length,0)
  await ui.click('提醒成员')
  ui.setLive({...ui.data,projects:[{...job,receipt:{...job.receipt,version:'r2'}}]})
  assert.equal(await ui.card().allow(),false)
  ui.setLive(ui.data)
  await ui.card().allow()
  assert.deepEqual(ui.calls,[{session:'s',team:'team',bindingId:'binding',id:'plan',version:2,phase:'B',
    revision:7,stamp:'stamp',op:'notifyStage',seq:6,node:'A',run:'runA',member:'m',thread:'threadA',receiptVersion:'r1',confirmed:true}])
})

test('a host without an approval factory keeps the explicit cancel and confirm controls',async()=>{
  const ui=mount({native:false})
  await ui.click('回退上一步')
  await ui.click('取消')
  assert.equal(ui.calls.length,0)
  await ui.click('回退上一步')
  await ui.click('确认回退')
  assert.deepEqual(ui.calls.map(p=>p.op),['backStep'])
})

test('skip is bound to a fresh draft, executor and exact edited text',async()=>{
  const ui=mount({draft:true})
  await ui.click('本次跳过计划')
  const first=ui.card()
  assert.equal(first.allowLabel,'确认委派')
  assert.ok(!ui.button('确认并启动')&&ui.button('返回计划'))
  ui.fill('本次完整要求','  ')
  assert.equal(await first.allow(),false)
  assert.ok(!ui.card()&&ui.button('确认委派').props.disabled)
  ui.fill('本次完整要求','新的核对要求')
  for(const patch of [{groupDelegate:false},{members:[]},{members:[{...ui.data.members[0],revision:4}]},
    {workflows:[{...ui.w,state:'active'}]},{workflows:[{...ui.w,held:'已暂停'}]}]){
    ui.setLive({...ui.data,...patch})
    assert.equal(await ui.card().allow(),false)
  }
  ui.setLive(ui.data)
  ui.card().reject();ui.render()
  assert.ok(ui.button('确认并启动'))
  assert.equal(ui.calls.length,0)
  await ui.click('本次跳过计划')
  ui.fill('本次完整要求','新的核对要求')
  const approved=ui.card()
  await Promise.all([approved.allow(),approved.allow()])
  assert.deepEqual(ui.calls,[{op:'skip',session:'s',team:'team',bindingId:'binding',member:'m',memberRevision:3,
    text:'新的核对要求',id:'plan',version:2,confirmed:true}])
})

test('rerun approval binds reviewed files, quality version, scope and note without exposing the token',async()=>{
  const ui=mount({recheck:true})
  await ui.click('其他操作与计划详情')
  await ui.click('重新执行本步')
  const initial=ui.card()
  assert.equal(initial.allowLabel,'确认重跑 1 步')
  assert.doesNotMatch(JSON.stringify(initial),/preview/)
  assert.match(ui.body(),/重新执行可能重复已完成的操作/)
  assert.ok(ui.button('重新预览')&&!ui.button('回退上一步')&&!ui.button('查看验收单'))
  assert.equal(ui.fields().find(n=>n.type==='quality').props.offer('other'),null)
  await ui.click('重新预览')
  assert.equal(await initial.allow(),false)
  const t=ui.w.tasks[1],version=t.versions[0]
  for(const patch of [{run:'new'},{quality:{...t.quality,version:4}},
    {versions:[{...version,files:[{digest:'changed'}]}]},{versions:[{...version,available:false}]}]){
    ui.setLive({...ui.data,workflows:[{...ui.w,tasks:[ui.w.tasks[0],{...t,...patch}]}]})
    assert.equal(await ui.card().allow(),false)
  }
  ui.setLive(ui.data)
  ui.card().reject();ui.render()
  assert.equal(ui.card(),undefined)
  await ui.click('重新执行本步')
  ui.fill('补充信息或核验方法',' 核对备注 ')
  const card=ui.card()
  await Promise.all([card.allow(),card.allow()])
  assert.deepEqual(ui.calls.map(p=>p.op),['previewRerun','previewRerun','previewRerun','rerun'])
  assert.deepEqual(ui.calls.at(-1),{session:'s',team:'team',bindingId:'binding',op:'rerun',id:'plan',version:2,
    run:'runB',includeSource:true,token:'preview',note:'核对备注',confirmed:true})
})

test('a failed rerun requires another preview and keeps the recovery note',async()=>{
  const ui=mount({recheck:true})
  await ui.click('其他操作与计划详情')
  await ui.click('重新执行本步')
  ui.fill('补充信息或核验方法','暂不修改原文件')
  const failed=ui.card()
  ui.fail(Error('原交付已更新'))
  assert.equal(await failed.allow(),false)
  ui.render()
  assert.match(ui.body(),/原交付已更新/)
  assert.ok(!ui.card()&&ui.button('确认重跑').props.disabled)
  assert.ok(ui.fields().some(n=>n.props.value==='暂不修改原文件'))
  ui.fail(null)
  await ui.click('重新预览')
  assert.equal(await failed.allow(),false)
  ui.card().reject();ui.render()
  assert.deepEqual(ui.calls.map(p=>p.op),['previewRerun','rerun','previewRerun'])
})

test('an accepted stage cannot advance while a change or return is being confirmed',async()=>{
  const ui=mount()
  Object.assign(ui.w.focus,{accepted:true,next:[{id:'C',name:'复审'}]})
  await ui.click('其他操作与计划详情')
  assert.ok(ui.button('推进下一步'))
  await ui.click('登记变更')
  ui.fill('变更内容与原因','更新口径')
  assert.ok(ui.card()&&!ui.button('回退上一步')&&!ui.button('推进下一步'))
  ui.card().reject();ui.render()
  await ui.click('回退上一步')
  assert.ok(ui.card()&&!ui.button('登记变更')&&!ui.button('推进下一步'))
  ui.card().reject();ui.render()
  assert.ok(ui.button('推进下一步'))
  assert.equal(ui.calls.length,0)
})
