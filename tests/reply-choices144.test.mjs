import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {fixture,item} from './dispatch-fixture.mjs'
import {Notice} from '../plugin/store.js'
import {observeTeamInput} from '../plugin/group-input.js'
import {replyTag} from '../plugin/prompt-replies.js'

// Exercise the actual decision/reply components. Only React's renderer,
// DSH's host admission and the model route are substituted.
const source=['frontend/chat/round-index.mjs','frontend/chat/reading.js','frontend/chat/contract.js',
  'plugin/inbox-model.js','frontend/composer/approvals.js','frontend/composer/recovery.js','frontend/composer/main-delivery.js']
  .map(path=>readFileSync(new URL('../'+path,import.meta.url),'utf8').replace(/export \{.*\}/,'')).join('\n')
const h=(type,props,...children)=>type?.render?type.render(props):({type,props:props||{},children})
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
    useState:v=>{const n=i++;if(!(n in hooks))hooks[n]=v;return [hooks[n],value=>hooks[n]=typeof value==='function'?value(hooks[n]):value]},
    useRef:v=>hooks[i++]??={current:v},useEffect(){},onLayout(){},React:{memo:render=>({render}),Fragment:Symbol('fragment'),useMemo:f=>f()},
    api:async(name,scope)=>{checks.push(name);await f.check?.();return {...scope,...f.model}},
    mayPost:d=>d?.canPost,activeFlow75:()=>view.data,latest:()=>view.data,
    facade:()=>{throw Error('must not borrow the ordinary draft')},
    topics79:()=>{throw Error('must not select a different target')},
    deadlineTarget:()=>null,currentRun:s=>s==='running',recoverableQuality:()=>false,failedExecution:()=>false,
    EvidenceImages143(){}
  })
  let item=component.dispatchRequests(data).find(q=>q.ask||q.clarify)
  const render=()=>{
    i=0
    const footer=component.RecoveryFooter143({sid,data,item,later:()=>f.later++,answerRef:{current:null}})
    const nodes=all(component.RecoveryReply143(footer.props))
    const anchor=nodes.find(n=>n.props.className==='at144-batch'||n.type==='textarea')
    anchor.props.ref.current={value:anchor.props.value}
    return nodes
  }
  const find=name=>render().find(n=>n.type===name||n.props['aria-label']===name||n.props.role===name||
    n.type==='button'&&n.children[0]===name||n.props.className?.split(' ').includes(name))
  const click=name=>find(name).props.onClick()
  const row=i=>all(render().find(n=>n.props['data-answer-index']===i))
  const input=i=>(i==null?render():row(i)).find(n=>n.type==='textarea')
  const picker=i=>(i==null?render():row(i)).find(n=>n.type.name==='EvidenceImages143')
  return Object.assign(f,component,{item,render,find,click,row,input,picker,
    remount(next){
      // DispatchDialog has a new React key when the batch changes, but a
      // room stream survives as long as the same team conversation is open.
      view.data=data=next
      hooks.length=0
      this.item=item=component.dispatchRequests(next).find(q=>q.ask||q.clarify)
    },
    reopen:i=>row(i).find(n=>n.props.className==='at144-summary').props.onClick(),
    fill:(value,i)=>input(i).props.onChange({target:{value}}),
    paste:i=>picker(i).props.onChange([{mediaType:'image/jpeg',data:'YWJj'}])})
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
  assert.equal(ui.input(0),undefined)
  ui.reopen(0)
  assert.equal(ui.find('PDF').props['aria-pressed'],true)
  assert.equal(ui.render().filter(n=>n.type==='textarea').length,3)
  ui.fill('请保留索引',1);ui.paste(1)
  await ui.click('统一发送')
  assert.equal(ui.find('统一发送').props.disabled,true)
  assert.equal(ui.calls.length,0)
  ui.reopen(0)
  await ui.click('CSV')
  ui.reopen(0)
  assert.equal(ui.find('PDF').props['aria-pressed'],false)
  assert.equal(ui.input(0).props.value,'')
  ui.reopen(1)
  assert.equal(ui.input(1).props.value,'请保留索引')
  ui.input(1).props.onKeyDown({key:'Enter',preventDefault(){},stopPropagation(){}})
  ui.paste(2)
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
    ui.fill('回答'+i,i)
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

