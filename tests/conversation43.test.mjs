import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const script=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
function part(start,end){
  const i=script.indexOf(start),j=script.indexOf(end,i)
  assert.ok(i>0&&j>i,start)
  return script.slice(i,j)
}
const sid='root'
function room(){
  const data={sessionId:sid,kind:'team',team:'T',bindingId:'B',canPost:true,active:true,leader:'lead',
    members:[{id:'lead',name:'主编',enabled:true,isLeader:true},{id:'writer',name:'作者',enabled:true}],projects:[],group:[]}
  for(const [i,run] of ['A','B','C'].entries()){
    const direct=run==='C',anchor=(direct?'r:':'u:')+run,thread='thread-'+run
    const base={run,thread,anchor},seq=10*i+3
    const receipt={accepted:true,acceptedAt:10*i+2,state:'done',replySeq:seq,version:'revision-'+run,actions:[]}
    data.projects.push({...base,kind:direct?'mention':'group',member:'writer',status:'done',receipt})
    if(!direct)data.group.push({key:anchor,mine:true,name:'我',text:'同样的问题',time:i*10})
    data.group.push({...base,key:'m:'+(seq-2),kind:'user',text:'委派 '+run,mine:direct,agent:direct?undefined:'lead',
      name:direct?'我':'主编',time:10*i+1,version:0},
    {...base,key:'p:'+run,kind:'progress',agent:'writer',name:'作者',text:'进展 '+run,time:10*i+2,version:0},
    {...base,key:'m:'+seq,kind:'reply',agent:'writer',name:'作者',text:'交付 '+run,time:10*i+3,version:0,
      ...(direct?{media:[{name:'目录.md',index:0}]}:{})})
  }
  data.group.push({key:'a:b',agent:'lead',originKey:'u:B',text:'确认 B'},
    {key:'a:second',agent:'lead',replyTo:'u:B',text:'总结 B'},
    {key:'a:first',agent:'lead',replyTo:'u:A',text:'总结 A'},
    {key:'a:unknown',agent:'lead',text:'未关联的正文'})
  return data
}
function running(data,i){
  const p=data.projects[i]
  p.status='running'
  Object.assign(p.receipt,{state:'accepted',actions:['supplement'],replySeq:null})
  return p
}
const h=(type,props,...children)=>({type,props:props||{},children})
const box=(className,...children)=>h('div',{className},...children)
const btn=(label,onClick,className,disabled)=>h('button',{className,onClick,disabled},label)
const all=x=>Array.isArray(x)?x.flatMap(all):x?.type?[x,...all(x.children)]:[]
const by=(tree,name)=>all(tree).filter(n=>n.props.className?.split(' ').includes(name))
const plain=x=>JSON.parse(JSON.stringify(x))

function fixture(data){
  const streams=new Map([[sid,{view:{data}}]]),local=new Map(),calls=[],commands=[]
  let cursor=0
  const hooks=[]
  const state=(v,ref=false)=>{
    const i=cursor++
    if(!(i in hooks))hooks[i]=ref?{current:v}:v
    return ref?hooks[i]:[hooks[i],next=>{hooks[i]=typeof next==='function'?next(hooks[i]):next}]
  }
  const noop=()=>{}
  const f=runInNewContext(part('const messageText=m=>','function DeliveryFiles(')+
    part('function Delegation58(','function NativeGroupActions(')+part('function GroupReceipt(','function GroupRows(')+
    ';({teamRounds37,scope43,display43,change43,branch43,GroupMenu,GroupFeed,filter43,locate43,excluded43,process43,collapsed43,mergedRows58})',{
      streams,localStorage:{getItem:k=>local.get(k),setItem:(k,v)=>local.set(k,v)},fire:noop,refresh:noop,
      h,box,span:box,btn,React:{Fragment:'fragment'},face:noop,format:noop,dutyOf:noop,tick:noop,statusName:s=>s,runBars:noop,
      useState:state,useRef:v=>state(v,true),onLayout:noop,useEffect:noop,MarkdownText:null,DeliveryFiles:'files',deliveryEntries:m=>m.deliveries,
      newMessageId:()=>'nonce',mentionCommand:'agentteams-mention',mayPost:d=>d.canPost,latest:()=>streams.get(sid).view.data,
      createPortal:x=>x,document:{body:{}},ctx:{sessions:{binding:()=>({})},remote:{commands:{execute:async(id,cmd)=>{
        commands.push({id,...JSON.parse(cmd.slice(cmd.indexOf(' ')+1))})
        return {ok:true,value:{result:{kind:'success'}}}
      }}}},
      api:async(action,p)=>{calls.push(plain({action,...p}));return {noteId:'note',...p}}
    })
  const menu=item=>{
    const render=()=>{cursor=0;return f.GroupMenu({sid,data,item})}
    const click=async cls=>{
      const b=by(render(),cls)[0]
      assert.ok(b&&!b.props.disabled,cls)
      await b.props.onClick()
    }
    const write=value=>all(render()).find(n=>n.type==='textarea').props.onChange({target:{value}})
    return {render,click,write}
  }
  return {...f,local,streams,commands,calls,menu,feed:anchor=>f.GroupFeed({sid,data,anchor,direct:anchor.startsWith('r:')?anchor.slice(2):undefined})}
}

