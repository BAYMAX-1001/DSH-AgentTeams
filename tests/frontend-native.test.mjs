import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {webcrypto} from 'node:crypto'

const source=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
const flush=()=>new Promise(resolve=>setImmediate(resolve))

// Exercise the public DSH plugin slots with local fixtures only. No DSH service,
// persistent store, live user sessions, module loader or model is contacted.
function fixture(t,localStorage,unavailable){
  const sid='team-root',remote=[],calls=[],slots=new Map(),disposers=[],opens=[],memberTabs=[],navigation=[]
  const sessionContext={sessionId:sid},input={phase:'plain',draft:'',occurrences:[],draftRev:2}
  const members=[
    {id:'lead',name:'小鲸',isLeader:true,enabled:true,model:'local'},
    {id:'writer',name:'小鱼',duty:'文案',enabled:true,model:'local'},
  ]
  const identity={speaker:members[0],team:'a',name:'内容团队',members,isTeamRoot:true,canPost:true}
  const receipt={team:'a',thread:'p',run:'r',target:'writer',name:'小鱼'}
  const row={thread:'p',run:'r',member:'writer',name:'小鱼',title:'处理任务',status:'done',kind:'mention'}
  const feed={sessionId:sid,team:'a',name:'内容团队',projects:[row],members,canPost:true,messages:[
    {run:'r',thread:'p',kind:'user',text:'处理任务'},
    {run:'r',thread:'p',kind:'reply',agentId:'writer',name:'小鱼',text:'本轮的 **答复**'},
    {run:'x',thread:'p',kind:'reply',agentId:'writer',text:'其他轮次'},
    {run:'r',thread:'p',kind:'reply',agentId:'lead',text:'其他人'},
  ]}
  const replies={
    teamDirectory:()=>({teams:[{id:'a',name:'内容团队'}]}),
    openTeam:()=>({sessionId:sid}),
    identity:p=>p.session===sid?identity:{},
    sessionInfo:()=>feed,
    sessionPost:()=>receipt,
    detail:()=>({id:'p',run:'r',owner:'a',status:'done',stages:[]}),
  }
  const command={name:'agentteams-mention',args:JSON.stringify({target:'writer',targetName:'小鱼',text:'处理任务'}),time:123456,
    outcome:{kind:'success',text:JSON.stringify(receipt)}}
  const document=Object.assign(new EventTarget(),{hidden:false,head:{append(){}},createElement:()=>({remove(){}})})
  const graph={clientWidth:320,resize(width){this.clientWidth=width;this.changed?.()}}
  class ResizeObserver {
    constructor(callback){this.callback=callback}
    observe(el){if(el===graph)graph.changed=this.callback}
    disconnect(){if(graph.changed===this.callback)delete graph.changed}
  }
  let loaded,sourceOfMention,cursor=0,store
  const triggerSources=new Map()
  const React={
    Fragment:'fragment',
    createElement:(type,props,...children)=>({type,props:props||{},children}),
    useMemo:factory=>factory(),
    useRef:value=>{const i=cursor++;return store.state[i]??={current:value}},
    useState:value=>{
      const scope=store,i=cursor++
      if(!(i in scope.state))scope.state[i]=typeof value==='function'?value():value
      return [scope.state[i],next=>scope.state[i]=typeof next==='function'?next(scope.state[i]):next]
    },
    useEffect:(fn,deps)=>{
      const i=cursor++,before=store.state[i]
      if(before&&deps&&before.deps&&deps.every((v,j)=>v===before.deps[j]))return
      const effect={fn,deps,cleanup:before?.cleanup}
      store.state[i]=effect;store.effects.push(effect)
    }
  }
  const fetch=async(url,options)=>{
    assert.equal(url,'/plugins/dsh-agent-teams-local/api')
    const data=JSON.parse(options.body);calls.push(data)
    if(!replies[data.action])throw Error('Unexpected API call '+data.action)
    const payload=await replies[data.action](data)
    return {ok:true,json:async()=>payload}
  }
  class FileReader {
    readAsDataURL(file){this.result='data:application/octet-stream;base64,'+file.data;this.onload()}
  }
  runInNewContext(source,{localStorage,queueMicrotask,FileReader,ResizeObserver,TextEncoder,window:{__ModuleLoader__:{load:value=>{loaded=value}}},document,console,fetch,crypto:webcrypto,
    Event,EventTarget,CustomEvent,requestAnimationFrame:fn=>fn(),cancelAnimationFrame(){},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,clearInterval(){}})
  const app=loaded.factory(name=>name==='react'?React:name==='react-dom'?
    {createPortal:(child,target)=>React.createElement('portal',{target},child)}:
    {MarkdownText:'native-markdown',MarkdownDelegateProvider:'native-delegate'})
  const ctx={
    commandUi:{register(entry){this[entry.name]=entry;return ()=>delete this[entry.name]}},
    locale:{register:()=>()=>{},bind:()=>()=>''},
    layout:{selectPanel(){}},uiWorkspace:{openSession:id=>opens.push(id)},
    inject:(needs,install)=>{
      if(needs.includes('inputTriggers')){
        assert.ok(needs.includes('remote'),'command invocation requires the remote host')
        assert.ok(needs.includes('remote.commands'),'command execution requires the remote.commands bridge')
      }
      return install(ctx)
    },
    effect:fn=>{const cleanup=fn();if(typeof cleanup==='function')disposers.push(cleanup)},
    slots:{inject:(name,bind)=>bind(),register:(o,component)=>{
      const key=o.name+':'+(o.id??o.key)
      slots.set(key,{o,component});return ()=>slots.delete(key)
    }},
    sidebarRightTabs:{register:()=>()=>{}},
    sidebarRight:{openResource:(url,options)=>memberTabs.push({url,...options}),mounted:{getSnapshot:()=>sid},active:()=>undefined,isExpanded:()=>false,openTab:(...p)=>navigation.push(p)},
    inputTriggers:{registerSource:src=>{triggerSources.set(src.name,src);sourceOfMention=src;return ()=>{}}},
    sessions:{binding:id=>id===sid?{ctx:sessionContext}:undefined,list:{getSnapshot:()=>({byId:{}}),subscribe:()=>()=>{}}},
    workspaces:{list:{getSnapshot:()=>({items:[]}),subscribe:()=>()=>{}}},
    conversation:{input:{for:()=>({state:{getSnapshot:()=>input}})}},
    remote:{commands:{execute:async(...args)=>{remote.push(args);return {ok:true,value:{result:command.outcome}}}}}
  }
  if(unavailable)unavailable(ctx)
  app.apply(ctx)
  t.after(()=>disposers.reverse().forEach(fn=>fn()))
  const mount=(component,props={})=>{
    const scope={state:[],effects:[],nodes:[]}
    const flatten=value=>{
      if(value==null||typeof value==='boolean')return ''
      if(Array.isArray(value))return value.map(flatten).join('')
      if(typeof value!=='object')return String(value)
      if(value.type==='style')return ''
      if(value.props['data-team-seat']&&value.props.ref)value.props.ref.current=value.props['data-team-seat']
      if(value.props.className==='at14-graph'&&value.props.ref)value.props.ref.current=graph
      value.label=flatten(value.children)
      scope.nodes.push(value);return value.label
    }
    const render=()=>{
      cursor=0;store=scope;scope.nodes=[]
      const tree=component(props)
      scope.tree=tree;scope.text=flatten(tree)
      for(const e of scope.effects.splice(0)){e.cleanup?.();e.cleanup=e.fn()}
      return scope.text
    }
    const find=cls=>scope.nodes.find(v=>v.props.className?.split(' ').includes(cls))
    t.after(()=>scope.state.forEach(v=>v?.cleanup?.()))
    render()
    return {scope,render,find}
  }
  const slot=(key,props={},id=sid)=>{
    const s=slots.get(key)
    assert.ok(s,'missing slot '+key)
    return mount(s.component,{...s.o.inject?.(id),...props})
  }
  return {sid,slot,mount,ctx,slots,identity,sourceOfMention,triggerSources,remote,sessionContext,calls,opens,memberTabs,navigation,input,feed,command,replies,graph}
}

test('team composer can insert a second recipient, relay or explicitly replace without losing the chip',async t=>{
  const f=workspaceFixture(t),out=[]
  Object.assign(f.input,{phase:'claimed',draft:'@小鲸 处理资料',claim:{name:'agentteams-lead',token:'@小鲸 '}})
  f.ctx.conversation.input.for=()=>({state:{getSnapshot:()=>f.input},focus(){},caretSpan:()=>({start:6,end:6}),
    insertText:(text,span)=>{out.push([text,span.start,span.end]);return true},
    beginCommand:(claim,span)=>{out.push([claim.token,span.start,span.end]);return true}})
  const dock=await f.dock()
  for(const mode of ['并行','接力','更换']){
    await press(dock,'at9-mention')
    const picker=childView(f,dock,'MemberPicker')
    picker.scope.nodes.find(n=>n.type==='button'&&n.label===mode).props.onClick()
    picker.render()
    control(picker,'小鱼').props.onClick()
    dock.render()
  }
  assert.deepEqual(out,[['，@小鱼 ',6,6],['，然后 @小鱼 ',6,6],['@小鱼 ',0,1]])
})

