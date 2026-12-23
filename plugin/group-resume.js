import {gate} from './policy.js'
import {sensitive} from './group-review.js'
import {resumeReadOnly} from './resume-runtime.js'

// A new RPC may only continue an acknowledged worker in the same DSH
// branch. Never use a failure string (or model output) as replay authority.
const reasons=new Map([
  ['TIMEOUT','模型请求超时'],['STEP_TIMEOUT','成员单步超时'],['IDLE_TIMEOUT','成员无进展超时'],
  ['STREAM_CLOSED','响应流关闭'],['NETWORK','连接异常'],['SERVER','服务暂不可用'],
  ['RATE_LIMIT','请求限流'],['EMPTY_RESPONSE','模型未返回内容'],['INTERRUPTED','服务恢复']
])
export const resumeReason=code=>reasons.get(code)

function eligible(control,task,member,stage,source,tools){
  const {db,room}=control,{run,id,snap,parentSession:sid}=task
  const row=control.row(sid,run)
  if(!row||row.thread!==id||row.team!==snap.id||row.member!==member.id||row.parent||
     row.waiting||row.member===snap.leader||!['running','recovering'].includes(row.status)||
     control.isPaused(sid,run)||control.isStopped(sid,run))return false
  const group=room.group,root=group.current(sid)
  if(row.kind==='group'){
    if(row.sender!==snap.leader||!row.command.startsWith('["group",')||
      !db.get("SELECT 1 FROM group_dispatches WHERE run=? AND session=? AND binding=? AND anchor=? AND state='pending'",
        run,sid,root.bindingId,row.anchor))return false
  }else if(row.kind!=='mention'||!row.command.startsWith('["user",'))return false

  group.validateExecution(task,member)
  const live=db.snapshot(snap.id),current=live.agents.find(a=>a.id===member.id)
  const lead=live.agents.find(a=>a.id===snap.leader)
  if(!lead?.enabled||!current?.enabled||live.revision!==snap.revision||current.revision!==member.revision||
      lead.revision!==snap.agents.find(a=>a.id===snap.leader)?.revision||gate(db,snap,member))return false
  const retries=Math.min(snap.retries,member.retries,live.retries,current.retries,3)
  if(!Number.isInteger(retries)||stage.attempt<1||stage.attempt>retries)return false
  const input=group.review.input(row)
  if(!input||sensitive.test(input.text)||group.review.spec(run)?.acceptance?.some(x=>sensitive.test(x))||
     !group.workflow.replay.unchanged(sid,'m:'+input.seq)||row.anchor&&!group.workflow.replay.unchanged(sid,row.anchor))return false
  if(db.get(`SELECT 1 FROM group_notes WHERE run=?
    UNION ALL SELECT 1 FROM group_jobs WHERE parent=?
    UNION ALL SELECT 1 FROM group_mail WHERE srcRun=? OR dstRun=?
    UNION ALL SELECT 1 FROM group_main_handoffs WHERE run=?
    UNION ALL SELECT 1 FROM group_replacements WHERE previousRun=?
    UNION ALL SELECT 1 FROM messages WHERE thread=? AND json_extract(data,'$.kind') IN ('reply','intervention')`,
    run,run,run,run,run,run,id))return false
  const evidence=db.all('SELECT state,name,request FROM workspace_tool_events WHERE run=?',run)
  if(evidence.some(e=>e.state!=='done'||!resumeReadOnly(e.name)))return false
  if(tools!=null&&tools!==evidence.filter(e=>e.request===source.requestId).length)return false
  const [active,other]=db.all('SELECT agent,request,state FROM stages WHERE run=?',run)
  return !other&&active?.agent===member.id&&active.state==='running'&&active.request===stage.request&&
    !!db.get(`SELECT 1 FROM group_deliveries d JOIN links l ON l.session=d.branch
      WHERE d.run=? AND d.request=? AND d.accepted IS NOT NULL AND d.branch=? AND l.thread=? AND l.agent=?`,
      run,source.requestId,source.sessionId,id,member.id)
}

export function mayContinue(control,task,member,stage,source){
  if(!source||!reasons.has(source.reason)||!Number.isSafeInteger(source.endSeq)||!Number.isSafeInteger(source.tools))return false
  try{return eligible(control,task,member,stage,source,source.tools)}catch{return false}
}

// A crash may separate persistence of the DSH turn and the team receipt.
// Reopen for inspection only. Runtime must find the recorded request; it
// cannot post a new turn without a separately verified continuation.
export function mayInspect(control,id,run){
  const {db}=control
  const record=db.get(`SELECT t.snapshot,j.payload,s.agent,s.request,s.attempt,d.branch
    FROM threads t JOIN jobs j ON j.thread=t.id AND j.run=t.run
    JOIN stages s ON s.run=t.run AND s.state='running'
    JOIN work_times w ON w.run=s.run AND w.slot=s.slot AND w.agent=s.agent AND w.request=s.request AND w.ended IS NULL
    JOIN group_deliveries d ON d.run=t.run AND d.request=s.request
    WHERE t.id=? AND t.run=? AND t.status='recovering' AND d.accepted IS NOT NULL`,id,run)
  if(!record)return false
  try{
    const snap=JSON.parse(record.snapshot),input=JSON.parse(record.payload)
    const member=snap.agents.find(a=>a.id===record.agent)
    return member&&input.target===member.id&&input.mode==='work'&&
      eligible(control,{id,run,snap,parentSession:input.parentSession},member,record,
        {requestId:record.request,sessionId:record.branch})
  }catch{return false}
}