test('only confirmed dispatches combine, even with identical prompts, reversed receipts and partial chat windows',()=>{
  const d=room()
  for(const p of d.projects)Object.assign(p,{sender:'lead',dispatchState:'done'})
  const f=fixture(d),index=f.teamRounds37(d)
  assert.equal(index.rounds.get('r:C').dispatch58,undefined)
  const row=(kind,turn,key,anchor)=>({dataset:{chatFlowKind:kind,chatTurn:turn},
    querySelector:s=>s.startsWith('.at18-')?key&&{dataset:{groupMessage:key}}:anchor&&{dataset:{at58Anchor:anchor,at43cAnchor:anchor}}})
  const a=row('user','1','u:A','u:A'),b=row('user','2','u:B','u:B')
  const trigger=row('turn-trigger','3',null,'u:A'),step=row('assistant-step','3'),tail=row('turn-tail','3','a:first')
  assert.equal(f.mergedRows58([b,trigger,step,tail],index).size,0)
  assert.equal(f.mergedRows58([a,b,trigger,step,tail],index).size,0)
  const ack=row('turn-tail','2','a:b')
  assert.deepEqual([...f.mergedRows58([a,b,trigger,step,tail,ack],index)],[ack])
  for(const risky of [row('steering','3'),row('approval','3'),row('turn-error','3'),row('user','3','u:B')])
    assert.equal(f.mergedRows58([a,b,trigger,step,risky,tail],index).size,0)
  const card=f.feed('u:A')
  assert.equal(card.type.name,'Delegation58')
  const rendered=card.type(card.props)
  assert.deepEqual(by(rendered,'at9-plain').map(n=>n.children[0]),[])
  assert.equal(by(rendered,'at62-latest').length,1)
  const messages=[a,b,trigger,step,tail,ack]
  assert.equal(f.mergedRows58(messages,index,'a:b').size,0)
  assert.deepEqual([...f.mergedRows58(messages,index,'a:first')],[ack])
  const bCard=f.feed('u:B')
  const source=by(bCard.type(bCard.props),'at9-link').find(n=>n.children[0]==='查看原消息')
  source.props.onClick()
  const view=f.display43(sid,d)
  assert.equal(view.jump.original,true)
  assert.equal(view.jump.key,'a:b')
  assert.equal(f.feed('u:A').type.name,'Delegation58')
})
test('delegation banner exposes acknowledgement, progress, approval and summary without hiding a final',()=>{
  const render=(status,dispatchState,receipt={})=>{
    const data=room()
    const p=running(data,1)
    Object.assign(p,{sender:'lead',status,dispatchState})
    Object.assign(p.receipt,receipt)
    data.group=data.group.filter(m=>m.replyTo!=='u:B')
    const f=fixture(data)
    const card=f.feed('u:B')
    return card.type(card.props)
  }
  const runningCard=render('running','pending')
  assert.equal(by(runningCard,'at61-progress')[0].props['data-phase'],'busy')
  assert.equal(by(runningCard,'at61-target')[0].children[0],'已委派给 作者')
  assert.equal(by(runningCard,'at9-plain')[0].children[0],'确认 B')
  assert.equal(by(runningCard,'at61-toggle').length,0)
  const state=(...args)=>by(render(...args),'at61-phase')[0].children[0].children[0]
  assert.equal(state('approval','pending'),'等待你的审批')
  assert.equal(state('done','pending'),'等待负责人汇总')
  assert.equal(state('done','failed'),'负责人汇总未完成')
  assert.equal(state('cancelled','cancelled'),'已停止')
  assert.equal(state('running','pending',{paused:true}),'后续分工已暂停')
  assert.equal(state('recovering','pending'),'正在恢复')
})
test('leave direct, unverified, deleted and workflow messages in their own views',()=>{
  for(const patch of [{},{sender:'lead'},{sender:'writer',dispatchState:'done'},{sender:'lead',dispatchState:'done',parent:'other'}]){
    const d=room();Object.assign(d.projects[0],patch)
    assert.equal(fixture(d).teamRounds37(d).rounds.get('u:A').dispatch58,undefined)
  }
  for(const workflow of [true,false]){
    const d=room();Object.assign(d.projects[0],{sender:'lead',dispatchState:'done'})
    if(workflow)d.workflows=[{anchor:'u:A',state:'done'}]
    else d.group[0].deleted=true
    assert.equal(fixture(d).teamRounds37(d).rounds.get('u:A').dispatch58,undefined)
  }
})

