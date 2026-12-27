import {userSpeech} from './user-instruction.js'
import {fingerprint} from './workspace-knowledge.js'
import {need} from './notice.js'

export const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/gu,'')
export const instruction=/(?:必读|先看|查看|请看|要看|必看|看一下|负责看|应看|都看|也看|须看|看(?=《|#|[，,。；;]|$)|查阅|阅读|读完|读取|先读|请读|通读|看完|对照|比对|对比|比较|核对|根据|依据|基于|按照|按|参照|参考|用到|读|\b(?:read|consult|based on|compare)\b)/iu
const denied=/(?:不用|不要|无需|不必|禁止|不许|不能|请勿|(?<!分)别(?=先|读|看|查|改|用|动|修|按|让|参考|对比|对照)|不需要|仅供参考|可选|可参考|不读|不看|不参考|do not|don't)/iu
const quoted=/《[^》]*》|“[^”]*”|「[^」]*」|『[^』]*』|‘[^’]*’|"[^"\n]*"|'[^'\n]*'|\x60[^\x60\n]*\x60/gu
const unresolved='请负责人明确必读资料对应的成员和分工，按用户点名安排，勿改派。'

// Match a subject at a clause boundary, not inside a document title or an
// unrelated sentence. Store team IDs so renaming a member cannot redirect it.
function subject(value,roster){
  let rest=normalize(value).replace(/^(?:另外|同时|然后|另外请|再|并|先)?(?:请|交给|交由|给|让|由|安排|麻烦)?(?:先)?(?:让|由|安排)?/u,'')
  const ids=[]
  while(rest){
    const name=rest.replace(/^@/u,'')
    const member=roster.find(m=>name.startsWith(m.name))
    if(!member)return ids.length||rest.startsWith('@')||/^(?:请让|请|由|让|交给|安排)(?!先|你|直接|阅读|查阅|查看|核对|参考|按)[\p{L}\p{N}_-]{1,24}(?:先看|先读|阅读|查阅|读取)/u.test(normalize(value))?{unknown:true}:{}
    if(roster.some(m=>m.id!==member.id&&member.name===m.name))return {unknown:true}
    rest=name.slice(member.name.length)
    ids.push(member.id)
    if(!/^(?:和|与|及|、|以及|@)/u.test(rest))break
    rest=rest.replace(/^(?:和|与|及|、|以及)/u,'')
  }
  if(ids.length&&/^(?:$|[:：]|负责|请|先|再|来|需|要|应|也|还|另|额外|补充|追加|只|仅|必须|都|均|一起|共同|两人|两位|分别|核|读|阅|看|查|按|对|参|基于|根据|依据|比对|比较|通读|必读|处理|检查|排查|整理|确认|验证|完成|read\b)/iu.test(rest))
    return {owners:ids}
  return {}
}

// Split outside quotes only. A leading document can be separated from
// its reader by a comma, as in “《设计》，由乙阅读”. Never take a name
// from a document title, a quoted example or an unrelated preceding task.
function parts(sentence){
  const masked=sentence.replace(quoted,x=>'#'.repeat(x.length))
    .replace(/、(?=\s*#)/gu,(separator,offset,s)=>{
      const previous=s.slice(Math.max(s.lastIndexOf('，',offset),s.lastIndexOf(',',offset))+1,offset)
      return previous.includes('#')&&instruction.test(previous)?'，':separator
    })
  const pairs=[]
  for(const m of masked.matchAll(/[^，,]+/gu)){
    const part=sentence.slice(m.index,m.index+m[0].length),action=m[0]
    const prior=pairs.at(-1)
    if(prior&&/#\s*$/u.test(prior.action)&&!instruction.test(prior.action)&&
      !denied.test(prior.action)&&instruction.test(action)&&!action.includes('#')){
      prior.part+='，'+part
      prior.action+='，'+action
    }else pairs.push({part,action})
  }
  return pairs
}

const audience=/(两|二|三|四|五|六|七|八|九|十|[1-9]\d?)个?(?:人|位(?:成员)?|名成员)(?=都|共同|一起|均|分别)|(?:大家|所有人|全体成员|所有成员|每个成员|每个人|全员)(?=都|必须|要|先|一起|共同|均|阅读|必读|看|读)/u
function readers(action,roster){
  const text=normalize(action)
  const after=text.slice(text.lastIndexOf('#')+1)
  const tail=after.replace(/^[，,:：]+/u,'')
  const namedAfter=!text.includes('#')&&/^.{2,100}?((?:请|交给|交由|由|让|给)@?[\p{L}\p{N}@、_-]{1,48}(?:读|看|查阅|参考).*)$/u.exec(text)
  // In “两人都要读《旧版》做对照” the trailing purpose has no reader.
  const suffix=tail!==text&&tail&&instruction.test(tail)&&!instruction.test(text.split('#',1)[0])||!!namedAfter
  const focus=(namedAfter?.[1]||(suffix?tail:text)).replace(/^(?:分别|只(?:有|让|需要)|仅(?:限|让|需)?|指定|这份资料请|这个文档请)/u,'')
  if(/^(?:请|由|交给|交由|让)?(?:前者|后者)/u.test(focus))return {unknown:true}
  const many=audience.exec(focus)
  const named=subject(focus,roster)
  if(named.unknown)return named
  if(many){
    const count=many[1]?(Number(many[1])||'零一二三四五六七八九十'.indexOf(many[1].replace('两','二'))):'all'
    if(named.owners)return count==='all'||new Set(named.owners).size===count?named:{unknown:true}
    return {count}
  }
  if(named.owners)return named
  if(/(?:的(?:人|成员|同事|智能体)|负责人)(?:都|必须|要|先|负责|需|请)/u.test(focus))return {byDuty:true}
  if(suffix){
    // A marker naming an unknown reader must not inherit the preceding one.
    if(/^(?:@|(?:请|由|交给|交由|给|安排|让)(?!先|阅读|查阅|读取|查看|核对|参考|按|看|读))/u.test(focus))return {unknown:true}
    if(/^[\p{L}\p{N}_-]{1,16}(?:先读|先看|负责读|负责看|需要看|应读)/u.test(focus)&&
      !/^(?:必须|务必|需要|要求|你|请|都|先)/u.test(focus))return {unknown:true}
    return subject(text,roster)
  }
  if(/^(?:请|由|交给|交由|让|安排)?@?[\p{L}\p{N}_-]{1,12}(?:先读|先看|先阅读|通读|阅读|负责读|负责看|需要看|(?:另|还|额外)(?:需|要)?(?:对照|对比|看|读))(?=#|《)/u.test(focus)&&
    !/^(?:必须|务必|需要|要求|你|请先|先|都|请阅读|请通读|同时|然后|再|建议|请务必|请直接|请查看|只需|请大家|共同|一起|并|还|另|额外)/u.test(focus))return {unknown:true}
  return {}
}

export function directives(text,agents){
  const roster=agents.map(a=>({id:a.id,name:normalize(a.name)})).filter(m=>m.name).sort((a,b)=>b.name.length-a.name.length)
  const body=userSpeech(text.split(/\n\n(?:接力|交给负责人|回复|转发) · /u)[0])
  const result=[]
  for(const sentence of body.split(/[。！？；;\n]/u)){
    let who={},last
    const mentioned=new Set()
    for(const {part,action} of parts(sentence)){
      // Quoted file names remain searchable, but quoted actions and
      // prohibitions are data. Mask them before looking for an instruction.
      const assigned=last&&/^(?:这件事|这项工作|这项任务|此事|本项)(?:请)?(?:交给|由|安排)(.+)$/u.exec(normalize(action))
      if(assigned){
        const target=subject(assigned[1],roster)
        if(!target.owners||last.owners&&last.owners.join()!==target.owners.join())last.unknown=true
        else Object.assign(last,target)
        last=undefined
        continue
      }
      const next=readers(action,roster)
      if(!next.owners&&!next.unknown&&!next.count&&/^(?:并|再|然后)?(?:一起|共同)/u.test(action.trim())&&mentioned.size>1)
        next.owners=[...mentioned]
      if(next.owners)for(const id of next.owners)mentioned.add(id)
      if(next.owners||next.unknown||next.count||next.byDuty){
        // “甲和乙负责…，两人都要读” refers to those exact people.
        if(next.count&&next.count!=='all'&&mentioned.size>1){
          if(next.count!==mentioned.size)next.unknown=true
          else {next.owners=[...mentioned];delete next.count}
        }
        who=next;last=undefined
      }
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
        last={...who,text:'',scope:'',separate:action.slice(0,verb).includes('分别')}
        result.push(last)
      }
      last.text+=normalize(positive)
      last.scope+=normalize(positive.replace(quoted,' '))
      if(neg>=0)last=undefined
    }
  }
  // Keep each explicit title intact, even when it contains separators. Zip
  // by the user's wording alone, before any catalogue or dispatch ordering.
  return result.flatMap(row=>{
    if(!row.separate)return row
    const names=Array.from(row.text.matchAll(quoted),m=>m[0])
    const docs=names.length?names:row.text.slice(row.text.indexOf('分别')+2).split(/(?:和|与|以及|及|、)/u)
    if(!row.owners||row.owners.length<2||new Set(row.owners).size!==docs.length||row.owners.length!==docs.length)
      return {...row,unknown:true}
    return docs.map((text,i)=>({...row,text,owners:[row.owners[i]]}))
  })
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
    const available=[...new Set(plans.map(p=>p.member))]
    if(pin.count){
      need(available.every(Boolean)&&available.length&&(pin.count==='all'||pin.count===available.length),unresolved)
      need(!pin.owners||pin.owners.every(id=>available.includes(id)),unresolved)
    }
    for(const owner of pin.count?available:pin.owners||[null]){
      let matches=plans.filter(p=>!owner||p.member===owner)
      if(pin.byDuty&&!owner){
        matches=matches.filter(p=>topics(p.duty).some(x=>pin.topics.includes(x)))
        need(matches.length===1,unresolved)
      }
      for(const match of [p=>names(p.duty,pin),p=>names(p.criteria,pin),
        p=>pin.topics?.length&&topics(p.duty).some(x=>pin.topics.includes(x)),p=>p.root]){
        if(matches.length<=1)break
        const subset=matches.filter(match)
        if(subset.length)matches=subset
      }
      need(matches.length===1,unresolved)
      matches[0].pins.push(owner?{...pin,owners:[owner]}:pin)
    }
  }
  return plans.map(p=>p.pins)
}
