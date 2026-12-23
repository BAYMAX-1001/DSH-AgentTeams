import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import assert from 'node:assert/strict'
import test from 'node:test'

const client=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
const timeline=runInNewContext(client.slice(client.indexOf('function leaderTimeline55('),
  client.indexOf('function LeaderLine55('))+';leaderTimeline55')
function run(){
  const monitor=timeline()
  let revision=0,entries=[]
  function event(type,data={},time=1000+revision){
    const e={type:'event',event:{type,data,time}}
    entries.push(e)
    return monitor.read({revision:++revision,change:{kind:'append',entries:[e]},entries})
  }
  function replace(events=entries){
    entries=events
    return monitor.read({revision:++revision,change:{kind:'replace'},entries})
  }
  function user(id){event('user/message',{id,source:{kind:'user'}})}
  function chunk(type,step=1,turn=1){return event('assistant/live-chunk',{step,turn,chunk:{type,text:'private-text',argumentsDelta:'private-args'}})}
  return {monitor,event,user,chunk,replace}
}
test('leader progress measures compaction, first public chunk and completion without copying private fields',()=>{
  const {event,user,monitor,replace}=run()
  event('turn/start',{turn:1},100)
  event('compaction/start',{},120)
  event('compaction/end',{},30100)
  event('step/start',{turn:1,step:1},30103)
  event('user/message',{source:{kind:'runtime-context'},id:'bad'},30106)
  assert.equal(monitor.current.anchor,undefined)
  user('human')
  event('assistant/message',{turn:1,stream:[{type:'reasoning-chunks',time0:40010,texts:['private']},
    {type:'text-chunks',time0:45100,texts:['secret']}],message:{content:[{type:'text',text:'private'}]}},48100)
  event('turn/end',{turn:1,reason:{kind:'completed'}},48106)
  assert.equal(monitor.current,null)
  const item=monitor.finished.get('u:human')
  assert.equal(item.first.time-item.start,45000)
  assert.equal(item.end-item.start,48006)
  assert.equal(item.first.kind,'正文')
  assert.ok(item.log.some(x=>x.label==='正在整理长对话'))
  assert.doesNotMatch(JSON.stringify(item),/private|secret|bad/)
  replace()
  assert.equal(JSON.stringify(monitor.finished.get('u:human')),JSON.stringify(item))
  replace([])
  assert.equal(monitor.finished.size,0)
})
test('leader progress coalesces live tokens, tracks retries and tools, and stops on cancellation',()=>{
  const {event,chunk,monitor,user}=run()
  event('turn/start',{turn:1})
  user('first')
  event('llm/retry',{turn:1,retry:1})
  assert.match(monitor.current.label,/等待重试/)
  event('llm/retry-started',{turn:1})
  assert.match(monitor.current.label,/正在重试/)
  chunk('reasoning-delta')
  assert.equal(monitor.current.first,undefined)
  assert.equal(chunk('reasoning-delta'),false)
  chunk('tool-call-delta')
  assert.equal(chunk('tool-call-delta'),false)
  assert.equal(monitor.current.first.kind,'工具调用')
  event('tool/call',{callId:'a',name:'group_mention',arguments:'private'})
  assert.match(monitor.current.label,/派发分工/)
  event('tool/call',{callId:'b',name:'private'})
  event('tool/result',{message:{toolCallId:'a'}})
  assert.equal(monitor.current.calls.size,1)
  event('tool/result',{message:{toolCallId:'b',isError:true}})
  assert.match(monitor.current.label,/错误/)
  event('turn/end',{turn:1,reason:{kind:'aborted'}})
  const item=monitor.finished.get('u:first')
  assert.match(item.label,/取消/)
  assert.equal(monitor.current,null)
  assert.doesNotMatch(JSON.stringify(item),/private|group_mention/)
})
test('steering, late member receipts and a new turn preserve independent anchors',()=>{
  const {event,user,chunk,monitor}=run()
  event('turn/start',{turn:1});user('A');chunk('text-delta')
  user('B')
  assert.equal(monitor.current.first,undefined)
  assert.equal(monitor.current.anchor,'u:B')
  assert.match(monitor.finished.get('u:A').label,/后续输入/)
  event('turn/end',{turn:1,reason:{kind:'completed'}})
  event('turn/start',{turn:2})
  event('user/message',{id:'notice',source:{kind:'agentteams-group-result',form:'notice',anchor:'u:A'}})
  assert.equal(monitor.current.receipt,true)
  assert.equal(monitor.current.anchor,'u:A')
  chunk('text-delta',1,1)
  assert.equal(monitor.current.first,undefined)
  event('turn/end',{turn:2,reason:{kind:'error',error:{message:'private'}}})
  assert.match(monitor.finished.get('receipt:2').label,/出错/)
  assert.equal(monitor.finished.size,3)
  event('turn/start',{turn:3})
  assert.equal(monitor.current.anchor,undefined)
  event('turn/end',{turn:2,reason:{kind:'aborted'}})
  assert.equal(monitor.current.turn,3)
})