test('menu shows all six reactions directly, highlights the current choice and toggles it by key',async()=>{
  const d=room(),f=fixture(d),item=d.group[1]
  item.emoji='🎉'
  const m=f.menu(item)
  await m.click('at18-more')
  const options=all(m.render()).filter(x=>x.props.role==='menuitemcheckbox')
  assert.equal(options.length,6)
  const button=options.find(x=>x.props['aria-checked'])
  assert.equal(button.props.title,'取消庆祝')
  await button.props.onClick()
  assert.equal(f.calls[0].key,item.key)
  assert.equal(f.calls[0].emoji,'🎉')
})

test('duplicate prompts, notices and replies are resolved by durable keys, anchor, run and thread',()=>{
  const d=room(),f=fixture(d)
  d.group.push({...d.group[1],key:'m:wrong',thread:'thread-B'})
  const original=structuredClone(d),index=f.teamRounds37(d)
  assert.equal(index.owners.get('a:first').anchor,'u:A')
  assert.equal(index.owners.get('a:second').anchor,'u:B')
  assert.equal(index.owners.get('a:b').anchor,'u:B')
  assert.equal(index.owners.get('p:B').anchor,'u:B')
  assert.equal(index.owners.get('m:23').prompt.key,'m:21')
  assert.equal(index.owners.has('a:unknown'),false)
  assert.equal(index.owners.has('m:wrong'),false)
  assert.equal(f.branch43(sid,d,d.group.at(-1)),undefined)
  assert.deepEqual(d,original)
})

test('a supplement quotes a real progress row and stays pinned to A when the same person is working on B',async()=>{
  const d=room(),a=running(d,0)
  running(d,1)
  const f=fixture(d),menu=f.menu(d.group.find(m=>m.key==='p:A'))
  await menu.click('at18-more')
  await menu.click('at18-reply')
  menu.write('请补充页码。')
  assert.ok(all(menu.render()).find(n=>n.type==='select').props.disabled)
  await menu.click('at18-submit')
  assert.deepEqual(f.calls,[{action:'groupControl',op:'supplement',session:sid,team:'T',bindingId:'B',
    thread:a.thread,run:'A',member:'writer',version:'revision-A',text:'请补充页码。',confirmed:true}])
  assert.equal(f.commands.length,0)
})

test('completion, a replacement, a different binding or a new version cannot silently reroute a draft',async()=>{
  for(const mutate of [
    d=>d.projects[0].status='done',d=>d.projects[0].receipt.nextRun='B',d=>d.bindingId='changed',
    d=>d.team='other',d=>d.projects[0].receipt.version='changed',d=>d.members[1].enabled=false,
    d=>d.group[1].version++,d=>d.group[1].deleted=true,d=>d.projects[0].thread='thread-B'
  ]){
    const d=room()
    running(d,0);running(d,1)
    const f=fixture(d),menu=f.menu(d.group[1])
    await menu.click('at43c-follow')
    menu.write('保留草稿')
    const fresh=structuredClone(d)
    mutate(fresh)
    f.streams.get(sid).view.data=fresh
    await menu.click('at18-submit')
    assert.equal(f.commands.length+f.calls.length,0)
    assert.equal(all(menu.render()).find(n=>n.type==='textarea').props.value,'保留草稿')
    assert.equal(by(menu.render(),'at9-error').length,1)
  }
})

