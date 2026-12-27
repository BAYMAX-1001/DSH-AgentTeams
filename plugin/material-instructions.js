import {userSpeech} from './user-instruction.js'
import {fingerprint} from './workspace-knowledge.js'
import {need} from './notice.js'

export const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/gu,'')
export const instruction=/(?:必读|先看|查看|请看|查阅|阅读|读完|读取|先读|请读|通读|看完|对照|比对|核对|根据|依据|基于|按照|按|参照|参考|用到|读|\b(?:read|consult|based on|compare)\b)/iu
const denied=/(?:不用|不要|无需|不必|禁止|不许|不能|请勿|别(?=先|读|看|查|改|用|动|修|按|让|参考)|不需要|仅供参考|可选|可参考|不读|不看|不参考|do not|don't)/iu
const quoted=/《[^》]*》|“[^”]*”|「[^」]*」|『[^』]*』|‘[^’]*’|"[^"\n]*"|'[^'\n]*'|\x60[^\x60\n]*\x60/gu
const unresolved='请负责人明确必读资料对应的成员和分工，按用户点名安排，勿改派。'

// Match a subject at a clause boundary, not inside a document title or an
// unrelated sentence. Store team IDs so renaming a member cannot redirect it.
function subject(value,roster){
  let rest=normalize(value).replace(/^(?:另外|同时|然后|另外请|再|并|先)?(?:请|交给|让|由|安排|麻烦)?(?:让|由)?/u,'')
  const ids=[]
  while(rest){
    const name=rest.replace(/^@/u,'')
    const member=roster.find(m=>name.startsWith(m.name))
    if(!member)return rest.startsWith('@')||/^(?:请让|请|由|让|交给|安排)(?!先|你|直接|阅读|查阅|查看|核对|参考|按)[\p{L}\p{N}_-]{1,24}(?:先看|先读|阅读|查阅|读取)/u.test(normalize(value))?{unknown:true}:{}
    rest=name.slice(member.name.length)
    ids.push(member.id)
    if(!/^(?:和|与|及|、|以及|@)/u.test(rest))break
    rest=rest.replace(/^(?:和|与|及|、|以及)/u,'')
  }
  if(ids.length&&/^(?:$|[:：]|负责|请|先|再|来|需要|必须|都|一起|分别|核|读|阅|看|查|按|对|参|基于|根据|依据|比对|通读|必读|处理|检查|排查|整理|确认|验证|完成|read\b)/iu.test(rest))
    return {owners:ids}
  return {}
}

export function directives(text,agents){
  const roster=agents.map(a=>({id:a.id,name:normalize(a.name)})).filter(m=>m.name).sort((a,b)=>b.name.length-a.name.length)
  const body=userSpeech(text.split(/\n\n(?:接力|交给负责人|回复|转发) · /u)[0])
  const result=[]
  for(const sentence of body.split(/[。！？；;\n]/u)){
    let who={},last
    for(const part of sentence.split(/[，,]/u)){
      // Quoted file names remain searchable, but quoted actions and
      // prohibitions are data. Mask them before looking for an instruction.
      const action=part.replace(quoted,x=>'#'.repeat(x.length))
      const next=subject(action,roster)
      if(next.owners||next.unknown){who=next;last=undefined}
      const verb=action.search(instruction),neg=action.search(denied)
      if(/(?:说过|有人说|(?:转述|示例|引用|日志)[:：])/u.test(action)){
        last=undefined
        continue
      }
      if(neg>=0&&(verb<0||neg<verb)){
        if(verb>=0)result.push({suppress:true,text:normalize(part),scope:''})
        last=undefined
        continue
      }
      if(verb<0&&!last)continue
      const positive=neg<0?part:part.slice(0,neg)
      if(verb>=0){
        if(last&&/^(?:再|然后|并)?核对/u.test(action.trim()))last.scope+=normalize(positive)
        last={...who,text:'',scope:''}
        result.push(last)
      }
      last.text+=normalize(positive)
      last.scope+=normalize(positive)
      if(neg>=0)last=undefined
    }
  }
  return result
}

// Retain a small set of hashed topic pairs only. A generic action ("核对")
// or the order in which jobs happen to be submitted cannot select a reader.
export function topics(text){
  const terms=new Set()
  for(const word of text.replace(/核对|阅读|读取|先读|先看|对照|检查|根据|依据|必读|参考|请先|然后/gu,' ').match(/[\p{L}\p{N}]+/gu)||[]){
    for(let i=0;i+1<word.length&&terms.size<64;i++)terms.add(fingerprint(word.slice(i,i+2)).slice(0,16))
    if(terms.size===64)break
  }
  return [...terms]
}

const names=(text,pin)=>{
  for(let n=0;n+pin.length<=text.length;n++)if(fingerprint(text.slice(n,n+pin.length))===pin.title)return true
  return false
}

export function relevant(pins,tasks){
  const plans=tasks.map(t=>({member:t.member?.id||t.member,root:!t.after?.length,
    duty:normalize(t.duty||t.task||t.text||''),criteria:normalize((t.acceptance||t.spec?.acceptance||[]).join(' ')),pins:[]}))
  for(const pin of pins){
    if(pin.suppress)continue
    need(!pin.unknown,unresolved)
    for(const owner of pin.owners||[null]){
      let matches=plans.filter(p=>!owner||p.member===owner)
      for(const match of [p=>names(p.duty,pin),p=>names(p.criteria,pin),
        p=>pin.topics?.length&&topics(p.duty).some(x=>pin.topics.includes(x)),p=>p.root]){
        if(matches.length<=1)break
        const subset=matches.filter(match)
        if(subset.length)matches=subset
      }
      need(matches.length===1,unresolved)
      matches[0].pins.push(pin)
    }
  }
  return plans.map(p=>p.pins)
}
