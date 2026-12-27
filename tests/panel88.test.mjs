import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {teamRounds37} from '../frontend/chat/round-index.mjs'
import {leaderInbox80} from '../frontend/panel/inbox-model.mjs'

const read=name=>readFileSync(new URL('../frontend/'+name,import.meta.url),'utf8')
const source=['chat/reading.js','delivery/attachments.js','panel/display-mode.js',
  'panel/sections.js','panel/leader-inbox.js','panel/workspace.js'].map(read).join('\n')
const room=()=>({sessionId:'s',workspaceId:'w',team:'t',bindingId:'b',canPost:true,kind:'team',
  members:[],projects:[],group:[],groupDelegate:true})
const noop=()=>{}
const h=(type,props,...children)=>({type,props:props||{},children})
const box=(className,...children)=>h('div',{className},...children)
const nodes=el=>Array.isArray(el)?el.flatMap(nodes):el?.type?[el,...nodes(el.children)]:[]
const find=(el,key,value)=>nodes(el).find(n=>n.props[key]===value)
function fixture(storage=new Map(),streams=new Map()){
  const localStorage={getItem:key=>storage.get(key),setItem:(key,v)=>storage.set(key,v),removeItem:key=>storage.delete(key)}
  let i=0
  const state=[]
  const useState=initial=>{
    const slot=i++
    if(!(slot in state))state[slot]=typeof initial==='function'?initial():initial
    return [state[slot],value=>state[slot]=typeof value==='function'?value(state[slot]):value]
  }
  const helpers=runInNewContext(source+'\n;({WorkspacePane,overviewContext88,useOverviewPins60,LeaderInbox80})',{
    localStorage,streams,teamRounds37,leaderInbox80,currentRun:s=>['approval','running','recovering'].includes(s),
    h,box,span:box,React:{Fragment:'fragment'},useState,useRef:v=>useState({current:v})[0],
    useEffect:noop,onLayout:noop,refresh:noop,requestAnimationFrame:fn=>fn(),glyph:noop,directoryName:noop,routeLabel:noop,topics79:()=>[],
    ...Object.fromEntries(['Icon','GroupOverview','AttentionCenter','CallTree','RepositoryPanel','WorkspaceResources',
      'BrowserPanel','DeliveryCenter','Knowledge','Usage49','SelfAvatar','ReviewOption59','AnswerMode55']
      .map(name=>[name,name]))
  })
  return {read:id=>{i=0;return helpers.useOverviewPins60(id)},context:helpers.overviewContext88,
    pane:(data,options,nav)=>{i=0;return helpers.WorkspacePane({sid:'s',data,options,nav})},
    inbox:data=>{i=0;return helpers.LeaderInbox80({sid:'s',data})}}
}

test('one tab bar ignores both retired mode preferences, preserves overview pins and tolerates unavailable storage',()=>{
  for(const daily of [true,false]){
    const storage=new Map([['agentteams.panel60.w',JSON.stringify({daily,pins:['plans','calls','x',null]})],
      ['agentteams.panel60.bad','{']])
    const f=fixture(storage)
    assert.deepEqual([...f.read('w').pins],['calls'])
    for(const id of ['bad','new'])assert.deepEqual([...f.read(id).pins],['members'])
    const view=fixture(storage).pane(room())
    const tabBar=find(view,'aria-label','团队视图')
    assert.deepEqual(nodes(tabBar).filter(n=>n.type==='button').map(n=>n.props['data-action']),['home','overview','calls','files','tools'])
    assert.ok(!find(view,'className','at60-mode')&&!find(view,'key','日常')&&!find(view,'key','完整'))
    assert.equal(find(view,'data-at88-tool','calls').props['data-hidden'],false)
    assert.ok(!find(view,'data-at88-tool','members'))
    f.read('w').change([])
    assert.deepEqual(JSON.parse(storage.get('agentteams.panel60.w')),{pins:[]})
    assert.deepEqual([...fixture(storage).read('w').pins],[])
  }
  const blocked=fixture(null)
  blocked.read('w').change(['notes'])
  assert.equal(blocked.read('w').temporary,true)
  assert.deepEqual([...blocked.read('w').pins],['notes'])
  assert.deepEqual([...blocked.read('other').pins],['members'])
})

test('only the latest live request suggests tools and unrelated late replies cannot replace its files',()=>{
  const {context}=fixture()
  const old={key:'u:1',mine:true,time:1,text:'查看项目资源与知识库，做回归测试'}
  const now={key:'u:2',mine:true,time:2,text:'统计成员用量'}
  const file={key:'a:2',originKey:now.key,time:3,deliveries:[{name:'本轮'}]}
  const late={key:'a:1',originKey:old.key,time:4,deliveries:[{name:'旧轮'}]}
  const first=context({...room(),group:[old]})
  assert.ok(!first.browser&&first.repo&&first.notes)
  const group=[old,now,file,late,{...old,key:'u:3',deleted:true}]
  const next=context({...room(),group})
  assert.equal(next.last,file)
  assert.ok(next.usage&&next.files&&!next.repo&&!next.notes&&!next.browser)
  const closed=context({...room(),group:[old,{...now,delivery80:{closed:true}},file,late]})
  assert.ok(!closed.files&&!closed.last&&!closed.usage)
})

