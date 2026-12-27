import {reportedLines} from './summary-tables.js'

// Read the original characters before the numeric parser normalizes units,
// quotes and Unicode. An identifier is never a count, even when all digits.
const field=/(?:订单|交易|流水|运单|发票|客户|商品|用户|工单|合同|退款|物流|批次)(?:编?号|编码|ID)|编号|单号/iu
const row=/首行|末行|第[一二三四五六七八九十\d]+行/u
const expected=/预期|期望|应(?:当|该)?(?:为|是|显示|保留)|原(?:始)?值/u
const observed=/实际|实测|导出后|变成|变为/u
const literal=/[a-zA-Z0-9０-９](?:[a-zA-Z0-9０-９_.-]{0,78}[a-zA-Z0-9０-９])?/gu
const ignored=/例如|举例|示例|比如|假设|如果|建议|是否|可能|疑似|尚未|待核|无法|不能确认|[?？]/u
const leading=/前导[零0]/u
const lost=/丢失|丢了|缺失|缺少|去掉|去除|被删|未保留|没(?:有)?保留|省略|消失|不见/u
const noLoss=/(?:未|没(?:有)?|无)(?:丢失|被删|去除|缺失)/u
const retained=/保留|正常|完整|还在/u
const dimensions=['field','row','env','suite','area','version','range']
const matchRow=s=>row.exec(s)?.[0].replace(/^第[一1]行$/u,'首行')
const identifierMention=s=>leading.test(s)||(field.test(s)||row.test(s))&&/[0-9０-９]/u.test(s)
export const identifierClaim=s=>identifierFacts(s,()=>({})).length>0

// Strip formatting only around a single literal, never a quoted assertion.
const unquote=s=>s.replace(/[\x60“「"']([a-zA-Z0-9０-９_.-]{1,80})[\x60”」"']/gu,'$1')
  .replace(/\x60[^\x60]*\x60|“[^”]*”|「[^」]*」|"[^"]*"|\*\*/gu,'')
function valueOf(plain){
  for(const m of plain.matchAll(literal)){
    const raw=m[0],left=plain.slice(0,m.index).trim(),right=plain.slice(m.index+raw.length)
    if(!/[0-9０-９]/u.test(raw)||/^(?:[a-zA-Z0-9０-９_-]|\.[a-zA-Z0-9０-９]|\s*(?:笔|条|项|个|行|单|秒|元|%))/u.test(right))continue
    if(!field.test(left)&&!row.test(left)&&!expected.test(left)&&!observed.test(left))continue
    if(/(?:号|编码|ID|行|是|为|预期值?|期望值?|原值|实际值?|实测|变成了?|显示|保留了?|得到|输出|导出|结果|[:：=])$/iu.test(left))
      return {raw,role:expected.test(left)?'预期值':'实际值'}
  }
}

export function identifierFacts(text,scope){
  if(!identifierMention(text))return []
  const facts=[]
  for(const line of reportedLines(text)){
    if(/^(?:例如|举例|示例|比如|假设|如果)/u.test(line.trim()))continue
    for(const sentence of unquote(line).split(/[。；;！!]/u)){
      let prior
      for(const part of sentence.split(/[，,、]|(?<=\d)\s*(?=实际|实测)/u)){
        if(ignored.test(part)){prior=undefined;continue}
        const name=field.exec(part)?.[0],position=matchRow(part)
        const value=valueOf(part)
        const zero=leading.test(part)&&!expected.test(part)
        if(!value&&!zero){prior=undefined;continue}
        // Only adjacent expected/actual pairs and a following statement
        // about leading zeroes may share the preceding field and row.
        const previous=prior&&(!name||name===prior.field)&&(!position||position===prior.row)?prior:undefined
        const context={field:name||previous?.field||'',row:position||previous?.row||''}
        for(const [k,v] of Object.entries(scope(part)))context[k]=v||previous?.[k]||''
        if(!context.field&&!context.row&&!zero)continue
        const add=(role,raw)=>facts.push({...context,kind:'identifier',role,raw,unit:'',
          metric:(context.env||'')+context.row+context.field+(role==='前导零'?'前导零'+raw:role)})
        if(value){
          add(value.role,value.raw)
          if(previous?.role==='预期值'&&value.role==='实际值'&&dimensions.every(k=>previous[k]===context[k])&&
            /^0\d+$/u.test(previous.raw)&&previous.raw.replace(/^0+/u,'')===value.raw.replace(/^0+/u,'')){
            if(previous.raw===value.raw)add('前导零','保留')
            else if(previous.raw.length>value.raw.length)add('前导零','丢失')
          }
        }
        if(zero){
          if(noLoss.test(part))add('前导零','保留')
          else if(lost.test(part))add('前导零','丢失')
          else if(retained.test(part))add('前导零','保留')
        }
        prior={...context,...value}
      }
    }
  }
  return facts
}

// Only carry the original source and a descriptive label into a correction.
// Do not copy the raw identifier to the notice or persist it in metadata.
export function identifierMismatch(facts,claims,trace){
  const rows=facts.filter(f=>f.kind==='identifier')
  if(!rows.length)return
  const positions=new Map()
  for(const f of rows){
    if(!f.row)continue
    if(!positions.has(f.row))positions.set(f.row,[])
    positions.get(f.row).push(f)
  }
  for(const c of claims.filter(f=>f.kind==='identifier')){
    const candidates=c.row?positions.get(c.row)||[]:rows
    const local=candidates.filter(f=>dimensions.every(k=>!c[k]||f[k]===c[k]))
    const matches=local.filter(f=>f.role===c.role)
    const group=matches.length?matches:local.length?local:rows
    if(!matches.length||matches.some(f=>f.raw!==c.raw)){
      const sources=[...new Set(group.map(f=>f.source))]
      if(sources.length>1)return {kind:'disagreement',sources,metric:c.metric,unit:''}
      const metric=matches.length?matches[0].metric:c.metric+'未核实'
      return {kind:'finding',source:sources[0],metric,unit:''}
    }
    for(const f of matches)trace.sources.add(f.source)
  }
}

// A receipt can describe more fields than the question needs. A matching
// statement still has to account for each member's identifier evidence.
export function identifiersCovered(reports,claims){
  const trace={sources:new Set()}
  return claims.length>0&&!identifierMismatch(reports,claims,trace)&&
    reports.every(f=>trace.sources.has(f.source))
}
