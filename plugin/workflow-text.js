import {textOf,digestOf,requestOf} from './group-followups.js'
import {userSpeech} from './user-instruction.js'

// The public timeline renders files inline. Keep the original text and
// attachment identity separate, even in the text-only timeline projection.
// Nothing extra is serialized to the client or copied into a change note.
const originals=new WeakMap()
export function bindStepText(item,m){
  const media=m.content.some(b=>b.type==='image'||b.type==='file')
  if(media||m.source?.rpcId?.startsWith?.('leader-'))
    originals.set(item,{text:textOf(m),request:requestOf(m),mediaDigest:media?digestOf(m):undefined})
  return item
}
export const stepSource=item=>originals.get(item)||item

// Keep quoted column names in the original sentence, but never look inside
// a quote for an action, a question or a clause separator.
const quoted=/`[^`]*`|“[^”]*”|「[^」]*」|『[^』]*』|‘[^’]*’|"[^"]*"|'[^']*'/gu
const switchTopic=/(?:另(?:外)?一?(?:个|件|项)|^(?:其他|别的)|(?<!更)新的?)(?:项目|任务|需求|问题|话题)|换(?:个|一个)话题|^(?:对了|还有(?:一?个|一?件)事|题外话|顺便问|另外问)(?:下|一下|儿|$|[：:])/u
// A separate request can be answered alongside a pause. Never use the
// extracted text to authorize work, resume, or approve a phase transition.
export function separateStepRequest(text){
  const {clauses,split}=stepClauses(text)
  return split<0?'':clauses.slice(split).map(c=>c.raw).join('，')
}
export function stepClauses(text){
  const spans=[]
  const speech=userSpeech(text,spans)
  const masked=speech.replace(quoted,s=>'□'.repeat(s.length))
  const clauses=[]
  let line=0
  for(const match of masked.matchAll(/[^，,。；;！!？?\n]+[？?]?/gu)){
    const plain=match[0].trim().replace(/□+/gu,'□')
    const raw=speech.slice(match.index,match.index+match[0].length).trim()
    if(!plain)continue
    while(spans[line+1]&&spans[line+1].offset<=match.index)line++
    const start=spans[line].start+match.index-spans[line].offset+match[0].length-match[0].trimStart().length
    clauses.push({plain,raw,start,end:start+raw.length,continuation:/[，,]/u.test(masked[match.index-1])})
  }
  return {speech,clauses,split:clauses.findIndex(c=>switchTopic.test(c.plain))}
}

// Keep only offsets into the digest-bound public message. This fixes the
// selected clauses at registration, including when parsing rules later change.
export function excerpts(text,parts,request=text){
  const offset=text.length-request.length
  if(!parts.length||!text.endsWith(request))return
  const items=[]
  for(const part of parts){
    const start=part.start+offset,end=part.end+offset
    if(text.slice(start,end)!==part.raw)return
    // Keep a restriction and its field as one addressable item. Never
    // bridge a quote, a control clause or any other unselected text.
    const last=items.at(-1)
    if(part.attached&&last&&/^[，,。；;！!\s]+$/u.test(text.slice(last[1],start)))last[1]=end
    else items.push([start,end])
  }
  const slices=[]
  for(const [start,end] of items){
    const last=slices.at(-1)
    if(last&&/^[，,。；;！! \t]+$/u.test(text.slice(last[1],start)))last[1]=end
    else slices.push([start,end])
  }
  // Retain sentence punctuation only when it belongs to the last excerpt.
  const last=slices.at(-1)
  if(/^[。！!][ \t]*$/u.test(text.slice(last[1])))last[1]++
  return {note:excerptText(text,slices),slices,items,parts:items.map(([a,b])=>text.slice(a,b))}
}
export const excerptText=(text,slices)=>slices?slices.map(([a,b])=>text.slice(a,b)).join('\n'):text