test('current approvals, live plans, active acceptance and unread alerts survive unrelated conversation',()=>{
  const {context}=fixture()
  const data={...room(),group:[{key:'u:1',mine:true,text:'你好'}]}
  assert.ok(!context(data).calls&&!context(data).attention)
  assert.ok(context({...data,projects:[{run:'r',status:'approval'}]}).calls)
  assert.ok(context({...data,workflows:[{id:'p',anchor:'w:p',draft:[{}]}]}).calls)
  assert.ok(!context({...data,workflows:[{id:'p',anchor:'w:p',draft:[{}],archived:true}]}).calls)
  for(const qa of [{qaProgress:{active:true}},{qaProgress:{tone:'hold'}},{qaDiscovery:{}},{qaDraft:{}}]){
    const view=context({...data,...qa,unread:2})
    assert.ok(!view.browser&&!view.calls&&view.attention)
  }
})

test('tab navigation isolates the selected view without moving focus or scrolling into another section',()=>{
  const f=fixture(),data=room()
  const tool=key=>find(view,'data-at88-tool',key)
  const action=key=>find(view,'data-action',key).props.onClick()
  let view=f.pane(data)
  assert.equal(find(view,'data-action','home').props['aria-pressed'],true)
  assert.ok(tool('calls').props['data-hidden']&&tool('attention').props['data-hidden'])
  assert.ok(tool('members'))
  action('calls')
  view=f.pane(data)
  assert.equal(tool('calls').props['data-hidden'],false)
  let opens=0,focus=0,scrolls=0
  const heading={getAttribute:()=>String(opens>0),click:()=>opens++,focus:()=>focus++,scrollIntoView:()=>scrolls++}
  find(view,'className','at9-scroll').props.ref.current={querySelector:sel=>{
    assert.match(sel,/^.+files/)
    return {querySelector:()=>heading}
  }}
  action('files');action('files')
  assert.equal(opens,1)
  assert.equal(focus,0)
  assert.equal(scrolls,0)
  view=f.pane(data)
  assert.equal(find(view,'data-action','files').props['aria-pressed'],true)
  assert.ok(!tool('files').props.hidden&&tool('calls').props.hidden&&tool('repo').props.hidden)
  assert.ok(!tool('members'))
  action('overview')
  view=f.pane(data)
  assert.ok(nodes(view).some(n=>n.type==='GroupOverview'&&n.props.active))
  assert.ok(tool('calls').props.hidden&&tool('files').props.hidden)
  assert.equal(find(view,'data-action','overview').props['aria-pressed'],true)
  action('tools')
  view=f.pane(data)
  assert.ok(!find(view,'data-action','browser')&&find(view,'data-action','attention'))
  assert.ok(nodes(view).some(n=>n.type==='GroupOverview'&&!n.props.active))
  action('members')
  view=f.pane(data)
  assert.ok(tool('members')&&tool('calls').props.hidden&&tool('files').props.hidden)
  assert.equal(find(view,'data-action','tools').props['aria-pressed'],true)
  action('home')
  view=f.pane({...data,projects:[{run:'r',execution:{monitor:{level:'warning'}}}]},{remember:'u:1'})
  assert.ok(!tool('notes').props['data-hidden']&&!tool('attention').props['data-hidden'])
  for(const props of [{canPost:false},{kind:'task'},{bindingId:null},{denied:'不可用'}]){
    const inactive=fixture().pane({...data,...props})
    assert.ok(!find(inactive,'aria-label','团队视图'))
    assert.ok(!find(inactive,'className','at60-mode'))
  }
})

test('overview inbox opens when needed and respects manual collapse across updates',()=>{
  const f=fixture(),data={...room(),projects:[{run:'r',status:'approval'}]}
  assert.equal(f.inbox(room()).props.hidden,true)
  assert.equal(f.inbox(data).props.hidden,false)
  const pending=()=>find(f.inbox(data),'data-at81-list','pending')
  assert.ok(pending())
  find(f.inbox(data),'aria-expanded',true).props.onClick()
  assert.ok(!pending())
  find(f.inbox(data),'aria-expanded',false).props.onClick()
  assert.ok(pending())
})

test('138 a room refresh keeps the active tab only for this binding and navigation',()=>{
  const streams=new Map([['s',{}]])
  const render=(patch={},nav=3)=>fixture(new Map(),streams).pane({...room(),...patch},{},nav)
  const active=tree=>nodes(tree).find(n=>n.props['data-at97-view'])?.props['data-at97-view']
  find(render(),'data-action','calls').props.onClick()
  assert.equal(active(render()),'calls')
  assert.equal(active(render({bindingId:'b2'})),'home')
  assert.equal(active(render({},4)),'home')
  streams.set('s',{})
  assert.equal(active(render()),'home')
})
