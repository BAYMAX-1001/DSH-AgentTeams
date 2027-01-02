import {gate,veto} from './policy.js'
import {sensitive} from './group-review.js'
import {resumeReadOnly} from './resume-runtime.js'
import {readTask} from './work-intent.js'

// A new RPC may only continue an acknowledged worker in the same DSH
// branch. Never use a failure string (or model output) as replay authority.
const reasons=new Map([
  ['TIMEOUT','模型请求超时'],['STEP_TIMEOUT','成员单步超时'],['IDLE_TIMEOUT','成员无进展超时'],
  ['STREAM_CLOSED','响应流关闭'],['NETWORK','连接异常'],['SERVER','服务暂不可用'],
  ['RATE_LIMIT','请求限流'],['EMPTY_RESPONSE','模型未返回内容'],['INTERRUPTED','服务恢复']
])
export const resumeReason=code=>reasons.get(code)

export function retryLimit(team,member){
  const n=Math.min(team.retries,member.retries,3)
  return Number.isInteger(n)&&n>=0?n:null
}

// Only null means all checks passed. The diagnostic codes never authorize
// a follow-up. Recheck the live state after waiting and at admission.
function blocker(control,task,member,stage,source,inspect,saved=false){
  const {db,room}=control,{run,id,snap,parentSession:sid}=task
  const row=control.row(sid,run)
  if(!row||row.thread!==id||row.team!==snap.id||row.member!==member.id||
     !['running','recovering'].includes(row.status))return 'identity'
  if(row.waiting)return 'approval'
  if(control.isPaused(sid,run)||control.isStopped(sid,run))return 'held'
  if(row.parent||row.member===snap.leader)return 'scope'
  const group=room.group,root=group.current(sid)
  if(row.kind==='group'){
    if(row.sender!==snap.leader||!row.command.startsWith('["group",')||
      !db.get("SELECT 1 FROM group_dispatches WHERE run=? AND session=? AND binding=? AND anchor=? AND state='pending'",
        run,sid,root.bindingId,row.anchor))return 'scope'
  }else if(row.kind==='mention'&&row.command.startsWith('["workflow",')){
    // The original, still-current read-only node can continue in its own
    // branch. Reruns, repairs and unconfirmed revisions are separate work.
    const node=group.workflow.step(run)
    if(!node?.current||!readTask(node)||node.repairOf||node.supersededBy||
      row.command!==JSON.stringify(['workflow',node.workflow,node.node]))return 'scope'
    const plan=group.workflow.read(node.workflow)
    if(plan.binding!==root.bindingId||plan.draft.length||plan.state!=='active'||
      !group.workflow.replay.unchanged(sid,plan.anchor)||node.acceptance.some(x=>sensitive.test(x)))return 'input'
    group.workflow.materials.check(plan,node,group.workflow.runs(plan.id))
  }else if(row.kind!=='mention'||!row.command.startsWith('["user",'))return 'scope'

  group.validateExecution(task,member)
  const live=db.snapshot(snap.id),current=live.agents.find(a=>a.id===member.id)
  const lead=live.agents.find(a=>a.id===snap.leader)
  if(!lead?.enabled||!current?.enabled||live.revision!==snap.revision||current.revision!==member.revision||
      lead.revision!==snap.agents.find(a=>a.id===snap.leader)?.revision||gate(db,snap,member))return 'identity'
  const before=retryLimit(snap,member),now=retryLimit(live,current)
  // The last admitted turn can have a completed reply waiting to be
  // collected. Reading it consumes no RPC and grants no extra retry.
  if(before===null||now===null||!Number.isSafeInteger(stage.attempt)||stage.attempt<1)return 'evidence'
  const limit=Math.min(before,now)
  if(stage.attempt>limit+(inspect?1:0))return limit?'exhausted':'disabled'
  const input=group.review.input(row)
  if(!input||sensitive.test(input.text)||group.review.spec(run)?.acceptance?.some(x=>sensitive.test(x))||
     !group.workflow.replay.unchanged(sid,'m:'+input.seq)||row.anchor&&!group.workflow.replay.unchanged(sid,row.anchor))return 'input'
  if(db.get(`SELECT 1 FROM group_notes WHERE run=?
    UNION ALL SELECT 1 FROM group_jobs WHERE parent=?
    UNION ALL SELECT 1 FROM group_mail WHERE srcRun=? OR dstRun=?
    UNION ALL SELECT 1 FROM group_main_handoffs WHERE run=?
    UNION ALL SELECT 1 FROM group_replacements WHERE previousRun=?
    UNION ALL SELECT 1 FROM messages WHERE thread=? AND (json_extract(data,'$.kind')='intervention'
      OR (?=0 AND json_extract(data,'$.kind')='reply'))`,
    run,run,run,run,run,run,id,+saved))return 'handoff'
  const evidence=db.all('SELECT e.state,e.name,e.request,e.agent,e.started,e.ended,d.accepted,d.branch,p.stamp,f.stamp computed '+
    'FROM workspace_tool_events e LEFT JOIN group_deliveries d ON d.run=e.run AND d.request=e.request '+
    'LEFT JOIN workspace_workflow_proofs f ON f.event=e.id AND f.run=e.run AND f.request=e.request AND f.branch=d.branch '+
    'LEFT JOIN workspace_read_proofs p ON p.event=e.id WHERE e.run=?',run)
  // A stale/missing receipt in an earlier attempt must not disappear when
  // a later attempt contains no tools. An audit without a ledger also stops.
  const audited=db.get("SELECT count(*) n FROM events WHERE thread=? AND action='调用工具'",id).n
  if(audited>evidence.length||evidence.some(e=>e.agent!==member.id||e.branch!==source.sessionId||!e.accepted||
    e.state!=='done'||!e.ended||e.ended<e.started))return 'unconfirmed'
  // A completed private computation may be collected only for this exact
  // RPC. It never grants permission to rerun a tool or send a continuation.
  if(evidence.some(e=>e.name!=='group_progress'&&!resumeReadOnly(e.name)&&
      !(inspect&&e.name==='workflow'&&e.request===stage.request&&/^[a-f0-9]{64}$/.test(e.computed)&&
        !veto(member,'workflow',{})&&!veto(current,'workflow',{}))))return 'sideEffects'
  if(evidence.some(e=>['read','read_image'].includes(e.name)&&!e.stamp))return 'readChanged'
  const reports=evidence.filter(e=>e.name==='group_progress')
  if(reports.length||db.get('SELECT 1 FROM group_progress WHERE run=?',run)){
    if(veto(member,'group_progress',{})||veto(current,'group_progress',{}))return 'identity'
    const receipts=db.get(`SELECT count(*) n,count(*) FILTER(WHERE json_extract(d.details,'$.blocker') IS NOT NULL
        OR m.item IS NOT NULL) invalid FROM group_progress_receipts c
        JOIN group_progress p ON p.run=c.run AND p.request=c.source
        LEFT JOIN group_progress_details d ON d.run=p.run AND d.request=p.request
        LEFT JOIN group_marks m ON m.session=? AND m.item='p:'||p.rowid WHERE c.run=?`,sid,run)
    if(receipts.invalid||receipts.n!==reports.length)return 'unconfirmed'
  }
  if(!inspect){
    const currentTools=evidence.filter(e=>e.request===source.requestId)
    if(source.tools!==currentTools.length||(source.reports??0)!==currentTools.filter(e=>e.name==='group_progress').length)
      return 'evidence'
  }
  const [active,other]=db.all('SELECT agent,request,state FROM stages WHERE run=?',run)
  return !other&&active?.agent===member.id&&active.state===(saved?'done':'running')&&active.request===stage.request&&
    !!db.get(`SELECT 1 FROM group_deliveries d JOIN links l ON l.session=d.branch
      WHERE d.run=? AND d.request=? AND d.accepted IS NOT NULL AND d.branch=? AND l.thread=? AND l.agent=?`,
      run,source.requestId,source.sessionId,id,member.id)?null:'receipt'
}