test('native @ task selection keeps the draft editable, pins A despite B, and fails closed after completion or restore',async t=>{
  const f=workspaceFixture(t),{sid,feed,ctx,input,sourceOfMention,sessionContext,remote}=f
  feed.group=['A','B'].map(run=>({kind:'user',run,text:'原要求 '+run}))
  feed.projects=['A','B'].map(run=>({run,member:'writer',thread:'thread-'+run,status:'running',
    receipt:{actions:['supplement'],version:'v-'+run,label:'已接单'}}))
  const invoked=[],session={sessionId:sid,running:true}
  const field={state:{getSnapshot:()=>input},focus(){},beginCommand(claim,span){
    assert.deepEqual([span.start,span.end,span.draftRev],[0,1,input.draftRev])
    input.draft=claim.token+input.draft.slice(input.claim.token.length)
    input.claim=claim;input.draftRev++;invoked.push(claim)
    return true
  }}
  ctx.conversation.input.for=()=>field
  f.replies.groupControl=p=>({thread:p.thread,run:p.run,member:p.member,noteId:'note42',status:'queued'})
  Object.assign(input,{draft:'@小鱼 已有草稿',phase:'claimed',attachmentIds:[],
    claim:await sourceOfMention.matchClaim({sessionId:sid},'@小鱼')})
  const dock=f.slot('conversation.input.dock:local-agent-teams',{input,session,useAccess:()=>true})
  await flush();dock.render();await flush();dock.render()
  const choose=()=>childView(f,childView(f,dock,'BusyTeamInput'),'MemberWork')
  const picker=choose()
  assert.match(picker.scope.text,/继续原任务.*另开一单.*已接单.*原要求 B.*已接单.*原要求 A/)
  const a=picker.scope.nodes.find(n=>n.props['data-work-run']==='A').children[0]
  input.attachmentIds=['picture'];a.props.onClick()
  assert.equal(invoked.length,0)
  input.attachmentIds=[];a.props.onClick()
  assert.match(input.draft,/^\/补充@小鱼〔#A〕.*已有草稿/)
  const fixed=input.claim
  input.draft+='，再补一句'
  feed.projects.reverse()
  await assert.rejects(fixed.submit('补充',sessionContext,[{type:'image'}]),/附件/)
  await assert.rejects(fixed.submit('补充，@小鲸 看看',sessionContext),/多人/)
  await assert.rejects(fixed.submit('补充',{}),/重新选择/)
  assert.equal(f.calls.filter(p=>p.action==='groupControl').length,0)
  const submitted=await fixed.submit('已有草稿，再补一句',sessionContext)
  assert.equal(submitted.kind,'success')
  assert.deepEqual(f.calls.filter(p=>p.action==='groupControl'),[{action:'groupControl',op:'supplement',
    session:sid,team:'a',bindingId:'bind1',member:'writer',thread:'thread-A',run:'A',version:'v-A',
    text:'已有草稿，再补一句',confirmed:true}])
  // An upload must use the host command. A failed reply preserves both
  // the original draft and recipient and retries with the same request ID.
  const file={type:'file',receiptId:'file-receipt'}
  const draftBefore=input.draft
  input.attachmentIds=['uploaded']
  ctx.conversation.resolveDraftAttachments=ids=>ids.map(id=>({id,kind:'file'}))
  const old=f.command.outcome
  f.command.outcome={kind:'error',text:'文件未就绪'}
  await assert.rejects(fixed.submit('附件核对',sessionContext,[file]),/文件未就绪/)
  assert.equal(input.draft,draftBefore)
  assert.deepEqual(input.attachmentIds,['uploaded'])
  assert.equal(input.claim,fixed)
  const parse=args=>JSON.parse(args[1].slice(args[1].indexOf('{')))
  const attempt=remote.shift()
  assert.deepEqual(attempt[2],[file])
  const payload=parse(attempt)
  assert.equal(payload.op,'supplement')
  assert.equal(payload.run,'A')
  assert.ok(payload.requestId&&!payload.file&&!payload.attachments)
  f.command.outcome={kind:'success',text:JSON.stringify({run:'A',thread:'thread-A',member:'writer',noteId:'safe'})}
  assert.equal((await fixed.submit('附件核对',sessionContext,[file])).kind,'success')
  assert.deepEqual(parse(remote.shift()),payload)
  const hidden=f.slot('conversation.chat.commandview:agentteams-mention',{node:{...f.command,args:JSON.stringify(payload)}})
  assert.equal(hidden.scope.text,'')
  f.command.outcome=old
  input.attachmentIds=[]
  const restore=f.triggerSources.get('agentteams-supplement')
  assert.equal(restore.trigger,'/')
  assert.equal(await restore.matchEnter({sessionId:sid},'/goal 普通命令'),undefined)
  const reloaded=await restore.matchClaim({sessionId:sid},fixed.token)
  assert.equal(reloaded.token,fixed.token)
  await assert.rejects(reloaded.submit('重新打开',sessionContext),/重新选择/)
  await assert.rejects(restore.matchEnter({sessionId:sid},input.draft),/重新选择/)
  Object.assign(feed.projects.find(p=>p.run==='A'),{status:'done',receipt:{actions:['rework'],version:'done',label:'已交付'}})
  await assert.rejects(fixed.submit('不能改投',sessionContext),/重新选择/)
  assert.equal(f.calls.filter(p=>p.action==='groupControl').length,1)
  assert.equal(remote.length,0)
  const ended=choose()
  assert.match(ended.scope.text,/已交付.*重新选择.*不会自动改投/)
  ended.scope.nodes.find(n=>n.type==='button'&&n.label==='另开一单').props.onClick()
  assert.equal(input.draft,'@小鱼 已有草稿，再补一句')
  assert.equal(input.claim.name,'agentteams-writer')
  input.phase='submitting'
  await input.claim.submit('另一个任务',sessionContext,[{type:'image',data:'AA=='}])
  assert.equal(remote.length,1)
  assert.equal(remote[0][2][0].type,'image')
})

test('workflow panel edits one draft including dependencies, then confirms only the displayed version',async t=>{
  const f=workspaceFixture(t)
  Object.assign(f.feed,{group:[{key:'u:1',mine:true,text:'复核页面'}],groupDelegate:true,workflows:[],workflowTemplates:[]})
  f.replies.groupWorkflow=p=>{
    if(p.op==='draft')f.feed.workflows=[{id:'same',anchor:'w:same',version:3,state:'draft',goal:p.goal,draft:p.tasks,tasks:[]}]
    return {id:'same'}
  }
  let view=await dockActions143(f)
  const click=async label=>{
    const el=view.scope.nodes.find(n=>n.type==='button'&&n.label===label)
    assert.ok(el&&!el.props.disabled,label+' missing in '+view.scope.text)
    await el.props.onClick();await flush();view.render()
  }
  const command=f.ctx.commandUi['team-plan']
  assert.ok(command.available(f.sessionContext))
  command.ui.run(f.sessionContext);view.render()
  assert.equal(view.scope.nodes.some(n=>n.type==='textarea'),false)
  view=childView(f,await mainAction143(f),'WorkflowPanel')
  fill(view,'本次总目标','复核页面')
  fill(view,'T1 要求','检查样式')
  await press(view,'at144-options')
  fill(view,'T1 任务类型','review')
  fill(view,'验收条件，每行一项','按钮可见\n可点按')
  await click('＋ 添加步骤')
  fill(view,'T2 要求','汇总')
  fill(view,'T2 执行成员','writer')
  view.scope.nodes.filter(el=>el.props.className?.includes('at144-options'))[1].props.onClick()
  view.render()
  view.scope.nodes.find(n=>n.type==='label'&&n.label.includes('T1 · 检查样式')).children[0].props.onChange({target:{checked:true}})
  view.render()
  await click('保存草案')
  const actions=()=>f.calls.filter(p=>p.action==='groupWorkflow')
  assert.equal(actions().length,1)
  assert.deepEqual(actions()[0].tasks[1].after,['T1'])
  assert.deepEqual(actions()[0].tasks[0].acceptance,['按钮可见','可点按'])
  const tree=taskProgress(f,await f.side())
  assert.match(tree.scope.text,/2 步待确认/)
  const plan=tree.scope.nodes.find(n=>n.type?.name==='WorkflowPanel'&&n.props.chain)
  const graph=f.mount(plan.type,plan.props)
  assert.doesNotMatch(graph.scope.text,/确认并启动|丢弃草案|暂停本次分工/)
  view=childView(f,await mainAction143(f),'WorkflowPanel')
  assert.match(view.scope.text,/验收 · 按钮可见、可点按/)
  assert.equal(view.scope.nodes.filter(n=>n.type?.name==='WorkflowGraph').length,0)
  await press(view,'at143-more')
  assert.equal(view.scope.nodes.filter(n=>n.type?.name==='WorkflowGraph').length,1)
  await click('确认并启动')
  assert.deepEqual(actions()[1],{action:'groupWorkflow',op:'confirm',id:'same',version:3,stepwise:false,session:f.sid,team:'a',bindingId:'bind1',confirmed:true})
})

test('step editor binds duties to members and enables saving only after two people are selected',async t=>{
  const f=workspaceFixture(t)
  Object.assign(f.feed,{group:[{key:'u:1',mine:true,text:'联合验收'}],groupDelegate:true,workflows:[],workflowTemplates:[]})
  f.replies.groupWorkflow=()=>({id:'edited'})
  let view=await dockActions143(f)
  const button=name=>view.scope.nodes.find(n=>n.type==='button'&&n.label===name)
  f.ctx.commandUi['team-plan'].ui.run(f.sessionContext);view.render()
  view=childView(f,await mainAction143(f),'WorkflowPanel')
  fill(view,'本次总目标','联合验收')
  fill(view,'T1 执行成员','$group')
  fill(view,'T1 共同要求','核对结果')
  const choose=(i,checked)=>{
    view.scope.nodes.filter(n=>n.props.className==='at65-person')[i].children[0].children[0].props.onChange({target:{checked}})
    view.render()
  }
  choose(0,true)
  assert.ok(button('保存草案').props.disabled)
  choose(1,true)
  fill(view,'T1 · 小鱼 的个人分工（可选）','检查页面')
  choose(0,false)
  choose(0,true)
  fill(view,'T1 · 小鲸 的个人分工（可选）','检查请求')
  assert.ok(!button('保存草案').props.disabled)
  await button('保存草案').props.onClick()
  const [row]=f.calls.find(p=>p.op==='draft').tasks
  assert.deepEqual(row.members,['writer','lead'])
  assert.deepEqual(row.duties,['检查页面','检查请求'])
})

test('ordinary delegation renders all admitted edges, a public progress update and per-run status',async t=>{
  const f=workspaceFixture(t)
  const projects=['r1','r2','r3'].map((run,i)=>({run,member:'writer',name:'小鱼',title:'检查 '+run,
    status:i===2?'running':'done',progress:[{text:'正在核对历史订单'}],execution:{monitor:{detail:'等待结果',raw:'hidden'}}}))
  const nodes=[{run:'r1',via:'parallel',stage:1},{run:'r2',via:'parallel',stage:1},
    {run:'r3',via:'relay',parent:'r1',parents:['r1','r2'],stage:2}]
  Object.assign(f.feed,{projects,group:[],callChains:[{key:'r:r1',nodes}]})
  const tree=taskProgress(f,await f.side())
  const graph=childView(f,tree,'WorkflowGraph')
  const merged=graph.scope.nodes.filter(n=>n.props['data-to']==='r3')
  assert.deepEqual(merged.map(n=>n.props['data-from']),['r1','r2'])
  const card=graph.scope.nodes.find(n=>n.props['data-workflow-pick']==='r3')
  assert.match(card.label,/检查 r3.*正在核对历史订单.*小鱼/)
  assert.doesNotMatch(card.label,/hidden/)
  assert.equal(card.props['data-tone'],'running')
})

function assertMemberTab(f,id){
  assert.equal(f.opens.length,0,'the primary conversation must remain visible')
  assert.deepEqual(f.memberTabs.at(-1),{url:'dsh-resource://subagentchat/session/'+encodeURIComponent(id),
    kind:'subagentchat',destination:'sidebar',revealIfOpened:true})
}
test('ordinary nodes isolate inspection, logs and management by run even with the same member',async t=>{
  const f=workspaceFixture(t)
  const projects=['a','b'].map(run=>({run,member:'writer',name:'小鱼',title:'核对 '+run,sessionId:'session-'+run,
    status:'done',receipt:{actions:['retry']},execution:{actualModel:'模型 '+run,monitor:{level:'info',title:'记录 '+run}}}))
  Object.assign(f.feed,{projects,group:[],callChains:[{key:'r:a',nodes:projects.map(p=>({run:p.run,via:'parallel'}))}]})
  const pane=await f.side(),tree=taskProgress(f,pane,true)
  const graph=()=>childView(f,tree,'WorkflowGraph')
  const pick=run=>{
    graph().scope.nodes.find(n=>n.props['data-call-run']===run).props.onClick()
    tree.render()
    return graph()
  }
  assert.ok(!tree.find('at19-call')&&!graph().find('at50-info'))
  for(const p of projects){
    const view=pick(p.run)
    assert.ok(!tree.find('at19-info'))
    assert.equal(view.scope.nodes.filter(n=>n.props['aria-expanded']===true).length,1)
    const log=view.scope.nodes.find(n=>n.type?.name==='WorkerLog')
    assert.equal(log.props.p.run,p.run)
    const controls=childView(f,view,'WorkerLog')
    assert.equal(controls.find('at55-log').props['data-log-run'],p.run)
    await press(controls,'at37-original')
    assertMemberTab(f,p.sessionId)
  }
  assert.ok(!pick('b').find('at50-info'))
  const actions=childView(f,pick('a'),'WorkerLog')
  assert.equal(actions.find('at37-actions').label,'管理分工')
  await press(actions,'at37-actions')
  pane.render()
  const selected=childView(f,pane,'CallTree')
  assert.ok(!selected.find('at19-info'))
  const body=await mainAction143(f)
  assert.equal(body.scope.tree.props.className,'at26-fields')
  assert.ok(body.scope.nodes.some(n=>n.label==='查看成员会话'))
})

test('read-only inspection never offers a write and removed dispatches expose no logs or links',async t=>{
  const f=workspaceFixture(t)
  const job={run:'a',member:'writer',sessionId:'member-session',status:'done',title:'原始分工',model:'旧模型',
    execution:{task:'原始分工',tokens:13400,monitor:{level:'danger',detail:'历史告警'}}}
  Object.assign(f.feed,{projects:[job],group:[{key:'m:a',kind:'user',run:'a',text:'原始分工'}],canPost:false,
    callChains:[{key:'r:a',source:'m:a',nodes:[{run:'a',via:'mention'}]}]})
  const tree=childView(f,await f.side({run:'a'}),'CallTree')
  const graph=childView(f,tree,'WorkflowGraph')
  const log=childView(f,graph,'WorkerLog')
  assert.ok(log.find('at37-original')&&!log.find('at42-call'))
  assert.ok(!log.find('at37-actions')&&!tree.find('at19-info'))
  f.feed.group[0].deleted=true
  tree.render()
  const removed=childView(f,tree,'WorkflowGraph')
  assert.doesNotMatch(removed.scope.text,/原始分工|旧模型|历史告警|1\.34 万 Token/)
  assert.ok(!removed.find('at37-original')&&!removed.find('at42-call'))
  assert.ok(![...tree.scope.nodes,...removed.scope.nodes].some(n=>n.type?.name==='WorkerLog'))
})

function planFixture42(t){
  const f=workspaceFixture(t)
  const version=(id,ordinal,current=true)=>({run:id+ordinal,ordinal,current,available:true,status:'done',
    excerpt:id+' 第 '+ordinal+' 次交付',files:[{name:id+'.md',bytes:111,digest:id+ordinal+'abcdef012345'}]})
  const tasks=[['E',['D']],['X',['A']],['D',['C','Y']],['B',['A']],['C',['B']],['A',[]],['Y',[]]]
    .map(([id,after])=>({id,member:'writer',task:'要求 '+id,after,kind:'general',acceptance:[],model:'',tools:[],
      run:id+'2',thread:id+'2-thread',status:'done',versions:[version(id,1,false),version(id,2)]}))
  const w={id:'plan',anchor:'w:plan',goal:'核对多步计划',draft:[],version:4,state:'done',tasks}
  const projects=tasks.flatMap(s=>s.versions.map(v=>({run:v.run,thread:v.run+'-thread',workflow:w.id,node:s.id,
    member:s.member,sessionId:v.run+'-original',status:'done',receipt:{label:'已交付'}})))
  Object.assign(f.feed,{group:[],groupDelegate:true,workflows:[w],workflowTemplates:[],projects})
  const describe=(id,i=1)=>{
    const t=tasks.find(t=>t.id===id)
    return {id,task:t.task,...t.versions[i]}
  }
  const preview=(includeSource=false)=>({id:'plan',version:4,run:'C1',source:describe('C',0),includeSource,
    affected:(includeSource?['C','D','E']:['D','E']).map(id=>describe(id)),
    preserved:['X','A','Y','B',...includeSource?[]:['C']],approval:true,token:includeSource?'include':'keep'})
  const mount=async(options={})=>{
    const tree=childView(f,await f.side({workflow:w.id}),'CallTree')
    const panel=tree.scope.nodes.find(n=>n.type?.name==='WorkflowPanel'&&n.props.chain?.workflow?.id===w.id)
    assert.ok(panel,'workflow should be inside the chain')
    assert.equal(panel.props.graphOnly,true)
    const sidebar=f.mount(panel.type,panel.props)
    assert.equal(sidebar.scope.nodes.some(n=>['GroupControls','WorkControls','QualityReview'].includes(n.type?.name)),false)
    assert.doesNotMatch(sidebar.scope.text,/暂停本次分工|确认最新交付|保存变更|确认并启动/)
    // The main composer defers mounting the graph until the user requests details.
    const props={...panel.props,graphOnly:!!options.focusFlow,dialog:!options.focusFlow,...options}
    const v=f.mount(panel.type,props)
    if(!props.graphOnly)await press(v,'at143-more')
    v.props=props
    v.clickAttr=(attr,value='')=>{
      const button=v.scope.nodes.find(n=>n.props[attr]===value)
      assert.ok(button,attr+' = '+value)
      button.props.onClick();v.render()
    }
    v.overview=()=>{
      if(v.find('at65-stage'))v.clickAttr('data-flow-plan')
      assert.equal(v.scope.nodes.filter(n=>n.type?.name==='WorkflowGraph').length,1)
      assert.ok(!v.find('at65-stage'))
    }
    v.openPhase=(id,round=1)=>{
      v.overview()
      childView(f,v,'WorkflowGraph').scope.nodes.find(n=>n.props['data-workflow-pick']===id).props.onClick()
      v.render()
      if(v.find('at65-stage')?.props['data-round']!==round){
        v.clickAttr('data-flow-history')
        v.clickAttr('data-round-open',round)
      }
      assert.equal(v.find('at65-stage').props['data-stage'],id)
      assert.equal(v.scope.nodes.filter(n=>n.type?.name==='WorkflowGraph').length,1)
    }
    assert.equal(!!v.find('at65-stage'),!!w.tasks.length,'open on the current round when a plan has started')
    return v
  }
  return {...f,w,preview,mountPanel:mount}
}

test('the total and individual step graphs select the right run even when two members share a stage',async t=>{
  const f=planFixture42(t)
  const [a,b,c]=f.w.tasks
  Object.assign(a,{stageId:a.id,duty:'检查布局',after:[]})
  Object.assign(b,{stageId:a.id,duty:'检查接口',after:[]})
  Object.assign(c,{after:[a.id,b.id]})
  f.w.tasks=[a,b,c]
  const panel=await f.mountPanel()
  const sub=()=>{
    const el=panel.scope.nodes.find(n=>n.type?.name==='WorkflowGraph'&&n.props.mode==='step')
    return f.mount(el.type,el.props)
  }
  panel.overview()
  assert.equal(childView(f,panel,'WorkflowGraph').scope.nodes.filter(n=>n.props['data-workflow-pick']).length,2)
  panel.openPhase(a.id)
  assert.equal(sub().scope.nodes.filter(n=>n.props['data-workflow-pick']).length,2)
  assert.equal(sub().scope.nodes.filter(n=>n.props['data-to']===':out').length,2)
  sub().scope.nodes.find(n=>n.props['data-workflow-pick']===b.id).props.onClick();panel.render()
  panel.find('at37-original').props.onClick()
  assertMemberTab(f,b.run+'-original')
  panel.openPhase(c.id)
  assert.equal(sub().scope.nodes.filter(n=>n.props['data-workflow-pick']).length,1)
  assert.equal(panel.find('at65-stage').props['data-stage'],c.id)
})

test('a draft previews a selected phase without counting a round or executing assignments',async t=>{
  const f=planFixture42(t)
  f.w.draft=f.w.tasks.splice(0).map(t=>({...t,status:'queued',run:null,versions:[]}))
  const panel=await f.mountPanel()
  panel.openPhase('C',0)
  assert.match(panel.scope.text,/分工预览/)
  assert.equal(panel.find('at65-stage').props['data-round'],0)
  assert.ok(panel.scope.text.includes('确认并启动'))
  panel.overview()
  assert.match(panel.scope.text,/尚未开始/)
  assert.ok(!f.calls.some(c=>c.action==='groupWorkflow'))
  panel.openPhase('B',0)
  f.replies.groupWorkflow=()=>{
    f.w.tasks=f.w.draft.splice(0)
    f.w.version++
    Object.assign(f.w.tasks.find(t=>t.id==='C'),{status:'running',run:'C3',round:1,phaseRound:1})
    return f.w
  }
  await panel.scope.nodes.find(n=>n.label==='确认并启动'&&n.type==='button').props.onClick()
  await flush();panel.render()
  assert.equal(panel.find('at65-stage').props['data-stage'],'C','follow execution instead of the draft selection')
  assert.equal(panel.find('at65-stage').props['data-round'],1)
  assert.deepEqual(f.calls.filter(c=>c.action==='groupWorkflow').map(c=>c.op),['confirm'])
})

test('stepwise execution is chosen at draft confirmation and can be turned off for a suggested lifecycle',async t=>{
  const f=planFixture42(t)
  f.w.draft=f.w.tasks.splice(0).map(t=>({...t,status:'queued',run:null,versions:[]}))
  f.w.stepwiseDefault=true
  f.replies.groupWorkflow=()=>f.w
  const panel=await f.mountPanel()
  const toggle=()=>panel.scope.nodes.find(n=>n.type==='label'&&n.label==='逐步验收').children[0]
  assert.equal(toggle().props.checked,true)
  toggle().props.onChange({target:{checked:false}})
  panel.render()
  assert.equal(toggle().props.checked,false)
  assert.ok(!f.calls.some(c=>c.action==='groupWorkflow'))
  await panel.scope.nodes.find(n=>n.type==='button'&&n.label==='确认并启动').props.onClick()
  assert.deepEqual(f.calls.filter(c=>c.action==='groupWorkflow').map(c=>[c.op,c.stepwise]),[['confirm',false]])
})

test('only the current step review can be accepted, and the main conversation shows how to advance',async t=>{
  const f=planFixture42(t)
  f.w.canLinkTurns=true
  f.w.focus={phase:'C',stage:'明确范围',following:true,ready:true,accepted:false,revision:3,stamp:'first',
    next:[{id:'D',name:'开发'}],keys:['m:1','u:scope','a:scope']}
  f.w.turns=[{workflow:f.w.id,phase:'C',source:'u:scope',created:2000}]
  f.w.phaseTimes=[{phase:'C',round:1,created:1000}]
  f.feed.group=[
    {key:'m:1',time:1001,kind:'reply',run:'C2',name:'小鱼',text:'交付清单',media:[{name:'scope.md',index:0,bytes:60}]},
    {key:'u:scope',time:2000,mine:true,text:'补充导出范围'},
    {key:'a:scope',time:2001,originKey:'u:scope',text:'核对完成'},
    {key:'u:other',time:2010,mine:true,text:'无关内容'}
  ]
  const rows=childView(f,await f.dock(),'GroupRows')
  assert.match(rows.find('at-step-focus').label,/正在跟进.*明确范围.*查看验收/)
  const panel=await f.mountPanel(),byAttr=attr=>panel.scope.nodes.find(n=>n.props[attr]==='')
  const accept=()=>byAttr('data-step-accept')
  const preview=()=>{
    byAttr('data-step-review').props.onToggle({currentTarget:{open:true}})
    panel.render()
    return panel.scope.nodes.find(n=>n.type==='native-markdown').props.text
  }
  assert.equal(panel.find('at65-stage').props['data-stage'],'C')
  assert.equal(accept(),undefined)
  assert.equal(panel.find('at143-open-review').props.disabled,false)
  assert.equal(panel.scope.nodes.find(n=>n.type?.name==='DeliveryFiles').props.item.key,'m:1')
  const text=preview()
  assert.match(text,/步骤验收单.*明确范围.*要求 C.*交付清单.*scope.md.*补充导出范围.*核对完成/s)
  assert.doesNotMatch(text,/无关内容|要求 D/)
  assert.equal(accept().props.disabled,false)
  f.feed.group[2].text='更新了导出说明'
  f.w.focus={...f.w.focus,stamp:'latest'}
  panel.render()
  assert.equal(accept(),undefined)
  assert.equal(panel.find('at143-open-review').props.disabled,false)
  panel.clickAttr('data-flow-history')
  panel.clickAttr('data-round-open',1)
  assert.equal(accept(),undefined)
  panel.clickAttr('data-flow-live')
  assert.equal(accept(),undefined)
  assert.equal(panel.find('at143-open-review').props.disabled,false)
  assert.match(preview(),/更新了导出说明/)
  f.replies.groupWorkflow=()=>{
    f.w.focus={...f.w.focus,accepted:true,revision:4}
    return f.w
  }
  await byAttr('data-step-only').props.onClick()
  await flush();panel.render();rows.render()
  assert.deepEqual(f.calls.filter(c=>c.action==='groupWorkflow'),[{action:'groupWorkflow',session:f.sid,team:'a',
    bindingId:'bind1',op:'acceptStep',id:'plan',version:4,phase:'C',revision:3,stamp:'latest',confirmed:true}])
  assert.equal(accept(),undefined)
  assert.match(rows.find('at-step-focus').label,/已验收.*开始开发/)
  assert.equal(f.remote.length,0)
})

test('chat jumps can return to an unsaved draft and its revision preview without posting a change',async t=>{
  const f=planFixture42(t),panel=await f.mountPanel()
  const click=async label=>{
    const button=panel.scope.nodes.find(n=>n.type==='button'&&n.label===label)
    assert.ok(button&&!button.props.disabled,label)
    await button.props.onClick();await flush();panel.render()
  }
  const jump=nonce=>{
    panel.props.focusFlow={workflow:f.w.id,view:'node',run:'C2',phase:'C',node:'C',nonce}
    panel.render();panel.render()
    assert.equal(panel.find('at65-stage').props['data-stage'],'C')
    assert.equal(panel.scope.nodes.filter(n=>n.type?.name==='WorkflowGraph').length,1)
  }
  await click('追加步骤')
  fill(panel,'T1 要求','保留未保存的文字')
  jump(21)
  await click('返回草案编辑')
  assert.equal(control(panel,'T1 要求').props.value,'保留未保存的文字')
  await click('取消')
  const feedback='输入调整建议，例如先分别检查前后端，再汇合复核'
  fill(panel,feedback,'增加复核')
  f.replies.groupWorkflow=p=>({id:f.w.id,version:f.w.version,token:'preview',locked:f.w.tasks.map(t=>t.id),
    goal:f.w.goal,draft:[{id:'N',member:'writer',task:'增加复核',tools:[],acceptance:[],after:['E']}]})
  await click('根据建议生成预览')
  assert.equal(panel.scope.nodes.filter(n=>n.type?.name==='WorkflowGraph').length,1)
  jump(22)
  await click('返回调整预览')
  assert.equal(control(panel,feedback).props.value,'增加复核')
  assert.ok(panel.find('at66-proposal').label.includes('确认调整并执行'))
  assert.deepEqual(f.calls.filter(c=>c.action==='groupWorkflow').map(c=>c.op),['suggest'])
})

test('revision preview displays declared file scopes and submits the reviewed declaration unchanged',async t=>{
  const f=planFixture42(t),panel=await f.mountPanel()
  const tasks=[{id:'N',member:'甲',task:'更新订单',after:['E'],writeScopes:['src/orders.js','src/extra.js']}]
  f.replies.groupWorkflow=p=>p.op==='suggest'?{
    id:f.w.id,version:f.w.version,token:'scope-preview',locked:f.w.tasks.map(t=>t.id),goal:f.w.goal,tasks,
    draft:tasks.map(t=>({...t,member:'writer',tools:[],acceptance:[]}))
  }:f.w
  const click=async label=>{
    const button=panel.scope.nodes.find(n=>n.type==='button'&&n.label===label)
    assert.ok(button&&!button.props.disabled,label)
    await button.props.onClick();await flush();panel.render()
  }
  fill(panel,'输入调整建议，例如先分别检查前后端，再汇合复核','限制预计写入范围')
  await click('根据建议生成预览')
  assert.ok(panel.find('at66-proposal').label.includes('预计写入范围 · src/orders.js、src/extra.js'))
  await click('确认调整并执行')
  const calls=f.calls.filter(c=>c.action==='groupWorkflow')
  assert.deepEqual(calls.map(c=>c.op),['suggest','applyRevision'])
  assert.equal(calls[1].token,'scope-preview')
  assert.deepEqual(calls[1].tasks,tasks)
})

test('large stage histories page the visible rounds only, preserve a pinned old turn and defer the link picker',async t=>{
  const f=planFixture42(t)
  f.w.turns=[]
  f.w.canLinkTurns=true
  for(let i=1;i<=1200;i++){
    const source='u:'+i
    f.w.turns.push({workflow:f.w.id,phase:'C',source,created:i})
    f.feed.group.push({key:source,time:i,mine:true,text:'补充问题 '+i},
      {key:'a:'+i,originKey:source,time:i,text:'答复 '+i})
  }
  f.feed.group.push({key:'u:free',time:2000,mine:true,text:'可关联的其他问题'})
  const panel=await f.mountPanel()
  const visible=()=>panel.scope.nodes.filter(n=>n.props['data-round-open']!=null)
  panel.overview()
  childView(f,panel,'WorkflowGraph').scope.nodes.find(n=>n.props['data-workflow-pick']==='C').props.onClick()
  panel.render()
  assert.equal(visible().length,0)
  assert.match(panel.find('at65-stage').label,/补充问题 1200/)
  assert.ok(!panel.scope.nodes.some(n=>n.props['aria-label']==='选择历史提问'))
  const linker=panel.scope.nodes.find(n=>n.type==='details'&&n.label.includes('归入历史会话'))
  linker.props.onToggle({currentTarget:{open:true}})
  panel.render()
  assert.ok(panel.scope.nodes.some(n=>n.props['aria-label']==='选择历史提问'&&n.label.includes('可关联的其他问题')))
  panel.clickAttr('data-flow-history')
  assert.equal(visible().length,20)
  assert.equal(visible()[0].props['data-round-open'],1200)
  await press(panel,'at76-next')
  assert.equal(visible()[0].props['data-round-open'],1180)
  panel.clickAttr('data-round-open',1180)
  assert.equal(visible().length,0)
  assert.match(panel.find('at65-stage').label,/补充问题 1179.*答复 1179/)
  assert.equal(panel.find('at65-stage').props['data-archived'],true)
  panel.overview()
  assert.equal(visible().length,20)
  assert.equal(visible()[0].props['data-round-open'],1201)
  await press(panel,'at76-next')
  assert.equal(visible()[0].props['data-round-open'],1181)
  await press(panel,'at76-prev')
  assert.equal(visible()[0].props['data-round-open'],1201)
})

test('one round per canvas, folded history and a pinned historical node survive a newer execution',async t=>{
  const f=planFixture42(t),task=f.w.tasks.find(t=>t.id==='C')
  Object.assign(task,{round:2,phaseRound:2,status:'running'})
  for(const v of task.versions)v.round=v.ordinal
  const prior={...task,task:'核验旧筛选条件',run:'C1',round:1,phaseRound:1,thread:'C1-thread',status:'done'}
  const records=[{round:1,version:2,created:1000,tasks:[prior]}]
  f.replies.groupWorkflow=p=>({id:p.id,phase:p.phase,version:p.version,rounds:records})
  const panel=await f.mountPanel(),canvas=()=>childView(f,panel,'WorkflowGraph')
  const visible=()=>panel.scope.nodes.filter(n=>n.type?.name==='WorkflowGraph')
  const stage=()=>panel.find('at65-stage')?.props
  assert.equal(stage()['data-stage'],'C')
  assert.equal(stage()['data-round'],2)
  assert.equal(visible().length,1)
  await flush();panel.render()
  assert.doesNotMatch(panel.scope.text,/核验旧筛选条件/)
  panel.clickAttr('data-flow-history')
  assert.match(panel.scope.text,/核验旧筛选条件/)
  panel.clickAttr('data-round-open',1)
  assert.equal(stage()['data-archived'],true)
  assert.equal(visible().length,1)
  assert.equal(visible()[0].props.flowContext.past,true)
  canvas().scope.nodes.find(n=>n.props['data-workflow-pick']==='C').props.onClick();panel.render()
  panel.find('at37-original').props.onClick()
  assertMemberTab(f,'C1-original')
  records.unshift({round:2,version:4,created:2000,tasks:[{...task,status:'done'}]})
  task.versions.push({run:'C3',round:3,ordinal:3,status:'running',current:true})
  Object.assign(task,{run:'C3',thread:'C3-thread',round:3,phaseRound:3})
  f.w.version++
  panel.render();await flush();panel.render()
  assert.equal(stage()['data-round'],1)
  assert.match(panel.scope.text,/当前 · C 第 3 轮/)
  assert.equal(visible()[0].props.tasks.find(t=>t.id==='C').run,'C1')
  panel.clickAttr('data-flow-live')
  assert.equal(stage()['data-round'],3)
  panel.overview()
  assert.match(panel.scope.text,/共 3 轮/)
  assert.deepEqual(panel.scope.nodes.filter(n=>n.props['data-round-open']).map(n=>n.props['data-round-open']),[3,2,1])
  panel.clickAttr('data-round-open',2)
  assert.equal(visible()[0].props.tasks.find(t=>t.id==='C').run,'C2')
  assert.ok(f.calls.filter(c=>c.action==='groupWorkflow').every(c=>c.op==='history'))
})

test('a phase opens its latest conversation and keeps stopped turns and failed runs addressable as the timeline grows',async t=>{
  const f=planFixture42(t),task=f.w.tasks.find(t=>t.id==='C')
  Object.assign(task,{round:2,phaseRound:2})
  for(const v of task.versions)v.round=v.ordinal
  const prior={...task,run:'C1',round:1,phaseRound:1,thread:'C1-thread',status:'failed'}
  Object.assign(f.feed.projects.find(p=>p.run==='C1'),{status:'failed',receipt:{label:'执行失败'}})
  f.replies.groupWorkflow=p=>({id:p.id,phase:p.phase,version:p.version,rounds:[{round:1,version:2,created:1000,tasks:[prior]}]})
  f.w.phaseTimes=[{phase:'C',round:1,created:1000},{phase:'C',round:2,created:2000}]
  f.w.turns=[]
  const link=(source,time,text,phase='C')=>{
    f.w.turns.push({workflow:f.w.id,phase,source,created:time})
    f.feed.group.push({key:source,time,mine:true,text})
  }
  link('u:stop',1500,'中止的检查')
  link('u:latest',2500,'补充筛选条件')
  link('u:other',3000,'另一阶段的补充','X')
  f.feed.group.push({key:'a:latest',time:2600,originKey:'u:latest',text:'已经更新条件'})
  f.feed.workControls=[{anchor:'u:stop',mode:'halt'}]
  const panel=await f.mountPanel(),stage=()=>panel.find('at65-stage')
  const graph=()=>panel.scope.nodes.find(n=>n.type?.name==='WorkflowGraph')?.props
  panel.overview()
  childView(f,panel,'WorkflowGraph').scope.nodes.find(n=>n.props['data-workflow-pick']==='C').props.onClick()
  panel.render()
  assert.equal(stage().props['data-round'],4,'open the latest round before history loads')
  assert.match(stage().label,/补充筛选条件.*已经更新条件/)
  assert.doesNotMatch(stage().label,/中止的检查|另一阶段的补充/)
  assert.equal(graph(),undefined)
  await flush();panel.render()
  panel.clickAttr('data-flow-history')
  const rows=panel.scope.nodes.filter(n=>n.props['data-round-open'])
  assert.deepEqual(rows.map(n=>n.props['data-round-open']),[3,2,1])
  assert.match(rows[1].label,/中止的检查.*已停止/)
  assert.match(rows[2].label,/执行失败/)
  panel.clickAttr('data-round-open',2)
  assert.equal(stage().props['data-archived'],true)
  assert.match(stage().label,/已停止.*中止的检查/)
  link('u:early',1100,'补录更早的历史问题')
  panel.render()
  assert.equal(stage().props['data-round'],3)
  assert.match(stage().label,/已停止.*中止的检查/,'the selected host message survives renumbering')
  panel.scope.nodes.find(n=>n.type==='button'&&n.label==='返回本步骤最新一轮').props.onClick()
  panel.render()
  assert.equal(stage().props['data-round'],5)
  assert.match(stage().label,/补充筛选条件/)
  panel.props.focusFlow={workflow:f.w.id,view:'node',phase:'C',node:'C',run:'C2',round:2,nonce:12}
  panel.render();panel.render()
  assert.equal(stage().props['data-round'],4,'a run link uses the execution number, not the displayed number')
  assert.equal(graph().tasks.find(t=>t.id==='C').run,'C2')
  panel.find('at37-original').props.onClick()
  assertMemberTab(f,'C2-original')
  panel.clickAttr('data-flow-history')
  panel.clickAttr('data-round-open',1)
  assert.equal(graph().tasks.find(t=>t.id==='C').run,'C1')
  assert.equal(childView(f,panel,'WorkflowGraph').scope.nodes.find(n=>n.props['data-workflow-pick']==='C').props['data-tone'],'error')
  assert.ok(f.calls.filter(c=>c.action==='groupWorkflow').every(c=>c.op==='history'))
})

test('chat navigation resolves the original run and never silently replaces a missing old execution',async t=>{
  const f=planFixture42(t),task=f.w.tasks.find(t=>t.id==='C')
  Object.assign(task,{round:2,phaseRound:2})
  for(const v of task.versions)v.round=v.ordinal
  const prior={...task,run:'C1',thread:'C1-thread',round:1,phaseRound:1}
  f.replies.groupWorkflow=p=>({id:p.id,phase:p.phase,version:p.version,rounds:[{round:1,version:2,tasks:[prior]}]})
  const focus={workflow:f.w.id,view:'node',phase:'C',node:'C',run:'C1',round:1,nonce:11}
  const panel=await f.mountPanel({focusFlow:focus})
  const graph=()=>panel.scope.nodes.find(n=>n.type?.name==='WorkflowGraph')?.props
  panel.render();await flush();panel.render()
  assert.equal(graph().relations.get('C').side,'selected')
  assert.equal(graph().tasks.find(t=>t.id==='C').run,'C1')
  panel.props.inactive=true;panel.render()
  assert.equal(graph(),undefined)
  panel.props.inactive=false;panel.render()
  assert.equal(graph().tasks.find(t=>t.id==='C').run,'C1')
  panel.props.selectedRun='C2';panel.render();panel.render()
  assert.equal(graph().tasks.find(t=>t.id==='C').run,'C2','the old jump may not override management selection')
  panel.props.focusFlow={...focus,view:'step',nonce:12}
  panel.render();panel.render()
  assert.equal(graph().relations.size,0)
  assert.equal(graph().tasks.find(t=>t.id==='C').run,'C1')
  panel.props.focusFlow={...focus,run:'unknown',nonce:13}
  panel.render();panel.render()
  assert.equal(graph(),undefined)
  assert.match(panel.scope.text,/未能核对/)
  panel.props.focusFlow={view:'plan',workflow:f.w.id,nonce:14}
  panel.render();panel.render()
  assert.equal(graph().plan.id,f.w.id)
  assert.equal(panel.find('at65-stage'),undefined)
  assert.ok(f.calls.filter(c=>c.action==='groupWorkflow').every(c=>c.op==='history'))
})

test('workflow DAG follows direct and indirect edges in both directions without marking siblings or co-inputs',async t=>{
  const f=planFixture42(t),panel=await f.mountPanel()
  panel.overview()
  const diagram=()=>childView(f,panel,'WorkflowGraph')
  const step=(view,id)=>view.scope.nodes.find(n=>n.props['data-workflow-pick']===id)
  const card=id=>panel.scope.nodes.find(n=>n.props['data-workflow-node']===id)
  step(diagram(),'C').props.onClick();panel.render()
  assert.equal(panel.find('at65-stage').props['data-stage'],'C')
  panel.overview()
  const graph=diagram()
  for(const [id,relation,distance] of [['A','upstream',2],['B','upstream',1],['C','selected',0],
    ['D','downstream',1],['E','downstream',2],['X','other'],['Y','other']]){
    assert.equal(card(id),undefined,'overview has a round picker instead of a second graph')
    assert.equal(step(graph,id).props['data-relation'],relation)
    assert.equal(step(graph,id).props['data-distance'],distance)
  }
  const edges=graph.scope.nodes.filter(n=>n.props['data-from'])
  assert.equal(edges.find(n=>n.props['data-from']==='Y').props['data-relation'],'other')
  assert.equal(edges.find(n=>n.props['data-to']==='X').props['data-relation'],'other')
  assert.equal(edges.find(n=>n.props['data-to']==='E').props['data-relation'],'downstream')
  panel.clickAttr('data-round-open',1)
  step(diagram(),'C').props.onClick();panel.render()
  assert.equal(card('C').props['data-relation'],'selected')
  panel.find('at37-original').props.onClick()
  assertMemberTab(f,'C2-original')
  panel.overview()
  step(diagram(),'A').props.onClick();panel.render()
  panel.overview()
  assert.equal(step(diagram(),'X').props['data-relation'],'downstream')
  assert.equal(step(diagram(),'Y').props['data-relation'],'other')
  assert.equal(step(diagram(),'A').props['data-relation'],'selected')
  panel.scope.nodes.find(n=>n.type?.name==='WorkflowGraph').props.pick(null);panel.render()
  assert.equal(step(diagram(),'X').props['data-relation'],undefined)
})

test('plan map lays out a fork and two joins left to right and keeps the direct inputs reachable',async t=>{
  const f=planFixture42(t)
  const shape=[['A',[]],['B',['A']],['C',['A']],['D',['B']],['E',['C']],['F',['C']],['G',['E','F']],['H',['D','G']]]
  f.w.tasks=shape.map(([id,after])=>({...f.w.tasks[0],id,after,task:'任务 '+id,run:null,status:'queued'}))
  const panel=await f.mountPanel()
  panel.overview()
  const graph=()=>childView(f,panel,'WorkflowGraph')
  const compact=graph()
  const edges=view=>view.scope.nodes.filter(n=>n.props['data-from'])
  const step=(v,id)=>v.scope.nodes.find(n=>n.props['data-workflow-pick']===id)
  assert.equal(edges(compact).length,9)
  step(compact,'G').props.onClick();panel.render()
  panel.overview()
  const v=graph()
  v.find('at50-open').props.onClick();v.render()
  assert.equal(edges(v).length,9)
  const placement=id=>v.scope.nodes.find(n=>n.props.className==='at75-anchor'&&n.children.includes(step(v,id))).props.style
  for(const {props:p} of edges(v)){
    const from=placement(p['data-from']),to=placement(p['data-to'])
    assert.ok(from.left+from.width<to.left)
  }
  for(const id of ['G','H']){
    const incoming=edges(v).filter(e=>e.props['data-to']===id)
    assert.equal(incoming.length,2)
    assert.notEqual(incoming[0].children.at(-1).props.d,incoming[1].children.at(-1).props.d)
  }
  assert.match(edges(v).find(n=>n.props['data-from']==='D').children[0].props.d,/ H/)
  const links=v.scope.nodes.filter(n=>n.props.className?.includes('at50-jump'))
  assert.deepEqual(links.map(n=>n.label),['E','F','H'])
  links[1].props.onClick();panel.render()
  panel.overview()
  assert.equal(step(graph(),'F').props['data-relation'],'selected')
  assert.equal(step(graph(),'E').props['data-relation'],'other')
})

test('workflow graph reports draft, approval, validation and missing-delivery status independently',async t=>{
  const f=planFixture42(t)
  const [e,x,d,b,c]=f.w.tasks
  e.status='approval';x.quality={status:'failed'};d.reason='缺少可用的公开交付';b.supersededBy='review';c.status='running'
  f.w.draft=[{...e,id:'review',run:undefined,after:['E']}]
  const panel=await f.mountPanel()
  assert.equal(panel.find('at65-stage').props['data-stage'],'C')
  panel.overview()
  const v=childView(f,panel,'WorkflowGraph')
  const tone=id=>v.scope.nodes.find(n=>n.props['data-workflow-pick']===id).props['data-tone']
  assert.deepEqual(['E','X','D','B','C','A','review'].map(tone),['hold','error','error','review','running','done','draft'])
  v.find('at50-open').props.onClick();v.render()
  assert.equal(v.find('at50-player'),undefined)
})

test('scrubbing the workflow graph only uses current matched receipt times and never schedules work',async t=>{
  const f=planFixture42(t)
  const receipt=(id,start,end)=>Object.assign(f.feed.projects.find(p=>p.run===id).receipt,{started:start,ended:end})
  receipt('A1',100,200)
  receipt('A2',1000,2000)
  receipt('B2',2000,3000)
  receipt('C2',3000,4000)
  receipt('Y2',100,200)
  f.feed.projects.find(p=>p.run==='Y2').workflow='another'
  const panel=await f.mountPanel()
  panel.overview()
  const v=childView(f,panel,'WorkflowGraph')
  const current=f.calls.length
  const control=label=>v.scope.nodes.find(n=>n.props['aria-label']===label)
  const tone=id=>v.scope.nodes.find(n=>n.props['data-workflow-pick']===id).props['data-tone']
  v.find('at50-open').props.onClick();v.render()
  assert.equal(control('回放进度').props.max,3)
  control('播放回执').props.onClick();v.render()
  assert.equal(tone('A'),'running')
  assert.equal(tone('B'),'wait')
  control('回放进度').props.onChange({target:{value:'1'}});v.render()
  assert.equal(tone('A'),'done')
  assert.equal(tone('B'),'running')
  assert.equal(tone('Y'),'wait')
  control('下一个时间点').props.onClick();v.render()
  assert.equal(tone('C'),'running')
  control('返回当前状态').props.onClick();v.render()
  assert.equal(tone('C'),'done')
  assert.equal(tone('Y'),'done')
  control('关闭调用链').props.onClick();v.render()
  assert.equal(v.find('at50-dialog'),undefined)
  assert.equal(f.calls.length,current)
})

test('old delivery preview exposes files, keeps the exact old run and binds one confirmation to the chosen scope',async t=>{
  const f=planFixture42(t)
  f.w.tasks[0].versions[1].reference={run:'C1',ordinal:1}
  const events=()=>f.calls.filter(p=>p.action==='groupWorkflow'&&p.op!=='history')
  f.replies.groupWorkflow=p=>p.op==='previewRerun'?f.preview(p.includeSource):{id:'plan',version:5,state:'active'}
  const view=await f.mountPanel()
  view.openPhase('E')
  childView(f,view,'WorkflowGraph').scope.nodes.find(n=>n.props['data-workflow-pick']==='E').props.onClick();view.render()
  assert.match(view.find('at42-source').label,/基于 C · 第 1 版/)
  view.find('at42-source').props.onClick()
  assert.equal(f.navigation.at(-1)[1].params.run,'C1')
  view.openPhase('C')
  childView(f,view,'WorkflowGraph').scope.nodes.find(n=>n.props['data-workflow-pick']==='C').props.onClick();view.render()
  const old=view.scope.nodes.find(n=>n.props['data-workflow-version']==='C1')
  const buttons=old.children.find(c=>c?.props?.className==='at9-links').children
  buttons[0].props.onClick()
  assertMemberTab(f,'C1-original')
  await buttons[1].props.onClick();view.render()
  assert.deepEqual(events(),[{action:'groupWorkflow',session:f.sid,team:'a',bindingId:'bind1',
    op:'previewRerun',id:'plan',version:4,run:'C1',includeSource:false}])
  const panel=()=>view.find('at42-preview')
  assert.match(panel().label,/C 第 1 版.*C.md.*C1abcdef.*将重跑 2 步.*D.md.*E.md.*保留不动.*X.*须按原要求审批/s)
  fill(view,'重跑说明（可选）','核对格式')
  const toggle=view.scope.nodes.find(n=>n.type==='label'&&n.label==='连本步一起重做').children[0]
  await toggle.props.onChange({target:{checked:true}});await flush();view.render()
  assert.equal(events().length,2)
  assert.equal(events()[1].op,'previewRerun')
  assert.equal(events()[1].includeSource,true)
  assert.equal(control(view,'重跑说明（可选）').props.value,'核对格式')
  assert.match(panel().label,/将重跑 3 步.*C · 第 2 版/)
  const submit=view.find('at42-confirm')
  assert.equal(submit.props.disabled,false)
  await Promise.all([submit.props.onClick(),submit.props.onClick()]);view.render()
  assert.equal(events().length,3)
  assert.deepEqual(events()[2],{action:'groupWorkflow',session:f.sid,team:'a',bindingId:'bind1',op:'rerun',
    id:'plan',version:4,run:'C1',includeSource:true,token:'include',confirmed:true,note:'核对格式'})
  assert.equal(panel(),undefined)
})

test('blocked previews, server failures, withdrawn files and stale revisions never dispatch a replay',async t=>{
  const f=planFixture42(t)
  let result={...f.preview(),token:undefined,affected:[],blocked:'没有已执行的下游'}
  f.replies.groupWorkflow=()=>{if(result instanceof Error)throw result;return result}
  const view=await f.mountPanel()
  view.openPhase('C')
  childView(f,view,'WorkflowGraph').scope.nodes.find(n=>n.props['data-workflow-pick']==='C').props.onClick();view.render()
  const choose=async()=>{
    const old=view.scope.nodes.find(n=>n.props['data-workflow-version']==='C1')
    await old.children.find(c=>c?.props?.className==='at9-links').children[1].props.onClick()
    view.render()
  }
  await choose()
  assert.match(view.find('at42-preview').label,/没有已执行的下游/)
  assert.ok(view.find('at42-confirm').props.disabled)
  result=new Error('需要先审批');await choose()
  assert.match(view.find('at42-preview').label,/连本步一起重做.*需要先审批/)
  assert.ok(view.find('at42-confirm').props.disabled)
  result=f.preview()
  result.affected[0]={...f.w.tasks.find(t=>t.id==='X').versions[1],id:'X',task:'要求 X'}
  result.preserved=result.preserved.map(id=>id==='X'?'D':id)
  await choose()
  assert.match(view.find('at42-preview').label,/重跑范围与所选版本不一致/)
  assert.ok(view.find('at42-confirm').props.disabled)
  result=f.preview();await choose()
  assert.ok(!view.find('at42-confirm').props.disabled)
  f.w.tasks.find(t=>t.id==='C').versions[0].available=false;view.render()
  assert.ok(view.find('at42-confirm').props.disabled)
  assert.doesNotMatch(view.scope.text,/C 第 1 次交付/)
  f.w.tasks.find(t=>t.id==='C').versions[0].available=true;f.w.version++;view.render()
  assert.ok(view.find('at42-confirm').props.disabled)
  assert.equal(f.calls.filter(c=>c.op==='rerun').length,0)
})

test('knowledge editor defaults to the workspace and stores only the confirmed fields',async t=>{
  const f=workspaceFixture(t)
  f.feed.group=[]
  f.replies.groupNotes=()=>({items:[]})
  f.replies.groupMemory=()=>({id:'1'})
  const pane=await f.side()
  const notes=childView(f,pane,'Knowledge')
  await press(notes,'at26-knowledge')
  await flush();notes.render()
  await press(notes,'at26-add')
  fill(notes,'知识标题','配色')
  fill(notes,'知识内容','海蓝色')
  await press(notes,'at26-save')
  assert.deepEqual(f.calls.find(p=>p.action==='groupMemory'),{action:'groupMemory',op:'save',title:'配色',text:'海蓝色',
    session:f.sid,team:f.feed.team,bindingId:f.feed.bindingId,scope:'team',confirmed:true})
})

test('the knowledge panel previews source-bound conclusions and confirms edits and pause explicitly',async t=>{
  const f=workspaceFixture(t)
  const source={key:'m:1',run:'run1',stamp:'s1',author:'小鱼',time:100}
  const item={source,title:'简报字号',text:'简报使用小四号。'}
  const message={key:source.key,run:source.run,kind:'reply',text:'结论：简报使用小四号。'}
  f.feed.group=[message]
  let saved
  const mutations=[]
  f.replies.groupNotes=()=>({items:saved?[saved]:[]})
  f.replies.groupMemory=p=>{
    if(p.op==='suggest'){
      assert.equal(p.confirmed,undefined)
      return {items:[item]}
    }
    mutations.push(p)
    saved=p.op==='save'?{...p,id:'n1',version:1}:{...saved,paused:p.op==='pause',version:2}
    return {id:'n1'}
  }
  const view=childView(f,await f.side(),'Knowledge')
  await press(view,'at26-knowledge')
  await flush();view.render()
  await press(view,'at45-suggest')
  assert.match(view.scope.text,/尚未保存.*小鱼.*查看原回复.*结论：简报使用小四号/)
  await press(view,'at45-use')
  assert.doesNotMatch(view.scope.text,/全部群聊/)
  fill(view,'知识内容','简报标题用小四号。')
  message.deleted=true;view.render()
  assert.ok(view.find('at26-save').props.disabled)
  message.deleted=false;view.render()
  assert.deepEqual(mutations,[])
  await press(view,'at26-save')
  assert.deepEqual(mutations[0],{action:'groupMemory',op:'save',session:f.sid,team:f.feed.team,bindingId:'bind1',
    confirmed:true,scope:'group',source,title:item.title,text:'简报标题用小四号。'})
  await press(view,'at45-toggle')
  assert.equal(mutations.length,1)
  assert.equal(view.find('at26-save').label,'确认停用')
  await press(view,'at26-save')
  assert.deepEqual(mutations[1],{action:'groupMemory',op:'pause',session:f.sid,team:f.feed.team,bindingId:'bind1',
    confirmed:true,id:'n1',version:1})
  assert.match(view.scope.text,/已停用 · 简报字号/)
  message.deleted=true;view.render()
  assert.doesNotMatch(view.scope.text,/小四号/)
  assert.ok(view.find('at45-delete')&&!view.find('at45-toggle'))
})

test('the call chain shows only its own messages, delivery receipts and replies outside the public feed',async t=>{
  const f=workspaceFixture(t)
  f.feed.group=[]
  f.feed.projects=[{run:'a',member:'writer',status:'done',name:'甲',kind:'mention',created:100}]
  f.feed.callChains=[{key:'r:a',created:100,nodes:[{run:'a',via:'mention'}]}]
  f.feed.groupMail=[{mailId:'m1',srcRun:'a',from:'甲',to:'乙',label:'已排队',intent:'message',text:'更新资料'},
    {mailId:'m2',anchor:'r:a',from:'乙',to:'丙',label:'已回应',intent:'support',text:'单位呢',answer:'万元'},
    {mailId:'m3',dstRun:'other',text:'另一个请求'}]
  const pane=await f.side()
  assert.ok(!pane.scope.nodes.some(n=>n.type?.name==='GroupMailbox'))
  const tree=taskProgress(f,pane,true),mail=childView(f,tree,'GroupMailbox')
  assert.equal(mail.find('at26-tool').type,'summary')
  assert.equal(mail.find('at9-count').label,'2')
  assert.match(mail.scope.text,/本次协作记录.*甲→乙已排队.*更新资料.*乙→丙已回应.*单位呢.*万元/)
  assert.doesNotMatch(mail.scope.text,/另一个请求/)
  f.feed.groupMail=[]
  tree.render()
  assert.ok(!tree.scope.nodes.some(n=>n.type?.name==='GroupMailbox'))
  assert.equal(f.feed.group.length,0)
})

test('one native card shows all recipients, attached files require opt-in and controls use the branch version',async t=>{
  const f=workspaceFixture(t),{feed}=f
  feed.group=[{key:'m:1',mine:true,run:'r',anchor:'r:r',version:0,text:'@小鱼 写作，然后 @小鲸 审核',kind:'user',time:100,
    media:[{name:'logo.png',type:'image',index:0,bytes:215}]}]
  feed.projects=[{run:'r',member:'writer',thread:'p',name:'小鱼',kind:'mention',plan:'r:r',anchor:'r:r',stage:1,todo:'写作',
    status:'blocked',created:100,receipt:{version:'stamp',actions:['retry'],label:'调用失败'}},
    {run:'r2',member:'lead',thread:'p2',name:'小鲸',kind:'mention',plan:'r:r',anchor:'r:r',stage:2,todo:'审核',
      status:'queued',created:101,receipt:{version:'2',actions:['pause'],label:'等候上游'}}]
  feed.callChains=[{key:'r:r',source:'m:1',created:100,nodes:[
    {run:'r',via:'parallel',stage:1},{run:'r2',parent:'r',via:'relay',stage:2}]}]
  f.replies.groupControl=()=>({run:'r'})
  const card=f.slot('conversation.chat.commandview:agentteams-mention',{node:f.command})
  await flush();card.render()
  const group=childView(f,card,'GroupFeed')
  assert.match(group.scope.text,/第 1 步 · 小鱼 · 调用失败.*第 2 步 · 小鲸 · 等候上游/)
  assert.equal(group.scope.text.split('@小鱼').length,2)
  const menu=childView(f,group,'GroupMenu')
  await press(menu,'at18-more')
  await press(menu,'at18-relay')
  const check=menu.scope.nodes.find(n=>n.props.type==='checkbox')
  assert.equal(check.props.checked,false)
  check.props.onChange({target:{checked:true}});menu.render()
  fill(menu,'@ 成员接力','复核')
  await press(menu,'at18-submit')
  assert.deepEqual(JSON.parse(f.remote.at(-1)[1].split(' ').slice(1).join(' ')).quote.indices,[0])
  const pane=await f.side({run:'r'})
  const tree=childView(f,pane,'CallTree')
  await press(tree,'at143-manage')
  const recovery=childView(f,await mainAction143(f),'ExecutionRecovery143')
  const controls=childView(f,recovery,'GroupControls')
  assert.ok(!controls.find('at143-custom'))
  await press(controls,'at26-retry')
  assert.ok(!f.calls.some(c=>c.action==='groupControl'))
  await press(controls,'at26-apply')
  assert.deepEqual(f.calls.find(c=>c.action==='groupControl'),{action:'groupControl',op:'retry',version:'stamp',
    thread:'p',run:'r',team:feed.team,session:f.sid,bindingId:feed.bindingId,confirmed:true})
})

test('native work controls and quality confirmations bind to the selected group and snapshot',async t=>{
  const f=workspaceFixture(t),{feed,replies}=f
  feed.group=[{key:'m:1',mine:true,run:'r',kind:'user',text:'校对'}]
  feed.projects=[{run:'r',member:'writer',thread:'p',name:'小鱼',kind:'mention',status:'done',created:100,
    quality:{version:2,label:'待补充证据',status:'pending',author:'成员报告',criteria:[{item:'名称',passed:null,evidence:''}]},
    receipt:{version:'v1',actions:[],label:'已交付'}}]
  feed.callChains=[{key:'r:r',source:'m:1',created:100,nodes:[{run:'r',via:'mention'}]}]
  feed.workControls=[{anchor:'r:r',version:'v9',allRuns:['r'],runs:[],mode:'release',released:[]}]
  replies.groupQuality=replies.groupWork=()=>({})
  const tree=childView(f,await f.side({run:'r'}),'CallTree')
  await press(tree,'at143-manage')
  const dialog=await mainAction143(f)
  const work=childView(f,dialog,'WorkControls')
  await press(work,'at31-hold')
  assert.ok(!f.calls.some(c=>c.action==='groupWork'))
  await press(work,'at31-confirm')
  const root={team:feed.team,session:f.sid,bindingId:feed.bindingId,confirmed:true}
  assert.deepEqual(f.calls.find(c=>c.action==='groupWork'),{...root,action:'groupWork',op:'hold',version:'v9',anchor:'r:r'})
  const q=childView(f,dialog,'QualityReview')
  await press(q,'at9-link')
  fill(q,'核验依据 1','人工核对界面正常')
  await press(q,'at9-primary')
  assert.deepEqual(f.calls.find(c=>c.action==='groupQuality'),{...root,action:'groupQuality',run:'r',version:2,evidence:['人工核对界面正常']})
})

test('leader decisions link only the exact adjacent delivery in the same call tree',async t=>{
  const f=workspaceFixture(t),{feed}=f
  feed.group=[{key:'u:root',mine:true,text:'检查报告'}]
  feed.projects=['first','next','other'].map(run=>({run,member:'writer',thread:run,name:'小鱼',status:'done',
    kind:'group',created:100,execution:run==='first'?{leaderReview:{action:'review',reason:'核对引用',nextRun:'next'}}:
      {followupOf:'first',leaderReview:{action:'accept',reason:'出处已核对',nextRun:'other'}}}))
  feed.callChains=[{key:'u:root',source:'u:root',created:100,nodes:['first','next'].map(run=>({run,via:'dispatch'}))}]
  const pane=await f.side({run:'first'}),tree=childView(f,pane,'CallTree')
  assert.match(tree.scope.text,/负责人 · 交叉复核.*核对引用.*后续分工/)
  await press(tree,'at44-review-link')
  pane.render()
  const updated=childView(f,pane,'CallTree')
  assert.match(updated.scope.text,/上一次交付.*验收通过.*出处已核对/)
  assert.doesNotMatch(updated.scope.text,/后续分工/)
})

test('member usage displays compact ten-thousand units, tiny amounts and missing receipts',async t=>{
  const f=workspaceFixture(t)
  f.feed.group=[]
  f.feed.projects=[78604,8,undefined].map((tokens,i)=>({run:'r'+i,member:'m'+i,thread:'p'+i,name:'成员'+i,kind:'group',
    status:'done',created:100,receipt:{version:'v1',actions:[],tokens}}))
  const usage=childView(f,await f.side(),'Usage49')
  assert.match(usage.scope.text,/成员用量7\.86 万 Token/)
  await press(usage,'at26-tool')
  assert.match(usage.scope.text,/成员0.*7\.86 万 Token.*成员1.*<0\.01 万 Token.*成员2.*待上报/)
  assert.doesNotMatch(usage.scope.text,/78,604|78,612/)
})

test('member usage includes the main session once even without a delegation',async t=>{
  for(const withTask of [true,false]){
    const f=workspaceFixture(t)
    f.feed.group=[]
    f.feed.mainUsage={tokens:21000,missing:1}
    const task={run:'r',member:'writer',thread:'p',name:'大肥鱼',kind:'group',status:'done',created:100,receipt:{version:'v1',actions:[],tokens:78604}}
    f.feed.projects=withTask?[task,{...task}]:[]
    const usage=childView(f,await f.side(),'Usage49')
    assert.match(usage.scope.text,withTask?/成员用量9\.96 万 Token/:/成员用量2\.1 万 Token/)
    await press(usage,'at26-tool')
    assert.match(usage.scope.text,/负责人 · 主会话2\.1 万 Token.*主会话有 1 次未上报/)
    if(withTask)assert.match(usage.scope.text,/大肥鱼 · 1 项7\.86 万 Token/)
    assert.doesNotMatch(usage.scope.text,/不含负责人/)
  }
})

test('call tree is a compact summary and opens only the actual member session on click',async t=>{
  const f=workspaceFixture(t),{feed,replies,calls}=f
  feed.group=[{key:'m:1',mine:true,run:'r',kind:'user',text:'校对'}]
  feed.projects=[{run:'r',member:'writer',thread:'p',sessionId:'branch',name:'小鱼',kind:'mention',status:'done',created:100,
    receipt:{version:'v1',actions:[],label:'已交付'},compact:{allowed:true,seq:8},
    execution:{run:'r',task:'校对一份材料。第二句话不展示。',elapsedMs:1490,tokens:1234,actualModel:'真实模型',branchAttempts:1,upstream:[],waitingFor:[],label:'已交付',
      llmRetry:{scheduled:2,started:2},tools:[{name:'read',state:'done'}],toolCount:1,context:{pressureTokens:90,contextWindow:100}}}]
  feed.callChains=[{key:'r:r',source:'m:1',created:100,nodes:[{run:'r',via:'mention'}]}]
  const compression={attempts:8,completed:8,success:1,beforeTokens:981,afterTokens:320,summaryTokens:48,elapsed:1370}
  feed.projects[0].execution.context.compression=compression
  replies.groupCompact=()=>({count:3,compression})
  const row={session:'other',bindingId:'b2',team:'b',run:'z',thread:'p2',title:'另一群的历史记录'}
  replies.groupOverview=p=>({items:p.history?[row]:[]})
  replies.groupLocate=p=>({sessionId:p.session,thread:p.thread,run:p.run})
  const pane=await f.side({run:'r'}),tree=childView(f,pane,'CallTree')
  const graph=childView(f,tree,'WorkflowGraph')
  assert.match(graph.scope.text,/校对一份材料。.*1 秒.*0\.12 万 Token.*真实模型/)
  assert.doesNotMatch(tree.scope.text,/校对一份材料|第二句话/)
  assert.doesNotMatch(graph.scope.text,/执行详情|read|DSH 请求重试|高级工作台|步骤明细/)
  assert.equal(graph.scope.text.split('校对一份材料').length,2)
  assert.equal(graph.scope.nodes.filter(n=>n.props.className?.includes('at37-original')).length,1)
  await press(graph,'at37-original')
  assertMemberTab(f,'branch')
  const sidebar=f.ctx.sidebarRight
  let opens=0,finish
  sidebar.openResource=()=>{opens++;return new Promise(resolve=>{finish=resolve})}
  const first=graph.find('at37-original').props.onClick()
  const second=graph.find('at37-original').props.onClick()
  assert.equal(opens,1)
  finish()
  await Promise.all([first,second])
  await flush()
  sidebar.active=()=>({kind:'subagentchat',contentId:f.memberTabs.at(-1).url})
  await press(graph,'at37-original')
  assert.equal(opens,1)
  sidebar.active=()=>undefined
  sidebar.openResource=async()=>{throw Error('provider not installed')}
  await press(graph,'at37-original')
  await flush()
  assert.equal(f.opens.length,0)
  assert.equal(f.navigation.at(-1)[1].params.run,'r')
  delete sidebar.openResource
  await press(graph,'at37-original')
  assert.equal(f.opens.length,0)
  assert.ok(!calls.some(c=>c.action==='detail'))
  assert.ok(!tree.scope.nodes.some(n=>n.type?.name==='ExecutionDetails'))
  await press(tree,'at143-manage')
  const detail=childView(f,await mainAction143(f),'ExecutionDetails')
  assert.match(detail.scope.text,/历史整理成功 8\/8 次.*981 → 320 Token.*48 Token.*1.4 秒/)
  assert.ok(!pane.find('at35-open')&&!pane.scope.nodes.some(n=>n.type?.name==='GroupOverview'))
  assert.ok(!calls.some(c=>c.action==='groupOverview'))
  await press(detail,'at35-compact')
  assert.ok(!calls.some(c=>c.action==='groupCompact'))
  await press(detail,'at35-confirm')
  assert.deepEqual(calls.find(c=>c.action==='groupCompact'),{action:'groupCompact',session:f.sid,team:'a',bindingId:'bind1',
    branch:'branch',thread:'p',run:'r',version:'v1',seq:8,confirmed:true})
  pane.scope.nodes.find(n=>n.props['data-action']==='overview').props.onClick()
  pane.render()
  const view=childView(f,pane,'GroupOverview')
  await flush();view.render()
  await press(view,'at35-history')
  await flush();view.render()
  assert.match(view.scope.text,/另一群的历史记录/)
  await press(view,'at35-entry')
  assert.equal(f.opens.at(-1),'other')
  assert.equal(calls.find(c=>c.action==='groupLocate').run,'z')
})

test('only the manager is in the sidebar, workspace management remains available internally',async t=>{
  const {slots,calls}=fixture(t)
  await flush()
  assert.ok(slots.has('sidebar.panellist:local-agent-teams'))
  assert.ok(slots.has('main:local-agent-teams-workspaces'))
  assert.equal(slots.has('sidebar.panellist:local-agent-teams-workspaces'),false)
  assert.equal(slots.has('sidebar.panellist:local-agent-teams-team-a'),false)
  assert.equal(calls.some(c=>c.action==='teamDirectory'),false)
})

test('ordinary chats and non-root branches never expose the team composer or poll the room',async t=>{
  const {slot,calls,identity,sourceOfMention,sid,input}=fixture(t)
  const empty=slot('conversation.input.dock:local-agent-teams',{input},'ordinary')
  identity.isTeamRoot=false
  const opts={query:'',position:'leading',signal:new AbortController().signal}
  for(const id of ['ordinary',sid])assert.equal((await sourceOfMention.candidates({sessionId:id},opts)).length,0)
  await flush();assert.equal(empty.render(),'')
  assert.equal(calls.some(c=>c.action==='sessionInfo'),false)
})

test('native @ submits exactly one command, preserves failed drafts and never opens the workbench',async t=>{
  const {sid,sourceOfMention,remote,ctx,sessionContext,calls,command}=fixture(t)
  const claim=await sourceOfMention.matchClaim({sessionId:sid},'@小鱼 ')
  assert.ok(claim)
  await assert.rejects(claim.submit('任务',{},[]),/会话/)
  await assert.rejects(claim.submit('任务',sessionContext,[{type:'file'},{type:'file'}]),/一个文件/)
  command.outcome={kind:'error',text:'暂未确认'}
  const files=[{type:'file',receiptId:'file-token'}]
  assert.equal((await claim.submit('任务',sessionContext,files)).kind,'error')
  command.outcome={kind:'success',text:'{}'}
  assert.equal((await claim.submit('任务',sessionContext,files)).kind,'success')
  assert.equal(remote.length,2)
  assert.equal(remote[0][0],sid);assert.equal(remote[0][1],remote[1][1])
  assert.match(remote[0][1],/^\/agentteams-mention /)
  assert.equal(JSON.parse(remote[0][1].slice(remote[0][1].indexOf(' '))).target,'writer')
  assert.equal(remote[0][2],files)
  assert.ok(!calls.some(c=>['teamchat','sessionPost','team','start'].includes(c.action)))
  assert.equal(ctx.sidebarRight.active(),undefined)
})

test('one shared native replay reads only the bound team, thread, run and speaker',async t=>{
  const {slot,command,calls,navigation}=fixture(t)
  const card=node=>slot('conversation.chat.commandview:agentteams-mention',{node})
  const first=card(command),second=card(command)
  await flush();first.render();second.render()
  assert.equal(calls.filter(c=>c.action==='sessionInfo').length,1)
  assert.match(first.scope.text,/小鱼.*文案/)
  assert.equal(first.find('at9-answer').children[0].props.text,'本轮的 **答复**')
  first.scope.nodes.find(n=>n.label==='任务详情'&&n.type==='button').props.onClick()
  assert.equal(navigation[0][0],'agentteams')
  const receipt=JSON.parse(command.outcome.text)
  for(const key of ['team','thread','run','target']){
    const other=card({...command,outcome:{kind:'success',text:JSON.stringify({...receipt,[key]:'different'})}})
    await flush();other.render()
    assert.equal(other.find('at9-answer'),undefined)
  }
})

test('old sidebar launch navigation cannot create work from the native panel',async t=>{
  const {slot,mount,sid,calls,feed}=fixture(t)
  feed.approval=true
  const tab=slot('sidebar.right.pane.tab:local-agent-teams.session',{useTabInfo:()=>({tab:{id:'t',navigation:{params:{compose:true},revision:1}}})})
  const side=mount(tab.scope.tree.type,tab.scope.tree.props)
  await flush();side.render()
  assert.doesNotMatch(side.scope.text,/发起协作|新任务|创建任务|高级工作台/)
  assert.ok(!side.find('at9-start'))
  assert.ok(!calls.some(c=>c.action==='sessionPost'))
})

test('the approval in a right panel is bound to the exact task, version and pending slot',async t=>{
  const {slot,mount,feed,replies,calls}=fixture(t)
  const project=feed.projects[0]
  const waiting={title:'请核对',slot:'plan-2-r4',details:'最新要求'}
  Object.assign(project,{waiting,status:'approval'})
  replies.detail=()=>({id:'p',owner:'a',run:'r',status:'approval',waiting,collab:{round:2,revision:7},stages:[]})
  replies.approve=()=>({})
  const tab=slot('sidebar.right.pane.tab:local-agent-teams.session',{useTabInfo:()=>({
    tab:{id:'t',navigation:{params:{run:'r'},revision:1}}
  })})
  const side=mount(tab.scope.tree.type,tab.scope.tree.props)
  await flush();side.render()
  const detail=side.scope.nodes.find(el=>el.props.project===project)
  const view=mount(detail.type,detail.props)
  await flush();assert.match(view.render(),/最新要求/)
  const approve=view.scope.nodes.find(el=>el.type==='button'&&el.label==='批准')
  await approve.props.onClick()
  assert.deepEqual(calls.find(c=>c.action==='approve'),
    {action:'approve',id:'p',run:'r',slot:'plan-2-r4',round:2,revision:7,yes:true,note:''})
})

test('the team library opens the DSH session without a second workbench',async t=>{
  const f=fixture(t),{slot,mount,feed,replies,calls}=f
  const team={id:'a',kind:'team',leader:'lead',name:'内容团队',members:feed.members.map(m=>({id:m.id,duty:m.duty}))}
  replies.list=()=>({profiles:[team,...feed.members.map(m=>({...m,provider:'mock',kind:'agent'}))],
    models:[{provider:'mock',model:'local'}],threads:[],native:{available:true}})
  const root=slot('main:local-agent-teams')
  const view=mount(root.scope.tree.type,root.scope.tree.props)
  await flush();view.render()
  const click=async label=>{
    const button=view.scope.nodes.find(n=>n.type==='button'&&n.label===label)
    assert.ok(button,label)
    await button.props.onClick()
    await flush();view.render()
  }
  await click('我的团队 1')
  assert.doesNotMatch(view.scope.text,/发起任务|高级工作台|新任务/)
  await click('进入团队')
  assert.equal(f.opens.at(-1),f.sid)
  assert.ok(!calls.some(c=>['start','createTask','team'].includes(c.action)))
})

function workspaceFixture(t,kind='team',localStorage){
  const f=fixture(t,localStorage),{sid,identity,feed,replies,slot,mount}=f
  const route={bindingId:'bind1',workspaceId:'ws1',workspace:'D:/examples/north',bindingRevision:3,revision:3,
    active:true,kind,canPost:true,leader:'lead'}
  Object.assign(identity,route)
  Object.assign(feed,route,{projects:[],messages:[],tasks:[],receipts:[]})
  const task={id:'task-x',thread:'task-x',team:'a',run:'run1',status:'running',bindingId:'bind1',workspaceId:'ws1',
    title:'核对周报',sourceSession:kind==='task'?'team-x':sid,session:kind==='task'?sid:'window-x',
    windowRevision:4,revision:4,projectRevision:7,round:2,archived:false}
  const detail={id:task.thread,owner:'a',run:task.run,status:task.status,window:task,stages:[
    {slot:'a1',name:'小鱼',agent:'writer',phase:'执行任务',state:'running',todo:'复核周报数字'}
  ],collab:{enabled:true,canPause:true,round:2,revision:7},messages:[
    {run:'run1',kind:'user',text:'我的补充',seq:1,time:2,mailId:'mail1',toId:'writer',delivery:'已整合'},
    {run:'run1',kind:'reply',agentId:'writer',name:'小鱼',seq:2,time:3,text:'无关的同轮答复'}
  ]}
  if(kind==='task'){
    Object.assign(identity,{thread:task.thread,run:task.run,revision:4})
    Object.assign(feed,identity,{currentTask:task,tasks:[task]})
    replies.detail=()=>detail
  }
  replies.openWorkspace=p=>({...route,kind:p.kind,sessionId:'open-'+p.kind})
  const response={thread:task.thread,team:'a',run:task.run,task,session:task.session,sessionId:task.session}
  replies.openTask=replies.createTask=replies.followTask=()=>response
  for(const key of ['approve','stop','hold','resume','archiveTask'])replies[key]=()=>({})
  const dock=async()=>{
    const root=slot('conversation.input.dock:local-agent-teams',{input:f.input})
    await flush();root.render();await flush();root.render()
    return root
  }
  const side=async(params={})=>{
    const tab=slot('sidebar.right.pane.tab:local-agent-teams.session',{useTabInfo:()=>({tab:{id:'t',navigation:{params,revision:1}}})})
    const top=mount(tab.scope.tree.type,tab.scope.tree.props)
    await flush();top.render()
    assert.equal(top.scope.tree.type?.name,'WorkspacePane',top.scope.text||'no workspace pane')
    const pane=mount(top.scope.tree.type,top.scope.tree.props)
    pane.render() // apply navigation effects, as React does after mounting
    return pane
  }
  return {...f,task,detail,dock,side,response}
}
const control=(view,label)=>view.scope.nodes.find(n=>n.props['aria-label']===label)
const fill=(view,label,value)=>{
  const el=control(view,label)
  assert.ok(el,'missing control '+label)
  el.props.onChange({target:{value}});view.render()
}
async function press(view,cls){
  const btn=view.find(cls)
  assert.ok(btn,'missing '+cls+' in '+view.scope.text)
  assert.ok(!btn.props.disabled,'disabled '+cls)
  await btn.props.onClick();await flush();view.render()
}
async function dockActions143(f){
  const dock=f.slot('conversation.input.dock:local-agent-teams',{input:f.input,session:{sessionId:f.sid},useAccess:()=>true})
  await flush();dock.render();await flush();dock.render()
  return childView(f,dock,'DispatchApprovals')
}
async function mainAction143(f){
  const actions=await dockActions143(f)
  return childView(f,childView(f,actions,'DispatchDialog'),'ActionBody143')
}
function childView(f,parent,name){
  const item=parent.scope.nodes.find(n=>n.type?.name===name)
  assert.ok(item,'missing '+name+' in '+parent.scope.text)
  const child=f.mount(item.type,item.props)
  if(name==='CallTree')child.render() // reveal a deep-linked group/page
  return child
}

function taskProgress(f,pane,history=false){
  pane.scope.nodes.find(n=>n.props['data-action']==='calls').props.onClick()
  pane.render()
  const tree=childView(f,pane,'CallTree')
  if(history){
    tree.find('at19-history').props.onClick();tree.render()
    tree.find('at19-root').props.onClick();tree.render()
  }
  return tree
}

test('one unavailable host action and a broken mention source leave other slots and the team pane usable',t=>{
  const f=fixture(t,undefined,ctx=>{
    const register=ctx.slots.register
    ctx.slots.register=(options,component)=>{
      if(options.name==='conversation.chat.assistant-actions')throw Error('missing')
      return register(options,component)
    }
    const source=ctx.inputTriggers.registerSource
    ctx.inputTriggers.registerSource=handler=>{
      if(handler.name==='agentteams-supplement')throw Error('unavailable')
      return source(handler)
    }
  })
  assert.ok(!f.slots.has('conversation.chat.assistant-actions:dsh-group-assistant'))
  assert.ok(f.slots.has('conversation.chat.user-actions:dsh-group-user'))
  assert.ok(f.slots.has('conversation.input.dock:local-agent-teams'))
  assert.ok(f.slots.has('sidebar.right.pane.tab:local-agent-teams.session'))
  assert.ok(f.sourceOfMention)
})

test('workspaces opt in to review separately without dispatching a command or touching permissions',async t=>{
  const store=new Map()
  const f=workspaceFixture(t,'team',{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)})
  f.feed.group=[]
  const pane=await f.side()
  await press(pane,'at97-open-tools')
  const option=childView(f,pane,'ReviewOption59')
  assert.equal(option.find('at59-enable').props.checked,false)
  assert.equal(f.calls.some(c=>c.reviewWorkspace),false)
  for(const checked of [true,false]){
    option.find('at59-enable').props.onChange({target:{checked}})
    await flush();option.render()
    assert.equal(option.find('at59-enable').props.checked,checked)
    assert.equal(store.has('agentteams.review59.ws1'),checked)
    assert.equal(f.calls.findLast(c=>c.action==='sessionInfo')?.reviewWorkspace,checked?'ws1':undefined)
  }
  assert.equal(f.remote.length,0)
})

