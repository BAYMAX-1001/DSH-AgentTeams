import {need} from './store.js'
import {latestProgress} from './group-progress.js'

// Duplicate assignment detection is local to the question. File ownership
// is checked separately when every kind of group run is recorded.
export function checkAssignments(group,{sid,binding,anchor},tasks){
  const assigned=new Set()
  function include(member,text,spec,parts,existing){
    if(!text)return
    if(!parts?.file&&!parts?.image){
      const key=JSON.stringify([member,text.trim().replace(/。$/u,'').trimEnd(),spec?.acceptance||[]])
      need(existing||!assigned.has(key),'同一成员已有相同分工，请沿用原任务或补充要求')
      assigned.add(key)
    }
  }
  // Called inside the dispatch transaction, after exact request replay.
  const rows=group.db.all("SELECT d.run,s.member,s.thread FROM group_dispatches d "+
    "JOIN team_session_runs s ON s.run=d.run JOIN threads t ON t.id=s.thread AND t.run=d.run "+
    "WHERE d.session=? AND d.binding=? AND d.anchor=? AND d.state='pending' "+
    "AND t.status IN ('queued','running','recovering','approval') "+
    "AND NOT EXISTS(SELECT 1 FROM group_replacements r WHERE r.previousRun=d.run)",sid,binding,anchor)
  for(const row of rows){
    const input=group.review.input(row)
    if(input&&!group.control.isStopped(sid,row.run)&&group.workflow.replay.unchanged(sid,'m:'+input.seq))
      include(row.member,input.text,group.review.spec(row.run),input,true)
  }
  for(const t of tasks)include(t.member.id,t.text,t.spec,t.parts,false)
}

// Derive the narrow revision scope from the original numbered conditions,
// never from a member-supplied instruction, title or unnumbered claim.
export function gapsFor(checks=[]){
  const failed=[],missing=[]
  checks.forEach(({passed},i)=>{
    if(passed===false)failed.push(i+1)
    if(passed==null)missing.push(i+1)
  })
  if(failed.length||missing.length)return {...failed.length?{failed}:{},...missing.length?{missing}:{}}
}
export function recheckText(gaps){
  return [gaps.failed&&'只修正未通过的第 '+gaps.failed.join('、')+' 项',
    gaps.missing&&'补齐第 '+gaps.missing.join('、')+' 项证据',
    '已通过项仅核对是否受影响，仍按原编号逐项报告'].filter(Boolean).join('。')+'。'
}

export function gapReason(gaps){
  if(!gaps)return
  return [gaps.failed&&'第 '+gaps.failed.join('、')+' 项未通过',
    gaps.missing&&'第 '+gaps.missing.join('、')+' 项缺少证据'].filter(Boolean).join('，')
}

// Review hints are evidence, never permissions. Keep conflicts compact by
// referencing one-based checks in results rather than repeating claims.
export function conflictsFor(results,prior=[]){
  const claims=new Map(),active=new Set(results.map(r=>r.run))
  for(const {run,checks} of [...prior,...results]){
    for(const [i,{item,passed}] of (checks||[]).entries()){
      if(passed==null)continue
      if(!claims.has(item))claims.set(item,{passed:[],failed:[]})
      claims.get(item)[passed?'passed':'failed'].push({run,check:i+1})
    }
  }
  return [...claims.values()].filter(c=>c.failed.length&&c.passed.length&&
    [...c.passed,...c.failed].some(r=>active.has(r.run))&&new Set([...c.passed,...c.failed].map(r=>r.run)).size>1)
}
export function coordination(db,sid,binding,{anchor,results,priorResults,followups}){
  const issues=[],changes=[]
  for(const {run,checks,status,source} of results){
    if(!source&&status!=='blocked')continue
    const gaps=gapsFor(checks)
    const blocker=latestProgress(db,sid,run)?.blocker
    if(gaps||blocker)issues.push({run,...gaps,...blocker?{lastBlocker:blocker}:{}})
  }
  const conflicts=conflictsFor(results,priorResults)
  for(const {source,kind} of followups||[]){
    if(kind!=='note')continue
    const note=db.get('SELECT n.run,n.status FROM group_addenda a JOIN group_notes n ON a.note=n.id '+
      'WHERE a.session=? AND a.binding=? AND a.anchor=? AND a.source=?',sid,binding,anchor,source)
    const deliveredTo=['done','delivered'].includes(note?.status)&&[...results,...priorResults||[]].some(r=>r.run===note.run)?note.run:undefined
    changes.push({source,deliveredTo,review:deliveredTo?'核对成员是否已落实':'未确认送达本批成员，核对受影响分工'})
  }
  if(issues.length||conflicts.length||changes.length)
    return {...issues.length?{issues}:{},...conflicts.length?{conflicts}:{},...changes.length?{changes}:{}}
}
