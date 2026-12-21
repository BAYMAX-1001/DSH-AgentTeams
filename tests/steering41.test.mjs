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
const sid='root'
const h=(type,props,...children)=>({type,props:props||{},children})
const span=(className,...children)=>h('span',{className},...children)
const btn=(label,onClick,className)=>h('button',{onClick,className},label)
const all=node=>Array.isArray(node)?node.flatMap(all):node?.type?[node,...all(node.children)]:[]
const text=node=>Array.isArray(node)?node.map(text).join(''):node?.type?text(node.children):typeof node==='string'?node:''
const byClass=(node,cls)=>all(node).filter(n=>n.props.className?.split(' ').includes(cls))

// DSH owns the row, the native copy button's parent, and the keyed Chat store.
// A store update and a DOM commit can arrive in either order.
function seats(){
  let changed,mutate
  class MutationObserver{
    constructor(callback){mutate=callback}
    observe(){}
    disconnect(){mutate=null}
  }
  const root={dataset:{conversationSession:sid},rows:[],querySelectorAll:()=>root.rows}
  const row=key=>({
    nodeType:1,dataset:{chatNodeKey:key,chatFlowKind:'steering'},seat:{},owner:root,
    closest(){return this.owner},matches(){return true},
    contains(el){return el===this||el===this.seat},
    querySelector(selector){return selector.includes('data-clock')?this.seat:this.nativeSlot}
  })
  const nodes=new Map(),renders=[]
  const chat={getSnapshot:()=>({nodes}),subscribe:fn=>{changed=fn;return ()=>{changed=null}}}
  const message=(key,messageId,kind='steering',source)=>nodes.set(key,{kind,data:{messageId,content:'相同内容',source}})
  const watch=runInNewContext(part('function watchGroupRows(','function GroupReceipt(')+';watchGroupRows',{MutationObserver})
  const start=()=>watch(root,sid,chat,targets=>renders.push(new Map(targets)))
  return {row,root,message,renders,start,current:()=>renders.at(-1),
    commit:()=>mutate?.([{type:'attributes',target:root}]),publish:()=>changed?.(),
    mount:el=>mutate?.([{type:'childList',addedNodes:[el],removedNodes:[],target:root}]),
    stopped:()=>!changed&&!mutate}
}

test('steering seats require exact durable IDs, deduplicate mirrors and survive DOM or store arriving first',()=>{
  const f=seats(),{row,root,message}=f
  const a=row('k1'),b=row('k2'),outside=row('k3'),native=row('k4')
  outside.owner={dataset:{conversationSession:'other'}}
  native.nativeSlot={}
  root.rows=[a,row('k1'),row('pending'),outside,native,row('user')]
  message('k1','first');message('k2','second');message('k3','other');message('k4','native')
  message('user','ordinary','user')
  const stop=f.start()
  assert.deepEqual([...f.current().keys()],['first'])
  assert.equal(f.current().get('first').seat,a.seat)
  root.rows.push(b);f.mount(b)
  assert.equal(f.current().get('second').seat,b.seat)
  const count=f.renders.length
  for(let i=0;i<30;i++)f.publish()
  assert.equal(f.renders.length,count,'streaming chunks keep the mounted menus')
  message('pending','late');f.publish()
  assert.deepEqual([...f.current().keys()],['first','late','second'])
  stop()
  assert.ok(f.stopped())
})

test('recycling, remounting, changing sessions and reloading move or release the right portals',()=>{
  const f=seats(),{root,row,message}=f
  message('k1','one');message('k2','two')
  const a=row('k1')
  root.rows=[a]
  const stop=f.start()
  a.dataset.chatNodeKey='k2';f.commit()
  assert.deepEqual([...f.current().keys()],['two'])
  a.seat={};f.commit()
  assert.equal(f.current().get('two').seat,a.seat)
  root.rows=[];f.commit()
  assert.equal(f.current().size,0)
  const b=row('k1')
  root.rows=[b];f.mount(b)
  assert.equal(f.current().get('one').seat,b.seat)
  root.dataset.conversationSession='other';f.commit()
  assert.equal(f.current().size,0)
  stop()
  root.dataset.conversationSession=sid
  f.start()()
  assert.equal(f.current().get('one').seat,b.seat)
})

