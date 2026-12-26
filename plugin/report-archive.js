import {readFile,realpath} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {need,field} from './store.js'
import {projectAction} from './browser-modules.js'

async function current(room,p){
  const r=await room.workspace.checkSource(field(p.session,128))
  need(r?.kind==='team'&&r.active&&!r.pending&&!r.archived&&!r.denied&&r.bindingId===p.bindingId&&r.team===p.team,
    '请从当前团队主会话查看资料')
  return r
}

export async function projectLookup(room,p){
  need(['projectIndex','saveModules','classifyModule','locate','impact'].includes(p.op),'未知项目操作')
  return projectAction(room,await current(room,p),p)
}

const scope=r=>JSON.stringify([r.workspaceId,r.workspace,r.team])
const exists=(db,name)=>!!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",name)
const allowed=['report.html','report.md','evidence.json','design.md','cases.md']
// Legacy records are never re-enqueued. Re-check both workspace and binding
// before returning any text, including files written before qa_deliveries.
export async function acceptanceLibrary(room,p){
  const r=await current(room,p),db=room.db,args=[scope(r),r.session,r.bindingId]
  const checks=exists(db,'browser_checks')
  const owner="scope=? AND json_extract(summary,'$.session')=? AND json_extract(summary,'$.bindingId')=?"
  if(p.name||p.id){
    const id=field(p.id,64),name=p.name
    need(/^[a-zA-Z0-9_-]+$/.test(id)&&allowed.includes(name),'请指定有效的报告文件')
    if(['cases.md','design.md'].includes(name)&&exists(db,'qa_documents')){
      const doc=db.get('SELECT cases_md,design_md FROM qa_documents WHERE scope=? AND session=? AND binding=? AND id=?',...args,id)
      if(doc)return {text:name==='cases.md'?doc.cases_md:doc.design_md}
    }
    const row=checks&&db.get('SELECT summary FROM browser_checks WHERE '+owner+' AND id=?',...args,id)
    need(row&&JSON.parse(row.summary).design,'本次报告不属于当前会话或文件不可用')
    const stored=exists(db,'browser_report_text')&&db.get('SELECT content AS text FROM browser_report_text WHERE id=? AND name=?',id,name)
    if(stored)return stored
    const path=resolve(db.base,'browser-reports',id,name)
    const file=await realpath(path).catch(()=>null)
    need(file&&file===join(await realpath(db.base),'browser-reports',id,name),'报告文件已移除或位置已变化')
    const text=await readFile(file,'utf8')
    need(scope(await current(room,p))===scope(r),'工作区已切换，请重新选择')
    return {text}
  }
  const page=Number.isSafeInteger(p.page)&&p.page>=0&&p.page<100000?p.page:0
  const parts=[],params=[]
  if(exists(db,'qa_deliveries')){
    parts.push('SELECT id,checked,content FROM qa_deliveries WHERE scope=? AND session=? AND binding=?')
    params.push(...args)
  }
  if(checks){
    parts.push("SELECT id,coalesce(json_extract(summary,'$.started'),0) AS checked,json_object('id',id,'status',json_extract(summary,'$.status'),'mode',json_extract(summary,'$.mode'),'started',json_extract(summary,'$.started'),'rounds',json_array_length(summary,'$.rounds')) AS content FROM browser_checks WHERE "+owner+
      (parts.length?' AND NOT EXISTS(SELECT 1 FROM qa_deliveries d WHERE d.id=browser_checks.id)':''))
    params.push(...args)
  }
  const empty={items:[],more:false}
  if(!parts.length)return empty
  let sql='SELECT content FROM ('+parts.join(' UNION ALL ')+')'
  if(p.run||p.anchor){
    if(!exists(db,'qa_assignments'))return empty
    sql+=' WHERE id IN (SELECT id FROM qa_assignments WHERE scope=? AND session=? AND binding=? AND '+(p.run?'task':'anchor')+'=?)'
    params.push(...args,field(p.run||p.anchor,256))
  }
  const rows=db.all(sql+' ORDER BY checked DESC,id DESC LIMIT 11 OFFSET ?',...params,page*10)
  return {items:rows.slice(0,10).map(x=>JSON.parse(x.content)),more:rows.length>10}
}
