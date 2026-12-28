import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeText} from '../plugin/group-text-merge.js'

function verify(base,first,second,expected){
  for(const [a,b] of [[first,second],[second,first]]){
    const result=mergeText(base,a,b)
    assert.deepEqual(result,{ok:true,text:expected})
  }
}
function rejects(base,first,second){
  for(const [a,b] of [[first,second],[second,first]]){
    const result=mergeText(base,a,b)
    assert.equal(result.ok,false)
    assert.ok(result.reason)
    assert.equal('text' in result,false)
  }
}

test('unchanged, identical and already applied changes are idempotent',()=>{
  verify('a\nb','a\nb','a\nc','a\nc')
  verify('x','x','x','x')
  verify('','abc','abc','abc')
  verify('a\nb','a\ninsert\nb','a\ninsert\nb','a\ninsert\nb')
  verify('a\nb\nc','a\nB\nc','a\nB\nC','a\nB\nC')
  rejects('','different','new')
  rejects('a\nb\n','','a\nb\ntail')
})

test('adjacent ranges, insertions and deletions use original coordinates',()=>{
  verify('a\nb','A\nb','a\nB','A\nB')
  verify('a\nb','A\nb','head\na\nb','head\nA\nb')
  verify('a\nb','a\nB','a\nb\ntail','a\nB\ntail')
  verify('a\nb','A\nb','a','A')
  verify('a\nb\nc\nd','a\nc\nd','a\nb\nd','a\nd')
  verify('a\nb\nc\nd','A\nb\nC\nd','a\nB\nc\nD','A\nB\nC\nD')
  verify('a\nb\nc\nd','a\nb\nX\nY\nd','Z\na\nb\nc\nd','Z\na\nb\nX\nY\nd')
  verify('a\nb\nc\nd','a\nb\nX\nc\nd','a\nY\nb\nc\nd','a\nY\nb\nX\nc\nd')
  verify('a\nb\nc\nd','a\nb\nX\nc\nd','A\nb\nX\nc\nd','A\nb\nX\nc\nd')
  verify('alpha\nbeta\nend','alpha\nB\nend','alpha\nbeta\nend\n','alpha\nB\nend\n')
})

test('whole-file encoding, BOM, CRLF, emoji and a missing trailing newline are preserved',()=>{
  for(const sep of ['\r\n','\n'])for(const mark of ['\uFEFF',''])for(const final of ['',sep]){
    const file=(x,y)=>mark+['第一行 '+x,'🪐',y,'最后一行'].join(sep)+final
    verify(file('🔍','text'),file('检查','text'),file('🔍','e\u0301'),file('检查','e\u0301'))
  }
  rejects('\uFEFFfirst\nsecond','changed\nsecond','\uFEFFfirst\nlast')
  rejects('first\r\nsecond','changed\nsecond','first\r\nlast')
  rejects('first\rsecond','changed\rsecond','first\rlast')
})

test('an unchanged separator allows independent edits within one line',()=>{
  verify('const x=1, y=2;', 'const x=7, y=2;', 'const x=1, y=8;', 'const x=7, y=8;')
  verify('left + right','a + right','left + b','a + b')
  verify('{"a":1,"b":1}', '{"a":12,"b":1}', '{"a":1,"b":13}', '{"a":12,"b":13}')
  verify('甲：正常，乙：正常','甲：暂停，乙：正常','甲：正常，乙：待办','甲：暂停，乙：待办')
  verify('foo(a, b)','foo(x, a, b)','foo(a, c)','foo(x, a, c)')
  verify('return one + two + three','return first + two + last',
    'return one + middle + three','return first + middle + last')
})

test('overlaps, moved anchors and ambiguous repeated segments never produce partial output',()=>{
  rejects('a\nb\nc','a\nb1\nc','a\nb2\nc')
  rejects('a\nb\nc','a\nc','a\nB\nc')
  rejects('a\nb\nc','a\nleft\nb\nc','a\nright\nb\nc')
  rejects('a\nb\nc','a\nadd\nb\nc','a\nadd\nB\nc')
  rejects('a\nb\nc','a\nadd\nb\nc','a\nadd\nc')
  rejects('a\nb\nc','A\nadd\nb\nc','a\nadd\nB\nc')
  rejects('a\nb\nc','b\na\nc','a\nb\nC')
  rejects('a\nx\nx\nz','a\nx\nz','A\nx\nx\nz')
  rejects('a\nrepeat\nrepeat\nz','a\nchanged\nrepeat\nz','a\nrepeat\nchanged\nz')
  rejects('a\nx\ny\nx\ny\nz','a\nx\ny\nz','a\nx\ny\nx\nY\nz')
  rejects('a\nb\nc\nd','a\nD','a\nB\nc\nd')
  rejects('count=12','count=32','count=14')
  rejects('return value','return value2','return newvalue')
  rejects('a==b','a===b','a!=b')
  rejects('x=0; y=0; z=0;', 'x=1; y=1; z=0;', 'x=0; y=2; z=2;')
  // Repeated braces are contextualized by distinct surviving declarations.
  const code=(x,y)=>['function a(){','  return '+x,'}','function b(){','  return '+y,'}'].join('\n')
  verify(code(0,0),code(1,0),code(0,2),code(1,2))
})

