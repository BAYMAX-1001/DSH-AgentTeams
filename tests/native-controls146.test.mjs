import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=file=>readFileSync(new URL('../frontend/'+file+'.js',import.meta.url),'utf8')
const controls=source('shared/decision-controls')
const dialog=source('composer/approvals').split('function DispatchDialog(')[1].split('function SessionGrant143(')[0]
const h=(type,props,...nodes)=>({type,key:props?.key,props:{...props,...nodes.length&&{children:nodes.length===1?nodes[0]:nodes}}})
const react={forwardRef:fn=>fn,Fragment:Symbol('fragment'),isValidElement:n=>!!n?.type,
  cloneElement:(n,_,children)=>h(n.type,n.props,children)}
function mount(factory,host={Button:Symbol('button')}){
  let taken=false,canPost=true
  const ctx={React:react,h,teamUi146:host,useRef:current=>({current}),useState:init=>[typeof init==='function'?init():init],
    useChatSeat143:()=>({}),onLayout:()=>{},document:{createElement:()=>({})},createPortal:x=>x,
    ActionBody143:'content',RecoveryFooter143:'foot',box:(c,...children)=>h('div',{className:c},...children),
    span:()=>null,nativeComposer144:()=>taken,activeFlow75:()=>({canPost})}
  const ui=runInNewContext(controls+'\nfunction DispatchDialog('+dialog+
    '\n;({DispatchDialog,TeamButton146,decisionContent146})',ctx)
  const frame=ui.DispatchDialog({renderFactorySlot:factory,sid:'room',item:{id:'ticket'},data:{canPost:true},items:[]})
  const [article,section]=frame.props.children
  const offer=article.props.children.find(el=>el?.type==='content').props.offer
  const card=section.props.ref.current={isConnected:true}
  return {...ui,offer,card,take:v=>taken=v,permit:v=>canPost=v}
}
test('native-controls: adapting portal buttons leaves foreign controls, references and keys intact',()=>{
  const {decisionContent146:adapt,TeamButton146:Team}=mount()
  const ref={},click=()=>{},plain=h('button',{key:'choice',ref,disabled:true,onClick:click,className:'at9-primary'},'提交')
  const foreign=h(Symbol('host'),null,plain),group=h(react.Fragment,null,foreign,plain)
  const output=adapt(group)
  assert.equal(output.props.children[0],foreign)
  const action=output.props.children[1]
  assert.equal(action.type,Team)
  assert.equal(action.props.onClick,click)
  assert.equal(action.props.ref,ref)
  assert.equal(action.props.disabled,true)
  assert.equal(action.key,'choice')
  assert.equal(Team(action.props,ref).props.variant,'primary')
  assert.equal(adapt(output),output)
  assert.equal(mount(undefined,{}).offer(plain),plain)
})
test('native-controls: missing approval factory leaves the original choices and never approves',()=>{
  for(const factory of [()=>null,()=>{throw Error('missing')},(_name,_props,o)=>o.fallback]){
    const {offer,TeamButton146}=mount(factory)
    const click=()=>{},node=h('button',{onClick:click},'继续')
    const out=offer.approval({key:'test',ready:()=>true,allow:assert.fail},node)
    assert.equal(out.type,TeamButton146)
    assert.equal(out.props.onClick,click)
    assert.equal(out.props.children,'继续')
  }
  assert.equal(mount().offer.approval,undefined)
})
test('native-controls: no double decision across host remounts, failed answers can retry, detached seats cannot submit',async()=>{
  const {offer,take,permit,card}=mount((_name,props)=>props)
  const {promise,resolve}=Promise.withResolvers()
  let rejected=0
  const request={key:'start',ready:()=>true,allow:()=>promise,reject:()=>{rejected++}}
  const first=offer.approval(request)
  const pending=first.onAllow()
  const second=offer.approval(request)
  assert.equal(second.canAnswer(),false)
  await assert.rejects(second.onReject())
  resolve(false)
  await assert.rejects(pending)
  assert.equal(second.canAnswer(),true)
  for(const change of [take,hidden=>card.hidden=hidden,detached=>card.isConnected=!detached,denied=>permit(!denied)]){
    change(true)
    await assert.rejects(second.onReject())
    change(false)
  }
  assert.equal(rejected,0)
  await second.onReject()
  assert.equal(rejected,1)
})
