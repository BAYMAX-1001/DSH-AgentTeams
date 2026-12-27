// Derive evidence from the current dispatches, never from the number of
// model messages, a display name or a previous round's checklist.
import {outcomeEvidence,measureVersions,pointMeasures,receiptMeasures} from './summary-measures.js'
import {measuredPoints} from './summary-requirements.js'

const declined=/^(?:我|本人|本轮|这次|本次|本项|\s)*(?:明确)?(?:弃权|放弃表决|不参与(?:本轮)?(?:投票|评审|验收|表决))(?:[，,。！!、：:；;\s]|$)/u
const versions=text=>new Set(measureVersions(text))
const requiredReview=/必测|验收|验证|回归|实测|测试|必须通过|全部通过/u
const bareReceipt=/^(?:收到|已(?:经)?(?:完成|交付|提交|处理|执行)(?:完毕)?|完成了?|done|ok)[。！!.\s]*$/iu
const collectOnly=/(?:收集|汇总).{0,12}(?:观点|意见|看法)|(?:各自|不同|各方|各位|三方)(?:的)?(?:观点|看法|意见)|各抒己见/u
const assigned=(r,p)=>p.title?.length>=4&&r.task?.includes(p.title)||
  !/[\r\n]/.test(r.task||'')&&new RegExp('(?:^|[\\s、，,（(])R'+p.n+'(?!\\d)','i').test(r.task)
const hasFiles=r=>r.hasFiles||r.files?.length||r.media?.length||r.attachments?.length
const labels={count:'数量',test:'测试',version:'文件版本'}

function missingResults(request,points,current,reports,issues){
  if(!points.length||!current.length)return
  const facts=receiptMeasures(current,request)
  for(const point of points){
    const explicit=current.filter(r=>assigned(r,point))
    const candidates=explicit.length?explicit:current
    const observed=pointMeasures(facts,point).filter(m=>candidates.some(r=>r.run===m.run))
    if(observed.length||candidates.some(r=>r.partial||point.evidence==='test'&&hasFiles(r)))continue
    const metric=point.id+' 缺少'+labels[point.evidence]+'的实际结果，尚未核实'
    // A global gap must never select an arbitrary worker. Only a complete,
    // attributable, current reply can be the target of a supplement.
    if(candidates.length!==1||!explicit.length&&reports.length!==1||issues.some(i=>i.run===candidates[0].run&&!i.missingEvidence)){
      issues.push({metric})
      continue
    }
    const {run,memberId,source}=candidates[0]
    const report=reports.find(r=>r.run===run)
    report.state='缺少结果'
    issues.push({run,memberId,source,metric,missingEvidence:true})
  }
}

export function evidenceReview(request,results,roster=[]){
  const required=versions(request),people=new Set(),reports=[],issues=[],seen=new Set()
  const checkVersion=required.size===1&&requiredReview.test(request)&&!collectOnly.test(request)
  const points=collectOnly.test(request)?[]:measuredPoints(request)
  const needsFacts=!collectOnly.test(request)&&/(?:回归测试|实测|统计.{0,12}(?:数量|笔数|多少)|(?:全部|所有|必须).{0,12}通过|验证.{0,16}(?:是否|通过))/u.test(request)
  const current=[]
  for(const r of results){
    if(!r.run||!r.memberId||seen.has(r.run))continue
    seen.add(r.run)
    const row={run:r.run,memberId:r.memberId,source:r.source}
    if(r.status!=='done'||!r.source||!r.result?.trim()){
      reports.push({...row,state:'缺席'})
      continue
    }
    if(needsFacts&&!points.length&&!hasFiles(r)&&bareReceipt.test(r.result.trim())){
      reports.push({...row,state:'缺少结果'})
      issues.push({...row,metric:'只有完成回执，缺少本次核验的实际结果'})
      continue
    }
    const versionsSeen=versions(r.result)
    // An unversioned response alone doesn't prove a version mismatch.
    const old=checkVersion&&versionsSeen.size&&![...versionsSeen].some(v=>required.has(v))
    const abstains=declined.test(r.result)
    const state=old?'旧版本':abstains?'弃权':people.has(r.memberId)?'同一成员再次回报':'已回报'
    reports.push({...row,state,...versionsSeen.size===1?{version:[...versionsSeen][0]}:{}})
    if(old||abstains)continue
    people.add(r.memberId)
    current.push(r)
  }
  for(const row of reports){
    if(row.state==='旧版本'&&!people.has(row.memberId))issues.push({...row,metric:'仅有旧版回报，需核对 '+[...required][0]})
    if(row.state==='弃权'&&!people.has(row.memberId)&&!collectOnly.test(request)&&requiredReview.test(request))
      issues.push({...row,metric:'已弃权，缺少本次核验'})
  }
  for(const item of collectOnly.test(request)?[]:outcomeEvidence(current,request)){
    if(!issues.some(i=>i.run===item.run&&i.metric===item.metric))issues.push(item)
  }
  missingResults(request,points,current,reports,issues)
  // Count only an explicit request for independent participants. "三项测试"
  // and a count in a worker's message do not imply three members.
  const count=/(?:请|由|让|要求|至少|需要|收集|汇总)?([二两三四五六七八九十]|\d{1,2})\s*(?:人|名成员|位成员|名智能体|位智能体|方)(?:分别|各自|独立|参与|提供|给出|评审|验收|验证|回报|测试|的?(?:观点|意见|看法))/u.exec(request)?.[1]
  const requested=!count?0:count==='两'?2:Number(count)||'〇一二三四五六七八九十'.indexOf(count)
  const named=roster.filter(m=>m.name&&request.includes('@'+m.name)&&
    !roster.some(o=>o!==m&&o.name?.startsWith(m.name)&&request.includes('@'+o.name)))
  const explicit=named.length>1&&/分别|各自|独立|都要|每人|每位/.test(request)?named:[]
  const target=Math.max(0,requested,explicit.length)
  if(target>0){
    const represented=new Set(reports.filter(r=>!['旧版本','缺席','缺少结果'].includes(r.state)).map(r=>r.memberId))
    const missing=explicit.filter(m=>!represented.has(m.id))
    if(missing.length||represented.size<target){
      const n=Math.max(missing.length,target-represented.size)
      issues.push({metric:'缺少 '+n+' 位成员的独立回报'+(missing.length?' · '+missing.map(m=>m.name).join('、'):'')})
    }
  }
  return {reports,issues}
}

export function pointEvidence(points,results){
  return points.map(p=>{
    const valid=results.filter(r=>r.source&&r.status==='done')
    // With multiple authors do not guess from semantic similarity. Link
    // explicit R numbers or a verbatim clause; otherwise leave unassigned.
    const sources=p.mismatch?p.mismatch.sources||[p.mismatch.source]:p.citations
    const links=valid.filter(r=>sources?sources.includes(r.source):valid.length===1||assigned(r,p))
    return {id:'R'+p.n,source:p.source,range:p.range,required:p.required!==false,
      evidence:p.evidence,condition:p.condition,title:p.title,found:p.found,
      mismatch:p.mismatch,...p.independent?{independent:true}:{},
      links:links.map(r=>({run:r.run,source:r.source,memberId:r.memberId}))}
  })
}