test('workspace picker shows only team chat and confirms a changed team',async t=>{
  const f=workspaceFixture(t),{replies,slot,mount,feed,calls,opens}=f
  const team={id:'a',kind:'team',leader:'lead',name:'内容团队',members:feed.members.map(m=>({id:m.id,duty:m.duty}))}
  replies.list=()=>({profiles:[team,{...team,id:'b',name:'第二团队'},...feed.members.map(m=>({...m,provider:'mock',kind:'agent'}))],
    models:[{provider:'mock',model:'local'}],threads:[]})
  const binding={id:'bind1',workspaceId:'ws1',revision:3,active:true,team:'a',workspace:'D:/examples/north'}
  replies.workspaceInfo=()=>({workspaces:[{id:'ws1',name:'北区',path:binding.workspace}],bindings:[binding]})
  replies.bindWorkspace=()=>({sessionId:'new-root'})
  let picker
  const root=slot('main:local-agent-teams-workspaces',{renderFactorySlot:(name,options)=>{assert.equal(name,'workspace.picker');picker=options}})
  const main=mount(root.scope.tree.type,root.scope.tree.props)
  await flush();main.render()
  const view=childView(f,main,'WorkspaceManager')
  await flush();view.render()
  assert.match(view.scope.text,/北区/)
  assert.equal(view.find('at10-private'),undefined)
  await press(view,'at10-group')
  assert.equal(opens[0],'open-team')
  await press(view,'at10-create')
  assert.equal(picker.open,true)
  picker.onPick('ws1')
  await flush();view.render()
  assert.equal(control(view,'选择工作区').props.value,'ws1')
  fill(view,'选择团队','b')
  assert.equal(view.find('at10-confirm').props.disabled,true)
  const checkbox=view.scope.nodes.find(el=>el.props.type==='checkbox')
  checkbox.props.onChange({target:{checked:true}});view.render()
  await press(view,'at10-confirm')
  assert.deepEqual(calls.find(c=>c.action==='bindWorkspace'),{action:'bindWorkspace',team:'b',workspaceId:'ws1',revision:3})
  assert.equal(opens.at(-1),'new-root')
})