test('a real clarification marks the named second option without preselecting or submitting advice',async t=>{
  const f=fixture(t)
  f.user('pick','核查订单，先询问格式')
  const question='输出格式？A. PDF B. CSV。推荐 B，因为可直接导入表格。'
  await f.call('group_intent',{kind:'unclear',goal:'核查订单',scope:[],acceptance:[],next:[],prohibitions:[],question})
  const ui=mount(await f.room.sessionInfo('main'))
  assert.equal(ui.find('at144-question').children[0],'输出格式？')
  assert.equal(ui.find('at144-recommended').children[0],'推荐')
  assert.equal(ui.find('at144-option-reason').children[0],'可直接导入表格。')
  const buttons=ui.render().filter(n=>n.props.className?.includes('at144-answer'))
  assert.equal(buttons.length,2)
  assert.equal(buttons[0].children[0],'PDF')
  assert.equal(buttons[1].children[0].children[0].children[0],'CSV')
  assert.equal(ui.calls.length,0)
  await buttons[1].props.onClick()
  assert.equal(ui.calls.length,1)
  assert.match(ui.calls[0].message,/我选择 B「CSV」。/)
  assert.doesNotMatch(ui.calls[0].message,/推荐|导入表格/)
})

test('recommendations follow the current question and do not enter batched replies',async()=>{
  const d=room()
  d.projects[0].execution.leaderReview.reason='1. 格式？A. PDF B. CSV（推荐，方便筛选）。 2. 要保留多久？A. 一天 B. 一周。推荐 A，因为仅供当天使用。 3. 是否发货？'
  const ui=mount(d)
  assert.equal(ui.find('at144-option-reason').children[0],'方便筛选。')
  await ui.click('PDF')
  assert.equal(ui.row(1).find(n=>n.props.className==='at144-option-reason').children[0],'仅供当天使用。')
  assert.equal(ui.row(1).find(n=>n.props.className?.includes('at144-answer')).props['aria-pressed'],false)
  await ui.click('一周')
  assert.ok(!ui.row(2).find(n=>n.props.className==='at144-recommended'))
  ui.fill('暂不发货',2)
  assert.equal(ui.calls.length,0)
  await ui.click('统一发送')
  assert.equal(ui.calls.length,1)
  assert.match(ui.calls[0].message,/我选择 A「PDF」。[\s\S]*我选择 B「一周」。/)
  assert.doesNotMatch(ui.calls[0].message,/推荐|仅供当天使用|方便筛选/)
})

test('ambiguous, missing, invalid and contradictory advice has no badge',()=>{
  const ui=mount(room())
  const get=reason=>ui.replyQuestions144([{ask:{reason}}])[0].choices
  for(const q of ['确认吗？','推荐 A，因为速度快。','格式？A. PDF B. CSV','格式？A. PDF B. CSV。推荐 A。','格式？A. PDF B. CSV。推荐 A 或 B。','格式？A. PDF B. CSV。推荐 B，因为。',
    '格式？A. PDF B. CSV。推荐 C，因为速度快。','格式？A. PDF B. CSV。不推荐 B，因为不支持。',
    '格式？A. PDF B. CSV。推荐 A，因为速度快。推荐 B，因为更稳。','格式？A. PDF（推荐，快） B. CSV（推荐，稳）',
    '格式？A. PDF B. PDF。推荐 B，因为速度快。','格式？A. PDF B. CSV。推荐 A，因为'+ '好'.repeat(90)+'。']){
    assert.ok(get(q).every(pair=>!pair[2]),q)
  }
  for(const [q,index,answer] of [['格式？A. CSV B. PDF。推荐 A，因为方便筛选。',0,'CSV'],
    ['格式？A. PDF B. CSV。推荐 B，因为方便筛选。',1,'CSV'],
    ['格式？1. PDF 2. CSV。建议选 2，方便筛选。',1,'CSV'],
    ['格式？A. PDF B. CSV。推荐 CSV，因为方便筛选。',1,'CSV']]){
    const choices=get(q)
    assert.equal(choices[index][0],answer)
    assert.equal(choices[index][2],'方便筛选。')
    assert.equal(choices[1-index][2],undefined)
  }
})

