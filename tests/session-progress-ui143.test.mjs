import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../frontend/sessions/activity.js',import.meta.url),'utf8')
const key={session:'root',team:'team',bindingId:'binding'}
function view(){
  const doc=Object.assign(new EventTarget(),{hidden:true,defaultView:{innerWidth:280,innerHeight:400}})
  doc.createElement=type=>({
    type,ownerDocument:doc,dataset:{},style:{},attrs:{},children:[],offsetWidth:235,offsetHeight:190,
    getBoundingClientRect:()=>({right:195,top:350,bottom:370}),
    setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},
    append(...nodes){this.children.push(...nodes);for(const n of nodes)n.isConnected=true},
    remove(){this.isConnected=false},showPopover(){},focus(){doc.activeElement=this}
  })
  const trigger=doc.createElement('button')
  trigger.dataset.at143Session=key.session
  doc.body=doc.createElement('body')
  doc.body.append(trigger)
  const changes=new EventTarget(),updates=[],calls=[],reloads=[]
  changes.addEventListener('sessionProgress',e=>reloads.push(e.detail))
  const context={document:doc,changes,CustomEvent,setTimeout,clearTimeout,AbortController,
    api:(action,body)=>{calls.push({action,...body});return context.reply(action,body)}}
  const ui=runInNewContext(source+';({watchActivity56,pollActivity56,progressLabel143,toggleProgress143})',context)
  const event=key=>({currentTarget:trigger,key,preventDefault(){this.prevented=true},stopPropagation(){this.stopped=true}})
  const open=()=>{
    const click=event()
    ui.toggleProgress143(click,key.session)
    assert.ok(click.prevented&&click.stopped)
    const menu=doc.body.children.at(-1)
    const choice=mode=>menu.children.find(c=>c.dataset.at143Progress===mode)
    return {menu,choice,press:key=>menu.onkeydown(event(key))}
  }
  const dispose=ui.watchActivity56(key.session,row=>updates.push(row))
  const load=row=>{
    context.reply=()=>({entries:[{...key,items:[],...row}]})
    return ui.pollActivity56()
  }
  return {ui,doc,trigger,open,load,context,calls,reloads,updates,dispose}
}

test('manual progress overrides child completion but keeps execution and pending signals',()=>{
  const {ui,dispose}=view()
  const label=(state,manualProgress,extra)=>ui.progressLabel143({state,manualProgress,...extra}).text
  assert.equal(label('idle'),'标进度')
  assert.equal(label('done'),'已完成')
  assert.equal(label('done','ongoing'),'进行中')
  assert.equal(label('done','paused'),'暂缓')
  assert.equal(label('failed','done',{pending:2}),'已完成 · 失败 · 待处理 2')
  assert.equal(label('running','paused'),'暂缓 · 运行中')
  assert.equal(label('review','ongoing',{pending:3}),'进行中 · 待验收 3')
  assert.equal(label('review','auto',{pending:1,step:'1/2'}),'待验收 1/2')
  const compact=state=>ui.progressLabel143({state,manualProgress:'done',pending:1}).compact
  assert.equal(compact('waiting'),'已完成\n待处理 1')
  assert.equal(compact('failed'),'已完成 · 失败\n待处理 1')
  assert.equal(compact('running'),'已完成 · 运行中\n待处理 1')
  dispose()
})

test('keyboard selection updates only the bound team and a late batch cannot revert the new label',async()=>{
  const {ui,doc,trigger,open,load,context,calls,reloads,updates,dispose}=view()
  await load({state:'idle'})
  assert.equal(calls[0].includeIdle,true)
  const {menu,choice,press}=open()
  assert.equal(doc.activeElement,choice('auto'))
  assert.equal(choice('auto').attrs['aria-checked'],'true')
  assert.equal(menu.style.left,'8px')
  assert.equal(menu.style.top,'156px')
  press('ArrowDown')
  assert.equal(doc.activeElement,choice('ongoing'))
  const old=Promise.withResolvers(),answer=Promise.withResolvers()
  context.reply=action=>action==='sessionActivity'?old.promise:answer.promise
  const pending=ui.pollActivity56()
  const first=choice('ongoing').onclick()
  await choice('ongoing').onclick()
  assert.deepEqual(calls.slice(2),[{action:'setSessionProgress',...key,progress:'ongoing'}])
  answer.resolve({...key,manualProgress:'ongoing'})
  await first
  assert.equal(menu.isConnected,false)
  assert.equal(doc.activeElement,trigger)
  assert.deepEqual(reloads,['root'])
  old.resolve({entries:[{...key,state:'idle'}]})
  await pending
  assert.equal(updates.at(-1).manualProgress,'ongoing')
  open().press('Escape')
  assert.equal(doc.activeElement,trigger)
  assert.equal(calls.length,3)
  dispose()
})

test('stale bindings, failed saves and removed rows cannot change another session',async()=>{
  const {open,load,context,calls,reloads,updates,dispose}=view()
  await load({state:'done'})
  const stale=open()
  await load({state:'done',bindingId:'new'})
  await stale.choice('paused').onclick()
  assert.equal(calls.length,2)
  const {menu,choice}=open()
  context.reply=()=>{throw Error('请重试。')}
  await choice('done').onclick()
  assert.equal(menu.children.find(c=>c.attrs.role==='alert').textContent,'请重试。')
  assert.equal(updates.at(-1).manualProgress,undefined)
  assert.deepEqual(reloads,[])
  dispose()
  assert.equal(menu.isConnected,false)
  await choice('paused').onclick()
  assert.equal(calls.length,3)
})
