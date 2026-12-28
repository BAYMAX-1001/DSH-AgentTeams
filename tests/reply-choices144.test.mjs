import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {fixture} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {replyTag} from '../plugin/prompt-replies.js'

// Exercise the actual decision/reply components. Only React's renderer,
// DSH's host admission and the model route are substituted.
const source=['frontend/chat/round-index.mjs','frontend/chat/reading.js','frontend/chat/contract.js',
  'plugin/inbox-model.js','frontend/composer/approvals.js','frontend/composer/recovery.js','frontend/composer/main-delivery.js']
  .map(path=>readFileSync(new URL('../'+path,import.meta.url),'utf8').replace(/export \{.*\}/,'')).join('\n')
const h=(type,props,...children)=>({type,props:props||{},children})
const all=n=>Array.isArray(n)?n.flatMap(all):n?.type?[n,...all(n.children)]:[]
const key=i=>i.toString(16).padStart(24,'0')
function room(n=1){
  return {sessionId:'main',kind:'team',canPost:true,bindingId:'b',team:'t',leader:'owner',members:[],group:[],workflows:[],
    projects:Array.from({length:n},(_,i)=>({run:'r'+i,thread:'th'+i,anchor:'u:q',status:'done',
      execution:{leaderReview:{action:'ask',replyKey144:key(i),reason:'问题 '+i+'？'}}}))}
}
function mount(data){
  const sid=data.sessionId,view={data},hooks=[],calls=[],released=[],checks=[]
  const host={sessionId:sid,running:true},limits={maxImagesPerMessage:20}
  const session={getSnapshot:()=>host,projections:{faceOf:()=>({getSnapshot:()=>limits})}}
  const f={view,calls,released,checks,host,limits,later:0,model:{image:true},outcome:{kind:'success'},draft:'普通草稿'}
  const route={session},streams=new Map([[sid,{view}]])
  const ctx={sessions:{binding:()=>route},conversation:{
    blocks:{storeFor:()=>({getSnapshot:()=>f.block})},
    createDrafts:(_,images)=>images.map((file,i)=>({file,kind:'image',id:'image'+i})),
    releaseDraftAttachment:id=>released.push(id),
    sendSession:async(target,message,ids,mode)=>{
      calls.push({target,message,ids:[...ids],mode})
      await f.admit?.(message)
      return f.outcome
    }
  }}
  let i=0
  const component=runInNewContext(source+';({dispatchRequests,RecoveryFooter143,RecoveryReply143,splitQuestions144,replyQuestions144,collectReply144,currentQuestions144,groupReplies144})',{
    h,ctx,streams,disposed:false,AbortController,setTimeout,clearTimeout,File,atob,
    box:(className,...children)=>h('div',{className},...children),glyph:s=>s,
    btn:(label,onClick,className,disabled)=>h('button',{onClick,className,disabled},label),
    useState:v=>{const n=i++;if(!(n in hooks))hooks[n]=v;return [hooks[n],value=>hooks[n]=value]},
    useRef:v=>hooks[i++]??={current:v},useEffect(){},React:{Fragment:Symbol('fragment'),useMemo:f=>f()},
    api:async(name,scope)=>{checks.push(name);await f.check?.();return {...scope,...f.model}},
    mayPost:d=>d?.canPost,activeFlow75:()=>view.data,latest:()=>view.data,
    facade:()=>{throw Error('must not borrow the ordinary draft')},
    topics79:()=>{throw Error('must not select a different target')},
    currentRun:s=>s==='running',recoverableQuality:()=>false,failedExecution:()=>false,
    EvidenceImages143(){}
  })
  const item=component.dispatchRequests(data).find(q=>q.ask||q.clarify)
  const render=()=>{
    i=0
    const footer=component.RecoveryFooter143({sid,data,item,later:()=>f.later++,answerRef:{current:null}})
    const nodes=all(component.RecoveryReply143(footer.props))
    const textarea=nodes.find(n=>n.type==='textarea')
    textarea.props.ref.current={value:textarea.props.value}
    return nodes
  }
  const find=name=>render().find(n=>n.type===name||n.props['aria-label']===name||n.props.role===name||
    n.type==='button'&&n.children[0]===name||n.props.className?.split(' ').includes(name))
  const click=name=>find(name).props.onClick()
  return Object.assign(f,component,{item,render,find,click,fill:value=>find('textarea').props.onChange({target:{value}}),
    paste:()=>render().find(n=>n.type.name==='EvidenceImages143').props.onChange([{mediaType:'image/jpeg',data:'YWJj'}])})
}

test('real group_intent prompt has immediate choices, steers once and preserves the original question',async t=>{
  const f=fixture(t)
  f.user('A','核对订单并汇总。')
  await f.call('group_intent',{kind:'unclear',goal:'核对订单并汇总',scope:['订单'],acceptance:[],next:['核对订单','汇总'],prohibitions:[],question:'是否继续核对订单？'})
  const d=await f.room.sessionInfo('main'),ui=mount(d)
  const m=d.group.find(row=>row.key==='u:A')
  assert.equal(m.intent.state,'confirm')
  assert.ok(ui.find('按原范围继续')&&ui.find('请先给出建议')&&ui.find('暂不执行'))
  const press=ui.find('按原范围继续').props.onClick
  await Promise.all(Array.from({length:250},press))
  assert.equal(ui.calls.length,1)
  assert.equal(ui.calls[0].mode,'steer')
  assert.deepEqual(replyTag(ui.calls[0].message),[m.replyKey144])
  assert.equal(ui.later,1)
  assert.equal(ui.dispatchRequests(d).filter(q=>q.clarify).length,0)
  f.user('B',ui.calls[0].message)
  await observeTeamInput(f.room.group,f.main.session,f.events.at(-1).data)
  const after=await f.room.sessionInfo('main')
  assert.equal(after.group.find(row=>row.key==='u:A').intent.state,'answered')
  assert.equal(f.calls.length,0)
})

