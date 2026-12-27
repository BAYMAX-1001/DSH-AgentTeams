import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {GroupChat} from '../plugin/group-chat.js'

const source=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
function part(start,end){
  const i=source.indexOf(start),j=source.indexOf(end,i)
  assert.ok(i>0&&j>i,start)
  return source.slice(i,j)
}
const sid='main',anchor='u:q'
const plain=value=>JSON.parse(JSON.stringify(value))
function room(){
  const projects=[],group=[{key:anchor,mine:true,text:'查一下订单'},{key:'u:other',mine:true,text:'查一下订单'}]
  for(const run of ['old','audit','new','plain']){
    const key=run==='plain'?'u:other':anchor
    const thread='t-'+run
    projects.push({run,thread,anchor:key,kind:'group',member:'dev',name:'开发',status:'done',receipt:{accepted:true},
      ...(run==='plain'?{}:{workflow:'workflow',node:run==='audit'?'B':'A'})})
    const id={run,thread,anchor:key,version:1}
    group.push({...id,key:'m:req-'+run,kind:'user',text:'排查',agent:'lead'},
      {...id,key:'p:'+run,kind:'progress',text:'处理中',agent:'dev'},
      {...id,key:'m:done-'+run,kind:'reply',text:'完成',agent:'dev'})
  }
  group.push({key:'a:new',agent:'lead',text:'汇总',replyTo:anchor,replySources:['m:done-new','m:done-audit']},
    {key:'a:old',agent:'lead',text:'汇总',replyTo:anchor,replySources:['m:done-old']},
    {key:'a:unlinked',agent:'lead',text:'其他回复'},
    {key:'u:add',mine:true,text:'继续',followup:{anchor,nextRun:'new'}})
  return {kind:'team',sessionId:sid,team:'team',bindingId:'binding',canPost:true,leader:'lead',
    members:[{id:'dev',enabled:true,name:'开发'},{id:'lead',name:'负责人',isLeader:true,enabled:true}],
    projects,group,callChains:[{key:anchor,source:anchor,nodes:[{run:'old'},{run:'audit'},{run:'new'}]},
      {key:'u:other',source:'u:other',nodes:[{run:'plain'}]}],
    workflows:[{anchor,id:'workflow',state:'active',tasks:[
      {id:'A',phase:'fix',run:'new',round:2,versions:[{run:'old',round:1},{run:'new',round:2}]},
      {id:'B',phase:'fix',run:'audit',round:2}]}]}
}
function harness(data=room()){
  const state={view:{data}},opened=[],timers=[],streams=new Map([[sid,state]])
  const binding={sessionId:sid}
  let mounted=sid,cursor=0,nonce=0
  const fields=[]
  const hook=(initial,ref)=>{
    const i=cursor++
    if(!(i in fields))fields[i]=ref?{current:initial}:initial
    return ref?fields[i]:[fields[i],v=>{fields[i]=v}]
  }
  const noop=()=>{}
  const h=(type,props,...children)=>({type,props:props||{},children})
  const api=runInNewContext(part('const messageText=m=>','function DeliveryFiles(')+part('function GroupReceipt(','function GroupRows(')+
    ';({flowLinks75,flowMessageTargets,hoverFlowMessage,GroupMenu,display43,jump43,returnFlow75,FlowRecord75,locateTask97,filter43,locate43,sourceTargets97})',{
    streams,latest:()=>state.view.data,fire:noop,right:{mounted:{getSnapshot:()=>mounted}},
    ctx:{sessions:{binding:id=>id===sid?binding:null}},newMessageId:()=>++nonce,openPanel:(id,params)=>opened.push(plain({id,params})),
    h,React:{Fragment:'fragment'},btn:h,span:h,box:(name,...children)=>h('div',{className:name},...children),
    DeliveryFiles:'files',useRef:val=>hook(val,true),useState:val=>hook(val,false),
    onLayout:noop,useEffect:noop,createPortal:x=>x,document:{body:{}},
    requestAnimationFrame:fn=>{fn();return 1},cancelAnimationFrame:noop,setTimeout:fn=>timers.push(fn),clearTimeout:noop
  })
  const host={isConnected:true,dataset:{conversationSession:sid},scrollTop:200,scrollHeight:2000,clientHeight:400,
    querySelector:()=>null,querySelectorAll:()=>rows,getBoundingClientRect:()=>({top:10,bottom:410}),
    ownerDocument:{defaultView:{getComputedStyle:()=>({overflowY:'auto'})}}}
  const rows=[]
  function row(key,top,height=30){
    const flags=new Map()
    const el={dataset:{groupMessage:key},classList:{contains:()=>false},closest:()=>host,
      getBoundingClientRect:()=>({height,top:top+200-host.scrollTop,bottom:top+height+200-host.scrollTop}),
      getAttribute:k=>flags.get(k),hasAttribute:k=>flags.has(k),
      setAttribute:(k,v)=>flags.set(k,v),removeAttribute:k=>flags.delete(k),scrollIntoView:()=>{el.scrolled=true;host.scrollTop=top}}
    rows.push(el)
    return el
  }
  const item=key=>data.group.find(m=>m.key===key)
  const view=api.display43(sid,data)
  if(view)view.flowHost=host
  const all=x=>x?.type?[x,...x.children.flat(Infinity).flatMap(all)]:[]
  function menu(value){
    const render=()=>{cursor=0;return all(api.GroupMenu({sid,data,item:value}))}
    const find=cls=>render().find(n=>n.props.className?.split?.(' ').includes(cls))
    const click=cls=>{assert.ok(find(cls),cls);find(cls).props.onClick()}
    click('at18-more')
    return {click,find}
  }
  return {api,data,view,row,host,opened,menu,item,state,binding,leave:()=>{mounted='other'},tick:()=>timers.shift()?.(),finish:()=>{while(timers.length)timers.shift()()},
    links:key=>plain(api.flowLinks75(sid,data,item(key))).map(l=>l.focus),
    targets:(run='old')=>api.flowMessageTargets(sid,data,{run,anchor,workflow:'workflow',node:'A'}),
    jump:()=>api.jump43(host,sid,data,view.jump)}
}

