import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture,item} from './dispatch-fixture.mjs'
import {prepare} from '../plugin/files.js'
import {dispatch} from '../plugin/index.js'
import {composeClient} from '../frontend/build.mjs'
import {teamRounds37} from '../frontend/chat/round-index.mjs'
import {deliveryArchive82,formalArchive97,filterDeliveries46} from '../frontend/delivery/file-index.mjs'

const file=(name,time,options={})=>[name,[{id:'file:'+time,f:{name,ordinal:time,index:0},folder:{key:options.folder||'a',title:options.title||'整理项目资料'},
  item:{time,key:options.key||'m:'+time,mine:options.mine}}]]
const display=rows=>rows.map(([,list])=>list.map(v=>v.displayName))

test('formal documents recognize renames only with matching subjects and evidence of revision',()=>{
  const files=[file('订单设计文档.md',1),file('订单-设计说明书（第二版）.md',2),file('订单设计_终稿.md',3),
    file('订单测试用例.csv',4),file('订单测试用例集_修订稿.csv',5),file('订单设计_v4.pdf',6),file('订单设计_v5.md',7,{folder:'b'}),
    file('退款设计.md',8),file('订单设计_手机版.md',9),file('订单设计_初稿.md',10,{mine:true})]
  const original=structuredClone(files)
  const docs=formalArchive97(files)
  assert.deepEqual(display(docs),[['订单设计文档_v3.md','订单设计文档_v2.md','订单设计文档_v1.md'],['订单测试用例_v2.csv','订单测试用例_v1.csv'],
    ['订单设计_v4.pdf'],['订单设计_v5.md'],['退款设计.md'],['订单设计_手机版.md']])
  assert.equal(docs[0][1][1].association,'同一主题的修订稿')
  assert.equal(docs[0][1][1].f.ordinal,2)
  assert.deepEqual(filterDeliveries46(docs,'订单-设计说明书').groups[0][1].map(v=>v.id),['file:2'])
  assert.deepEqual(filterDeliveries46(docs,'用例','all','category').groups.map(([n])=>n),['订单测试用例.csv'])
  assert.equal(formalArchive97(files),docs)
  assert.deepEqual(files,original)
  assert.equal(formalArchive97([file('订单设计文档.md',1),file('订单设计.md',2)]).length,2)
  assert.equal(formalArchive97([file('订单设计文档.md',1),file('订单设计v2.md',2,{key:'m:1'})]).length,2)
})

test('explicit outputs can include SQL, but unrelated logs and uploads remain in all attachments',()=>{
  const docs=formalArchive97([file('迁移.sql',1,{title:'请输出 SQL 文件'}),file('stock.sql',2),file('导入.png',3,{title:'请输出导入.png'}),
    file('trace.json',4),file('调试.md',5),file('需求规格.md',6),file('快速手册.md',7),file('evidence.json',8,{title:'生成 evidence.json'}),
    file('输入.sql',9,{mine:true,title:'请输出输入.sql'}),file('trace.json',10,{title:'参照 trace.json，输出报告'}),
    file('work.sql',11,{title:'仅输出 orders.sql'})])
  assert.deepEqual(docs.map(([n,l])=>[n,l[0].category]),[['迁移.sql','指定交付'],['导入.png','指定交付'],['需求规格.md','需求文档'],
    ['快速手册.md','使用说明'],['evidence.json','指定交付']])
})

test('manual associations are reversible, scoped to the authorized editions and independent of display names',()=>{
  const files=[file('购物车设计.md',1),file('结算页设计.md',2),file('交易流程设计.md',3),file('需求说明.md',4),
    file('原型.pdf',5),file('页面设计.md',6,{folder:'b'}),file('旧版设计.md',7,{mine:true})]
  const links=[['file:2','file:1'],['file:3','file:2'],['file:4','file:1'],['file:5','file:1'],['file:6','file:1'],['file:7','file:1']]
  const grouped=formalArchive97(files,links)
  assert.deepEqual(display(grouped),[['购物车设计_v3.md','购物车设计_v2.md','购物车设计_v1.md'],['需求说明.md'],['原型.pdf'],['页面设计.md']])
  assert.equal(grouped[0][1][0].f.name,'交易流程设计.md')
  assert.equal(grouped[0][1][0].association,'手动关联')
  assert.deepEqual(display(formalArchive97(files,links.slice(1))).slice(0,2),[['购物车设计.md'],['结算页设计_v2.md','结算页设计_v1.md']])
  assert.equal(formalArchive97(files,[]).length,6)
  assert.equal(formalArchive97([files[0],file('结算页设计.md',11)],links).length,2)
  const batch=structuredClone(files.slice(0,2))
  batch[0][1][0].item.time=2
  batch[0][1][0].f.ordinal=3
  const tied=formalArchive97(batch,links.slice(0,1))[0][1]
  assert.deepEqual(tied.map(v=>v.f.name),['结算页设计.md','购物车设计.md'])
})

