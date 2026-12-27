import {reportedLines} from './summary-tables.js'
import {identifierFacts,identifierMismatch,identifiersCovered} from './summary-identifiers.js'
import {measuredPoints,optionalPoint} from './summary-requirements.js'
import {causeQuestion,disagreement,fileFailure,findingMismatch,findings,observations,tentative,unconfirmed,independentJudgment,independentMarker,unanimous} from './summary-findings.js'

// Derive facts from confirmed delivery text on each replay. A summary
// mismatch references the original source, never a copy of the report.
const categories=[
  ['缺失',/缺失|缺少|漏掉|漏了|漏导|遗漏|少了|未导出|丢失|少导|漏出|漏单|漏(?=\s*[\d零〇一二两三四五六七八九十])|(?:少|漏)(?:算|计|统|报|记)/],
  ['受影响',/受影响|涉及|影响/],
  ['未执行',/未执行|跳过|未运行|未跑/],
  ['失败',/失败|未通过|未成功|没(?:有)?通过/],
  ['通过',/通过|成功/],
  ['耗时',/耗时|用时|耗费|时长|消耗时间/],
  ['峰值',/峰值|最高内存/],
  ['重复',/重复|多算|多计/],
  ['到账',/到账|实收/],
  ['金额',/金额|应收/],
  ['去重后',/去重后|去重完|剔除重复后/],
  ['导入',/导入/],
  ['导出',/导出|导了/],
  ['总计',/合计|总数|总计|总量|共计/]
]
const classify=s=>categories.find(([,re])=>re.test(s))?.[0]
const count=/数量|多少|几[笔条人行份项件单个]|笔数|行数|总数|条数|总共/
const tests=/测试|回归|单测|实测|必测|用例|验收|自测|验证/
const scope=/之前|之后|上周|本周|这周|上月|本月|今日|今天|昨日|昨天|前天|上午|下午|晚上|历史|去年|今年|本批|本页|全量|部分(?!通过|失败|测试|用例|未执行)|累计|修复前|修复后|修改前|修改后|第[一二三四五六七八九十\d]+[批页轮次季度]|(?:\d{1,4}[-/.年])?\d{1,2}[-/.月]\d{1,2}日?|\d{4}年|\d{1,2}月|[一二三四五六七八九十]{1,2}月|Q[1-4]/gi
const region=/华北|华南|华东|华中|华西|东北|西北|西南|北京|上海|广州|深圳|天津|重庆|浙江|江苏|广东|福建|山东|四川|湖北|湖南|河北|河南|陕西|山西|杭州|南京|成都|武汉|[东南西北中]区|[A-Z甲乙丙丁]区/gu
const versionPattern=/(?<![a-z0-9])(?:v|版本号?\s*[:是为]?\s*v?)\d+(?:\.\d+){0,3}(?![a-z0-9]|\.\d)/gi
const versions=s=>[...new Set((s.match(versionPattern)||[]).map(v=>'v'+v.replace(/^\D+/,'')))]
const single=list=>list.length===1?list[0]:''
const qualifier=s=>(s.replace(versionPattern,'').replace(number,'').match(scope)||[])
  .map(q=>({今天:'今日',昨天:'昨日',这周:'本周'})[q]||q).join('/')
const area=s=>single([...new Set(s.match(region)||[])])
// Keep the target of a result distinct from the work item itself.
// A finding on the API cannot prove browser coverage or a production run.
const environment=s=>single([...new Set((s.match(/预生产环境|生产环境|正式环境|测试环境|预发(?:布)?环境|开发环境|本地|线上(?:环境)?|生产(?=验证|测试|未|已|尚未|暂未|通过)/gu)||[])
  .map(v=>/^(?:线上|正式|生产)/u.test(v)?'生产环境':v.startsWith('预')?'预发环境':v))])
const suite=s=>single([...new Set(s.match(/Chrome|Edge|Firefox|Safari|普通账号|管理员|浏览器|接口|单元|集成|端到端|单测/gu)||[])])
const subject=s=>{
  const labels=[...new Set(s.replaceAll('前后端','前端后端').match(/前端|后端|登录|退款|支付|库存|发货|账单|商品|客户|用户|文件|请求|订单|发票|退货|售后|物流|采购|合同|包裹|工单|产品[A-Z甲乙丙丁]|渠道[A-Z甲乙丙丁]|[A-Z甲乙丙丁](?:组|店|渠道|产品|仓库|仓)/gu)||[])]
  return single(labels.length===2&&labels.includes('订单')?labels.filter(l=>l!=='订单'):labels)
}
// File formats and client platforms are evidence dimensions, not a vote.
// A combined claim ("CSV 和 Excel 都正常") has no single dimension.
const channels=s=>[...new Set((s.match(/(?<![a-z])(?:csv|xlsx?|excel|android|ios|pdf|json)(?![a-z])|安卓/giu)||[])
  .map(x=>x==='安卓'?'android':x.toLowerCase()))]
const number=/(?<![.\d+\-~约超至到])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|[零〇一二两三四五六七八九十百千万]{1,12})\s*(笔|条|行|单(?!位|测)|个订单|人|份|项|件|个|秒|毫秒|分钟|小时|MB|GB|元|%)/gu
const digits='零一二三四五六七八九'
const magnitudes={十:10,百:100,千:1000,万:10000}
function valueOf(text){
  if(/^\d/.test(text))return Number(text.replaceAll(',',''))
  let value=0,digit=0,last=Infinity
  for(const c of text.replaceAll('两','二').replaceAll('〇','零')){
    const factor=magnitudes[c]
    if(!factor){digit=digit*10+digits.indexOf(c);continue}
    if(factor>=last||(!digit&&factor!==10))return NaN
    value+=(digit||1)*factor
    last=factor
    digit=0
  }
  return value+digit
}

