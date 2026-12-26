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
function fixture(storage=new Map()){
  const localStorage={getItem:key=>storage.get(key),setItem:(key,v)=>storage.set(key,v),removeItem:key=>storage.delete(key)}
  let i=0
  const state=[]
  const useState=initial=>{
    const slot=i++
    if(!(slot in state))state[slot]=typeof initial==='function'?initial():initial
    return [state[slot],value=>state[slot]=typeof value==='function'?value(state[slot]):value]
  }
  const helpers=runInNewContext(source+'\n;({WorkspacePane,dailyContext88,useDaily60,LeaderInbox80})',{
    localStorage,teamRounds37,leaderInbox80,currentRun:s=>['approval','running','recovering'].includes(s),
    h,box,span:box,React:{Fragment:'fragment'},useState,useRef:v=>useState({current:v})[0],
    useEffect:noop,requestAnimationFrame:fn=>fn(),glyph:noop,directoryName:noop,routeLabel:noop,topics79:()=>[],
    ...Object.fromEntries(['Icon','GroupOverview','AttentionCenter','CallTree','RepositoryPanel','WorkspaceResources',
      'BrowserPanel','DeliveryCenter','Knowledge','Usage49','SelfAvatar','ReadingMode','ReviewOption59','AnswerMode55']
      .map(name=>[name,name]))
  })
  return {read:id=>{i=0;return helpers.useDaily60(id)},context:helpers.dailyContext88,
    pane:(data,options)=>{i=0;return helpers.WorkspacePane({sid:'s',data,options})},
    inbox:(data,daily)=>{i=0;return helpers.LeaderInbox80({sid:'s',data,daily})}}
}

test('daily is the workspace default, preserves explicit full and old pins, handles unavailable storage',()=>{
  const storage=new Map([['agentteams.panel60.old',JSON.stringify({daily:false,pins:['plans','calls','x',null]})],
    ['agentteams.panel60.bad','{']])
  const f=fixture(storage)
  assert.equal(f.read('old').daily,false)
  assert.deepEqual([...f.read('old').pins],['calls'])
  for(const id of ['bad','new']){
    assert.equal(f.read(id).daily,true)
    assert.deepEqual([...f.read(id).pins],['members'])
  }
  f.read('new').change({daily:false,pins:[]})
  assert.deepEqual(JSON.parse(storage.get('agentteams.panel60.new')),{daily:false,pins:[]})
  assert.equal(fixture(storage).read('new').daily,false)
  const blocked=fixture(null)
  blocked.read('w').change({daily:false})
  assert.equal(blocked.read('w').temporary,true)
  assert.equal(blocked.read('w').daily,false)
  assert.equal(blocked.read('other').daily,true)
})

test('only the latest live request suggests tools and unrelated late replies cannot replace its files',()=>{
  const {context}=fixture()
  const old={key:'u:1',mine:true,time:1,text:'查看项目资源与知识库，做回归测试'}
  const now={key:'u:2',mine:true,time:2,text:'统计成员用量'}
  const file={key:'a:2',originKey:now.key,time:3,deliveries:[{name:'本轮'}]}
  const late={key:'a:1',originKey:old.key,time:4,deliveries:[{name:'旧轮'}]}
  const first=context({...room(),group:[old]})
  assert.ok(first.browser&&first.repo&&first.notes)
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
    assert.ok(view.browser&&view.calls&&view.attention)
  }
})

test('daily shortcuts open the existing sections, keep alarms and respect explicit navigation and full mode',()=>{
  const f=fixture(),data=room()
  const tool=key=>find(view,'data-at88-tool',key)
  const action=key=>find(view,'data-action',key).props.onClick()
  let view=f.pane(data)
  assert.equal(view.props['data-at88-view'],'daily')
  assert.ok(tool('calls').props['data-hidden']&&tool('attention').props['data-hidden'])
  assert.ok(tool('members'))
  action('calls')
  view=f.pane(data)
  assert.equal(tool('calls').props['data-hidden'],false)
  let opens=0,focus=0
  const heading={getAttribute:()=>String(opens>0),click:()=>opens++,focus:()=>focus++,scrollIntoView:noop}
  find(view,'className','at9-scroll').props.ref.current={querySelector:sel=>{
    assert.match(sel,/^.+files/)
    return {querySelector:()=>heading}
  }}
  action('files');action('files')
  assert.equal(opens,1)
  assert.equal(focus,2)
  action('overview')
  view=f.pane(data)
  assert.ok(nodes(view).some(n=>n.type==='GroupOverview'))
  action('tools')
  view=f.pane(data)
  assert.ok(find(view,'data-action','browser')&&find(view,'data-action','attention'))
  view=f.pane({...data,projects:[{run:'r',execution:{monitor:{level:'warning'}}}]},{remember:'u:1'})
  assert.ok(!tool('notes').props['data-hidden']&&!tool('attention').props['data-hidden'])
  find(view,'key','完整').props.onClick()
  view=f.pane(data)
  assert.equal(view.props['data-at88-view'],'full')
  assert.ok(!tool('repo').props['data-hidden']&&!find(view,'data-action','files'))
  for(const props of [{canPost:false},{kind:'task'},{bindingId:null},{denied:'不可用'}]){
    const inactive=fixture().pane({...data,...props})
    assert.equal(inactive.props['data-at88-view'],'full')
    assert.ok(!find(inactive,'className','at60-mode'))
  }
})

test('switching to full keeps a daily inbox editor mounted after the user interacts with it',()=>{
  const f=fixture(),data={...room(),projects:[{run:'r',status:'approval'}]}
  assert.equal(f.inbox(room(),true).props.hidden,true)
  assert.equal(f.inbox(data,true).props.hidden,false)
  assert.ok(!find(f.inbox(data,false),'data-at81-list','pending'))
  find(f.inbox(data,true),'data-at81-list','pending').props.onChange()
  assert.ok(find(f.inbox(data,false),'data-at81-list','pending'))
})
