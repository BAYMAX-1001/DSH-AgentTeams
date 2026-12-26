import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {setImmediate as tick} from 'node:timers/promises'
import {fixture} from './dispatch-fixture.mjs'
import {teamSettings} from '../plugin/team-settings.js'

const source=['chat/reading.js','panel/settings-center.js'].map(name=>
  readFileSync(new URL('../frontend/'+name,import.meta.url),'utf8')).join('\n')
const h=(type,props,...children)=>typeof type==='function'?type(props):{type,props:props||{},children}
const box=(className,...children)=>h('div',{className},...children)
const nodes=v=>Array.isArray(v)?v.flatMap(nodes):v?.type?[v,...nodes(v.children)]:[]
const label=v=>Array.isArray(v)?v.map(label).join(''):v?.type?label(v.children):typeof v==='string'?v:''

// Only the view and its host are simulated. Both preview and save go to the real service.
async function center(t){
  const {room}=fixture(t,{approval:true})
  const data=await room.sessionInfo('main')
  const streams=new Map([['main',{view:{data}}],['other',{view:{data:await room.sessionInfo('other')}}],
    ['foreign',{view:{data:{...data,team:'foreign'}}}]])
  const dialog={showModal(){this.open=true},close(){this.open=false}}
  let cursor=0,mount,cleanup
  const state=[],calls=[],refreshes=[],links=[]
  const useState=initial=>{
    const i=cursor++
    if(!(i in state))state[i]=initial
    return [state[i],next=>state[i]=next]
  }
  const component=runInNewContext(source+'\nSettingsCenter90',{
    h,box,span:box,glyph:()=>null,directoryName:()=>data.workspaceId,streams,AbortController,setTimeout,clearTimeout,
    MainModel95:({disabled})=>h('button',{'data-model':true,disabled}),
    btn:(label,onClick,className,disabled)=>h('button',{className,onClick,disabled},label),
    useState,useRef:v=>useState({current:v})[0],onLayout:fn=>{mount=fn},refresh:id=>refreshes.push(id),
    api:(action,p,signal)=>{
      calls.push({action,...p,signal})
      return teamSettings(room,p)
    }
  })
  const render=()=>{
    cursor=0
    const root=component({sid:'main',data,close:key=>links.push(key)})
    root.props.ref.current=dialog
    return root
  }
  const find=(key,v)=>nodes(render()).find(n=>n.props[key]===v)
  const preset=v=>find('data-preset',v).props.onClick()
  const scope=v=>find('data-scope',v).props.onClick()
  const save=()=>find('className','at9-primary at90-save')?.props
  const effective=()=>label(find('className','at90-effective'))
  render();cleanup=mount()
  t.after(cleanup)
  await tick()
  assert.ok(dialog.open)
  assert.ok(find('data-preset','inherit')?.props['aria-pressed'],label(render()))
  return {room,streams,calls,refreshes,dialog,links,cleanup,render,preset,scope,save,effective,find}
}

test('settings center previews the server decision, saves once and restores inheritance without closing',async t=>{
  const ui=await center(t)
  const {calls,scope,preset,save,effective}=ui
  assert.match(effective(),/当前生效自动推进 · 来自团队默认/)
  assert.match(label(ui.render()),/回答模式快速智能深度/)
  assert.match(label(ui.render()),/团队审批已开启/)
  assert.ok(save().disabled)
  const pending=preset('simple')
  await preset('confirm')
  assert.ok(save().disabled)
  await pending
  assert.equal(calls.length,2)
  assert.match(effective(),/保存后生效轻量分工 · 来自本会话/)
  assert.equal((await ui.room.sessionInfo('main')).dispatchPolicy.local,false)
  const click=save().onClick
  await Promise.all([click(),click()])
  assert.deepEqual(calls.map(c=>c.op),['status','preview','save'])
  assert.ok(calls.every(c=>c.action==='teamSettings'&&c.session==='main'&&c.bindingId&&c.team&&c.workspaceId))
  assert.equal(calls[1].version,calls[2].version)
  assert.equal(calls[1].confirmed,undefined)
  assert.equal(calls[2].confirmed,true)
  assert.deepEqual(ui.refreshes,['main'])
  assert.match(effective(),/当前生效轻量分工 · 来自本会话/)
  scope('workspace')
  await preset('confirm')
  assert.match(effective(),/保存后生效轻量分工 · 来自本会话/)
  assert.match(label(ui.render()),/不会覆盖/)
  await save().onClick()
  assert.deepEqual(ui.refreshes,['main','main','other'])
  assert.equal((await ui.room.sessionInfo('other')).dispatchPolicy.mode,'confirm')
  scope('session')
  await preset('inherit')
  await save().onClick()
  assert.match(effective(),/当前生效计划先确认 · 来自工作区默认/)
  assert.ok(save().disabled&&ui.dialog.open)
  assert.match(label(ui.render()),/已保存本会话设置/)
})