test('real rework preserves source identities and compares renamed files only while the request is available',async t=>{
  const f=fixture(t)
  f.user('root','请设计订单查询')
  const [first]=await f.send([item('设计订单查询')])
  await f.pending(1)
  await f.end('已派发')
  const send=async(job,name,text)=>{
    const {task}=f.calls.find(c=>c.task.run===job.run)
    writeFileSync(join(prepare(f.db,task),'deliverables',name),text)
    await f.deliver(job,'deliverables/'+name)
    await f.end('已完成')
  }
  await send(first,'订单设计.md','原始设计')
  const next=await f.act(first,'rework',{text:'修正设计'})
  await f.pending(2)
  await send(next,'订单设计说明书.md','修正设计')
  const data=await f.room.sessionInfo('main')
  const raw=deliveryArchive82(data,teamRounds37(data))
  assert.equal(raw.length,2)
  const docs=formalArchive97(raw)
  assert.equal(docs.length,1)
  const [target,base]=docs[0][1]
  assert.equal(target.revisionOf,first.run)
  const route={sid:'main',team:f.team,bindingId:data.bindingId}
  const {code}=composeClient()
  const snippet=(a,b)=>code.slice(code.indexOf(a),code.indexOf(b,code.indexOf(a)))
  let live=data
  const compare=runInNewContext(snippet('function scope43(','function display43(')+snippet('function DeliveryFiles(','function GroupFeed(')+'\n;compareEditions82',
    {right:null,latest:()=>live,api:(action,p)=>dispatch(f.db,f.flow,null,{...p,action},{team:f.room}),teamRounds37,atob,TextDecoder})
  const diff=await compare(route,base,target,new AbortController().signal)
  assert.deepEqual(Array.from(diff.lines,x=>x.text),['原始设计','修正设计'])
  live={...data,group:data.group.filter(m=>m.key!==base.item.key)}
  await assert.rejects(compare(route,base,target,new AbortController().signal),/失效/)
})

test('link picker persists only IDs within this binding and lets the user undo an association',()=>{
  const {code}=composeClient()
  const storage=new Map(),buttons=[]
  let state,selected='',options
  const localStorage={
    getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)
  }
  const h=(type,props,...children)=>{if(type==='button')buttons.push({...props,text:children[0]})}
  const env={localStorage,h,box:()=>{},btn:(label,onClick)=>buttons.push({text:label,onClick}),
    opts:(v,_,set)=>{options=v;selected=v[1][0]},
    useState:initial=>typeof initial==='function'?[state||initial(),v=>{state=v}]:[selected,()=>{}]}
  const slice=(a,b)=>code.slice(code.indexOf(a),code.indexOf(b,code.indexOf(a)))
  const ui=runInNewContext(slice('function canLink98(','function formalArchive97(')+
    slice('function useLinks98(','function DeliveryCenter(')+';({useLinks98,VersionLinks98})',env)
  const docs=[file('原文设计.md',1),file('订单后台设计.md',2),file('订单用例.md',3),file('报表设计.md',4,{folder:'b'})]
  const render=()=>{
    buttons.length=0
    const {links,save}=ui.useLinks98('binding1')
    const all=formalArchive97(docs,links),list=all.find(([,vs])=>vs.some(v=>v.id==='file:2'))[1]
    ui.VersionLinks98({choice:list[0],list,all,links,change:save})
    return list.length
  }
  assert.equal(render(),1)
  assert.deepEqual(Array.from(options,r=>r[0]),['','file:1'])
  assert.equal(buttons.length,0)
  render()
  assert.ok(buttons[0].text.includes('并入'))
  buttons[0].onClick()
  assert.deepEqual([...storage.values()],['[["file:2","file:1"]]'])
  assert.equal(ui.useLinks98('binding2').links.length,0)
  state=undefined
  assert.equal(render(),2)
  assert.ok(buttons[0].text.includes('解除关联'))
  buttons[0].onClick()
  assert.equal(render(),1)
  assert.equal(storage.size,0)
})