test('source team shows its own task queue, authorizes archive by revision, and opens the real task session',async t=>{
  const f=workspaceFixture(t),{feed,task,sid,calls,opens}=f
  Object.assign(task,{queued:true,position:2})
  feed.tasks=[task]
  const view=await f.side()
  assert.match(view.scope.text,/排队中 · 第 2 位/)
  assert.equal(view.find('at10-archive'),undefined)
  await press(view,'at10-open')
  assert.deepEqual(calls.find(c=>c.action==='openTask'),{action:'openTask',session:sid,thread:task.thread})
  assert.equal(opens.at(-1),task.session)
  Object.assign(task,{queued:false,status:'done'})
  feed.receipts.push({thread:task.thread,run:task.run,text:'任务已交付'})
  view.render()
  assert.match(view.scope.text,/任务已交付/)
  await press(view,'at10-archive')
  assert.deepEqual(calls.find(c=>c.action==='archiveTask'),{action:'archiveTask',session:sid,thread:task.thread,run:task.run,archived:true,windowRevision:4})
})

test('stale compose hints cannot re-open the retired team task form',async t=>{
  const f=workspaceFixture(t)
  f.feed.approval=true
  const pane=await f.side({compose:true,seed:'旧任务草稿'})
  await press(pane,'at97-open-tools')
  assert.doesNotMatch(pane.scope.text,/创建并打开|旧任务草稿|新任务|高级工作台|验收要求与附件/)
  assert.ok(!pane.find('at10-new')&&!pane.find('at10-start'))
  assert.ok(!f.calls.some(c=>c.action==='createTask'))
})

