import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import test from 'node:test'

const source=readFileSync(new URL('../frontend/acceptance/project.js',import.meta.url),'utf8')
const h=(type,props,...children)=>({type,props:props||{},children})
const box=(className,...children)=>h('div',{className},...children)
const nodes=el=>el?.type?[el,...el.children.flatMap(nodes)]:[]
const text=el=>el?.type?el.children.map(text).join(''):String(el||'')
const tick=()=>new Promise(resolve=>setImmediate(resolve))
const url='http://127.0.0.1:5173/'
const defaults={
  name:'小鱼',requirement:'请测试订单导出',intent:'run',sites:[{url,reason:'工作区首页'}],
  mode:'isolated',access:'read',repo:{name:'商城',path:'C:/store'},repos:[],services:[],
  questions:[{id:'a',title:'订单导出',count:2},{id:'b',title:'登录页',count:3}],recommended:'a',
  options:[
    {id:'doc',name:'订单设计.md',group:'前端仓 · 商城',suggested:true},
    {id:'suite',name:'订单用例.csv',group:'测试用例仓 · 回归',test:true,suggested:true},
    {id:'pinned',name:'规范.md',group:'工作区知识',pinned:true},
    {id:'match',name:'导出说明.md',group:'交付中心',question:'a',ordinal:2},
    {id:'old',name:'导出说明.md',group:'交付中心',question:'a',ordinal:1},
    {id:'unrelated',name:'订单登录.md',group:'交付中心',question:'b',suggested:true},
    {id:'other',name:'登录设计.md',group:'代码仓库',suggested:true}
  ],settings:{reviewCases:true,reviewDocuments:true}
}

async function fixture(patch={},requested=false){
  const data={workspaceId:'w',bindingId:'b',team:'t',qaDiscovery:{id:'p',requested}}
  const state=[],deps=[],effects=[],cleanup=[],calls=[],changes=new EventTarget()
  const mock={info:{...defaults,...patch},allow:false,calls,data,changes}
  let i=0,tree
  const useState=initial=>{
    const k=i++
    if(!(k in state))state[k]=initial
    return [state[k],value=>{state[k]=value}]
  }
  const useEffect=(fn,list)=>{
    const k=i++
    if(deps[k]&&list.every((x,j)=>x===deps[k][j]))return
    deps[k]=list
    effects.push(()=>{cleanup[k]?.();cleanup[k]=fn()})
  }
  const component=runInNewContext(source+'\nQaProject',{
    h,box,span:box,React:{Fragment:'fragment'},useState,useEffect,useRef:value=>useState({current:value})[0],
    btn:(label,onClick,className,disabled)=>h('button',{className,disabled,onClick},label),
    RepositoryEditor:'repo-editor',WorkspaceResources:'resources',QaFile:'file',changes,
    window:{confirm:()=>mock.allow},URL,File,documentFormats:'.md,.csv',readAttachment:async f=>f.text(),
    scope72:()=>({session:'s',bindingId:'b',team:'t'}),refresh:()=>{},
    api:async(_,p)=>{
      calls.push(p)
      if(p.op==='discovery')return mock.info
      if(p.op==='materialText')return {text:'旧文档'}
      if(mock.fail)throw Error(mock.fail)
    }
  })
  const list=()=>nodes(tree)
  const find=(key,value)=>list().find(x=>x.props[key]===value)
  const button=label=>list().find(x=>x.type==='button'&&text(x)===label)
  const render=()=>{
    i=0
    tree=component({sid:'s',id:'p',data})
    const dialog=list().find(n=>n.type==='dialog').props.ref
    dialog.current??={open:false,showModal(){this.open=true},close(){this.open=false}}
    for(const effect of effects.splice(0))effect()
  }
  const update=async()=>{render();await tick();render()}
  const click=async input=>{
    const node=typeof input==='string'?button(input):input
    assert.ok(node&&!node.props.disabled,'enabled '+input)
    await node.props.onClick()
    await update()
  }
  const change=async(node,target)=>{await node.props.onChange({target});await update()}
  await update()
  return Object.assign(mock,{render,update,click,change,button,find,list,field:value=>find('aria-label',value)})
}

