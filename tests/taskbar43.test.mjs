import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
function part(start,end){
  const a=source.indexOf(start),b=source.indexOf(end,a)
  assert.ok(a>=0&&b>a,start)
  return source.slice(a,b)
}
const code=[
  part('function validTopicMedia79(','function topics79('),
  part("const imageSource='agentteams-image'",'const imageLabel='),
  part('const isWorkspace=info','const routeLabel='),
  part('const reselect=','const exact=(sid,data,token)'),
  part('function workRow(','// The choice lives'),
  part('const priorities43b=','function BusyTeamInput('),
  part('function elapsed(ms)','const tokensLabel='),
  part('const opts=(values','const box='),
  'TaskBar'
].join('\n')
const scope={session:'root',team:'team',bindingId:'binding'}
const project=(run,priority='normal')=>({run,thread:'thread-'+run,member:'writer',name:'作者',sessionId:'branch-'+run,
  status:'running',receipt:{version:'v-'+run,state:'accepted',label:'已接单',priority,started:10,elapsedMs:61345,
    actions:['supplement','pause','stop','priority']}})
const exact=(run,op,extra={})=>({...scope,op,thread:'thread-'+run,run,member:'writer',version:'v-'+run,confirmed:true,...extra})

// Exercise the dock against a single DSH-owned draft and a separately advancing
// session feed. Keep old callbacks reachable to simulate races with a refresh.
function fixture(){
  const sid=scope.session,calls=[],opens=[],state=[],commands=[],effects=[]
  const data={...scope,sessionId:sid,kind:'team',workspaceId:'ws',canPost:true,active:true,leader:'lead',
    members:['lead','writer','reviewer','off'].map((id,i)=>({id,name:['主编','作者','校对','停用'][i],
      enabled:id!=='off',isLeader:!i,model:'lab'})),projects:[project('A'),project('B')],
    group:['A','B'].map(run=>({run,kind:'user',text:'原要求'+run}))}
  const session={sessionId:sid,running:true},context={},binding={ctx:context,session:{getSnapshot:()=>session}}
  const f={calls,opens,commands,data,live:data,context,session,binding,access:true,composing:false}
  f.draft=patch=>f.input={phase:'plain',draft:'已有草稿',draftRev:3,attachmentIds:[],...patch}
  f.draft()
  const field={state:{getSnapshot:()=>f.input},editor:{isComposing:()=>f.composing},
    beginCommand:(claim,span)=>{
      if(f.refuse)return false
      commands.push([claim,span])
      f.draft({phase:'claimed',claim,draft:claim.token+f.input.draft.slice(span.end?f.input.claim.token.length:0),draftRev:4})
      return true
    },focus(){}}
  const h=(type,props,...children)=>({type,props:props||{},children})
  let cursor
  const hook=initial=>{const i=cursor++;if(!(i in state))state[i]=initial;return i}
  const component=runInNewContext(code,{h,ctx:{sessions:{binding:id=>id===sid&&binding}},
    facade:id=>id===sid&&field,latest:id=>id===sid&&f.live,refresh(){},
    useState:v=>{const i=hook(v);return [state[i],value=>state[i]=value]},
    useRef:v=>state[hook({current:v})],useEffect:fn=>effects.push(fn),onLayout:fn=>{f.dispose=fn()},
    currentRun:s=>['running','recovering','approval'].includes(s),statusName:s=>s,
    span:(className,...rest)=>h('span',{className},...rest),box:(className,...rest)=>h('div',{className},...rest),
    glyph:()=>null,face:()=>null,
    openRun:(id,p)=>opens.push([id,p.run,p.thread]),openPanel:id=>opens.push([id]),
    viewRun:(id,p)=>opens.push([id,p.sessionId]),
    api:async(action,body)=>{
      assert.equal(action,'groupControl')
      calls.push({...body})
      return f.response?f.response(body):{...body,noteId:'note'}
    }})
  const flatten=v=>{
    if(v==null||typeof v==='boolean')return ''
    if(Array.isArray(v))return v.map(flatten).join('')
    if(typeof v!=='object')return String(v)
    f.nodes.push(v)
    return v.label=flatten(v.children)
  }
  f.render=()=>{
    cursor=0
    f.nodes=[]
    f.root=component({sid,data,input:f.input,useAccess:permission=>permission==='session/prompt'&&f.access})
    f.text=flatten(f.root)
    for(const e of effects.splice(0))e()
    return f.text
  }
  f.find=cls=>f.nodes.find(n=>n.props.className?.split(' ').includes('at43b-'+cls))
  f.row=run=>f.nodes.find(n=>n.props['data-at43b-run']===run)
  f.click=cls=>{const n=f.find(cls);assert.ok(n&&!n.props.disabled,cls+' missing or disabled in '+f.text);const result=n.props.onClick();f.render();return result}
  f.choose=value=>{f.nodes.find(n=>n.type==='select').props.onChange({target:{value}});f.render()}
  f.render()
  return f
}

