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
const switchTopic=/(?:另(?:外)?一?(?:个|件|项)|^(?:其他|别的)|(?<!更)新的?)(?:项目|任务|需求|问题|话题)|换(?:个|一个)话题/u
// A separate request can be answered alongside a pause. Never use the
// extracted text to authorize work, resume, or approve a phase transition.
export function separateStepRequest(text){
  const {clauses,split}=stepClauses(text)
  return split<0?'':clauses.slice(split).map(c=>c.raw).join('，')
}
export function stepClauses(text){
  const speech=userSpeech(text)
  const masked=speech.replace(quoted,s=>'□'.repeat(s.length))
  const clauses=[]
  for(const match of masked.matchAll(/[^，,。；;！!？?\n]+[？?]?/gu)){
    const plain=match[0].trim().replace(/□+/gu,'□')
    const raw=speech.slice(match.index,match.index+match[0].length).trim()
    if(plain)clauses.push({plain,raw,continuation:/[，,]/u.test(masked[match.index-1])})
  }
  return {speech,clauses,split:clauses.findIndex(c=>switchTopic.test(c.plain))}
}

// Keep only offsets into the digest-bound public message. This fixes the
// selected clauses at registration, including when parsing rules later change.
export function excerpts(text,parts){
  let cursor=0
  const slices=parts.map(part=>{
    const start=text.indexOf(part,cursor)
    cursor=start+part.length
    return [start,cursor]
  })
  if(!slices.length||slices.some(([start])=>start<0))return
  return {note:parts.join('\n'),slices}
}
export const excerptText=(text,slices)=>slices?slices.map(([a,b])=>text.slice(a,b)).join('\n'):text
