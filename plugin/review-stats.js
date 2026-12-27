import {installRoutes} from './review-routing.js'
// Optional, owner-local measurements. Never keep request content in the
// sampling table. Historical requests have no installation/version marker.
import manifest from './package.json' with {type:'json'}
import {qualityStats,reviewSignals,safeSignals} from './review-quality.js'

const sizes=['single','multiple','complex']
const categories=['question','document','investigate','change','other']
const tracked=new Set(['groupControl','groupWork','groupFollowup','groupExtendDeadline','groupQuality','confirmDelivery','groupWorkflow'])
const stageOps=new Set(['acceptStep','advanceStep','backStep','finishStep','stageChange','stageCheck','includeStepQuestion','linkTurn','unlinkTurn','keepMaterial','rerun','confirm','pauseStep','followStep'])
const version=v=>typeof v==='string'&&/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v)?v:null

export function installReviewStats(db){
  installRoutes(db)
  db.db.exec('CREATE TABLE IF NOT EXISTS group_review_baseline('+
    'session TEXT,binding TEXT,team TEXT,source TEXT,version TEXT NOT NULL,actions INTEGER NOT NULL DEFAULT 0,'+
    'PRIMARY KEY(session,binding,team,source))')
  // Existing rows predate directive tracking. Never synthesize zeros for
  // them, even on a duplicate host event after an upgrade.
  if(!db.all('PRAGMA table_info(group_review_baseline)').some(c=>c.name==='observed'))
    db.db.exec('ALTER TABLE group_review_baseline ADD COLUMN observed INTEGER')
}
export function sampleRequest(team,session,input){
  if(!session?.id||session.header?.origin||input?.source?.kind!=='user'||!input.id)return
  const route=team.workspace.route(session.id)
  if(route?.kind!=='team'||!route.active||route.denied||route.pending||route.archived||!route.bindingId)return
  team.db.sql('INSERT OR IGNORE INTO group_review_baseline(session,binding,team,source,version,observed) VALUES(?,?,?,?,?,1)',
    session.id,route.bindingId,route.team,'u:'+input.id,manifest.version)
}

// Only completed owner actions at the UI boundary. No AI tool calls, passive
// views, historical linking, retry polling or algorithmic reassignments.
export function sampleAction(db,p){
  if(!tracked.has(p.action)||!p.session||!p.team||!p.bindingId)return
  let key
  if(p.action==='groupWorkflow'){
    if(!stageOps.has(p.op)||!p.id)return
    key=db.get('SELECT anchor FROM group_workflows WHERE id=? AND session=? AND binding=? AND team=?',
      p.id,p.session,p.bindingId,p.team)?.anchor
  }else if(p.action==='groupFollowup'){
    key=db.get('SELECT anchor FROM group_addenda WHERE session=? AND binding=? AND source=?',
      p.session,p.bindingId,p.source)?.anchor
  }else if(p.action==='confirmDelivery'||p.action==='groupWork')key=p.anchor
  else if(p.run){
    key=db.get('SELECT anchor FROM group_jobs WHERE session=? AND run=?',p.session,p.run)?.anchor||
      db.get('SELECT w.anchor FROM group_workflow_runs r JOIN group_workflows w ON w.id=r.workflow WHERE r.run=? AND w.session=? AND w.team=? AND w.binding=?',
        p.run,p.session,p.team,p.bindingId)?.anchor
  }
  if(key)db.sql('UPDATE group_review_baseline SET actions=actions+1 WHERE session=? AND binding=? AND team=? AND source=?',
    p.session,p.bindingId,p.team,key)
}

function requestShape(text){
  // Estimate request shape from the original request, not the subsequent
  // choice of workers. This never drives routing or any authorization.
  text=text.replace(/@[^\s，。！？,]+\s*/gu,'').replace(/^(?:请)?(?:让|交给|委派给?)\S{1,24}?(?:执行|负责|来做)/u,'')
  const items=text.split(/[\n；;]|[，,](?=再|并且|然后|最后|同时)/u).filter(s=>s.trim()).length
  const size=text.length>600||items>=4?'complex':text.length>120||items>=2?'multiple':'single'
  const category=/编写|撰写|文档|报告|手册|清单|草稿|写一|写个|总结|(?:生成|输出|交付|导出).{0,30}\b(?:excel|pdf|word|markdown|xlsx|csv)\b/iu.test(text)?'document':
    /排查|调研|分析|诊断|定位|调查|核查|对比|查一?下|查询|查找|检索|搜集/u.test(text)?'investigate':
    /修复|实现|开发|重构|修改|新增|更新|测试|部署/u.test(text)?'change':
    /为什么|是什么|如何|哪些|介绍|解释|[吗呢？?]/u.test(text)?'question':'other'
  return {category,size}
}

export function reviewSamples(db,data,rows,events){
  const original=new Map(data.group.filter(m=>m.mine&&!m.deleted&&!m.edited).map(m=>[m.key,m]))
  const entries=new Map(db.all('SELECT source,version,actions,observed FROM group_review_baseline WHERE session=? AND binding=? AND team=?',
    data.sessionId,data.bindingId,data.team).map(r=>[r.source,r]))
  const signals=reviewSignals(db,data,original,events)
  for(const r of rows){
    const m=original.get(r.key),e=entries.get(r.key)
    if(m?.text)Object.assign(r,requestShape(m.text.slice(0,8000)))
    if(e)Object.assign(r,{release:e.version,actions:e.actions})
    if(m&&r.kind&&e?.observed===1)Object.assign(r,signals(r))
  }
}
export function safeSample(r){
  return {release:version(r.release),actions:version(r.release)&&Number.isSafeInteger(r.actions)&&r.actions>=0?r.actions:null,
    category:categories.includes(r.category)?r.category:'other',size:sizes.includes(r.size)?r.size:'unknown',
    ...version(r.release)&&safeSignals(r)}
}
export function latency(rows,key){
  const times=rows.map(r=>r[key]).filter(n=>Number.isSafeInteger(n)&&n>=0).sort((a,b)=>a-b)
  const n=times.length
  return {n,median:n?(times[(n-1)>>1]+times[n>>1])/2:null,p95:n?times[Math.ceil(n*.95)-1]:null}
}
export function segments(rows,unassigned){
  const by=new Map()
  for(const row of rows){
    const scope=safeSample(row)
    const key=[scope.release,scope.category,scope.size,row.kind].join('/')
    if(!by.has(key))by.set(key,[])
    by.get(key).push(row)
  }
  return Array.from(by.values(),items=>{
    const {release,category,size}=safeSample(items[0])
    const done=items.filter(r=>r.state==='done')
    const avg=k=>done.length&&!unassigned&&done.every(r=>r[k]!=null&&!r.partial)?
      done.reduce((s,r)=>s+r[k],0)/done.length:null
    const measured=items.filter(r=>r.actions!=null)
    return {release,category,size,kind:items[0].kind,total:items.length,done:done.length,
      first:latency(items,'firstMs'),elapsed:latency(done,'elapsedMs'),reworked:items.filter(r=>r.reworked).length,
      actionSamples:measured.length,actions:measured.length?measured.reduce((s,r)=>s+r.actions,0):null,
      meanTokens:avg('tokens'),meanFee:avg('fee'),estimated:done.some(r=>r.estimated),
      quality:qualityStats(items,unassigned,latency)}
  })
}