test('task bar excludes unwritable roots, independent tasks, history and unversioned rows',()=>{
  for(const patch of [{kind:'task'},{kind:'private'},{sessionId:'other'},{bindingId:null},{active:false},
    {canPost:false},{archived:true},{pending:true},{denied:'已停用'}]){
    const f=fixture()
    assert.ok(f.root)
    Object.assign(f.data,patch)
    assert.equal(f.render(),'')
  }
  const f=fixture()
  f.access=false
  assert.equal(f.render(),'')
  f.access=true
  f.data.projects[0].status='done'
  f.data.projects[1].receipt.version=null
  assert.equal(f.render(),'')
})

test('compact and expanded views follow stable priority order, receipt facts, redactions and completion',()=>{
  const f=fixture()
  const [a,b]=f.data.projects
  f.data.projects.push(project('C','high'),project('D','low'),project('E','high'))
  b.status='queued';b.receipt.label='排队中'
  a.status='approval';a.receipt.label='等待审批'
  f.data.group[0].edited=true;f.data.group[0].text='修订后'
  f.data.group[1].deleted=true;b.todo='已删除的内容'
  assert.match(f.render(),/5 项任务.*作者.*高优先级.*已接单.*1 分 1 秒/)
  assert.ok(f.row('C')&&!f.row('A'))
  f.click('all')
  assert.deepEqual(f.nodes.filter(n=>n.props['data-at43b-run']).map(n=>n.props['data-at43b-run']),['C','E','A','B','D'])
  assert.match(f.text,/修订后.*等待审批.*原要求已移除.*排队中/)
  assert.doesNotMatch(f.text,/已删除的内容|原要求B/)
  f.click('toggle')
  assert.ok(!f.row('A'))
  f.click('all')
  f.data.projects.forEach(p=>p.status='done')
  assert.equal(f.render(),'')
  a.status='running';b.status='running'
  f.render()
  assert.ok(f.row('A')&&!f.row('B'))
})

test('one draft is bound to the exact run, never the currently highest priority job or the latest member branch',async()=>{
  const f=fixture()
  f.click('note')
  const [claim,range]=f.commands[0]
  assert.deepEqual({...range},{start:0,end:0,draftRev:3})
  assert.equal(f.input.draft,claim.token+'已有草稿')
  assert.deepEqual(f.calls,[])
  f.data.projects[1].receipt.priority='high'
  f.render()
  assert.ok(f.row('A')&&!f.row('B'))
  assert.match(f.text,/已选/)
  const result=await claim.submit('已有草稿，再看封面。',f.context)
  assert.equal(result.kind,'success')
  assert.deepEqual(f.calls,[exact('A','supplement',{text:'已有草稿，再看封面。'})])
  f.data.projects[0].receipt.version='changed'
  await assert.rejects(claim.submit('后续',f.context),/重新选择/)
  assert.equal(f.calls.length,1)
  const g=fixture()
  g.draft({phase:'claimed',claim:{name:'agentteams-writer',token:'@作者 '},draft:'@作者 原分工'})
  g.render();g.click('note')
  assert.equal(g.commands[0][1].end,1)
  assert.equal(g.input.draft,g.input.claim.token+'原分工')
})

test('stale text, IME, attachments, quotes, existing commands and other recipients are left untouched',()=>{
  for(const patch of [
    {attachmentIds:['file']},{occurrences:[{source:'image'}]},{quotes:['quote']},{draft:' @校对 检查'},
    {draft:'/goal 目标'},{phase:'submitting'},{phase:'claimed',claim:{name:'agentteams-reviewer'}},
    {phase:'claimed',claim:{name:'agentteams-writer:B:v-B'}}
  ]){
    const f=fixture(),draft=f.draft(patch)
    f.render();f.click('all');f.click('note')
    assert.equal(f.commands.length,0)
    assert.equal(f.input,draft)
    assert.equal(f.calls.length,0)
  }
  for(const change of [f=>f.composing=true,f=>f.refuse=true,f=>f.draft({draft:'刚刚换过的内容'})]){
    const f=fixture()
    change(f)
    const before=f.input
    f.click('note')
    assert.equal(f.input,before)
    assert.equal(f.commands.length,0)
  }
})

test('old controls reject session, binding, member, revision, permission and lifecycle changes before calling the host',async()=>{
  for(const change of [
    f=>f.live.sessionId='other',f=>f.live.bindingId='other',f=>f.live.team='other',f=>f.live.pending=true,
    f=>f.live.kind='task',f=>f.live.canPost=false,f=>f.binding.ctx={},f=>f.session.sessionId='other',
    f=>f.session.removed=true,f=>f.session.subagent={},f=>f.live.projects[0].thread='elsewhere',
    f=>f.live.projects[0].run='new',f=>f.live.projects[0].member='reviewer',f=>f.live.projects[0].receipt.version='new',
    f=>{f.access=false;f.render()},f=>f.dispose()
  ]){
    const f=fixture()
    f.click('more')
    const pause=f.find('pause'),note=f.find('note'),progress=f.find('progress'),original=f.find('original')
    f.live=structuredClone(f.data)
    change(f)
    await pause.props.onClick();note.props.onClick();progress.props.onClick();original.props.onClick()
    assert.deepEqual(f.calls,[])
    assert.deepEqual(f.opens,[])
    assert.deepEqual(f.commands,[])
  }
  const f=fixture()
  f.click('more')
  f.live=structuredClone(f.data)
  f.live.projects[0].receipt.actions=[]
  await f.find('pause').props.onClick();f.find('note').props.onClick()
  assert.deepEqual(f.calls,[])
  assert.deepEqual(f.commands,[])
  f.find('progress').props.onClick()
  assert.deepEqual(f.opens,[['root','A','thread-A']])
})

