import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {anonymousReview,deriveReview,projectReview} from '../plugin/project-review.js'
import {uiCheck} from '../plugin/ui-check.js'
import {roomSnapshot} from '../plugin/group-snapshot.js'
import manifest from '../plugin/package.json' with {type:'json'}

const ask=(id,time=10,kind='user')=>({type:'user/message',data:{id,source:{kind}},time})
const model=(id,time,tokens,step=1)=>({type:'assistant/message',seq:time,time,
  data:{turn:1,step,message:{id,content:[{type:'text',text:'private'}]},usage:tokens==null?null:{totalTokens:tokens}}})
const prompt=(id,time=10)=>({key:'u:'+id,mine:true,time,text:'private same question'})
const answer=(id,anchor)=>({key:'a:'+id,originKey:'u:'+anchor})
const run=(run,attrs={})=>({run,thread:'thread-'+run,anchor:'u:x',status:'done',receipt:{ended:100,tokens:10},...attrs})
const response=(run,time)=>({key:'m:'+time,run,kind:'reply',time})
const bill=(seq,tokens,fee,thread)=>({seq,tokens,fee,thread,session:thread?'worker':'root'})
const feed=(group,projects=[])=>({sessionId:'root',group,projects})

test('cached input is a subset, unreported details and prices remain unknown',()=>{
  const item=model('a',40,1)
  const data=feed([prompt('x'),answer('a','x')])
  item.data.usage={inputTokens:10,outputTokens:8,cacheReadTokens:6,cacheWriteTokens:2}
  const [r]=deriveReview(data,[ask('x'),item]).rows
  assert.equal(r.tokens,26)
  assert.equal(r.fee,null)
  assert.deepEqual(r.usage,{input:18,output:8,cacheRead:6,cacheWrite:2})
  item.data.usage={totalTokens:26}
  const [old]=deriveReview(data,[ask('x'),item]).rows
  assert.deepEqual(old.usage,{input:null,output:null,cacheRead:null,cacheWrite:null})
})

test('parallel runs end at the last delivery, receipt cost and time follow the original question, even after an interruption',()=>{
  const data=feed([prompt('x'),answer('ack','x'),prompt('y',30),answer('reply','y'),response('b',72),
    response('a',105),answer('final','x')],[
    run('a',{dispatchState:'done',quality:{status:'passed'}}),
    run('b',{dispatchState:'done',execution:{leaderReview:{action:'accept'},monitor:{level:'recovered'},llmRetry:{started:1}}})])
  const events=[ask('x'),model('ack',20,4),ask('y',30),model('reply',40,8),ask('receipt',106,'agentteams-group-result'),
    ask('system',107,'runtime-context'),model('final',125,3)]
  const r=deriveReview(data,events,[bill(20,4,1),bill(40,8,0.5),bill(125,3,2),bill(1,10,3,'thread-a'),bill(1,10,4,'thread-b')],
    [{anchor:'u:x',message:'receipt'}])
  const [x,y]=r.rows
  assert.equal(r.orphanCalls,0)
  assert.equal(x.kind,'dispatch')
  assert.deepEqual([x.elapsedMs,x.firstMs,x.workerMs,x.summaryMs],[115,62,95,20])
  assert.deepEqual([x.tokens,x.mainTokens,x.workerTokens,x.summaryTokens,x.retries,x.recovered],[27,4,20,3,1,1])
  assert.equal(x.fee,10)
  assert.equal(x.verdict,'passed')
  assert.equal(anonymousReview(r).groups.find(g=>g.kind==='dispatch').costPerPass,10)
  assert.deepEqual([y.kind,y.tokens,y.answer,y.elapsedMs,y.fee,y.verdict],['leader',8,'a:reply',10,0.5,'unknown'])
})

test('attempts settle once, retries count separately, only post-fork work counts and missing usage stays unknown',()=>{
  const attempt={...model('attempt',12,2),type:'assistant/attempt'}
  const data=feed([prompt('old'),prompt('x'),answer('ok','x'),prompt('missing',20),answer('none','missing')])
  const events=[ask('old'),model('previous',7,123),{type:'session/end-seed',data:{inherited:true}},
    ask('x'),attempt,{type:'llm/retry-started'},{...attempt,seq:14},model('ok',15,7),
    ask('missing',20),model('none',27,null)]
  const r=deriveReview(data,events)
  assert.equal(r.rows.length,2)
  assert.equal(r.rows[0].tokens,9)
  assert.equal(r.rows[0].retries,1)
  assert.equal(r.rows[0].fee,null)
  assert.equal(r.rows[1].partial,true)
  assert.equal(r.rows[1].tokens,null)
  assert.equal(anonymousReview(r).groups[0].medianMs,6)
})

