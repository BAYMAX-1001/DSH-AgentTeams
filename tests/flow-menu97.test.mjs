import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../frontend/workflow/graph.js',import.meta.url),'utf8')
class Emitter{
  handlers=new Map()
  addEventListener(type,fn){
    if(!this.handlers.has(type))this.handlers.set(type,new Set())
    this.handlers.get(type).add(fn)
  }
  removeEventListener(type,fn){this.handlers.get(type)?.delete(fn)}
  emit(type,event={}){for(const fn of this.handlers.get(type)||[])fn(event)}
  count(){return [...this.handlers.values()].reduce((n,set)=>n+set.size,0)}
}
class Host extends Emitter{
  children=[]
  style={}
  dataset={}
  append(el){el.remove();this.children.push(el);el.parent=this}
  remove(){
    if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this)
    this.parent=null
  }
  contains(el){return el?.portal===this}
}
const all=n=>n?.type?[n,...n.children.flatMap(all)]:[]
const h=(type,props,...children)=>({type,props:props||{},children})

// Keep the old sidebar frozen after dismiss, like a host switching sessions
// before it commits React's state update. Removal cannot depend on rerendering.
function fixture({wide=false}={}){
  const win=Object.assign(new Emitter(),{innerWidth:900,innerHeight:640,requestAnimationFrame:fn=>fn()})
  const doc=Object.assign(new Emitter(),{defaultView:win,body:new Host(),createElement:()=>new Host()})
  const modal=wide?new Host():null,parent=modal||doc.body
  let sid='main',listeners=new Set(),cursor=0,tree
  const calls=[],state=[],effects=[]
  const mounted={getSnapshot:()=>sid,subscribe:fn=>{listeners.add(fn);return ()=>listeners.delete(fn)}}
  const switchTo=key=>{sid=key;for(const fn of listeners)fn()}
  const target={isConnected:true,ownerDocument:doc,closest:()=>modal,focus:()=>calls.push('focus')}
  const menu={target,x:300,y:150,version:1}
  const data={group:[],sessionId:sid,team:'team',bindingId:'binding',canPost:true}
  const flow={sid,data,manage:(run,op)=>calls.push(op)}
  const row={t:{run:'worker'},project:{run:'worker',sessionId:'member',execution:{monitor:{}},receipt:{version:1,actions:['rework']}}}
  const useState=value=>{
    const i=cursor++
    if(!(i in state))state[i]=typeof value==='function'?value():value
    return [state[i],next=>state[i]=next]
  }
  const onLayout=(fn,deps)=>{
    const i=cursor++,prior=state[i]
    if(prior&&deps&&deps.length===prior.deps?.length&&deps.every((d,n)=>d===prior.deps[n]))return
    effects.push(()=>{prior?.cleanup?.();state[i]={deps,cleanup:fn()}})
  }
  const createPortal=(nodes,host)=>{
    for(const n of tree||[])if(n.props.ref)n.props.ref.current=null
    tree=all(nodes)
    for(const n of tree){
      Object.assign(n,{portal:host,style:{},offsetWidth:195,offsetHeight:250,focus(){},
        querySelector:()=>all(n).find(c=>c.type==='button'),getBoundingClientRect:()=>({left:300,right:495,top:150})})
      if(n.props.ref)n.props.ref.current=n
    }
  }
  const component=runInNewContext(source+'; FlowMenu',{
    h,React:{Fragment:'fragment'},useState,useRef:value=>useState({current:value})[0],onLayout,createPortal,
    box:(className,...children)=>h('div',{className},...children),glyph:()=>null,WorkerLog:'log',groupOps:{rework:'局部返工'},
    flowMessageTargets:()=>[{label:'定位交付结果',action:()=>calls.push('locate')}],right:{mounted},
    btn:(label,onClick,className)=>h('button',{onClick,className},label)
  })
  const render=()=>{
    cursor=0
    component({menu,row,flow,mode:'dispatch',dismiss:()=>calls.push('dismiss'),details:()=>calls.push('details'),
      leaveWide:()=>calls.push('leave'),openSource:p=>{
        assert.equal(parent.children.length,0,'remove before navigation starts')
        assert.equal(listeners.size,0)
        switchTo(p.sessionId)
        calls.push(p.sessionId)
      }})
    for(const fn of effects.splice(0))fn()
  }
  const find=label=>tree.find(n=>n.type==='button'&&(n.children.includes(label)||n.props['aria-label']===label))
  const click=label=>{const button=find(label);assert.ok(button,label);button.props.onClick()}
  const escape=()=>doc.emit('keydown',{key:'Escape',preventDefault(){},stopPropagation(){}})
  const cleanup=()=>state.forEach(v=>v?.cleanup?.())
  const cleared=()=>{
    assert.equal(parent.children.length,0)
    assert.equal(doc.body.children.length,0)
    assert.equal(doc.count()+win.count()+parent.count()+listeners.size,0)
  }
  render()
  assert.equal(parent.children.length,1)
  return {doc,win,parent,render,click,find,escape,target,switchTo,calls,cleanup,cleared}
}

test('member navigation removes inline and fullscreen menus before the host can freeze the old session',()=>{
  for(const wide of [true,false]){
    const f=fixture({wide})
    f.click('定位主会话');f.render()
    assert.ok(f.find('定位交付结果'))
    const stale=f.find('打开成员会话')
    f.click('打开成员会话')
    f.cleared()
    f.switchTo('main');f.render()
    stale.props.onClick()
    f.cleared()
    assert.deepEqual(f.calls,['dismiss','leave','member'])
    f.cleanup();f.cleared()
  }
})

test('menu operations dismiss exactly once while records and the nested picker remain interactive',()=>{
  for(const [item,expected] of [['局部返工',['dismiss','leave','rework']],['查看任务详情',['dismiss','details']],
    ['关闭节点操作',['dismiss','focus']]]){
    const f=fixture()
    f.doc.emit('pointerdown',{target:f.find(item)})
    assert.equal(f.calls.length,0)
    f.click(item)
    f.cleared()
    assert.deepEqual(f.calls,expected)
  }
  const log=fixture()
  log.click('查看执行日志');log.render()
  assert.equal(log.parent.children.length,1)
  log.click('关闭')
  assert.deepEqual(log.calls,['dismiss','focus'])
  log.cleared()
  const f=fixture()
  f.click('定位主会话');f.render()
  f.escape();f.render()
  assert.equal(f.find('定位交付结果'),undefined)
  assert.equal(f.calls.length,0)
  f.escape()
  f.cleared()
  assert.deepEqual(f.calls,['dismiss','focus'])
})

test('leaving, hiding and unmounting remove listeners and never reopen a stale menu on return',()=>{
  for(const action of [
    f=>f.switchTo('unrelated'),f=>f.doc.emit('pointerdown',{target:{}}),
    f=>{f.doc.hidden=true;f.doc.emit('visibilitychange')},
    f=>f.win.emit('pagehide'),f=>f.win.emit('blur'),f=>f.win.emit('resize'),
    f=>f.parent.emit('close'),f=>{f.target.isConnected=false;f.render()},f=>f.cleanup()
  ]){
    const f=fixture({wide:true})
    const stale=f.find('打开成员会话')
    action(f);f.cleared()
    f.switchTo('main')
    stale.props.onClick()
    f.cleanup();f.cleared()
    assert.ok(!f.calls.includes('member'))
    assert.ok(!f.calls.includes('focus'))
  }
})