test('only our notice rows receive a public reply label, preserving other DSH triggers and injected context',()=>{
  const f=seats(),{root,row,message}=f
  const source={kind:'agentteams-group-result',form:'notice',anchor:'u:first'}
  root.rows=['task','other','context','missing'].map(key=>{
    const r=row(key)
    r.dataset.chatFlowKind=key==='context'?'context':'turn-trigger'
    message(key,undefined,r.dataset.chatFlowKind,key==='other'?{...source,kind:'other'}:
      key==='missing'?{...source,anchor:undefined}:source)
    return r
  })
  const stop=f.start()
  assert.deepEqual([...f.current().keys()],['notice:task','notice:context'])
  assert.equal(f.current().get('notice:task').seat,root.rows[0])
  assert.equal(f.current().get('notice:task').anchor,'u:first')
  stop()
})

const room=()=>({
  sessionId:sid,kind:'team',canPost:true,leader:'lead',
  members:[{id:'lead',name:'负责人',isLeader:true},{id:'author',name:'作者'}],
  group:['first','second'].flatMap((run,i)=>[
    {key:'u:'+run,mine:true,time:10*i,text:'相同内容'},
    {key:'m:'+(2*i),kind:'user',agent:'lead',name:'负责人',anchor:'u:'+run,run,time:10*i+1,text:'任务 '+run},
    {key:'m:'+(2*i+1),kind:'reply',agent:'author',name:'作者',anchor:'u:'+run,run,time:10*i+3,text:'结果 '+run}
  ]),
  projects:['first','second'].map((run,i)=>({run,thread:'t'+i,member:'author',name:'作者',anchor:'u:'+run,
    status:'done',receipt:{accepted:true,acceptedAt:10*i+2,state:'done',replySeq:2*i+1}}))
})

function actions(data){
  const host={dataset:{conversationSession:sid}},row={isConnected:true,closest:()=>host}
  const noop=()=>null,opened=[]
  let cursor
  const api=runInNewContext(part('const roundCache37=','function DeliveryFiles(')+
    part('function GroupFeed(','for(const [role,mine]')+part('function GroupReceipt(','function GroupRows(')+
    ';({NativeGroupActions,teamRounds37,safeTail37,GroupReceipt})',{
      React:{Fragment:'fragment'},h,btn,span,box:span,GroupMenu:'menu',DeliveryFiles:'files',
      useState:()=>[cursor++?row:sid,noop],useRef:noop,useEffect:noop,onLayout:noop,useStyles:noop,
      useRoom:()=>({data}),createPortal:(child,target)=>h('portal',{target},child),
      face:noop,dutyOf:noop,format:noop,tick:noop,MarkdownText:null,openPanel:(id,options)=>opened.push([id,options.message,options.run])
    })
  const render=(messageId,mine=true)=>{
    cursor=0
    const view=api.NativeGroupActions({sid,messageId,mine})
    const group=all(view).find(n=>n.type.name==='GroupFeed')
    return {view,feed:group?.type(group.props)}
  }
  return {...api,row,host,render,opened}
}

test('a steering menu, assignment, acceptance, result and its actions stay on the second run of the same member',()=>{
  const data=room(),f=actions(data)
  const {view,feed}=f.render('second')
  assert.equal(all(view).find(n=>n.type==='menu').props.item.key,'u:second')
  assert.equal(all(view).find(n=>n.type==='portal').props.target,f.row)
  for(const cls of ['at18-request','at37-accepted','at18-result'])assert.equal(byClass(feed,cls).length,1)
  assert.deepEqual(all(feed).filter(n=>n.type==='menu').map(n=>n.props.item.key),['m:2','m:3'])
  assert.match(text(feed),/任务 second.*收到委派.*已执行完毕.*结果 second/)
  assert.doesNotMatch(text(feed),/first/)
  data.projects[1].receipt.replySeq=1
  assert.doesNotMatch(text(f.render('second').feed),/已执行完毕/)
  f.host.dataset.conversationSession='other'
  assert.equal(f.render('second').feed,undefined)
})

