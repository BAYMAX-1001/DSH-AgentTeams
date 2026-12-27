import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {anonymousReview,projectReview} from '../plugin/project-review.js'
import {sampleRequest} from '../plugin/review-stats.js'
import {fixture,item} from './dispatch-fixture.mjs'

const single={kind:'dispatch',actual:'single',workers:1,state:'done',observed:true,release:'0.138.0',
  category:'investigate',size:'single',firstResultMs:10,elapsedMs:40,tokens:100,partial:false,
  closure:'accepted',verdict:'passed',actions:0,userCorrections:0,reminded:false,reworked:false}
const team={...single,actual:'collaborate',workers:2,tokens:300}
const direct={...single,kind:'leader',actual:'answer',workers:0,verdict:'unknown',closure:null}
const three=r=>[r,r,r]
const baseline=(rows,extra={})=>anonymousReview({rows,orphanCalls:0,orphanRuns:0,...extra}).efficiency.baseline
const source=readFileSync(new URL('../frontend/manager/review.js',import.meta.url),'utf8')
const display=data=>runInNewContext(source+'\nReviewBaseline134({data})',{data,useState:v=>[v===false?true:v,()=>{}],
  h:(tag,attrs,...children)=>children,box:(name,...children)=>children,hint:v=>[v]}).flat(Infinity).filter(v=>typeof v==='string').join(' ')

test('138 compare distinct participants across mentions, dispatches, retries and serial or parallel work',()=>{
  const data=baseline([...three(direct),single,{...single,kind:'mention',tokens:80},{...single,workers:3,tokens:180},
    team,{...team,concurrent:true,firstResultMs:20,elapsedMs:120},{...team,kind:'mention',firstResultMs:80,elapsedMs:60},
    {...team,kind:'plan',actual:'plan'},{...team,actual:null},{...team,workers:1},{...direct,workers:1}])
  const {routes,comparable,excluded}=data.groups[0].comparison
  assert.equal(excluded,4)
  assert.deepEqual(routes.map(r=>[r.actual,r.total,r.tokens.mean]),[['answer',3,null],['single',3,120],['collaborate',3,300]])
  assert.equal(routes[0].unverified,3)
  assert.deepEqual(routes[2].first,{n:3,median:20,p95:80,missing:0})
  assert.deepEqual(routes[2].elapsed,{n:3,median:60,p95:120,missing:0})
  assert.deepEqual(comparable.tokens,['single','collaborate'])
  for(const key of ['first','elapsed','repeats','rework','intervention'])
    assert.deepEqual(comparable[key],['answer','single','collaborate'])
  const text=display(data)
  assert.match(text,/负责人直答 单人 多人.*无验收结论 3 项.*合格交付平均 Token 暂无样本 120 可比 · 3 项.*20 \/ 80/u)
  assert.match(text,/重复派发.*返工.*用户介入.*不会自动切换团队/u)
})

test('138 each metric uses its own population and retains missing values alongside real zeros',()=>{
  const data=baseline([...three(team),...three(single),
    {...single,partial:true,firstResultMs:null,reworked:null,actions:null,hints:{dispatches:-1}},
    {...single,state:'summaryFailed',reworked:true,actions:3,userCorrections:2,reminded:true,hints:{dispatches:2}},
    {...single,state:'attention',reminded:true},{...single,state:'running',actions:5},
    {...single,state:'stopped',reworked:true},{...single,closure:'automatic',verdict:'unknown',tokens:9000}])
  const {routes:[,one,many],comparable}=data.groups[0].comparison
  assert.deepEqual([one.total,one.resolved,one.done,one.passed],[9,7,5,4])
  assert.deepEqual(one.tokens,{n:3,mean:null,missing:1})
  assert.deepEqual(one.first,{n:4,median:10,p95:10,missing:1})
  assert.deepEqual(one.intervention,{n:6,count:2,missing:1})
  assert.deepEqual(one.rework,{n:6,count:1,missing:1})
  assert.deepEqual(one.repeats,{n:6,count:1,total:2,missing:1})
  assert.deepEqual(many.repeats,{n:3,count:0,total:0,missing:0})
  assert.deepEqual(comparable,{tokens:[],first:[],elapsed:['single','collaborate'],repeats:[],rework:[],intervention:[]})
  assert.match(display(data),/未知 3 项 · 缺 1 项.*16.7%（1\/6） · 2 次.*33.3%（2\/6）/u)
})

