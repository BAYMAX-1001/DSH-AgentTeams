// A delivery can be linked under a member response and again in a summary.
// Count original documents, never links, empty files or successive revisions.
// Callers supply only the current request's visible, non-withdrawn originals.
const ext=/\.(?:md|markdown|mdx|txt|rst|docx?|pdf|rtf|odt|pptx?|xlsx?|csv|tsv)$/iu
const produce=/(?:生成|写入|写出|撰写|编写|给出|交付|输出|保存|创建|制作|提供|整理|编制|导出|起草|补交|补充|附上|再写|请写|写一|分别写|deliverables[\\/])/iu
const outputCount=/(\d{1,3}|[一二两三四五六七八九十])\s*(?:个|份|张)\s*(?:独立的?|单独的?|完整的?|不同的?)?\s*(?:markdown|md|pdf|word|excel)?\s*(?:文件|附件|文档|表格|清单|报告)/giu
const revision=/(?:[ _.-]+|(?<=[\u3400-\u9fff])|(?=[（(第]))[（(]?(?:v(?:ersion)?[ ._-]*\d{1,6}(?:\.\d{1,6}){0,3}|第?\s*(?:\d{1,6}(?:\.\d{1,6}){0,3}|[一二三四五六七八九十])版|初稿|修订[版稿]?|更新[版稿]|终稿|定稿|最终版|draft|revised|final)[)）]?$/iu
const canonical=s=>s.normalize('NFC').toLowerCase().trim()
const stem=s=>s.replace(ext,'').replace(revision,'').trimEnd()
const rolePatterns=[
  ['需求设计文档',/需求(?:设计|文档|规格|说明书?)/u,/需求|requirements?|\bprd\b/iu],
  ['数据库设计文档',/数据库(?:设计|文档|说明书?|清单)/u,/数据库|database|\bdb\b|schema/iu],
  ['接口清单',/接口(?:清单|列表)/u,/接口(?:清单|列表)|api[-_ ]?(?:list|inventory)|^api$/iu],
  ['接口设计文档',/接口(?:设计|文档|说明书?|规范)/u,/接口|api|swagger/iu],
  ['设计文档',/设计(?:文档|说明书?|方案)/u,/设计|design|architecture/iu],
  ['测试用例',/(?:测试|回归)用例/u,/用例|(?:test[-_ ]?)?cases?/iu],
  ['测试报告',/测试(?:结果|报告)/u,/测试(?:结果|报告)|test[-_ ]?(?:results?|report)/iu],
  ['操作手册',/(?:操作|使用|用户)手册/u,/手册|指南|guide|manual/iu]
]
const namedFile=/[\p{L}\p{N}_.-]{1,150}\.(?:md|markdown|mdx|txt|rst|docx?|pdf|rtf|odt|pptx?|xlsx?|csv|tsv)\b/giu

export const isDocument=f=>f&&Number.isSafeInteger(f.bytes)&&f.bytes>0&&typeof f.name==='string'&&ext.test(f.name)

function requirements(requests){
  let count=0
  const named=new Set(),roles=new Map()
  for(const text of requests){
    if(!text||text.length>4000)continue
    const action=produce.exec(text)
    if(!action)continue
    const out=text.slice(action.index+action[0].length)
    if(/(?:无需|不要|不用|禁止|不必|请勿)(?:再|实际)?$/u.test(text.slice(0,action.index)))continue
    const amounts=[...out.matchAll(outputCount)].map(m=>Number(m[1])||'〇一二三四五六七八九十'.indexOf(m[1].replace('两','二')))
    const files=out.replace(outputCount,' ').split(/(?:以及|和|与|及|并且|另外|并|还有|交付|命名为|分别是|分别为|输出|生成)/u)
      .flatMap(s=>[...s.matchAll(namedFile)].map(m=>canonical(m[0])))
    const types=[]
    let titles=out
    for(const [label,pattern,test] of rolePatterns)if(pattern.test(titles)){
      types.push({label,test,position:titles.search(pattern)})
      titles=titles.replace(new RegExp(pattern,'gu'),s=>' '.repeat(s.length))
    }
    // A request for prose may be answered in the chat. Require a file for
    // an actual attachment request or a list of separate document outputs.
    if(!files.length&&!amounts.length&&!/文件|附件|下载|word\b|pdf\b|excel\b|deliverables[\\/]/iu.test(action[0]+out)&&
      !(types.length>1&&/[、，,\n]|和|与|及|各|分别/u.test(out)))continue
    const expected=Math.max(1,...amounts)
    count=Math.max(count,expected)
    for(const name of files)named.add(name)
    if(files.length>=Math.max(types.length,expected)||expected===1&&amounts.length&&types.length>1&&!/各|分别/u.test(out))continue
    for(const t of types.sort((a,b)=>a.position-b.position))roles.set(t.label,t)
  }
  // Explicit filenames already identify these outputs. Do not turn
  // "设计文档 design.md 和接口清单" into a third requirement.
  const specs=[...named].map(name=>({label:name}))
  for(const t of roles.values())if(![...named].some(n=>t.test.test(stem(n))))specs.push(t)
  return {count:Math.max(count,specs.length),specs}
}

export function documentCheck(request,attachments=[]){
  const {count,specs}=requirements(Array.isArray(request)?request:[request])
  if(!count)return
  const files=attachments.filter(isDocument).map(f=>{
    const name=canonical(f.name)
    return {name,key:stem(name),digest:f.digest}
  })
  const seen=new Set(),content=new Set()
  const available=f=>f.key&&!seen.has(f.key)&&(!f.digest||!content.has(f.digest))
  function consume(f){
    seen.add(f.key)
    if(f.digest)content.add(f.digest)
  }
  const missing=[]
  let matched=0
  for(const {label,test} of specs){
    const file=files.find(f=>available(f)&&(test?test.test(f.key):f.name===label))
    if(!file)missing.push(label)
    else{matched++;consume(file)}
  }
  for(const f of files){
    if(matched+missing.length>=count)break
    if(available(f)){matched++;consume(f)}
  }
  const remainder=count-missing.length-matched
  if(remainder)missing.push(remainder+' 份独立文档附件')
  return {expected:count,matched,missing,reason:missing.length?
    '已核对 '+matched+'/'+count+' 份交付，尚缺'+missing.slice(0,5).join('、')+(missing.length>5?'等':'')+'。':''}
}