test('a late leader summary links only to its original question and never hides a prior answer in a shared turn',()=>{
  const data=room()
  data.group[0].text='小医仙'
  data.group[3].text='云韵'
  data.group.push({key:'a:b',agent:'lead',text:'介绍云韵'},
    ...Array.from({length:6},(_,i)=>({key:'u:'+i,mine:true,text:'新消息'})),
    {key:'a:a',agent:'lead',replyTo:'u:first',text:'介绍小医仙'},
    {key:'a:absent',agent:'lead',replyTo:'u:missing',text:'无锚点'})
  const f=actions(data),{tails,rounds}=f.teamRounds37(data)
  assert.equal(tails.get('a:a'),rounds.get('u:first'))
  assert.equal(tails.get('a:b'),rounds.get('u:second'))
  assert.equal(tails.has('a:absent'),false)
  assert.equal(rounds.get('u:first').compact,false)
  const receipt=()=>f.GroupReceipt({sid,data,anchor:tails.get('a:a').anchor})
  const link=byClass(receipt(),'at9-link')[0]
  assert.equal(text(link),'回复「小医仙」')
  link.props.onClick()
  assert.deepEqual(f.opened,[[sid,'u:first','first']])
  data.group[0].deleted=true
  assert.equal(text(receipt()),'团队任务回执')
  f.row.dataset={chatTurn:'1'}
  f.row.previousElementSibling={dataset:{chatTurn:'1',chatFlowKind:'steering'}}
  assert.equal(f.safeTail37(f.row,sid),false)
})

test('idle leader leaves native input and @ claims intact while management opens the intended background run',()=>{
  const data=room(),calls=[]
  const input={phase:'plain',draft:'新问题'}
  const render=runInNewContext(part('function BusyTeamInput(','function watchGroupRows(')+';BusyTeamInput',{
    h,span,btn,openRun:(id,p)=>calls.push([id,p.run]),openPanel:id=>calls.push([id])
  })
  const view=()=>render({sid,data,input,running:false,useAccess:()=>true})
  assert.equal(view(),null)
  const start=p=>Object.assign(p,{status:'running',receipt:{actions:['supplement']}})
  start(data.projects[1])
  assert.match(text(view()),/作者 正在执行.*负责人.*新建分工.*管理任务/)
  assert.equal(byClass(view(),'at40-steer').length,0)
  byClass(view(),'at40-manage')[0].props.onClick()
  assert.equal(input.draft,'新问题')
  Object.assign(input,{phase:'claimed',claim:{name:'agentteams-author'}})
  assert.match(text(view()),/已点名 作者，发送会新建分工/)
  start(data.projects[0])
  assert.match(text(view()),/作者 正在执行 2 项分工/)
  byClass(view(),'at40-manage')[0].props.onClick()
  assert.deepEqual(calls,[[sid,'second'],[sid]])
})

test('the room keeps polling running or queued background members without a live leader turn',async()=>{
  const data=room(),st={listeners:new Set([()=>{}])},delays=[]
  const refresh=runInNewContext(part('const refresh=async(sid,force=false)','function useRoom(')+';refresh',{
    streams:new Map([[sid,st]]),disposed:false,document:{hidden:false},api:async()=>data,
    currentRun:status=>status==='running',isWorkspace:()=>true,clearTimeout(){},setTimeout:(_,ms)=>delays.push(ms)
  })
  for(const status of ['queued','running','done']){
    data.projects[0].status=status
    await refresh(sid)
  }
  assert.deepEqual(delays,[1200,1200,20000])
})
