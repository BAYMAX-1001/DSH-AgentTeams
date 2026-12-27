import {prose} from './summary-requirements.js'

// Accept an entire contiguous Markdown table or none of it. In particular
// never inherit units across quotes, fenced examples or a missing cell.
const columns=s=>s.normalize('NFKC').trim().replace(/^\||\|$/gu,'').split('|').map(v=>v.trim())
const dimension=/^(?:门店|店铺|门店名称|分组|组别|地区|区域|类别|类型|渠道|项目|名称|批次|版本|产品|业务线)$/u
const metric=/^(漏单|缺失|漏导|遗漏|受影响|重复|导出|导入|通过|成功|失败|未执行|耗时|用时)(?:数量|总数|笔数|数)?\s*(?:\((笔|条|行|单|人|份|项|件|个|秒|毫秒|分钟|小时)\))?$/u
const number=/^(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(笔|条|行|单|人|份|项|件|个|秒|毫秒|分钟|小时)?$/u
const duration=/^(?:秒|毫秒|分钟|小时)$/u
function measurements(rows){
  const [head,,...data]=rows.map(({line})=>columns(line))
  if(!dimension.test(head[0])||head.length<2||head.length>8||!data.length||data.length>64)return []
  const fields=head.slice(1).map(s=>metric.exec(s))
  if(fields.some(f=>!f)||new Set(fields.map(f=>f[1])).size!==fields.length)return []
  const units=fields.map(f=>f[2]),names=new Set(),observed=[]
  for(const [key,...values] of data){
    if(values.length!==fields.length||!/^[\p{L}\p{N}._·-]{1,32}$/u.test(key)||names.has(key))return []
    names.add(key)
    for(const [i,v] of values.entries()){
      const match=number.exec(v),field=fields[i][1]
      if(!match||!match[2]&&!fields[i][2])return []
      units[i]??=match[2]
      const unit=units[i]
      if(match[2]&&match[2]!==unit||duration.test(unit)!==/^(?:耗时|用时)$/u.test(field))return []
      observed.push(key+field+match[1]+unit)
    }
  }
  return observed
}

export function* reportedLines(text){
  const lines=[...prose(text)]
  for(let i=0;i<lines.length;i++){
    const {line}=lines[i]
    const adjacent=j=>/^\r?\n$/u.test(text.slice(lines[j-1].index+lines[j-1].line.length,lines[j].index))
    if(line.length>16000)continue
    if(!line.includes('|')||!lines[i+1]||!adjacent(i+1)||!lines[i+1].line.includes('|')||
       !/^[\s|:-]+$/u.test(lines[i+1].line)){
      yield line
      continue
    }
    const start=i++,header=columns(line),separator=columns(lines[i].line)
    while(lines[i+1]?.line.includes('|')&&adjacent(i+1))i++
    if(header.length!==separator.length||separator.some(s=>!/^:?-{3,}:?$/u.test(s))||
      i-start>65||lines.slice(start,i+1).some(row=>row.line.length>16000)||
      /^(?:例如|举例|示例|比如|假设|如果)/u.test(lines[start-1]?.line.trim()||'')&&adjacent(start))continue
    yield* measurements(lines.slice(start,i+1))
  }
}