test('ready project shows the saved target and review route, only selected scope and latest materials are submitted',async()=>{
  const f=await fixture()
  const summary=f.field('验收启动摘要')
  for(const value of ['订单导出','工作区首页','商城','设计资料 3 份','原用例 1 份','审核用例后执行'])assert.ok(text(summary).includes(value))
  assert.ok(f.find('data-qa-section','scope').props.hidden&&f.find('data-qa-section','site').props.hidden)
  assert.ok(!f.list().some(n=>n.type==='repo-editor'))
  assert.deepEqual(f.calls.map(x=>x.op),['discovery'])
  await f.click('展开完整配置')
  assert.equal(f.field('验收需求').props.value,defaults.requirement)
  assert.equal(f.field('测试首页').props.value,url)
  assert.ok(f.list().some(n=>n.type==='repo-editor'))
  await f.click('收起完整配置')
  await f.click('下一步 · 审核前置文档')
  await f.click('发送给 @小鱼')
  const p=f.calls.at(-1)
  assert.equal(p.op,'chooseProject')
  assert.equal(p.url,url)
  assert.deepEqual([...p.materials],['doc','suite','pinned','match'])
  assert.deepEqual([...p.testIds],['suite'])
  assert.deepEqual([...p.questions],['a'])
  assert.ok(p.confirmed&&p.reviewDocuments&&p.reviewCases&&!p.authorizeExecution&&!p.trusted)
})

test('全栈 source is labelled and relevant repository files are selected for review',async()=>{
  const f=await fixture({repos:[{role:'fullstack',name:'商城'}],options:[
    {id:'design',name:'订单设计.md',group:'全栈仓 · 商城',suggested:true},
    {id:'tests',name:'订单验收.feature',group:'全栈仓 · 商城',test:true,suggested:true},
    {id:'other',name:'会员等级.md',group:'全栈仓 · 商城',suggested:true}
  ]})
  await f.click('展开完整配置')
  assert.ok(text(f.find('data-qa-section','repo')).includes('全栈 · 商城'))
  await f.click('下一步 · 审核前置文档')
  await f.click('发送给 @小鱼')
  assert.deepEqual([...f.calls.at(-1).materials],['design','tests'])
  assert.deepEqual([...f.calls.at(-1).testIds],['tests'])
})
test('missing fields link to their own editors, target validation and changed bindings block submission',async()=>{
  const empty=await fixture({repo:null,sites:[]})
  assert.equal(empty.find('data-qa-section','repo').props.hidden,false)
  assert.ok(empty.button('下一步 · 审核前置文档').props.disabled)
  const f=await fixture({sites:[],requirement:'',recommended:''})
  const blocked=()=>f.button('下一步 · 审核前置文档').props.disabled
  assert.equal(f.find('data-qa-section','site').props.hidden,false)
  for(const value of ['https://user:pass@store.test/','https://store.test/?key=x','http://store.test/']){
    await f.change(f.field('测试首页'),{value})
    assert.ok(f.field('测试首页').props['aria-invalid'])
  }
  await f.change(f.field('测试首页'),{value:url})
  assert.ok(blocked())
  await f.click(f.find('data-qa-fix','scope'))
  await f.change(f.field('验收需求'),{value:'验收订单'})
  assert.ok(!blocked())
  f.changes.dispatchEvent(new CustomEvent('repository56',{detail:{workspaceId:'w'}}))
  f.render()
  assert.ok(blocked())
})