test('a draft recommendation is version-bound, does not authorize dispatch and is not inherited on edit',async t=>{
  const f=fixture(t)
  f.user('new','制定计划，等我确认')
  const proposal={op:'draft',draftOnly:true,goal:'排查订单',tasks:[{id:'A',member:'甲',task:'核对金额'}]}
  const advice={action:'confirm',reason:'先核对金额能缩小排查范围。'}
  const first=await f.call('group_plan',{...proposal,recommendation:advice})
  const get=async()=> (await f.room.sessionInfo('main')).workflows.find(w=>w.id===first.id)
  assert.deepEqual((await get()).recommendation,{...advice,version:first.version})
  assert.ok(!(await get()).policy.draftRecommendation)
  assert.equal(f.calls.length,0)
  const cmd=(p)=>f.room.group.workflow.act({session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,...p})
  await cmd({...proposal,op:'edit',id:first.id,version:first.version,tasks:[{id:'B',member:f.b,task:'核对运费'}],recommendation:advice})
  assert.equal((await get()).recommendation,undefined)
  assert.equal(f.calls.length,0)
})

test('a real leader review can recommend verification without granting permission or touching the failed task',async t=>{
  const f=fixture(t)
  f.user('question','核对文件后汇总')
  const [job]=await f.send([item('核对文件')])
  await f.pending(1)
  await f.end('开始核对')
  await f.deliver(job,new Notice('TIMEOUT'))
  await f.call('group_review',{decisions:[{run:job.run,action:'ask',
    reason:'如何处理？A. 核对原结果 B. 等待。推荐 A，因为目前没有写入回执。'}]})
  await f.end('请确认')
  const ui=mount(await f.room.sessionInfo('main'))
  assert.equal(ui.find('at144-option-reason').children[0],'目前没有写入回执。')
  assert.equal(ui.calls.length,0)
  await ui.click('等待')
  assert.match(ui.calls[0].message,/我选择 B「等待」。/)
  assert.doesNotMatch(ui.calls[0].message,/推荐|没有写入回执/)
  assert.equal(f.calls.length,1)
})

test('no draft advice is inferred or retained after dispatch, including malformed options',async t=>{
  const f=fixture(t)
  const proposal={op:'draft',draftOnly:true,goal:'排查订单',tasks:[{id:'A',member:'甲',task:'核对金额'}]}
  const hints=[undefined,{action:'confirm',reason:''},{action:'start',reason:'已经就绪'},
    {action:'edit',reason:'多个句子。请核对。'},{action:'edit',reason:'缺少筛选条件。'}]
  for(const [i,recommendation] of hints.entries()){
    const f=fixture(t)
    f.user('idea'+i,'制定计划，等我确认')
    const result=await f.call('group_plan',{...proposal,recommendation})
    const row=f.room.group.workflow.read(result.id)
    assert.equal(row.recommendation?.action,i===4?'edit':undefined)
    assert.equal(f.calls.length,0)
  }
  f.user('run','请核对订单金额')
  const now=await f.call('group_plan',{...proposal,draftOnly:false,recommendation:hints.at(-1)})
  assert.ok(now.automatic)
  assert.equal(f.room.group.workflow.read(now.id).recommendation,undefined)
})

test('256 recommendations keep their own letter and explanation without preselecting an answer',()=>{
  const d=room(256)
  for(const [i,p] of d.projects.entries()){
    p.execution.leaderReview.reason='第'+i+'项？A. 保留 B. 调整。推荐 '+(i%2?'B':'A')+'，因为依据编号'+i+'。'
  }
  const ui=mount(d)
  const qs=ui.replyQuestions144(ui.item.questions)
  assert.equal(qs.length,256)
  for(const q of qs){
    const i=Number(q.stem.match(/第(\d+)项/)[1])
    assert.equal(q.choices[i%2][2],'依据编号'+i+'。')
    assert.equal(q.choices[1-i%2][2],undefined)
  }
  assert.equal(ui.find('统一发送').props.disabled,true)
  assert.equal(ui.calls.length,0)
})

