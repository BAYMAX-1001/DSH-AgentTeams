import {posix} from 'node:path'

// Scheduling accepts broad scopes. Delivery requires a direct instruction
// naming concrete files. The other member's duties, historical examples,
// optional edits, inputs to a comparison and private outputs do not qualify.
const optional=/可选|可酌情|按需|如有(?:必要|需要)|必要时|如果|若需|视情况|需要时|酌情|尽量|例如|示例|比如|参考|无需|不用|不要|不得|禁止|请勿|不必|不需要|只读|仅检查|仅核对|建议|考虑|方案|如何|是否|[？?]|\b(?:optional(?:ly)?|if|unless|may|can|example|read[- ]only|do not|don't|never|review|inspect)\b/iu
const alternative=/(?:或者?|任选|二选一|至少一个|\bor\b)/iu
const imperative=/必改(?:文件)?|修改|修复|更改|改写|更新|替换|重写|编辑|写入|新增|创建|新建|补齐|改为|改成|调整|\b(?:change|edit|modify|update|write|rewrite|patch|fix|create|add|replace)\b/iu
const force=/必改|必须|务必|须要?|需要|均要|都要|缺一不可|同时|分别|逐一|全部|所有|\b(?:must|required|both|each|all)\b/iu
const joiner=/^(?:、|[,，](?:[ \t]*and\b)?|以及|及|与|和|并且?|同时|然后|随后|再|&|\+|and\b|then\b)\s*/iu
const nextAction=new RegExp('(?:并且?|以及|同时|和|与|再|然后|随后|\\band\\b|\\bthen\\b)\\s*'+
  '(?:(?:同步|一并|继续|同时|还要|务必|必须|再|请|then\\b)\\s*){0,3}(?:'+imperative.source+')','iu')
const note=/^[（(]([^()（）\n]*)[)）]/u
const qualified=/^(?:可选|选改|按需|酌情|必要时|如有(?:必要|需要)|不改|只读|(?:仅|只)(?:供|作|用于|需)?(?:参考|对照|比对|检查|核对|查看|示例|复核|分析)|供参考|optional(?:ly)?\b|read[- ]only\b|for reference\b)/iu
const restricted=/^(?:(?:请)?(?:不要|不得|禁止|勿|不能|无[须需]|不用|不必|不需要)(?:修改|更新|编辑|改动?|动)?\s*(?:本文件|此文件|该文件)?|(?:do not|don't|never) (?:modify|change|edit|update)(?: this file)?)$/iu
const qualifier=value=>qualified.test(value)||restricted.test(value)||/^(?:参考|示例|建议|例如)$/u.test(value)
const allOptional=/(?:均|都|全部|两者)(?:为|是)?(?:可选|按需|无需|只读|仅供参考|不必|不用|不要|不得)/u
const label=/^\s*(?:(?:如下|这些|以下|下列|这|(?:[一二两三四五六七八九十\d]+个)?文件|名为|同时|分别|所有|全部|两份|仓库中的?|指定的?|the\b|both\b|all\b|following\b|files?\b|[:：])\s*)*/iu
const pathToken=/^(?:[\x60"“‘']([^\x60"”’'\r\n]{1,300})[\x60"”’']|([\p{L}\p{N}_.@/\\-]{1,295}?\.[a-z][a-z\d]{0,15})(?=$|以及|然后|随后|[\s，,、。；;:：和及与的中里均都改需须必同并或仅可按只再但不（(+)）&]|[.](?:\s|$)))/iu
const unsafe=/(?:^|\/)(?:\.git|\.dsh|\.ssh|\.env(?:\.[^/]*)?|\.npmrc|\.netrc)(?:\/|$)/iu
function list(value){
  let rest=value.replace(label,'')
  const paths=new Set()
  for(let i=0;rest&&i<64;i++){
    const m=pathToken.exec(rest)
    if(!m)break
    const raw=(m[1]||m[2]).replaceAll('\\','/')
    const path=posix.normalize(raw)
    rest=rest.slice(m[0].length).trimStart()
    // A description belongs to the preceding filename. "参考旧版本" tells
    // the writer how to edit it, whereas "仅供参考" exempts that target.
    let skip=false
    for(let part;(part=note.exec(rest));){
      if(part[1].split(/[，,。；;]/u).some(s=>qualifier(s.trim())))skip=true
      rest=rest.slice(part[0].length).trimStart()
    }
    if(skip||qualifier(rest))paths.delete(path)
    else if(!/^[/~]|[<>:"|?*\x00-\x1f]/.test(raw)&&!/^(?:\.\.?(?:\/|$)|deliverables\/|artifacts\/)/iu.test(path)&&
       !unsafe.test(path)&&/\.[a-z][a-z\d]{0,15}$/iu.test(path))paths.add(path)
    // A second action may follow an explanation of the first file. Do not
    // scan through a list of bare paths or treat examples as instructions.
    const link=joiner.exec(rest)
    const next=nextAction.exec(rest)
    if(next&&(next.index===0||!link&&!optional.test(rest.slice(0,next.index))&&!pathToken.test(rest))){
      rest=rest.slice(next.index+next[0].length).replace(label,'')
      continue
    }
    if(link)rest=rest.slice(link[0].length)
    if(/^(?:或|任选|二选一|or\b)/iu.test(rest))return []
    if(qualified.test(rest)||/^(?:但|参考|例如|不|禁止|请勿|若需|如果|无需|建议|检查|核对|查看)/u.test(rest))break
    if(link)rest=rest.replace(label,'')
  }
  return [...paths]
}
const bullet=/^\s*(?:[-*+•]\s+(?:\[[ xX]\]\s*)?|(?:\d{1,3}|[一二三四五六七八九十]+)[.、)）]\s*|[（(]\d{1,3}[）)]\s*)/u
function instruction(clause){
  const action=imperative.exec(clause)
  if(!action||alternative.test(clause)||allOptional.test(clause)||/^[“「『]|[？?]/u.test(clause))return
  const before=clause.slice(0,action.index)
  if(optional.test(before)||/(?:仅|只)(?:核对|分析|检查|评审|复核)|不允许|严禁|无须|不准|不能|不可|(?:不|(?<!分)别|勿)(?:直接)?\s*$/u.test(before))return
  if(/(?:只是|仅是|只是个|仅为)(?:建议|示例|假设|方案)|是否(?:需要|必要)\s*$/u.test(clause))return
  if(/^(?:检查|核对|复核|查看|分析|评审|阅读)/u.test(before)&&!/(?:再|并|然后|后)$/u.test(before.trim()))return
  return {before,after:clause.slice(action.index+action[0].length)}
}
// Keep punctuation inside a path or note attached to that item. Only a
// filename can continue a comma-separated list without another action.
function* clauses(clean){
  const token=/[\x60"“‘'][^\x60"”’'\r\n]{1,300}[\x60"”’']|[（(][^()（）\r\n]*[)）]|([。；;\n，,])/gu
  let start=0
  for(const m of clean.matchAll(token)){
    if(!m[1])continue
    const end=m.index+1
    if(/^[，,]$/u.test(m[1])){
      const path=pathToken.exec(clean.slice(end).trimStart().replace(/^and\s+/iu,''))
      if(path&&(path[1]||!imperative.test(path[2])))continue
    }
    yield clean.slice(start,m.index)
    start=end
  }
  yield clean.slice(start)
}
// Only a direct imperative can introduce a list. Keep each item's own
// optional/readonly qualifiers. Empty lines may separate Markdown bullets,
// but a new heading or prose ends the list.
function* writeLists(clean){
  const lines=clean.split(/\r?\n/u)
  for(let i=0;i+1<lines.length;i++){
    const header=lines[i].trim()
    if(!header)continue
    const command=instruction(header)
    if(!command||command.after.replace(label,'')||!/[：:]$|文件$|files?$/iu.test(header))continue
    const found=[]
    let choice=false
    while(i+1<lines.length){
      if(!lines[i+1].trim()){i++;continue}
      if(!bullet.test(lines[i+1]))break
      const item=lines[++i].replace(bullet,'')
      if(alternative.test(item))choice=true
      found.push(...list(item))
    }
    if(!choice&&found.length)yield {header,found}
  }
}
// Match a complete instruction for a single bare name. Ambiguous locations,
// lists and mixed repository tasks still use the normal scope parser.
const privateName=/^(?:请)?在(?:自己(?:的)?|各自(?:的)?|你的|本成员的)(?:分支工作目录|工作目录|分支目录|独立目录)(?:中|下|里)?\s*(?:创建|新建|写入|生成|保存)\s*(?:文件\s*)?([\x60"']?)[\p{L}\p{N}_-][\p{L}\p{N}_.-]{0,240}\.[a-z][a-z0-9]{0,11}\1[。.]?$/iu
export const branchOutput=text=>privateName.test(text.trim())
export function requiredWrites(text,acceptance=[]){
  const paths=new Set()
  let mandatory=false
  for(const source of [text,...acceptance]){
    if(branchOutput(source))continue
    const clean=source.split(/\n(?:原交付（资料）|原任务（资料）|本次由你接手前一分支|仅修订本分支)/u,1)[0]
      .replace(/^[ \t]*>.*$|\x60\x60\x60[\s\S]*?\x60\x60\x60/gmu,'')
      .replace(/(?:不得|不能|不要|请勿|禁止)(?:漏改|漏掉|遗漏|漏写)/gu,'缺一不可')
    for(const {header,found} of writeLists(clean)){
      if(force.test(header))mandatory=true
      for(const path of found)paths.add(path)
    }
    for(const raw of clauses(clean)){
      const clause=raw.trim(),command=instruction(clause)
      if(!command)continue
      const {before,after}=command
      const found=list(after)
      if(!found.length){
        const subject=before.replace(/^(?:请|把|对|将|在|同时|必须|务必|分别|文件|\s)+/u,'')
        if(!/(?:均|都|同时|必须|须|需要|一并|各|分别|一起|务必|请|要|的内容)\s*$/u.test(before)&&
           !/(?:把|将|对|在)/u.test(before))continue
        found.push(...list(subject))
      }
      if(found.length&&force.test(clause))mandatory=true
      for(const path of found)paths.add(path)
    }
  }
  return mandatory||paths.size>1?[...paths]:[]
}
