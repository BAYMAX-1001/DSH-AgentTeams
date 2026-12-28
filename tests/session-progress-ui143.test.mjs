import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../frontend/sessions/activity.js',import.meta.url),'utf8')
const key={session:'root',team:'team',bindingId:'binding'}
function view(){
  const doc=Object.assign(new EventTarget(),{hidden:true})
  const updates=[],calls=[],providers=[],cleanup=[]
  const ctx={inject:(_,fn)=>fn(ctx),effect:fn=>cleanup.push(fn()),contextMenus:{register:p=>{providers.push(p);return ()=>{}}}}
  const context={document:doc,setTimeout,clearTimeout,AbortController,iconPaths:{},
    h:(name,props,...children)=>({name,props,children}),
    api:(action,body)=>{calls.push({action,...body});return context.reply(action,body)}}
  const ui=runInNewContext(source+';({watchActivity56,pollActivity56,registerFollow143,badge56,activity56})',context)
  ui.registerFollow143(ctx)
  const dispose=ui.watchActivity56(key.session,row=>updates.push(row))
  const load=row=>{
    context.reply=()=>({entries:row?[{...key,items:[],...row}]:[]})
    return ui.pollActivity56()
  }
  const menu=providers.find(p=>p.target==='session')
  const action=()=>menu.resolve({sessionId:key.session})[0]
  return {ui,action,menu,providers,load,context,calls,updates,dispose,cleanup}
}

test('follow never rewrites a real state, adds a line, or changes an idle row to a fake status',async()=>{
  const {ui,load,action,dispose}=view()
  for(const [state,pending,label] of [['done',0,'已完成'],['failed',2,'失败 · 待处理 2'],['running',0,'运行中'],['review',3,'待验收 3']]){
    for(const manualProgress of [undefined,'ongoing','paused','done']){
      const row={state,pending,manualProgress}
      await load(row)
      const badge=ui.badge56(row)
      assert.equal(badge.name,'span')
      assert.equal(badge.children.at(-1),label)
      assert.equal(badge.props['data-at56-status'],state)
      assert.equal(badge.props['data-at143-follow']!==undefined,manualProgress==='ongoing')
      assert.equal(action().label,manualProgress==='ongoing'?'取消关注':'持续关注')
    }
  }
  await load({state:'idle'})
  assert.equal(action().label,'持续关注')
  await load()
  assert.equal(action(),undefined)
  dispose()
})

test('concurrent follow uses one write, keeps pending count and ignores a late batch',async()=>{
  const {ui,action,load,context,calls,updates,dispose}=view()
  await load({state:'failed',pending:2})
  assert.equal(calls[0].includeIdle,true)
  const old=Promise.withResolvers(),answer=Promise.withResolvers()
  context.reply=action=>action==='sessionActivity'?old.promise:answer.promise
  const pending=ui.pollActivity56()
  const first=action().run()
  await action().run()
  assert.deepEqual(calls.slice(2),[{action:'setSessionProgress',...key,progress:'ongoing'}])
  answer.resolve({...key,manualProgress:'ongoing'})
  await first
  old.resolve({entries:[{...key,state:'idle'}]})
  await pending
  assert.equal(updates.at(-1).manualProgress,'ongoing')
  assert.equal(updates.at(-1).pending,2)
  assert.equal(action().label,'取消关注')
  context.reply=()=>({...key,manualProgress:'auto'})
  await action().run()
  assert.equal(action().label,'持续关注')
  assert.equal(updates.at(-1).state,'failed')
  assert.equal(calls.length,4)
  dispose()
})

test('stale bindings, wrong acknowledgements and rejected saves cannot color a recycled session',async()=>{
  const {action,load,context,calls,updates,dispose}=view()
  await load({state:'done'})
  const stale=action()
  await load({state:'done',bindingId:'new'})
  await assert.rejects(stale.run(),/会话已变化/)
  assert.equal(calls.length,2)
  context.reply=()=>{throw Error('请重试。')}
  await assert.rejects(action().run(),/请重试/)
  context.reply=()=>({...key,manualProgress:'ongoing'})
  await assert.rejects(action().run(),/未确认/)
  assert.equal(updates.at(-1).manualProgress,undefined)
  const answer=Promise.withResolvers()
  context.reply=()=>answer.promise
  const pending=action().run()
  await load({state:'running',bindingId:'other'})
  answer.resolve({...key,bindingId:'new',manualProgress:'ongoing'})
  await pending
  assert.equal(updates.at(-1).manualProgress,undefined)
  dispose()
})

test('row, header and blank-row menus share the same subscription and release it on dismissal',async()=>{
  const {ui,providers,load,dispose,cleanup}=view()
  assert.deepEqual(providers.map(p=>p.target),['session','sessionHeader','local-team-blank-session'])
  let changes=0
  for(const provider of providers){
    const [obs]=provider.observe({sessionId:'root'})
    const close=obs.subscribe(()=>changes++)
    assert.equal(ui.activity56.size,1)
    assert.equal(ui.activity56.get('root').listeners.size,2)
    await load({state:'running',count:changes+1})
    assert.equal(obs.getSnapshot().count,changes)
    close()
    assert.equal(ui.activity56.get('root').listeners.size,1)
  }
  assert.equal(changes,3)
  dispose()
  assert.equal(ui.activity56.size,0)
  cleanup.reverse().forEach(f=>f())
})
