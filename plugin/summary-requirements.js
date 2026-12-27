// A point describes what to check in the final reply. It confers no
// authority to execute an action or to accept a member's report.
export function* prose(text){
  let fence=''
  for(const {0:line,index} of text.matchAll(/[^\r\n]+/gu)){
    const marker=/^\s*(\x60{3,}|~{3,})/u.exec(line)?.[1]
    if(marker){
      if(!fence)fence=marker
      else if(marker.startsWith(fence)&&line.trim()===marker)fence=''
      continue
    }
    if(!fence&&!/^(?: {4}|\t|\s*[>＞])/u.test(line))yield {line,index}
  }
}
// Routing prefixes are outside the request. Ranges use UTF-16 offsets in
// that message's body, excluding the end, even for a multi-line addendum.
const bodyOf=text=>(text||'').replace(/^【追加\s*#[a-f0-9]+】\s*/u,'').replace(/^[@＠]\S{1,80}\s+/u,'')
export const ordinal=s=>Number(s)||'一二三四五六七八九十'.indexOf(s)+1
const span=(s,start)=>({body:s,start})

// Split only consecutive inline markers, never a version or a decimal.
export function numbered(line){
  const masked=line.replace(/\x60[^\x60]*\x60/gu,s=>'□'.repeat(s.length))
  const markers=[...masked.matchAll(/(?:^|[\s。；;，,、：:])(?:\*\*)?[（(【[]?(?:R([1-9]\d{0,2})(?:\s+|[.:：、)）．】\]])|([1-9]\d{0,2}|[一二三四五六七八九十])(?:[.．:：](?!\d)|[)）、】\]]))/giu)]
  if(markers.length<2)return []
  if(/R\d+\s+$/iu.test(markers[0][0])&&markers[0].index>0&&!/[：:]\s*$/u.test(line.slice(0,markers[0].index+1)))return []
  const rows=markers.map((m,i)=>{
    const offset=m.index+m[0].length
    const raw=line.slice(offset,markers[i+1]?.index)
    const body=raw.replace(/^[* ]+|[，,、；; ]+$/gu,'').trim()
    return {n:ordinal(m[1]||m[2]),body,start:offset+raw.indexOf(body)}
  })
  return rows.every(({n,body},i)=>body&&n===rows[0].n+i)?rows:[]
}
// Keep offsets as we split. Looking up a finished title in the entire
// message would find the wrong occurrence in a quote or repeated heading.
function split(text,pattern,prefix=/^$/u){
  const rows=[]
  let offset=0
  function add(end){
    const raw=text.slice(offset,end)
    const body=raw.trim().replace(prefix,'').trim()
    if(body)rows.push(span(body,offset+raw.lastIndexOf(body)))
  }
  for(const m of text.matchAll(pattern)){
    add(m.index)
    offset=m.index+m[0].length
  }
  add(text.length)
  return rows
}
function sequence(line){
  if(!/^(?:请(?:你)?|帮我)?(?:先|首先)/u.test(line)||line.includes('\x60'))return []
  const rows=split(line,/[，,。；;]\s*(?=然后|接着|再|最后|随后)/gu,/^(?:请(?:你)?|帮我)?(?:首先|先|然后|接着|再|最后|随后)\s*/u)
  return rows.length>1&&rows.every(({body})=>/^(?:分析|查|排查|核查|定位|调查|整理|设计|生成|开发|修复|改|修改|实现|核对|验证|测试|执行|检查|跑|补|写|提供|输出|给出|对比|总结|交付|汇总|确认|统计|查看)/u.test(body))?rows:[]
}

