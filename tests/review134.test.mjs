import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {anonymousReview,projectReview} from '../plugin/project-review.js'
import {sampleRequest,sampleAction} from '../plugin/review-stats.js'
import {fixture,item} from './dispatch-fixture.mjs'

const row={observed:true,category:'investigate',size:'single',release:'0.134.0',kind:'dispatch',actual:'single',
  state:'done',closure:'accepted',verdict:'passed',tokens:120,partial:false,fee:2,workers:1,actions:0,
  firstResultMs:50,elapsedMs:120,summaryMs:20,userCorrections:0,summaryCorrections:0}
const parallel={...row,workers:2,concurrent:true,actual:'collaborate',elapsedMs:240,tokens:360,fee:1}
const three=sample=>[sample,sample,sample]
const baseline=(rows,extra={})=>anonymousReview({rows,orphanCalls:0,orphanRuns:0,...extra}).efficiency.baseline
const src=readFileSync(new URL('../frontend/manager/review.js',import.meta.url),'utf8')
const display=data=>runInNewContext(src+'\nReviewBaseline134({data})',{data,useState:v=>[v===false?true:v,()=>{}],
  h:(tag,attrs,...children)=>children,box:(name,...children)=>children,hint:v=>[v]}).flat(Infinity).join(' ')

test('134 compare completed times and accepted costs on their own denominators within each cohort',()=>{
  const data=baseline([...three(row),parallel,{...parallel,elapsedMs:800},{...parallel,elapsedMs:80},
    {...row,state:'attention',userCorrections:2,actions:3,hints:{dispatches:2},summaryCorrections:1,reworked:true},
    {...row,state:'running',actions:6,reworked:true},{...parallel,state:'stopped'},
    {...row,release:'0.133.0'},{...parallel,size:'multiple'},{...row,category:'change'}])
  assert.equal(data.groups.length,4)
  const g=data.groups[0],[one,two]=g.paths
  assert.deepEqual(g.eligible,{elapsed:2,tokens:2,fee:2})
  assert.deepEqual([g.total,one.total,one.done,one.resolved,one.passed],[9,5,3,4,3])
  assert.deepEqual([one.path,two.path],['dispatch/single','dispatch/parallel'])
  assert.deepEqual(one.highest,['fee'])
  assert.deepEqual(two.highest,['elapsed','tokens'])
  assert.deepEqual(two.elapsed,{n:3,median:240,p95:800})
  assert.deepEqual(one.repeats,{n:4,total:2,count:1})
  assert.deepEqual(one.actions,{n:4,total:3,count:1})
  assert.deepEqual([one.reworked,one.corrections.total,one.rewrites.total],[1,2,1])
  assert.deepEqual([one.meanTokens,two.meanTokens,one.meanFee,two.meanFee],[120,360,2,1])
  const text=display(data)
  assert.match(text,/同类任务基线 · 4 组.*人工操作 3 次（1\/4 项）.*同文重复委派 2 次.*返工 1\/4 项/u)
  assert.match(text,/负责人委派 · 并行协作.*可比路径中最高 · 完成耗时中位数、合格交付平均 Token.*240 \/ 800 毫秒/u)
})

test('134 do not rank incomplete, estimated, unassigned, unknown or undersampled comparisons',()=>{
  for(const [change,expected,label] of [
    [{fee:null,costGap:'price'},[2,2,1],'缺少模型价格 1 项'],
    [{fee:null,costGap:'unmatched'},[2,2,1],'账单未核实 1 项'],
    [{fee:2,estimated:true},[2,2,1],'含现价补估 1 项'],
    [{partial:true},[2,1,1],'用量不完整 1 项'],
    [{elapsedMs:null},[1,2,2],'完成 240 / 240 毫秒（2 项）'],
    [{closure:'automatic'},[2,1,1],'合格样本不足 3 项'],
    [{verdict:'failed'},[2,1,1],'合格样本不足 3 项']
  ]){
    const data=baseline([...three(row),parallel,parallel,{...parallel,...change}])
    const g=data.groups[0]
    assert.deepEqual(Object.values(g.eligible),expected)
    assert.ok(display(data).includes(label),display(data))
    if(expected[2]<2)assert.ok(g.paths.every(p=>!p.highest.includes('fee')))
  }
  for(const extra of [{orphanRuns:1},{orphanCalls:1}]){
    const data=baseline([...three(row),...three(parallel)],extra)
    assert.match(display(data),/无法归属/u)
    assert.ok(data.groups[0].paths.every(p=>p.meanTokens===null&&p.meanFee===null))
  }
  for(const rows of [[row,parallel],three(row),[...three(row),...three(parallel)].map(r=>({...r,category:'other'}))]){
    const data=baseline(rows)
    assert.ok(data.groups[0].paths.every(p=>!p.highest.length))
    assert.match(display(data),/可比样本不足/u)
  }
  const ties=baseline([...three(row),...three({...row,actual:'collaborate',workers:2})])
  assert.ok(ties.groups[0].paths.every(p=>!p.highest.length))
})

test('134 released sampled requests only, no raw task metadata in baseline or export',()=>{
  const secret='private-session-42'
  const unknown={...row,key:secret,title:secret,kind:secret,size:secret,actual:secret,category:secret}
  const input=[unknown,{...row,observed:false},{...row,release:secret}]
  const preview=anonymousReview({rows:input,orphanRuns:0,orphanCalls:0},true)
  assert.ok(!JSON.stringify(preview).includes(secret))
  const baseline=preview.efficiency.baseline
  assert.equal(baseline.groups.length,1)
  assert.equal(baseline.groups[0].paths[0].path,'unknown')
  assert.equal(baseline.groups[0].total,1)
  assert.match(display(preview.efficiency.baseline),/可比样本不足/u)
  assert.match(display(anonymousReview({rows:[],orphanRuns:0,orphanCalls:0}).efficiency.baseline),/还没有可核对/u)
})

test('134 replay reads the existing owner samples without keeping bodies or counting passive views',async t=>{
  const f=fixture(t),route=f.room.workspace.route('main')
  const scope={session:'main',team:f.team,bindingId:route.bindingId,workspaceId:route.workspaceId}
  f.user('a','排查项目内部查询速度')
  sampleRequest(f.room,f.main.session,f.events.at(-1).data)
  const [job]=await f.send([item('核对私有查询耗时')])
  await f.pending(1)
  await f.end('已经派发。')
  await f.deliver(job,'查询耗时 1 秒。')
  await f.end('查询耗时 1 秒。')
  sampleAction(f.db,{...scope,anchor:'u:a',action:'groupWork'})
  const read=async()=> (await projectReview(f.room,{...scope,op:'read'})).preview.efficiency.baseline
  const before=await read(),p=before.groups[0].paths[0]
  assert.equal(p.path,'dispatch/single')
  assert.equal(p.actions.total,1)
  assert.doesNotMatch(JSON.stringify(before),/私有|项目内部|u:a|m:\d|thread/u)
  assert.doesNotMatch(JSON.stringify(f.db.all('SELECT * FROM group_review_baseline')),/私有|项目内部/u)
  await f.restart()
  assert.deepEqual(await read(),before)
  assert.equal(f.calls.length,1)
})