test('unmapped events, deleted prompts and reused worker threads cannot be charged by similarity or recency',()=>{
  const data=feed([{...prompt('del'),deleted:true},prompt('x'),prompt('y')],[
    run('lost',{anchor:'u:del'}),run('a'),run('b',{thread:'thread-a',anchor:'u:y'})])
  const report=deriveReview(data,[ask('del'),model('gone',5,300),ask('x'),ask('y'),ask('orphan',123,'agentteams-group-result'),model('unknown',150,400)],
    [bill(1,10,7,'thread-a')])
  assert.deepEqual([report.orphanRuns,report.orphanCalls],[1,2])
  assert.deepEqual(report.rows.map(r=>[r.tokens,r.fee]),[[10,null],[10,null]])
})

test('approval, pause, failure, stop and missing leader summary stay distinct from a successful delivery',()=>{
  for(const [opts,state] of [
    [{status:'approval'},'approval'],[{status:'running',receipt:{state:'paused'}},'paused'],
    [{status:'running'},'running'],[{status:'blocked'},'attention'],[{status:'failed'},'attention'],
    [{quality:{status:'failed'}},'attention'],[{status:'cancelled'},'stopped'],
    [{dispatchState:'cancelled'},'stopped'],[{dispatchState:'failed'},'summaryFailed'],
    [{dispatchState:'sent'},'summary'],[{execution:{leaderReview:{action:'ask'}}},'paused']
  ]){
    const row=deriveReview(feed([prompt('x')],[run('a',opts)]),[ask('x')]).rows[0]
    assert.equal(row.state,state)
    assert.notEqual(row.verdict,'passed')
    assert.equal(row.elapsedMs,null)
  }
})

test('direct member delivery is measured without a leader call, and anonymous export excludes all local identifiers and text',()=>{
  const data=feed([{key:'m:1',kind:'user',run:'z',anchor:'r:z',mine:true,time:2,text:'private'},response('z',31)],
    [run('z',{anchor:'r:z',quality:{status:'passed'}})])
  const report=deriveReview(data,[],[bill(1,10,0.5,'thread-z')])
  const row=report.rows[0]
  assert.equal(row.fee,0.5)
  assert.equal(row.elapsedMs,29)
  assert.equal(row.kind,'mention')
  assert.equal(row.partial,false)
  assert.ok(!('items' in anonymousReview(report)))
  Object.assign(row,{title:'private',file:'private',url:'https://private/',id:'private',key:'private',retries:'private',
    kind:'private',state:'private',verdict:'private',tokens:-1,fee:Infinity,start:1812345678123})
  const exported=anonymousReview(report,true)
  assert.doesNotMatch(JSON.stringify(exported),/private|thread-z|1812345678123|r:z/)
  assert.equal(exported.items[0].tokens,null)
  assert.equal(exported.items[0].fee,null)
  assert.notEqual(exported.items[0].alias,anonymousReview(report,true).items[0].alias)
})

test('qualified delivery unit cost includes terminal failures, suppressed on incomplete evidence',()=>{
  const sample={kind:'dispatch',state:'done',verdict:'passed',partial:false,fee:1}
  const failed={...sample,state:'attention',verdict:'failed',fee:2}
  const r={rows:[sample,failed],orphanCalls:0,orphanRuns:0}
  const unit=()=>anonymousReview(r).groups[0].costPerPass
  assert.equal(unit(),3)
  failed.partial=true
  assert.equal(unit(),null)
  failed.partial=false
  r.orphanCalls=1
  assert.equal(unit(),null)
})

test('the opt-in review uses row deltas and switching it off removes every row from the response',()=>{
  const env={},session={...feed([prompt('x')]),kind:'team',team:'a',active:true,bindingId:'b',canPost:true}
  const data={...session,review59:deriveReview(session,[ask('x')])}
  const full=roomSnapshot(env,data,{protocol:1})
  assert.equal(full.data.reviewRows.length,1)
  assert.ok(data.review59.rows)
  const next=roomSnapshot(env,{...data,label:'changed'},{protocol:1,revision:full.revision})
  assert.deepEqual(next.delta.reviewRows,[null])
  assert.equal(next.rest.review59,undefined)
  const off=roomSnapshot(env,session,{protocol:1,revision:next.revision})
  assert.doesNotMatch(JSON.stringify(off),/reviewRows|review59/)
})