// Avoid matching quoted examples, filtered excerpts and fenced commands.
function* statements(text,audit){
  for(const line of reportedLines(text||'',audit)){
    const plain=line.replace(/\x60[^\x60]*\x60|“[^”]*”|「[^」]*」|"[^"]*"|\*\*/gu,'').normalize('NFKC')
    if(/^(?:例如|举例|示例|比如|假设|如果)/.test(plain.trim()))continue
    yield plain
  }
}
export function measureVersions(text){
  return versions([...statements(text)].join('\n'))
}
function* clauses(text,diagnostic,audit){
  for(const plain of statements(text,audit)){
    for(const sentence of plain.split(/[。;!]/u)){
      const hasEvidence=independentJudgment(sentence)
      let independent=false,continued=false
      for(const clause of sentence.split(/[、]|,(?!\d{3}(?!\d))|(?=其中|而是|而非|并非|并(?:保留|删除|去掉|移除|修改|调整))/u)){
        if(hasEvidence&&independentMarker.test(clause))independent=true
        if(!clause.trim())continue
        const next={clause:clause.trim(),independent,continued}
        continued=false
        if(tentative.test(clause)&&!/[?]|例如|举例|示例|假设|如果|是否/u.test(clause)){
          yield {...next,uncertain:true}
          continue
        }
        if(diagnostic&&unconfirmed.test(clause)){
          yield {...next,boundary:true}
          continue
        }
        if(/约|至少|不超过|不到|预计|预期|估计|可能|例如|假设|应为|如果|是否|待核|未核|示例|[?~≈]|(?:\d|\d\s*笔)\s*[-到至]|(?:尚?未能?|没有|无法|不能|待)(?:查到|查明|确定|确认|核实|核对|获取)|不确定|未知/u.test(clause))continue
        yield {...next,pending:/(?:尚未|未能?|没有|没)复现/u.test(sentence)||diagnostic&&unconfirmed.test(sentence)}
        continued=true
      }
    }
  }
}

const notRun=/(?:未|没有|没|无法|未能)(?:实际|进行|开始|做)?(?:执行|跑|运行|测试|实测|验证|回归)|已?跳过|\bskipped\b/i
const failure=/(?:未能?|没(?:有)?|不(?:是)?|并非)(?:全部|全|完全|都)?通过|失败(?!重试|处理|分支|率)|未成功|\bfailed\b/i
const noFailure=/(?:没有|无|零|未发现|不存在|(?<!\d)0)\s*(?:任何|一项)?(?:失败|未通过)|失败(?:项|数|数量)?\s*[:为是]?\s*0(?!\d)/
const noLoss=/(?:没有|不存在|未发现|无|(?<!前导)零)(?:任何|订单)?(?:漏单|漏导|遗漏|缺失|丢失)/
const allPassed=/(?:全(?:部)?|均|都|一致|所有).{0,10}(?:通过|成功|正常)|(?:通过率|成功率)\s*[:为]?\s*100%/
const passed=/(?:通过|成功)(?:$|[了:|\s\d一二三四五六七八九十])|结果正常|全绿|\bpassed\b/i
const discussion=/(?:只|仅|单纯)?(?:需|要|用)?(?:收集|整理|汇总|列出|呈现).{0,16}(?:观点|意见|看法|分歧)/
const outcomeRequest=s=>tests.test(s)&&!/原因|根因|建议|方案|原理|怎么|如何|为何|为什么|方法|耗时|数量|总数|覆盖率/.test(s.replace(/(?:结果|情况|进度)(?:如何|怎么样)/gu,''))
function needsExecution(s){
  if(/不要|无需|不必|不用|不要求|先别|仅需|如何|怎么|为什么|能否|是否需要|例如|假设|如果|建议|方案|原因|原理|方法|[?吗]/.test(s))return false
  if(/分析|整理|说明|解释|概述|统计|列出|总结|汇总|介绍|写一篇/.test(s)&&!/必须|确保|务必|执行|实际运行/.test(s))return false
  return /(?:必须|确保|要求|务必|保证).{0,24}(?:通过|成功|跑通|修好)|(?:修复|解决).{0,16}(?:成功|通过|跑通)|必测|实测/.test(s)||
    /(?:执行|运行|完成|跑|进行|做).{0,12}(?:测试|单测|回归|验证|验收)/.test(s)||
    /(?:^|请|并|再|然后|实际|必须|需要|独立|分别|各自)\s*(?:验证|测试|回归|验收)(?!结果|情况|报告|记录|通过了吗)/.test(s.trim())
}

