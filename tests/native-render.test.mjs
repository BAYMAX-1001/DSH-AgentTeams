import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const source=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
const start=source.indexOf('const pastLeaders='),end=source.indexOf('const nativeStyle=',start)
const leader={name:'小鲸',isLeader:true}

function fixture(){
  assert.ok(start>=0&&end>start)
  let notify
  class MutationObserver {
    constructor(fn){notify=fn}
    observe(){}
    disconnect(){notify=null}
  }
  // Only the chat column, native steps and sender badge participate in decoration.
  function node(kind,...children){
    const attrs=new Map(),listeners=new Map()
    const n={
      nodeType:1,kind,children:[],className:'',
      addEventListener:(type,fn)=>listeners.set(type,fn),
      removeEventListener:type=>listeners.delete(type),
      emit:(type,target)=>listeners.get(type)?.({target}),
      getAttribute:k=>attrs.get(k)??null,setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),
      classList:{
        contains:c=>n.className.split(' ').includes(c),
        add:c=>{if(!n.classList.contains(c))n.className=(n.className+' '+c).trim()},
        remove:c=>{n.className=n.className.split(' ').filter(s=>s!==c).join(' ')}
      },
      matches:s=>s.split(',').some(part=>
        part==='[data-chat-flow]'&&kind==='flow'||part==='[data-conversation-content]'&&kind==='root'||
        part==='.at-native-sender'&&n.classList.contains('at-native-sender')||
        part.includes('"assistant-step"')&&(kind==='answer'||kind==='reasoning'&&!part.includes(':not('))),
      closest:s=>n.matches(s)?n:n.parent?.closest(s),
      contains:el=>n===el||n.children.some(c=>c.contains?.(el)),
      querySelector:()=>n.children.find(c=>c.matches?.('.at-native-sender')),
      querySelectorAll:s=>n.children.flatMap(c=>{
        const descendants=c.querySelectorAll?.(s)??[]
        return c.matches?.(s)?[c,...descendants]:descendants
      }),
      append:(...nodes)=>{for(const c of nodes){c.parent=n;n.children.push(c)}},
      prepend:c=>{c.parent=n;n.children.unshift(c)},
      remove:()=>{n.parent.children=n.parent.children.filter(c=>c!==n);n.parent=null},
    }
    n.append(...children)
    return n
  }
  const document={createElement:node,createTextNode:text=>({nodeType:3,textContent:text})}
  const {decorate,pastLeaders}=runInNewContext(source.slice(start,end)+'\n;({decorate,pastLeaders})',{document,MutationObserver,portrait:()=>({src:'avatar'})})
  return {node,decorate,pastLeaders,mutate:(...addedNodes)=>notify?.([{addedNodes}])}
}

test('a former leader keeps the original name without a stale mention action',()=>{
  const {node,decorate,pastLeaders}=fixture()
  const old=node('answer'),fresh=node('answer'),root=node('root',node('flow',old,fresh))
  const stop=decorate(root,leader,()=>assert.fail(),'team')
  pastLeaders.set(old,{name:'原负责人',isLeader:true})
  root.emit('at-leader',old)
  assert.equal(old.children[0].children[1].textContent,'原负责人')
  assert.equal(old.children[0].onclick,undefined)
  assert.equal(fresh.children[0].title,'@小鲸')
  stop()
})

test('team chat protects streaming Markdown before the first paragraph and preserves the clickable leader identity',()=>{
  const {node,decorate,mutate}=fixture()
  const flow=node('flow'),composer=node('composer'),root=node('root',flow,composer)
  let clicks=0
  const stop=decorate(root,leader,()=>clicks++,'team')
  assert.equal(flow.getAttribute('translate'),'no')
  assert.ok(flow.classList.contains('notranslate'))
  assert.equal(composer.getAttribute('translate'),null)
  assert.equal(root.getAttribute('translate'),null)
  const body=node('markdown'),answer=node('answer',body),reasoning=node('reasoning')
  flow.append(reasoning,answer)
  mutate(reasoning,answer)
  mutate(answer)
  assert.equal(reasoning.children.length,0)
  assert.equal(answer.children.length,2)
  const badge=answer.children[0]
  assert.equal(answer.children[1],body)
  assert.ok(badge.classList.contains('notranslate'))
  assert.equal(badge.getAttribute('translate'),'no')
  assert.equal(badge.title,'@小鲸')
  assert.equal(badge.children[1].textContent,'小鲸')
  assert.equal(badge.children[2].textContent,'负责人')
  badge.onclick()
  assert.equal(clicks,1)
  stop()
  assert.equal(flow.getAttribute('translate'),null)
  assert.ok(!flow.classList.contains('notranslate'))
  assert.deepEqual(answer.children,[body])
})

test('remounted chat columns inherit the guard, then recover their original translation settings on detach or cleanup',()=>{
  const {node,decorate,mutate}=fixture()
  const initial=node('flow'),nested=node('flow',node('answer')),root=node('root',initial,node('root',nested))
  initial.setAttribute('translate','yes')
  initial.className='layout notranslate'
  const stop=decorate(root,leader,null,'team')
  assert.equal(initial.getAttribute('translate'),'no')
  assert.equal(nested.getAttribute('translate'),null)
  assert.equal(nested.querySelectorAll('.at-native-sender').length,0)
  initial.remove()
  const next=node('flow',node('answer'))
  root.append(next)
  mutate(next)
  assert.equal(initial.getAttribute('translate'),'yes')
  assert.equal(initial.className,'layout notranslate')
  assert.equal(next.getAttribute('translate'),'no')
  assert.equal(next.querySelectorAll('.at-native-sender').length,1)
  stop()
  assert.equal(next.getAttribute('translate'),null)
  assert.equal(next.querySelectorAll('.at-native-sender').length,0)
  const leave=decorate(root,{name:'独立智能体'},null,null)
  assert.equal(next.getAttribute('translate'),null)
  assert.ok(!next.classList.contains('notranslate'))
  leave()
})

test('older hosts without a flow column protect just the assistant row',()=>{
  const {node,decorate}=fixture()
  const answer=node('answer'),prompt=node('user'),root=node('root',prompt,answer)
  const stop=decorate(root,leader,null,'team')
  assert.equal(answer.getAttribute('translate'),'no')
  assert.equal(prompt.getAttribute('translate'),null)
  stop()
  assert.equal(answer.getAttribute('translate'),null)
})
