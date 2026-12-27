import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {sampleUi115,timer115,timings115} from '../frontend/manager/timings.mjs'
import {workSummary} from '../plugin/group-work-summary.js'

const summary=p=>workSummary(p,new Map(),new Map())
const job=()=>({name:'乙',run:'r',status:'running',progress:[],
  receipt:{accepted:true,acceptedAt:1},execution:{run:'r',task:'核对订单',waitingFor:[],monitor:{}}})

test('129 reports only current public milestones, distinct from actual tool evidence and approval',()=>{
  const p=job()
  const steps=[{title:'核对字段',state:'done'},{title:'比对缺失数',state:'active'},{title:'回归测试',state:'next'}]
  p.progress.push({time:2,text:'进度',steps})
  const status=summary(p)
  assert.deepEqual(status.milestone,{at:2,completed:1,total:3,last:'核对字段',active:'比对缺失数',activeCount:1,upcoming:'回归测试'})
  assert.equal(status.evidence.kind,'receipt')
  assert.deepEqual(status.next,{owner:'乙',action:'回归测试'})
  p.progress.push({time:3,text:'请求确认',steps,blocker:'缺少样例'})
  assert.equal(summary(p).next.owner,'负责人')
  p.status='approval'
  assert.equal(summary(p).next.owner,'你')
  assert.ok(!summary(p).milestone)
  p.status='running'
  p.progress.push({time:4,text:'修订中'})
  assert.ok(!summary(p).milestone)
  p.progress.push({time:5,steps:[{title:'测试',state:'done'}]})
  assert.match(summary(p).next.action,/提交交付/)
  assert.ok(!JSON.stringify(summary(p)).includes('%'))
  p.receipt.paused=true
  assert.ok(!summary(p).milestone)
  p.execution.task=null
  assert.equal(summary(p),undefined)
})

test('130 UI navigation counts resolved attempts, successful paged jumps and fallbacks separately',()=>{
  const scope={team:'private-team',bindingId:'private-id',sessionId:'private-session'}
  const finish=timer115(scope,'jump')
  finish({paged:true,fallback:true,key:'private'})
  finish()
  const failed=timings115(scope).jump
  assert.deepEqual(failed.history,{n:0,median:null,p95:null,attempts:1,fallbacks:1})
  sampleUi115(scope,'jump',2500,{fallback:true})
  sampleUi115(scope,'jump',6)
  sampleUi115(scope,'jump',38,{paged:true})
  const {jump}=timings115(scope)
  assert.equal(jump.n,2)
  assert.equal(jump.attempts,4)
  assert.equal(jump.p95,38)
  assert.deepEqual(jump.history,{n:1,median:38,p95:38,attempts:2,fallbacks:1})
  assert.doesNotMatch(JSON.stringify(jump),/private/)
  for(let i=0;i<128;i++)sampleUi115(scope,'jump',i)
  assert.deepEqual(timings115(scope).jump,{n:128,median:63.5,p95:121,attempts:128,fallbacks:0})
  assert.deepEqual(timings115({...scope,bindingId:'different'}),{})
})

test('127.2 native step receipt sends source and sign-off version once and cannot advance another reply',async()=>{
  const ui=readFileSync(new URL('../frontend/chat/requirements.js',import.meta.url),'utf8')
  const called=[],data={canPost:true,bindingId:'b',sessionId:'main',team:'g',workflows:[{
    id:'p',version:2,focus:{following:true,accepted:true,phase:'A',revision:3,stamp:'s',next:[{name:'开发',id:'B'}],
      feedback:{source:'u:a',notice:'待推进',target:'B'}}}]}
  const action=runInNewContext(ui+'\nquestionAction',{
    teamRounds37:()=>({tails:new Map([['a:r',{tail:'a:r'}]])}),
    h:(tag,props,...children)=>typeof tag==='function'?tag(props):children,box:(_cls,...children)=>children,span:()=>null,
    useState:value=>[value,()=>{}],useRef:current=>({current}),btn:(text,click)=>({text,click}),
    api:async(name,body)=>called.push({name,...body}),refresh:async()=>{}
  })
  const view=key=>action('main',data,{key:'a:r',originKey:key},{key})
  assert.equal(view('u:b'),null)
  const enter=view('u:a').flat().find(row=>row?.text==='进入开发')
  await Promise.all([enter.click(),enter.click()])
  assert.deepEqual(called,[{name:'groupWorkflow',session:'main',bindingId:'b',team:'g',op:'advanceStep',
    id:'p',version:2,phase:'A',revision:3,stamp:'s',source:'u:a',target:'B',confirmed:true}])
  data.workflows[0].held='暂停'
  assert.ok(!view('u:a').flat().some(row=>row?.click))
})