test('each answer has its own accessible input and concurrent image decoding cannot replace another draft',async()=>{
  const d=room(2),ui=mount(d)
  assert.equal(ui.input(0).props.placeholder,'请输入第 1 题的回答')
  assert.equal(ui.input(1).props['aria-label'],'第 2 题的回答')
  assert.equal(ui.render().filter(n=>n.props.className?.includes('at144-submit-all')).length,1)
  for(const i of [0,1])assert.ok(!ui.row(i).some(n=>n.props['aria-label']==='统一发送'))
  const first=ui.picker(0).props,second=ui.picker(1).props
  first.onBusy(true);second.onBusy(true)
  ui.fill('第一份',0);ui.fill('第二份',1)
  second.onChange([{mediaType:'image/jpeg',data:'Yg=='}]);second.onBusy(false)
  assert.equal(ui.find('统一发送').props.disabled,true)
  ui.fill('修改第一份',0)
  await ui.click('统一发送')
  assert.equal(ui.calls.length,0)
  first.onChange([{mediaType:'image/jpeg',data:'YQ=='}]);first.onBusy(false)
  assert.equal(ui.input(0).props.value,'修改第一份')
  assert.equal(ui.picker(0).props.images[0].data,'YQ==')
  ui.reopen(1)
  assert.equal(ui.input(1).props.value,'第二份')
  assert.equal(ui.picker(1).props.images[0].data,'Yg==')
  await ui.click('统一发送')
  assert.equal(ui.calls.length,1)
  assert.match(ui.calls[0].message,/答：修改第一份\n请查看附图 1。.*\n2\..*\n答：第二份\n请查看附图 2。/)
})

test('folded summaries retain separate fields, pictures and selected answers',async()=>{
  const d=room(5),ui=mount(d)
  await ui.click('按原范围继续')
  ui.fill('第二条',1);ui.paste(2);ui.fill('第四条',3)
  assert.ok(!ui.find('下一组'))
  await ui.click('定位未答题')
  assert.equal(ui.render().filter(n=>n.type==='textarea').length,1)
  assert.equal(ui.input(4).props.value,'')
  ui.fill('末题',4)
  assert.ok(!ui.find('定位未答题'))
  ui.reopen(0)
  assert.equal(ui.find('按原范围继续').props['aria-pressed'],true)
  ui.reopen(1)
  assert.equal(ui.input(1).props.value,'第二条')
  ui.reopen(2)
  assert.equal(ui.picker(2).props.images.length,1)
  ui.reopen(3)
  assert.equal(ui.input(3).props.value,'第四条')
  ui.reopen(1)
  ui.fill('',1)
  assert.equal(ui.find('统一发送').props.disabled,true)
  ui.fill('重写第二条',1)
  await ui.click('统一发送')
  assert.equal(ui.calls.length,1)
  assert.match(ui.calls[0].message,/重写第二条[\s\S]*附图 1[\s\S]*第四条[\s\S]*末题/)
})

test('batch multi-select stays editable, ignores IME Enter and folds only after leaving the question',async()=>{
  const d=room()
  d.projects[0].execution.leaderReview.reason='1. 指标（可多选）？A. 金额 B. 数量 C. 运费 2. 要按月统计吗？'
  const ui=mount(d)
  await ui.click('金额')
  await ui.click('数量')
  ui.fill('保留两位',0)
  const enter=props=>ui.input(0).props.onKeyDown({key:'Enter',preventDefault(){},stopPropagation(){},...props})
  for(const props of [{shiftKey:true},{nativeEvent:{isComposing:true}},{keyCode:229}])enter(props)
  assert.equal(ui.input(0).props.value,'保留两位')
  assert.equal(ui.find('数量').props['aria-pressed'],true)
  enter({})
  assert.ok(!ui.input(0))
  assert.match(ui.find('at144-preview').props.title,/金额.*数量.*保留两位/)
  ui.reopen(0)
  await ui.click('金额')
  ui.fill('需要',1)
  ui.input(1).props.onKeyDown({key:'Enter',preventDefault(){},stopPropagation(){}})
  assert.equal(ui.render().filter(n=>n.props.className==='at144-summary').length,2)
  assert.equal(ui.calls.length,0)
  await ui.click('统一发送')
  assert.equal(ui.calls.length,1)
  assert.match(ui.calls[0].message,/答：我选择 B「数量」。\n保留两位/)
  assert.doesNotMatch(ui.calls[0].message,/我选择 A/)
})