test('task quick controls scope approval, member follow-up, pause and stop to the same project / run / versions',async t=>{
  const f=workspaceFixture(t,'task'),{detail,task,calls,sid}=f
  detail.waiting={slot:'plan-v7',title:'请核对',details:'最新要求'}
  const root=await f.side()
  const view=childView(f,root,'WindowContent')
  assert.match(view.scope.text,/复核周报数字/)
  assert.deepEqual(calls.find(c=>c.action==='detail'),{action:'detail',id:task.thread,session:sid})
  await press(view,'at10-approve')
  await press(view,'at10-hold')
  await press(view,'at10-supplement')
  fill(view,'接收成员','writer');fill(view,'补充要求','请附上表格')
  await press(view,'at10-follow')
  await press(view,'at10-stop')
  assert.ok(!calls.some(p=>p.action==='stop'))
  await press(view,'at10-execute')
  for(const action of ['approve','hold','followTask','stop']){
    const sent=calls.find(c=>c.action===action)
    assert.ok(sent,action)
    assert.equal(sent.id,task.thread);assert.equal(sent.thread,task.thread);assert.equal(sent.run,task.run)
    assert.equal(sent.session,sid);assert.equal(sent.windowRevision,4);assert.equal(sent.round,2);assert.equal(sent.revision,7)
    if(action==='approve')assert.equal(sent.slot,'plan-v7')
    if(action==='followTask'){assert.ok(sent.requestId);assert.equal(sent.target,'writer')}
  }
  assert.ok(!calls.some(p=>p.action==='start'||p.action==='sessionPost'))
})

test('task command freezes the exact round, verifies mail delivery and does not reuse another same-round answer',async t=>{
  const f=workspaceFixture(t,'task'),{sourceOfMention,sid,sessionContext,remote,command,slot,response}=f
  const dock=await f.dock()
  assert.equal(dock.find('at9-toggle').props['aria-label'],'任务进度')
  assert.equal(dock.find('at10-supplement').label,'补充要求')
  assert.doesNotMatch(dock.scope.text,/普通消息询问负责人/)
  const claim=await sourceOfMention.matchClaim({sessionId:sid},'@小鱼 ')
  assert.ok(claim)
  await assert.rejects(claim.submit('附文件',sessionContext,[{type:'file'}]),/执行中/)
  assert.equal((await claim.submit('请再确认',sessionContext,[])).kind,'success')
  const body=JSON.parse(remote[0][1].slice(remote[0][1].indexOf(' ')))
  assert.deepEqual(body,{thread:'task-x',run:'run1',windowRevision:4,revision:7,round:2,target:'writer',targetName:'小鱼',text:'请再确认',requestId:body.requestId})
  const receipt={...response,target:'writer',requestId:body.requestId,mailId:'mail1',delivery:'已提交'}
  const cardFor=async r=>{
    const node={...command,args:JSON.stringify(body),outcome:{kind:'success',text:JSON.stringify(r)}}
    const card=slot('conversation.chat.commandview:agentteams-mention',{node})
    await flush();card.render();return card
  }
  const card=await cardFor(receipt)
  assert.match(card.scope.text,/已整合/)
  assert.ok(!card.find('at9-answer'))
  for(const key of ['thread','team','requestId','target']){
    const other=await cardFor({...receipt,[key]:'other'})
    assert.doesNotMatch(other.scope.text,/已整合/)
  }
  f.detail.collab.revision=8
  await assert.rejects(claim.submit('旧草稿',sessionContext,[]),/已更新/)
})

test('native composer uses the DSH display name and keeps only the mention entry',async t=>{
  const f=workspaceFixture(t)
  f.identity.workspaceName=f.feed.workspaceName='鱼群工作室'
  const dock=await f.dock()
  assert.match(dock.find('at9-toggle').props.title,/鱼群工作室/)
  assert.doesNotMatch(dock.find('at9-toggle').props.title,/north/)
  assert.doesNotMatch(dock.scope.text,/鱼群工作室|普通消息|新任务。/)
  assert.ok(dock.find('at9-mention'))
  assert.equal(dock.find('at9-launch'),undefined)
  assert.ok(!f.calls.some(c=>c.action==='createTask'))
})

test('archived task hides all posting controls, offers revision-checked restore and keeps read access',async t=>{
  const f=workspaceFixture(t,'task')
  f.feed.archived=f.identity.archived=f.task.archived=true
  f.task.status=f.detail.status='done'
  const dock=await f.dock()
  assert.match(dock.scope.text,/已归档/)
  assert.equal(dock.find('at9-mention'),undefined)
  const pane=await f.side({})
  const view=childView(f,pane,'WindowContent')
  assert.match(view.scope.text,/复核周报数字/)
  for(const cls of ['at10-follow','at10-stop','at10-hold','at10-supplement','at10-approve'])assert.equal(view.find(cls),undefined)
  await press(view,'at10-archive')
  assert.deepEqual(f.calls.find(p=>p.action==='archiveTask'),{action:'archiveTask',session:f.sid,thread:f.task.thread,run:f.task.run,archived:false,windowRevision:4})
})

test('a mention renumbers pasted pictures after deletion without modifying surrounding text or sending draft IDs',async t=>{
  const {sid,sourceOfMention,ctx,sessionContext,remote,input}=fixture(t)
  const claim=await sourceOfMention.matchClaim({sessionId:sid},'@小鱼 ')
  const body='甲【附图3】乙【附图2】丙'
  input.draft='@小鱼 '+body
  input.claim=claim
  input.attachmentIds=['file','two','three']
  input.occurrences=[['three','【附图3】'],['two','【附图2】']].map(([ref,clipboardText])=>({
    ref,source:'agentteams-image',clipboardText,offset:input.draft.indexOf(clipboardText),length:clipboardText.length
  }))
  ctx.conversation.resolveDraftAttachments=ids=>ids.map(id=>({id,kind:id==='file'?'file':'image'}))
  const images=[{type:'file',receiptId:'ok'},{type:'image',data:'YQ=='},{type:'image',data:'Yg=='}]
  assert.equal((await claim.submit(body,sessionContext,images)).kind,'success')
  assert.equal(JSON.parse(remote[0][1].slice(remote[0][1].indexOf(' '))).text,'甲【附图2】乙【附图1】丙')
  assert.equal(remote[0][2],images)
  input.attachmentIds=['two']
  await assert.rejects(claim.submit(body,sessionContext,images),/失效/)
  input.occurrences=[{source:'reference'}]
  await assert.rejects(claim.submit(body,sessionContext,images),/引用/)
  assert.equal(remote.length,1)
})

test('legacy review data can no longer inject an automated reviewer or send a message',async t=>{
  const f=workspaceFixture(t)
  const review={id:'owner',anchor:'u:1',leader:'负责人',subject:'核对范围',state:'risk',count:1,
    risks:[{step:'A',issue:'范围扩大',basis:'仅核查',suggestion:'先告知'}]}
  Object.assign(f.feed,{group:[],groupDelegate:true,requirementReviews:[review]})
  const rows=childView(f,await f.dock(),'GroupRows')
  assert.ok(!rows.scope.nodes.some(n=>n.type?.name==='ReviewInbox'))
  assert.doesNotMatch(rows.scope.text,/需求审查智能体|范围扩大/)
  assert.equal(f.remote.length,0)
})

test('stopped and unsuccessful legacy plans fold even if still marked active, live siblings stay visible',async t=>{
  const f=workspaceFixture(t)
  const make=(id,patch={})=>({id,anchor:'w:'+id,goal:'任务 '+id,draft:[],version:1,state:'active',
    tasks:[{id:'A',task:'排查',after:[],status:'done',run:id,quality:{status:'failed'}},
      {id:'B',task:'后续',after:['A'],status:'queued'}],...patch})
  const parallel=make('parallel')
  parallel.tasks[1].status='running'
  Object.assign(f.feed,{group:[],projects:[],workflows:[make('stop',{held:'本次工作已停止'}),make('failed'),parallel]})
  const tree=taskProgress(f,await f.side())
  assert.match(tree.scope.text,/正在执行的任务1.*历史任务2/)
  assert.doesNotMatch(tree.scope.text,/任务 stop|任务 failed/)
  assert.match(tree.scope.text,/任务 parallel/)
  await press(tree,'at19-history')
  assert.match(tree.scope.text,/已停止/)
  assert.match(tree.scope.text,/验收未通过/)
  assert.equal(tree.scope.nodes.filter(n=>n.props.className==='at19-root'&&!n.props['aria-expanded']).length,2)
})

test('17 model settings show the latest failed reduction and save only the current provider and model',async t=>{
  const f=workspaceFixture(t),policy={provider:'local',model:'test',percent:80,revision:3}
  Object.assign(f.feed,{group:[],groupDelegate:true,answerMode:{mode:'auto'},mainContext:{policy,compression:{success:0,completed:2,attempts:3}}})
  f.replies.groupCompactPolicy=()=>({percent:70,revision:4})
  const pane=await f.side()
  await press(pane,'at97-open-tools')
  const view=childView(f,pane,'AnswerMode55')
  assert.match(view.scope.text,/历史整理成功 2\/3 次.*最近一次失败/)
  const buttons=view.scope.nodes.filter(n=>n.type==='button')
  assert.ok(buttons.find(n=>n.children.includes('80% 默认')).props.disabled)
  await buttons.find(n=>n.children.includes('70%')).props.onClick()
  await flush()
  view.render()
  assert.match(view.scope.text,/已保存 70%/)
  assert.deepEqual(f.calls.find(c=>c.action==='groupCompactPolicy'),{action:'groupCompactPolicy',...policy,
    percent:70,session:f.sid,bindingId:'bind1',leader:'lead',team:'a',confirmed:true})
})

test('only compact chat remains, with a clear composer and a question filter in the session header',async t=>{
  const f=workspaceFixture(t)
  Object.assign(f.feed,{group:[],groupDelegate:true})
  const dock=await f.dock(),rows=childView(f,dock,'GroupRows')
  assert.equal(rows.scope.text,'')
  assert.equal(rows.scope.nodes.some(n=>n.type==='select'),false)
  const pane=await f.side()
  assert.equal(pane.scope.nodes.some(n=>n.type?.name==='ReadingMode'),false)
  await press(pane,'at97-open-tools')
  assert.ok(!pane.scope.nodes.some(n=>n.type?.name==='ReadingMode'))
  assert.ok(pane.scope.nodes.some(n=>n.type?.name==='ReviewOption59'))
  assert.ok(pane.scope.nodes.some(n=>n.type?.name==='AnswerMode55'))
  await pane.scope.nodes.find(n=>n.props['data-action']==='home').props.onClick()
  pane.render()
  assert.ok(!pane.find('at26-tools'))
  await press(pane,'at97-open-tools')
  assert.ok(!pane.scope.nodes.some(n=>n.type?.name==='ReadingMode'))
  const item=dock.scope.nodes.find(n=>n.type?.name==='GroupRows')
  const data={...f.feed,group:[{key:'u:demo',mine:true,text:'测试问题',time:100}]}
  f.slot('conversation.session.header.utilities:local-agent-teams')
  const filled=f.mount(item.type,{...item.props,data})
  const header=filled.scope.nodes.find(n=>n.type==='portal'&&n.props.target==='header')
  assert.equal(header?.children[0]?.type.name,'QuestionFilter142')
  const filter=childView(f,filled,'QuestionFilter142')
  assert.ok(control(filter,'筛选问题'))
  assert.equal(filter.scope.nodes.filter(n=>n.type==='select').length,1)
  assert.ok(filter.scope.text.includes('测试问题'))
})

test('team actions mount on the native bar and header for the same session only',async t=>{
  const f=workspaceFixture(t)
  const root=await f.dock()
  assert.equal(root.find('at9-toggle').props['aria-label'],'团队面板')
  const portals=()=>root.scope.nodes.filter(n=>n.type==='portal')
  f.slot('conversation.session.header.utilities:local-agent-teams',{},'unrelated')
  root.render()
  assert.equal(portals().length,0)
  f.slot('conversation.input.left:local-agent-teams')
  root.render()
  assert.equal(portals().length,1)
  assert.equal(portals()[0].props.target,'bar')
  assert.ok(root.find('at9-toggle'),'blank session keeps its panel control')
  f.slot('conversation.session.header.utilities:local-agent-teams')
  root.render()
  assert.equal(portals().find(n=>n.props.target==='header').label,'团队面板')
  assert.equal(portals().find(n=>n.props.target==='bar').label,'成员')
  assert.equal(root.scope.nodes.filter(n=>n.props['aria-label']==='团队面板').length,1)
  assert.ok(!root.find('at10-path'))
  assert.ok(!root.find('at10-hint'))
  assert.ok(!root.find('at9-count'))
})

test('the same member menu serves an empty draft, existing text and a preselected recipient',async t=>{
  const f=workspaceFixture(t)
  f.slot('conversation.input.left:local-agent-teams')
  const received=[]
  const field={state:{getSnapshot:()=>f.input},focus(){},beginCommand:(claim,span)=>{
    received.push([claim.token,span.start,span.end]);return true
  }}
  f.ctx.conversation.input.for=()=>field
  const root=await f.dock()
  for(const [draft,claimed] of [['',false],['保留文字',false],['@小鲸 保留文字',true]]){
    Object.assign(f.input,{phase:claimed?'claimed':'plain',draft,claim:claimed?{name:'agentteams-lead',token:'@小鲸 '}:undefined})
    root.render()
    await press(root,'at9-mention')
    const picker=childView(f,root,'MemberPicker')
    assert.match(picker.scope.text,/团队成员.*小鲸.*小鱼/)
    assert.equal(f.input.draft,draft)
    control(picker,'小鱼').props.onClick()
    root.render()
    assert.equal(root.find('at9-mention').props['aria-expanded'],false)
  }
  assert.deepEqual(received,[['@小鱼 ',0,0],['@小鱼 ',0,0],['@小鱼 ',0,1]])
})

test('team editor saves roster and leader with no private assistant assignment',async t=>{
  const f=fixture(t),{replies,feed,slot,mount,calls}=f
  const team={kind:'team',id:'a',name:'内容团队',leader:'lead',members:feed.members.map(m=>({id:m.id}))}
  const profiles=[team,...feed.members.map(m=>({...m,kind:'agent',provider:'mock'})),
    {kind:'agent',id:'helper',name:'星云',enabled:true,model:'mini',provider:'ap',avatar:'face-1'},
    {kind:'agent',id:'off',name:'已停用',enabled:false,model:'offline',provider:'mock'}]
  replies.list=()=>({profiles,models:[{model:'local',provider:'mock'}],threads:[]})
  replies.save=({profile})=>Object.assign(team,profile)
  const root=slot('main:local-agent-teams'),view=mount(root.scope.tree.type,root.scope.tree.props)
  const click=async name=>{
    const btn=view.scope.nodes.find(el=>el.type==='button'&&el.label===name)
    assert.ok(btn&&!btn.props.disabled,name)
    await btn.props.onClick();await flush();view.render()
  }
  await flush();view.render()
  await click('我的团队 1');await click('编辑')
  assert.doesNotMatch(view.scope.text,/私聊助手|团队外助手/)
  await click('保存团队')
  const sent=calls.find(c=>c.action==='save').profile
  assert.equal('assistant' in sent,false)
  assert.deepEqual(sent.members.map(m=>m.id),['lead','writer'])
  assert.equal(sent.leader,'lead')
})

for(const op of ['save','remove'])test('agent editor requires a successor before '+op,async t=>{
  const {replies,feed,slot,mount,calls}=fixture(t)
  const team={kind:'team',id:'a',name:'内容团队',revision:3,leader:'lead',members:feed.members.map(m=>({id:m.id}))}
  const profiles=[team,...feed.members.map(m=>({...m,kind:'agent',role:'',provider:'mock',effort:'',policy:'inherit'}))]
  replies.list=()=>({profiles,models:[{model:'local',provider:'mock',efforts:[]}],threads:[]})
  replies[op]=()=>({})
  const root=slot('main:local-agent-teams'),view=mount(root.scope.tree.type,root.scope.tree.props)
  const button=name=>view.scope.nodes.find(el=>el.type==='button'&&el.label===name)
  const click=async name=>{
    const b=button(name)
    assert.ok(b&&!b.props.disabled,name)
    await b.props.onClick();await flush();view.render()
  }
  await flush();view.render()
  await click('编辑')
  if(op==='remove')await click('删除智能体')
  else {
    const label=view.scope.nodes.find(el=>el.type==='label'&&el.label==='启用智能体')
    label.children[0].props.onChange({target:{checked:false}})
    view.render()
  }
  const action=op==='remove'?'确认删除':'保存智能体'
  assert.ok(button(action).props.disabled)
  const picker=view.scope.nodes.find(el=>el.props['aria-label']==='内容团队 的接任者')
  assert.equal(picker.props.value,'')
  picker.props.onChange({target:{value:'writer'}})
  view.render()
  await click(action)
  assert.deepEqual(JSON.parse(JSON.stringify(calls.find(c=>c.action===op).successors)),[{team:'a',revision:3,successor:'writer'}])
})

test('new sessions start through DSH, obsolete creation buttons do not survive in the member menu',async t=>{
  const f=workspaceFixture(t)
  f.feed.group=[{key:'m:1',mine:true,run:'r',anchor:'r:r',version:0,text:'处理任务',kind:'user',time:100}]
  f.feed.projects=[{run:'r',kind:'mention',thread:'p',name:'小鱼',member:'writer',status:'queued',created:100}]
  const card=f.slot('conversation.chat.commandview:agentteams-mention',{node:f.command})
  await flush();card.render()
  const group=childView(f,card,'GroupFeed')
  const menu=childView(f,group,'GroupMenu')
  assert.doesNotMatch(menu.scope.text,/从这条消息新建任务/)
  assert.ok(!f.calls.some(c=>c.action==='createTask'))
})

async function sourceFixture(t,status='done'){
  const f=workspaceFixture(t,'task')
  Object.assign(f.task,{status,code:true})
  Object.assign(f.detail,{status})
  f.detail.stages[0].result='记录测试命令与结果'
  const snapshot={kind:'git',base:'ae081ee',source:'D:/sample/source',state:'ready',revision:'v1',checks:[
    {path:'main.js',ok:true,message:'语法通过'}],conflicts:[],
    files:[{path:'main.js',status:'modified',diff:'-let a=1\n+let a=2\n+<script>untrusted</script>'}]}
  f.replies.sourcePreview=()=>({...snapshot})
  f.replies.sourceApply=()=>Object.assign(snapshot,{state:'applied',revision:'v2'})
  f.replies.sourceRollback=()=>Object.assign(snapshot,{state:'rolledback',revision:'v3'})
  const pane=await f.side()
  const view=childView(f,pane,'WindowContent')
  const source=childView(f,view,'SourceReview')
  return {...f,source,view,snapshot}
}

test('source actions bind preview, explicit apply and explicit rollback to the exact session, run and revision',async t=>{
  const {source,calls,sid,task}=await sourceFixture(t)
  const scope={session:sid,thread:task.thread,run:task.run}
  assert.equal(source.find('at12-apply'),undefined)
  assert.ok(!calls.some(c=>c.action.startsWith('source')))
  await press(source,'at12-preview')
  assert.match(source.scope.text,/HEAD.*ae081ee.*D:\/sample\/source.*修改.*main.js/s)
  assert.match(source.find('at12-diff').label,/<script>untrusted<\/script>/)
  assert.equal(source.scope.nodes.some(n=>n.type==='script'||n.props.dangerouslySetInnerHTML),false)
  assert.match(source.find('at12-checks').label,/语法检查.*语法通过/)
  assert.match(source.scope.text,/自行在副本中运行测试.*成员报告.*记录测试命令与结果/s)
  assert.doesNotMatch(source.scope.text,/测试通过|全部通过/)
  fill(source,'测试记录','本地记录，不上传')
  await press(source,'at12-apply')
  await press(source,'at12-cancel')
  assert.equal(calls.some(c=>c.action==='sourceApply'),false)
  await press(source,'at12-apply')
  await press(source,'at12-confirm')
  assert.match(source.scope.text,/已合入/)
  assert.equal(source.find('at12-rollback').props.disabled,true)
  await press(source,'at12-preview')
  await press(source,'at12-rollback')
  assert.equal(calls.some(c=>c.action==='sourceRollback'),false)
  await press(source,'at12-confirm')
  assert.match(source.scope.text,/已撤销/)
  await press(source,'at12-preview')
  assert.equal(source.find('at12-apply').props.disabled,false)
  assert.deepEqual(calls.filter(c=>c.action.startsWith('source')),[
    {action:'sourcePreview',...scope},{action:'sourceApply',...scope,revision:'v1',confirmed:true},
    {action:'sourcePreview',...scope},{action:'sourceRollback',...scope,revision:'v2',confirmed:true},
    {action:'sourcePreview',...scope}])
  assert.doesNotMatch(JSON.stringify(calls),/本地记录/)
})

test('syntax failures, incomplete diffs, conflicts and stale previews cannot write to source',async t=>{
  const {source,snapshot,calls,replies}=await sourceFixture(t)
  snapshot.kind='copy'
  snapshot.checks=[{path:'main.js',ok:false,message:'第 5 行错误'}]
  await press(source,'at12-preview')
  assert.match(source.scope.text,/受限副本.*第 5 行错误/s)
  assert.equal(source.find('at12-apply').props.disabled,true)
  snapshot.checks=[];snapshot.truncated=true
  await press(source,'at12-preview')
  assert.equal(source.find('at12-apply').props.disabled,true)
  snapshot.truncated=false;snapshot.files[0].conflict='工作区的文件已变化'
  await press(source,'at12-preview')
  assert.match(source.scope.text,/工作区的文件已变化/)
  assert.equal(source.find('at12-apply').props.disabled,true)
  snapshot.state='applied';snapshot.conflicts=['main.js 冲突'];delete snapshot.files[0].conflict
  await press(source,'at12-preview')
  assert.equal(source.find('at12-rollback').props.disabled,true)
  assert.equal(calls.some(c=>['sourceApply','sourceRollback'].includes(c.action)),false)
  snapshot.conflicts=[];snapshot.state='ready'
  await press(source,'at12-preview')
  await press(source,'at12-apply')
  replies.sourceApply=()=>{throw Error('预览已变更')}
  await press(source,'at12-confirm')
  assert.match(source.scope.text,/预览已变更.*重新预览/)
  assert.ok(!source.find('at12-confirm')&&!source.find('at12-apply'))
})

test('ordinary tasks do not expose source controls and unfinished code tasks cannot merge',async t=>{
  const f=workspaceFixture(t,'task'),pane=await f.side()
  const normal=childView(f,pane,'WindowContent')
  assert.equal(normal.scope.nodes.find(n=>n.type?.name==='SourceReview'),undefined)
  const {source}=await sourceFixture(t,'blocked')
  await press(source,'at12-preview')
  assert.match(source.scope.text,/任务完成后才能合入/)
  assert.equal(source.find('at12-apply'),undefined)
})

