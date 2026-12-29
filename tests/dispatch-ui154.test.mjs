import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {fixture,item} from './dispatch-fixture.mjs'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'

const read=file=>readFileSync(new URL('../frontend/'+file,import.meta.url),'utf8').replace(/export \{.*\}/,'')
const approvals=read('composer/approvals.js')
const source=['chat/round-index.mjs','chat/delegation.js','tasks/deadlines.js','tasks/alerts.js','composer/recovery.js']
  .map(read).concat(approvals.slice(approvals.indexOf('function selectedAction143('),approvals.indexOf('const confirmedAnswers144='))).join('\n')
const h=(type,props,...children)=>({type,props:props||{},children})
const nodes=x=>Array.isArray(x)?x.flatMap(nodes):x?.type?[x,...nodes(x.children)]:[]
const label=x=>Array.isArray(x)?x.map(label).join(''):x?.type?label(x.children):typeof x==='string'?x:''
const by=(tree,cls)=>nodes(tree).filter(n=>n.props.className?.split(' ').includes(cls))
const box=(className,...children)=>h('div',{className},...children)
const noop=()=>{}
function frontend(){
  const actions=[],calls=[],messages=[]
  const view=runInNewContext(source+';({teamRounds37,Delegation58,RunAlert80,WorkerLog,RecoveryDetails143,recoveryFacts143,RecheckWrites113,selectedAction143})',{
    h,box,span:box,btn:(text,onClick,className)=>h('button',{className,onClick},text),
    useState:v=>[v,x=>messages.push(x)],useRef:current=>({current}),useEffect:noop,format:String,tick:String,glyph:noop,face:noop,
    MarkdownText:null,GroupMenu:noop,TaskBody78:noop,DeliveryFiles:noop,refresh:noop,elapsed:String,
    requestAction143:(sid,data,request)=>actions.push({sid,...request}),
    api:async(name,payload)=>{calls.push({name,...payload});return {verified:true}}
  })
  return {...view,actions,calls,messages}
}

test('154 a merged delegation acknowledgement keeps its own dispatch warning visible',async t=>{
  const f=fixture(t)
  f.user('q','核对清单')
  await f.send([item('核对订单')])
  await f.pending(1)
  await f.end('甲已完成修改。')
  const data=await f.room.sessionInfo('main'),view=frontend()
  const round=view.teamRounds37(data).rounds.get('u:q')
  assert.ok(round.dispatch58)
  const tree=view.Delegation58({sid:'main',data,round,rows:[]})
  const warnings=by(tree,'at144-dispatch-check')
  assert.equal(warnings.length,1)
  assert.equal(warnings[0].props['data-dispatch-check'],'delivery')
  assert.match(label(tree),/甲已完成修改。.*交付待核对/)
  assert.equal(view.calls.length,0)
})

for(const [code,reason,action,hint] of [
  ['writer_required','必改文件待核对','核对必改文件',/补齐漏项/],
  ['merge_business','合并业务待核对','核对合并结果',/验收条件/]
])test('154 '+code+' stays visible on the right run without a silent retry',hostOptions,async t=>{
  const merge=code==='merge_business',file='src/limits.js'
  const f=await mergeHost(t,{file,base:'const minQty = 1;\n\nconst maxQty = 100;\n'})
  writeFileSync(join(f.repo,'src/b.txt'),'old\n')
  const {id}=await f.call('group_plan',{op:'draft',goal:'最低订购量不高于最高订购量',tasks:[
    {id:'A',member:'甲',task:merge?'修改最低订购量':'必须同时修改 src/limits.js 和 src/b.txt',writeScopes:[file,'src/b.txt']},
    ...merge?[{id:'B',member:'乙',task:'修改最高订购量',writeScopes:[file]}]:[],
    {id:'C',member:'丙',task:'根据调整后的订购量生成清单',after:merge?['A','B']:['A']}]})
  const count=merge?2:1
  await f.pending(count)
  const jobs=f.room.group.workflow.runs(id)
  for(const job of jobs)await f.ok(f.agent(job),'read')
  await f.ok(f.agent(jobs[0]),'edit',{old_string:'minQty = 1',new_string:'minQty = 60'})
  if(merge)await f.ok(f.agent(jobs[1]),'edit',{old_string:'maxQty = 100',new_string:'maxQty = 40'})
  for(const job of jobs)await f.deliver(job,'已全部核对。')
  const data=await f.room.sessionInfo('main'),view=frontend()
  const p=data.projects.find(x=>x.run===jobs.at(-1).run)
  assert.equal(p.receipt.code,code)
  const props={sid:'main',data,p}
  const alert=view.RunAlert80(props),log=view.WorkerLog({...props,chat:true})
  for(const surface of [alert,log]){
    assert.ok(label(surface).includes(reason))
    assert.match(label(surface),hint)
    assert.doesNotMatch(label(surface),/limits\.js|b\.txt|已全部核对/)
    assert.equal(label(by(surface,'at154-writer')),action)
  }
  const details=view.RecoveryDetails143(props)
  assert.ok(label(details).includes(reason))
  assert.match(view.recoveryFacts143(p).advice.join(''),hint)
  if(p.receipt.operationOutcome?.state==='unknown')assert.match(label(details),/操作结果未确认/)
  by(alert,'at154-writer')[0].props.onClick()
  assert.equal(view.actions.length,1)
  assert.equal(view.selectedAction143(data,view.actions[0],[]).project,p)
  assert.equal(view.calls.length,0)
  assert.equal(f.calls.length,count)
  assert.equal(by(view.RunAlert80({...props,data:{...data,canPost:false}}),'at154-writer').length,0)
  assert.equal(view.RunAlert80({...props,p:{...p,receipt:{...p.receipt,nextRun:'new'}}}),null)
  if(p.receipt.mayRecheckWrites){
    const form=view.RecheckWrites113(props)
    await nodes(form).find(n=>n.type==='button').props.onClick()
    assert.equal(view.calls[0].op,'recheckWrites')
    assert.ok(view.messages.some(x=>hint.test(x)&&/未重发任务/.test(x)))
  }
})
