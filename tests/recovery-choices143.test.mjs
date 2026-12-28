import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {fixture} from './dispatch-fixture.mjs'
import {Notice} from '../plugin/store.js'

const source=(path,start,end)=>{
  const code=readFileSync(new URL('../frontend/'+path,import.meta.url),'utf8')
  return code.slice(code.indexOf(start),code.indexOf(end,code.indexOf(start)))
}
const controls=[
  source('shared/controls.js','const opts=','const row='),
  source('composer/task-bar.js','function replacementMembers(','function MemberWork('),
  source('tasks/controls.js','const groupOps=','function ExecutionDetails('),
  'GroupControls'
].join('\n')

function popup(data,p,send){
  const hooks=[],requests=[],opens=[]
  let index
  const GroupControls=runInNewContext(controls,{
    h:(type,props,...children)=>({type,props:props||{},children}),
    useState:value=>{const i=index++;if(!(i in hooks))hooks[i]=value;return [hooks[i],v=>hooks[i]=v]},
    useRef:value=>hooks[index++]??={current:value},useEffect(){},refresh(){},workerWrites104(){},
    openRun:(...args)=>opens.push(args),
    api:(action,body)=>{requests.push({action,...body});return send?.(body)}
  })
  const rows=n=>Array.isArray(n)?n.flatMap(rows):n?.type?[n,...rows(n.children)]:[]
  const render=()=>{
    index=0
    return rows(GroupControls({sid:'main',data,p,recovery:true}))
  }
  const find=id=>render().find(n=>n.props.className?.split(' ').includes(id)||n.props['aria-label']===id||n.type===id)
  return {find,requests,opens,press:id=>find(id).props.onClick(),
    fill:(id,value)=>find(id).props.onChange({target:{value}}),
    options:()=>render().filter(n=>n.props.className?.includes('at143-option')).map(n=>n.children[0])}
}

test('custom recovery confirms an editable reply and the chosen member receives it without opening a side panel',async t=>{
  const f=fixture(t)
  const job=await f.room.sessionPost('main',{target:f.a,text:'核对结果'})
  await f.pending(1)
  await f.deliver(job,new Notice('模型响应流空闲超时'))
  const data=await f.room.sessionInfo('main'),p=data.projects.find(x=>x.run===job.run)
  let result
  const ui=popup(data,p,async body=>result=await f.room.group.control.act(body))
  assert.ok(ui.options().includes('单独重试'))
  assert.ok(ui.options().includes('改派'))
  assert.ok(!ui.find('at143-custom'))
  ui.press('at26-retry')
  assert.equal(ui.find('strong').children[0],'单独重试 · 甲')
  const text='先复核原始记录，再补充说明'
  assert.equal(ui.requests.length,0)
  const reassigned=popup(data,p,async body=>result=await f.room.group.control.act(body))
  reassigned.press('at26-reassign')
  reassigned.fill('改派',text)
  assert.ok(reassigned.find('at26-apply').props.disabled)
  reassigned.fill('选择接手人',f.b)
  assert.equal(reassigned.find('strong').children[0],'改派 · 乙')
  assert.equal(reassigned.find('改派').props.value,text)
  assert.equal(reassigned.requests.length,0)
  await reassigned.press('at26-apply')
  assert.deepEqual(reassigned.requests,[{action:'groupControl',session:'main',team:data.team,bindingId:data.bindingId,
    thread:p.thread,run:p.run,version:p.receipt.version,op:'reassign',target:f.b,text,confirmed:true}])
  await f.pending(2)
  assert.equal(f.calls[1].member.id,f.b)
  assert.ok(f.calls[1].prompt.includes(text))
  assert.equal(reassigned.opens.length,0)
  await f.deliver(result,'已核对')
})

