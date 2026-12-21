import {field,need} from './store.js'

// Scopes are scheduling hints in the project workspace. They never grant
// permission to write a file, nor do they lock aliases, tools or other projects.
const pathKey=s=>s.normalize('NFC').toLowerCase()
export function normalizeScopes(value=[]){
  need(Array.isArray(value)&&value.length<=16,'请提供最多 16 个项目相对路径')
  const paths=new Map()
  for(const item of value){
    const raw=field(item,300).replaceAll('\\','/')
    need(!/^[/~]|[<>:"|?*\x00-\x1f]/.test(raw),'请使用项目内相对路径，不支持绝对路径或通配符')
    const parts=raw.split('/').filter(x=>x&&x!=='.')
    need(parts.every(x=>!/[. ]$/.test(x)&&!/^(?:con|nul|aux|prn|com\d|lpt\d)(?:\.|$)/i.test(x)),'写入范围不能包含上级目录或无效的 Windows 路径')
    const path=parts.join('/')||'.'
    if(!paths.has(pathKey(path)))paths.set(pathKey(path),path)
  }
  return [...paths.values()]
}

function covers(a,b){
  return a==='.'||a===b||b.startsWith(a+'/')
}
export function overlap(a,b){
  for(const left of a.writeScopes){
    for(const right of b.writeScopes){
      const x=pathKey(left),y=pathKey(right)
      if(covers(x,y))return right
      if(covers(y,x))return left
    }
  }
}

// The public task identity stays fixed. Only the evidence key changes when a
// branch is reworked. Projects created before this format use the original id.
export const stageKey=n=>n.slot.replace(/-\d+$/,'-'+n.version)
export const outputPath=(run,p,n)=>'deliverables/'+run.slice(0,8)+'/member-'+(p.nodes.indexOf(n)+1)+'-v'+n.version
export const label=n=>n.claimed?n.name:'待认领（原 '+n.name+'）'
export const upstream=(p,n)=>n.depends.map(slot=>p.nodes.find(node=>node.slot===slot))
export function restoreNodes(nodes){
  for(const n of nodes){
    n.slot??=n.id+'-执行任务-1'
    n.claimed??=true
    n.revision??=1
    n.writeScopes??=[]
  }
  for(const n of nodes)n.depends??=n.after.map(name=>nodes.find(parent=>parent.name===name).slot)
  return nodes
}
export function planText(p){
  const reason=p.nodes.find(n=>n.addedRound===p.round)?.appendReason
  return (reason?'追加原因 · '+reason+'\n':'')+p.nodes.map(n=>(n.archived?'已完成 · ':'')+label(n)+' · '+n.todo+(n.after.length?'（等待 '+n.after.join('、')+'）':'')+
    (n.writeScopes.length?' · 计划写入 '+n.writeScopes.join('、'):'')+(n.reason?' · '+n.reason:'')).join('\n')
}
export function stageInfo(n,a){
  return JSON.stringify({name:a.name,model:a.model,provider:a.provider,phase:'执行任务',after:n.after,todo:n.todo,
    version:n.version,round:n.round||1,assignmentSlot:n.slot})
}
export function project(db,run){
  const p=db.get('SELECT * FROM projects WHERE run=?',run)
  if(p)p.nodes=restoreNodes(JSON.parse(p.nodes))
  return p
}
export function saveNodes(db,p){
  need(db.sql('UPDATE projects SET nodes=?,revision=revision+1 WHERE run=? AND revision=?',JSON.stringify(p.nodes),p.run,p.revision).changes,
    '任务进度已变更，请刷新后重试')
}
export function pending(db,p,snap){
  let seq=db.get('SELECT coalesce(max(seq),0) n FROM stages WHERE run=?',p.run).n
  for(const n of p.nodes){
    const a=snap.agents.find(a=>a.id===n.id)
    db.sql("INSERT OR IGNORE INTO stages VALUES(?,?,?,?,'pending',NULL,0,?,?,NULL)",p.run,stageKey(n),a.id,++seq,Date.now(),stageInfo(n,a))
  }
}
export function bumpWindow(db,d){
  if(db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workspace_tasks'"))
    db.sql("UPDATE workspace_tasks SET revision=revision+1,updated=? WHERE thread=?",Date.now(),d.id)
}

// A queued message is addressed to a person. Never silently move it to a
// replacement, and never start a second assignment in the same worker session.
export function taskRows(db,d,p,editable,executions){
  const rows=new Map(d.stages.map(s=>[s.slot,s]))
  const assigned=new Map(p.nodes.filter(n=>!n.archived&&n.claimed).map(n=>[n.id,n]))
  const busy=new Set(d.stages.filter(s=>s.state==='stopping').map(s=>s.agent))
  if(editable){
    for(const m of db.all("SELECT src,dst FROM project_mail WHERE run=? AND round=? AND state IN ('queued','answered')",p.run,p.round)){
      busy.add(m.src)
      busy.add(m.dst)
    }
  }
  // Use only current membership and enabled status here. Polling a board must
  // not load every profile's memory or expose a newly added role to an old run.
  const live=new Set(editable?db.all(
    "SELECT r.agent FROM roster r JOIN profiles a ON a.id=r.agent JOIN profiles t ON t.id=r.team "+
    "WHERE r.team=? AND a.kind='agent' AND json_extract(a.data,'$.enabled')=1 AND r.agent<>json_extract(t.data,'$.leader') "+
    "AND json_extract(t.data,'$.leader')=?",d.snapshot.id,d.snapshot.leader).map(r=>r.agent):[])
  const roster=d.snapshot.agents.filter(a=>a.id!==d.snapshot.leader&&live.has(a.id))
  const state=n=>rows.get(stageKey(n))?.state
  const canEdit=n=>editable&&!n.archived&&!n.workerState&&state(n)==='pending'&&!rows.get(stageKey(n)).attempt&&(!n.claimed||!busy.has(n.id))
  // Completed main steps may still write a corrected result to integrate mail.
  const mayWrite=n=>!n.archived&&(state(n)!=='done'||n.claimed&&busy.has(n.id))
  return new Map(p.nodes.map(n=>{
    const canAssign=canEdit(n)
    const worker=!!executions&&editable&&n.claimed&&!n.archived
    const canStop=worker&&!n.workerState&&state(n)==='running'&&executions.get(n.id)?.slot===stageKey(n)
    const stopped=worker&&n.workerState==='stopped'&&state(n)==='stopped'&&!executions.has(n.id)
    const workerCandidates=stopped?roster.filter(a=>!assigned.has(a.id)&&!busy.has(a.id)&&!executions.has(a.id)).map(a=>a.id):[]
    const candidates=canAssign?roster.filter(a=>{
      const current=assigned.get(a.id)
      return !current||current!==n&&n.claimed&&canEdit(current)&&roster.some(a=>a.id===n.id)
    }).map(a=>a.id):[]
    const conflicts=[]
    if(mayWrite(n))for(const peer of p.nodes){
      if(peer===n||!mayWrite(peer))continue
      const path=overlap(n,peer)
      if(path)conflicts.push(label(peer)+' · '+path)
    }
    return [stageKey(n),{slot:n.slot,stageSlot:stageKey(n),agent:n.id,name:n.name,held:n.held,claimed:n.claimed,
      revision:n.revision,writeScopes:n.writeScopes,conflicts,canAssign,candidates,depends:n.depends,
      version:n.version,archived:!!n.archived,outputPath:outputPath(p.run,p,n),
      canStop,canRetry:stopped&&live.has(n.id),canReassign:!!workerCandidates.length,workerCandidates}]
  }))
}

export function changeTask(db,d,p,cmd,validate){
  const row=d.stages.find(s=>s.phase==='执行任务'&&s.slot===cmd.slot)
  need(row?.canAssign,'只能调整未启动且没有待处理来信的任务，请刷新后重试')
  const node=p.nodes.find(n=>n.slot===row.slot)
  const before=label(node),changed=new Set([node])
  let title
  if(cmd.op==='scopes'){
    need(Array.isArray(cmd.writeScopes),'请提供要写入的文件或目录')
    node.writeScopes=normalizeScopes(cmd.writeScopes)
    title=before+' 更新计划写入范围 · '+(node.writeScopes.join('、')||'未声明')
  }else if(cmd.op==='release'){
    need(node.claimed,'此任务尚未认领')
    node.claimed=false
    node.held=false
    title=before+' 释放任务，等待认领'
  }else{
    const claim=cmd.op==='claim'
    need(claim?!node.claimed:cmd.op==='assign'&&node.claimed,'认领或改派状态已变化，请刷新后重试')
    const target=claim?(cmd.target??node.id):cmd.target
    need(row.candidates.includes(target),'请选择可接手任务的团队执行成员')
    const other=p.nodes.find(n=>!n.archived&&n.claimed&&n.id===target)
    const assign=(task,id)=>{
      const member=d.snapshot.agents.find(a=>a.id===id)
      validate(member)
      Object.assign(task,{id,name:member.name,claimed:true})
      changed.add(task)
    }
    if(other)assign(other,node.id)
    assign(node,target)
    title=claim?node.name+' 认领任务':other?before+' 与 '+node.name+' 互换任务':before+' 的任务改派给 '+node.name
  }
  refreshAssignments(db,d,p,changed)
  return title+' · '+node.todo.slice(0,150)
}

export function refreshAssignments(db,d,p,changed){
  for(const n of p.nodes){
    const after=upstream(p,n).map(label)
    if(!changed.has(n)&&after.every((name,i)=>name===n.after[i]))continue
    n.after=after
    n.revision++
    const member=d.snapshot.agents.find(a=>a.id===n.id)
    const info=stageInfo(n,member)
    need(db.sql("UPDATE stages SET agent=?,info=?,ts=? WHERE run=? AND slot=? AND state='pending'",n.id,info,Date.now(),p.run,stageKey(n)).changes,
      '任务进度已变更，请刷新后重试')
  }
}
