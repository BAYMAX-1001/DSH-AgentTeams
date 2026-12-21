import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {webcrypto} from 'node:crypto'

const source=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
const flush=()=>new Promise(resolve=>setImmediate(resolve))

// Exercise the public DSH plugin slots with local fixtures only. No DSH service,
// persistent store, live user sessions, module loader or model is contacted.
function fixture(t){
  const sid='team-root',remote=[],calls=[],slots=new Map(),disposers=[],opens=[],navigation=[]
  const sessionContext={},input={phase:'plain',draft:'',occurrences:[],draftRev:2}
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
  const React={
    Fragment:'fragment',
    createElement:(type,props,...children)=>({type,props:props||{},children}),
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
  runInNewContext(source,{FileReader,ResizeObserver,TextEncoder,window:{__ModuleLoader__:{load:value=>{loaded=value}}},document,console,fetch,crypto:webcrypto,
    Event,EventTarget,CustomEvent,requestAnimationFrame:fn=>fn(),setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,clearInterval(){}})
  const app=loaded.factory(name=>name==='react'?React:name==='react-dom'?
    {createPortal:(child,target)=>React.createElement('portal',{target},child)}:{MarkdownText:'native-markdown'})
  const ctx={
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
    sidebarRight:{mounted:{getSnapshot:()=>sid},active:()=>undefined,isExpanded:()=>false,openTab:(...p)=>navigation.push(p)},
    inputTriggers:{registerSource:src=>{sourceOfMention=src;return ()=>{}}},
    sessions:{binding:id=>id===sid?{ctx:sessionContext}:undefined},
    conversation:{input:{for:()=>({state:{getSnapshot:()=>input}})}},
    remote:{commands:{execute:async(...args)=>{remote.push(args);return {ok:true,value:{result:command.outcome}}}}}
  }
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
  return {sid,slot,mount,ctx,slots,identity,sourceOfMention,remote,sessionContext,calls,opens,navigation,input,feed,command,replies,graph}
}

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

test('right-side creation starts work under its root with a request id and uses the forced approval setting',async t=>{
  const {slot,mount,sid,calls,feed}=fixture(t)
  feed.approval=true
  const tab=slot('sidebar.right.pane.tab:local-agent-teams.session',{useTabInfo:()=>({tab:{id:'t',navigation:{params:{compose:true},revision:1}}})})
  const side=mount(tab.scope.tree.type,tab.scope.tree.props)
  await flush();side.render()
  const area=side.scope.nodes.find(n=>n.type==='textarea')
  area.props.onChange({target:{value:'核对两份报表'}});side.render()
  await side.find('at9-start').props.onClick()
  const sent=calls.find(c=>c.action==='sessionPost')
  assert.equal(sent.session,sid)
  assert.equal(sent.text,'核对两份报表')
  assert.equal(sent.mode,'work')
  assert.equal(sent.approval,true)
  assert.ok(sent.requestId)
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

for(const optIn of [false,true])test('a new task sends nativeBoard only after consent = '+optIn,async t=>{
  const {slot,mount,feed,replies,calls}=fixture(t)
  const team={id:'a',kind:'team',leader:'lead',name:'内容团队',members:feed.members.map(m=>({id:m.id,duty:m.duty}))}
  replies.list=()=>({
    profiles:[team,...feed.members.map(m=>({...m,provider:'mock',kind:'agent'}))],
    models:[{provider:'mock',model:'local'}],threads:[],native:{boardAvailable:true,maxActive:4,maxDepth:1,available:true}
  })
  replies.start=()=>({id:'p'})
  replies.detail=()=>({id:'p',owner:'a',run:'r',status:'done',snapshot:{...team,agents:feed.members},links:[],messages:[],stages:[],
    native:{mode:'tree',limit:3,total:1,done:1,running:0,failed:0,board:{requested:optIn,synced:1,total:1,state:'synced'}}})
  const root=slot('main:local-agent-teams')
  const view=mount(root.scope.tree.type,root.scope.tree.props)
  const click=async name=>{
    const button=view.scope.nodes.find(x=>x.type==='button'&&(x.label===name||x.props.title===name))
    assert.ok(button,'missing button '+name)
    assert.ok(!button.props.disabled,'disabled '+name)
    await button.props.onClick()
    await flush();view.render()
  }
  await flush();view.render()
  await click('我的团队 1');await click('发起任务');await click('原生任务树')
  const check=view.find('boardConsent').children[0].children[0]
  assert.equal(check.props.checked,false)
  if(optIn)check.props.onChange({target:{checked:true}})
  const task=view.scope.nodes.find(x=>x.props['aria-label']==='第 1 项任务')
  task.props.onChange({target:{value:'审核资料'}})
  view.scope.nodes.find(x=>x.props.placeholder?.startsWith('总体要求')).props.set('交付清单')
  view.render()
  await click('创建任务')
  const body=calls.find(c=>c.action==='start')
  assert.equal(body.mode,'tree')
  assert.equal(body.nativeBoard,optIn?true:undefined)
  assert.equal(view.scope.text.includes('已同步 1 / 1 项'),optIn)
})

function workspaceFixture(t,kind='team'){
  const f=fixture(t),{sid,identity,feed,replies,slot,mount}=f
  const route={bindingId:'bind1',workspaceId:'ws1',workspace:'D:/examples/north',bindingRevision:3,revision:3,
    active:true,kind,canPost:kind!=='assistant',leader:'lead'}
  Object.assign(identity,route)
  Object.assign(feed,route,{projects:[],messages:[],tasks:[],receipts:[]})
  const task={id:'task-x',thread:'task-x',team:'a',run:'run1',status:'running',bindingId:'bind1',workspaceId:'ws1',
    title:'核对周报',sourceSession:kind==='task'?'assistant-x':sid,session:kind==='task'?sid:'window-x',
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
function childView(f,parent,name){
  const item=parent.scope.nodes.find(n=>n.type?.name===name)
  assert.ok(item,'missing '+name+' in '+parent.scope.text)
  return f.mount(item.type,item.props)
}

test('workspace picker registers an existing DSH folder, exposes both entry points and confirms a changed team',async t=>{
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
  await press(view,'at10-private')
  assert.equal(opens[0],'open-assistant')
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

test('private assistant is usable without @ and transfers only an explicitly previewed summary',async t=>{
  const f=workspaceFixture(t,'assistant'),{calls,sid,opens,sourceOfMention,input}=f
  input.draft='私聊输入框中的敏感草稿'
  f.feed.messages=[{kind:'reply',text:'私密历史'}]
  const dock=await f.dock()
  assert.match(dock.find('at9-toggle').props.title,/负责人私聊/)
  assert.equal(dock.find('at9-mention'),undefined)
  assert.doesNotMatch(dock.scope.text,/只供查阅|@ 成员|私密历史/)
  assert.equal(await sourceOfMention.matchClaim({sessionId:sid},'@小鱼 '),undefined)
  await press(dock,'at10-new')
  const view=await f.side({compose:true})
  assert.equal(control(view,'交给团队的摘要').props.value,'')
  assert.doesNotMatch(view.scope.text,/私密历史|敏感草稿/)
  fill(view,'交给团队的摘要','  核对本季度报表  ')
  await press(view,'at10-preview')
  assert.match(view.scope.text,/核对本季度报表/)
  assert.ok(!calls.some(c=>c.action==='createTask'))
  await press(view,'at10-start')
  const body=calls.find(c=>c.action==='createTask')
  assert.ok(body.requestId)
  assert.deepEqual(body,{action:'createTask',session:sid,bindingId:'bind1',requestId:body.requestId,text:'核对本季度报表',approval:false,confirmed:true})
  assert.equal(opens.at(-1),'window-x')
  assert.doesNotMatch(JSON.stringify(calls),/私密历史|敏感草稿/)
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

test('new team task retries with one request id, enforces approval and preserves its title',async t=>{
  const f=workspaceFixture(t),{feed,replies,calls}=f
  feed.approval=true
  let attempts=0
  replies.createTask=()=>{if(!attempts++)throw Error('暂时断开');return f.response}
  const view=await f.side({compose:true})
  fill(view,'任务名称','总结')
  fill(view,'任务说明','交付清单')
  await press(view,'at10-start')
  assert.match(view.scope.text,/暂时断开/)
  await press(view,'at10-start')
  const sent=calls.filter(p=>p.action==='createTask')
  assert.equal(sent.length,2);assert.deepEqual(sent[0],sent[1])
  assert.ok(sent[0].requestId);assert.equal(sent[0].approval,true);assert.equal(sent[0].title,'总结')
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

test('team creation forwards only selected attachments, acceptance and the display name from DSH',async t=>{
  const f=workspaceFixture(t)
  f.identity.workspaceName=f.feed.workspaceName='鱼群工作室'
  const dock=await f.dock()
  assert.match(dock.find('at9-toggle').props.title,/鱼群工作室/)
  assert.doesNotMatch(dock.find('at9-toggle').props.title,/north/)
  assert.doesNotMatch(dock.scope.text,/鱼群工作室|普通消息|新任务。/)
  const pane=await f.side({compose:true})
  fill(pane,'任务说明','核对来源')
  fill(pane,'验收要求','提供表格')
  for(const [label,file] of [['附加文件',{name:'one.txt',size:2,data:'YWI='}],
    ['附加图片',{name:'figure.png',size:2,data:'Y2Q=',type:'image/png'}]]){
    control(pane,label).props.onChange({target:{files:[file]}})
    await flush();pane.render()
  }
  await press(pane,'at10-start')
  const body=f.calls.find(p=>p.action==='createTask')
  assert.equal(body.acceptance,'提供表格')
  assert.deepEqual(body.file,{name:'one.txt',data:'YWI='})
  assert.deepEqual(body.image,{name:'figure.png',mediaType:'image/png',data:'Y2Q='})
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
  assert.equal(portals().find(n=>n.props.target==='bar').label,'成员新任务')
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

test('team assistant can be an enabled agent outside the roster and can revert to the leader',async t=>{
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
  const picker=control(view,'私聊助手档案')
  assert.equal(picker.props.value,'')
  assert.doesNotMatch(picker.label,/已停用/)
  fill(view,'私聊助手档案','helper')
  assert.match(view.scope.text,/星云.*ap \/ mini.*团队外助手/)
  assert.ok(view.scope.nodes.some(el=>el.props.alt==='星云的头像'))
  await click('保存团队')
  const sent=calls.find(c=>c.action==='save').profile
  assert.equal(sent.assistant,'helper')
  assert.deepEqual(sent.members.map(m=>m.id),['lead','writer'])
  assert.equal(sent.leader,'lead')
  await click('编辑')
  fill(view,'私聊助手档案','')
  await click('保存团队')
  assert.equal(calls.findLast(c=>c.action==='save').profile.assistant,'')
})

test('personal assistant uses the actual speaker, model and avatar and does not read a plan on mount',async t=>{
  const f=workspaceFixture(t,'assistant')
  const speaker={id:'helper',name:'星云',avatar:'face-1',model:'mini',provider:'ap',isLeader:false}
  for(const src of [f.feed,f.identity])Object.assign(src,{assistantId:speaker.id,assistantName:speaker.name,assistantEnabled:true,speaker})
  const dock=await f.dock(),view=await f.side()
  assert.match(dock.find('at9-toggle').props.title,/星云.*私聊助手/)
  assert.doesNotMatch(dock.find('at9-toggle').props.title,/负责人私聊/)
  assert.equal(dock.find('at9-mention'),undefined)
  assert.match(view.find('at13-person').label,/星云.*私聊助手.*ap \/ mini/)
  assert.ok(view.scope.nodes.some(el=>el.props.alt==='星云的头像'))
  assert.equal(f.calls.some(c=>['assistantPlan','assistantOverview'].includes(c.action)),false)
  f.feed.assistantEnabled=false
  view.render()
  assert.match(view.scope.text,/私聊助手已停用/)
  assert.equal(view.find('at13-plan'),undefined)
  assert.equal(view.find('at10-new'),undefined)
})

const toggleCode=(view,checked=true,label='代码任务')=>{
  const item=control(view,label)
  assert.equal(item.props.type,'checkbox')
  item.props.onChange({target:{checked}});view.render()
}
for(const kind of ['team','assistant'])test(kind+' code creation requires opt-in and sends only the requested task data',async t=>{
  const f=workspaceFixture(t,kind)
  f.input.draft='不能转发的隐私'
  const pane=await f.side({compose:true})
  assert.equal(pane.find('at12-code').props.checked,false)
  toggleCode(pane)
  assert.match(pane.scope.text,/HEAD.*非 Git.*受限副本.*授权的文件工具.*自行.*测试.*手动合入/)
  fill(pane,kind==='team'?'任务说明':'交给团队的摘要','修复价格显示')
  fill(pane,'验收要求','覆盖小数')
  if(kind==='assistant'){
    assert.ok(!control(pane,'附加文件'))
    await press(pane,'at10-preview')
    assert.match(pane.find('at10-review').label,/修复价格显示.*验收要求\n覆盖小数.*代码副本/)
    assert.ok(!f.calls.some(p=>p.action==='createTask'))
  }
  await press(pane,'at10-start')
  const body=f.calls.find(p=>p.action==='createTask')
  assert.deepEqual(body,{action:'createTask',session:f.sid,bindingId:'bind1',confirmed:true,requestId:body.requestId,
    text:'修复价格显示',acceptance:'覆盖小数',code:true,approval:false})
  assert.equal(f.opens.at(-1),f.task.session)
  pane.render()
  await press(pane,'at10-new')
  assert.equal(pane.find('at12-code').props.checked,false)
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


function planFixture(t){
  const f=workspaceFixture(t,'assistant'),created=new Map()
  const plan={planId:'42',tasks:[
    {title:'第一份',text:'分析差异',acceptance:'逐项说明',code:true,approval:true,owner:'untrusted',file:{data:'不得附加'}},
    {title:'第二份',text:'撰写说明',acceptance:'给出例子',image:{data:'不得附加'},secret:'不得附加'}
  ]}
  f.input.draft='输入框私聊'
  f.feed.messages=[{kind:'reply',text:'其他私聊'}]
  f.replies.assistantPlan=()=>plan
  const create=p=>{
    if(!created.has(p.requestId)){
      const thread='task-'+created.size,session='session-'+created.size
      const task={...f.task,thread,sourceSession:f.sid,session,sessionId:session,title:p.title}
      f.feed.tasks.push(task)
      created.set(p.requestId,{...f.response,requestId:p.requestId,thread,task,session,sessionId:session})
    }
    return created.get(p.requestId)
  }
  f.replies.createTask=create
  const sent=()=>f.calls.filter(p=>p.action==='createTask')
  return {...f,plan,created,create,sent}
}

test('assistant plan reads only on request, edits and removes rows, previews the exact payload and stays in the private chat',async t=>{
  const f=planFixture(t),view=await f.side()
  assert.equal(f.calls.some(p=>p.action==='assistantPlan'),false)
  await press(view,'at13-plan')
  assert.deepEqual(f.calls.find(p=>p.action==='assistantPlan'),{action:'assistantPlan',session:f.sid})
  assert.equal(control(view,'第 1 项代码任务').props.checked,false)
  assert.equal(view.scope.nodes.filter(n=>n.props.type==='checkbox').some(n=>n.props.checked),false)
  await press(view,'at13-remove')
  assert.equal(control(view,'第 1 项任务名称').props.value,'第二份')
  await press(view,'at13-add')
  fill(view,'第 1 项任务说明','撰写说明和样例')
  fill(view,'第 2 项任务名称','验证')
  fill(view,'第 2 项任务说明','验证打包')
  fill(view,'第 2 项验收要求','可复现')
  toggleCode(view,true,'第 2 项代码任务')
  await press(view,'at13-preview')
  assert.match(view.scope.text,/撰写说明和样例.*给出例子.*验证打包.*可复现.*代码副本/s)
  assert.doesNotMatch(view.scope.text,/第一份|其他私聊|输入框私聊|不得附加/)
  await press(view,'at13-edit')
  fill(view,'第 2 项验收要求','可重复验证')
  await press(view,'at13-preview')
  assert.equal(f.sent().length,0)
  await press(view,'at13-confirm')
  const [a,b]=f.sent()
  const shared={action:'createTask',session:f.sid,bindingId:'bind1',approval:false,confirmed:true}
  assert.deepEqual(a,{...shared,requestId:a.requestId,title:'第二份',text:'撰写说明和样例',acceptance:'给出例子'})
  assert.deepEqual(b,{...shared,requestId:b.requestId,title:'验证',text:'验证打包',acceptance:'可重复验证',code:true})
  assert.notEqual(a.requestId,b.requestId)
  assert.doesNotMatch(JSON.stringify(f.calls),/第一份|其他私聊|输入框私聊|不得附加|untrusted/)
  assert.match(view.find('at13-result').label,/已创建 2 \/ 2 项/)
  assert.equal(view.find('at13-confirm'),undefined)
  assert.equal(f.opens.length,0)
  await press(view,'at13-reload')
  assert.equal(view.find('at13-confirm'),undefined)
  assert.equal(f.sent().length,2)
})

test('batch transfer serializes clicks, retries only an uncertain item and reuses receipts across re-opening the same plan',async t=>{
  const f=planFixture(t)
  f.feed.approval=true
  let receiverInterrupted=true
  f.replies.createTask=p=>{
    const response=f.create(p)
    if(receiverInterrupted&&p.title==='第二份'){receiverInterrupted=false;throw Error('回执中断')}
    return response
  }
  const view=await f.side()
  await press(view,'at13-plan')
  await press(view,'at13-preview')
  const click=view.find('at13-confirm').props.onClick
  await Promise.all([click(),click()])
  await flush();view.render()
  assert.equal(f.sent().length,2)
  assert.ok(f.sent().every(p=>p.approval===true&&!p.code))
  assert.match(view.scope.text,/回执中断.*已创建 1 \/ 2 项.*确认重试 1 项/s)
  await press(view,'at13-confirm')
  const firstBatch=f.sent()
  assert.equal(firstBatch.length,3)
  assert.deepEqual(firstBatch[1],firstBatch[2])
  assert.equal(f.created.size,2)
  assert.equal(f.opens.length,0)
  const reopened=await f.side()
  await press(reopened,'at13-plan')
  await press(reopened,'at13-preview')
  await press(reopened,'at13-confirm')
  assert.deepEqual(f.sent().slice(3),firstBatch.slice(0,2))
  assert.equal(f.created.size,2)
})

test('duplicate, empty, stale or invalid plans require a new review and are not sent',async t=>{
  const f=planFixture(t),view=await f.side()
  f.plan.tasks=[f.plan.tasks[0],f.plan.tasks[0]]
  await press(view,'at13-plan')
  await press(view,'at13-preview')
  assert.match(view.scope.text,/内容重复/)
  assert.ok(!view.find('at13-confirm'))
  await press(view,'at13-remove')
  fill(view,'第 1 项任务说明','  ')
  await press(view,'at13-preview')
  assert.match(view.scope.text,/第 1 项.*填写任务说明/s)
  fill(view,'第 1 项任务说明','改成新内容')
  await press(view,'at13-preview')
  f.feed.approval=true
  view.render()
  await press(view,'at13-confirm')
  assert.match(view.scope.text,/团队设置已变化/)
  assert.equal(view.find('at13-confirm'),undefined)
  f.plan.tasks=Array.from({length:9},()=>({title:'错误',text:'超出上限'}))
  await press(view,'at13-reload')
  assert.match(view.scope.text,/1 至 8 项任务/)
  assert.equal(control(view,'第 1 项任务说明').props.value,'改成新内容')
  assert.equal(f.sent().length,0)
})

test('two distinct rows receiving the same task receipt cannot report complete success',async t=>{
  const f=planFixture(t)
  f.replies.createTask=()=>f.response
  const view=await f.side()
  await press(view,'at13-plan')
  await press(view,'at13-preview')
  await press(view,'at13-confirm')
  assert.match(view.scope.text,/相同的回执.*已创建 1 \/ 2 项/s)
  assert.match(view.find('at13-confirm').label,/重试 1 项/)
})

test('workspace overview limits titles to this binding and uses source-authorized navigation for personal tasks only',async t=>{
  const f=workspaceFixture(t,'assistant')
  f.feed.tasks.push(f.task)
  f.replies.assistantOverview=()=>({tasks:[
    {thread:'team-task',title:'团队任务甲',status:'running',paused:true,source:'team',sessionId:'untrusted-team',text:'其他私聊'},
    {thread:f.task.thread,title:f.task.title,status:'running',queued:true,source:'assistant',sessionId:'untrusted-private'},
    {thread:'foreign',title:'别人的私聊任务',status:'done',source:'assistant',sessionId:'other'},
    {thread:'other',title:'未知来源',status:'done',source:'other'},
  ]})
  const view=await f.side()
  await press(view,'at13-overview')
  assert.deepEqual(f.calls.find(c=>c.action==='assistantOverview'),{action:'assistantOverview',session:f.sid})
  assert.match(view.scope.text,/已暂停.*团队任务甲.*排队中.*核对周报/s)
  assert.doesNotMatch(view.scope.text,/其他私聊|别人的私聊任务|未知来源/)
  assert.equal(view.scope.nodes.filter(n=>n.props.className?.includes('at13-open')).length,1)
  await press(view,'at13-open')
  assert.deepEqual(f.calls.find(c=>c.action==='openTask'),{action:'openTask',session:f.sid,thread:f.task.thread})
  assert.deepEqual(f.opens,[f.task.session])
  assert.ok(!f.calls.some(c=>c.action==='assistantPlan'))
})

test('an unavailable plan explains the expected format and preserves the manual handoff draft',async t=>{
  const f=workspaceFixture(t,'assistant')
  f.replies.assistantPlan=()=>{throw Error('请先让助手拆分任务')}
  const view=await f.side({compose:true})
  fill(view,'交给团队的摘要','手工草稿')
  await press(view,'at13-plan')
  assert.match(view.scope.text,/请先让助手拆分任务.*### 任务 1 · 核对月报.*\*\*说明\*\*.*\*\*验收\*\*/s)
  await press(view,'at10-new')
  assert.equal(control(view,'交给团队的摘要').props.value,'手工草稿')
  assert.equal(f.calls.some(c=>c.action==='createTask'),false)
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
test('automatic verification never survives unchecking the code task control',async t=>{
  const f=workspaceFixture(t)
  const pane=await f.side({compose:true})
  const toggle=(name,checked)=>{pane.find(name).props.onChange({target:{checked}});pane.render()}
  assert.equal(pane.find('at17-auto'),undefined)
  toggle('at12-code',true)
  toggle('at17-auto',true)
  toggle('at17-repair',true)
  assert.match(pane.scope.text,/可信项目.*可能访问网络/)
  toggle('at12-code',false)
  toggle('at12-code',true)
  assert.equal(pane.find('at17-auto').props.checked,false)
  toggle('at17-auto',true)
  toggle('at17-repair',true)
  fill(pane,'任务说明','先交付再验证')
  await press(pane,'at10-start')
  assert.equal(f.calls.find(c=>c.action==='createTask').verify,'repair')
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
