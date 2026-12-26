import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {setImmediate} from 'node:timers/promises'

const source=readFileSync(new URL('../frontend/acceptance/references.js',import.meta.url),'utf8')
const h=(type,props,...children)=>({type,props:props||{},children})
const all=v=>v?.type?[v,...v.children.flatMap(all)]:[]
const find=(v,cls)=>all(v).find(n=>n.props.className?.split(' ').includes(cls))
const text=v=>v?.type?v.children.map(text).join(''):typeof v==='string'?v:''
const toggle=v=>{const target={open:true};v.props.onToggle({target,currentTarget:target})}
function fixture(api){
  let cursor=0
  const state=[],effects=[]
  const useState=init=>{
    const i=cursor++
    if(!(i in state))state[i]=init
    return [state[i],v=>{state[i]=typeof v==='function'?v(state[i]):v}]
  }
  const useEffect=(fn,deps)=>{
    const i=cursor++,prev=state[i]
    if(prev&&deps.every((x,i)=>x===prev.deps[i]))return
    effects.push(()=>{prev?.cleanup?.();state[i]={deps,cleanup:fn()}})
  }
  const ui=runInNewContext(source.slice(source.indexOf('const scope72='),source.indexOf('function QaTrace('))+
    ';({referenceGraph94,ProjectGraph94,ProjectReferences})',{h,api,useEffect,useState,useRef:current=>useState({current})[0],
    box:(className,...c)=>h('div',{className},...c),span:(className,...c)=>h('span',{className},...c),
    btn:(s,onClick,className,disabled)=>h('button',{onClick,className,disabled},s),referenceSummary85:()=>null})
  const render=(fn,props)=>{
    cursor=0
    const result=fn(props)
    for(const run of effects.splice(0))run()
    return result
  }
  return {...ui,render}
}
const make=(id,status='current')=>({id,name:id+'.ts',version:'v1',status,read:true,preview:true})
const link=(from,to,kind='import',confidence='high')=>({from,to,kind,confidence,evidence:from+'-'+to})
const items=[make('a'),make('b'),make('c'),make('d')]
const graph={nodes:items.map((v,i)=>({...v,layer:['frontend','backend','database','doc'][i]})),
  edges:[link('a','b'),link('b','c','sql'),link('d','b','topic','low')],partial:true,gaps:['范围受限']}

test('scoped graph distinguishes directions, topic clues, evidence and jumps',()=>{
  const {render,referenceGraph94,ProjectGraph94}=fixture()
  let dest
  const model=referenceGraph94(graph,items)
  const draw=()=>render(ProjectGraph94,{model,jump:id=>{dest=id}})
  const closed=draw()
  assert.match(text(closed),/4 个节点 · 2 条依赖 · 1 条名称线索 · 部分可见/)
  assert.ok(!find(closed,'at94-picker'))
  toggle(closed)
  const tree=draw()
  assert.equal(find(tree,'at94-focus').props['data-id'],'b')
  assert.match(text(tree),/上游 1 · 下游 1.*上游 · 前端.*置信度高.*a-b.*下游 · 数据库.*SQL 表.*名称线索 · 文档.*低 · 待核实.*范围受限/)
  assert.equal(all(tree).filter(n=>n.type==='svg').length,3)
  find(tree,'at94-node').props.onClick()
  assert.match(text(draw()),/上游 0 · 下游 1.*下游 · 后端/)
  find(draw(),'at94-picker').props.onChange({target:{value:'d'}})
  assert.match(text(draw()),/上游 0 · 下游 0 · 名称线索 1/)
  find(draw(),'at94-jump').props.onClick()
  assert.equal(dest,'d')
})

test('invalidated or missing endpoints hide their evidence and handle an empty or legacy graph',()=>{
  const {render,referenceGraph94,ProjectGraph94}=fixture()
  assert.equal(referenceGraph94(undefined,items),null)
  const model=referenceGraph94(graph,[make('a','changed'),{...make('b'),version:'v2'},make('c','unavailable')])
  const draw=()=>render(ProjectGraph94,{model})
  toggle(draw())
  assert.match(text(draw()),/暂无可用节点.*版本变化/)
  assert.doesNotMatch(text(draw()),/a-b|b-c|d-b|\.ts/)
})

test('large neighborhoods paginate without losing the ability to select an isolated node',()=>{
  const {render,referenceGraph94,ProjectGraph94}=fixture()
  const nodes=Array.from({length:100},(_,i)=>make('n'+i))
  const edges=nodes.slice(1,-1).map(v=>link('n0',v.id))
  const model=referenceGraph94({nodes,edges},nodes)
  const draw=()=>render(ProjectGraph94,{model})
  toggle(draw())
  assert.equal(all(draw()).filter(n=>n.type==='svg').length,5)
  all(draw()).find(n=>n.type==='button'&&text(n)==='下一页').props.onClick()
  assert.equal(find(draw(),'at94-node').props['data-id'],'n6')
  find(draw(),'at94-picker').props.onChange({target:{value:'n99'}})
  assert.match(text(draw()),/暂无可见关联/)
  assert.ok(!find(draw(),'at94-pages'))
})

test('a late response cannot replace the new binding and a changed preview refreshes the graph',async()=>{
  const late=Promise.withResolvers()
  let withdrawn=false
  const {render,ProjectReferences,ProjectGraph94}=fixture(async(action,q)=>{
    if(action==='acceptanceLibrary')return {items:[]}
    if(q.bindingId==='old')return late.promise
    assert.equal(q.run,'work')
    if(q.id){withdrawn=true;return {detail:{...make(q.id,'changed'),text:'obsolete'}}}
    return {items:withdrawn?[make('a','changed')]:items,graph}
  })
  const draw=(bindingId='new')=>render(ProjectReferences,{sid:'s',run:'work',
    data:{team:'t',workspaceId:'w',bindingId,canPost:true,projects:[]}})
  const model=v=>all(v).find(n=>n.type===ProjectGraph94)?.props.model
  draw('old')
  draw()
  await setImmediate()
  late.resolve({items:[make('other')],graph})
  await setImmediate()
  assert.equal(model(draw()).count,2)
  const row=find(draw(),'at72-reference')
  let focused=false,scrolled=false
  row.props.ref({focus:()=>{focused=true},scrollIntoView:()=>{scrolled=true}})
  all(draw()).find(n=>n.type===ProjectGraph94).props.jump('a')
  assert.ok(focused&&scrolled)
  await find(row,'at9-link').props.onClick()
  draw()
  await setImmediate()
  assert.equal(model(draw()).nodes.size,0)
  assert.doesNotMatch(text(draw()),/obsolete/)
  assert.equal(draw('next'),null)
})
