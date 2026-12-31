import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {runInNewContext} from 'node:vm'
import {randomUUID} from 'node:crypto'
import {setImmediate as next} from 'node:timers/promises'
import {Store} from '../plugin/store.js'
import {ExternalLibrary,parseWorkflowCommand} from '../plugin/external-library.js'

const code=readFileSync(new URL('../frontend/panel/external-workflows.js',import.meta.url),'utf8')
const room={team:'team',bindingId:'binding',workspaceId:'space',name:'测试组',sessionId:'main',kind:'team',canPost:true,group:[]}
const h=(type,props,...children)=>({type,props:props||{},children})
const box=(className,...children)=>h('div',{className},...children)
const nodes=v=>Array.isArray(v)?v.flatMap(nodes):v?.type?[v,...nodes(v.children)]:[]
const text=v=>Array.isArray(v)?v.map(text).join(''):v?.type?text(v.children):typeof v==='string'?v:''
const wait=()=>next()
const base='return { result: args.input }'

async function mount(t,{enabled=false,intercept,runs=[]}={}){
  const home=mkdtempSync(join(tmpdir(),'at-workflow-ui-'))
  const db=new Store(home),lib=new ExternalLibrary(db)
  if(enabled){
    const saved=lib.save(room.team,{name:'订单审核',source:base})
    lib.toggle(room.team,{...saved,enabled:true})
  }
  const calls=[],state=[],view={data:room},timers=new Set(),effects=[]
  const el={open:false,showModal(){this.open=true},close(){this.open=false}}
  let index=0,rendered,layout,cleanup,stop,closed=false
  const useState=initial=>{
    const i=index++
    if(!(i in state))state[i]=initial
    return [state[i],v=>{state[i]=typeof v==='function'?v(state[i]):v}]
  }
  const api=async(action,p,signal)=>{
    assert.equal(action,'externalWorkflow')
    assert.equal(p.session,'main')
    assert.equal(p.bindingId,'binding')
    assert.equal(p.team,room.team)
    calls.push(p)
    await intercept?.(p,signal)
    let item
    if(p.op==='read')item=lib.read(p.team,p.id)
    if(['save','toggle','remove'].includes(p.op))item=lib[p.op](p.team,p)
    return {items:lib.list(p.team),item,names:['订单员','库存员'],runs:[...runs]}
  }
  const {ExternalWorkflows33}=runInNewContext(code+'\n;({ExternalWorkflows33})',{
    h,box,span:box,glyph:()=>null,React:{Fragment:'fragment'},useState,useRef:v=>useState({current:v})[0],
    onLayout:fn=>{layout=fn},useEffect:fn=>{effects.push(fn)},
    btn:(label,onClick,className,disabled=false)=>h('button',{onClick,className,disabled},label),
    format:()=>'',scope43:(s,d)=>JSON.stringify([s,d.team,d.bindingId]),streams:new Map([['main',{view}]]),
    setTimeout,clearTimeout,TextDecoder,TextEncoder,AbortController,api,newMessageId:randomUUID,
    setInterval:fn=>{timers.add(fn);return fn},clearInterval:fn=>timers.delete(fn),document:{hidden:false},
    refresh(){},openPanel(){}
  })
  function render(){
    index=0;effects.length=0
    rendered=ExternalWorkflows33({sid:'main',data:room,close(){closed=true}})
    rendered.props.ref.current=el
    if(!cleanup)cleanup=layout()
    stop?.()
    stop=effects[0]()
    return rendered
  }
  render()
  t.after(()=>{stop?.();cleanup();db.close();rmSync(home,{recursive:true,force:true,maxRetries:3})})
  await wait()
  const button=label=>nodes(render()).find(n=>n.type==='button'&&text(n)===label)
  const field=k=>nodes(render()).find(n=>k==='textarea'?n.type===k:n.type==='input'&&n.props.type===k)
  const press=async label=>{
    const b=button(label)
    assert.ok(b&&!b.props.disabled,'expected available button '+label+' in '+text(rendered))
    b.props.onClick()
    await wait()
  }
  return {button,press,field,lib,calls,view,timers,closed:()=>closed,text:()=>text(render()),
    set:(key,value)=>field(key).props.onChange({target:{value}}),
    upload:async file=>field('file').props.onChange({currentTarget:{files:[file],value:'x'}})}
}