function graphFixture(t){
  const f=workspaceFixture(t,'task'),{feed,detail}=f
  feed.members.push(...[['buyer','小虾'],['calc','小贝'],['review','小海'],['spare','小蓝'],['away','小红']].map(
    ([id,name])=>({id,name,enabled:id!=='away',model:'local'})))
  const stage=(agent,state,todo,...depends)=>({
    slot:agent+'-执行任务-1',stageSlot:agent+'-执行任务-1',agent,name:feed.members.find(a=>a.id===agent).name,
    state,phase:'执行任务',claimed:true,version:1,round:2,todo,depends:depends.map(d=>d.slot)
  })
  const first=stage('buyer','done','核对台账')
  const worker=stage('writer','running','制作周报',first)
  const peer=stage('calc','pending','计算差额',first)
  const last=stage('review','pending','汇总周报',worker,peer,first)
  Object.assign(worker,{version:2,stageSlot:'writer-执行任务-2',canStop:true,attempt:1,model:'local',provider:'mock'})
  Object.assign(peer,{canAssign:true,candidates:['spare','away']})
  Object.assign(detail,{messages:[],stages:[last,first,worker,peer]})
  detail.collab.limit=3
  f.replies.worker=f.replies.control=f.replies.rework=()=>({})
  const open=async()=>childView(f,await f.side(),'WindowContent')
  const sent=()=>f.calls.filter(r=>['hold','worker','control','rework'].includes(r.action))
  const scope={session:f.sid,id:f.task.thread,thread:f.task.thread,run:f.task.run,windowRevision:4,round:2,revision:7}
  return {...f,first,worker,peer,last,open,sent,scope}
}
const graphNodes=(view,cls)=>view.scope.nodes.filter(n=>n.props.className?.split(' ').includes('at14-'+cls))
const graphNode=(view,s)=>graphNodes(view,'node').find(n=>n.props['data-slot']===s.slot)
const selectStage=(view,s)=>{
  const n=graphNode(view,s)
  assert.ok(n,'missing graph node '+s.slot)
  n.props.onClick();view.render()
}

test('native task graph draws the real DAG, keeps cross-level edges outside nodes and reflows on sidebar resize',async t=>{
  const f=graphFixture(t),{first,worker,peer,last}=f,view=await f.open()
  // Duplicate labels and reversed stage order must not affect stable edges.
  last.after=['不应出现']
  peer.name=worker.name
  view.render()
  assert.deepEqual(graphNodes(view,'node').map(n=>n.props['data-level']),[1,2,2,3])
  const edges=graphNodes(view,'edge')
  assert.ok(edges.every(e=>e.type==='path'&&e.props.d.startsWith('M')&&!e.props.d.includes('NaN')))
  assert.deepEqual(edges.map(e=>[e.props['data-from'],e.props['data-to']]),[
    [first.slot,worker.slot],[first.slot,peer.slot],[worker.slot,last.slot],[peer.slot,last.slot],[first.slot,last.slot]
  ])
  assert.match(edges.at(-1).props.d,/ H.* V.* H/)
  assert.equal(graphNode(view,worker).props.style.top,graphNode(view,peer).props.style.top)
  for(const width of [200,262,780,319]){
    f.graph.resize(width);view.render()
    assert.equal(view.find('at14-lines').props.viewBox.split(' ')[2],String(width))
    const bounds=graphNodes(view,'node').map(n=>{
      const {left,width,top,height}=n.props.style
      return {left:parseFloat(left),right:parseFloat(left)+parseFloat(width),top,bottom:top+height}
    })
    assert.ok(bounds.every(b=>b.left>=0&&b.right<=100))
    for(const [i,a] of bounds.entries())for(const b of bounds.slice(i+1)){
      assert.ok(a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top,'overlapping nodes')
    }
    assert.equal(bounds[1].top===bounds[2].top,width>251)
  }
  await press(view,'at14-expand')
  assert.equal(view.find('at14-graph').props.style.maxHeight,'none')
  selectStage(view,worker)
  assert.equal(graphNodes(view,'edge').filter(e=>e.props.className.includes('active')).length,2)
  assert.equal(graphNode(view,worker).props['aria-expanded'],true)
  assert.match(view.find('at14-inspector').label,/核对台账|小虾/)
  view.scope.nodes.find(n=>n.type==='button'&&n.label===first.name).props.onClick();view.render()
  assert.equal(graphNode(view,first).props['aria-expanded'],true)
  await press(view,'at14-close')
  assert.equal(view.find('at14-inspector'),undefined)
  assert.deepEqual(f.sent(),[])
})

test('native inspector scopes files, timings, tools, previous versions and results to the selected assignment',async t=>{
  const f=graphFixture(t),{detail,worker,task}=f
  const dir='deliverables/12345678/member-2-v2'
  Object.assign(worker,{state:'done',canStop:false,stats:{started:10000,ended:17250,elapsedMs:7250,tokens:742},
    writeScopes:['reports'],conflicts:['小虾 · reports'],outputPath:dir,result:'<script>本版内容</script>',resultTruncated:true})
  const previous={slot:worker.slot,assignmentSlot:worker.slot,phase:'执行任务',agent:'spare',name:'小蓝',round:1,version:1,
    state:'done',stats:{elapsedMs:123},result:'改派前的依据'}
  const call={agent:worker.agent,slot:worker.stageSlot,name:'read',started:11000,ended:11450,state:'done'}
  detail.stageHistory=[previous,{...worker,slot:worker.stageSlot},{...previous,thread:'other',result:'其他线程记录'},
    {...previous,run:'stale',result:'上次执行依据'},
    {slot:'a',agent:'lead',phase:'验收',round:1,name:'小鲸',state:'done',result:'验收要求修改'}]
  detail.tools=[{...call,path:'shared/in.csv'},{...call,name:'edit',path:'reports/out.xlsx'},
    {...call,name:'write',state:'denied',path:'不得展示.txt',arguments:'密钥'},
    {...call,name:'read',path:'../private.txt'},{...call,name:'team_send',state:'running',ended:null},
    {...call,slot:worker.slot,agent:'spare',name:'legacy_tool'},
    {...call,agent:'review',name:'wrong_person'},{...call,slot:'other',name:'wrong_step'},
    {...call,thread:'other',name:'wrong_task'},{...call,run:'earlier',name:'wrong_run'}]
  detail.files=[dir+'/报告.txt',dir+'/data/结果.csv',dir+'0/别人的报告.txt',dir+'/../越界.txt'].map(path=>({path,size:200}))
  detail.files.push({path:dir+'/其他任务文件.txt',size:4,thread:'other'})
  detail.messages.push({kind:'reply',agentId:worker.agent,thread:'other',run:task.run,text:'其他人的机密'})
  const view=await f.open()
  selectStage(view,worker)
  const inspector=view.find('at14-inspector').label
  assert.match(inspector,/第 2 轮.*第 2 版.*尝试 1 次.*mock \/ local.*开始.*结束.*7 秒.*742 Token/s)
  assert.match(view.find('at14-result').label,/<script>本版内容<\/script>.*仅显示部分内容/)
  assert.ok(!view.scope.nodes.some(n=>n.type==='script'||n.props.dangerouslySetInnerHTML))
  assert.match(view.find('at14-tools').label,/read.*450 毫秒.*edit.*write.*已拒绝.*team_send.*调用中/s)
  assert.doesNotMatch(view.find('at14-tools').label,/legacy_tool/)
  assert.match(view.find('at14-scopes').label,/计划写入reports.*读取记录shared\/in.csv.*写入记录reports\/out.xlsx.*范围重叠/s)
  assert.match(view.find('at14-files').label,/报告.txt.*结果.csv/)
  assert.doesNotMatch(view.find('at14-files').label,/别人的报告/)
  assert.match(view.find('at14-history').label,/第 1 轮.*小蓝.*123 毫秒.*改派前的依据.*legacy_tool/s)
  assert.match(view.find('at14-timeline').label,/验收要求修改/)
  assert.doesNotMatch(view.scope.text,/不得展示|密钥|private.txt|wrong_|其他线程记录|上次执行依据|越界|其他任务文件|其他人的机密/)
  selectStage(view,f.peer)
  assert.doesNotMatch(view.find('at14-inspector').label,/改派前的依据|本版内容|in.csv|结果.csv|legacy_tool|742 Token/)
  assert.ok(!f.calls.some(c=>c.action==='download'))
})

test('member help and follow-ups retain actual turns, delivery reasons and participant boundaries',async t=>{
  const f=graphFixture(t),{detail,worker,peer,task}=f
  const outgoing={kind:'peer',run:task.run,round:2,dialogId:'dialog1',agentId:worker.agent,name:worker.name,toId:peer.agent,to:peer.name,
    fromSlot:worker.slot,toSlot:peer.slot,fromVersion:worker.version,toVersion:peer.version}
  const incoming={...outgoing,agentId:peer.agent,name:peer.name,toId:worker.agent,to:worker.name,
    fromSlot:peer.slot,toSlot:worker.slot,fromVersion:peer.version,toVersion:worker.version}
  detail.messages=[
    {...outgoing,turn:1,seq:1,mailId:'q1',intent:'support',text:'请帮忙找差额',delivery:'已答复'},
    {...incoming,turn:1,seq:2,mailId:'q1-reply',replyTo:'q1',intent:'answer',text:'先看二月',delivery:'已送达'},
    {...outgoing,turn:2,seq:3,mailId:'q2',parentMailId:'q1',intent:'followup',text:'哪一行',delivery:'已答复'},
    {...incoming,turn:2,seq:4,mailId:'q2-reply',replyTo:'q2',intent:'answer',text:'第十三行',delivery:'已取消',deliveryReason:'发件人已停止'},
    {...outgoing,turn:1,seq:5,dialogId:'old',fromVersion:1,text:'旧版往来'},
    {...outgoing,turn:1,seq:6,dialogId:'second',fromSlot:'different',text:'另一分工往来'},
    {...outgoing,run:'wrong',text:'上次运行的提问'},
    {...incoming,thread:'other',text:'其他任务的回答'},
    {kind:'user',toId:worker.agent,run:task.run,text:'请加上总计',delivery:'已整合'}
  ]
  const view=await f.open()
  selectStage(view,worker)
  const dialogs=view.find('at14-dialogs').label
  assert.match(dialogs,/求助.*2 轮问答.*第 1 问.*请帮忙找差额.*先看二月.*第 2 问.*追问.*哪一行.*第十三行.*已取消.*发件人已停止/s)
  assert.match(dialogs,/请加上总计/)
  assert.doesNotMatch(dialogs,/旧版往来|另一分工往来/)
  assert.doesNotMatch(view.scope.text,/上次运行的提问|其他任务的回答/)
  selectStage(view,f.first)
  assert.doesNotMatch(view.find('at14-inspector').label,/请帮忙找差额|先看二月|请加上总计/)
})


test('pausing and stopping one worker race safely and preserve the task, revisions and stable slot',async t=>{
  const f=graphFixture(t),{worker,scope,detail}=f,view=await f.open()
  const fields={...scope,slot:worker.slot,agent:worker.agent}
  selectStage(view,worker)
  await press(view,'at14-pause')
  assert.deepEqual(f.sent(),[{action:'hold',...fields,paused:true}])
  worker.held=true;view.render()
  assert.match(view.find('at14-pause').label,/继续此步骤/)
  await press(view,'at14-pause')
  assert.deepEqual(f.sent().at(-1),{action:'hold',...fields,paused:false})
  worker.held=false;view.render()
  await press(view,'at14-stop')
  assert.match(view.find('at14-form').label,/取消.*往来.*文件保留.*其他独立步骤继续/s)
  assert.equal(f.sent().length,2)
  await press(view,'at14-cancel')
  assert.equal(f.sent().length,2)
  await press(view,'at14-stop')
  const confirm=view.find('at14-confirm').props.onClick
  await Promise.all([confirm(),confirm()])
  await flush();view.render()
  assert.equal(f.sent().length,3)
  assert.deepEqual(f.sent().at(-1),{action:'worker',...fields,op:'stop'})
  assert.ok(!f.calls.some(r=>r.action==='stop'||r.action==='resume'))
  detail.collab.revision++
  Object.assign(worker,{state:'stopping',canStop:false})
  view.render()
  assert.match(view.find('at14-inspector').label,/停止中.*正在等待原请求退出/s)
  assert.ok(!view.find('at14-pause')&&!view.find('at14-stop')&&!view.find('at14-retry')&&!view.find('at14-assign'))
  await press(view,'at10-supplement')
  assert.doesNotMatch(control(view,'接收成员').label,/小鱼/)
  Object.assign(worker,{state:'stopped',canRetry:true,canReassign:true,workerCandidates:['spare','away','lead','missing']})
  detail.collab.revision++
  view.render()
  assert.doesNotMatch(control(view,'接收成员').label,/小鱼/)
  await press(view,'at14-retry')
  assert.match(view.find('at14-form').label,/重复写入/)
  await press(view,'at14-confirm')
  assert.deepEqual(f.sent().at(-1),{action:'worker',...fields,revision:9,op:'retry'})
  await press(view,'at14-assign')
  assert.match(control(view,'接手成员').label,/小蓝/)
  assert.doesNotMatch(control(view,'接手成员').label,/小鱼|小红|小鲸|missing/)
  fill(view,'接手成员','away')
  assert.equal(view.find('at14-confirm').props.disabled,true)
  fill(view,'接手成员','spare')
  await press(view,'at14-confirm')
  assert.deepEqual(f.sent().at(-1),{action:'worker',...fields,revision:9,op:'assign',target:'spare'})
  assert.equal(f.sent().length,5)
})

test('pending steps use the assignment controls, scope changes and claims without restarting a worker',async t=>{
  const f=graphFixture(t),{peer,scope}=f,view=await f.open()
  const base={action:'control',...scope,slot:peer.slot,agent:peer.agent}
  selectStage(view,peer)
  assert.ok(!view.find('at14-stop')&&!view.find('at14-retry'))
  await press(view,'at14-assign')
  assert.equal(view.find('at14-confirm').props.disabled,true)
  fill(view,'接手成员','spare')
  await press(view,'at14-confirm')
  assert.deepEqual(f.sent().at(-1),{...base,op:'assign',target:'spare'})
  await press(view,'at14-edit-scope')
  fill(view,'写入范围',' docs/a.md\n\n docs/b.md ')
  await press(view,'at14-confirm')
  assert.deepEqual(f.sent().at(-1),{...base,op:'scopes',writeScopes:['docs/a.md','docs/b.md']})
  peer.claimed=false;view.render()
  assert.equal(view.find('at14-assign'),undefined)
  assert.equal(view.find('at14-pause'),undefined)
  await press(view,'at14-claim')
  fill(view,'接手成员','spare')
  await press(view,'at14-confirm')
  assert.deepEqual(f.sent().at(-1),{...base,op:'claim',target:'spare'})
  assert.equal(f.sent().length,3)
})

test('a local rework previews exactly the selected branch and submits its reason only after confirmation',async t=>{
  const f=graphFixture(t),{task,detail,worker,scope}=f
  Object.assign(task,{status:'done',code:true});detail.status='done'
  Object.assign(detail.collab,{canPause:false,canRework:true})
  for(const s of detail.stages)Object.assign(s,{state:'done',canAssign:false,canStop:false})
  const view=await f.open()
  selectStage(view,worker)
  await press(view,'at14-rework')
  assert.match(view.find('at14-form').label,/小鱼、小海.*重新验收.*撤销合入/s)
  assert.doesNotMatch(view.find('at14-form').label,/小虾|小贝/)
  fill(view,'返工要求','   ')
  assert.equal(view.find('at14-confirm').props.disabled,true)
  fill(view,'返工要求','  修正二月统计  ')
  assert.equal(f.sent().length,0)
  await press(view,'at14-confirm')
  assert.deepEqual(f.sent(),[{action:'rework',...scope,slot:worker.slot,agent:worker.agent,text:'修正二月统计'}])
  worker.archived=true;view.render()
  assert.ok(!view.find('at14-rework'))
  assert.match(view.find('at14-inspector').label,/前一轮的交付/)
  selectStage(view,f.first)
  await press(view,'at14-rework')
  assert.match(view.find('at14-form').label,/小虾、小贝、小海/)
  assert.doesNotMatch(view.find('at14-form').label,/小鱼/)
})

test('stale controls cannot follow a revision, candidate, round, archive or task change',async t=>{
  const f=graphFixture(t),{worker,detail,task,peer}=f,view=await f.open()
  selectStage(view,worker)
  for(const change of [
    ()=>detail.collab.revision++,
    ()=>detail.collab.round++,
    ()=>task.windowRevision++,
    ()=>worker.stageSlot+='-replaced',
    ()=>worker.agent='spare',
  ]){
    await press(view,'at14-stop')
    const click=view.find('at14-confirm').props.onClick
    change();view.render()
    assert.match(view.find('at14-form').label,/已变化/)
    assert.ok(!view.find('at14-confirm'))
    await click()
    await press(view,'at14-cancel')
  }
  selectStage(view,peer)
  await press(view,'at14-assign')
  fill(view,'接手成员','spare')
  const old=view.find('at14-confirm').props.onClick
  peer.candidates=[];view.render()
  assert.ok(!view.find('at14-confirm'))
  await old()
  task.archived=true;view.render()
  assert.equal(view.find('at14-actions'),undefined)
  selectStage(view,worker)
  assert.equal(view.find('at14-stop'),undefined)
  task.archived=false;view.render()
  await press(view,'at14-stop')
  const oldRun=view.find('at14-confirm').props.onClick
  task.run=detail.run='new-run';view.render()
  assert.equal(view.find('at14-inspector'),undefined)
  await oldRun()
  assert.deepEqual(f.sent(),[])
})

test('legacy slots resolve unambiguous labels, avoid cycles and only show timed, attributable audit tool names',async t=>{
  const f=graphFixture(t),{detail,first,worker,peer}=f
  delete worker.depends;worker.after=[first.name]
  worker.stats={started:2000,elapsedMs:500}
  const audit={ts:2100,actor:worker.name,action:'调用工具',detail:'read secret value',thread:f.task.thread}
  detail.audit=[audit,{...audit,actor:worker.agent,ts:2150,action:'工具完成',detail:'read'},
    {...audit,actor:'unrelated',detail:'other_person'},{...audit,ts:1900,detail:'too_early'},
    {...audit,thread:'other',detail:'other_task'},{...audit,run:'different',detail:'other_run'},
    {...audit,ts:2700,detail:'too_late'},{...audit,action:'审批通过',detail:'private_note'}]
  const view=await f.open()
  assert.ok(graphNodes(view,'edge').some(e=>e.props['data-from']===first.slot&&e.props['data-to']===worker.slot))
  selectStage(view,worker)
  assert.match(view.find('at14-tools').label,/read.*已调用.*read.*已完成.*审计/s)
  assert.doesNotMatch(view.scope.text,/secret|other_person|too_early|too_late|private_note|other_task|other_run/)
  peer.name=first.name
  first.depends=[peer.slot]
  view.render()
  assert.match(view.scope.text,/依赖无法核对/)
  assert.ok(graphNodes(view,'edge').every(e=>e.props['data-to']!==worker.slot))
  assert.deepEqual(f.sent(),[])
})


test('member checks use the current team root and require confirmation in the panel',async t=>{
  const f=workspaceFixture(t)
  f.feed.health=f.feed.members.map(a=>({id:a.id,state:'空闲',result:'未检测'}))
  f.replies.checkMembers=()=>({members:[]})
  const pane=await f.side()
  await press(pane,'at17-probe')
  assert.ok(!f.calls.some(c=>c.action==='checkMembers'))
  await press(pane,'at17-test')
  assert.deepEqual(f.calls.find(c=>c.action==='checkMembers'),{action:'checkMembers',session:f.sid,bindingId:'bind1',confirmed:true})
})
test('retired code-task draft cannot request verification or copy the current prompt',async t=>{
  const f=workspaceFixture(t)
  f.input.draft='私密草稿'
  const pane=await f.side({compose:true,code:true})
  assert.ok(!pane.find('at12-code')&&!pane.find('at17-auto'))
  assert.doesNotMatch(pane.scope.text,/私密草稿|自动构建与测试/)
  assert.ok(!f.calls.some(c=>c.action==='createTask'))
})

test('manual validation sends only a scoped ticket on confirmation, then requires a current verified revision',async t=>{
  const f=await sourceFixture(t)
  const {source,snapshot,task,detail}=f
  snapshot.verify={commands:['node --test'],ticket:'ticket'}
  detail.collab.canRework=true
  f.replies.sourceVerify=()=>({checkId:123,run:task.run})
  await press(source,'at12-preview')
  await press(source,'at17-verify')
  assert.equal(f.calls.some(c=>c.action==='sourceVerify'),false)
  await press(source,'at17-confirm')
  assert.deepEqual(f.calls.find(c=>c.action==='sourceVerify'),{
    action:'sourceVerify',session:f.sid,thread:task.thread,run:task.run,confirmed:true,windowRevision:4,
    ticket:'ticket',revision:'v1',mode:'once'})
  assert.equal(source.find('at12-apply').props.disabled,true)
  task.validation={id:123,current:true,revision:'v1',state:'running',summary:'正在运行'}
  source.render()
  assert.ok(source.find('at17-cancel'))
  assert.equal(source.find('at12-apply').props.disabled,true)
  task.validation.state='failed'
  source.render()
  assert.equal(source.find('at12-apply').props.disabled,true)
  task.validation.state='passed'
  source.render()
  assert.equal(source.find('at12-apply').props.disabled,false)
  task.validation.revision='v2'
  source.render()
  assert.equal(source.find('at12-apply').props.disabled,true)
})

test('team pane prioritizes its call tree and fixed members, with settings and workspace management under tools',async t=>{
  const f=workspaceFixture(t)
  const panels=[]
  f.ctx.layout.selectPanel=name=>panels.push(name)
  Object.assign(f.feed,{group:[],groupDelegate:true})
  for(let i=0;i<5;i++)f.feed.members.push({id:'m'+i,name:'成员'+i,model:'local',enabled:true,state:i===4?'running':'idle'})
  const view=await f.side()
  const nodes=view.scope.nodes
  assert.ok(nodes.findIndex(n=>n.type?.name==='CallTree')>=0)
  assert.ok(nodes.findIndex(n=>n.type?.name==='CallTree')<nodes.indexOf(view.find('at26-members')))
  assert.ok(!nodes.some(n=>n.type?.name==='WorkflowPanel'),'plans have no second panel below members')
  assert.match(view.find('at26-headline').label,/内容团队.*north · 团队会话$/)
  assert.match(view.find('at26-members').label,/固定成员7.*小鲸.*成员4/s)
  assert.doesNotMatch(view.scope.text,/成员3|插件负责提供能力|高级工作台|工作区管理|团队设置/)
  assert.equal(view.find('at10-assistant'),undefined)
  assert.doesNotMatch(view.scope.text,/私聊助手|转为任务/)
  await press(view,'at26-allMembers')
  assert.match(view.scope.text,/成员3/)
  assert.ok(!view.find('at26-tools'))
  await press(view,'at97-open-tools')
  assert.ok(!view.find('at26-settings')&&!view.find('at10-manageWorkspaces')&&!view.find('at26-refresh'))
  assert.deepEqual(panels,[])
  assert.ok(view.find('at26-tools'))
})