test('138 no comparison across cohort boundaries, missing ownership, unknown shapes or insufficient samples',()=>{
  const records=[...three(single),...three(team)]
  for(const patch of [{category:'other'},{size:'unknown'}]){
    const {comparison}=baseline(records.map(r=>({...r,...patch}))).groups[0]
    assert.ok(Object.values(comparison.comparable).every(v=>!v.length))
  }
  for(const patch of [{release:'0.137.0'},{size:'multiple'},{category:'change'},{observed:false}]){
    const data=baseline([...three(single),team,team,{...team,...patch}])
    assert.ok(data.groups.every(g=>Object.values(g.comparison.comparable).every(v=>!v.length)))
    assert.match(display(data),/多人可比样本不足/u)
  }
  for(const extra of [{orphanCalls:1},{orphanRuns:1}]){
    const {comparison}=baseline(records,extra).groups[0]
    assert.ok(comparison.routes.every(r=>r.tokens.mean===null))
    assert.deepEqual(comparison.comparable.tokens,[])
    assert.deepEqual(comparison.comparable.first,['single','collaborate'])
  }
})

test('138 local three-route replay is anonymous and read-only across a restart',async t=>{
  const f=fixture(t),route=f.room.workspace.route('main')
  const read=async()=> (await projectReview(f.room,{op:'read',session:'main',team:f.team,
    bindingId:route.bindingId,workspaceId:route.workspaceId})).preview.efficiency.baseline
  for(const [i,tasks] of [[],[item('核对甲店')],[item('核对甲店'),item('核对乙店','乙')]].entries()){
    f.user('private'+i,'排查内部订单遗漏')
    sampleRequest(f.room,f.main.session,f.events.at(-1).data)
    if(!tasks.length){await f.end('订单齐全。');continue}
    const jobs=await f.send(tasks)
    await f.pending(i===1?1:3)
    await f.end('已派发。')
    for(const job of jobs)await f.deliver(job,'订单齐全。')
    await f.end('订单齐全。')
  }
  const report=await read()
  assert.equal(report.groups.length,1)
  const {routes,comparable}=report.groups[0].comparison
  assert.deepEqual(routes.map(r=>r.done),[1,1,1])
  assert.deepEqual(routes.map(r=>r.first.n),[1,1,1])
  assert.ok(Object.values(comparable).every(v=>!v.length))
  assert.doesNotMatch(JSON.stringify(report),/订单|甲店|乙店|private|binding|thread|u:|m:\d/u)
  await f.restart()
  assert.deepEqual(await read(),report)
  assert.equal(f.room.workspace.route('main').team,f.team)
  assert.equal(f.calls.length,3)
})
test('142 distinct follow-ups compare only for measured requests and expose no labels or fragments',()=>{
  const clauses={current:1,duplicate:19,replaced:0,revoked:0,private:'Do not retain this'}
  const a={...single,linkedFollowups:2,clauses},b={...team,linkedFollowups:0}
  const rows=[...three(a),...three(b),{...direct,linkedFollowups:-1,clauses:{...clauses,revoked:-1}}]
  const report=anonymousReview({rows,orphanCalls:0,orphanRuns:0})
  const data=report.efficiency.baseline
  assert.deepEqual(data.groups[0].comparison.comparable.followups,['single','collaborate'])
  assert.match(display(data),/关联补充与追问.*6 次/)
  assert.doesNotMatch(JSON.stringify(report),/Do not retain this/)
  assert.deepEqual(report.segments.find(s=>s.kind==='dispatch').quality.clauses,
    {n:3,current:3,duplicate:57,replaced:0,revoked:0})
})
