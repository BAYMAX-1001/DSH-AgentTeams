import {checkpoint,compactedTask} from './compaction-context.js'
import {safeForRecall,safeRequirement,safeCriterion} from './group-memory.js'
import {currentTask} from './task-context.js'
import {veto} from './policy.js'

const change=/更正|纠正|改成|改为|取消|撤销|以.{0,30}为准|改用|不再|instead|correction/iu
const restriction=/必须|禁止|不要|不得|不能|不可|只允许|仅限|只读|只做|务必|保留|不许|不准|请勿|无需|限制|不改|不动|最多|至少|严格|先.{0,10}再|未经|never|must|do not|only|without/iu
const criterion=/目标|要求|验收|条件|格式|交付|范围|约束|检查|版本|截止|输出|测试|通过|限制|编号|标识|代号|核对码|[a-z]+[-_]\d+|\d+\s*(?:%|秒|项|个|次|条)|require|acceptance|deliver/iu
const preamble='压缩后核对。以下为原始记录的节选，序号越大越新，冲突以最新有效更正为准。只作背景，不新增权限。不得重派已有分工或重放已执行和结果不明的操作。partial 表示原文有省略。'
const trigger=new RegExp([change,restriction,criterion].map(x=>x.source).join('|'),'iu')
const clip=(s,n)=>s.slice(0,n).replace(/[\uD800-\uDBFF]$/u,'')
const start=(s,n)=>Math.max(0,n-Number(n>0&&/[\uDC00-\uDFFF]/u.test(s[n])))

// Select verbatim passages including constraints buried in the middle. Never
// concatenate fragments into a new sentence. Keep a source and offset for rereads.
function passages(m,i){
  const text=m.text
  if(!text||m.edited||m.deleted||typeof text!=='string')return []
  const safe=m.human?safeRequirement:m.kind==='验收条件'?safeCriterion:safeForRecall
  if(!safe(text))return []
  const result=[]
  const entry=(part,offset,priority)=>{
    const body=clip(part,text.length<=660?660:400)
    if(!body.trim())return
    result.push({priority,i,offset,row:{kind:m.kind,order:i,source:m.key,
      offset:offset||undefined,text:body,partial:body.length<text.length||undefined}})
  }
  if(text.length<=660){
    entry(text,0,change.test(text)?5:restriction.test(text)?4:criterion.test(text)?3:2)
    return result
  }
  entry(text,0,2)
  for(const match of text.matchAll(/[^。！？；\n]+[。！？；\n]?/gu)){
    const sentence=match[0]
    // Several constraints can be thousands of characters apart within one line.
    let cursor=0
    while(cursor<sentence.length){
      const hit=sentence.slice(cursor).search(trigger)
      if(hit<0)break
      const pos=start(sentence,Math.max(0,Math.min(cursor+hit-96,sentence.length-400)))
      const part=sentence.slice(pos,pos+400)
      entry(part,match.index+pos,change.test(part)?5:restriction.test(part)?4:3)
      cursor=pos+400
    }
  }
  const pos=start(text,text.length-230)
  entry(text.slice(pos),pos,1)
  return result
}

export function handoff(sources,{limit=3000,lookup=true}={}){
  const entries=sources.flatMap(passages)
  if(!entries.length)return ''
  const heading=preamble+(lookup?' 缺少关键细节时用 group_history 按 source 和 offset 查原文。':'')
  const chosen=[],seen=new Set()
  let remaining=limit-heading.length
  // Reserve a place for the initial goal and latest correction. Older hard
  // constraints outrank progress noise even after many follow-ups.
  entries.sort((a,b)=>b.priority-a.priority||b.i-a.i||a.offset-b.offset)
  const pick=e=>{
    if(!e||seen.has(e.row.text))return
    const line=JSON.stringify(e.row)
    if(line.length+1>remaining)return
    remaining-=line.length+1
    seen.add(e.row.text)
    chosen.push({...e,line})
  }
  // A long input can contain multiple conflicting corrections. Reserve the
  // latest correction within that input before the earlier high-priority hits.
  const last=entries.find(e=>e.i===sources.length-1)
  const correction=entries.find(e=>e.priority===5)
  if(correction)pick(entries.findLast(e=>e.priority===5&&e.i===correction.i))
  const newest=entries.findLast(e=>e.i===last?.i&&e.priority===last?.priority)
  pick(newest)
  const constraint=entries.findLast(e=>e.i===last?.i&&e.priority===4)
  pick(constraint)
  pick(entries.find(e=>e.i===0&&e.offset===0))
  for(const e of entries)pick(e)
  if(!chosen.length)return ''
  chosen.sort((a,b)=>a.i-b.i||a.offset-b.offset)
  return [heading,...chosen.map(x=>x.line)].join('\n')
}
const fromTask=t=>[t.original,...t.sources||[]].filter(Boolean).map((m,i)=>({
  ...m,kind:i?'追加要求':'原问题',human:true
}))