const label=/^[（(【[]?(?:必[须需填选]|必要|可选项?(?!方案|字段|参数|值|范围)|选做|非必[需须填选]|不强制|如有(?:余力|时间)|如方便|如果方便|有空再|有余力再|视情况|optional\b|required\b)[）)】\]]?[：:、\s]*/iu
const polite=/^(?:请帮我|请你|请|帮我|麻烦你?|需要你)?(?:分别)?\s*/u
export function optionalPoint(title){
  const s=title.trim().replace(/^(?:[-*+]\s+|R\d{1,3}\s+|[（(【[]?R?[一二三四五六七八九十\d]{1,3}[）)、.．:：】\]]\s*)/iu,'').replace(polite,'')
  const prefix=label.exec(s)?.[0]
  if(prefix)return !/^[（(【[]?(?:必|required)/iu.test(prefix)
  return /(?:可选|选做|非必[需须填选]|不强制|optional)[)）】\]]?[\s。；;！!]*$/iu.test(s)
}
const action=/^(?:分析|说明|解释|列出|给出|提供|总结|统计|比较|对比|指出|描述|梳理|阐述|回答|告知|介绍|给我|明确|核对|计算|整理|评估|提出|展示|补充|讲清|写明|写清|说清|告诉我|写出|查明|确认|查出|简述|详述|阐明|定位|报告|列明|生成|输出|交付|附上|提交|执行|运行|跑完|汇报|返回|附带|补上|检查|收集|修复)/u
const question=/为什么|为何|如何|怎么|怎样|什么|多少|哪些|几[笔条人行份项件单个]|是否|能否|有没有|[吗呢]$/u
const outcome=/^(?:根因|原因|影响范围|(?:缺失|影响|订单)?数量|修复(?:文件|建议|方案|补丁)|回归(?:测试)?结果|测试结果|验证结果|解决(?:办法|方案)|改进建议|风险|建议)(?:[（(](?:可选|必需|选做)[)）])?$/u
const incidental=/[\x60「」“”"《》]|例如|举例|比如|如果(?!方便)|假设|不用|不要|无需|先别|否则/u
const example=/^(?:例如|举例(?:说明)?|比如|示例|示范|以下(?:是|为)示例)[，,：:\s]/u
function requests(text){
  if(text.length>1500||incidental.test(text))return []
  const clean=text.trim().replace(polite,'')
  const parts=split(clean,/(?:[，,、。；;？?\n]\s*(?:并且|以及|同时|还有|并|再|也|和)?|(?:并且|以及|同时|并|和)(?=说明|解释|给出|列出|提供|分析|统计|总结|对比|写清|写明|附上|提交|输出|执行|报告|回归结果|修复文件|修复建议|测试结果))\s*/gu)
  if(parts.length<2||parts.length>12)return []
  const clauses=parts.map(({body})=>body.replace(polite,'').replace(label,'').replace(polite,''))
  // A deliverable and its requested file format describe the same work.
  if(clauses.length===2&&/(?:文档|报告|说明|清单|表格|文章|手册)$/u.test(clauses[0])&&
    /^(?:提供|生成|输出|交付|附上)\s*(?:markdown|md|pdf|word|docx?|excel|xlsx?|csv|tsv|pptx?|txt)?\s*(?:格式的?)?(?:文件|附件)$/iu.test(clauses[1]))return []
  const asks=clauses.every(s=>question.test(s))
  if(!asks&&!clauses.every(s=>action.test(s)&&s.replace(action,'').length>=2||outcome.test(s)||question.test(s)))return []
  // Two adjacent clauses are often one instruction and its output.
  if(parts.length===2&&!asks&&!/分别|同时|以及|并(?:且)?|和|、|\n|[？?；;]|可选/u.test(text)&&
    !clauses.every(s=>outcome.test(s.replace(action,''))))return []
  const offset=text.trimEnd().length-clean.length
  return parts.map(({body,start})=>span(body,offset+start))
}

function lines(text){
  const points=[]
  const bullet=/^\s*(?:[-*+]\s+|(?:[（(【[]?R?\d{1,3}[）)、.．:：】\]](?!\d)|R\d{1,3}\s+|[一二三四五六七八九十]+、)\s*)(.+)/iu
  const visible=[...prose(text)]
  if(example.test(visible[0]?.line.trim()))return []
  for(const {line,index} of visible){
    const inline=numbered(line)
    if(inline.length){
      for(const {body,start} of inline)points.push(span(body,index+start))
      continue
    }
    const m=bullet.exec(line)
    if(m&&m[1].trim())points.push(span(m[1].trim(),index+line.lastIndexOf(m[1].trim())))
    else for(const {body,start} of sequence(line.trimEnd()))points.push(span(body,index+start))
  }
  if(points.length>=2)return points
  if(!visible.length||visible.length!==text.match(/[^\r\n]+/gu)?.length)return []
  if(/^(?:撰写|编写|写|创作|起草)(?:一篇|一份|一封|一段).{0,32}(?:文章|短文|故事|邮件|演讲稿|文案|随笔|介绍|教程)/u.test(text.trim().replace(polite,'')))return []
  if(!text.includes('\n')&&!incidental.test(text)&&text.includes('；')){
    const parts=split(text,/；/gu,/^(?:[-*+]\s+|[（(]?\d{1,3}[）)、.．](?!\d)\s*)/u)
    if(parts.length>=2)return parts
  }
  return requests(text)
}

const conditions={
  answer:'写出本项的具体结论或依据',
  count:'按要求的统计范围说明数量和单位',
  version:'按本轮交付说明实际文件版本',
  file:'指出本轮可核验的交付文件',
  test:'说明执行结果，保留失败和未执行项，必测项全部通过才可宣称通过',
  opinion:'分别说明各方观点，保留分歧'
}
function evidenceFor(title,standalone){
  const s=title.replace(polite,'').replace(label,'').replace(/[？?。！!\s]+$/u,'').replace(/[（(](?:可选|必需|选做|非必需)[)）]$/u,'')
  if(example.test(s)||/^(?:\s*>|~~~|\x60{3})/u.test(s))return 'answer'
  if(/(?:收集|汇总|整理|列出|呈现|转述).{0,24}(?:意见|观点|看法|分歧)/u.test(s))return 'opinion'
  if(/^(?:提交|给出|提供|附上|生成|输出|交付|补交|创建|导出|另附|再附上|保存)/u.test(s)&&
    /(?:文件|附件|\.csv|\.xlsx?|\.pdf|\.md|\.docx?|\.patch|\.diff)$/iu.test(s))return 'file'
  if(/如何|怎么|为什么|怎样|为何|能否|支持|原理|机制|方法|示例|举例|文章|教程|方案|建议|计划|无需|不用|不要|文案|故事|小说|诗歌|创作|看法|观点|意见/u.test(s))return 'answer'
  if(/(?:文件|附件|文档|报告|补丁|交付物|[.][a-z0-9]{1,8}).{0,20}(?:版本号?|哪一?版)(?:是(?:什么|多少|哪一?版))?$/iu.test(s))return 'version'
  // Asking someone to check a figure or run tests as part of a repair
  // does not itself ask for a second verdict after the work is reviewed.
  if(standalone&&!/多少|是否|给出|列出|说明|写清|报告|汇报|通过|失败/u.test(s)&&
    /^(?:核对|核查|检查|确认|验证)|修复|修改|改好|改完|开发|实现/u.test(s))return 'answer'
  if(/(?:数量|总数|笔数|行数|条数)(?:是多少)?$|(?:多少|几)(?:笔|条|人|行|份|项|件|单|个)(?:订单|记录|用例|数据)?$|多少(?:订单|记录|用例|数据)$|(?:少了|漏了|一共|共有|总共|缺失|订单有)多少$/u.test(s)&&
    !/是否|哪些|有什么|意思|定义/u.test(s))return 'count'
  if(/(?:修复文件|补丁文件|附件|文件|\.csv|\.xlsx?|\.pdf|\.md|\.docx?|\.patch|\.diff)$/iu.test(s)&&
    !/^(?:分析|说明|解释|比较|检查|核对|读取|查看|介绍|为什么|如何|什么)/u.test(s.replace(polite,'')))return 'file'
  if(/(?:回归|单测|测试|验证|用例)(?:是否|有无|必须)?(?:全部|均|都)?(?:通过|结果|结论|失败|成功|情况|记录)(?:了?吗)?$|(?:跑|执行|运行|完成|补|进行|重跑).{0,12}(?:回归|单测|测试|验证)$/u.test(s))return 'test'
  return 'answer'
}
function describe(source,part,n,{body,start}){
  const evidence=evidenceFor(body,part<0)
  return {source,part,n,id:'R'+n,range:[start,start+body.length],required:!optionalPoint(body),
    evidence,condition:conditions[evidence],title:body.slice(0,150)||'查看追加资料'}
}

// Whitelist metadata. Never copy the request, a member's report, an
// attachment name or a generated answer into outbox references.
export function pointRef({source,part,n,range,required,title,evidence=evidenceFor(title||'',part<0)}){
  return {source,part,n,id:'R'+n,range,required:required!==false,evidence,condition:conditions[evidence]}
}

export function requirementPoints({anchor,request,followups}){
  const rows=[]
  function include(source,text,required){
    text=bodyOf(text)
    const parts=lines(text)
    if(!parts.length&&!required)return
    for(const [i,item] of (parts.length?parts:[span(text,0)]).entries())
      rows.push(describe(source,parts.length?i:-1,rows.length+1,item))
  }
  const extras=(followups||[]).filter(f=>f.kind==='note'||f.kind==='question')
  include(anchor,request,extras.length)
  for(const f of extras)include(f.source,f.text,true)
  return rows
}

export function singlePoint({anchor,request}){
  return {...describe(anchor,-1,1,span(bodyOf(request),0)),unlisted:true}
}

// Measuring a result requires an explicit request. Mentions in a story,
// an optional item or a request for advice do not create a new assignment.
export const needsMeasure=p=>p.required!==false&&(
  p.evidence==='count'||p.evidence==='version'||
  p.evidence==='test'&&/通过|失败|是否|给出|说明|写清|报告|汇报|分析|情况/u.test(p.title))
export function measuredPoints(request){
  if(!request)return []
  const points=requirementPoints({request})
  return (points.length?points:[singlePoint({request})]).filter(needsMeasure)
}

// A stored range survives parser changes. Rebuild legacy {source,part}
// references with the same source-local list ordering as before.
export function pointTitles(refs,inputs){
  const indexed=new Map()
  return refs?.map(({source,part,range},i)=>{
    const text=bodyOf(inputs.get(source))
    let item
    if(Array.isArray(range)&&range.length===2&&range.every(Number.isInteger)&&range[0]>=0&&range[0]<=range[1]&&range[1]<=text.length)
      item=span(text.slice(...range),range[0])
    else if(part<0)item=span(text,0)
    else{
      if(!indexed.has(source))indexed.set(source,lines(text))
      item=indexed.get(source)[part]
    }
    return describe(source,part,i+1,item||span('',0))
  })
}