test('continuing an older reply creates a new quoted task addressed to its original member',async()=>{
  const d=room()
  running(d,1)
  const item={...d.group.find(m=>m.key==='m:3'),key:'m:2',text:'较早交付',version:8}
  d.group.push(item)
  const f=fixture(d),menu=f.menu(item)
  await menu.click('at43c-follow')
  menu.write('用同样的格式更新')
  await menu.click('at18-submit')
  assert.deepEqual(f.commands,[{id:sid,target:'writer',targetName:'作者',team:'T',bindingId:'B',
    text:'用同样的格式更新',quote:{key:'m:2',version:8,kind:'reply'},requestId:'nonce'}])
  assert.equal(f.calls.length,0)
})

test('brief mode retains direct deliveries, files, leader answers, intervention and unresolved issues',()=>{
  const d=room()
  d.group.push({...d.group[1],key:'m:50',mine:true,kind:'intervention',text:'补充要求'})
  const f=fixture(d),view=f.display43(sid,d)
  assert.equal(view.mode,undefined)
  assert.equal(by(f.feed('u:A'),'at37-accepted').length,0)
  const a=f.feed('u:A'),c=f.feed('r:C')
  assert.equal(by(a,'at18-request').length,0)
  assert.ok(all(a).some(n=>n.props['data-group-message']==='m:50'))
  assert.equal(by(a,'at18-result').length,0)
  assert.equal(by(c,'at18-own').length,1)
  assert.equal(by(c,'at18-result').length,1)
  assert.ok(all(c).some(n=>n.type==='files'&&n.props.item.media[0].name==='目录.md'))
  assert.equal(by(c,'at37-accepted').length,0)
  for(const status of ['approval','blocked','rejected','queued','running','interrupted']){
    const changed=room()
    changed.projects[0].status=status
    assert.equal(f.collapsed43(f.teamRounds37(changed).rounds.get('u:A'),view),false)
  }
  f.filter43(sid,d,'u:A')
  assert.equal(by(f.feed('u:A'),'at43c-progress').length,1)
  f.locate43(sid,d,'m:13')
  assert.equal(view.only,null)
  assert.equal(view.jump.key,'m:13')
  assert.equal(by(f.feed('u:B'),'at18-result').length,1)
  f.filter43(sid,d,'r:C')
  assert.equal(view.only,'r:C')
  assert.equal(by(f.feed('r:C'),'at43c-progress').length,1)
})

test('stored legacy modes are ignored and manual expansion and focus reset on remount',()=>{
  const d=room(),f=fixture(d)
  const oldKey='agentteams.chat.mode.'+f.scope43(sid,d)
  f.local.set(oldKey,'detail')
  assert.equal(by(f.feed('u:A'),'at37-accepted').length,0)
  f.local.set(oldKey,'team')
  f.filter43(sid,d,'u:B')
  f.streams.set(sid,{view:{data:d}})
  const restored=f.display43(sid,d)
  assert.equal(restored.mode,undefined)
  assert.equal(restored.folds.size,0)
  assert.equal(by(f.feed('u:A'),'at37-accepted').length,0)
  assert.equal(restored.only,undefined)
  assert.equal(restored.jump,undefined)
  for(const patch of [{team:'different'},{bindingId:'different'}]){
    const other={...d,...patch}
    f.streams.get(sid).view.data=other
    assert.equal(f.display43(sid,other).folds.size,0)
    assert.equal(f.display43(sid,d),undefined)
  }
  for(const patch of [{kind:'task'},{canPost:false},{denied:'denied'},{sessionId:'other'},{pending:true},{active:false},{bindingId:null}])
    assert.equal(f.scope43(sid,{...d,...patch}),null)
})

const hostRow=(kind,turn,key,anchor,part)=>({
  dataset:{chatFlowKind:kind,chatTurn:turn,chatGroupPart:part,chatNodeKey:kind+'-'+turn},
  querySelector(selector){
    if(selector.includes('at18-native'))return key?{dataset:{groupMessage:key}}:null
    if(selector.includes('at43c-anchor'))return anchor?{dataset:{at43cAnchor:anchor}}:null
  }
})

