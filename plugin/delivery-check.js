import {optionalPoint} from './summary-requirements.js'

// A delivery can be linked under a member response and again in a summary.
// Count original documents, never links, empty files or successive revisions.
// Callers supply only the current request's visible, non-withdrawn originals.
const ext=/\.(?:md|markdown|mdx|txt|rst|docx?|pdf|rtf|odt|pptx?|xlsx?|csv|tsv)$/iu
const produce=/(?:生成|写入|写出|撰写|编写|给出|交付|输出|保存(?:为|成)?|创建|制作|提供|整理(?:为|成)?|编制|导出(?:为|成)?|转换?(?:成|为)|起草|补交|补充|附上|再写|请写|写(?=一)|分别写|deliverables[\\/])/iu
const formats={markdown:['md','mdx','markdown'],word:['doc','docx'],excel:['xls','xlsx'],powerpoint:['ppt','pptx']}
const format=/\b(?:markdown|mdx?|pdf|word|docx?|excel|xlsx?|csv|tsv|powerpoint|pptx?|txt|rtf|odt|rst)\b/giu
const leadingFormat=new RegExp('^\\.?'+format.source,'iu')
const quantity=/(\d{1,3}|[一二两三四五六七八九十])\s*(?:个|份|张)\s*(?:(?:独立的?|单独的?|完整的?|不同的?)\s*)?/gu
const trailingCount=new RegExp(quantity.source+'$','u')
const afterFormat=new RegExp('^(?:格式的?\\s*)?(?:(?:文件|文档|附件|表格)\\s*)?(?:(?:共|各)\\s*)?'+quantity.source,'u')
const beforeAction=new RegExp('(?:以|用|按)\\s*('+format.source+')\\s*(?:格式)?\\s*$','iu')
const noun=/^(?:文件|附件|文档|表格|清单|报告)/u
const amount=s=>Number(s)||'〇一二三四五六七八九十'.indexOf(s.replace('两','二'))
const accepts=(fmt,suffix)=>!fmt||fmt.split('|').some(k=>(formats[k]||[k]).includes(suffix))
const title=fmt=>fmt?.split('|').map(k=>({markdown:'Markdown',word:'Word',excel:'Excel',powerpoint:'PowerPoint'}[k]||k.toUpperCase())).join(' 或 ')
const revision=/(?:[ _.-]+|(?<=[\u3400-\u9fff])|(?=[（(第]))[（(]?(?:v(?:ersion)?[ ._-]*\d{1,6}(?:\.\d{1,6}){0,3}|第?\s*(?:\d{1,6}(?:\.\d{1,6}){0,3}|[一二三四五六七八九十])版|初稿|修订[版稿]?|更新[版稿]|终稿|定稿|最终版|draft|revised|final)[)）]?$/iu
const canonical=s=>s.normalize('NFC').toLowerCase().trim()
const stem=s=>s.replace(ext,'').replace(revision,'').trimEnd()
const apiList=/接口(?:清单|列表)|api[-_ ]?(?:list|inventory)|^api$/iu
const rolePatterns=[
  ['需求设计文档',/需求(?:设计|文档|规格|说明书?)/u,/需求|requirements?|\bprd\b/iu],
  ['数据库设计文档',/数据库(?:设计|文档|说明书?|清单)/u,/数据库|database|\bdb\b|schema/iu],
  ['接口清单',/接口(?:清单|列表)/u,apiList],
  ['接口设计文档',/接口(?:设计|文档|说明书?|规范)/u,/接口|api|swagger/iu],
  ['设计文档',/设计(?:文档|说明书?|方案)/u,/设计|design|architecture/iu],
  ['测试用例',/(?:测试|回归)用例/u,/用例|(?:test[-_ ]?)?cases?/iu],
  ['测试报告',/测试(?:结果|报告)/u,/测试(?:结果|报告)|test[-_ ]?(?:results?|report)/iu],
  ['操作手册',/(?:操作|使用|用户)手册/u,/手册|指南|guide|manual/iu]
]
const namedFile=/[\p{L}\p{N}_.-]{1,150}\.(?:md|markdown|mdx|txt|rst|docx?|pdf|rtf|odt|pptx?|xlsx?|csv|tsv)\b/giu
const tableFormat=/\b(?:excel|xlsx?|[ct]sv)\b|表格/iu
const tableSuffix=/^(?:xlsx?|[ct]sv)$/u

export const documentCandidate=f=>f&&Number.isSafeInteger(f.bytes)&&f.bytes>=0&&typeof f.name==='string'&&ext.test(f.name)
export const isDocument=f=>documentCandidate(f)&&f.bytes>0

// Retain the output of a conversion, not its input. Prohibitions, questions
// about an export feature and examples do not commission new attachments.
function output(text){
  const cleaned=text.replace(/(?:无需|不要|不用|禁止|不必|请勿|(?<!分)别|不需要)[^，,。；;\n]*/gu,'')
    .replace(/(?:参考|基于|根据|从|读取|使用|整理|将|把)[^，,。；;\n]{0,120}?[，,]?\s*(?:然后|并|再)?(?=生成|导出|输出|保存为|转换?[成为]|整理成)/gu,'')
    .replace(/导出(?:功能|失败|异常|缺失|问题|报错)|(?:例如|比如|示例[:：]|(?:方便|便于)复制到)[^。；;\n]*/gu,'')
  const action=produce.exec(cleaned)
  if(!action||/(?:如何|怎样|怎么|为什么|能否|可否|能不能|是否支持)\s*$/u.test(cleaned.slice(0,action.index)))return
  const out=cleaned.slice(action.index+action[0].length)
  if(/^(?:失败|异常|缺失|功能|问题|报错)/u.test(out)||
    /^(?:提供|给出|整理)$/u.test(action[0])&&/^[^，。；;\n]{0,48}的(?:备份)?(?:建议|方法|流程|原理|区别|优缺点|原因)/u.test(out))return
  if(/deliverables/iu.test(action[0]))return action[0]+out
  const subjects=cleaned.slice(0,action.index)
  const fmt=beforeAction.exec(subjects)?.[1]
  if(fmt&&/文件|附件|下载/u.test(out))return fmt+' '+out
  return /(?:各自|分别)\s*$/u.test(subjects)?subjects+out:out
}

// Apply a column list only to a table. A mention of a number, a data
// value or a paragraph describing the sheet does not define a header.
export function requestedColumns(text){
  text=text.replace(/[,，]\s*(?=(?:按|并|再|然后|要|需|无[需须]|不|请|其中|分别|每|只|仅|且|同时|另|其他|共|最后|排序|将|保留|至少|最少|提供|数据(?:行|至少|最少|不)|包含\s*\d|≥|>=|[0-9０-９一二两三四五六七八九十]+\s*[行条笔]))/gu,'。')
    .replaceAll('，',',').replace(/[“”「」]/gu,'"')
  const list=/(?:表头|列名|字段名?|(?:以下|这些)[\d一二两三四五六七八九十]*列|列(?=必须|需要|应|需|为|是|包括|包含|[:：]))\s*(?:必须|至少|需要|需|要|应|请)?\s*(?:包含|包括|含有|含|为|是|有)?\s*[:：]?\s*([^。；;，\n]{1,240})/u.exec(text)||
    /(?:包含|包括|含有|含|保留|带有)\s*[:：]?\s*([^。；;，\n]{1,240}?)(?:(?:共|这)?[\d一二两三四五六七八九十]+个?)?(?:列|字段)(?=$|[，。；;\s])/u.exec(text)||
    /(?:包含|包括|含有|含|保留|带有)\s*[:：]?\s*([^。；;，\n]{1,80}、[^。；;，\n]{1,160})/u.exec(text)
  if(!list)return []
  const columns=list[1].replace(/(?:共|这)?[\d一二两三四五六七八九十]+个?列$/u,'')
    .split(/(?:、|,|以及|和|(?<!参)与|及)(?=(?:[^"]*"[^"]*")*[^"]*$)/u)
    .map(s=>s.replace(/["'“”‘’「」\x60]/gu,'').trim()).filter(Boolean)
  return columns.every(s=>/^[\p{L}\p{N}_ /().（）%,、-]{1,40}$/u.test(s))?columns:[]
}

function total(n){
  const parts=n.split('十')
  return parts.length===1?amount(n):10*(parts[0]?amount(parts[0]):1)+(parts[1]?amount(parts[1]):0)
}

// A list can be delivered inline. Only an explicit minimum and request for
// an inventory warrants counting routes, never a mention in an explanation.
export function requestedEndpoints(text){
  if(!text||text.length>4000||optionalPoint(text))return 0
  const out=output(text)?.normalize('NFKC')
  if(!out||!/(?:接口|API)\s*(?:的)?(?:清单|列表)/iu.test(out))return 0
  const match=/(?:至少|最少|不得少于|不少于|不低于|>=|≥)\s*(?:需|要|应)?\s*(?:包含|包括|提供|列出|给出|有|含)?\s*(\d{1,9}|[一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])\s*(?:个|条|项)?\s*(?:(?:独立|不同)的?)?\s*(?:HTTP\s*)?(?:接口|API)/iu.exec(out)
  return match?total(match[1]):0
}

export function countEndpoints(text){
  const unique=new Set()
  // Recognize list items and Markdown table cells, never dereference URLs.
  const route=/(?:^|[|,，、;；:：])[ \t]*(?:(?:[-+#]+|\d{1,5}[.)）])[ \t]*)?(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE|CONNECT)(?:[ \t]+|[ \t]*[|:：][ \t]*)(\/(?!\/)[^\s|,，、;；：。？!！<>"'）)]*)/gimu
  for(const m of (text||'').replace(/[\x60*]/gu,'').matchAll(route)){
    if(m[2].length>2048)continue
    const path=m[2].split(/[?#]/u,1)[0].replace(/[/:.]+$/u,'').replace(/\/(?::[\w-]+|\{[^/{}]+\})(?=\/|$)/gu,'/{}')
    unique.add(m[1].toUpperCase()+' '+(path||'/'))
  }
  return unique.size
}

// Counts of columns, files, tests and paragraphs are not row requirements.
function requestedRows(text){
  const clause=/(?:(至少|最少|不得少于|不少于|不低于|>=|≥|需要|提供|包含|含有|生成|导出|共|为)\s*(?:应|需|要)?\s*(?:提供|填写|给出|包含|包括|生成|导出|保留|达到|有|含|为)?\s*)?(\d{1,9}|[一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])\s*(?:个?(?:有效)?数据)?(?:行|条|笔)(?!件|目|款|建议|说明|要求|用例|测试|结论|规则|理由)(以上)?/gu
  let minimum=0
  for(const m of text.normalize('NFKC').matchAll(clause)){
    if(!m[1]&&!m[3])continue
    minimum=Math.max(minimum,total(m[2]))
  }
  return minimum
}

function headerOnly(text){
  const positive=text.replace(/(?:不[能可得]|不要|禁止|避免|无需|不必|不用|不需要)[^，,。；;\n]{0,20}(?:空表|模板|表头)/gu,'')
  return /模板|空表|(?:只|仅)(?:要|需|保留|含|包含|输出|生成|提供)?表头|(?:无[需须]|不用|不需要|不要)(?:提供|填写|生成)?(?:任何)?数据/u.test(positive)
}

// Apply a regeneration instruction only to the file(s) it names. Preserve
// an explicit instruction to reuse a deliverable in a later correction.
export function regeneration(text,name){
  let result
  for(const clause of text.split(/[，,。；;\n]/u)){
    const action=/(?:重新|再次|重)(?:生成|导出|制作|编写|撰写|输出|写|做)|再生成|再导出|regenerate\b/iu.exec(clause)
    if(!action)continue
    const before=clause.slice(0,action.index),after=clause.slice(action.index+action[0].length)
    if(/如何|怎么|能否|是否|例如|示例|如果|假如/u.test(before))continue
    const target=after.search(namedFile)>=0?after:before
    const names=[...target.matchAll(namedFile)].map(m=>canonical(m[0]))
    if(names.length&&!names.some(n=>n===name||n.endsWith(name)&&/(?:把|将|对|仅|只|文件|附件|名为|和|与|及)$/u.test(n.slice(0,-name.length))))continue
    if(!names.length){
      const kinds=[...after.matchAll(format)].map(m=>canonical(m[0]))
      if(kinds.length&&!kinds.some(k=>accepts(k,name.split('.').at(-1))))continue
      const roles=rolePatterns.filter(([,pattern])=>pattern.test(after))
      if(roles.length&&!roles.some(([,,match])=>match.test(stem(name))))continue
    }
    result=!/(?:无[需须]|不要|不用|禁止|不必|请勿|别|不需要|不要求|不能|不允许|不)(?:再|另外|重复)?\s*$/u.test(before)
  }
  return result
}

function requirements(requests){
  let count=0,minimum=0,template=false
  let table=false
  const named=new Set(),roles=new Map(),groups=new Map(),columns=new Set()
  for(const text of requests){
    if(!text||text.length>4000)continue
    const out=output(text)
    if(tableFormat.test(out||''))table=true
    if(table&&(!out||tableFormat.test(out)||out.search(format)<0)){
      minimum=Math.max(minimum,requestedRows(text.replace(/(?:无需|不用|不需要|不要求|不要|不必)[^，,。；;\n]*/gu,'')))
      if(headerOnly(text))template=true
    }
    if(!out){
      if(/^(?:补充要求[:：])?\s*(?:表头|列名|字段)/u.test(text)&&[...groups.keys()].some(k=>/^(?:excel|xlsx?|[ct]sv)$/u.test(k)))
        for(const key of requestedColumns(text))columns.add(key)
      continue
    }
    const amounts=[]
    const plain=out.replace(quantity,(match,n,at)=>{
      const rest=out.slice(at+match.length)
      if(noun.test(rest)||leadingFormat.test(rest))amounts.push(amount(n))
      return ' '.repeat(match.length)
    })
    const files=plain.replace(/(?:文件|文档|附件|清单|报告)(?=[\w-])/gu,' ').split(/(?:以及|和|与|及|并且|另外|并|还有|交付|命名为|文件名为|名为|分别[是为叫]|输出|生成)/u)
      .flatMap(s=>[...s.matchAll(namedFile)].map(m=>canonical(m[0])))
    const types=[]
    let titles=out
    for(const [label,pattern,test] of rolePatterns)if(pattern.test(titles)){
      types.push({label,test,position:titles.search(pattern)})
      titles=titles.replace(new RegExp(pattern,'gu'),s=>' '.repeat(s.length))
    }
    const kinds=new Map()
    // Keep offsets while separating "一个.xlsx文件" from a named workbook.
    const masked=plain.replace(namedFile,s=>' '.repeat(s.length))
    for(const m of masked.matchAll(format)){
      const kind=canonical(m[0]),before=out.slice(0,m.index)
      const n=trailingCount.exec(before.replace(/\.$/u,''))||afterFormat.exec(out.slice(m.index+m[0].length).trimStart())
      const size=n?amount(n[1]):1
      const last=[...kinds.keys()].at(-1)
      if(last&&/(?:或(?:者)?|\/)\s*$/u.test(before)){
        kinds.delete(last)
        kinds.set(last+'|'+kind,size)
      }else if(last&&formats[last]?.includes(kind)&&/[(（.]\s*$/u.test(before)){
        const prior=kinds.get(last)
        kinds.delete(last)
        kinds.set(kind,prior)
      }else kinds.set(kind,Math.max(kinds.get(kind)||0,size))
    }
    if(!files.length&&!amounts.length&&!/文件|附件|下载|word\b|pdf\b|excel\b|xlsx?\b|docx?\b|[ct]sv\b|pptx?\b|deliverables[\\/]/iu.test(out)&&
      !(types.length>1&&/[、，,\n]|和|与|及|各|分别/u.test(out)))continue
    const expected=Math.max(1,...amounts,[...kinds.values()].reduce((a,b)=>a+b,0))
    count=Math.max(count,expected)
    for(const name of files)named.add(name)
    if(files.length<Math.max(types.length,expected)&&!(expected===1&&amounts.length&&types.length>1&&!/各|分别/u.test(out)))
      for(const t of types.sort((a,b)=>a.position-b.position))roles.set(t.label,t)
    for(const [kind,n] of kinds)groups.set(kind,Math.max(groups.get(kind)||0,kinds.size===1?expected:n))
    if(tableFormat.test(out))for(const key of requestedColumns(out))columns.add(key)
  }
  // Names already identify their roles. Consume the corresponding format
  // quota once and leave any other formats as independent requirements.
  const specs=[...named].map(label=>({label,kind:label.split('.').at(-1)}))
  for(const {kind} of specs){
    const fmt=[...groups.keys()].find(k=>accepts(k,kind)&&groups.get(k)>0)
    if(fmt)groups.set(fmt,groups.get(fmt)-1)
  }
  for(const t of roles.values())if(![...named].some(n=>t.test.test(stem(n)))){
    const kind=[...groups.keys()].find(k=>groups.get(k)>0)||(groups.size===1?[...groups.keys()][0]:undefined)
    if(kind)groups.set(kind,groups.get(kind)-1)
    specs.push({...t,kind})
  }
  let total=specs.length
  for(const [kind,n] of groups)if(n>0){
    specs.push({kind,n})
    total+=n
  }
  if(total<count)specs.push({n:count-total})
  return {count:Math.max(count,total),specs,columns:[...columns],minimum,template}
}

function checkFile(f,{columns,minimum,template,endpoints,count},requests){
  if(!f.bytes)return {problem:'文件为空'}
  const proof=f.inspect?.()||{digest:f.digest}
  if(proof.reused&&(proof.regenerate??regeneration(requests.join('\n'),f.name)))
    return {problem:'要求重新生成，但同名文件与上轮内容相同，待核实',unverified:true}
  if(proof.problem)return proof
  if(endpoints&&(count===1||apiList.test(f.key))){
    if(!proof.endpoints)return {problem:'接口清单未能识别 HTTP 方法和路由，待核实',unverified:true}
    if(proof.endpoints<endpoints)return {problem:'已识别 '+proof.endpoints+' 个不同接口，至少需要 '+endpoints+' 个'}
  }
  if(!tableSuffix.test(f.suffix)||!f.inspect&&!columns.length&&!minimum)return proof
  if(!proof.headers)return {problem:'表头未能核实，需人工核对',unverified:true}
  let missing=columns,best=-1
  const needed=minimum||Number(!template)
  for(const [i,row] of proof.headers.entries()){
    const header=new Map()
    row.forEach((c,index)=>header.set(canonical(c),index))
    const absent=columns.filter(c=>!header.has(canonical(c)))
    if(absent.length<missing.length)missing=absent
    if(absent.length)continue
    if(!needed)return proof
    // Unconstrained workbooks may have sparsely populated rows. A concrete
    // quota or a delimited export requires all requested fields in one row.
    const sparse=f.suffix==='xlsx'&&!minimum
    const rows=proof.counts?.[i]?.(sparse?undefined:columns.map(c=>header.get(canonical(c))))
    if(rows>=needed)return proof
    if(Number.isSafeInteger(rows))best=Math.max(best,rows)
  }
  if(missing.length)return {problem:'表头缺少列 '+missing.slice(0,5).join('、')}
  if(best<0)return {problem:'有效数据行未能核实，需人工核对',unverified:true}
  return {problem:'有效数据行 '+best+' 条，至少需要 '+needed+' 条'}
}

export function documentCheck(request,attachments=[]){
  const requests=Array.isArray(request)?request:[request]
  const required=requests.map(text=>text?.length<=4000?text.replace(/[^，,。；;\n]+/gu,clause=>optionalPoint(clause)?'':clause):'')
  const rules=requirements(required)
  rules.endpoints=Math.max(0,...required.map(requestedEndpoints))
  if(!rules.count&&!rules.endpoints)return
  const files=attachments.filter(documentCandidate).map(f=>{
    const name=canonical(f.name),suffix=name.split('.').at(-1)
    return {...f,name,suffix,key:stem(name)}
  })
  if(!rules.count){
    if(!files.length)return
    rules.count=1
    rules.specs.push({label:'接口清单',test:files.length===1?/./u:apiList})
  }
  const {count,specs}=rules
  const mixed=new Set(specs.map(s=>s.kind).filter(Boolean)).size>1
  const seen=new Set(),content=new Set(),missing=[],issues=new Set()
  let matched=0,unverified=false
  for(const {label,test,kind,n=1} of specs){
    let left=n,problem
    for(const f of files){
      if(!f.key||label&&!(test?test.test(f.key):f.name===label))continue
      if(!accepts(kind,f.suffix)){
        problem??={problem:'要求 '+title(kind)+' 格式'}
        continue
      }
      const key=mixed?f.key+'.'+f.suffix:f.key
      if(seen.has(key))continue
      const proof=f.proof??=checkFile(f,rules,required)
      if(proof.problem){
        if(!problem?.unverified)problem=proof
        continue
      }
      if(proof.digest&&content.has(proof.digest))continue
      seen.add(key)
      if(proof.digest)content.add(proof.digest)
      matched++
      if(!--left)break
    }
    if(left){
      missing.push(label||left+' 份独立文档附件'+(kind?'（'+title(kind)+'）':''))
      if(problem){
        issues.add(problem.problem)
        if(problem.unverified)unverified=true
      }
    }
  }
  const details=[...issues].slice(0,4)
  const reason=missing.length?'已核对 '+matched+'/'+count+' 份交付，'+(unverified?'待核对':'尚缺')+
    missing.slice(0,5).join('、')+(missing.length>5?'等':'')+'。'+(details.length?details.join('；')+'。':''):''
  return {expected:count,matched,missing,reason,...unverified?{unverified:true}:{}}
}
