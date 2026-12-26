import {measurementMismatch,noticeMeasures,receiptMeasures} from './summary-measures.js'
// Keep task identity separate from wording. Only an admitted list or an
// explicitly bound addition can form a checkpoint. Never use these for
// routing, acceptance, write access or accounting.
function* prose(text){
  let fence=''
  for(const line of text.split(/\r?\n/)){
    const marker=/^\s*(\x60{3,}|~{3,})/u.exec(line)?.[1]
    if(marker){
      if(!fence)fence=marker
      else if(marker.startsWith(fence)&&line.trim()===marker)fence=''
      continue
    }
    if(!fence&&!/^(?: {4}|\t)/.test(line))yield line
  }
}
const unpin=text=>(text||'').replace(/^【追加\s*#[a-f0-9]+】\s*/u,'')
const ordinal=s=>Number(s)||'一二三四五六七八九十'.indexOf(s)+1

// Split only consecutive markers. Numbers inside versions, times and code
// must not create obligations. Use the same offsets on replay and display.
function numbered(line){
  if(line.includes('\x60'))return []
  const markers=[...line.matchAll(/(?:^|[\s。；;，,：:])(?:\*\*)?[（(【[]?([1-9]\d{0,2}|[一二三四五六七八九十])[.)）．、:：】\]](?!\d)/gu)]
  if(markers.length<2)return []
  const rows=markers.map((m,i)=>({
    n:ordinal(m[1]),
    body:line.slice(m.index+m[0].length,markers[i+1]?.index).replace(/^[* ]+|[，,；; ]+$/gu,'').trim()
  }))
  return rows.every(({n,body},i)=>body&&n===rows[0].n+i)?rows:[]
}
// Admit a bounded, explicit sequence of actions, not an arbitrary sentence
// containing a comma, an example in code or an incidental temporal clause.
function sequence(line){
  if(!/^(?:请(?:你)?|帮我)?(?:先|首先)/u.test(line)||line.includes('\x60'))return []
  const parts=line.split(/[，,。；;]\s*(?=然后|接着|再|最后|随后)/u)
  if(parts.length<2)return []
  const actions=parts.map(s=>s.replace(/^(?:请(?:你)?|帮我)?(?:先|首先|然后|接着|再|最后|随后)\s*/u,'').trim())
  return actions.every(s=>/^(?:分析|查|排查|核查|定位|调查|整理|设计|生成|开发|修复|改|修改|实现|核对|验证|测试|执行|检查|跑|补|写|提供|输出|给出|对比|总结|交付|汇总|确认|统计|查看)/u.test(s))?actions:[]
}
// Require two independent, explicit actions. Quoted examples, conditions,
// chronology and commands with negation aren't checklists.
function requests(text){
  if(text.length>1500||/[\x60「」“”"《》]|例如|举例|比如|如果|假设|不用|不要|无需|先别|否则/u.test(text))return []
  const clean=text.replace(/^@\S{1,80}\s+/u,"").replace(/^(?:请(?:你)?|帮我|麻烦(?:你)?|需要你|请帮我)?(?:分别)?\s*/u,'')
  const parts=clean.split(/(?:[，,、。；;\n]\s*(?:并且|以及|同时|还有|并|再|也|和)?|(?:并且|以及|同时|并|和)(?=说明|解释|给出|列出|提供|分析|统计|总结|对比))\s*/u).map(s=>s.trim()).filter(Boolean)
  // Two adjacent clauses are often one instruction and its desired output.
  if(parts.length<2||parts.length>12||parts.length===2&&!/分别|同时|以及|并(?:且)?|和|、|\n/u.test(text))return []
  return parts.every(p=>/^(?:请|帮我|请你)?(?:分析|说明|解释|列出|给出|提供|总结|统计|比较|对比|指出|描述|梳理|阐述|回答|告知|介绍|给我|明确|核对|计算|整理|评估|提出|展示|补充|讲清|写明|说清|告诉我|写出|查明|确认|查出|简述|详述|阐明|定位|报告|列明).{2,}/u.test(p))?parts:[]
}
function lines(text){
  const points=[]
  const bullet=/^\s*(?:[-*+]\s+|(?:[（(]?\d{1,3}[）)、.．](?!\d)|[一二三四五六七八九十]+、)\s*)(.+)/u
  for(const line of prose(text)){
    const inline=numbered(line)
    if(inline.length){
      points.push(...inline.map(p=>p.body))
      continue
    }
    const m=bullet.exec(line)
    if(m&&m[1].trim())points.push(m[1].trim())
    else points.push(...sequence(line.trim()))
  }
  if(points.length>=2)return points
  if(!text.includes('\n')&&!text.includes('\x60')&&text.includes('；')){
    const parts=text.split('；').map(s=>s.trim()).filter(Boolean)
    if(parts.length>=2)return parts.map(s=>bullet.exec(s)?.[1]||s)
  }
  return requests([...prose(text)].join('\n').trim())
}

// Keep each offset local to its source. A second list in an addendum
// must not reuse the first two titles from the original request.
export function requirementPoints({anchor,request,followups}){
  const rows=[]
  function include(source,text,required){
    text=unpin(text)
    const parts=lines(text)
    if(!parts.length&&!required)return
    for(const [i,title] of (parts.length?parts:[text||'查看追加资料']).entries())
      rows.push({source,part:parts.length?i:-1,title:title.slice(0,150),n:rows.length+1})
  }
  const extras=(followups||[]).filter(f=>f.kind==='note'||f.kind==='question')
  include(anchor,request,extras.length)
  for(const f of extras)include(f.source,f.text,true)
  return rows
}

export function summaryPoints(payload,facts=receiptMeasures(payload.results)){
  if(payload.partial||payload.held||payload.repair||payload.regression||payload.impact||payload.leaderPlan?.stage==='review'||
    payload.followups?.some(f=>['hold','cancel'].includes(f.kind))||
    payload.awaitingUser?.length||payload.results.some(r=>r.status!=='done'||r.partial&&!r.compressed||r.actions&&!r.actions.includes('accept')&&!r.decision||r.decision&&r.decision.action!=='accept'||
      r.checks?.some(c=>!c.passed)))return []
  const points=requirementPoints(payload)
  if(facts.length&&!points.length&&payload.request)points.push({source:payload.anchor,part:-1,title:payload.request.slice(0,150),n:1,unlisted:true})
  return points
}

// Look for an actual line of explanation under each numbered point. A
// missing line means "not located", never an inferred failed business test.
export function checkedPoints(refs,text,facts=[],unlisted=false){
  if(!Array.isArray(refs)||!refs.length||refs.some(r=>!r||typeof r.source!=='string'||!Number.isInteger(r.part)))return
  const seen=new Set(),claims=new Set(),conflicts=new Map()
  const compact=s=>s?.replace(/[*_\s。！!？?]/gu,'')
  function check(n,value){
    const ref=refs[n-1],body=compact(value),title=compact(ref?.title)
    const mismatch=ref&&measurementMismatch(facts,value,ref.title)
    if(mismatch)conflicts.set(n,mismatch)
    if(!body||!ref||body===title||/[：:]$/u.test(body))return
    if(/(?:^|[：:])(?:待补充|待处理|待核实|待确认|稍后补充|后续补充|略|收到|已收到|好的|同上|同前|见上|未知|暂无|tbd|todo|[.。…-]+)$/iu.test(body))return
    // A bare request for a count needs a quantity. A question about how
    // that number is computed need not contain any numerical answer.
    if(/(?:数量|总数|笔数|行数|有多少(?:笔|条|人|行|份|项)?)(?:是多少)?$/u.test(title)&&
      !/如何|怎么|为什么|怎样|为何|是否|能否|支持/u.test(title)&&
      !/[0-9０-９零〇]|[一二两三四五六七八九十百千万亿]+(?:笔|条|份|个|人|项|行|件|单|$)|无(?:受影响|符合|相关)|没有(?:订单|记录|影响)/u.test(body))return
    // Repeating the same sentence under different headings is not an
    // independent answer. Keep short, labelled measurements distinct.
    const label=/^([^：:]{1,32})[：:](.{6,})$/u.exec(body)
    const claim=label&&title?.includes(label[1])?label[2]:body
    if(claim===title)return
    const key=claim.replace(/[，,；;、]/gu,'')
    if(!key||seen.has(n)||claims.has(key))return
    seen.add(n)
    claims.add(key)
  }
  for(const line of prose(text)){
    if(unlisted){check(1,line);continue}
    const inline=numbered(line)
    if(inline.length){
      for(const {n,body} of inline)check(n,body)
      continue
    }
    const m=/^\s*(?:[-*]\s+)?(?:#{1,5}\s*)?(?:\*\*)?[（(【[]?(\d{1,4}|[一二三四五六七八九十])[.)）．、:：】\]](?!\d)\s*(.+)$/u.exec(line)
    if(m)check(ordinal(m[1]),m[2])
  }
  return refs.map(({source,part},i)=>({source,part,n:i+1,found:seen.has(i+1)&&!conflicts.has(i+1),...conflicts.has(i+1)?{mismatch:conflicts.get(i+1)}:{}}))
}

// Rebuild titles from the admitted messages when checking an answer. Only
// source IDs and offsets are persisted in the outbox, never a second copy.
export function pointTitles(refs,inputs){
  const indexed=new Map()
  return refs?.map(({source,part})=>{
    const text=unpin(inputs.get(source))
    if(part>=0&&!indexed.has(source))indexed.set(source,lines(text))
    return {source,part,title:part<0?text:indexed.get(source)[part]}
  })
}

export function gapsInTurn(events,index,disputes=[]){
  const refs=pointTitles(events[index].data.source?.checkRefs,new Map(events.slice(0,index)
    .filter(e=>e.type==='user/message'&&e.data.source?.kind==='user')
    .map(e=>['u:'+e.data.id,e.data.content?.filter(b=>b.type==='text').map(b=>b.text).join('\n')])))
  if(!refs?.length)return []
  let text=''
  for(const e of events.slice(index+1)){
    if(e.type==='turn/end'||e.type==='turn/start'||e.type==='user/message'&&['user','agentteams-group-result'].includes(e.data.source?.kind))break
    if(e.type!=='assistant/message'||e.data.interrupted||e.data.message?.content?.some(b=>b.type==='tool-call'))continue
    const value=e.data.message?.content?.filter(b=>b.type==='text').map(b=>b.text).join('\n')
    if(value?.trim())text=value
  }
  const notice=events[index].data
  const gaps=(checkedPoints(refs,text,noticeMeasures(notice),notice.source?.unlisted)||[]).filter(p=>!p.found)
  for(const {n,mismatch} of gaps)if(mismatch)disputes.push({n,...mismatch})
  return gaps.map(p=>p.n)
}

export const activeQuestion=f=>f?.state==='started'&&f.kind==='repair'&&f.question
export function trackedPoints(prompt,answer,byKey){
  if(!answer?.summaryCheck||answer.edited||answer.deleted)return []
  const titles=pointTitles(answer.summaryCheck,new Map(answer.summaryCheck.map(({source})=>[source,byKey.get(source)?.text])))
  return answer.summaryCheck.flatMap(({source,n,found,mismatch},i)=>{
    const message=byKey.get(source)
    if(!message?.mine||message.deleted||message.edited||source!==prompt.key&&
      (message.followup?.anchor!==prompt.key||message.followup.state!=='pending'&&!activeQuestion(message.followup)))return []
    return [{source,n,found,...mismatch?{mismatch}:{},title:titles[i].title||'查看追加资料'}]
  })
}
