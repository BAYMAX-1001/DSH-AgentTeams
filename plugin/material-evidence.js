import {citation,publishedReply,replyLines} from './project-references.js'
import {safeForRecall} from './group-memory.js'
import {requestedColumns} from './delivery-check.js'
import {deliveryFiles} from './delivery-evidence.js'
import {versionLabel} from './project-graph.js'
import {veto} from './policy.js'

const clause=/\b(?:REQ[-_]?|R)\d{1,6}\b/giu
const noResult=/(?:示例|举例|计划|建议|待核|无法|尚未|未完成|未通过|未执行|未运行|没有|失败|不支持|未验证|未测试|[?？])/u
const codes=line=>[...line.matchAll(clause)].map(m=>m[0].toUpperCase())

// Only use the already permitted tool excerpt. Neither the source body nor
// the worker response is copied to a second ledger or fed to a different run.
function points(entry){
  const fields=new Set(),ids=new Set(),duplicates=new Set()
  for(const line of replyLines(entry.excerpt||'')){
    if(!safeForRecall(line)||noResult.test(line))continue
    const id=/^\s*(?:[-*#]\s*)?((?:REQ[-_]?|R)\d{1,6})(?=[\s:：、.])/iu.exec(line)?.[1]?.toUpperCase()
    if(id&&ids.has(id))duplicates.add(id)
    if(id)ids.add(id)
    if(!/(?:表头|列名|字段)[^，。,;；]{0,8}(?:包含|包括|为|[:：])/u.test(line)||/不要|排除|不含|忽略|隐藏|删除|移除/u.test(line))continue
    for(const field of requestedColumns(line))if(field.length<=40&&safeForRecall(field))fields.add(field)
    if(fields.size+ids.size>=32)break
  }
  return {fields:[...fields].slice(0,32),ids:[...ids].slice(0,32),duplicates}
}

// A file association requires an immutable, visible publication on the same
// final reply. Comparing a filename or a value in a data row is insufficient.
function publications(db,sid,run,message){
  const files=(message.media||[]).filter(f=>f.type==='file'&&message.fileVersions?.[f.index]&&safeForRecall(f.name))
  if(files.length>16||files.reduce((sum,f)=>sum+f.bytes,0)>12*1024*1024)return []
  return deliveryFiles(db,sid,run,message.key,files).flatMap(f=>{
    const checked=f.inspect()
    if(!checked.digest||checked.problem&&!checked.unverified)return []
    return [{name:f.name,ordinal:message.fileVersions[f.index],headers:checked.headers}]
  })
}

// This attests only to the tool operation on this assignment. There is no
// assertion about test coverage, pass counts, or subsequent external edits.
function receipts(db,team,{run,actor},before){
  const member=db.snapshot(team).agents.find(m=>m.id===actor)
  return db.all("SELECT o.kind,e.name,e.started,e.ended FROM workspace_tool_events e "+
    "JOIN workspace_delivery_operations o ON o.event=e.id JOIN group_deliveries d ON d.run=e.run AND d.request=e.request "+
    "LEFT JOIN workspace_write_proofs w ON w.event=e.id "+
    "WHERE e.run=? AND e.agent=? AND e.state='done' AND d.accepted<=e.started AND e.ended BETWEEN e.started AND ? "+
    "AND (o.kind='test' OR (o.kind='code' AND w.prior!=w.result)) ORDER BY e.id DESC LIMIT 100",run,actor,before)
    .filter(x=>!veto(member,x.name,{}))
}

function namesFile(line,name){
  for(let pos=line.indexOf(name);pos!==-1;pos=line.indexOf(name,pos+name.length)){
    if(!/[\p{L}\p{N}_.-]/u.test(line[pos-1]||'')&&!/[\p{L}\p{N}_.-]/u.test(line[pos+name.length]||''))return true
  }
  return false
}
function correlate({fields,ids,duplicates},lines,outputs,ops,message,multiple){
  const result=[]
  const named=lines=>outputs.filter(f=>lines.some(line=>namesFile(line,f.name)))
  const unique=kind=>{
    const rows=ops.filter(row=>row.kind===kind)
    if(rows.length===1)return rows[0]
  }
  const published=({name,ordinal})=>({file:name,ordinal})
  if(fields.length){
    const tables=(multiple||message.media?.length>1?named(lines):outputs).filter(f=>f.headers?.length===1)
    const table=tables.length===1&&tables[0]
    for(const label of fields){
      const count=table&&table.headers[0].filter(c=>c===label).length
      result.push({kind:'column',label,...table&&published(table),status:count===1?'matched':count===0?'missing':'unknown'})
    }
  }
  for(const label of ids){
    const cited=duplicates.has(label)?[]:lines.filter(line=>{const marks=codes(line);return marks.length===1&&marks[0]===label})
    const files=named(cited)
    const test=cited.some(line=>/测试|回归|用例/u.test(line))&&unique('test')
    const change=cited.some(line=>/变更|已改|已修改|修复|调整/u.test(line))&&unique('code')
    result.push({kind:'clause',label,status:files.length===1||test||change?'linked':'unknown',
      ...files.length===1&&published(files[0]),...test&&{testAt:test.ended},...change&&{changeAt:change.ended}})
  }
  return result
}

export function materialEvidence(flow,r,assignment,items,group){
  const {db}=flow,{run}=assignment
  let outputs,operations
  return items.map(({name,status,pin,current,proof})=>{
    const item={name,status}
    if(!pin)return item
    item.version=versionLabel(pin.stamp)
    if(status==='changed')item.current=versionLabel(current)
    if(status!=='read')return item
    const {id,entry,at}=proof,completeAt=entry.completeAt||at
    item.reference=id
    const requirements=points(entry)
    const message=publishedReply({...assignment,entry},group,null,db)
    if(!message||message.time<completeAt||db.get('SELECT 1 FROM group_workflow_runs WHERE run=? AND current=0',run))return item
    // A comparison may cite two versions in one sentence. Link the reply
    // to both, but only attribute a specific output on an unambiguous line.
    const cited=[...replyLines(message.text)].filter(line=>line.includes(citation(id))&&!noResult.test(line))
    if(cited.length)Object.assign(item,{cited:true,source:message.key})
    const lines=cited.filter(line=>line.match(/【资料#/gu)?.length===1)
    const checks=requirements.fields.length||requirements.ids.length
    if(!checks&&(!lines.length||!message.media?.length))return item
    outputs??=publications(db,r.session,run,message)
    if(!checks){
      const files=outputs.filter(f=>lines.some(line=>namesFile(line,f.name)))
      if(files.length)item.files=files.map(({name,ordinal})=>({name,ordinal}))
      return item
    }
    operations??=receipts(db,r.team,assignment,message.time)
    const links=correlate(requirements,lines,outputs,operations.filter(x=>x.started>=completeAt),message,items.length>1)
    if(links.length)Object.assign(item,{source:message.key,points:links})
    return item
  })
}
