import {measurementMismatch,measureVersions,noticeMeasures,receiptMeasures,supportsPoint} from './summary-measures.js'
import {reportedLines} from './summary-tables.js'
import {causeQuestion,fileFailure,observations,unconfirmed} from './summary-findings.js'
import {needsMeasure,numbered,ordinal,pointRef,pointTitles,requirementPoints,singlePoint} from './summary-requirements.js'
export {pointRef,pointTitles,requirementPoints}

export function summaryPoints(payload,facts=receiptMeasures(payload.results,payload.request)){
  if(payload.partial||payload.held||payload.repair||payload.regression||payload.impact||payload.leaderPlan?.stage==='review'||
    payload.followups?.some(f=>['hold','cancel'].includes(f.kind))||
    payload.awaitingUser?.length||payload.results.some(r=>r.status!=='done'||r.partial&&!r.compressed||r.actions&&!r.actions.includes('accept')&&!r.decision||r.decision&&r.decision.action!=='accept'||
      r.checks?.some(c=>!c.passed)))return []
  const points=requirementPoints(payload)
  if(!points.length&&payload.request){
    const single=singlePoint(payload)
    if(/文案|故事|小说|诗歌|创作|随笔|(?:写|起草|撰写).{0,12}(?:文章|短文|邮件|演讲稿)/u.test(single.title))return []
    if((single.evidence==='opinion'||/观点|看法|意见/u.test(single.title))&&
      !facts.some(m=>m.kind==='finding'||m.kind==='outcome'))return []
    // A request to inspect test records may already be waiting for
    // manual verification. Only force a verdict when explicitly asked.
    if(facts.some(m=>m.state!=='已执行')||needsMeasure(single)||
      single.evidence==='test'&&/通过|失败|是否|给出|说明|写清|执行|运行|报告|跑/u.test(single.title))points.push(single)
  }
  return points
}

const compact=s=>(s||'').normalize('NFKC').replace(/[*_\s。！!？?]/gu,'').replace(/[.，,；;]+$/u,'')
const heading=/^(?:根因|原因|原理|数量|总数|笔数|建议|结果|方案|解决办法|修复建议|修复文件|回归结果|测试结果|结论|答复|回答|答)$/u
const empty=/^(?:(?:本项|该项|目前|暂时|当前|已)?(?:查|查过|查看|查明|检查|核实|核对|确认|处理|完成|解决|交付|提交|提供|回答|回复|说明|执行|验证|测试|收到|记录|了解|知悉|看过)(?:了|完毕)?|好的?|略|暂无|未知|同上|同前|见上(?:文)?|如上(?:所述)?|详见上文|见前文|tbd|todo|ok|done|n\/a|[.。…—-]+)$/iu
const pending=/(?:待(?:补充?|定|处理|核实|确认|检查|查明|提供|完成|验证)|尚待确认|稍后(?:补充|提供)|后续(?:补充|提供)|暂时?不清楚|尚不明确|暂无结论|暂无结果|未确认|未知|同上|略|tbd|todo)$/iu
const quantity=/(?:\d|[零〇一二两三四五六七八九十百千万亿])(?:笔|条|份|个|人|项|行|件|单|次|例|组|$)|无(?:受影响|符合|相关|缺失|遗漏|漏单)|未(?:发现)?(?:缺失|遗漏|漏单)|没有(?:订单|记录|影响|缺失|遗漏|漏单)/u
const hasQuantity=s=>quantity.test(s.replace(/(?:v|r|版本)\d+(?:\.\d+)*|第[零〇一二两三四五六七八九十百千万亿\d]+/giu,''))
const outcome=/通过|失败|未执行|未运行|没(?:有)?(?:执行|运行|跑|测)|未(?:跑|测)|跳过|成功|异常|报错|未完成|阻塞|未验证|全绿|全过|不合格|(?:结果|全部|均|都|回归|测试)正常|passed|failed|skipped|\d+\/\d+/iu
const file=/附件|文件|补丁|清单|下载|报告|[\w\p{Script=Han}-]\.[a-z0-9]{1,12}\b/iu

// Remove the heading before comparing statements. A heading and its
// punctuation are not evidence. Keep distinct labels on short numbers.
function claim(ref,line,facts){
  const body=compact(line),title=compact(ref.title)
  if(!body||body===title||/[:：]$/u.test(body))return
  const label=/^([\p{Script=Han}a-zA-Z][^:：]{0,47})[:：](?![\\/])(.+)$/u.exec(body)
  const value=label?.[2]||body
  if(causeQuestion.test(ref.title)&&/(?:原因|根因)/u.test(value)&&unconfirmed.test(value)&&
    facts.some(f=>f.type==='cause'&&f.direction===0||f.type==='status'&&f.topic==='原因'))return value
  if(value===title||value.split(/[，,；;]/u).every(s=>heading.test(s)||empty.test(s)||pending.test(s)))return
  const status=/^已(?:查明|确认|核对|给出|提供|交付|说明|检查|处理)(.+)$/u.exec(value)
  if(status&&heading.test(status[1]))return
  if(title.replace(/^(?:请|帮我)?(?:分析|说明|解释|给出|提供|列出|写清|报告|提出|核对|告诉我|查明|统计)/u,'')===value)return
  const measured=label&&ref.evidence==='count'&&title.includes(label[1])&&/^(?:共)?[零〇一二两三四五六七八九十百千万亿\d]/u.test(value)
  return (measured?body:value).replace(/[，,；;、]/gu,'')
}