test('worker and assignment menus route the original run through history, never the newer run of the same member',()=>{
  const f=harness()
  const old={workflow:'workflow',phase:'fix',node:'A',round:1,run:'old',anchor}
  for(const key of ['m:req-old','m:done-old','p:old','a:old'])assert.deepEqual(f.links(key),
    [{...old,view:'node'},{...old,view:'step'},{view:'plan',workflow:'workflow',anchor}])
  assert.equal(f.links('m:done-new')[0].round,2)
  assert.deepEqual(f.links('m:done-plain'),[{run:'plain',anchor:'u:other',view:'node'}])
  const menu=f.menu(f.item('m:done-old'))
  assert.equal(menu.find('at18-route0'),undefined)
  menu.click('at18-chain')
  assert.equal(f.opened.length,0)
  menu.click('at18-route0')
  assert.deepEqual(f.opened,[{id:sid,params:{focusFlow:{...old,view:'node',bindingId:'binding',team:'team',nonce:1}}}])
})

test('synthetic acceptance offers read-only navigation, never mutation of the assignment',()=>{
  const f=harness()
  const m=f.menu({key:'accepted:old',kind:'accepted',run:'old',agent:'dev',anchor,thread:'t-old'})
  assert.equal(m.find('at18-delete'),undefined)
  assert.equal(m.find('at18-reply'),undefined)
  m.click('at18-chain');m.click('at18-route1')
  assert.equal(f.opened[0].params.focusFlow.view,'step')
  assert.equal(f.opened[0].params.focusFlow.run,'old')
})
test('sidebar-only plans show the actual message immediately and do not invent an original user question',()=>{
  const d=room(),w=d.workflows[0]
  const branch='w:'+w.id
  w.anchor=branch
  for(const m of [...d.group,...d.projects])if(m.anchor===anchor)m.anchor=branch
  Object.assign(d.callChains[0],{key:branch,source:'m:req-old'})
  const f=harness(d),targets=f.api.flowMessageTargets(sid,d,{run:'old',anchor:branch,workflow:w.id,node:'A'})
  assert.deepEqual(plain(targets).map(t=>t.label),['定位委派消息','定位交付结果'])
  targets[1].action();f.jump()
  const preview=f.view.flowPreview
  assert.deepEqual(plain(preview),{key:'m:done-old',sidebar:true})
  const record=f.item(preview.key)
  const card=f.api.FlowRecord75({sid,data:d,record,preview})
  assert.equal(card.props['data-group-message'],record.key)
  assert.equal(card.props['data-at43c-focus'],'')
  assert.equal(card.children[0].children[0].children[0],'侧栏计划记录')
  assert.equal(card.children[0].children.find(el=>el?.type===f.api.GroupMenu).props.item,record)
  assert.equal(f.links(record.key)[0].run,'old')
  assert.equal(f.links(record.key)[0].round,1)
})
test('summaries refer only to their explicit deliveries, one entry per step and round',()=>{
  const f=harness()
  assert.deepEqual(f.links('a:new').filter(x=>x.view==='node').map(x=>x.run),['new','audit'])
  assert.equal(f.links('a:new').filter(x=>x.view==='step').length,1)
  assert.equal(f.links(anchor).filter(x=>x.view==='step').length,2)
  assert.deepEqual(f.links('a:unlinked'),[])
  assert.equal(f.links('u:add')[0].run,'new')
  assert.equal(f.targets().length,4)
  f.targets().find(t=>t.label==='定位负责人汇总').action()
  assert.equal(f.view.jump.key,'a:old')
  assert.equal(f.opened.length,0)
})
test('wrong thread, cross-binding, archived and removed records never navigate',()=>{
  const d=room()
  d.group.find(m=>m.key==='m:req-old').thread='t-new'
  d.group.find(m=>m.key==='m:done-old').deleted=true
  const f=harness(d)
  assert.deepEqual(f.links('m:req-old'),[])
  assert.deepEqual(f.links('m:done-old'),[])
  assert.equal(f.targets().length,1)
  assert.equal(f.api.flowMessageTargets(sid,d,{run:'old',anchor:'u:other'}).length,0)
  assert.equal(f.api.flowMessageTargets(sid,d,{run:'old',node:'B'}).length,0)
  assert.equal(harness({...d,archived:true}).links('p:old').length,0)
  for(const change of [f=>f.leave(),f=>{f.state.view.data={...f.data,bindingId:'elsewhere'}},
      f=>{f.state.view.data={...f.data,group:f.data.group.filter(m=>m.key!=='m:done-old')}}]){
    const g=harness(),m=g.menu(g.item('m:done-old'))
    m.click('at18-chain')
    const jump=g.targets().find(t=>t.label==='定位交付结果').action
    change(g);jump();m.click('at18-route0')
    assert.equal(g.opened.length,0)
    assert.equal(g.view.jump,undefined)
  }
})
test('locating a delivery unfolds only its question, skips hidden duplicates and restores the previous position',()=>{
  const f=harness()
  f.view.folds.set(anchor,true);f.view.only='u:other'
  f.row('u:other',90)
  const hidden=f.row('m:done-old',0,0),visible=f.row('m:done-old',880)
  f.targets().find(t=>t.label==='定位交付结果').action()
  assert.equal(f.view.only,null);assert.equal(f.view.folds.get(anchor),false)
  assert.equal(f.view.reveal,'m:done-old')
  assert.equal(f.view.flowBack.scroll,200)
  f.jump()
  assert.equal(hidden.scrolled,undefined)
  assert.equal(visible.scrolled,true)
  assert.equal(visible.hasAttribute('data-at43c-focus'),true)
  f.finish();assert.equal(visible.hasAttribute('data-at43c-focus'),false)
  f.api.returnFlow75(sid,f.data)
  assert.equal(f.view.only,'u:other');assert.equal(f.view.folds.get(anchor),true)
  f.jump()
  assert.equal(f.host.scrollTop,200)
})
test('hover highlights only visible rows and never scrolls or unfolds; paged-out fallback keeps the graph',()=>{
  const f=harness(),hover=on=>f.api.hoverFlowMessage(sid,f.data,'old',on)
  f.view.folds.set(anchor,true)
  const near=f.row('m:req-old',180),far=f.row('m:done-old',840),other=f.row('m:req-new',200)
  hover(true)
  assert.equal(near.getAttribute('data-at43c-focus'),'hover')
  assert.equal(far.hasAttribute('data-at43c-focus'),false)
  assert.equal(other.hasAttribute('data-at43c-focus'),false)
  assert.equal(f.view.folds.get(anchor),true);assert.equal(f.host.scrollTop,200)
  hover(false);assert.equal(near.hasAttribute('data-at43c-focus'),false)
  f.targets().find(t=>t.label==='定位原始需求').action()
  f.jump();f.finish()
  assert.equal(f.view.flowPreview.key,anchor)
  assert.equal(f.opened.length,0)
})
test('native timeline exposes only the durable session sequence of its own turn',()=>{
  const noop=()=>{}
  const host={db:{all:()=>[]},dispatch:{replies:()=>new Map()},plan:{timeline:noop},workflow:{timeline:noop},
    redirects:()=>new Map(),media:{decorate:(_sid,_team,items)=>items}}
  const content=[{type:'text',text:'历史'}]
  const items=GroupChat.prototype.timeline.call(host,sid,{id:'team',leader:'lead',agents:[{id:'lead',name:'负责人'}]},[
    {type:'turn/start',seq:0,time:5},
    {type:'user/message',seq:3,time:10,data:{source:{kind:'user'},id:'q',content}},
    {type:'assistant/message',seq:8,time:12,data:{message:{id:'a',content}}},
    {type:'turn/end',seq:9,time:19},
    {type:'user/message',seq:13,time:25,data:{source:{kind:'user'},id:'other',content}}
  ])
  assert.deepEqual(items.map(m=>[m.key,m.hostSeq]),[['u:q',0],['a:a',0],['u:other',13]])
})
function paged(){
  const f=harness(),loads=[]
  f.item('u:q').hostSeq=14
  f.item('a:old').hostSeq=71
  const deferred=Promise.withResolvers()
  f.binding.session={getSnapshot:()=>({openState:'open',hasMore:true}),loadThrough:seq=>{loads.push(seq);return deferred.promise}}
  f.binding.eventSource={getSnapshot:()=>({entries:[{event:{seq:120}}]})}
  const go=label=>{f.targets().find(t=>t.label===label).action();f.jump();if(!loads.length)f.tick()}
  return {...f,loads,deferred,go}
}
test('134 historical rows start loading on the first frame only with a confirmed older sequence',()=>{
  for(const first of [120,undefined,10]){
    const f=paged()
    f.binding.eventSource={getSnapshot:()=>({entries:[{event:{seq:first}}]})}
    f.targets().find(t=>t.label==='定位交付结果').action()
    f.jump()
    assert.deepEqual(f.loads,first===120?[14]:[])
  }
})
test('an explicit jump loads the parent turn for a missing worker exactly once, then focuses only its own row',async()=>{
  const f=paged()
  f.api.hoverFlowMessage(sid,f.data,'old',true)
  f.targets()
  assert.deepEqual(f.loads,[])
  f.go('定位交付结果')
  assert.deepEqual(f.loads,[14])
  assert.equal(f.view.flowPreview.loading,true)
  const hit=f.row('m:done-old',280),miss=f.row('m:done-new',160)
  f.deferred.resolve()
  await new Promise(resolve=>setImmediate(resolve))
  f.finish()
  assert.equal(hit.scrolled,true);assert.equal(miss.scrolled,undefined)
  assert.equal(f.view.flowPreview,null);assert.deepEqual(f.loads,[14])
})
test('summary paging uses its own event, fails over to the public record and never scrolls after switching',async()=>{
  for(const leave of [false,true]){
    const f=paged()
    f.go('定位负责人汇总')
    assert.deepEqual(f.loads,[71])
    if(leave)f.leave()
    const wrong=f.row('a:new',80)
    f.deferred.reject(Error('offline'))
    await new Promise(resolve=>setImmediate(resolve))
    f.finish()
    if(!leave)assert.deepEqual(plain(f.view.flowPreview),{key:'a:old'})
    assert.equal(wrong.scrolled,undefined)
    assert.deepEqual(f.loads,[71])
  }
})
test('do not fetch history for a loaded row, covered sequence, wrong binding, missing sequence or a busy host',()=>{
  for(const init of [
    f=>f.row('m:done-old',50),
    f=>{f.item('u:q').hostSeq=121},
    f=>{f.binding.sessionId='another'},
    f=>{delete f.item('u:q').hostSeq},
    f=>{f.binding.session.getSnapshot=()=>({openState:'open',hasMore:true,loadingOlder:true})}
  ]){
    const f=paged();init(f);f.go('定位交付结果');f.finish()
    assert.deepEqual(f.loads,[])
  }
})

