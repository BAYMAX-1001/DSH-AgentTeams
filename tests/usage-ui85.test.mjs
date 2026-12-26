import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {referenceSummary85} from '../frontend/projects/metrics.mjs'

const optimization={beforeChars:900,afterChars:700,savedChars:200,duplicates:1,cacheHits:2,cacheMisses:3,lean:true}
test('source metrics count actual characters and ranking hits, never estimated model tokens',()=>{
  const {label,detail}=referenceSummary85(optimization)
  assert.equal(label,'本次资料减少 200 字符')
  assert.match(detail,/精简模式.*900 → 700.*合并 1 处重复摘录.*2 \/ 5/)
  assert.doesNotMatch(label+detail,/token/i)
  assert.equal(referenceSummary85(),undefined)
  const budget=referenceSummary85({...optimization,filtered:3,deferred:2,excerptBudget:480})
  assert.match(budget.detail,/按分工筛去 3 项候选.*按需读取 2 项正文.*480 字符/)
  for(const invalid of [{filtered:-1},{deferred:1.5},{excerptBudget:'invalid'},{savedChars:-12},{cacheMisses:3.5},{afterChars:701},{duplicates:NaN}]){
    assert.equal(referenceSummary85({...optimization,...invalid}),undefined)
  }
})

test('references hide stale metrics when access, session or binding changes',()=>{
  const source=readFileSync(new URL('../frontend/acceptance/references.js',import.meta.url),'utf8')
  let state
  const h=(type,props,...children)=>({type,props,children})
  const display=runInNewContext(source.slice(source.indexOf('const scope72='),source.indexOf('function QaTrace('))+
    ';ProjectReferences',{h,span:h,box:h,btn:h,referenceSummary85,useEffect(){},useRef(){return {}},
    useState:value=>[value===null?state:0,()=>{}]})
  const data={team:'team',workspaceId:'workspace',bindingId:'b1',canPost:true,group:[]}
  const view=(extra={},sid='s')=>JSON.stringify(display({sid,data:{...data,...extra},anchor:'u:1'}))
  const item={id:'i',kind:'document',name:'design.md',reason:'标题匹配',status:'current'}
  state={scope:JSON.stringify(['s','workspace','team','b1',undefined,'u:1']),items:[item],optimization}
  assert.match(view(),/本次资料减少 200 字符/)
  assert.match(view(),/标题匹配/)
  for(const patch of [{canPost:false},{denied:'权限不足'},{bindingId:'b2'},{workspaceId:'w2'},{team:'other'},{archived:true}])
    assert.equal(view(patch),'null')
  assert.equal(view({},'next'),'null')
  state={...state,items:[{...item,status:'unavailable',name:'资料已不可用',reason:''}]}
  assert.doesNotMatch(view(),/本次资料减少|标题匹配|design\.md/)
})