test('panel folds are independent, scoped and persistent, with temporary reveal for explicit task navigation',async t=>{
  const saved=new Map()
  const f=workspaceFixture(t,'team',{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)})
  Object.assign(f.feed,{group:[],groupDelegate:true,health:[],callChains:[]})
  let pane=await f.side()
  const calls=(owner=pane)=>{
    const el=owner.scope.nodes.find(n=>n.type?.name==='CallTree')
    const tree=f.mount(el.type,{...el.props,overviewOnly:false})
    tree.render()
    return tree
  }
  const foldCalls=async()=>{await press(calls(),'at26-fold');pane.render()}
  assert.equal(calls().find('at26-fold').props['aria-expanded'],true)
  assert.equal(pane.find('at26-fold').props['aria-expanded'],true)
  await press(pane,'at17-probe')
  assert.ok(pane.find('at17-test'))
  await press(pane,'at26-fold')
  assert.ok(!pane.find('at17-test')&&!pane.find('at17-probe')&&!control(pane,'点名 小鱼'))
  assert.equal(calls().find('at19-chains').props.hidden,false)
  await foldCalls()
  assert.equal(saved.size,2)
  f.feed.projects.push({run:'r',name:'小鱼',member:'writer',status:'running',title:'核对简报'})
  f.feed.callChains.push({key:'r:r',created:1,nodes:[{run:'r',via:'mention'}]})
  pane.render()
  assert.equal(calls().find('at19-chains').props.hidden,true)
  assert.match(calls().find('at26-fold').label,/任务进度1.*1 条进行中/)
  f.feed.projects[0].status='approval'
  pane=await f.side()
  assert.match(calls().find('at26-fold').label,/1 条待审批/)
  assert.equal(pane.find('at26-fold').props['aria-expanded'],false)
  pane=await f.side({run:'r'})
  assert.equal(calls().find('at19-chains').props.hidden,false)
  assert.ok(calls().find('at19-info'))
  assert.equal(pane.find('at26-members'),undefined)
  pane=await f.side()
  assert.equal(pane.find('at26-fold').props['aria-expanded'],false)
  assert.equal(calls().find('at19-chains').props.hidden,true)
  const storage={getItem:k=>saved.get(k)}
  const other=workspaceFixture(t,'team',storage)
  Object.assign(other.feed,{group:[],bindingId:'different-binding'})
  const otherPane=await other.side()
  assert.equal(otherPane.find('at26-fold').props['aria-expanded'],true)
  assert.equal(calls(otherPane).find('at19-chains').props.hidden,false)
  await press(pane,'at26-fold')
  assert.ok(control(pane,'点名 小鱼')&&!pane.find('at17-test'))
  assert.equal(saved.size,1)
  assert.equal(calls().find('at19-chains').props.hidden,true)
  await foldCalls()
  assert.equal(saved.size,0)
})

test('collapsing team members works in a task pane without browser storage',async t=>{
  const f=workspaceFixture(t,'task'),pane=await f.side()
  assert.match(pane.find('at26-fold').label,/团队成员2/)
  await press(pane,'at26-fold')
  assert.ok(!pane.find('at9-person'))
  await press(pane,'at26-fold')
  assert.ok(pane.find('at9-person'))
})

test('the sidebar separates live activity from health checks and keeps the question above branch controls',async t=>{
  const f=workspaceFixture(t)
  Object.assign(f.feed,{workspaceName:f.feed.name,groupDelegate:true,group:[{key:'u:1',mine:true,text:'帮我核对数字'}],
    health:[{id:'lead',leader:true,state:'空闲',result:'未检测'},{id:'writer',state:'执行中',result:'未检测'}],
    projects:[{member:'writer',name:'小鱼',run:'r',status:'running',sessionId:'member-r',title:'核对简报'}],
    callChains:[{key:'u:1',source:'u:1',captain:true,created:1,nodes:[{run:'r',via:'dispatch'}]}],
    workControls:[{anchor:'u:1',allRuns:['r'],released:[],version:2}]})
  const pane=await f.side()
  assert.equal(pane.find('at26-headline').label,'内容团队团队会话')
  assert.deepEqual(pane.scope.nodes.filter(n=>n.props.className==='at26-presence').map(n=>n.label),['空闲','执行中'])
  assert.equal(pane.find('at17-member').props.title,'local · 未检测')
  assert.ok(control(pane,'点名 小鱼'))
  const tree=taskProgress(f,pane)
  const rows=tree.scope.nodes
  const diagram=rows.findIndex(n=>n.type?.name==='WorkflowGraph'&&n.props.mode==='dispatch')
  assert.ok(diagram>=0)
  assert.ok(!rows.some(n=>n.type?.name==='WorkControls'))
  await press(tree,'at19-root')
  assert.ok(!tree.scope.nodes.some(n=>['WorkflowGraph','WorkControls'].includes(n.type?.name)))
  assert.match(tree.scope.text,/帮我核对数字/)
})

test('unresolved work and validation stay visible in groups, with successful results and archives separately accessible',async t=>{
  const f=workspaceFixture(t)
  Object.assign(f.feed,{group:[],groupDelegate:true})
  f.feed.tasks=[{...f.task,title:'排队任务',queued:true},
    {...f.task,thread:'two',title:'需验证',status:'done',validation:{current:true,state:'failed'}},
    {...f.task,thread:'three',title:'已完成的文档',status:'done'},
    {...f.task,thread:'four',title:'归档资料',archived:true,status:'done'}]
  const view=await f.side()
  assert.match(view.scope.text,/排队任务.*验证失败.*需验证/s)
  assert.doesNotMatch(view.scope.text,/已完成的文档|归档资料/)
  await press(view,'at26-completed')
  assert.match(view.scope.text,/已完成的文档/)
  await press(view,'at10-history')
  assert.match(view.scope.text,/归档资料/)
})

test('task pane preserves historical list and team routes without a creation or workbench shortcut',async t=>{
  const f=workspaceFixture(t,'task')
  const view=await f.side()
  assert.ok(view.find('at10-back'))
  assert.equal(view.find('at10-full'),undefined)
  await press(view,'at97-open-tools')
  assert.equal(view.find('at10-assistant'),undefined)
  assert.ok(view.find('at10-team'))
  for(const name of ['at10-new','at10-full'])assert.equal(view.find(name),undefined)
  assert.equal(view.find('at10-manageWorkspaces'),undefined)
  view.scope.tree.props.onKeyDown({key:'Escape',preventDefault(){},stopPropagation(){}})
  view.render()
  assert.equal(view.find('at26-tools'),undefined)
})

async function warnedWorker(t){
  const f=workspaceFixture(t),{feed}=f
  const extension={session:f.sid,bindingId:feed.bindingId,team:feed.team,run:'r',request:'rpc',revision:2}
  const monitor={level:'warning',title:'即将达到时限',advice:'已达到当前时限的 90%',deadlineAt:Date.now()+90000,extension}
  const p={run:'r',thread:'p',anchor:'r:r',kind:'mention',member:'writer',name:'小鱼',status:'running',
    receipt:{accepted:true,acceptedAt:103,state:'accepted',label:'已接单',request:'rpc'},
    execution:{run:'r',task:'检查报告',monitor}}
  feed.projects=[p]
  feed.group=[{key:'m:1',run:p.run,kind:'user',mine:true,text:'检查报告',time:101,anchor:p.anchor}]
  const card=f.slot('conversation.chat.commandview:agentteams-mention',{node:f.command})
  await flush();card.render()
  const log=childView(f,childView(f,card,'GroupFeed'),'WorkerLog')
  const controls=()=>childView(f,log,'DeadlineControl')
  const buttons=view=>view.scope.nodes.filter(n=>n.props['data-extend-minutes'])
  const sent=()=>f.calls.filter(c=>c.action==='groupExtendDeadline')
  return {f,p,monitor,extension,log,controls,buttons,sent}
}

test('a native warning offers extension without opening the log and submits the exact request only once',async t=>{
  const {f,log,monitor,extension,controls,buttons,sent}=await warnedWorker(t)
  assert.equal(log.find('at55-toggle').props['aria-expanded'],false)
  assert.match(log.scope.text,/即将达到时限.*90%/)
  const view=controls(),reply=Promise.withResolvers()
  assert.deepEqual(buttons(view).map(n=>n.props['data-extend-minutes']),[15,30,60])
  f.replies.groupExtendDeadline=()=>reply.promise
  const click=buttons(view)[1].props.onClick
  const pending=Promise.all([click(),click()])
  view.render()
  assert.ok(buttons(view).every(n=>n.props.disabled))
  assert.deepEqual(sent(),[{action:'groupExtendDeadline',...extension,minutes:30}])
  reply.resolve({deadlineAt:monitor.deadlineAt+1800000,revision:3,minutes:30})
  await pending;await flush();view.render()
  assert.match(view.scope.text,/已延长\s*30\s*分钟/)
  assert.equal(sent().length,1)
  assert.equal(f.remote.length,0)
})

test('extension reports stale requests and disappears when the log no longer represents a live attempt',async t=>{
  const {f,p,log,monitor,controls,buttons,sent}=await warnedWorker(t)
  const offered=()=>{
    log.render()
    return log.scope.nodes.some(n=>n.type?.name==='DeadlineControl')&&buttons(controls()).length>0
  }
  monitor.level='info'
  assert.equal(offered(),false)
  await press(log,'at55-toggle')
  assert.equal(offered(),true)
  const view=controls()
  f.replies.groupExtendDeadline=()=>{throw Error('执行请求已经变化')}
  await buttons(view)[0].props.onClick()
  await flush();view.render()
  assert.match(view.scope.nodes.find(n=>n.props.role==='alert').label,/执行请求已经变化/)
  assert.doesNotMatch(view.scope.text,/已延长/)
  const stale=buttons(view)[2].props.onClick
  monitor.extension={...monitor.extension,request:'next',revision:0}
  await stale()
  assert.equal(sent().length,1,'a stale click must not extend a new request on the same run')
  f.feed.canPost=false
  assert.equal(offered(),false)
  f.feed.canPost=true
  p.status='done'
  assert.equal(offered(),false)
  p.status='running'
  delete monitor.extension
  assert.equal(offered(),false)
  assert.equal(sent().length,1)
})

test('native receipts require the exact delivery and direct mentions show the full reply with its original-session link',async t=>{
  const f=workspaceFixture(t),{feed}=f
  const anchor='r:r'
  const p={run:'r',thread:'p',kind:'mention',member:'writer',name:'小鱼',sessionId:'side-r',status:'running',
    receipt:{accepted:false,acceptedAt:null,state:'sending',label:'已发送'}}
  const input={key:'m:1',run:'r',kind:'user',mine:true,text:'写作',time:101,anchor}
  const reply={key:'m:2',run:'r',kind:'reply',agent:'writer',name:'小鱼',text:'完整 **交付**',time:105,anchor,
    media:[{name:'成品.md',index:0,bytes:8}]}
  feed.projects=[p]
  feed.group=[input]
  const card=f.slot('conversation.chat.commandview:agentteams-mention',{node:f.command})
  await flush();card.render()
  const group=childView(f,card,'GroupFeed')
  assert.match(group.scope.text,/已发送/)
  const noSuccess=()=>assert.doesNotMatch(group.render(),/收到委派|已执行完毕|查看结果/)
  noSuccess()
  p.receipt={accepted:true,state:'accepted',label:'已接单'}
  noSuccess()
  p.receipt.acceptedAt=103
  p.progress=[{text:'旧进展'},{text:'新进展'}]
  assert.match(group.render(),/收到委派，正在执行。.*新进展/)
  assert.doesNotMatch(group.scope.text,/旧进展|已执行完毕/)
  assert.equal(group.find('at37-accepted').children[0].props.title,'@小鱼')
  feed.group.push(reply)
  for(const [status,state,label] of [['approval','approval','待确认交付'],['blocked','failed','调用失败'],
    ['cancelled','stopped','已取消'],['queued','queued','排队中'],['rejected','rejected','审批已拒绝']]){
    Object.assign(p,{status,receipt:{accepted:true,acceptedAt:103,state,label,replySeq:2}})
    noSuccess()
    assert.ok(group.scope.text.includes(label))
    if(status==='approval'){
      await press(group,'at18-execution')
      const body=await mainAction143(f)
      assert.equal(body.scope.nodes.find(n=>n.type?.name==='TaskView').props.project.run,'r')
      assert.equal(f.navigation.length,0)
      assert.equal(f.opens.length,0)
    }
  }
  Object.assign(p,{status:'done',receipt:{accepted:true,acceptedAt:null,state:'done',replySeq:2}})
  noSuccess()
  p.receipt.acceptedAt=103
  p.receipt.replySeq=22
  noSuccess()
  p.receipt.replySeq=2
  reply.agent='lead'
  noSuccess()
  reply.agent='writer'
  assert.match(group.render(),/收到委派，正在执行。.*已执行完毕。/)
  assert.doesNotMatch(group.scope.text,/新进展|旧进展|已交付/)
  assert.equal(group.find('at37-result'),undefined)
  assert.equal(group.find('at9-answer').children[0].props.text,reply.text)
  assert.doesNotMatch(group.scope.text,/查看结果|查看回复/)
  input.mine=false
  input.agent='lead'
  group.render()
  const detail=group.find('at37-result')
  assert.equal(detail.type,'details')
  assert.ok(!detail.props.open)
  assert.equal(detail.children[0].label,'查看结果')
  assert.equal(detail.children[1].children[0].props.text,reply.text)
  input.mine=true
  delete input.agent
  group.render()
  assert.equal(group.scope.nodes.find(n=>n.type?.name==='DeliveryFiles').props.item.key,'m:2')
  const menu=group.scope.nodes.find(n=>n.type?.name==='GroupMenu'&&n.props.item.key==='m:2')
  assert.equal(menu.props.item.text,reply.text)
  await press(group,'at37-original')
  assertMemberTab(f,'side-r')
  reply.deleted=true
  noSuccess()
  assert.match(group.scope.text,/此消息已移除/)
  assert.equal(group.find('at37-result'),undefined)
})

test('a leader assignment renders isolated Markdown while the target, menu and attachments keep the raw message',async t=>{
  const f=workspaceFixture(t),{feed}=f,anchor='r:r'
  const text=['## 导出核对','- **仅查订单**','- @小猫 是示例','',
    '| 范围 | 结果 |','| --- | --- |','| 跨页 | 齐全 |','','~~~sql','SELECT 1','~~~',
    '![图片](https://example.invalid/a)','![示例][img]','[img]: https://example.invalid/b','<button>提交</button>'].join('\n')
  const order={key:'m:1',agent:'lead',name:'小鲸',run:'r',anchor,kind:'user',text,time:101,media:[{name:'任务.md'}]}
  feed.projects=[{anchor,run:'r',thread:'p',kind:'mention',member:'writer',name:'小鱼',sessionId:'side-r',status:'running'}]
  feed.group=[order]
  const card=f.slot('conversation.chat.commandview:agentteams-mention',{node:f.command})
  await flush();card.render()
  const group=childView(f,card,'GroupFeed')
  const [tag,body,files]=group.find('at18-order').children
  assert.equal(tag.label,'@小鱼')
  assert.equal(files.label,'任务.md')
  const [provider]=body.children
  assert.equal(provider.type,'native-delegate')
  const [markdown]=provider.children
  assert.equal(markdown.type,'native-markdown')
  assert.equal(markdown.props.text,text.replaceAll('![','!\u200b['))
  assert.equal(markdown.props.labels.code.copyLabel,'复制')
  const menu=group.scope.nodes.find(n=>n.type?.name==='GroupMenu'&&n.props.item.key===order.key)
  assert.equal(menu.props.item.text,text)
  assert.equal(feed.group[0].text,text)
  await press(group,'at18-tag')
  assertMemberTab(f,'side-r')
  assert.equal(f.remote.length,0)
})

test('native parallel assignments, nested handoffs and leader replies stay bound to their own run and anchor',async t=>{
  const f=workspaceFixture(t),{feed}=f
  const anchor='r:r'
  feed.members.push({id:'art',name:'小猫',enabled:true,model:'local'},{id:'edit',name:'小鸟',enabled:true,model:'local'})
  const worker=(run,member,name,acceptedAt,replySeq,extra)=>({anchor,run,member,name,sessionId:'side-'+run,
    thread:run==='r'?'p':'p'+run,kind:'mention',status:'done',receipt:{accepted:true,acceptedAt,state:'done',replySeq},...extra})
  feed.projects=[worker('r','writer','小鱼',102,8,{plan:anchor,stage:1}),
    worker('b','art','小猫',101,4,{plan:anchor,stage:1}),
    worker('c','edit','小鸟',104,6,{parent:'r',sender:'writer',kind:'group'}),
    worker('d','lead','小鲸',109,10,{plan:anchor,stage:2}),
    worker('e','art','小猫',101,11,{anchor:'r:e'})]
  feed.group=[{key:'m:1',mine:true,run:'r',anchor,kind:'user',text:'@小鱼 @小猫 核对，然后 @小鲸 汇总',time:100},
    {key:'m:3',agent:'writer',name:'小鱼',run:'c',anchor,kind:'user',text:'核对来源',time:103},
    ...feed.projects.map(p=>({key:'m:'+p.receipt.replySeq,agent:p.member,name:p.name,run:p.run,anchor:p.anchor,
      kind:'reply',text:'完整回复 '+p.run,time:100+p.receipt.replySeq}))]
  const card=f.slot('conversation.chat.commandview:agentteams-mention',{node:f.command})
  await flush();card.render()
  const group=childView(f,card,'GroupFeed')
  assert.equal(group.scope.text.match(/收到委派，正在执行。/g)?.length,3)
  assert.equal(group.scope.text.match(/已执行完毕。/g)?.length,3)
  const byClass=name=>group.scope.nodes.filter(n=>n.props.className?.split(' ').includes(name))
  assert.deepEqual(byClass('at37-accepted').map(n=>n.children[0].props.title),['@小猫','@小鱼','@小鸟'])
  assert.deepEqual(byClass('at37-result').map(n=>n.children[1].children[0].props.text),['完整回复 b','完整回复 c','完整回复 r'])
  assert.equal(group.find('at18-tag').label,'@小鸟')
  await press(group,'at18-tag')
  assertMemberTab(f,'side-c')
  const answers=byClass('at9-answer')
  assert.equal(answers.length,4)
  assert.equal(answers.at(-1).children[0].props.text,'完整回复 d')
  assert.equal(byClass('at18-result').at(-1).children[1].children[1],answers.at(-1))
})

test('workflow timeline is opt-in, follows run identity and returns to the original node without posting',async t=>{
  const f=workspaceFixture(t)
  const tasks=[{id:'A',run:'parent',member:'writer',status:'running',after:[],task:'核对订单'},
    {id:'B',member:'writer',status:'queued',after:['A'],task:'复核',reason:'等待前置步骤 A'}]
  const data={group:[],workflows:[{id:'plan',anchor:'w:1',state:'active',version:1,goal:'核对库存',draft:[],tasks}],
    projects:[{...tasks[0],workflow:'plan',node:'A',name:'甲',execution:{task:'核对订单',waiting:true,waitingFor:['child']}},
      {run:'child',parent:'parent',member:'writer',name:'甲',status:'running',execution:{task:'明细表',waiting:true,label:'等待文件'}}],
    callChains:[{key:'w:1',source:'w:1',nodes:[{run:'parent'},{run:'child',parent:'parent'}]}]}
  Object.assign(f.feed,data)
  const pane=await f.side(),home=childView(f,pane,'CallTree')
  assert.equal(home.find('at40-view'),undefined)
  const tree=taskProgress(f,pane)
  assert.equal(tree.scope.nodes.some(n=>n.type?.name==='Swimlanes40'),false)
  const count=f.calls.length
  tree.scope.nodes.find(n=>n.props['data-progress-view']==='timeline').props.onClick()
  tree.render()
  assert.equal(tree.scope.nodes.some(n=>n.type?.name==='WorkflowPanel'),false)
  const timeline=childView(f,tree,'Swimlanes40')
  assert.equal(timeline.scope.nodes.filter(n=>n.props['data-timeline-run']).length,3)
  assert.match(timeline.scope.text,/等待回复.*副本.*等待文件.*等待前置/)
  const select=run=>{timeline.scope.nodes.find(n=>n.props['data-timeline-run']===run).props.onClick();timeline.render()}
  select('child')
  assert.match(childView(f,timeline,'LaneDetail40').scope.text,/明细表.*上级分工/)
  select('parent')
  const detail=childView(f,timeline,'LaneDetail40')
  assert.match(detail.scope.text,/等待 1 项子任务回复/)
  detail.scope.nodes.find(n=>n.label==='在流程图中查看').props.onClick()
  tree.render()
  assert.equal(tree.scope.nodes.find(n=>n.type?.name==='WorkflowPanel').props.selectedRun,'parent')
  assert.equal(f.calls.length,count)
})

test('overview only includes running plans, progress keeps actionable work and isolates closed tasks',async t=>{
  const f=workspaceFixture(t)
  const plan=(id,status,more={})=>({id,anchor:'w:'+id,state:'active',version:1,goal:'计划-'+id,draft:[],
    tasks:[{id:'x',task:'核对',member:'writer',status,run:id,after:[]}],...more})
  Object.assign(f.feed,{group:[],dispatchPolicy:{progress:'plan',version:'v1'},workflows:[
    plan('执行','running'),plan('审批','approval'),plan('暂停','running',{held:'已暂停'}),
    plan('待验收','done',{state:'done',focus:{following:true,ready:true}}),
    plan('结束','done',{state:'done'}),plan('失败','failed'),plan('停止','running',{held:'本次工作已停止'})],
    archivedPlans:[plan('撤销','pending',{archived:true})]})
  const pane=await f.side(),home=childView(f,pane,'CallTree')
  assert.match(home.scope.text,/正在运行的计划1.*计划-执行/)
  assert.doesNotMatch(home.scope.text,/历史任务|计划-(审批|暂停|待验收|结束|失败|停止|撤销)/)
  assert.equal(home.scope.nodes.some(n=>n.type?.name==='SessionProgress97'),false)
  await press(home,'at26-fold')
  pane.render()
  assert.equal(childView(f,pane,'CallTree').find('at19-chains').props.hidden,true)
  const tree=taskProgress(f,pane)
  assert.equal(tree.find('at26-sectionHead'),undefined)
  assert.equal(tree.find('at19-chains').props.hidden,false)
  assert.equal(tree.find('at19-active').label,'正在执行的任务4')
  assert.equal(tree.find('at19-history').label,'历史任务4')
  assert.equal(tree.find('at19-history').props['aria-expanded'],false)
  assert.match(tree.scope.text,/计划-待验收/)
  assert.doesNotMatch(tree.scope.text,/计划-结束/)
  await press(tree,'at19-history')
  for(const name of ['结束','失败','停止','撤销'])assert.ok(tree.find('at19-history-list').label.includes('计划-'+name))
  await press(tree,'at19-active')
  assert.equal(tree.find('at19-live-list').props.hidden,true)
  assert.ok(tree.find('at19-history-list'))
  await press(tree,'at19-history')
  assert.equal(tree.find('at19-history-list'),undefined)
  pane.scope.nodes.find(n=>n.props['data-action']==='home').props.onClick()
  pane.render()
  assert.equal(childView(f,pane,'CallTree').find('at26-fold').props['aria-expanded'],false)
})

test('a blank team with a policy and unsent text keeps the composer free of plan controls',async t=>{
  const f=workspaceFixture(t)
  f.input.draft='还没有发送'
  Object.assign(f.feed,{group:[],workflows:[],groupDelegate:true,dispatchPolicy:{mode:'direct',autoPlan:true,version:'1.0.0'}})
  const actions=await dockActions143(f)
  assert.equal(actions.scope.tree,null)
  const command=f.ctx.commandUi['team-plan']
  assert.ok(!command.available(f.sessionContext))
  assert.ok(!command.available({sessionId:'other'}))
  command.ui.run(f.sessionContext);actions.render()
  assert.equal(actions.scope.tree,null)
  assert.equal(f.input.draft,'还没有发送')
  assert.equal(f.calls.filter(p=>p.action==='groupWorkflow').length,0)
})

test('a real pending approval survives an empty transcript and deferral does not reveal plan controls',async t=>{
  const f=workspaceFixture(t)
  Object.assign(f.feed,{group:[],workflows:[],groupDelegate:true,dispatchPolicy:{mode:'direct',autoPlan:true,version:'1.0.0'},
    dispatchAlerts:[{tool:'group_plan',ts:Date.now(),reason:'缺少授权'}]})
  const actions=await dockActions143(f)
  await press(childView(f,actions,'DispatchDialog'),'at143-later')
  actions.render()
  assert.ok(actions.find('at143-reopen'))
  assert.ok(!actions.scope.nodes.some(n=>['SessionProgress97','PlanMenu143'].includes(n.type?.name)))
  assert.doesNotMatch(actions.scope.text,/新建计划/)
})