test('refresh and a new question cannot silently reset manual selections after returning from review',async()=>{
  const f=await fixture()
  await f.click('选择与修订')
  await f.click('清空勾选')
  await f.click('上一步')
  await f.click('重新识别')
  assert.deepEqual(f.calls.map(x=>x.op),['discovery'])
  await f.click(f.find('data-qa-fix','scope'))
  const question=()=>nodes(f.find('data-qa-section','scope')).find(n=>n.props.type==='checkbox')
  await f.change(question(),{checked:false})
  assert.ok(question().props.checked)
  assert.ok(text(f.field('验收启动摘要')).includes('设计资料 0 份 · 原用例 0 份'))
  f.allow=true
  await f.change(question(),{checked:false})
  assert.ok(!question().props.checked)
  const clean=await fixture()
  await clean.click('重新识别')
  assert.equal(clean.calls.at(-1).op,'refreshProject')
})

test('manual review still supports edited copies, multiple files, and a final target check',async()=>{
  const f=await fixture()
  await f.click('选择与修订')
  assert.ok(text(f.find('className','at75-guide')).includes(url))
  await f.click('修订')
  await f.change(f.field('修订内容'),{value:'修订文档'})
  await f.click('使用修订稿')
  for(const [label,ext] of [['上传设计文档','.md'],['上传原用例','.csv']]){
    const input=f.field(label)
    assert.ok(input.props.multiple)
    await f.change(input,{files:[new File(['a'],'a'+ext),new File(['b'],'b'+ext)]})
  }
  await f.click('上一步')
  await f.click('下一步 · 审核前置文档')
  await f.click('发送给 @小鱼')
  const p=f.calls.at(-1)
  assert.ok(!p.materials.includes('doc'))
  assert.deepEqual(Array.from(p.uploads,x=>x.name),['订单设计-修订.md','a.md','b.md','a.csv','b.csv'])
  assert.equal(p.uploads[0].data,'修订文档')
})

test('cases-only does not require a site or authorize execution, services need separate trust',async()=>{
  const settings={reviewDocuments:false,reviewCases:false}
  const services=[{id:'svc',canStart:true,url,cwd:'C:/store',command:'node app.js'}]
  const only=await fixture({settings,services,sites:[],intent:'cases'})
  await only.click('发送给 @小鱼')
  const p=only.calls.at(-1)
  assert.ok(!p.trusted&&!p.authorizeExecution&&!p.services.length&&!p.url)
  const f=await fixture({settings,services})
  await f.click(f.find('data-qa-fix','site'))
  await f.change(nodes(f.find('data-qa-section','site')).find(n=>n.props.type==='checkbox'),{checked:true})
  const action='发送并授权本次自动执行'
  await f.click(action)
  assert.equal(f.calls.length,1)
  f.allow=true
  f.fail='跨会话更换授权须人工审核用例'
  await f.click(action)
  const auto=f.calls.at(-1)
  assert.ok(auto.trusted&&auto.authorizeExecution&&auto.services[0]==='svc')
  assert.ok(!f.button(action)&&f.button('启动服务并发送给 @小鱼'))
})

test('a failed fast attempt reopens an existing proposal and shows the specific reason without auto-replaying',async()=>{
  const prior={url,hash:'approved',count:7,materials:[],access:'read',retry:{id:'last',roots:['订单']}}
  const f=await fixture({intent:'rerun',prior},true)
  const open=()=>f.list().find(n=>n.type==='dialog').props.ref.current.open
  assert.equal(open(),false)
  f.info={...f.info,quickReason:'测试首页已更改，请重新核对。'}
  f.data.qaDiscovery.requested=false
  await f.update()
  assert.ok(open())
  assert.equal(text(f.find('data-qa-quick-reason','')),f.info.quickReason)
  await f.click('复跑上次用例')
  assert.deepEqual(f.calls.map(c=>c.op),['discovery','discovery'])
  f.allow=true
  await f.click('只复测未通过模块')
  const p=f.calls.at(-1)
  assert.ok(p.reuse&&p.confirmed&&p.hash===prior.hash&&p.retryId==='last')
  assert.ok(!p.uploads&&!p.services&&!p.authorizeExecution)
})
