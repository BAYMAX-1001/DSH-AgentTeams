import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

// Exercise the shipping composer adapter with host components represented by
// opaque types. A plain HTML control cannot satisfy a native-control lookup.
const part=(path,from,to)=>{
  const code=readFileSync(new URL('../frontend/'+path+'.js',import.meta.url),'utf8')
  const a=from?code.indexOf(from):0,b=to?code.indexOf(to,a):code.length
  assert.ok(a>=0&&b>a,path)
  return code.slice(a,b)
}
const source=[
  part('shared/controls','const opts=','const row='),
  part('shared/decision-controls'),part('tasks/controls'),part('tasks/deadlines'),
  part('delivery/acceptance'),part('tasks/overview','function TaskView('),
  part('composer/recovery','function BlockedOptions143(','function ExecutionRecovery143('),
  part('composer/approvals','function RunApproval146(','function ActionBody143('),
  part('composer/approvals','function DispatchDialog('),
  '({DispatchDialog,BlockedOptions143,DeliveryClose80,TaskView,GroupControls,QualityReview,DeadlineControl,TeamButton146,runOffer146,RunApproval146})'
].join('\n')
const noop=()=>{}
const h=(type,props,...kids)=>({type,key:props?.key,props:{...props,...kids.length&&{children:kids.length===1?kids[0]:kids}}})
const React={Fragment:'fragment',isValidElement:n=>!!n?.type,forwardRef:fn=>fn,
  cloneElement:(node,_,children)=>h(node.type,node.props,children)}
const Button=Symbol('DSH Button'),Input=Symbol('DSH Input'),Checkbox=Symbol('DSH Checkbox')
function fixture(p,extra={}){
  const sid='main',data={sessionId:sid,kind:'team',team:'team',bindingId:'bind',canPost:true,projects:[p],...extra}
  let live=data,taken=false,state=[],index=0,current=null,cleanup
  const calls=[]
  const ui=runInNewContext(source,{
    h,React,teamUi146:{Button,Input,Checkbox},ActionBody143:'body',RecoveryFooter143:'footer',
    createPortal:n=>n,useChatSeat143:()=>({}),document:{createElement:()=>({})},
    useRef:value=>state[index++]??={current:value},onLayout:fn=>{cleanup=fn()},useEffect:noop,
    useState:value=>{
      const i=index++
      if(!(i in state))state[i]=typeof value==='function'?value():value
      return [state[i],v=>state[i]=typeof v==='function'?v(state[i]):v]
    },
    activeFlow75:()=>live,latest:()=>live,nativeComposer144:()=>taken,refresh:noop,
    isWorkspace:()=>true,approvalDetails:noop,workerWrites104:noop,span:noop,glyph:noop,stamp:noop,elapsed:noop,
    replacementMembers:()=>[{id:'b',name:'乙'}],fire:noop,setTimeout:noop,
    api:async(action,body)=>{
      calls.push(structuredClone({action,...body}))
      if(action==='groupExtendDeadline')return {revision:body.revision+1,minutes:body.minutes,deadlineAt:Date.now()+900000}
    }
  })
  const nodes=n=>Array.isArray(n)?n.flatMap(nodes):!n?.type?[]:
    n.type===ui.TeamButton146?nodes(n.type(n.props)):[n,...nodes(n.props.children)]
  const dialog=nodes(ui.DispatchDialog({sid,data,item:{id:'item',project:p},items:[],renderFactorySlot:h}))
  dialog.find(n=>n.type==='section').props.ref.current={isConnected:true}
  const offer=dialog.find(n=>n.type==='body').props.offer
  const mount=(name,props={},initial=[])=>{
    state=initial
    const render=()=>{index=0;return nodes(ui[name]({sid,p,project:p,data,offer,...props}))}
    const find=key=>render().find(n=>n.type===key||n.props['aria-label']===key||n.props.children===key)
    return {find,buttons:()=>render().filter(n=>n.type===Button),press:key=>find(key).props.onClick(),
      fill:(key,value)=>find(key).props.onChange({target:{value}})}
  }
  const scope=owner=>ui.runOffer146(offer,owner,current,next=>{current=typeof next==='function'?next(current):next})
  return {data,mount,calls,publish:value=>{live=value},take:()=>{taken=true},
    scope,show:ui.RunApproval146,release:()=>cleanup?.()}
}