test('unavailable recovery hands off to the composer and a stale or unreviewed scope never submits',async()=>{
  const data={canPost:true,team:'team',bindingId:'binding',members:[]}
  const receipt={version:'v1',actions:['reassign','stop'],recovery:{allowed:false}}
  const p={name:'甲',member:'a',run:'run',thread:'thread',receipt}
  const ui=popup(data,p)
  assert.deepEqual(ui.options(),['停止执行'])
  receipt.actions=['remaining']
  receipt.recovery={allowed:true,confirmed:1,reads:1,writes:0,unknown:0}
  ui.press('at26-remaining')
  ui.fill('仅继续剩余工作','仅补充结论')
  await ui.press('at26-apply')
  ui.find('input').props.onChange({target:{checked:true}})
  assert.equal(ui.find('at26-apply').props.disabled,false)
  receipt.version='v2'
  assert.ok(ui.find('at26-apply').props.disabled)
  await ui.press('at26-apply')
  receipt.version='v1'
  data.canPost=false
  await ui.press('at26-apply')
  assert.equal(ui.requests.length,0)
})

function blockedDialog(){
  const p={run:'r',thread:'th',member:'writer',name:'甲',status:'blocked',
    receipt:{version:'v1',label:'团队单步超时（900 秒）',actions:[],state:'failed',
      recovery:{allowed:false,confirmed:1,unknown:12},operationOutcome:{state:'unknown'}}}
  const data={team:'t',bindingId:'b',projects:[p],canPost:true,inboxArchive:{'r:r':{version:'s1',revision:4,archived:false}}}
  const hooks=[],calls=[]
  let index,later=0
  const view=runInNewContext([
    source('shared/controls.js','const opts=','const row='),
    source('composer/recovery.js','function recoveryFacts143','function RunLog143'),
    source('composer/recovery.js','function BlockedOptions143','function ExecutionRecovery143'),
    '({BlockedOptions143,recoveryFacts143})'
  ].join('\n'),{
    h:(type,props,...children)=>({type,props:props||{},children}),
    useState:value=>{const i=index++;if(!(i in hooks))hooks[i]=value;return [hooks[i],v=>hooks[i]=v]},
    useRef:value=>hooks[index++]??={current:value},refresh(){},activeFlow75:()=>data,
    api:async(name,params)=>{calls.push({name,...params})},RecoveryReply143(){}
  })
  const rows=n=>Array.isArray(n)?n.flatMap(rows):n?.type?[n,...rows(n.children)]:[]
  const render=()=>{
    index=0
    return rows(view.BlockedOptions143({sid:'main',p,data,later:()=>later++}))
  }
  const find=id=>render().find(n=>n.props.className?.split(' ').includes(id))
  return {p,data,calls,later:()=>later,find,facts:()=>view.recoveryFacts143(p),press:id=>find(id).props.onClick()}
}
test('900-second timeout without operation receipts never offers replay, and a stale archive cannot hide a new alert',async()=>{
  const ui=blockedDialog()
  assert.ok(ui.facts().warn)
  assert.ok(!ui.find('at143-custom')&&ui.find('at143-ask')&&!ui.find('at143-verify'))
  ui.press('at143-archive')
  ui.data.inboxArchive['r:r'].revision++
  await ui.press('at143-resolve')
  assert.ok(ui.find('at9-error'))
  assert.equal(ui.calls.length,0)
  assert.equal(ui.later(),0)
  const next=blockedDialog()
  next.p.workflow='w'
  assert.ok(!next.find('at143-archive'))
  next.data.canPost=false
  assert.ok(!next.find('at143-custom')&&!next.find('at143-ask'))
})
test('only a server-permitted, confirmed file verification can start, once, in the same session and binding',async()=>{
  for(const mode of ['permission','receipt','current']){
    const ui=blockedDialog()
    ui.p.receipt.mayVerify=true
    ui.press('at143-verify')
    assert.equal(ui.calls.length,0)
    if(mode==='permission')ui.p.receipt.mayVerify=false
    if(mode==='receipt')ui.p.receipt.version='v2'
    await Promise.all([ui.press('at143-resolve'),ui.press('at143-resolve')])
    assert.equal(ui.calls.length,mode==='current'?1:0)
    assert.equal(ui.later(),ui.calls.length)
    if(ui.calls.length)assert.deepEqual(ui.calls[0],{name:'groupControl',session:'main',bindingId:'b',team:'t',thread:'th',
      run:'r',member:'writer',version:'v1',op:'verify',confirmed:true})
  }
})