test('failure, refused uploads, stale revisions and blocked composer preserve pending answers for retry',async()=>{
  for(const kind of ['model','host','stale','block','limits','permission','session']){
    const d=room(),ui=mount(d)
    ui.fill('只确认范围');ui.paste()
    if(kind==='model')ui.model.image=false
    if(kind==='host')ui.outcome={kind:'error'}
    if(kind==='limits')ui.limits.maxImagesPerMessage=0
    if(kind==='stale')ui.check=()=>{ui.view.data=structuredClone(d);ui.view.data.projects[0].execution.leaderReview.replyKey144=key(9)}
    if(kind==='block')ui.block={reason:'请先处理当前请求'}
    if(kind==='permission')ui.check=()=>{ui.view.data={...d,canPost:false}}
    if(kind==='session')ui.check=()=>{ui.host.removed=true}
    await ui.click('发送回答')
    assert.ok(ui.find('alert'),kind)
    assert.equal(ui.find('textarea').props.value,'只确认范围')
    assert.equal(ui.calls.length,kind==='host'?1:0)
    assert.equal(ui.later,0)
    assert.equal(ui.dispatchRequests(d).filter(q=>q.ask).length,1)
    if(kind==='host'){
      assert.deepEqual(ui.released,['image0'])
      ui.host.running=false;ui.outcome={kind:'success'}
      await ui.click('发送回答')
      assert.equal(ui.calls[1].mode,'queue')
      assert.deepEqual(ui.calls[1].ids,['image0'])
      assert.equal(ui.later,1)
    }
  }
})

test('multiple questions, image answers and revisions produce one native message, no early submission',async()=>{
  const d=room(2)
  d.projects[0].execution.leaderReview.reason='1. 输出格式？A. PDF B. CSV 2. 是否保留索引？'
  const ui=mount(d)
  assert.equal(ui.item.questions.length,2)
  await ui.click('PDF')
  assert.equal(ui.find('PDF').props['aria-pressed'],true)
  await ui.click('下一题')
  ui.fill('请保留索引');ui.paste()
  await ui.click('统一发送')
  assert.equal(ui.find('统一发送').props.disabled,true)
  assert.equal(ui.calls.length,0)
  await ui.click('上一题')
  await ui.click('CSV')
  assert.equal(ui.find('PDF').props['aria-pressed'],false)
  await ui.click('下一题')
  assert.equal(ui.find('textarea').props.value,'请保留索引')
  ui.find('textarea').props.onKeyDown({key:'Enter',preventDefault(){},stopPropagation(){}})
  ui.paste()
  assert.equal(ui.calls.length,0)
  assert.equal(ui.find('统一发送').props.disabled,false)
  const admit=Promise.withResolvers()
  ui.admit=()=>admit.promise
  const pending=ui.click('统一发送')
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(ui.later,0)
  await ui.click('统一发送')
  admit.resolve()
  await pending
  assert.equal(ui.calls.length,1)
  const result=ui.calls[0]
  assert.equal(result.mode,'steer')
  assert.deepEqual(replyTag(result.message),[key(0),key(1)])
  assert.match(result.message,/1\. 输出格式.*\n答：我选择 B「CSV」.*\n2\. 是否保留索引？\n答：请保留索引\n请查看附图 1。[\s\S]*附图 2。/)
  assert.deepEqual(result.ids,['image0','image1'])
  assert.equal(ui.dispatchRequests(d).filter(q=>q.ask).length,0)
  assert.equal(ui.later,1)
})

test('a numbered multi-select is a single question and must not submit on the first selection',async()=>{
  const d=room()
  d.projects[0].execution.leaderReview.reason='请选择文件（可多选）：1. 订单 2. 进度 3. 质检'
  const ui=mount(d)
  assert.ok(!ui.find('下一题'))
  await ui.click('订单')
  await ui.click('质检')
  assert.equal(ui.calls.length,0)
  await ui.click('发送回答')
  assert.match(ui.calls[0].message,/我选择 1「订单」。\n我选择 3「质检」。/)
  assert.equal(ui.splitQuestions144('是否保留？是否继续？').length,2)
  assert.equal(ui.splitQuestions144('请选择：A. 通过 B. 取消').length,1)
})

test('256-question stress with late invalidation never sends a partial batch',async()=>{
  const d=room(256),ui=mount(d)
  assert.equal(ui.item.questions.length,256)
  for(let i=0;i<256;i++){
    ui.fill('回答'+i)
    if(i<255)await ui.click('下一题')
  }
  assert.equal(ui.calls.length,0)
  ui.check=()=>{ui.view.data=structuredClone(d);ui.view.data.projects[180].execution.leaderReview.answered=true}
  await ui.click('统一发送')
  assert.equal(ui.calls.length,0)
  assert.ok(ui.find('alert'))
  ui.view.data=d;ui.check=null
  await ui.click('统一发送')
  assert.equal(ui.calls.length,1)
  assert.equal(replyTag(ui.calls[0].message).length,256)
  assert.match(ui.calls[0].message,/256\. 问题 255？\n答：回答255$/)
})