test('read-only recovery uses one approval card, rejection returns to options and a stale receipt cannot replay',async()=>{
  const p={run:'r',thread:'tr',member:'writer',status:'blocked',receipt:{version:'v',mayVerify:true}}
  const f=fixture(p,{inboxArchive:{'r:r':{revision:4,version:'m'}}})
  const ui=f.mount('BlockedOptions143'),approval=()=>ui.find('conversation.approval.card')?.props
  assert.equal(ui.find('只读核对交付文件').type,Button)
  ui.press('只读核对交付文件')
  assert.match(approval().description,/模型费用/)
  assert.equal(approval().remember,undefined)
  await approval().onReject()
  assert.equal(approval(),undefined)
  ui.press('不再跟进，归档待办')
  assert.equal(approval(),undefined)
  assert.equal(ui.find('确认归档').type,Button)
  ui.press('取消')
  assert.equal(f.calls.length,0)
  ui.press('只读核对交付文件')
  f.publish({...f.data,projects:[{...p,receipt:{...p.receipt,version:'new'}}]})
  await assert.rejects(approval().onAllow())
  assert.equal(f.calls.length,0)
  f.publish(f.data)
  const card=approval()
  const result=await Promise.allSettled([card.onAllow(),card.onAllow()])
  assert.equal(result.filter(r=>r.status==='fulfilled').length,1)
  assert.deepEqual(f.calls,[{action:'groupControl',session:'main',team:'team',bindingId:'bind',
    run:'r',thread:'tr',member:'writer',version:'v',op:'verify',confirmed:true}])
})

test('inline inbox confirmation rejects changed receipts, stale inbox versions, duplicate clicks and a foreign composer',async()=>{
  const p={run:'r',thread:'tr',member:'writer',status:'blocked',receipt:{version:'v'}}
  const f=fixture(p,{inboxArchive:{'r:r':{revision:4,version:'m'}}})
  const ui=f.mount('BlockedOptions143')
  ui.press('不再跟进，归档待办')
  for(const update of [{bindingId:'moved'},{projects:[{...p,receipt:{version:'new'}}]},
    {inboxArchive:{'r:r':{revision:5,version:'m'}}}]){
    f.publish({...f.data,...update})
    await ui.press('确认归档')
    assert.equal(f.calls.length,0)
  }
  f.publish(f.data)
  const confirm=ui.find('确认归档').props.onClick
  await Promise.all([confirm(),confirm()])
  assert.deepEqual(f.calls,[{action:'archiveInbox',session:'main',team:'team',bindingId:'bind',
    anchor:'r:r',op:'archive',version:'m',revision:4}])
  f.take()
  await confirm()
  assert.equal(f.calls.length,1)
})

test('native approval note and session permission are independent, only plan delegation may persist',async()=>{
  for(const slot of ['plan','final','step']){
    const waiting={slot,title:'委派',sessionGrantVersion:'grant'}
    const p={run:'r',thread:'tr',status:'approval',waiting}
    const f=fixture(p)
    const ui=f.mount('TaskView',{approvalOnly:true},[{...p,id:p.thread}])
    const grant=ui.find('本会话默认允许')
    assert.equal(grant?.type,slot==='plan'?Button:undefined)
    assert.equal(ui.find('添加备注').type,Button)
    ui.press('添加备注')
    assert.equal(ui.find('审批备注').type,Input)
    assert.equal(ui.find(Input).props.maxLength,3000)
    ui.fill('审批备注','仅核对本次')
    const card=ui.find('conversation.approval.card').props
    assert.equal(card.remember,undefined)
    await card.onReject()
    assert.equal(f.calls.length,1)
    assert.equal(f.calls[0].note,'仅核对本次')
    assert.equal(f.calls[0].yes,false)
    assert.equal(f.calls[0].sessionGrant,undefined)
  }
})

test('a pending DSH prompt or a changed leader prevents a stale session grant',async()=>{
  const p={run:'r',thread:'tr',status:'approval',waiting:{slot:'plan',title:'委派',sessionGrantVersion:'grant'}}
  const f=fixture(p,{leader:'lead'})
  const ui=f.mount('TaskView',{approvalOnly:true},[{...p,id:p.thread}])
  const grant=ui.find('本会话默认允许').props.onClick
  f.publish({...f.data,leader:'other'})
  await grant()
  f.publish(f.data)
  f.take()
  await grant()
  assert.equal(f.calls.length,0)
})