test('invalid, binary and out-of-budget files fail closed without returning any content',()=>{
  for(const bad of [null,42,{},'\0','abc\uD800','\uDC00abc'])rejects('a',bad,'b')
  rejects('a','x'.repeat(2*1024*1024+1),'b')
  rejects('a','汉'.repeat(700000),'b')
  rejects('a','\n'.repeat(60000),'b')
  const long='x'.repeat(16385)
  rejects(long+' a b',long+' A b',long+' a B')
  // Each individual version fits, while the combined output does not.
  const half='a'.repeat(1024*1024)
  rejects('a\nb',half+'\nb','a\n'+half+'z')
})

test('all pairs of short line edits preserve disjoint changes or report conflict',()=>{
  const rows=Array.from({length:8},(_,i)=>'line'+i)
  const base=rows.join('\n'),edits=[]
  for(let i=0;i<=rows.length;i++)for(let remove=0;remove<=2&&i+remove<=rows.length;remove++)
    for(let add=0;add<=2;add++)if(add||remove)edits.push({i,remove,add})
  const apply=(...changes)=>{
    const out=rows.slice()
    for(const [e,tag] of changes.sort(([a],[b])=>b.i-a.i||b.remove-a.remove))
      out.splice(e.i,e.remove,...Array.from({length:e.add},(_,n)=>tag+n))
    return out.join('\n')
  }
  for(const a of edits)for(const b of edits){
    const [x,y]=a.i<=b.i?[a,b]:[b,a]
    const separated=x.i+x.remove<y.i
    const touch=x.i+x.remove===y.i||x.i===y.i&&(!x.remove||!y.remove)
    const left=[a,'local'],right=[b,'peer']
    const first=apply(left),second=apply(right)
    const result=mergeText(base,first,second)
    if(first===second){
      assert.deepEqual(result,{ok:true,text:first})
      continue
    }
    if(!separated&&!touch||!a.remove&&!b.remove&&a.i===b.i){
      assert.equal(result.ok,false,JSON.stringify({a,b,result}))
      continue
    }
    // Boundaries may be too ambiguous, but a successful merge must
    // include the original edits in their exact unshifted coordinates.
    if(separated||result.ok)assert.deepEqual(result,{ok:true,text:apply(left,right)})
  }
})

// Seeded permutations give a deterministic test of many peers deriving
// changes from the same old snapshot and entering the commit guard in
// different orders. Verify every intermediate result, not just the last.
test('128 writers in randomized order retain every earlier single-line patch',t=>{
  let seed=1441
  const n=128,rounds=process.env.WORKFLOW_PRESSURE==='1'?60:5
  const rows=Array.from({length:n},(_,i)=>'const field'+i+' = 0;')
  const base=rows.join('\n')
  const changes=rows.map((_,i)=>'const field'+i+' = '+(1000+i)+';')
  const patches=rows.map((_,i)=>rows.with(i,changes[i]).join('\n'))
  for(let round=0;round<rounds;round++){
    const order=rows.map((_,i)=>i)
    for(let i=n-1;i>0;i--){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      const j=seed%(i+1)
      ;[order[i],order[j]]=[order[j],order[i]]
    }
    let current=base
    const want=[...rows]
    for(const i of order){
      const result=mergeText(base,patches[i],current)
      want[i]=changes[i]
      assert.deepEqual(result,{ok:true,text:want.join('\n')})
      current=result.text
      const stale=rows.with(i,'const field'+i+' = -1;').join('\n')
      assert.equal(mergeText(base,stale,current).ok,false)
    }
    assert.equal(current,changes.join('\n'))
  }
  t.diagnostic((n*rounds)+' disjoint writes and '+(n*rounds)+' overlapping writes checked')
})

test('sparse edits in a 40000-line file and high repetition stay bounded',t=>{
  const rows=Array.from({length:40000},(_,i)=>i%2?'  }':'function test'+i+'() {')
  const render=arr=>arr.join('\n')
  const start=performance.now()
  const a=rows.with(0,'function alpha() {').with(39998,'function omega() {')
  const b=rows.with(20000,'function middle() {')
  verify(render(rows),render(a),render(b),render(a.with(20000,b[20000])))
  const repeated=Array(40000).fill('x')
  rejects(render(repeated),render(repeated.with(20,'y')),render(repeated.with(39000,'z')))
  t.diagnostic('40000-line comparisons in '+Math.round(performance.now()-start)+' ms')
})
