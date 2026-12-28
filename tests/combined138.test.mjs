import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {fixture} from './dispatch-fixture.mjs'
import {observeTeamInput} from '../plugin/group-input.js'
import {sampleUi115,timings115} from '../frontend/manager/timings.mjs'
import {teamRounds37} from '../frontend/chat/round-index.mjs'

const read=file=>readFileSync(new URL('../frontend/chat/'+file+'.js',import.meta.url),'utf8')
const report=runInNewContext(read('stage-results')+'\nclauseReport138')
const h=(type,props,...children)=>({type,props,children})

for(const manual of [false,true])test('138 two changes, local-only approval, unrelated question, replay, downstream evidence · '+(manual?'manual':'auto'),async t=>{
  const f=fixture(t)
  const scope={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
  const act=(op,p)=>f.room.group.workflow.act({...scope,op,...p})
  const say=(id,text)=>{
    f.user(id,text)
    const event=f.events.at(-1).data
    observeTeamInput(f.room.group,f.main.session,event,{warn:assert.fail})
    return event
  }
  say('ask','排查并修复订单导出，确认后发布。')
  const draft=await f.call('group_plan',{op:'draft',draftOnly:manual,goal:'实现订单导出',tasks:[
    {id:'a',member:'甲',phase:'A',phaseTitle:'核对字段',task:'核对订单号和订单导出字段',after:[]},
    {id:'b',member:'乙',phase:'B',phaseTitle:'开发',task:'开发订单导出',after:['a']},
    {id:'c',member:'甲',phase:'C',phaseTitle:'上线',task:'发布订单导出到生产环境',after:['b']}
  ]})
  await f.end('已安排')
  if(manual)await act('confirm',{...draft,stepwise:true})
  const view=async()=>(await f.room.sessionInfo('main')).workflows.find(w=>w.id===draft.id)
  await f.pending(1)
  const first=(await view()).tasks[0]
  const order=say('amend','订单号保留前导零，同时加一列支付渠道。可以本地修，但不要发布。')
  await f.end('已收到')
  say('other','新问题：库存报表新增商品编号。')
  await f.end('已收到')
  await f.deliver(first,'核对完毕，订单号缺少前导零。')
  if(manual){
    const {id,version,focus:{phase,revision,stamp}}=await view()
    await act('acceptStep',{id,version,phase,revision,stamp})
    await f.restart()
    say('go','开始开发')
    await f.end('按已验收步骤开发')
  }
  await f.pending(2)
  assert.match(f.calls[1].prompt,/前导零.*支付渠道/s)
  assert.doesNotMatch(f.calls[1].prompt,/库存报表|商品编号/)
  assert.match(f.calls[1].prompt,/变更#\d+ 共2项/)
  const w=await view()
  const [c]=w.requirements.changes
  assert.equal(w.requirements.changes.length,1)
  assert.deepEqual(c.receivedBy,[w.tasks[1].run])
  const reply='变更#'+c.seq+'.1 | 通过 | 导出样本仍为 00123\n变更#'+c.seq+'.2 | 未验证 | 缺少支付数据'
  await f.deliver(w.tasks[1],reply)
  await f.restart()
  observeTeamInput(f.room.group,f.main.session,order)
  await f.room.group.workflow.recover()
  const current=await view()
  assert.equal(current.tasks[2].run,undefined)
  assert.equal(f.calls.length,2)
  assert.equal(current.requirements.changes.length,1)
  const result=(await f.room.sessionInfo('main')).group.find(m=>m.run===w.tasks[1].run&&m.kind==='reply')
  assert.deepEqual(Array.from(report(current,result),x=>x.state),['通过','未验证'])
  for(const patch of [{run:first.run},{deleted:true},{edited:true}])assert.equal(report(current,{...result,...patch}).length,0)
  assert.ok(current.progress.reports.some(r=>r.run===result.run&&'m:'+r.replySeq===result.key))
  assert.equal(report(current,{...result,key:'m:unknown'}).length,0)
  // Legacy snapshots have no server-side receipt and must parse the visible text.
  const legacy={...current,progress:undefined}
  assert.equal(report(legacy,{...result,text:reply+'\n'+reply})[0].state,'需核对')
  assert.equal(report(legacy,{...result,text:'> '+reply})[0].state,'未逐项说明')
  assert.equal(report(legacy,{...result,text:'变更#'+c.seq+'.1 | 通过 | 无'})[0].state,'未验证')
})

test('138 visible choices are scoped to one original and double clicks are idempotent',async()=>{
  const posts=[],tick=Promise.withResolvers()
  const context={h,React:{Fragment:'fragment'},span:()=>null,btn:h,scope43:()=>true,useState:()=>[false,()=>{}],
    useRef:()=>({current:false}),api:async(k,args)=>{posts.push(args);await tick.promise},refresh:()=>{}}
  const {requirementNotices:render,ResolveRequirement135:resolve}=runInNewContext(read('change-receipt')+'\n;({requirementNotices,ResolveRequirement135})',context)
  const target={id:'one',phase:'B',stamp:'s',version:2,stage:'开发',goal:'导出'}
  const q={source:'u:q',targets:[target],applied:1,excerpt:'待定部分'}
  const data={team:'t',bindingId:'x',requirementChoices:[q]}
  const item={key:'u:q',mine:true}
  assert.equal(render('main',data,{...item,key:'u:q1'}),null)
  assert.equal(render('main',{...data,requirementChoices:[]},item),null)
  for(const field of ['edited','deleted'])assert.equal(render('main',data,{...item,[field]:true}),null)
  const entry=resolve(render('main',data,item).children.find(c=>c.type===resolve).props)
  const button=entry.children.find(c=>c?.type==='button')
  const first=button.props.onClick()
  await button.props.onClick()
  assert.equal(posts.length,1)
  assert.equal(posts[0].source,'u:q')
  assert.equal(posts[0].stamp,'s')
  assert.equal(JSON.stringify(posts).includes('待定部分'),false)
  tick.resolve()
  await first
})

test('138 switch phases omit missing or invalid splits and retain no content',()=>{
  const data={team:'t',sessionId:'room',bindingId:'a'}
  for(const ms of [1,2,3,4])sampleUi115(data,'qa',10,{requestMs:ms,key:'secret'})
  sampleUi115(data,'qa',10,{requestMs:11})
  sampleUi115(data,'qa',10)
  const t=timings115(data)
  assert.equal(t.qa.n,6)
  assert.deepEqual(t.qa.request,{n:4,median:2.5,p95:4})
  assert.deepEqual(t.qa.after,{n:4,median:7.5,p95:9})
  assert.deepEqual(timings115({...data,bindingId:'b'}),{})
  assert.doesNotMatch(JSON.stringify(t),/secret|room/)
})
test('142 the latest receipt shows the exact pending version, earlier and revoked messages keep their own status',()=>{
  const summary=runInNewContext(read('change-receipt')+'\nchangeReceipt139')
  const w={progress:{issues:[{seq:3}],message:'等待负责人核对'},requirements:{changeImpact:[{seq:4,state:'notify'}]}}
  const note=(seq,...states)=>summary({seq,receivedBy:['r'],items:states.map(state=>({state}))},w)
  assert.equal(note(1,'replaced').label,'原要求已更新')
  assert.equal(note(1,'replaced').follow,'')
  assert.equal(note(1,'revoked').label,'要求已撤销')
  assert.match(note(2,'current','duplicate').label,/纳入计划.*1 项.*合并 1 项/)
  assert.equal(note(3,'current').follow,'等待负责人核对')
  assert.equal(note(4,'current').follow,'等待成员签收')
  assert.equal(note(5,'current').follow,'成员已签收')
  assert.match(note(6,'revoke').label,/撤销 1 项/)
})

test('142 disambiguation posts only the selected stable ID and never attaches to an expired target',async()=>{
  const posts=[]
  const ui={h,span:()=>null,btn:(label,onClick)=>({type:'ignore',onClick}),scope43:()=>true,useState:()=>[false,()=>{}],
    useRef:()=>({current:false}),api:async(_,payload)=>posts.push(payload),refresh:()=>{}}
  const resolve=runInNewContext(read('change-receipt')+'\nResolveRequirement135',ui)
  const target={id:'w',phase:'B',stamp:'s',version:2,stage:'开发',goal:'导出',itemText:'敏感内容'}
  const q={source:'u:q',targets:[{...target,itemId:'R1',expired:true},{...target,itemId:'R2'}]}
  const entry=resolve({sid:'main',data:{team:'t',bindingId:'b'},q})
  const buttons=entry.children.filter(c=>c?.type==='button')
  assert.equal(buttons[0].props.disabled,true)
  await buttons[0].props.onClick()
  await buttons[1].props.onClick()
  assert.equal(posts.length,1)
  assert.equal(posts[0].itemId,'R2')
  assert.doesNotMatch(JSON.stringify(posts),/敏感内容/)
})
test('the same timeline survives delayed policy polls without crossing a team, session or binding',()=>{
  const file=['dispatch','call-tree'].map(name=>
    readFileSync(new URL('../frontend/workflow/'+name+'.js',import.meta.url),'utf8')).join('\n')
  const index=runInNewContext(file+'\nprogressIndex',{teamRounds37})
  const scope={sessionId:'sid',team:'t',bindingId:'b'}
  const data={...scope,members:[],projects:[],group:[
    {key:'u:a',mine:true,time:1,text:'首问'},{key:'a:1',replyTo:'u:a',text:'答复'},
    {key:'u:b',mine:true,time:3,text:'转换为计划'},{key:'u:c',mine:true,time:5,text:'独立问题'}
  ],workflows:[{id:'old',anchor:'w:old',updated:2,snapshot:{state:'done',label:'已完成'}},
    {id:'converted',anchor:'u:b',updated:4,snapshot:{state:'done',label:'已完成'}}]}
  const timeline=index(data)
  assert.deepEqual(Array.from(timeline.past,c=>c.key),['u:c','u:b','w:old','u:a'])
  assert.equal(timeline.past[1].created,3)
  assert.equal(timeline.past[3].answer.key,'a:1')
  for(const progress of ['plan','qa',undefined])
    assert.equal(index({...data,dispatchPolicy:{progress}}),timeline)
  for(const field of Object.keys(scope))assert.notEqual(index({...data,[field]:'other'}),timeline)
})
