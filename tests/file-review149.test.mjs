import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

// Exercise the real component's decision callbacks without a live conversation.
const js=readFileSync(new URL('../frontend/composer/approvals.js',import.meta.url),'utf8')
const section=js.slice(js.indexOf('function fileReviewPlan('),js.indexOf('function ActionBody143('))
function fixture(){
  const data={team:'t',bindingId:'b',leader:'l',canPost:true,projects:[]}
  const plan={w:{id:'plan',version:5,focus:{phase:1,revision:9}},fileWaits:[{fileNode:'A',fileTicket:'ticket'}]}
  const source={session:'old',name:'成员',run:'run',title:'旧会话',required:['a','b'],checked:[],missing:['b'],conflicts:['a']}
  const response={id:'plan',version:5}
  const base={fileTicket:'ticket',node:'A',paths:['a'],owners:[],sources:[source],inspectToken:'version1'}
  const blocked={...response,fileBlock:{...base,reason:'请核对',canInspect:true}}
  const review={...response,fileReview:{...base,token:'approve1',sources:[{...source,checked:['a']}]}}
  let action,choice,refreshing,origin,location
  const calls=[]
  const h=(...args)=>args
  const offer=Object.assign(h,{approval:d=>{choice=d;return d.title}})
  const {openFileReview,FileReview}=runInNewContext(section+';({openFileReview,FileReview})',{
    planContinuations144:()=>[plan],activeFlow75:()=>data,display43:()=>({action143:action}),
    requestAction143:(sid,live,next)=>{action=next},refresh:async()=>refreshing?.(),facade:()=>null,
    api:async(name,body)=>{assert.equal(name,'groupWorkflow');calls.push(body);return review},
    navigate:(sid,options)=>{location={sid,...options}},
    useRef:current=>({current}),useState:v=>[v,()=>{}],h,box:h,span:h,decisionButton146:h,
    btn:(text,callback)=>{if(text==='查看原会话')origin=callback;return text}
  })
  openFileReview('here',data,blocked)
  function draw(){
    const view=FileReview({sid:'here',data,action,offer,pick(){action=null}})
    return {choice,view:JSON.stringify(view),origin}
  }
  return {draw,calls,data,plan,get location(){return location},change:fn=>{refreshing=fn}}
}
test('file review offers origin navigation, inspection and separate versioned approval',async()=>{
  const f=fixture(),first=f.draw()
  assert.equal(first.choice.allowLabel,'核对当前文件')
  assert.match(first.view,/旧会话.*路径不存在.*合并冲突/)
  await first.origin()
  assert.equal(f.location.sid,'old')
  assert.equal(f.location.fileReturn.sid,'here')
  assert.equal(f.location.run,'run')
  assert.equal(f.calls.length,0)
  await Promise.all([first.choice.allow(),first.choice.allow()])
  assert.equal(f.calls.length,1)
  assert.equal(f.calls[0].fileRecovery,true)
  assert.equal(f.calls[0].fileInspect,'version1')
  assert.equal('fileApproval' in f.calls[0],false)
  assert.equal(first.choice.ready(),false)
  const next=f.draw()
  assert.match(next.view,/仅解除占用 · a.*已读取 · a/)
  assert.equal(next.choice.allowLabel,'已核对，继续计划')
  await next.choice.allow()
  assert.equal(f.calls[1].fileInspect,'version1')
  assert.equal(f.calls[1].fileApproval,'approve1')
  assert.equal(f.calls[1].fileTicket,'ticket')
  assert.equal(f.calls[1].fileNode,'A')
  assert.equal(f.calls[1].session,'here')
  assert.equal(f.calls[1].op,'resumePending')
})
for(const key of ['bindingId','leader','team','canPost','ticket','version','dismiss'])
  test('stale file review cannot submit after '+key,async()=>{
    const f=fixture()
    await f.draw().choice.allow()
    const {choice}=f.draw()
    f.change(()=>{
      if(key==='ticket')f.plan.fileWaits[0].fileTicket='new'
      else if(key==='version')f.plan.w.version++
      else if(key==='dismiss')choice.reject()
      else f.data[key]=null
    })
    if(key==='dismiss')choice.reject()
    await choice.allow()
    assert.equal(f.calls.length,1)
  })
