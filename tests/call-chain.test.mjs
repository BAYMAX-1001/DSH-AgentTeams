import test from 'node:test'
import assert from 'node:assert/strict'
import {callChains} from '../plugin/call-chain.js'

const direct=(run,member)=>({run,member,kind:'mention'})
const child=(run,member,parent,sender,anchor)=>({run,member,parent,sender,anchor,kind:'group'})
const a=direct('one','artist')
const b=child('two','coder','one','artist','r:one')
const c=child('three','editor','two','coder','r:one')
const project=(...rows)=>callChains(rows,[],'boss')
const order=tree=>tree.nodes.map(n=>[n.run,n.parent,n.via])

test('parallel assignments stay siblings and nested mentions stay under their caller',()=>{
  const artist=child('art','artist',null,'boss','u:1')
  const coder=child('code','coder',null,'boss','u:1')
  const review=child('review','editor','code','coder','u:1')
  const [tree,earlier]=project(artist,coder,child('new','coder',null,'boss','u:2'),review)
  assert.equal(earlier.key,'u:2')
  assert.equal(tree.key,'u:1')
  assert.equal(tree.captain,true)
  assert.deepEqual(order(tree),[['art',null,'dispatch'],['code',null,'dispatch'],['review','code','delegate']])
})

test('direct calls keep their branch through user handoff, another delegate and repeated actors',()=>{
  const team=[a,b,c,direct('four','boss'),child('five','artist','four','boss','r:four')]
  const [tree]=callChains(team,[{key:'m:1',run:'one',kind:'user'},{key:'m:6',run:'three',deleted:true}],'boss',
    [{run:'four',source:'m:6',kind:'hand'}])
  assert.equal(tree.captain,false)
  assert.equal(tree.source,'m:1')
  assert.deepEqual(order(tree),[['one',null,'mention'],['two','one','delegate'],['three','two','delegate'],
    ['four','three','hand'],['five','four','delegate']])
})

test('missing roots, broken parent links and unrelated turns never link by name or arrival time',()=>{
  const forest=project(a,direct('similar','artist'),child('wrong','coder','one','editor','r:one'),
    child('other','coder','one','artist','r:similar'),child('orphan','coder','absent','artist','r:one'),b)
  assert.equal(forest.length,5)
  assert.deepEqual(order(forest[0]),[['one',null,'mention'],['two','one','delegate']])
  assert.ok(forest.slice(1).every(c=>c.nodes.length===1&&!c.nodes[0].parent))
  assert.deepEqual(project(),[])
})

test('history never truncates an active branch at the previous five-item limit',()=>{
  const rows=[a,...Array.from({length:18},(_,i)=>child('next'+i,'coder','one','artist','r:one'))]
  assert.equal(project(...rows)[0].nodes.length,19)
})