test('retry keeps its optional note, hides sibling decisions and never retries unconfirmed operations',async()=>{
  const p={run:'r',thread:'tr',name:'甲',receipt:{version:'v',actions:['retry']}}
  const f=fixture(p),ui=f.mount('GroupControls',{recovery:true,offer:f.scope('branch')})
  const card=()=>ui.find('conversation.approval.card').props
  ui.press('单独重试')
  assert.equal(card().allowLabel,'确认单独重试')
  f.show(ui.find(f.show).props)
  assert.equal(f.scope('work')('sibling'),null)
  assert.equal(f.scope('branch')('same'),'same')
  ui.fill('单独重试','只补交汇总')
  await card().onReject()
  f.release()
  assert.equal(f.scope('work')('sibling'),'sibling')
  assert.equal(f.calls.length,0)
  ui.press('单独重试')
  ui.fill('单独重试','只补交汇总')
  f.publish({...f.data,projects:[{...p,receipt:{...p.receipt,operationOutcome:{state:'unknown'}}}]})
  await assert.rejects(card().onAllow())
  assert.equal(f.calls.length,0)
  f.publish(f.data)
  await card().onAllow()
  assert.deepEqual(f.calls,[{action:'groupControl',session:'main',team:'team',bindingId:'bind',
    run:'r',thread:'tr',version:'v',op:'retry',text:'只补交汇总',confirmed:true}])
  p.receipt.operationOutcome={state:'unknown'}
  assert.equal(ui.find('单独重试'),undefined)
})

test('native duration buttons remain bound to a single request even when two surfaces race',async()=>{
  const extension={session:'main',team:'team',bindingId:'bind',run:'r',request:'rpc',revision:1}
  const p={run:'r',status:'running',execution:{task:'核对',monitor:{extension}}}
  const f=fixture(p),ui=f.mount('DeadlineControl')
  assert.deepEqual(ui.buttons().map(n=>n.props['data-extend-minutes']),[15,30,60])
  const [first]=ui.buttons(),second=f.mount('DeadlineControl',{offer:node=>node}).find('+30 分钟')
  await Promise.all([first.props.onClick(),second.props.onClick()])
  assert.deepEqual(f.calls,[{action:'groupExtendDeadline',...extension,minutes:15}])
})

test('native delivery actions keep feedback editable and reject a changed handoff or double click',async()=>{
  const p={run:'r',thread:'tr',member:'a',name:'甲',receipt:{version:'v',actions:['rework']}}
  const prompt={key:'u:ticket',delivery80:{version:'v',revision:2,state:'review'}}
  const f=fixture(p,{group:[prompt]}),round={anchor:prompt.key,prompt,projects:[p]}
  const ui=f.mount('DeliveryClose80',{round})
  assert.deepEqual(ui.buttons().map(n=>n.props.children),['确认并归档','提出修改'])
  ui.press('提出修改')
  assert.ok(ui.find('确认交原成员修订').props.disabled)
  ui.fill('修改意见',' 核对列数 ')
  f.publish({...f.data,projects:[{...p,receipt:{...p.receipt,nextRun:'r2'}}]})
  await ui.press('确认交原成员修订')
  assert.equal(f.calls.length,0)
  assert.equal(ui.find('修改意见').props.value,' 核对列数 ')
  f.publish(f.data)
  const send=ui.find('确认交原成员修订').props.onClick
  await Promise.all([send(),send()])
  assert.deepEqual(f.calls,[{action:'groupControl',session:'main',team:'team',bindingId:'bind',
    run:'r',thread:'tr',member:'a',version:'v',op:'rework',text:'核对列数',confirmed:true}])
})

test('DSH checkbox requires a new review after editing the remaining scope or changing its recipient',async()=>{
  const p={run:'r',thread:'tr',member:'a',name:'甲',receipt:{version:'v',actions:['remaining'],recovery:{allowed:true}}}
  const f=fixture(p),ui=f.mount('GroupControls',{recovery:true})
  ui.press('仅继续剩余工作')
  assert.ok(ui.find(Checkbox).props.disabled)
  ui.fill('仅继续剩余工作','核对列数')
  for(const [field,value] of [['仅继续剩余工作','核对总数'],['继续执行的成员','b']]){
    ui.find(Checkbox).props.onChange(true)
    assert.equal(ui.find('确认仅继续剩余工作').props.disabled,false)
    ui.fill(field,value)
    assert.equal(ui.find(Checkbox).props.checked,false)
    await ui.press('确认仅继续剩余工作')
  }
  assert.equal(f.calls.length,0)
})

test('quality confirmation cannot submit empty evidence or a stale version',async()=>{
  const p={run:'r',quality:{status:'pending',version:1,criteria:[{item:'列数',passed:null}]}}
  const f=fixture(p),ui=f.mount('QualityReview')
  ui.press('补充验收依据')
  assert.equal(ui.find('确认逐项通过').type,Button)
  await ui.press('确认逐项通过')
  ui.fill('核验依据 1','已核对 7 列')
  p.quality.version=2
  await ui.press('确认逐项通过')
  assert.equal(f.calls.length,0)
})