test('pending admission and approval stay in the selected session, filters respect deletion and all listeners are released',()=>{
  function store(initial){
    let value=initial
    const observers=new Set()
    return {getSnapshot:()=>value,subscribe:f=>{observers.add(f);return ()=>observers.delete(f)},
      emit:next=>{value=next;for(const f of observers)f()},observers}
  }
  const session=store({pendingSubmissions:[{placement:'transcript',time:100,text:'private prompt'}]})
  const eventSource=store({entries:[],revision:0}),pendingActions55=store(new Map())
  const binding={session,eventSource},ctx={sessions:{binding:sid=>sid==='A'?binding:null}}
  let run,rendered,disconnects=0
  const row={},host={dataset:{conversationSession:'A'},querySelectorAll:()=>[
    {dataset:{groupMessage:'u:id'},closest:key=>key.includes('content')?host:row}]}
  const props={sid:'A',root:{current:{closest:()=>host}},data:{group:[]},detail:false}
  const view=runInNewContext(client.slice(client.indexOf('function leaderTimeline55('),
    client.indexOf('function Dock('))+';LeaderRows55',{
    ctx,pendingActions55,onLayout:cb=>{run=cb},useState:()=>[rendered,v=>{rendered=v}],
    MutationObserver:class{observe(){} disconnect(){disconnects++}},
    h:(_,p)=>p,createPortal:(content,seat)=>({content,seat})
  })
  view(props)
  const unmount=run()
  assert.equal(view(props)[0].item.label,'已提交')
  const entries=[['turn/start',{turn:1}],['user/message',{id:'id',source:{kind:'user'}}],
    ['tool/call',{turn:1,name:'private function',callId:'target'}]]
    .map(([type,data],i)=>({event:{type,data,time:1000+i}}))
  session.emit({pendingSubmissions:[]})
  eventSource.emit({entries,revision:1,change:{kind:'append',entries}})
  assert.equal(view(props)[0].seat,row)
  pendingActions55.emit(new Map([['B',{kind:'approval',callId:'target'}]]))
  assert.equal(view(props)[0].content.approval,false)
  pendingActions55.emit(new Map([['A',{kind:'approval',callId:'other'}]]))
  assert.equal(view(props)[0].content.approval,false)
  pendingActions55.emit(new Map([['A',{kind:'approval',callId:'target',reason:'private approval'}]]))
  assert.equal(view(props)[0].content.approval,true)
  assert.doesNotMatch(JSON.stringify(view(props)),/private/)
  assert.equal(view({...props,only:'u:other'})[0],null)
  assert.equal(view({...props,data:{group:[{key:'u:id',deleted:true}]}})[0],null)
  eventSource.emit({revision:2,change:{kind:'append',entries:[{event:{type:'turn/end',time:2000,data:{turn:1,reason:{kind:'completed'}}}}]}})
  assert.equal(view(props).length,0)
  unmount()
  assert.equal(disconnects,1)
  for(const s of [pendingActions55,session,eventSource])assert.equal(s.observers.size,0)
})
test('a committed first tool delta is retained through settlement even when the live chunk is gone',()=>{
  const view=timeline(),entries=[{event:{type:'turn/start',time:12,data:{turn:1}}},
    {event:{type:'user/message',time:18,data:{id:'x',source:{kind:'user'}}}}]
  view.read({revision:20,entries})
  const entry={event:{type:'assistant/message',time:7000,data:{turn:1,step:1,stream:[
    {type:'tool-call-chunks',time0:2010,name:'secret',args:['private']}
  ]}}}
  view.read({revision:21,change:{kind:'settle-assistant',entry}})
  assert.equal(view.current.first.kind,'工具调用')
  assert.equal(view.current.first.time,2010)
  assert.doesNotMatch(JSON.stringify(view.current),/private|secret/)
})
test('steady-state progress reads deltas only and bounds labels on long tool loops',()=>{
  const view=timeline()
  view.read({revision:0,entries:[]})
  const send=(revision,type,data={})=>view.read({revision,
    change:{kind:'append',entries:[{event:{type,time:revision,data}}]},
    get entries(){throw Error('unexpected history scan')}})
  send(1,'turn/start',{turn:1})
  send(2,'user/message',{id:'hello',source:{kind:'user'}})
  for(let i=3;i<104;i+=2){
    send(i,'tool/call',{callId:'op',name:'read'})
    send(i+1,'tool/result',{message:{toolCallId:'op'}})
  }
  send(105,'turn/end',{turn:1,reason:{kind:'completed'}})
  const item=view.finished.get('u:hello')
  assert.equal(item.truncated,true)
  assert.equal(item.log.length,32)
  assert.equal(item.first.time,3)
  assert.equal(item.end,105)
})
