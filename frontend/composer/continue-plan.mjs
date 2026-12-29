// Derive one next action per live plan. Only identifiers and revision tokens
// cross a refresh. Never infer completion from a member's progress text.
function uncertainPlanRun144(p){
  const r=p?.receipt,writes=p?.execution?.monitor?.checkpoint?.writes
  return !!(r?.operationOutcome?.state==='unknown'||r?.state==='unconfirmed'||r?.mayRecheckWrites&&!r.recovery?.allowed||
    r?.recovery?.unknown>0||writes?.unconfirmed||writes?.drifted)
}

function planContinuations144(data){
  if(!data?.canPost||!data.workflows?.length)return []
  const rows=new Map(),holds=new Map(),result=[]
  for(const p of data.projects||[])if(p.workflow&&p.run)rows.set(p.run,rows.has(p.run)?null:p)
  for(const h of data.workControls||[])if(h.mode!=='release')holds.set(h.anchor,h)
  for(const w of data.workflows){
    const s=w.snapshot,f=w.focus
    if(!s||!w.id||!w.version||!w.tasks.length||w.archived||w.state==='discarded'||s.state==='done'||f?.notice==='已归档')continue
    const work=holds.get(w.anchor)
    const match=t=>{
      const p=rows.get(t.run)
      if(p&&p.workflow===w.id&&p.node===t.id&&p.anchor===w.anchor&&p.thread===t.thread&&!p.receipt?.nextRun)return p
    }
    const tasks=w.tasks.filter(t=>!t.supersededBy&&(t.run||t.status!=='cancelled'))
    const todo=s.todos.find(t=>!t.actions?.includes('resumePending'))||s.todos[0]
    const files=w.state==='active'?tasks.filter(t=>!t.run&&t.fileTicket):[]
    const file=files.find(t=>t.id===todo?.node)||files[0]
    // Archiving a reminder does not close the plan. Keep a manual check
    // available without re-opening the archived question or failed branch.
    if(data.inboxArchive?.[w.anchor]?.archived&&(!file||work||w.held||w.draft.length||
      w.policy?.unknown||todo&&!todo.actions?.includes('resumePending')))continue
    const add=(kind,reason,p,wait)=>{
      const r=p?.receipt
      const fileWaits=wait&&files.map(t=>({fileNode:t.id,fileTicket:t.fileTicket}))
      const token=JSON.stringify([w.id,w.anchor,w.version,kind,f?.phase,f?.revision,f?.stamp,
        work?.version,todo?.id,p?.run,p?.thread,r?.version,fileWaits])
      result.push({w,kind,reason,p,work,todo,token,wait,fileWaits})
    }
    const check=tasks.find(t=>t.run&&!['running','recovering','approval','queued'].includes(t.status)&&uncertainPlanRun144(match(t)))
    if(check){
      add('check','步骤 '+check.id+' · 先核对操作回执',match(check))
      continue
    }
    if(work||w.held){
      const simple=work?.mode==='hold'&&work.version&&!work.confirmation&&work.scope==='all'&&
        !work.inFlight&&!work.activeCalls&&!work.released?.length&&!w.draft.length&&
        tasks.every(t=>!t.run||['running','approval','queued','done'].includes(t.status))
      add(simple?'release':'hold',work?.inFlight?'等待在途写入完成':work?.mode==='halt'?'已停止，需确认解除':
        work?.confirmation?'暂停中，需确认授权':'计划已暂停')
      continue
    }
    if(s.state==='stopped')continue
    const paused=tasks.find(t=>{const r=match(t)?.receipt;return r?.paused&&r.version&&r.actions?.includes('continue')})
    if(paused){
      add('branch','步骤 '+paused.id+' · 已暂停',match(paused))
      continue
    }
    if(w.draft.length||w.policy?.unknown){add('review',s.reason);continue}
    const blocked=todo&&!todo.actions?.includes('resumePending')&&todo
    if(blocked){
      const p=blocked.run&&match(tasks.find(t=>t.run===blocked.run)||{})
      if(blocked.kind==='advance'&&f?.following&&f.accepted&&f.next?.length===1&&f.stamp&&s.todos.length===1)
        add('advance','已验收 · 推进到 '+f.next[0].id)
      else if(p&&['failed','input','approval'].includes(blocked.kind))add(blocked.kind,blocked.reason,p)
      else if(p&&p.dispatchState==='failed')add('summary',blocked.reason,p)
      else add(blocked.choice?'choice':'review',blocked.reason)
      continue
    }
    if(file&&!w.progress?.blocked&&!w.basis?.error&&tasks.every(t=>!t.run||['running','done'].includes(t.status))){
      const scope=files.length>1?'复查 '+files.length+' 项文件等待 · ':''
      add('pending',scope+'步骤 '+file.id+' · '+file.reason,null,file)
      continue
    }
    if(s.running||tasks.some(t=>t.run&&t.status!=='done'))continue
    if(w.progress?.blocked||w.basis?.error){add('review',w.basis?.error||w.progress.message||s.reason);continue}
    if(w.state==='active'&&tasks.length&&(tasks.some(t=>!t.run)||s.done===s.total))
      add('pending',s.reason||'等待调度')
  }
  return result
}

// A click cannot sign an approval, accept a delivery or retry a failed run.
// Route those to the matching versioned decision in the main conversation.
function continueAction144(target,items=[]){
  const {kind,w,p,work,todo}=target
  const f=w.focus
  const plan={id:w.id,version:w.version}
  if(kind==='pending')return {api:'groupWorkflow',body:{...plan,op:'resumePending',pendingOnly:true,
    ...target.fileWaits?.length>1?{fileWaits:target.fileWaits}:target.fileWaits?.[0],
    phase:f?.phase,revision:f?.revision}}
  if(kind==='advance')return {api:'groupWorkflow',body:{...plan,op:'advanceStep',pendingOnly:true,phase:f.phase,revision:f.revision,stamp:f.stamp,target:f.next[0].id}}
  if(kind==='release')return {api:'groupWork',body:{resumePlanId:w.id,anchor:w.anchor,version:work.version,op:'release'}}
  if(kind==='branch')return {api:'groupControl',body:{run:p.run,thread:p.thread,version:p.receipt.version,op:'continue'}}
  if(kind==='hold'&&work)return {hold:work.anchor}
  if(kind==='check'||kind==='failed')return {run:p.run,check:kind==='check'}
  const selected=kind==='approval'?items.find(i=>i.approval&&i.project.run===p.run):
    kind==='input'?items.find(i=>(i.questions||[i]).some(q=>q.askRun===p.run)):
    kind==='summary'?items.find(i=>i.summaryKey===p.run):
    kind==='choice'?items.find(i=>i.choice?.source===todo.source):null
  const item=selected||items.find(i=>i.plan?.id===w.id)
  return item?{id:item.id}:{workflow:w.id}
}

export { uncertainPlanRun144, planContinuations144, continueAction144 }