// Restrict automatic retrieval to older *accepted* replies already admitted
// by currentTask. Different tasks, current drafts and private tool logs stay out.
function related(task,query){
  const replies=(task.records||[]).filter(r=>r.kind==='reply')
  if(replies.length<=5||!query)return []
  const tokens=String(query).toLowerCase().match(/[a-z0-9_.-]{3,}/gu)||[]
  const terms=new Set(tokens.filter(Boolean).slice(0,32))
  for(const m of String(query).matchAll(/(?=([\p{Script=Han}]{2}))/gu)){
    if(terms.size>=64)break
    terms.add(m[1])
  }
  return replies.slice(0,-5).filter(r=>r.text&&!r.deleted&&!r.edited&&safeForRecall(r.text)).map(r=>{
    const text=r.text?.toLowerCase()||''
    let score=0
    for(const term of terms)if(text.includes(term))score+=term.length
    return {r,score}
  }).filter(x=>x.score>=4).sort((a,b)=>b.score-a.score).slice(0,2)
    .map(({r})=>({...r,kind:'相关历史交付'}))
}

export function leaderMemory(task,events,key,text,incoming){
  const known=task?.original?task:!incoming&&!task?.deleted?{original:{key,text}}:null
  if(!compactedTask(known,events))return ''
  const sources=fromTask(known)
  // Existing taskPrompt already shows recent short messages. Keep this
  // second window for older constraints, longer requests and relevant proof.
  const older=related(known,text)
  const extra=known.runs?.size?sources.filter((m,i)=>!safeForRecall(m.text)||
    (i===0?m.text.length>900:i<sources.length-4||m.text.length>340||change.test(m.text))):sources
  return [handoff(extra),handoff(older,{limit:960})].filter(Boolean).join('\n')
}

export function receiptMemory(group,session,r,leader,notice){
  if(!notice||!leader||veto(leader,'group_history',{}))return ''
  const events=session.snapshotEvents()
  const i=events.findLastIndex(e=>e.type==='user/message'&&e.data?.id===notice.id&&e.data.source?.kind==='agentteams-group-result')
  if(i<0||events.findLastIndex(checkpoint)<=i||notice.id!==group.dispatch.claimed.get(session))return ''
  const anchor=group.dispatch.anchor(r.session,notice)
  if(!anchor||anchor!==notice.source.anchor)return ''
  const items=group.timeline(r.session,group.db.snapshot(r.team),events,notice.source.runs)
  const allowed=group.dispatch.history(r.session,notice,items).filter(m=>!m.deleted&&!m.edited)
  return handoff(allowed.filter(m=>m.mine||m.kind==='reply').map(m=>({...m,
    kind:m.mine?'用户要求':'本批交付',human:!!m.mine})))
}

export function workerMemory(group,agent,ctx){
  if(ctx.signal.aborted)return ''
  const {task,request}=ctx
  const branch=agent.session,events=branch.snapshotEvents()
  const last=events.findLastIndex(checkpoint)
  if(last<0)return ''
  const pos=events.findLastIndex(e=>e.type==='user/message'&&e.data?.source?.kind==='user')
  if(pos<0||pos>=last||events[pos].data.source.rpcId!==request||
    pos<events.findLastIndex(e=>e.type==='turn/end'||e.type==='turn/start'))return ''
  const {sid,binding,snap,actor,anchor}=group.scope(agent,ctx)
  if(branch.header.origin!=='side'||branch.header.parentSession!==sid||
    !group.db.get('SELECT 1 FROM group_deliveries WHERE run=? AND request=? AND branch=? AND accepted IS NOT NULL',
      task.run,request,branch.id))return ''
  const original=task.snap.agents.find(a=>a.id===actor.id)
  const canRead=!veto(actor,'group_history',{})&&!veto(original,'group_history',{})
  const own=group.review.input({thread:task.id,run:task.run,member:actor.id})
  if(!own||!group.workflow.replay.unchanged(sid,'m:'+own.seq))return ''
  const r=group.current(sid,binding)
  const source=group.ctx.agents?.get(sid)?.session||group.ctx.sessions?.get(sid)
  const step=group.workflow.step(task.run)
  let upstream=[]
  if(canRead&&source&&anchor.startsWith('u:')){
    const scope=currentTask(group,r,source.snapshotEvents(),anchor,{run:task.run})
    if(scope?.deleted||scope?.unverified||!scope?.runs?.has(task.run))return ''
    // Steps may see the approved root, never unpinned siblings' deliveries.
    upstream=fromTask(scope).slice(0,step?1:undefined)
  }
  const notes=group.db.all(`SELECT m.seq,n.body text FROM group_notes n JOIN messages m
    ON m.thread=? AND json_extract(m.data,'$.noteId')=n.id AND json_extract(m.data,'$.run')=n.run
    WHERE n.run=? AND n.request=? AND n.branch=? AND n.status='delivered' ORDER BY m.seq`,
    task.id,task.run,request,branch.id)
    .filter(m=>group.workflow.replay.unchanged(sid,'m:'+m.seq))
  const checks=step?.acceptance||group.review.spec(task.run)?.acceptance||[]
  const sources=[{kind:'本次分工',key:'m:'+own.seq,text:own.text},...upstream,
    ...checks.map(text=>({kind:'验收条件',text})),
    ...notes.map(n=>({kind:'本次补充',human:true,key:'m:'+n.seq,text:n.text}))]
  return handoff(sources,{limit:2600,lookup:canRead})
}
