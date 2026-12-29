import {posix} from 'node:path'

// Scheduling accepts broad scopes. Delivery requires a direct instruction
// naming concrete files. The other member's duties, historical examples,
// optional edits, inputs to a comparison and private outputs do not qualify.
const optional=/可选|可酌情|按需|如有(?:必要|需要)|必要时|如果|若需|视情况|需要时|酌情|尽量|例如|示例|比如|参考|无需|不用|不要|不得|禁止|请勿|不必|不需要|只读|仅检查|仅核对|建议|方案|如何|是否|[？?]|\b(?:optional(?:ly)?|if|unless|may|can|example|read[- ]only|do not|don't|never|review|inspect)\b/iu
const alternative=/(?:或者?|任选|二选一|至少一个|\bor\b)/iu
const imperative=/必改(?:文件)?|修改|修复|更改|改写|更新|替换|重写|编辑|写入|新增|创建|新建|补齐|改为|改成|调整|\b(?:change|edit|modify|update|write|rewrite|patch|fix|create|add|replace)\b/iu
const force=/必改|必须|务必|须要?|需要|均要|都要|缺一不可|同时|分别|逐一|全部|所有|\b(?:must|required|both|each|all)\b/iu
const joiner=/^\s*(?:、|,|，|以及|及|与|和|并且|并|&|\+|and\b)?\s*/iu
const label=/^\s*(?:(?:如下|这些|以下|下列|这|(?:[一二两三四五六七八九十\d]+个)?文件|名为|同时|分别|所有|全部|两份|仓库中的?|指定的?|the\b|both\b|all\b|following\b|files?\b|[:：])\s*)*/iu
const pathToken=/^(?:[\x60"“‘']([^\x60"”’'\r\n]{1,300})[\x60"”’']|([\p{L}\p{N}_.@/\\-]{1,295}?\.[a-z][a-z\d]{0,15})(?=$|以及|[\s，,、。；;:：和及与的中里均都改需须必同并或（(+)）&]|[.](?:\s|$)))/iu
const unsafe=/(?:^|\/)(?:\.git|\.dsh|\.ssh|\.env(?:\.[^/]*)?|\.npmrc|\.netrc)(?:\/|$)/iu
function list(value){
  let rest=value.replace(label,'')
  const paths=[]
  while(rest&&paths.length<64){
    const m=pathToken.exec(rest)
    if(!m)break
    const raw=(m[1]||m[2]).replaceAll('\\','/')
    const path=posix.normalize(raw)
    if(!/^[/~]|[<>:"|?*\x00-\x1f]/.test(raw)&&!/^(?:\.\.?(?:\/|$)|deliverables\/|artifacts\/)/iu.test(path)&&
       !unsafe.test(path)&&/\.[a-z][a-z\d]{0,15}$/iu.test(path))paths.push(path)
    rest=rest.slice(m[0].length).replace(joiner,'').replace(/^文件(?=\s|[:：\x60"“])/u,'').trimStart()
    if(/^(?:或|任选|二选一|or\b)/iu.test(rest))return []
    if(/^(?:可选|按需|必要时|参考|例如|只读|不用|无需|不改)/u.test(rest))break
  }
  return paths
}
const bullet=/^\s*(?:[-*+•]\s+(?:\[[ xX]\]\s*)?|(?:\d{1,3}|[一二三四五六七八九十]+)[.、)）]\s*|[（(]\d{1,3}[）)]\s*)/u
function instruction(clause){
  const action=imperative.exec(clause)
  if(!action||optional.test(clause)||alternative.test(clause)||/^[“「『]/u.test(clause))return
  const before=clause.slice(0,action.index)
  if(/^(?:检查|核对|复核|查看|分析|评审|阅读)/u.test(before)&&!/(?:再|并|然后|后)$/u.test(before.trim()))return
  return {before,after:clause.slice(action.index+action[0].length)}
}
// Only a direct imperative can introduce a list. Keep each item's own
// optional/readonly qualifiers and stop at the next paragraph or heading.
function* writeLists(clean){
  const lines=clean.split(/\r?\n/u)
  for(let i=0;i+1<lines.length;i++){
    const header=lines[i].trim()
    if(!header||!bullet.test(lines[i+1]))continue
    const command=instruction(header)
    if(!command||command.after.replace(label,'')||!/[：:]$|文件$|files?$/iu.test(header))continue
    const found=[]
    let choice=false
    while(i+1<lines.length&&bullet.test(lines[i+1])){
      const item=lines[++i].replace(bullet,'')
      if(alternative.test(item))choice=true
      if(!optional.test(item))found.push(...list(item))
    }
    if(!choice&&found.length)yield {header,found}
  }
}
export function requiredWrites(text,acceptance=[]){
  const paths=new Set()
  let mandatory=false
  for(const source of [text,...acceptance]){
    const clean=source.split(/\n(?:原交付（资料）|原任务（资料）|本次由你接手前一分支|仅修订本分支)/u,1)[0]
      .replace(/^\s*>.*$|\x60\x60\x60[\s\S]*?\x60\x60\x60/gmu,'')
      .replace(/(?:不得|不能|不要|请勿|禁止)(?:漏改|漏掉|遗漏|漏写)/gu,'缺一不可')
    for(const {header,found} of writeLists(clean)){
      if(force.test(header))mandatory=true
      for(const path of found)paths.add(path)
    }
    // Keep a comma-delimited continuation only for another required
    // filename. An optional second item must not erase the first one.
    const parts=[]
    for(const part of clean.split(/([。；;\n，,])/u)){
      if(/^[，,]$/u.test(part))continue
      if(/^[。；;\n]$/u.test(part)){parts.push('');continue}
      if(parts.at(-1)&&pathToken.test(part.trim().replace(/^and\s+/iu,''))&&!optional.test(part))parts[parts.length-1]+=','+part
      else parts.push(part)
    }
    for(const raw of parts){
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