test('all rows folded still support error recovery, reopening and resubmission',async()=>{
  const ui=mount(room(20))
  for(let i=0;i<20;i++)await ui.click('按原范围继续')
  assert.equal(ui.render().filter(n=>n.type==='textarea').length,0)
  ui.block={reason:'稍后重试'}
  await ui.click('统一发送')
  assert.equal(ui.calls.length,0)
  assert.ok(ui.find('alert'))
  ui.block=null
  ui.reopen(12)
  await ui.click('按原范围继续')
  assert.equal(ui.find('统一发送').props.disabled,true)
  await ui.click('定位未答题')
  ui.fill('修改第十三题',12)
  await ui.click('收起')
  await ui.click('统一发送')
  assert.equal(ui.calls.length,1)
  assert.match(ui.calls[0].message,/13\. 问题 12？\n答：修改第十三题/)
})

test('a changing review batch preserves text, choices and pictures by question, then clears them on admission',async()=>{
  const input=n=>{
    const d=room(n)
    d.projects[0].execution.leaderReview.reason='格式？A. PDF B. CSV'
    return d
  }
  const ui=mount(input(2))
  await ui.click('CSV')
  ui.fill('保留完整备注',1)
  ui.paste(1)
  const next=input(3)
  next.projects.reverse()
  ui.remount(next)
  assert.equal(ui.input(0).props.value,'')
  assert.equal(ui.find('统一发送').props.disabled,true)
  ui.reopen(1)
  assert.equal(ui.input(1).props.value,'保留完整备注')
  assert.equal(ui.picker(1).props.images[0].data,'YWJj')
  ui.reopen(2)
  assert.equal(ui.find('CSV').props['aria-pressed'],true)
  ui.fill('新问题的答案',0)
  await ui.click('统一发送')
  assert.equal(ui.calls.length,1)
  assert.deepEqual(ui.calls[0].ids,['image0'])
  assert.deepEqual(replyTag(ui.calls[0].message),[key(2),key(1),key(0)])
  ui.remount(input(2))
  assert.equal(ui.input(1).props.value,'')
  assert.equal(ui.picker(1).props.images.length,0)
})

test('a new question during admission prevents a partial send and keeps the answers on retry',async()=>{
  const ui=mount(room(2))
  ui.fill('A',0)
  ui.fill('B',1)
  ui.check=()=>{ui.view.data=room(3)}
  await ui.click('统一发送')
  assert.equal(ui.calls.length,0)
  assert.ok(ui.find('alert'))
  ui.remount(ui.view.data)
  ui.check=null
  ui.fill('C',2)
  await ui.click('统一发送')
  assert.equal(ui.calls.length,1)
  assert.deepEqual(replyTag(ui.calls[0].message),[key(0),key(1),key(2)])
})

test('a retained reply cannot follow the same index into another question, binding or leader',()=>{
  for(const change of [
    d=>{d.bindingId='new'},
    d=>{d.leader='new'},
    d=>{d.team='new'},
    d=>{d.projects[0].execution.leaderReview.replyKey144=key(7)},
    d=>{d.projects[0].execution.leaderReview.reason='改成其他事项？'},
    d=>{d.projects[0].run='other-run'}
  ]){
    const ui=mount(room(2))
    ui.fill('范围只限原始任务',0)
    ui.paste(0)
    const d=room(2)
    change(d)
    ui.remount(d)
    assert.equal(ui.input(0).props.value,'')
    assert.equal(ui.picker(0).props.images.length,0)
    assert.equal(ui.calls.length,0)
  }
})

test('256 changing questions keep all drafts after a reorder and send a single grouped answer',async()=>{
  const ui=mount(room(256))
  for(let i=0;i<256;i++)ui.fill('回答'+i,i)
  const d=room(256)
  d.projects.reverse()
  ui.remount(d)
  assert.equal(ui.find('统一发送').props.disabled,false)
  await ui.click('统一发送')
  assert.equal(ui.calls.length,1)
  assert.match(ui.calls[0].message,/1\. 问题 255？\n答：回答255\n2\. 问题 254？\n答：回答254/)
  assert.match(ui.calls[0].message,/256\. 问题 0？\n答：回答0$/)
})