// Collect the whole reply for each item before comparing the evidence.
// One line may give the total while the next discloses the failures.
function answers(refs,text,unlisted){
  const groups=refs.map(()=>[])
  let current
  for(const line of reportedLines(text)){
    const inline=unlisted?[]:numbered(line)
    if(inline.length){
      for(const {n,body} of inline){
        current=groups[n-1]
        current?.push(body)
      }
      continue
    }
    const marker=/^\s*(?:[-*]\s+)?(?:#{1,5}\s*)?(?:\*\*)?[（(【[]?(?:R(\d{1,4})(?:\s+|[.:：、)）．】\]])|(\d{1,4}|[一二三四五六七八九十])(?:[.．:：](?!\d)|[)）、】\]]))\s*(.*)$/iu.exec(line)
    if(unlisted)groups[0].push(marker?.[3]??line)
    else if(marker){
      current=groups[ordinal(marker[1]||marker[2])-1]
      current?.push(marker[3])
    }else current?.push(line)
  }
  return groups
}

// "Found" means a distinct, substantive response was located. Whether
// the referenced file or run is acceptable is checked at its source.
export function checkedPoints(refs,text,facts=[],unlisted=false){
  if(!Array.isArray(refs)||!refs.length||refs.some(r=>!r||typeof r.source!=='string'||!Number.isInteger(r.part)))return
  const groups=answers(refs,text,unlisted||refs[0].unlisted)
  const claimed=new Set(),checked=[]
  // An optional item cannot consume the only answer for a required one.
  const order=refs.map((_,i)=>i).sort((a,b)=>(refs[a].required===false)-(refs[b].required===false))
  for(const i of order){
    const row=refs[i],ref=pointRef({...row,n:i+1})
    const lines=groups[i],body=lines.join('\n')
    const trace={sources:new Set()}
    const mismatch=body&&measurementMismatch(facts,body,row.title,trace)
    const claims=lines.map(line=>claim(row,line,facts)).filter(Boolean)
    const unique=claims.filter(s=>!claimed.has(s))
    const found=!mismatch&&unique.length>0&&supportsPoint(facts,body,row)&&
      (ref.evidence!=='count'||unique.some(hasQuantity))&&
      (ref.evidence!=='version'||measureVersions(body).length>0)&&
      (ref.evidence!=='test'||unique.some(s=>outcome.test(s)||observations(s).some(fileFailure)))&&
      (ref.evidence!=='file'||unique.some(s=>file.test(s)))
    if(found)for(const key of unique)claimed.add(key)
    checked[i]={...ref,found,...mismatch?{mismatch}:{
      ...trace.sources.size?{citations:[...trace.sources]}:{},...trace.independent?{independent:true}:{}}}
  }
  return checked
}

export function gapsInTurn(events,index,disputes=[]){
  const refs=pointTitles(events[index].data.source?.checkRefs,new Map(events.slice(0,index)
    .filter(e=>e.type==='user/message'&&e.data.source?.kind==='user')
    .map(e=>['u:'+e.data.id,e.data.content?.filter(b=>b.type==='text').map(b=>b.text).join('\n').trim()])))
  if(!refs?.length)return []
  let text=''
  for(const e of events.slice(index+1)){
    if(e.type==='turn/end'||e.type==='turn/start'||e.type==='user/message'&&['user','agentteams-group-result'].includes(e.data.source?.kind))break
    if(e.type!=='assistant/message'||e.data.interrupted||e.data.message?.content?.some(b=>b.type==='tool-call'))continue
    const value=e.data.message?.content?.filter(b=>b.type==='text').map(b=>b.text).join('\n')
    if(value?.trim())text=value
  }
  const notice=events[index].data
  const gaps=(checkedPoints(refs,text,noticeMeasures(notice),notice.source?.unlisted)||[]).filter(p=>p.required&&!p.found)
  for(const {n,mismatch} of gaps)if(mismatch)disputes.push({n,...mismatch})
  return gaps.map(p=>p.n)
}

export const activeQuestion=f=>f?.state==='started'&&f.kind==='repair'&&f.question
export function trackedPoints(prompt,answer,byKey){
  if(!answer?.summaryCheck||answer.edited||answer.deleted)return []
  const titles=pointTitles(answer.summaryCheck,new Map(answer.summaryCheck.map(({source})=>[source,byKey.get(source)?.text])))
  return answer.summaryCheck.flatMap(({source,n,found,mismatch,citations,independent},i)=>{
    const message=byKey.get(source)
    if(!message?.mine||message.deleted||message.edited||source!==prompt.key&&
      (message.followup?.anchor!==prompt.key||message.followup.state!=='pending'&&!activeQuestion(message.followup)))return []
    return [{...titles[i],n,found,mismatch,citations,independent}]
  })
}
