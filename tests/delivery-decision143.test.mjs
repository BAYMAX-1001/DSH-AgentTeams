import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../frontend/composer/main-delivery.js',import.meta.url),'utf8')
function fixture(){
  const data={kind:'team',sessionId:'s',bindingId:'b',team:'t',leader:'l',canPost:true,
    summaryAlerts:[{run:'a',retryable:true},{run:'b',retryable:false}],
    mainDelivery:{items:[{key:'one',admitted:true,hasText:true},{key:'two',admitted:false,hasText:true}]}}
  const state={phase:'plain',draft:''},field={state:{getSnapshot:()=>state},setDraft:text=>{state.draft=text},focus(){}}
  const f={state,calls:[],buttons:[],done:0,result:{ok:true}}
  const render=runInNewContext(source+'\nDeliveryDecision143',{
    disposed:false,latest:()=>data,facade:()=>field,useRef:current=>({current}),useState:v=>[v,()=>{}],
    onLayout:fn=>{f.unmount=fn()},h:()=>null,box:()=>true,btn:(name,run,cls,disabled)=>f.buttons.push({name,run,disabled}),
    refresh:()=>{},api:async(name,args)=>{f.calls.push({name,...args});return f.result}
  })
  f.show=(keys,allowed=true)=>{
    f.buttons=[]
    render({sid:'s',data,useAccess:()=>allowed,onDone:()=>f.done++,...keys})
    return f.buttons.map(b=>b.name)
  }
  return f
}

test('summary dialog acts on one batch, keeps blocked results open, and never starts work on mount',async()=>{
  const f=fixture()
  assert.deepEqual(f.show({summaryKey:'absent'}),[])
  assert.deepEqual(f.show({summaryKey:'a',deliveryKey:'one'}),[])
  assert.deepEqual(f.show({summaryKey:'a'}),['重新检查汇总'])
  assert.equal(f.calls.length,0)
  f.result={ok:true,summaryAlerts:[{run:'a',reason:'预算不足'}]}
  await Promise.all([f.buttons[0].run(),f.buttons[0].run()])
  assert.deepEqual(f.calls,[{name:'groupSummaryWake',session:'s',bindingId:'b',team:'t',leader:'l',run:'a',op:'wake'}])
  assert.equal(f.done,0)
  assert.deepEqual(f.show({summaryKey:'b'}),['忽略提醒'])
  await f.buttons[0].run()
  assert.equal(f.calls[1].op,'dismiss')
  assert.equal(f.done,1)
})

test('delivery dialog restores only unadmitted text, preserving an edited draft and ignoring a late reply',async()=>{
  const f=fixture()
  assert.deepEqual(f.show({deliveryKey:'one'}),['忽略'])
  assert.deepEqual(f.show({deliveryKey:'two'},false),['忽略','恢复文字到草稿'])
  assert.equal(f.buttons[1].disabled,true)
  await f.buttons[1].run()
  assert.equal(f.calls.length,0)
  f.show({deliveryKey:'two'})
  f.result={key:'two',text:'原文'}
  const edited=f.buttons[1].run()
  f.state.draft='编辑中'
  await edited
  assert.equal(f.state.draft,'编辑中')
  f.state.draft=''
  const late=f.buttons[1].run()
  f.unmount()
  await late
  assert.equal(f.state.draft,'')
  assert.equal(f.done,0)
  f.show({deliveryKey:'two'})
  await f.buttons[1].run()
  assert.equal(f.state.draft,'原文')
  assert.equal(f.done,1)
  assert.ok(f.calls.every(c=>c.name==='groupDelivery'&&c.op==='restore'&&c.key==='two'))
})
