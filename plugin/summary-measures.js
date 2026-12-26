// Compare only explicit measurements in this receipt. Never infer that a
// whole business task passed from matching numbers. Keep copies of the
// values out of the source metadata and reconstruct them from the notice.
const categories=[
  ['缺失',/缺失|缺少|漏掉|漏了|漏导|遗漏|少了|未导出|丢失|少导|漏出/],
  ['受影响',/受影响|涉及|影响/],
  ['失败',/失败|未通过|未成功/],
  ['通过',/通过|成功/],
  ['耗时',/耗时|用时|耗费|时长/],
  ['峰值',/峰值|最高内存/],
  ['导出',/导出|导了/],
  ['总计',/合计|总数|总计|总量|共计/]
]
const count=/数量|多少|几笔|几条|笔数|行数|总数|条数|总共/
const scope=/之前|之后|上周|本周|上月|本月|今日|今天|昨日|昨天|历史|本次|去年|今年|本批|本页|全量|部分|一共|累计|修复前|修复后|修改前|修改后|第[一二三四五六七八九十\d]+[批页轮次]|(?:\d{1,4}[-/.年])?\d{1,2}[-/.月]\d{1,2}日?/g
const classify=s=>categories.find(([,re])=>re.test(s))?.[0]
const qualifier=s=>(s.match(scope)||[]).filter(t=>!['本次','一共'].includes(t)).join('/')
const number=/(?<![.\d+\-~约超至到])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(笔|条|行|单(?!位)|个订单|人|份|项|件|秒|毫秒|分钟|MB|GB|元|%)/gu

function measures(line,title=''){
  const facts=[]
  if(line.length>16000)return facts
  // Skip uncertain statements, code, ranges and alternative figures.
  for(const clause of line.replace(/\x60[^\x60]*\x60/gu,'').split(/[，。；;！？]|,(?!\d)/u)){
    if(/约|至少|不超过|不到|预计|预期|估计|可能|例如|假设|应为|如果|是否|待核|未核|示例|[?？~≈]|(?:\d|\d\s*笔)\s*[-到至]/u.test(clause))continue
    const values=[...clause.matchAll(number)]
    if(values.length!==1)continue
    const [m]=values
    const value=Number(m[1].replaceAll(',','')+(m[2]||''))
    if(!Number.isFinite(value)||value>Number.MAX_SAFE_INTEGER)continue
    const context=clause.slice(Math.max(0,m.index-42),m.index)+clause.slice(m.index+m[0].length,m.index+m[0].length+12)
    const metric=classify(context)||classify(title)
    const unit=m[3]
    const subject=(context.match(/退款|支付|库存|发货|账单|商品|客户|用户|文件|请求|用例|订单/u)||[])[0]||
      (/笔|单|个订单/u.test(unit)?'订单':'')
    const range=qualifier(context)||qualifier(title)
    facts.push({value,metric,unit,range,subject})
  }
  return facts
}

export function receiptMeasures(results){
  const facts=[]
  for(const r of results||[]){
    if(r.status!=='done'||r.partial||!r.source||typeof r.result!=='string')continue
    let fence=''
    for(const line of r.result.split(/\r?\n/)){
      const mark=line.trimStart().match(/^(\x60{3,}|~{3,})/)?.[1]
      if(mark){fence=fence?mark===fence?'':fence:mark;continue}
      if(fence||/^(?: {4}|\t|>)/u.test(line))continue
      for(const m of measures(line)){
        if(m.metric)facts.push({...m,source:r.source})
        if(facts.length>64)return [] // A long table is not a summary.
      }
    }
  }
  return facts
}

export function noticeMeasures(message){
  if(!message?.source?.metricCheck)return []
  const text=message.content?.[0]?.text
  if(typeof text!=='string')return []
  try{
    const payload=JSON.parse(text.slice(text.indexOf('\n')+1))
    if(payload.anchor!==message.source.anchor||!Array.isArray(payload.results))return []
    return receiptMeasures(payload.results.filter(r=>message.source.deliveries?.includes(r?.source)))
  }catch{return []}
}

// Under a quantity heading a lone "共 42 笔" may match a unique count.
// Do not compare two different scopes, totals with subsets, or choose
// arbitrarily between conflicting measurements supplied by members.
export function measurementMismatch(facts,body,title){
  if(!facts?.length)return
  for(const m of measures(body,title)){
    if(!m.metric&&!count.test(title||''))continue
    const matching=facts.filter(f=>f.unit===m.unit&&f.range===m.range&&
      (!m.metric||m.metric===f.metric)&&(!m.subject||!f.subject||m.subject===f.subject))
    const first=matching[0]
    if(!first||first.value===m.value||matching.some(f=>f.value!==first.value||f.metric!==first.metric||f.subject!==first.subject))continue
    return {source:first.source,metric:first.metric,unit:first.unit}
  }
}