test('large histories stay unmounted and paginate without changing task or session policies',async t=>{
  const f=workspaceFixture(t),group=[]
  for(let i=1;i<=2000;i++)group.push({key:'u:'+i,mine:true,text:'历史问题 '+i,time:2*i},
    {key:'a:'+i,agent:'lead',replyTo:'u:'+i,text:'历史回答 '+i,time:2*i+1})
  Object.assign(f.feed,{group,dispatchPolicy:{progress:'plan',version:'v1'},workflows:Array.from({length:100},(_,i)=>({
    id:'plan'+i,anchor:'w:'+i,state:'done',updated:i+1,goal:'历史计划 '+i,version:1,draft:[],
    tasks:[{id:'p',after:[],status:'done',task:'交付'}]}))})
  const tree=taskProgress(f,await f.side())
  const actions=await dockActions143(f)
  assert.ok(!tree.scope.nodes.some(n=>['SessionProgress97','DispatchOptions'].includes(n.type?.name)))
  const rows=()=>tree.scope.nodes.filter(n=>n.props.className==='at19-root')
  assert.equal(rows().length,0)
  assert.equal(actions.scope.tree,null)
  const before=f.calls.filter(c=>c.action==='sessionInfo').length
  assert.equal(tree.find('at19-history').label,'历史任务2100')
  assert.equal(rows().length,0)
  assert.equal(f.calls.filter(c=>c.action==='sessionInfo').length,before)
  await press(tree,'at19-history')
  assert.equal(rows().length,20)
  assert.match(rows()[0].label,/历史问题 2000$/)
  assert.equal(tree.scope.nodes.some(n=>n.type?.name==='WorkflowPanel'),false)
  await press(tree,'at19-next')
  assert.equal(rows().length,20)
  assert.match(rows()[0].label,/历史问题 1980$/)
  await press(tree,'at19-root')
  assert.match(tree.scope.text,/历史回答 1980/)
  await press(tree,'at19-history')
  assert.equal(rows().length,0)
  assert.equal(f.calls.filter(p=>p.action==='groupWorkflow').length,0)
  assert.equal(tree.find('at19-history').label,'历史任务2100')
})

test('a deep link to an older run opens its history page without mixing in newer rounds',async t=>{
  const f=workspaceFixture(t)
  const projects=Array.from({length:47},(_,i)=>({run:'r'+i,member:'writer',name:'小鱼',status:'done',title:'历史记录 '+i}))
  Object.assign(f.feed,{group:[],projects,callChains:projects.map(p=>({key:'r:'+p.run,nodes:[{run:p.run,via:'mention'}]}))})
  const tree=childView(f,await f.side({run:'r46'}),'CallTree')
  assert.equal(tree.find('at19-history').props['aria-expanded'],true)
  assert.match(tree.find('at19-pages').label,/3 \/ 3/)
  assert.match(tree.scope.text,/历史记录 46/)
  assert.equal(tree.scope.nodes.filter(n=>n.props.className==='at19-root').length,7)
  assert.ok(tree.find('at19-info'))
  await press(tree,'at19-prev')
  assert.equal(tree.find('at19-info'),undefined)
  assert.match(tree.find('at19-pages').label,/2 \/ 3/)
})

test('143.3 generated plans own the only confirmation for their source and keep the brief outside the choice card',async t=>{
  const f=workspaceFixture(t)
  const goal='主会话正文专用内容'.repeat(100)
  const prompt={key:'u:plan',mine:true,text:goal,time:1000,intent:{state:'confirm',requiresConfirmation:true,plan:'draft'}}
  const w={id:'draft',goal,version:1,anchor:prompt.key,state:'draft',tasks:[],draft:[{id:'A',member:'writer',task:goal,acceptance:[],after:[],tools:[],kind:'general'}]}
  Object.assign(f.feed,{group:[prompt],projects:[],workflows:[w],groupDelegate:true})
  const dialog=childView(f,await dockActions143(f),'DispatchDialog')
  assert.equal(dialog.find('at143-choose'),undefined)
  assert.equal(dialog.find('at143-approval').props['aria-label'],'确认分工')
  assert.doesNotMatch(dialog.find('at143-approval').label,/主会话正文|确认任务范围/)
  const panel=childView(f,childView(f,dialog,'ActionBody143'),'WorkflowPanel')
  assert.match(panel.scope.text,/主会话正文/)
  const run=panel.scope.nodes.filter(x=>x.type==='button'&&x.label==='确认并启动')
  assert.equal(run.length,1)
  assert.equal(run[0].props.disabled,false)
  assert.ok(!f.calls.some(c=>c.action==='groupWorkflow'))
})

test('143 simultaneous approvals remain selectable, defer independently, ignore archived plans and reject a stale slot',async t=>{
  const f=workspaceFixture(t)
  const projects=Array.from({length:128},(_,i)=>({
    run:'r'+i,thread:'t'+i,name:'成员'+i,member:'writer',status:'approval',anchor:'u:'+i,
    waiting:{slot:i%2?'final'+i:'plan'+i,title:'委派'+i,details:'请处理'+i}
  }))
  projects[127].waiting.details='~~~markdown\n## 请处理127\n\n- 订单\n\n![图](https://example.org/test.png)\n~~~'
  Object.assign(f.feed,{group:[],projects,workflows:[{archived:true,id:'old',tasks:[],draft:[{}]}]})
  f.replies.detail=p=>({...projects.find(a=>a.thread===p.id),id:p.id,owner:'a',stages:[]})
  const dock=f.slot('conversation.input.dock:local-agent-teams',{input:f.input,session:{sessionId:f.sid},useAccess:()=>true})
  await flush();dock.render();await flush();dock.render()
  const prompts=childView(f,dock,'DispatchApprovals')
  const get=()=>childView(f,prompts,'DispatchDialog')
  const first=get()
  assert.equal(first.find('at143-approval').props['aria-label'],'是否允许负责人委派？')
  assert.equal(first.scope.nodes.filter(n=>n.type==='option').length,128)
  await press(first,'at143-next');prompts.render()
  const second=get()
  assert.equal(second.find('at143-approval').props['aria-label'],'是否接受成员交付？')
  fill(second,'选择待处理事项',second.scope.nodes.filter(n=>n.type==='option').at(-1).props.value)
  prompts.render()
  const last=get()
  const body=childView(f,last,'ActionBody143'),view=childView(f,body,'TaskView')
  await flush();view.render()
  const content=view.scope.nodes.find(n=>n.type==='native-markdown')
  assert.equal(content.props.omitHtml,true)
  assert.match(content.props.text,/^## 请处理127\n\n- 订单/)
  assert.doesNotMatch(content.props.text,/!\[图\]|~~~/)
  projects[127].waiting={...projects[127].waiting,slot:'final-new'}
  await press(view,'at9-primary')
  assert.match(view.scope.text,/审批已变化/)
  assert.ok(!f.calls.some(c=>c.action==='approve'))
  prompts.render()
  await press(get(),'at143-later');prompts.render()
  assert.equal(get().scope.nodes.find(n=>n.type?.name==='ActionBody143').props.item.project.run,'r1')
  for(let i=1;i<128;i++){await press(get(),'at143-later');prompts.render()}
  assert.match(prompts.find('at143-reopen').label,/128/)
  assert.ok(!prompts.scope.nodes.some(n=>n.type?.name==='DispatchDialog'))
  await press(prompts,'at143-reopen');prompts.render()
  assert.equal(get().find('at143-approval').props['aria-label'],'是否允许负责人委派？')
})

test('143 only a writable main conversation mounts a choice card, including across host navigation',async t=>{
  const f=workspaceFixture(t)
  Object.assign(f.feed,{group:[],projects:[],workflows:[],dispatchAlerts:[{tool:'group_plan',ts:Date.now(),reason:'缺少授权'}]})
  const current={sessionId:f.sid}
  const dock=f.slot('conversation.input.dock:local-agent-teams',{input:f.input,session:current,useAccess:()=>true})
  const visible=()=>{dock.render();return dock.scope.nodes.some(n=>n.type?.name==='DispatchApprovals')}
  await flush();dock.render();await flush()
  assert.equal(visible(),true)
  const surface=childView(f,childView(f,dock,'DispatchApprovals'),'DispatchDialog')
  assert.equal(surface.find('at143-approval').type,'section')
  assert.equal(surface.find('at143-chat-review').type,'article')
  assert.equal(surface.scope.nodes.filter(n=>n.type==='portal').length,1)
  assert.equal(surface.scope.nodes.some(n=>n.type==='dialog'||n.props.autoFocus),false)
  current.subagent=true
  assert.equal(visible(),false)
  current.subagent=false;current.sessionId='other'
  assert.equal(visible(),false)
  current.sessionId=f.sid
  assert.equal(visible(),true)
  current.removed=true
  assert.equal(visible(),false)
  current.removed=false;f.feed.active=false
  assert.equal(visible(),false)
})

test('143 allow for this chat sends only the scoped delegation approval once and never applies to a final review',async t=>{
  for(const variant of ['plan','final','unavailable','once']){
    const f=workspaceFixture(t)
    const waiting={slot:variant==='final'?'final':'plan',title:'委派给小鱼',details:'复核周报',
      ...variant!=='unavailable'&&{sessionGrantVersion:'grant123'}}
    const p={run:'r',thread:'tr',name:'小鱼',status:'approval',waiting}
    Object.assign(f.feed,{group:[],projects:[p]})
    f.replies.detail=()=>({...p,id:p.thread,owner:'a',stages:[]})
    const task=childView(f,await mainAction143(f),'TaskView')
    await flush();task.render()
    const remember=task.find('at143-session')
    if(['final','unavailable'].includes(variant)){
      assert.equal(remember,undefined)
      continue
    }
    assert.equal(remember.label,'本会话默认允许')
    const button=variant==='once'?task.find('at9-primary'):remember
    await Promise.all([button.props.onClick(),button.props.onClick()])
    await flush()
    assert.deepEqual(f.calls.filter(c=>c.action==='approve'),[{action:'approve',session:f.sid,run:'r',id:'tr',slot:'plan',yes:true,note:'',
      ...variant==='plan'&&{bindingId:'bind1',team:'a',sessionGrant:true,sessionGrantVersion:'grant123'}}])
    assert.ok(!f.calls.some(c=>c.action==='teamSettings'))
  }
})

test('143 a denied call can be authorized for future delegations only, an existing grant adds no composer row',async t=>{
  for(const enable of [true,false]){
    const f=workspaceFixture(t)
    Object.assign(f.feed,{group:[],sessionGrant:!enable,canGrant:true,dispatchAlerts:enable?[{
      tool:'group_plan',ts:Date.now(),canGrant:true,reason:'缺少授权'
    }]:[]})
    f.replies.teamSettings=({op})=>({version:'v',sessionGrant:op==='status'?!enable:enable,confirmation:'scope-token'})
    const dock=f.slot('conversation.input.dock:local-agent-teams',{input:f.input,session:{sessionId:f.sid},useAccess:()=>true})
    await flush();dock.render();await flush();dock.render()
    const prompts=childView(f,dock,'DispatchApprovals')
    if(!enable){
      assert.ok(!prompts.find('at143-granted')&&!prompts.find('at143-controls')&&!prompts.find('at143-permission')&&!prompts.find('at143-revoke'))
      assert.ok(!f.calls.some(c=>c.action==='teamSettings'))
      continue
    }
    const view=childView(f,childView(f,childView(f,prompts,'DispatchDialog'),'ActionBody143'),'SessionGrant143')
    await press(view,'at143-session')
    const calls=f.calls.filter(c=>c.action==='teamSettings')
    assert.deepEqual(calls.map(c=>c.op),['status','preview','save'])
    assert.deepEqual(calls.at(-1),{action:'teamSettings',op:'save',session:f.sid,bindingId:'bind1',workspaceId:'ws1',team:'a',
      scope:'session',patch:{sessionGrant:enable},version:'v',confirmation:'scope-token',confirmed:true})
    assert.ok(!f.calls.some(c=>['sessionPost','approve','groupWorkflow'].includes(c.action)))
  }
})

test('workflow dispatch feedback in the composer reflects the settled leader turn',
  {skip:!process.env.DSH_BIN&&'Set DSH_BIN to the local DSH entry point',timeout:60000},async t=>{
  const {mergeHost}=await import('./merge-host-fixture.mjs')
  const {lifecycle,start,entry,until}=await import('./workflow-recover36-host.mjs')
  const f=await mergeHost(t)
  const env=await lifecycle(f)
  t.after(()=>env.close())
  const parent=await start(f,env)
  const sample=async()=>{
    const room=await f.room.sessionInfo('main')
    const ui=fixture(t,undefined,ctx=>{
      ctx.sessions.list={getSnapshot:()=>({byId:{}}),subscribe:()=>()=>{}}
      ctx.workspaces={list:{getSnapshot:()=>({items:[]}),subscribe:()=>()=>{}}}
    })
    const route={active:true,kind:'team',leader:'lead',bindingId:'bind1',workspaceId:'ws1'}
    Object.assign(ui.identity,route)
    Object.assign(ui.feed,route,{group:[],projects:[],workflows:[],dispatchAlerts:room.dispatchAlerts??[]})
    const dock=await dockActions143(ui)
    const dialog=dock.scope.nodes.find(n=>n.type?.name==='DispatchDialog')
    return dialog?childView(ui,dock,'DispatchDialog').find('at143-approval').props['aria-label']:null
  }
  const invalid=()=>f.send([{member:'库存核对员',task:'核对库存'}])
  f.user('correct','请用工作流安排库存核对。')
  await assert.rejects(invalid())
  const before=await sample()
  const [job]=await f.send([{member:'乙',task:'核对库存'}])
  await f.pending(2)
  await f.end('已派单。')
  const after=await sample()
  f.user('failure','请用工作流安排第二批核对。')
  await assert.rejects(invalid())
  await f.end('没有找到对应成员。')
  const failed=await sample()
  await f.deliver(job,'库存已查。')
  await f.deliver(entry(parent),'订单已查。')
  await until(()=>!f.flow.active.size&&!env.runner.stats().active)
  assert.equal(env.runner.stats().fallback,0)
  assert.equal(f.calls.length,2)
  assert.deepEqual([before,after,failed],[null,null,'负责人未能派单'])
})

test('a confirmation alert can be closed in the main conversation without approval or re-dispatch',async t=>{
  const f=workspaceFixture(t),ts=Date.now()
  Object.assign(f.feed,{group:[],leader:'lead',projects:[],workflows:[],dispatchAlerts:[{
    tool:'group_plan',ts,confirmation:true,reason:'请在原问题下确认范围'
  }]})
  f.replies.dismissDispatchAlert=()=>{f.feed.dispatchAlerts=[];return {ok:true}}
  const dock=f.slot('conversation.input.dock:local-agent-teams',{input:f.input,session:{sessionId:f.sid},useAccess:()=>true})
  await flush();dock.render();await flush();dock.render()
  const prompts=childView(f,dock,'DispatchApprovals'),dialog=childView(f,prompts,'DispatchDialog')
  assert.equal(dialog.find('at143-approval').props['aria-label'],'需要你确认执行范围')
  assert.match(childView(f,dialog,'ActionBody143').scope.text,/请在原问题下确认范围/)
  await press(childView(f,dialog,'ActionBody143'),'at143-dismiss')
  await flush();dock.render()
  assert.deepEqual(f.calls.filter(c=>c.action==='dismissDispatchAlert'),[{
    action:'dismissDispatchAlert',session:f.sid,team:'a',bindingId:'bind1',leader:'lead',tool:'group_plan',ts}])
  assert.ok(!f.calls.some(c=>['sessionPost','approve','groupWorkflow','teamSettings'].includes(c.action)))
  assert.ok(!childView(f,dock,'DispatchApprovals').scope.nodes.some(n=>n.type?.name==='DispatchDialog'))
})

// Re-render the same approval slot across native registry changes and room
// publications. This fixture deliberately uses fresh, immutable feed objects.
async function nativePrompts144(t,initial,extra={}){
  const listeners=new Set(),registry=new Map()
  const f=fixture(t,undefined,ctx=>{
    ctx.uiSession={pendingInteractions:{
      getSnapshot:()=>registry,
      subscribe:fn=>{listeners.add(fn);return ()=>listeners.delete(fn)}
    }}
  })
  const emit=(kind,sid=f.sid)=>{
    if(kind)registry.set(sid,{kind,sessionId:sid,key:kind+sid})
    else registry.delete(sid)
    for(const fn of listeners)fn()
  }
  const route={bindingId:'bind1',workspaceId:'ws1',active:true,kind:'team',leader:'lead'}
  Object.assign(f.identity,route)
  Object.assign(f.feed,route,{projects:[],group:[{key:'u:p',mine:true,text:'核对周报'}],workflows:[],...extra})
  f.input.draft='原生输入框里尚未发送的内容'
  emit(initial)
  const dock=f.slot('conversation.input.dock:local-agent-teams',{input:f.input,session:{sessionId:f.sid},useAccess:()=>true})
  await flush();dock.render();await flush();dock.render()
  const props=()=>dock.scope.nodes.find(n=>n.type?.name==='DispatchApprovals').props
  const options=props(),actions=childView(f,dock,'DispatchApprovals')
  const render=()=>{
    dock.render()
    Object.assign(options,props())
    actions.render()
    return actions.scope.nodes.find(n=>n.type?.name==='DispatchDialog')?.props
  }
  assert.equal(listeners.size,1)
  t.after(()=>assert.equal(listeners.size,0))
  return {...f,actions,emit,render,reads:()=>f.calls.filter(c=>c.action==='sessionInfo').length}
}
const nativeDraft144=()=>({id:'draft',version:7,anchor:'u:p',goal:'核对周报',state:'draft',tasks:[],
  draft:[{id:'A',member:'writer',after:[],acceptance:[],tools:[],kind:'general',task:'核对数字'}]})

test('native question, plan review and approval share one seat until a fresh read drops expired work',async t=>{
  const f=await nativePrompts144(t,'question',{dispatchAlerts:[{tool:'group_plan',ts:Date.now(),reason:'旧提醒'}]})
  const reads=f.reads()
  assert.equal(f.render(),undefined)
  f.emit('plan-review');f.emit('approval')
  f.emit(null);f.emit('question')
  await flush()
  assert.equal(f.render(),undefined)
  assert.equal(f.reads(),reads)
  const first=Promise.withResolvers()
  f.replies.sessionInfo=()=>first.promise
  f.emit(null)
  await flush()
  assert.equal(f.reads(),reads+1)
  assert.equal(f.render(),undefined,'no stale reminder while a fresh read is in flight')
  f.emit('approval')
  first.resolve({...f.feed})
  await flush()
  assert.equal(f.render(),undefined,'a newer interaction still owns this session')
  f.replies.sessionInfo=()=>({...f.feed,dispatchAlerts:[],workflows:[nativeDraft144()]})
  f.emit(null)
  await flush()
  const current=f.render()
  assert.equal(current.item.plan.id,'draft')
  assert.equal(current.count,1)
  assert.equal(current.paused,false)
  assert.equal(f.reads(),reads+2)
  assert.ok(f.calls.every(c=>['identity','sessionInfo'].includes(c.action)))
  assert.equal(f.remote.length,0)
})

test('native interactions hide both halves of a mounted decision without replacing its editor or touching another session',async t=>{
  const f=await nativePrompts144(t,null,{groupDelegate:true,workflows:[nativeDraft144()]})
  const retain=(parent,name)=>{
    const read=()=>parent.scope.nodes.find(n=>n.type?.name===name)
    const {type,props}=read(),view=f.mount(type,props)
    view.sync=()=>{
      const next=read()
      assert.equal(next?.type,type)
      assert.equal(next.props.key,props.key)
      Object.assign(props,next.props)
      view.render()
    }
    return view
  }
  const dialog=retain(f.actions,'DispatchDialog'),body=retain(dialog,'ActionBody143'),editor=retain(body,'WorkflowPanel')
  editor.scope.nodes.find(n=>n.type==='button'&&n.label==='调整分工').props.onClick()
  editor.render()
  fill(editor,'A 要求','用户正在编辑的分工')
  const update=()=>{
    f.render();dialog.sync();body.sync();editor.sync()
    assert.equal(control(editor,'A 要求').props.value,'用户正在编辑的分工')
  }
  const before=f.reads()
  f.emit('approval','other')
  update()
  assert.ok(!dialog.find('at143-approval').props.hidden)
  f.emit('question')
  update()
  for(const cls of ['at143-approval','at143-chat-review']){
    assert.equal(dialog.find(cls).props.hidden,true)
    assert.equal(dialog.find(cls).props.style.display,'none')
  }
  assert.equal(f.ctx.commandUi['team-plan'].available(f.sessionContext),false)
  f.emit(null,'other')
  await flush();update()
  assert.equal(f.reads(),before)
  assert.equal(dialog.find('at143-approval').props.hidden,true)
  f.replies.sessionInfo=()=>structuredClone(f.feed)
  f.emit(null)
  await flush();update()
  assert.equal(f.reads(),before+1)
  assert.ok(!dialog.find('at143-approval').props.hidden)
  assert.ok(!dialog.find('at143-chat-review').props.hidden)
  assert.equal(f.ctx.commandUi['team-plan'].available(f.sessionContext),true)
  assert.equal(f.input.draft,'原生输入框里尚未发送的内容')
  assert.ok(f.calls.every(c=>['identity','sessionInfo'].includes(c.action)))
})

test('a native plan review suppresses the matching draft through commit and a deferral remains manually reopenable',async t=>{
  const draft=nativeDraft144(),ticket={id:draft.id,version:draft.version}
  const f=await nativePrompts144(t,'plan-review',{workflows:[draft],nativePlanReview:{...ticket,state:'asking'}})
  const publish=async data=>{
    f.replies.sessionInfo=()=>({...f.feed,...data})
    f.emit('plan-review');f.emit(null)
    await flush()
    return f.render()
  }
  assert.equal(await publish({}),undefined,'the server is still processing this review')
  assert.equal(f.actions.scope.tree,null)
  assert.equal((await publish({nativePlanReview:undefined})).item.plan.id,'draft','missing provider leaves a usable fallback')
  assert.equal((await publish({})).paused,true,'a mounted draft also yields to the server review')
  assert.equal(await publish({nativePlanReview:{...ticket,state:'deferred'}}),undefined)
  assert.ok(f.actions.find('at143-reopen'))
  await press(f.actions,'at143-reopen')
  assert.equal(f.render().item.plan.version,7)
  assert.equal((await publish({nativePlanReview:{...ticket,state:'deferred'}})).item.plan.version,7)
  assert.equal((await publish({workflows:[{...draft,version:8}]})).item.plan.version,8)
  assert.equal((await publish({nativePlanReview:{...ticket,id:'other',state:'asking'}})).item.plan.id,'draft')
  assert.equal(await publish({workflows:[],nativePlanReview:undefined}),undefined)
  assert.ok(f.calls.every(c=>['identity','sessionInfo'].includes(c.action)))
})

test('a deferred additional step keeps the continue entry and does not automatically confirm or grant anything',async t=>{
  const draft={...nativeDraft144(),tasks:[{id:'prior',status:'done'}],
    snapshot:{state:'pending',reason:'等待确认',todos:[{kind:'draft',id:'pending',actions:['confirm','edit']}]}}
  const f=await nativePrompts144(t,null,{workflows:[draft],nativePlanReview:{id:draft.id,version:7,state:'deferred'}})
  assert.equal(f.render(),undefined)
  const resume=childView(f,f.actions,'ContinuePlan144')
  await press(resume,'at144-continue')
  assert.equal(f.render().item.plan.id,'draft')
  assert.ok(f.calls.every(c=>['identity','sessionInfo'].includes(c.action)))
})