test('import validates extension, UTF-8, nonempty content and byte size before changing the team',async t=>{
  const f=await mount(t)
  for(const [content,name,error] of [[base,'订单.js',/\.workflow\.js/],[new Uint8Array([0xfe]),'x.workflow.js',/UTF-8/],
    ['文'.repeat(22000),'x.workflow.js',/64 KiB/],[' ','x.workflow.js',/内容为空/]]){
    await f.upload(new File([content],name))
    assert.match(f.text(),error)
  }
  assert.deepEqual(f.calls.map(p=>p.op),['list'])
  await f.upload(new File([base],'订单审核.workflow.js'))
  assert.equal(f.field('text').props.value,'订单审核')
  assert.equal(f.field('textarea').props.value,base)
  assert.equal(f.lib.list(room.team).length,0)
  await f.press('保存')
  assert.equal(f.lib.list(room.team)[0].enabled,false)
  assert.ok(!f.button('运行'))
  await f.press('查看并启用')
  assert.equal(f.field('textarea').props.readOnly,true)
  assert.equal(f.field('textarea').props.value,base)
  await f.press('确认启用')
  assert.ok(f.button('运行'))
  const command=f.text().match(/使用「订单审核」工作流[^。]*。/)[0]
  assert.equal(parseWorkflowCommand(command).name,'订单审核')
  await f.press('编辑')
  f.set('text','新的订单审核')
  await f.press('保存')
  assert.equal(f.lib.list(room.team)[0].name,'新的订单审核')
  assert.ok(!f.button('运行'))
})

test('new workflow has a reusable fixed-member template, unsaved drafts and deletion need explicit confirmation',async t=>{
  const f=await mount(t)
  await f.press('新建工作流')
  assert.match(f.field('textarea').props.value,/订单员/)
  f.set('text','检查')
  await f.press('返回')
  await f.press('取消')
  assert.equal(f.field('text').props.value,'检查')
  await f.press('保存')
  await f.press('编辑')
  await f.press('删除')
  assert.equal(f.lib.list(room.team).length,1)
  await f.press('取消')
  assert.equal(f.lib.list(room.team).length,1)
  await f.press('删除')
  await f.press('确认删除')
  assert.equal(f.lib.list(room.team).length,0)
})

test('retries reuse the request id, double clicks do not submit twice and editing the input allocates a new id',async t=>{
  let attempt=0
  const f=await mount(t,{enabled:true,intercept:p=>{if(p.op==='run'&&++attempt<3)throw Error('网络不可用')}})
  await f.press('运行')
  const input='{"batch":"甲"}'
  f.set('textarea',input)
  const click=f.button('开始运行').props.onClick
  click();click()
  await wait()
  assert.equal(attempt,1)
  assert.match(f.text(),/网络不可用/)
  await f.press('开始运行')
  f.set('textarea','乙任务')
  await f.press('开始运行')
  const [first,retry,changed]=f.calls.filter(p=>p.op==='run')
  assert.equal(first.input,input)
  assert.equal(first.requestId,retry.requestId)
  assert.notEqual(first.requestId,changed.requestId)
  assert.equal(changed.input,'乙任务')
  assert.match(f.text(),/暂无运行记录/)
})

test('rejected stale version never enables an unseen body and rebinding blocks further writes',async t=>{
  const f=await mount(t)
  const saved=f.lib.save(room.team,{name:'审核',source:base})
  await f.press('刷新')
  await f.press('查看并启用')
  f.lib.save(room.team,{...saved,source:'return 42'})
  await f.press('确认启用')
  assert.match(f.text(),/更改|更新|变化/)
  assert.equal(f.lib.read(room.team,saved.id).enabled,false)
  await f.press('返回')
  await f.press('编辑')
  f.set('textarea','return true')
  f.view.data={...room,bindingId:'different'}
  await f.press('保存')
  assert.match(f.text(),/会话已变化/)
  assert.ok(!f.calls.some(p=>p.op==='save'))
})

test('running records update only on the records page, long results collapse and stopping preserves dispatched work',async t=>{
  const runs=[{id:'abc',status:'planning',message:'进度'.repeat(200),input:'任务',name:'核对'}]
  const f=await mount(t,{runs})
  assert.equal(f.timers.size,0)
  await f.press('运行记录')
  assert.match(f.text(),/查看完整记录/)
  assert.ok(!f.button('继续'))
  assert.equal(f.timers.size,1)
  runs[0]={...runs[0],status:'waiting',message:'待处理'}
  for(const tick of f.timers)tick()
  await wait()
  await f.press('继续')
  assert.equal(f.calls.at(-1).run,'abc')
  await f.press('停止')
  assert.match(f.text(),/已派发的分工/)
  assert.ok(!f.calls.some(p=>p.op==='stop'))
  await f.press('确认停止')
  assert.equal(f.calls.at(-1).run,'abc')
  runs[0]={...runs[0],status:'done'}
  await f.press('刷新')
  assert.ok(!f.button('停止')&&!f.button('继续'))
  assert.equal(f.timers.size,0)
  await f.press('工作流')
  assert.equal(f.timers.size,0)
})

test('a delayed record refresh cannot dismiss an open stop confirmation',async t=>{
  const gate=Promise.withResolvers()
  let polls=0
  const f=await mount(t,{runs:[{id:'abc',status:'running',name:'核对'}],
    intercept:async p=>{if(p.op==='list'&&++polls===3)await gate.promise}})
  await f.press('运行记录')
  assert.ok(f.button('停止'))
  for(const tick of f.timers)tick()
  await f.press('停止')
  gate.resolve()
  await wait()
  await f.press('确认停止')
  assert.equal(f.calls.at(-1).op,'stop')
  assert.equal(f.calls.at(-1).run,'abc')
})