const task97={session:sid,team:'team',bindingId:'binding',thread:'t-old',run:'old'}
test('task list uses its exact question, or a verified assignment if deleted, even with duplicate titles',()=>{
  const f=harness()
  for(const k of ['session','team','bindingId','thread','run']){
    assert.equal(f.api.locateTask97(sid,f.data,{...task97,[k]:'mismatch'}),false)
    assert.equal(f.view.jump,undefined)
  }
  assert.ok(f.api.locateTask97(sid,f.data,task97))
  assert.equal(f.view.jump.key,anchor)
  f.item(anchor).deleted=true
  assert.ok(f.api.locateTask97(sid,f.data,task97))
  assert.equal(f.view.jump.key,'m:req-old')
  assert.match(f.view.flowNote,/原问题不可用/)
  f.item('m:req-old').deleted=true
  assert.ok(f.api.locateTask97(sid,f.data,task97))
  assert.equal(f.view.jump.key,'m:done-old')
  f.item('m:done-old').deleted=true
  f.api.locateTask97(sid,f.data,task97)
  assert.equal(f.view.flowPreview.key,null)
  assert.equal(f.opened.length,0)
})
test('a history selection never applies the question filter before the prompt exists',async()=>{
  for(const mode of ['cancel','supersede','finish','failed']){
    const f=paged()
    f.row('u:other',45)
    f.api.filter43(sid,f.data,anchor)
    f.jump();f.tick()
    assert.deepEqual(f.loads,[14])
    assert.ok(!f.view.only)
    if(mode==='cancel')f.api.returnFlow75(sid,f.data)
    if(mode==='supersede')f.api.locate43(sid,f.data,'u:other')
    const hit=mode==='failed'?null:f.row(anchor,400)
    f.deferred.resolve()
    await new Promise(resolve=>setImmediate(resolve))
    f.finish()
    assert.equal(!!hit?.scrolled,mode==='finish')
    assert.equal(f.view.only===anchor,mode==='finish')
    if(mode==='failed')assert.equal(f.view.flowPreview.key,anchor)
    assert.equal(f.opened.length,0)
  }
})
test('old mentions lacking a host sequence page until visible and stop if an older page makes no progress',async()=>{
  for(const stalled of [true,false]){
    const f=paged()
    delete f.item(anchor).hostSeq
    let first=250,count=0,hit
    f.binding.eventSource.getSnapshot=()=>({entries:[{event:{seq:first}}]})
    f.binding.session.loadOlder=async()=>{
      if(!stalled)first-=50
      if(++count===2)hit=f.row('m:done-old',330)
    }
    f.api.locate43(sid,f.data,'m:done-old')
    f.jump();f.tick()
    for(let i=0;i<3;i++){await new Promise(resolve=>setImmediate(resolve));f.finish()}
    assert.equal(count,stalled?1:2)
    assert.equal(!!hit?.scrolled,!stalled)
    assert.equal(f.opened.length,0)
  }
})
test('a shared source menu deduplicates the original prompt and keeps parallel member actions distinct',()=>{
  const f=harness()
  const options=f.api.sourceTargets97(sid,f.data,['old','audit'],anchor)
  assert.equal(options.filter(o=>o.label.startsWith('定位原始需求')).length,1)
  const orders=options.filter(o=>o.label.startsWith('定位委派消息'))
  assert.equal(orders.length,2)
  assert.notEqual(orders[0].label,orders[1].label)
  orders[1].action()
  assert.equal(f.view.jump.key,'m:req-audit')
})