test('a substituted original session or a withdrawn task cannot inherit an already open action or draft',async()=>{
  const f=fixture()
  f.click('more')
  f.live=structuredClone(f.data)
  f.live.projects[0].sessionId='wrong-branch'
  f.click('original')
  assert.deepEqual(f.opens,[])
  assert.match(f.text,/已变更/)
  for(const change of [f=>f.live.group[0].deleted=true,f=>f.live.projects[0].execution={task:null},
    f=>f.live.bindingId='new',f=>f.session.removed=true,f=>f.session.subagent={},f=>f.session.sessionId='elsewhere']){
    const g=fixture()
    g.click('note')
    const draft=g.input
    g.live=structuredClone(g.data)
    change(g)
    await assert.rejects(g.input.claim.submit('已有草稿',g.context),/重新选择/)
    assert.equal(g.input,draft)
    assert.deepEqual(g.calls,[])
  }
})

test('progress, original, pause, continue and priority always target the selected receipt, including double clicks',async()=>{
  const f=fixture(),deferred=Promise.withResolvers()
  f.click('more');f.click('progress');f.click('original')
  assert.deepEqual(f.opens,[['root','A','thread-A'],['root','branch-A']])
  assert.equal(f.find('id').label,'#A')
  assert.equal(f.text.match(/原要求A/g).length,1)
  f.response=()=>deferred.promise
  const pause=f.find('pause').props.onClick,started=pause()
  await pause()
  deferred.resolve({thread:'thread-A',run:'A'})
  await started
  assert.deepEqual(f.calls,[exact('A','pause')])
  f.response=null
  const r=f.data.projects[0].receipt
  Object.assign(r,{state:'paused',label:'已暂停后续',actions:['continue','priority','stop'],version:'v2'})
  f.render()
  assert.ok(!f.find('pause'))
  await f.click('continue')
  assert.deepEqual(f.calls.at(-1),exact('A','continue',{version:'v2'}))
  f.render()
  f.click('priority')
  assert.match(f.text,/不会中断已发出的请求/)
  assert.equal(f.find('apply').props.disabled,true)
  f.choose('low')
  assert.equal(f.calls.length,2)
  await f.click('apply')
  assert.deepEqual(f.calls.at(-1),exact('A','priority',{version:'v2',priority:'low'}))
})

test('stop and reassignment require separate confirmations and a fresh eligible assignee',async()=>{
  const f=fixture()
  f.click('more');f.click('reassign')
  assert.match(f.text,/改派前须先停止.*已执行的工具操作和文件修改将保留/)
  assert.equal(f.find('apply').label,'确认停止')
  assert.equal(f.calls.length,0)
  await f.click('apply')
  assert.deepEqual(f.calls,[exact('A','stop')])
  const a=f.data.projects[0]
  a.status='cancelled'
  Object.assign(a.receipt,{state:'stopped',label:'已停止',actions:['reassign'],version:'stopped'})
  f.render();f.click('reassign')
  assert.equal(f.find('apply').props.disabled,true)
  assert.doesNotMatch(f.nodes.find(n=>n.type==='select').label,/主编|作者|停用/)
  f.choose('reviewer')
  assert.equal(f.find('apply').label,'确认改派')
  f.data.members[2].enabled=false;f.render()
  assert.equal(f.find('apply').props.disabled,true)
  f.data.members[2].enabled=true;f.render()
  assert.equal(f.calls.length,1)
  f.response=()=>({previousRun:'A',run:'C',thread:'thread-C',target:'reviewer'})
  await f.click('apply')
  assert.deepEqual(f.calls.at(-1),exact('A','reassign',{target:'reviewer',version:'stopped'}))
  f.render()
  assert.ok(!f.row('A')&&f.row('B'))
})

test('changing the receipt during confirmation prevents a stale stop, stale priority change or accidental replay',async()=>{
  for(const action of ['stop','priority']){
    const f=fixture()
    f.click('more');f.click(action)
    if(action==='priority')f.choose('high')
    const apply=f.find('apply').props.onClick
    f.data.projects[0].receipt.version='new-version'
    f.render()
    assert.match(f.text,/已变更/)
    assert.equal(f.find('apply').props.disabled,true)
    await apply()
    assert.deepEqual(f.calls,[])
  }
  const f=fixture()
  f.response=()=>({run:'B',thread:'thread-B'})
  f.click('more');f.click('stop')
  await f.click('apply')
  assert.match(f.render(),/操作未确认/)
  assert.deepEqual(f.calls,[exact('A','stop')])
})