test('stale confirmation blocks resubmission until refresh and a new preview',async t=>{
  const ui=await center(t)
  await ui.preset('confirm')
  const {session,bindingId,team,workspaceId,version}=ui.calls.at(-1)
  await teamSettings(ui.room,{session,bindingId,team,workspaceId,version,op:'save',scope:'workspace',preset:'simple',confirmed:true})
  await ui.save().onClick()
  assert.match(label(ui.find('role','alert')),/刷新/)
  assert.equal(ui.save(),undefined)
  await ui.find('className','at9-link at90-refresh').props.onClick()
  assert.match(ui.effective(),/轻量分工 · 来自工作区默认/)
  assert.ok(ui.save().disabled)
  await ui.preset('auto')
  assert.notEqual(ui.calls.at(-1).version,version)
  ui.scope('workspace')
  assert.match(label(ui.find('role','alert')),/尚未保存/)
  ui.find('className','at9-primary at95-discard').props.onClick()
  assert.ok(ui.save().disabled)
  assert.doesNotMatch(ui.effective(),/保存后/)
})

test('changed bindings and unmounted dialogs cannot apply old actions or consume late previews',async t=>{
  const ui=await center(t)
  await ui.preset('auto')
  const view=ui.streams.get('main').view
  view.data={...view.data,bindingId:'changed'}
  await ui.save().onClick()
  assert.match(label(ui.find('role','alert')),/已变化/)
  assert.equal(ui.calls.length,2)
  const next=await center(t)
  const late=next.preset('confirm')
  next.cleanup()
  assert.ok(next.calls.at(-1).signal.aborted)
  await late
  assert.doesNotMatch(next.effective(),/保存后/)
  assert.equal(next.dialog.open,false)
})

test('answer and preset edits stay in the dialog and closing asks before discarding',async t=>{
  const ui=await center(t)
  await ui.preset('simple')
  await ui.find('data-answer','deep').props.onClick()
  assert.equal(ui.find('data-model',true).props.disabled,true)
  ui.find('aria-label','关闭配置中心').props.onClick()
  assert.match(label(ui.find('role','alert')),/2 项更改尚未保存/)
  ui.find('className','at9-link at95-back').props.onClick()
  assert.deepEqual(ui.links,[])
  assert.equal(ui.dialog.open,true)
  assert.deepEqual(ui.calls.map(c=>c.op),['status','preview','preview'])
  await ui.save().onClick()
  assert.equal((await ui.room.sessionInfo('main')).answerMode.mode,'deep')
  assert.equal(ui.find('data-model',true).props.disabled,false)
  assert.equal((await ui.room.sessionInfo('other')).answerMode.mode,'auto')
  await ui.preset('inherit')
  ui.render().props.onCancel({preventDefault(){}})
  ui.find('className','at9-primary at95-discard').props.onClick()
  assert.ok(!ui.dialog.open)
  assert.equal((await ui.room.sessionInfo('main')).dispatchPolicy.autoPlan,false)
})

test('the tester warning leads to an editable team preview with scoped confirmation',async t=>{
  const ui=await center(t)
  const set=(key,value)=>ui.find('data-setting',key).props.onChange({target:{checked:value,value:String(value)}})
  await ui.find('className','at9-link at95-test').props.onClick()
  assert.ok(ui.find('data-scope','team').props['aria-pressed'])
  assert.equal(ui.find('data-setting','tester').props.checked,true)
  assert.equal(ui.find('data-preset','inherit'),undefined)
  await set('timeout',4)
  assert.ok(ui.save().disabled)
  assert.match(label(ui.find('role','alert')),/单步超时/)
  await set('timeout',1200)
  await set('review',true)
  await set('approval',false)
  await ui.save().onClick()
  const decision=label(ui.find('role','alert'))
  assert.match(decision,/启用团队测试角色/)
  assert.match(decision,/关闭分工/)
  assert.equal(ui.calls.filter(c=>c.op==='save').length,0)
  ui.find('className','at9-link at95-back').props.onClick()
  await set('approval',true)
  await ui.save().onClick()
  assert.doesNotMatch(label(ui.find('role','alert')),/关闭分工/)
  await ui.find('className','at9-primary at95-grant').props.onClick()
  assert.ok(ui.calls.at(-1).confirmation)
  const team=ui.room.db.snapshot(ui.calls.at(-1).team)
  assert.ok(team.testerEnabled&&team.approval&&team.reviewEnabled)
  assert.equal(team.timeout,1200)
  assert.ok(ui.dialog.open)
  assert.deepEqual(ui.refreshes,['main','other'])
})

test('workspace settings are edited together and permission increases require confirmation',async t=>{
  const ui=await center(t)
  const set=(key,value)=>ui.find('data-setting',key).props.onChange({target:{checked:value,value:String(value)}})
  ui.scope('workspace')
  await set('lean',true)
  await set('qa.allowDelete',false)
  await set('qa.maxRetests',1)
  await set('qa.mode','paired')
  assert.match(label(ui.render()),/只读检查/)
  await ui.save().onClick()
  assert.match(label(ui.find('role','alert')),/配对 Chrome/)
  await ui.find('className','at9-primary at95-grant').props.onClick()
  assert.ok((await ui.room.sessionInfo('other')).leanContext)
  assert.equal(ui.find('data-setting','qa.maxRetests').props.value,1)
  assert.equal(ui.find('data-setting','qa.allowDelete').props.checked,false)
  await set('qa.allowDelete',true)
  ui.find('className','at9-link at95-undo').props.onClick()
  assert.ok(ui.save().disabled)
  assert.equal(ui.find('data-setting','qa.allowDelete').props.checked,false)
  assert.deepEqual(ui.refreshes,['main','other','foreign'])
})