export function resumeBlocker(control,task,member,stage,source){
  if(!source||!reasons.has(source.reason)||!Number.isSafeInteger(source.endSeq)||source.endSeq<0||
    !Number.isSafeInteger(source.tools)||source.tools<0||!Number.isSafeInteger(source.steps)||source.steps<0)return 'evidence'
  try{return blocker(control,task,member,stage,source,false)}catch{return 'identity'}
}

export function collectionBlocker(control,task,member,stage,branch){
  try{return blocker(control,task,member,stage,{requestId:stage.request,sessionId:branch},true)}
  catch{return 'identity'}
}

// A crash may separate persistence of the DSH turn and the team receipt.
// Reopen for inspection only. Runtime must find the recorded request; it
// cannot post a new turn without a separately verified continuation.
export function inspectionBlocker(control,id,run,canInspect=true){
  const {db}=control
  const record=db.get(`SELECT t.snapshot,j.payload,s.agent,s.request,s.attempt,d.branch,s.state,s.result,s.slot
    FROM threads t JOIN jobs j ON j.thread=t.id AND j.run=t.run
    JOIN stages s ON s.run=t.run
    JOIN work_times w ON w.run=s.run AND w.slot=s.slot AND w.agent=s.agent AND w.request=s.request
    JOIN group_deliveries d ON d.run=t.run AND d.request=s.request
    WHERE t.id=? AND t.run=? AND t.status='recovering' AND d.accepted IS NOT NULL
      AND ((s.state='running' AND w.ended IS NULL) OR (s.state='done' AND w.ended>=w.started AND w.error IS NULL))`,id,run)
  if(!record)return 'receipt'
  try{
    const snap=JSON.parse(record.snapshot),input=JSON.parse(record.payload)
    const member=snap.agents.find(a=>a.id===record.agent)
    if(!member||input.target!==member.id||input.mode!=='work')return 'scope'
    if(record.state==='done'){
      // A crash between committing the only stage and sealing its thread.
      // Flow.ask will reuse this exact slot and still apply final approval.
      const replies=db.all(`SELECT seq,data FROM messages WHERE thread=? AND json_extract(data,'$.run')=?
        AND json_extract(data,'$.kind')='reply'`,id,run)
      if(record.slot!==member.id+'-直接对话-1'||replies.length!==1||!record.result?.trim()||
        !control.room.group.workflow.replay.unchanged(input.parentSession,'m:'+replies[0].seq))return 'receipt'
      const reply=JSON.parse(replies[0].data)
      if(reply.agentId!==member.id||reply.sessionId!==record.branch||reply.text!==record.result||
        reply.provider!==member.provider||reply.model!==member.model)return 'receipt'
      return blocker(control,{id,run,snap,parentSession:input.parentSession},member,record,
        {requestId:record.request,sessionId:record.branch},true,true)
    }
    if(!canInspect)return 'receipt'
    return collectionBlocker(control,{id,run,snap,parentSession:input.parentSession},member,record,record.branch)
  }catch{return 'identity'}
}