// A name is local to a receipt. Strip the measurement and its qualifiers
// instead of guessing from a dictionary which stores or cohorts exist.
const breakdown=/^(?:其中|另有|包括|包含|含有|含)/u
function groupOf(left,metric){
  let name=left.replace(versionPattern,'').replace(scope,'').replace(region,'').replace(/\s+/gu,'')
    .replace(/^(?:[-*#]+|\d+[.)、]|(?:成员)?[甲乙丙丁](?:说|称|指出|报告|表示|确认)|本次|本轮)[:：]?/u,'')
    .replace(/^(?:(?:已经?|经|成员|我们?)?(?:核对|核实|检查|复核|统计|确认|排查)(?:结果|后)?(?:发现|显示|确认)?|实际|数据显示|结果显示)[:：]?/u,'')
    .replace(breakdown,'')
  const pattern=categories.find(([key])=>key===metric)?.[1]
  if(pattern)name=(name+'0').replace(pattern,'').slice(0,-1)
  if(name.length>80)return ''
  name=name.replace(/(?:导出时?|订单|数量|笔数|条数|总共|合计|总计|共|为|是|有|占|了|的|计|率|[:：()])+$/u,'')
  return /^[\p{L}\p{N}._·-]{1,32}$/u.test(name)&&(name!==subject(name)||name.endsWith('店'))?name:''
}

// Keep the total separate from the outcome in “80 项测试中 4 项失败”.
// An unlabelled count can inherit its unit only from one unambiguous fact.
function quantities(clause,title,inTests,audit){
  // Direction belongs to each value. Do not treat a trend like a bag of
  // interchangeable numbers or parse the middle of an approximate range.
  const transition=/(?:上升|下降|提升|减少|增加|缩短|降低|增长|降|升|增|减|涨|跌|变)(?:到|至|为)了?|→/u
  const normalized=clause.replace(transition,s=>s+' ')
  let values=[...normalized.matchAll(number)]
  if(values.length===2&&normalized!==clause&&!/预计|建议|计划|上限|下限/u.test(clause)){
    const [start,end]=values
    const between=normalized.slice(start.index+start[0].length,end.index).trim()
    const metric=classify(normalized.slice(0,start.index))||classify(title)
    if(metric&&transition.test(between)){
      const pair=values.map((m,i)=>({metric:metric+(i?' · 变化后':' · 变化前'),value:valueOf(m[1]),unit:m[2]}))
      if(pair.every(x=>Number.isFinite(x.value)&&x.value<=Number.MAX_SAFE_INTEGER)&&unitOf(pair[0])===unitOf(pair[1])){
        const direction=/升|增长|增加|涨|增/u.test(between)?1:/降|减|缩短|跌/u.test(between)?-1:0
        if(direction&&Math.sign(value(pair[1])-value(pair[0]))!==direction)pair[1].contradiction=true
        return pair
      }
    }
  }
  if(normalized!==clause)values=[...clause.matchAll(number)]
  if(!values.length&&count.test(clause+title)){
    const lone=/(?:^|数量|总数|多少|共|缺失|漏了|少了)\s*[:为是]?\s*(\d+|[零〇一二两三四五六七八九十百千万]{1,12})$/.exec(clause)
    if(lone)values.push({0:lone[1],1:lone[1],2:'',index:clause.length-lone[1].length})
  }
  const rows=[]
  for(const [i,m] of values.entries()){
    const value=valueOf(m[1]),unit=m[2]
    if(!Number.isFinite(value)||value>Number.MAX_SAFE_INTEGER){
      if(audit)audit.incomplete=true
      continue
    }
    const first=i===0,only=values.length===1
    const left=first?clause.slice(0,m.index):clause.slice(values[i-1].index+values[i-1][0].length,m.index)
    const right=clause.slice(m.index+m[0].length,values[i+1]?.index)
    // 第三行 is a coordinate for an identifier, not three exports.
    if(/第\s*$/u.test(left))continue
    // A proposed batch size or limit isn't another observed count.
    if(!inTests&&/建议|推荐|计划|每批|每次|每页|上限|下限/u.test(left))continue
    const total=first&&!only&&inTests&&/^(项|个)$/.test(unit)&&/测试|回归|用例|共|单测|总/.test(left+right)&&!classify(left)
    const neutral=only&&!/处理|检查|核对|查阅|读取|样本|日志|预计|上限|下限|例如|假设/u.test(left+right)
    const aggregate=only&&!inTests&&/^(?:一?共(?:计)?|总共|总计|合计)/u.test(left)
    const local=classify(left+right)
    const metric=total?'总计':(aggregate&&local==='总计'?classify(title)||local:local)||
      (inTests&&/^(项|个)$/.test(unit)&&/测试|回归|用例|共|单测|总/.test(left+right)?'总计':undefined)||
      (neutral?classify(title)||(count.test(title)||aggregate?'总计':undefined):undefined)
    if(!metric||!only&&!inTests)continue
    const group=only&&!inTests&&groupOf(left,metric)
    rows.push({value,metric,unit,...aggregate?{aggregate:true}:{},...group?{group}:{},...breakdown.test(left)?{detail:true}:{}})
  }
  return rows
}

function conclusion(clause,numbers,inTests,scoped){
  const byMetric=metric=>numbers.find(m=>m.metric===metric)
  const missing=byMetric('缺失')
  if(noLoss.test(clause)||missing?.value===0)return '无缺失'
  if(missing)return '缺失'
  if(!inTests&&!/^(?:v[\d.]+)?\s*(?:[全部已均都未没尚]*通过|失败|未执行|未运行|没跑|跳过|弃权|无失败|未通过|全绿)[。!]?$/i.test(clause))return
  if(/无法(?:断言|证明|确定|判断)|不能(?:说|认定|确认)|不代表|不等于|未确认|待确认|不确定|不可(?:认为|断言)/.test(clause))return
  if(notRun.test(clause)&&byMetric('未执行')?.value!==0)return '未执行'
  if(scoped){
    if(/(?:无|未发现|没有)(?:异常|错误|报错)|(?:未|没(?:有)?)复现(?:导出)?丢单/u.test(clause))return '通过'
    if(/(?:缺了|缺失|漏掉|丢失|丢单|异常|报错|不正常|有问题)/u.test(clause))return '失败'
    if(/(?:正常|没(?:有)?问题|跑通了?)(?:$|[。!])/u.test(clause))return '通过'
  }
  if(/明确弃权|^弃权$|本次弃权/.test(clause))return '弃权'
  if(noFailure.test(clause)||byMetric('失败')?.value===0)return '无失败'
  if(failure.test(clause))return '失败'
  if(allPassed.test(clause))return '全部通过'
  if(passed.test(clause))return '通过'
  if(/已(?:经)?(?:执行|实测|运行|跑完)/.test(clause))return '已执行'
}

// In test results a score can show incomplete coverage without telling
// us whether the rest failed or were skipped. Never infer a failure count.
function scoreOf(clause){
  const score=/(?:^|测试|单测|回归|通过|结果|用例)(?:为|是|[:：])?\s*(\d{1,6})\s*\/\s*(\d{1,6})(?![\d./月日])/u.exec(clause)
  if(!score||!Number(score[2])||Number(score[1])>Number(score[2]))return
  return {prefix:clause.replace(score[0],''),numbers:[
    {metric:'通过',unit:'项',value:Number(score[1])},{metric:'总计',unit:'项',value:Number(score[2])}],
    state:Number(score[1])===Number(score[2])?'全部通过':'未全部通过'}
}

function measures(text,title='',target='',recordVersion=false,audit){
  const facts=identifierFacts(text,s=>({version:single(versions(s))||target,range:qualifier(s),area:area(s),env:environment(s),suite:suite(s)}))
  const diagnostic=causeQuestion.test(title)
  const parts=[...clauses(text,diagnostic,audit)]
  const joined=parts.map(p=>p.clause).join('。')
  const inTests=tests.test(joined)||tests.test(title)
  const result=plainResult(title)
  let version=single(versions(joined))||target
  let context,previous
  for(const {clause,independent,uncertain,boundary,pending,continued} of parts){
    const tags=versions(clause)
    if(tags.length>1){previous=undefined;continue}
    if(tags.length){
      if(tags[0]!==version)context=undefined
      version=tags[0]
      if(recordVersion)facts.push({kind:'version',metric:'文件版本',version,unit:'',range:''})
    }
    // Keep "昨日测试 80 项，4 项失败" in one scope. An unrelated
    // measurement or a new version does not inherit that scope.
    const follow=inTests&&!tests.test(clause)&&/^(?:其中|有|共|还剩|剩余)?\s*(?:[零一二两三四五六七八九十\d]|通过|成功|失败|未通过|未执行|跳过)/.test(clause)
    const score=!uncertain&&!boundary&&inTests&&scoreOf(clause)
    const range=qualifier(score?.prefix??clause)||(follow&&context?.range)||qualifier(title)
    const common={range,version,area:area(clause)||(follow&&context?.area)||area(title),
      subject:subject(clause)||(follow&&context?.subject)||subject(title)}
    if(allPassed.test(clause)&&!subject(clause)&&/均|都|全部|所有/u.test(clause)&&
      /(?:环境|账号|管理员|Chrome|Edge|Firefox|Safari)/u.test(clause))common.subject=''
    const env=environment(clause)||(follow&&context?.env)||environment(title)
    const formats=result?channels(clause):[]
    const suiteName=single(formats)||(inTests||result)&&(suite(clause)||(follow&&context?.suite)||suite(title))
    if(env)common.env=env
    if(suiteName)common.suite=suiteName
    context=tests.test(clause)||follow?common:undefined
    const numbers=uncertain||boundary?[]:score?.numbers||quantities(clause,title,inTests,audit)
    const response=inTests&&!uncertain&&!boundary&&/(?:接口返回|HTTP(?:状态码)?|响应码)\s*[:为]?\s*([1-5]\d\d)(?!\d)/iu.exec(clause)
    if(response)numbers.push({metric:'响应状态码',value:Number(response[1]),unit:'码'})
    const prior=continued&&previous
    previous=undefined
    for(const m of numbers){
      const topic=(m.group===common.subject?'':common.subject)||(/^(笔|单|个订单)$/.test(m.unit)?'订单':'')
      const row={...common,...m,subject:topic,...independent?{independent}:{}}
      // A bare continuation "失败 2 笔" inherits the preceding row name
      // only within a sentence, on the same scale and dimension.
      if(!row.group&&prior?.group&&prior.unit===row.unit&&prior.metric!==row.metric&&
        /^(?:其中)?(?:失败|成功|通过|未执行|未通过)/u.test(clause)&&sameRange(prior,row))row.group=prior.group
      facts.push(row)
      if(numbers.length===1)previous=row
    }
    const observed=!uncertain?observations(clause,diagnostic):[]
    const scoped=result&&(!!env||formats.length>0||!!suiteName)
    // A separate failure sentence is still part of the same result. A
    // numeric partition already records its failures and can support rates.
    const label=result&&!numbers.length&&/^([\p{L}\p{N}._·-]{1,30}(?:组|店|仓库|仓|渠道))\s*(?:导出)?(?:已|未|部分|全部)?(?:通过|失败|执行|跳过|成功)/u.exec(clause)?.[1]
    const verdict=(result||/统计/u.test(title))&&!numbers.length&&
      (label||failure.test(clause)||notRun.test(clause)||allPassed.test(clause)||/部分通过/u.test(clause))
    const state=!uncertain&&!boundary&&(score?.state||verdict&&/部分通过/u.test(clause)&&'未全部通过'||
      conclusion(clause,numbers,inTests||scoped||verdict,scoped)||inTests&&observed.find(fileFailure)?.metric)
    if(state)facts.push({...common,...label?{group:label}:{},kind:'outcome',metric:state==='无缺失'?'缺失':state,state,unit:''})
    for(const fact of observed)facts.push({...common,...fact})
    if(boundary)continue
    for(const finding of findings(clause,pending,diagnostic)){
      // "只取第一页" describes the defect, not the scope of the diagnosis.
      const location=finding.topic==='分页'?range.replace(/第[一1]页\/?/u,'').replace(/\/$/u,''):range
      facts.push({...common,...finding,range:location,...independent?{independent}:{}})
    }
  }
  return facts
}

export function diagnosisClaim(text){
  return measures(text,'原因').some(f=>f.type==='cause'||f.type==='status'&&['复现','原因'].includes(f.topic))
}

// Only an inquiry about an existing result. Never implies permission
// to run an operation, verify a deployment, or accept a delivery.
export const plainResult=s=>/(?:结果|情况|进度)(?:如何|怎么样|怎样|是什么|呢)?[。？！?]?\s*$/u.test(s)
export function receiptMeasures(results,request='',audit){
  const facts=[],seen=new Set()
  const target=single(measureVersions(request))
  const points=measuredPoints(request)
  const quantity=single(points.filter(p=>p.evidence==='count'))
  const recordVersion=points.some(p=>p.evidence==='version')
  for(const r of results||[]){
    if(r?.status!=='done'||r.partial||typeof r.source!=='string'||!r.source.trim()||typeof r.result!=='string'||
      r.receipt?.accepted===false||r.receipt?.state&&r.receipt.state!=='done'||r.receipt?.partial||r.receipt?.paused){
      if(audit)audit.incomplete=true
      continue
    }
    const title=quantity?.title||(plainResult(request)?request:tests.test(request)||tests.test(r.task)?'测试':
      /统计/u.test(request)?request:causeQuestion.test(request)?'原因':'')
    const observed=measures(r.result,title,single(measureVersions(r.task))||target,recordVersion,audit)
    // Review can still cite usable evidence from other members. Automatic
    // completion cannot treat an empty or unverifiable delivery as a vote.
    if(audit&&!observed.length)audit.incomplete=true
    for(const m of observed){
      if(!m.metric)continue
      const key=JSON.stringify([r.memberId||r.source,m])
      if(seen.has(key))continue
      seen.add(key)
      facts.push({...m,source:r.source,run:r.run,memberId:r.memberId,target})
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
    const linked=new Set(message.source.deliveries)
    return receiptMeasures(payload.results.filter(r=>linked.has(r?.source)),payload.request)
  }catch{return []}
}

// A real failure is independent of a summary error. A truthful explanation
// may complete a question, but not a request for a passing verification.
const blocker=m=>['失败','未执行','弃权','未全部通过','文件未生成','文件内容为空'].includes(m.state)
export function outcomeEvidence(results,request=''){
  if(!request||discussion.test(request))return []
  const required=[...statements(request)].join('\n').split(/[,;。\n]/u).filter(s=>!optionalPoint(s))
  const checks=required.filter(needsExecution)
  if(!checks.length)return []
  const requested=versions(required.join('\n'))
  const area=subject(checks.join('\n'))
  return receiptMeasures(results,request).filter(m=>blocker(m)&&
    (!requested.length||requested.includes(m.version))&&
    (!area||!m.subject||area===m.subject)&&
    (!m.range||!/(?:历史|修复前|修改前|之前|上周|上月|昨[天日])/.test(m.range)||qualifier(request)===m.range)
  ).map(({source,memberId,metric,run,version})=>({source,memberId,metric,run,...version?{version}:{}}))
}

const durations={毫秒:1,秒:1000,分钟:60000,小时:3600000}
function unitOf(m){
  if(durations[m.unit])return '毫秒'
  if(m.subject==='订单'&&/^(条|笔|单|个订单)$/.test(m.unit))return '笔'
  if(/^(失败|通过|未执行|总计)$/.test(m.metric)&&/^(项|个)$/.test(m.unit))return '项'
  return m.unit
}
const value=m=>m.value*(durations[m.unit]||1)
const sameRange=(a,b)=>a.range===b.range&&a.version===b.version&&a.area===b.area&&
  (!a.subject||!b.subject||a.subject===b.subject)&&(!a.env||!b.env||a.env===b.env)&&
  (!a.suite||!b.suite||a.suite===b.suite)
const sameNumber=(a,b)=>{
  const x=value(a),y=value(b)
  // Do not merge adjacent large integers through relative epsilon.
  return x===y||!(Number.isInteger(x)&&Number.isInteger(y))&&
    Math.abs(x-y)<=Number.EPSILON*Math.max(x,y)
}
const discrepancy=({source,metric,unit,kind,group})=>({source,metric:group?group+' · '+metric:metric,unit,...kind?{kind}:{}})
const success=m=>['无失败','通过','全部通过'].includes(m.state)

// Index only exact dimensions. Subject, environment and suite can be
// unspecified on one side, so retain the original compatibility checks.
// Unlabelled totals need all groups in scope for safe aggregation.
function scopedRows(rows){
  if(rows.length<16)return claim=>rows.filter(f=>(!claim.group||f.group===claim.group)&&sameRange(f,claim))
  const scopes=new Map(),groups=new Map()
  const key=f=>JSON.stringify([f.range,f.version,f.area])
  const add=(map,k,f)=>{
    if(!map.has(k))map.set(k,[])
    map.get(k).push(f)
  }
  for(const f of rows){
    const scope=key(f)
    add(scopes,scope,f)
    if(f.group)add(groups,scope+f.group,f)
  }
  return claim=>{
    const scope=key(claim)
    const candidates=claim.group?groups.get(scope+claim.group):scopes.get(scope)
    return candidates?.filter(f=>sameRange(f,claim))||[]
  }
}

// Exact names take precedence even if another group happens to have the
// same value. A lone measurement may be repeated without its heading.
function namedRows(rows,claim){
  const exact=rows.filter(r=>r.group===claim.group)
  if(exact.length)return exact
  // A derived count must come from one receipt, one unit and one
  // additive dimension. Never sum parent/child rows, times, rates or
  // repeated observations from different workers.
  if(claim.aggregate&&!claim.group&&rows.length&&!claim.kind&&
    /^(?:笔|单|个订单|条|行|份|项|件)$/u.test(claim.unit)){
    const first=rows[0],suffix=/(店|仓库|仓|组|渠道)$/u.exec(first.group)?.[0]
    if(!suffix||rows.length<2||new Set(rows.map(r=>r.group)).size!==rows.length||
      rows.some(r=>!r.group?.endsWith(suffix)||r.aggregate||r.detail||r.kind||
        r.env!==first.env||r.suite!==first.suite||r.metric!==first.metric||r.subject!==first.subject||r.unit!==first.unit||r.source!==first.source||
        !Number.isSafeInteger(r.value)||/合计|小计|全部|所有|总计|其中/u.test(r.group)))return []
    const sum=rows.reduce((n,r)=>n+r.value,0)
    return Number.isSafeInteger(sum)?[{...first,group:'',value:sum,derivedFrom:rows}]:[]
  }
  if(claim.detail||claim.group||new Set(rows.map(r=>r.group)).size>1)return []
  return rows
}

// Compare rates against a complete partition in one original receipt.
// Never join a total and two subtotals from different workers, dates,
// groups, units or versions, or derive a rate from an absent denominator.
const statistic=m=>!m.kind&&/^(?:条|笔|单|行|个订单|项|个|件|份|人|%)$/u.test(m.unit)
const rate=m=>m.unit==='%'&&['通过','失败'].includes(m.metric)
function rateRows(rows,claim){
  const compatible=rows.filter(f=>statistic(f)&&f.group===claim.group&&f.unit!=='%'&&
    f.env===claim.env&&f.suite===claim.suite&&sameRange(f,claim))
  const results=[]
  const sources=new Map()
  for(const f of compatible){
    if(!sources.has(f.source))sources.set(f.source,[])
    sources.get(f.source).push(f)
  }
  for(const local of sources.values()){
    const total=single(local.filter(f=>['总计','导出','导入'].includes(f.metric)))
    const passed=single(local.filter(f=>f.metric==='通过')),failed=single(local.filter(f=>f.metric==='失败'))
    if(!total?.value||!passed||!failed||passed.value+failed.value!==total.value||
      [total,passed,failed].some(f=>!Number.isSafeInteger(f.value)||f.unit!==total.unit||f.subject!==total.subject))continue
    const part=claim.metric==='通过'?passed:failed
    results.push({...part,unit:'%',value:part.value/total.value*100,derivedFrom:[part,total]})
  }
  return results
}

function unsupported(rows,claim){
  const sources=[...new Set(rows.map(r=>r.source))]
  const label=claim.group||claim.subject||'分项'
  return {kind:'unsupported',metric:label+' · '+(claim.metric||'数量'),unit:claim.unit,
    ...sources.length===1?{source:sources[0]}:{sources}}
}

// A lack of contradictions is not evidence. Only an observation of the
// requested metric (including an explicit zero) can support the answer.
export function pointMeasures(facts,{title,evidence}){
  if(evidence==='version')return facts.filter(m=>m.kind==='version')
  const metric=classify(title),range=qualifier(title),topic=subject(title),version=single(measureVersions(title)),location=area(title)
  const matching=facts.filter(m=>{
    if(range&&m.range!==range||location&&m.area!==location||topic&&m.subject&&topic!==m.subject||version&&m.version!==version)return false
    if(evidence==='test')return m.kind==='outcome'&&m.metric!=='缺失'&&m.state!=='已执行'
    if(evidence!=='count'||metric&&m.metric!==metric)return false
    return m.state==='无缺失'||!m.kind&&!durations[m.unit]&&!/^(?:MB|GB|元|%)$/.test(m.unit)
  })
  if(range||new Set(matching.map(m=>m.range).filter(Boolean)).size>=2)return matching
  return matching.filter(m=>!m.range)
}

// A different subject, scope or unit is not a contradiction, but also
// cannot fill this point. When the report itself is missing, leave that
// gap to evidenceReview instead of requesting a fabricated summary.
export function supportsPoint(facts,body,point){
  if(!facts.length||!['count','version'].includes(point.evidence))return true
  const evidence=pointMeasures(facts,point)
  if(!evidence.length)return true
  const target=single([...new Set(evidence.map(m=>m.version))])
  const claims=pointMeasures(measures(body,point.title,target,point.evidence==='version'),point)
    .filter(c=>!c.independent||unanimous(body))
  const lookup=scopedRows(evidence)
  return claims.length>0&&claims.every(c=>namedRows(lookup(c),c).some(m=>{
    if(c.kind==='version')return c.version===m.version
    if(m.kind||c.kind)return c.state===m.state||m.value===0||c.value===0
    return (!m.unit||!c.unit||unitOf(m)===unitOf(c))&&sameNumber(m,c)
  }))
}

// Reporting an existing result never attests to running a command. Require
// the named observation on both sides before treating the question as done.
export function inquiryAnswered(inquiry,results,request,body){
  const audit={}
  const evidence=receiptMeasures(results,request,audit)
  if(audit.truncated||audit.incomplete)return false
  const relevant=m=>inquiry==='report'?!m.kind||m.kind==='outcome':
    inquiry==='elapsed'?m.metric==='耗时'&&!!durations[m.unit]:
    inquiry==='statistics'?statistic(m)||blocker(m):
    inquiry==='identifier'?m.kind==='identifier'&&m.role!=='预期值':
    inquiry==='diagnostic'?m.type==='cause'||m.type==='status'&&['复现','原因'].includes(m.topic):
    inquiry==='repair'?m.type==='status'&&m.topic==='修复'&&m.direction===-1:
    m.kind==='outcome'&&m.metric!=='缺失'&&m.state!=='已执行'&&m.state!=='弃权'
  // The cause can legitimately name a different component from the
  // symptom. Still match that component between the reply and its source.
  const requested={suite:single(channels(request))||suite(request),env:environment(request),version:single(measureVersions(request)),
    subject:inquiry==='diagnostic'?'':subject(request)}
  const inScope=m=>(!requested.suite||m.suite===requested.suite)&&
    (!requested.env||m.env===requested.env)&&(!requested.version||m.version===requested.version)&&
    (!requested.subject||!m.subject||m.subject===requested.subject)
  const reports=evidence.filter(m=>relevant(m)&&inScope(m))
  if(!reports.length||reports.some(f=>f.contradiction)||inquiry==='statistics'&&!reports.some(statistic))return false
  const version=single([...new Set(reports.map(m=>m.version))])
  const summary=measures(body,request,version,false,audit)
  if(audit.truncated||audit.incomplete)return false
  if(measurementMismatch(evidence,body,request,undefined,{version,summary}))return false
  if(summary.some(m=>m.kind==='identifier')&&!evidence.some(m=>m.kind==='identifier'))return false
  const claims=summary.filter(relevant)
  if(inquiry==='identifier'){
    if(!plainResult(request))return claims.length>0&&!identifierMismatch(reports,claims,{sources:new Set()})
    if(!identifiersCovered(reports,claims))return false
    // An identifier in an export report cannot waive the accompanying
    // counts or failed outcomes, even when the identifier itself matches.
    const result=m=>!m.kind||m.kind==='outcome'
    return completeReport(evidence.filter(m=>result(m)&&inScope(m)),summary.filter(result))
  }
  if(inquiry==='report'){
    const identifier=m=>m.kind==='identifier'&&m.role!=='预期值'
    const ids=evidence.filter(m=>identifier(m)&&inScope(m))
    if(ids.length&&!identifiersCovered(ids,summary.filter(identifier)))return false
  }
  if(inquiry==='diagnostic'){
    const scoped=(f,c)=>sameRange(f,c)&&f.env===c.env&&f.suite===c.suite
    if(claims.some(c=>c.topic==='复现'&&c.direction===1&&!reports.some(f=>f.topic==='复现'&&f.direction===1&&scoped(f,c))))return false
    const proposed=claims.filter(m=>m.type==='cause')
    if(!proposed.length)return claims.some(c=>c.direction===-1&&reports.some(f=>scoped(f,c)&&
      (f.topic===c.topic&&f.direction===c.direction||c.topic==='原因'&&f.direction===0)))
    return proposed.every(c=>reports.some(f=>scoped(f,c)&&f.topic===c.topic&&
      (f.direction===c.direction||c.direction===0&&f.direction===1)))
  }
  if(inquiry==='statistics'||inquiry==='report')return completeReport(reports,claims)
  const matches=(f,c)=>sameRange(f,c)&&f.env===c.env&&f.suite===c.suite&&
    (f.kind?f.metric===c.metric||success(f)&&success(c):f.metric===c.metric&&f.group===c.group&&
      unitOf(f)===unitOf(c)&&sameNumber(f,c))
  return claims.length>0&&claims.every(c=>reports.some(f=>matches(f,c)))&&
    reports.every(f=>!blocker(f)&&f.metric!=='失败'||claims.some(c=>matches(f,c)))
}

function completeReport(reports,claims){
  const covered=new Set(),lookup=scopedRows(reports)
  for(const c of claims){
    const scoped=lookup(c)
    const rows=scoped.filter(f=>f.env===c.env&&f.suite===c.suite&&
      f.kind===c.kind&&f.metric===c.metric&&unitOf(f)===unitOf(c))
    if(c.kind==='outcome'){
      if(!rows.length||rows.some(f=>f.group!==c.group||f.state!==c.state))return false
      // Opposing verdicts for the same named check from separate members
      // remain disputed, even if the leader repeated both lines verbatim.
      if(success(c)&&scoped.some(f=>blocker(f)&&f.env===c.env&&f.suite===c.suite&&
        f.group===c.group&&f.subject===c.subject&&rows.some(r=>r.source!==f.source)))return false
      for(const f of rows)covered.add(f)
      continue
    }
    let matched=namedRows(rows,c)
    if(!matched.length&&rate(c))matched=rateRows(scoped,c)
    if(!matched.length||matched.some(f=>!sameNumber(f,c)||f.contradiction))return false
    for(const row of matched)for(const f of row.derivedFrom||[row])covered.add(f)
  }
  return reports.every(f=>covered.has(f))
}

export function measurementMismatch(facts,body,title='',trace={sources:new Set()},parsed){
  if(!facts?.length||typeof body!=='string')return
  const file=facts.filter(f=>f.kind==='version')
  if(file.length&&/版本|哪一?版/u.test(title)&&file.every(f=>f.version===file[0].version)&&measureVersions(body).some(v=>v!==file[0].version))
    return discrepancy(file[0])
  const target=single(measureVersions(title))||facts[0].target||single([...new Set(facts.map(m=>m.version))])
  const claims=parsed?.version===target?parsed.summary:measures(body,title,target)
  const identifier=identifierMismatch(facts,claims,trace)
  if(identifier)return identifier
  const finding=findingMismatch(facts,claims,body,sameRange,trace)
  if(finding)return finding
  const counts=count.test(title)||/统计/u.test(title),consensus=unanimous(body)
  const totals=facts.filter(f=>!f.kind)
  const lookup=scopedRows(totals)
  let numeric
  for(const m of claims){
    if(m.kind||!m.metric&&!counts)continue
    if(m.independent&&!consensus){trace.independent=true;continue}
    const compatibleMetric=f=>(!m.metric||m.metric===f.metric)&&(!m.unit||unitOf(f)===unitOf(m))
    const scoped=lookup(m)
    let matching=namedRows(scoped.filter(compatibleMetric),m)
    if(!matching.length&&rate(m))matching=rateRows(scoped,m)
    const first=matching[0]
    if(!first){
      // A correct overall count cannot substantiate a new breakdown.
      // Keep unrelated, standalone observations outside this comparison.
      if(!counts||numeric)continue
      const compatible=totals.filter(compatibleMetric)
      if((m.detail||rate(m))&&totals.length)numeric=unsupported(compatible.length?compatible:totals,m)
      else if(compatible.length&&(compatible.some(f=>sameRange(f,m))||
        claims.some(c=>!c.kind&&c!==m&&c.metric===m.metric&&compatible.some(f=>sameRange(f,c)))))
        numeric=unsupported(compatible,m)
      continue
    }
    // Conflicting numeric reports are not votes. A bare number is comparable
    // only when a unique metric, subject and actual unit are known.
    if(matching.some(f=>f.metric!==first.metric||f.subject!==first.subject||
      (m.unit?unitOf(f)!==unitOf(first):f.unit!==first.unit)))continue
    if(matching.some(f=>!sameNumber(first,f))){
      // A review can faithfully quote conflicting figures, but a result
      // cannot be certified automatically while those figures disagree.
      if(parsed)return disagreement(matching)
      if((counts||new Set(matching.map(f=>f.source)).size>1)&&
        (consensus||!matching.every(f=>claims.some(c=>!c.kind&&c.metric===f.metric&&sameRange(c,f)&&c.group===f.group&&
          unitOf(c)===unitOf(f)&&sameNumber(c,f)))))return disagreement(matching)
      for(const f of matching)trace.sources.add(f.source)
      continue
    }
    if(m.contradiction||!sameNumber(first,m.unit?m:{...m,unit:first.unit}))numeric??=discrepancy(first)
    else for(const f of matching)trace.sources.add(f.source)
  }
  const outcomes=facts.filter(f=>f.kind==='outcome')
  const views=discussion.test(title)
  const verdicts=claims.filter(c=>c.kind==='outcome')
  const reported=scopedRows(outcomes),disclosures=scopedRows(verdicts)
  const disclosed=f=>disclosures(f).some(c=>c.group===f.group&&(c.state===f.state||f.state==='未全部通过'&&blocker(c)))
  for(const m of verdicts){
    const matching=reported(m)
    if(m.env&&matching.length&&!matching.some(f=>f.env===m.env)&&success(m))
      return {...discrepancy(matching[0]),metric:m.env+'未核实'}
    for(const f of matching)if(f.env===m.env&&f.suite===m.suite&&(m.state===f.state||success(f)&&success(m)))
      trace.sources.add(f.source)
    if((m.env||m.suite)&&success(m)&&!matching.length){
      const other=outcomes.find(f=>sameRange({...f,suite:'',env:''},m)&&(f.env||f.suite))
      if(other)return discrepancy(other)
    }
    if(m.metric==='缺失'){
      if(matching.some(f=>f.state===m.state))continue
      const reversed=matching.find(f=>f.metric==='缺失')
      if(reversed)return discrepancy(reversed)
      continue
    }
    if(success(m)||m.state==='已执行'){
      const hidden=matching.find(f=>blocker(f)&&(m.state!=='已执行'||f.state==='未执行')&&
        (!disclosed(f)||!views&&(m.state==='全部通过'||m.state==='无失败'&&f.state==='失败')))
      if(hidden)return discrepancy(hidden)
    }
    if(blocker(m)&&!matching.some(blocker)){
      const reversed=matching.find(success)
      if(reversed)return discrepancy(reversed)
    }
  }
  // Omission is local to the requested outcome. Explanations, other
  // numbered points and requests for independent opinions need no consensus.
  if(numeric||!outcomeRequest(title)||views)return numeric
  const point={version:target,range:qualifier(title),subject:subject(title),area:area(title),env:environment(title),suite:suite(title)}
  const omitted=outcomes.find(f=>blocker(f)&&sameRange(f,point)&&!disclosed(f))
  if(omitted)return discrepancy(omitted)
}