test('workspace membership checked before and after asynchronous report loading',async()=>{
  const route={kind:'team',team:'a',active:true,workspaceId:'wx',bindingId:'b',canPost:true}
  const request={op:'read',session:'root',...route}
  let calls=0
  const team={workspace:{route:()=>route},async sessionInfo(){
    calls++
    const data={...route,...feed([prompt('x')])}
    if(calls===2)route.bindingId='new'
    return {...data,review59:deriveReview(data,[ask('x')])}
  }}
  await assert.rejects(projectReview(team,{...request,team:'other'}),/不可访问/)
  await assert.rejects(projectReview(team,{...request,workspaceId:'other'}),/不可访问/)
  assert.equal(calls,0)
  const result=await projectReview(team,request)
  assert.match(result.rows[0].title,/private/)
  assert.doesNotMatch(JSON.stringify(result.preview),/private/)
  await assert.rejects(projectReview(team,request),/不可访问/)
})

test('diagnostics identify degradation per tab, show only versions, and ignore arbitrary broadcast text',()=>{
  let html,channel
  uiCheck({method:'GET'},{writeHead(){},end(s){html=s}},{principal:{kind:'owner'}})
  const node=()=>({dataset:{},children:[],append(n){this.children.push(n)}})
  const nodes={version:{textContent:manifest.version}}
  runInNewContext(html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1],{
    document:{getElementById:k=>nodes[k]??=node(),createElement:node},navigator:{userAgent:'Chrome/150.4.3 secret'},
    BroadcastChannel:class{constructor(){channel=this}postMessage(){}},setTimeout(){},fetch:async()=>({ok:false})})
  const data={version:manifest.version,sidebar:true,manager:true,settings:true,native:'ready',picker:'ready',pictures:'ready',
    workspace:true,parts:{editor:true,dock:true,bar:true,mention:true,supplement:true,user:true,assistant:true,command:true,
      navigate:true,pane:true,paneTitle:true,header:true,tab:true,filePane:true,fileTitle:true,delivery:true}}
  channel.onmessage({data})
  assert.equal(nodes.browser.textContent,'Chrome/150.4.3')
  assert.equal(nodes.runtime.dataset.result,'ok')
  assert.equal(nodes.answers.children[0].children.every(el=>el.dataset.result==='ok'),true)
  channel.onmessage({data:{...data,parts:{...data.parts,pane:false}}})
  assert.match(nodes.answers.children[1].children[3].textContent,/团队面板 · 已降级/)
  assert.equal(nodes.runtime.dataset.result,'check')
  channel.onmessage({data:{...data,version:'secret <other>'}})
  assert.doesNotMatch(JSON.stringify(nodes),/secret/)
  assert.match(nodes.versions.textContent,/需要更新/)
})

test('comparison counts a rework once per question, keeps missing fees unknown and excludes stopped or waiting work',()=>{
  const records=[
    {kind:'leader',state:'done',workers:0,elapsedMs:10,fee:0,tokens:25},
    {kind:'dispatch',state:'done',workers:3,elapsedMs:6,fee:1,tokens:60,verdict:'passed',reworked:true},
    {kind:'plan',state:'done',workers:2,elapsedMs:10,fee:null,tokens:40,retries:3},
    {kind:'mention',state:'attention',workers:1,verdict:'failed'},
    {kind:'mention',state:'stopped',workers:1},
    {kind:'plan',state:'paused',workers:2},
    {kind:'plan',state:'running',workers:3}]
  const report={rows:records.map(r=>({partial:false,...r})),orphanCalls:0,orphanRuns:0}
  const {single,team}=anonymousReview(report).comparison
  assert.deepEqual([single.done,single.averageFee,single.averageTokens,single.reviewed],[1,0,25,0])
  assert.deepEqual(team,{total:6,resolved:3,done:2,accepted:1,reviewed:2,reworked:1,
    measured:2,medianMs:8,averageTokens:50,averageFee:null})
  report.orphanRuns++
  assert.equal(anonymousReview(report).comparison.team.averageTokens,null)
  assert.equal(anonymousReview(report).comparison.single.averageFee,null)
})