test('filtering one problem handles shared turns, late summaries, a command, and live text without a durable tail',()=>{
  const d=room(),f=fixture(d),index=f.teamRounds37(d)
  const first=hostRow('user',1,'u:A'),prior=hostRow('assistant-step',1),second=hostRow('steering',1,'u:B')
  const confirmation=hostRow('assistant-step',1),tail=hostRow('turn-tail',1,'a:b')
  const one=[hostRow('turn-trigger',2,null,'u:A'),hostRow('assistant-step',2),hostRow('turn-tail',2,'a:first')]
  const two=[hostRow('turn-trigger',3,null,'u:B'),hostRow('assistant-step',3),hostRow('turn-tail',3,'a:second')]
  const live=hostRow('assistant-step',4),recycled=hostRow('assistant-step',3)
  const direct=hostRow('command',null,null,'r:C'),unknown=hostRow('command',null)
  const rows=[first,prior,second,confirmation,tail,...one,...two,recycled,live,direct,unknown]
  const excluded=f.excluded43(rows,index,'u:A')
  for(const node of [first,prior,...one,recycled,live,unknown])assert.equal(excluded.has(node),false)
  for(const node of [second,confirmation,tail,...two,direct])assert.equal(excluded.has(node),true)
  assert.equal(f.excluded43(rows,index,'u:not-here').size,0)
    const inherited=[hostRow('turn-trigger',5,null,'u:B'),hostRow('assistant-step',5),hostRow('turn-tail',5,'a:forked')]
    assert.equal(f.excluded43(inherited,index,'u:A').size,3)
    assert.equal(f.excluded43(inherited,index,'u:B').size,0)
})

test('a shared reasoning and response key cannot hide a leader answer, pending input, approval, tool error or live step',()=>{
  const d=room(),f=fixture(d),index=f.teamRounds37(d)
  const nodes=new Map(),rows=[]
  const add=(kind,turn,data,part,key)=>{
    const row=hostRow(kind,turn,key,null,part)
    rows.push(row)
    nodes.set(row.dataset.chatNodeKey,{kind,data})
    return row
  }
  const reasoning=add('assistant-step',1,{status:'settled'},'reasoning')
  const body=add('assistant-step',1,{status:'settled'},'response')
  const single=add('assistant-step',1,{status:'settled'})
  assert.equal(reasoning.dataset.chatNodeKey,body.dataset.chatNodeKey)
  const process=add('turn-process',1,{}),tool=add('tool-call',1,{root:{isError:false,content:[]}})
  const injected=add('context',1,{source:{kind:'runtime-context'}})
  const receipt=add('context',2,{source:{kind:'agentteams-group-result'}})
  const live=add('assistant-step',3,{status:'streaming'},'reasoning')
  const input=add('steering',1,{}),approval=add('approval',2,{})
  const failedProcess=add('turn-process',2,{}),failed=add('tool-call',2,{root:{isError:true,content:[]}})
  const error=add('turn-error',2,{})
  add('turn-tail',1,{},null,'a:first')
  add('turn-tail',2,{},null,'a:second')
  assert.equal(f.process43(rows,index,undefined).size,0)
  const hidden=f.process43(rows,index,nodes)
  for(const row of [body,single,receipt,live,input,approval,failedProcess,failed,error])assert.equal(hidden.has(row),false)
  for(const row of [reasoning,process,tool,injected])assert.equal(hidden.has(row),true)
})

test('the original question is looked up independently of a quote source and a repeated member name',async()=>{
  const d=room(),f=fixture(d)
  const m=d.group.find(m=>m.key==='m:21')
  m.sourceKey='m:3'
  const menu=f.menu(d.group.find(m=>m.key==='m:23'))
  await menu.click('at18-more')
  await menu.click('at18-origin')
  const view=f.display43(sid,d)
  assert.equal(view.jump.key,'m:21')
  by(f.feed('r:C'),'at43c-ref')[0].props.onClick()
  assert.equal(view.jump.key,'m:3')
  await menu.click('at18-more')
  await menu.click('at18-filter')
  assert.equal(view.only,'r:C')
  f.filter43(sid,d,null)
  assert.equal(view.only,null)
})