test('a completed step cannot turn an open plan into a successful comparison sample',()=>{
  const item=run('x',{receipt:{op:'rework',ended:44,tokens:10}})
  const data=feed([prompt('x'),response('x',44)],[item])
  const plan={state:'active',anchor:'u:x',focus:{ready:true},tasks:[{run:'x'}]}
  data.workflows=[plan]
  const result=()=>deriveReview(data,[ask('x')]).rows[0]
  assert.equal(result().state,'paused')
  assert.equal(result().elapsedMs,null)
  plan.state='done'
  assert.equal(result().state,'done')
  assert.equal(result().reworked,true)
  item.receipt.op='retry'
  assert.equal(result().reworked,false)
})

test('plan replay counts historical costs, but only the live revision determines success after archiving',()=>{
  const plan={anchor:'u:x',state:'done',focus:{following:true,ready:true,accepted:true},
    tasks:[{id:'a',run:'fixed',versions:[{run:'obsolete'},{run:'fixed'}]}]}
  const data=feed([prompt('x')],[run('obsolete',{quality:{status:'failed'}}),run('fixed',{quality:{status:'passed'}})])
  data.workflows=[plan]
  const measure=()=>deriveReview(data,[ask('x')]).rows[0]
  assert.equal(measure().state,'paused')
  plan.focus.following=false
  assert.equal(measure().state,'paused')
  assert.equal(measure().elapsedMs,null)
  plan.focus.notice='已归档'
  assert.equal(measure().state,'done')
  assert.equal(measure().verdict,'passed')
  assert.equal(measure().tokens,20)
  plan.tasks=[{id:'a',run:'obsolete',supersededBy:'b'},{id:'b',run:'fixed'}]
  assert.equal(measure().verdict,'passed')
  assert.equal(measure().reworked,true)
  plan.state='discarded'
  assert.equal(measure().state,'stopped')
})

test('106 completed, confirmed, automatic and reopened are distinct in review and anonymous metrics',()=>{
  const project=run('a',{dispatchState:'done',execution:{leaderReview:{action:'accept'}}})
  for(const [delivery80,closure,verdict] of [
    [{closed:true,closedAt:60},'accepted','passed'],
    [{closed:true,automatic:true,closedAt:null},'automatic','unknown'],
    [{closed:false,state:'reopened'},'reopened','unknown'],
    [{closed:false,state:'review'},'review','unknown']
  ]){
    const report=deriveReview(feed([{...prompt('x'),delivery80}],[project]),[ask('x')])
    const row=report.rows[0],out=anonymousReview(report,true)
    assert.deepEqual([row.state,row.closure,row.verdict],['done',closure,verdict])
    assert.equal(out.groups[0].closures[closure],1)
    assert.equal(out.comparison.team.accepted,Number(closure==='accepted'))
    assert.equal(out.items[0].closure,closure)
  }
  const manual=deriveReview(feed([{...prompt('x'),delivery80:{closed:true,closedAt:60}}],[run('a',{dispatchState:'done'})]),[ask('x')])
  assert.equal(manual.rows[0].verdict,'passed')
})
test('110 estimate only unpriced attributable calls at current rates, avoid double-counting cache',()=>{
  const data=feed([prompt('x'),answer('ack','x'),response('a',105),answer('final','x')],[run('a',{dispatchState:'done'})])
  const events=[ask('x'),model('ack',20,4),ask('receipt',106,'agentteams-group-result'),model('final',125,3)]
  const bills=[{...bill(20,4,1),input:3,output:1},{...bill(125,3,null),input:2,output:1},
    {...bill(1,10,null,'thread-a'),input:7,output:3,cacheRead:4}]
  const review=rows=>deriveReview(data,events,rows,[{anchor:'u:x',message:'receipt'}])
  const priced=bills.map(b=>({...b,inRate:2,outRate:3,provider:'never export provider'}))
  const [orig]=review(bills).rows
  assert.deepEqual([orig.costGap,orig.fee,orig.estimated],['price',null,false])
  const projected=review(priced)
  assert.equal(projected.rows[0].estimated,true)
  assert.ok(Math.abs(projected.rows[0].fee-(1+30/1e6))<1e-12)
  const out=anonymousReview({...projected,estimate:true},true)
  assert.equal(out.groups[0].estimated,1)
  assert.equal(out.items[0].estimated,true)
  assert.doesNotMatch(JSON.stringify(out),/provider|inRate|outRate|thread-a/)
  assert.deepEqual(priced.map(b=>b.fee),[1,null,null])
  for(const bad of [{input:0},{input:null},{tokens:5},{inRate:-1},{inRate:0,outRate:0},{outRate:Infinity}]){
    const [x]=review(priced.map((b,i)=>i===2?{...b,...bad}:b)).rows
    assert.deepEqual([x.fee,x.estimated],[null,false])
  }
})
