// All detail views are mounted on demand in the team root's composer.
// Persist neither answer drafts nor cross-room log pages in the plugin.
function recoveryFacts143(p,t){
  const q=t?.quality||p?.quality,r=p?.receipt||{},m=p?.execution?.monitor||{}
  const unmet=q?.criteria?.filter(c=>!c.passed)||[]
  const first=unmet.find(c=>c.passed===false)||unmet[0]
  const stale=q?.status==='stale',quality=!!q&&q.status!=='passed'
  const unknown=r.operationOutcome?.state==='unknown'
  const reason=quality?(stale?q.issues?.[0]||'交付版本已变化，请重新核验。':
    first?.evidence||q.issues?.[0]||'没有收到可核验的逐项结论。'):
    (r.detail!==r.label&&r.detail)||p?.dispatchIssue?.message||t?.reason||m.detail||r.detail||'暂无明确的失败原因，请核对执行日志。'
  const warn=r.recovery?.unknown>0||m.checkResults||unknown||
    m.checkpoint?.writes?.unconfirmed||p?.execution?.tools?.some(x=>x.state==='interrupted'||x.state==='running')
  const advice=[]
  if(warn){
    advice.push('先在「完整日志」找出最后一次有回执的操作，再核对文件或外部结果。工具返回成功不代表所有修改都已核实。')
    if(!quality)advice.push('结果不明时不会重发原命令。可以让负责人根据现有记录梳理待核对项，或用自定义回答补充你已核实的结果。')
  }
  if(stale)advice.push('先核对最新交付和上游版本。需要重新检查时，在其他操作中预览重跑范围。')
  else if(quality){
    advice.push('已有核验结果时，选「补充并重验」，逐项填写实测结果和核对位置。可附截图。复验不会重新执行原步骤。')
    if(q.status==='failed')advice.push('确认现有交付可以采用时，选「人工验收并继续」。如果仍有缺陷，先向负责人说明需要修正的内容。')
    else advice.push('尚未实际验证时，请让负责人安排核实，再决定是否通过。')
  }else{
    const hint=warn?m.advice:r.advice||m.advice
    if(hint)advice.push(hint)
    if(r.actions?.includes('remaining'))advice.push('有部分工作已经完成时，核对回执后选「仅继续剩余工作」，明确还要完成的部分。')
    else if(r.actions?.includes('retry')&&!warn)advice.push('确认原操作可重复且阻塞已解除后，再单独重试。')
    if(r.actions?.includes('reassign'))advice.push('成员能力或可用性不合适时，选「改派」并填写交接要求。')
    if(!advice.length)advice.push('先对照实际执行记录与要求，再用自定义回答告诉负责人还需要核实什么。')
  }
  return {q,quality,reason,first,unmet,warn,advice:[...new Set(advice)]}
}

function RunLog143({sid,data,p}){
  const {run,thread}=p
  const [path,move]=useState([null]),[page,setPage]=useState(null),[rev,reload]=useState(0)
  const before=path.at(-1)
  const root=useRef(null)
  useEffect(()=>{
    let active=true
    setPage(null)
    if(root.current)root.current.scrollTop=0
    const live=()=>active&&activeFlow75(sid,data)?.projects?.some(x=>x.run===run&&x.thread===thread&&x.execution?.task!==null)
    if(!live()){setPage({error:'分工已变化，请重新打开日志。'});return}
    api('groupExecutionLog',{session:sid,bindingId:data.bindingId,team:data.team,run,thread,before})
      .then(result=>{
        if(!live())return
        if(!Array.isArray(result?.events))throw Error('未收到执行记录。')
        setPage(result)
      }).catch(e=>{if(live())setPage({error:e.message||'未能读取执行记录。'})})
    return ()=>{active=false}
  },[sid,data.bindingId,data.team,run,thread,before,rev])
  const latest=()=>{move([null]);reload(x=>x+1)}
  return h('section',{className:'at143-log',role:'region','aria-label':'完整执行日志'},
    box('at143-log-nav',
      span('at9-fill',page?.error?'加载失败':page?'第 '+path.length+' 页 · 共 '+page.total+' 条':'读取执行日志…'),
      path.length>1&&btn('较新',()=>move(path.slice(0,-1)),'at9-link at143-newer',!page),
      page?.before!=null&&btn('更早',()=>move([...path,page.before]),'at9-link at143-older'),
      btn(page?.error?'重试':'刷新',latest,'at9-link at143-refresh',!page)),
    page?.error&&box('at9-error',page.error),
    page?.truncated&&box('at9-subtle','此分工的早期日志未保留，以下为可查记录。'),
    page?.events?.length===0&&box('at9-subtle','未记录到可展示的执行事件。'),
    h('div',{ref:root,className:'at143-log-list',tabIndex:0,role:'list','aria-label':'执行事件，最近在前'},
      ...(page?.events||[]).map((e,i)=>h('div',{key:i,role:'listitem','data-level':e.level},
        h('time',{title:e.at?format(e.at):''},e.at?new Date(e.at).toLocaleTimeString('zh-CN',{hour12:false}):'—'),
        box('',h('b',null,e.label),e.attempt>1&&span('at9-subtle',' · 第 '+e.attempt+' 次'),
          Number.isFinite(e.elapsedMs)&&span('at9-subtle',' · '+elapsed(e.elapsedMs)),
          e.detail&&box('at9-subtle',e.detail))))))
}

function RecoveryDetails143({sid,data,p,t}){
  const [view,show]=useState('')
  const {q,quality,reason,first,unmet,advice,warn}=recoveryFacts143(p,t)
  const r=p?.receipt||{},m=p?.execution?.monitor
  const row=(name,value)=>value!=null&&value!==''&&box('at143-fact',h('b',null,name),span('',value))
  const label=quality?(q.status==='pending'?'待核验':q.status==='stale'?'需复验':'未通过'):'失败原因'
  const actual=()=>{
    const reply=r.replySeq!=null&&data.group?.find(x=>x.key==='m:'+r.replySeq&&x.kind==='reply'&&x.run===p.run&&
      x.agent===p.member&&x.thread===p.thread&&!x.deleted&&!x.edited)
    return box('at143-facts',
      row('任务',t?.duty||t?.task||p?.execution?.task||p?.title),
      row('接单',r.acceptedAt?format(r.acceptedAt):r.accepted?'成员已接单':null),
      row('执行情况',[r.label,elapsed(p?.execution?.elapsedMs??r.elapsedMs),m?.attempt>0&&'第 '+m.attempt+' 次尝试'].filter(Boolean).join(' · ')),
      row('工具调用',Number.isFinite(r.toolCount)?r.toolCount+' 次':null),
      r.recovery&&(r.recovery.confirmed>0||r.recovery.unknown>0)&&row('操作回执','已确认 '+r.recovery.confirmed+' 次 · 未确认 '+r.recovery.unknown+' 次'),
      warn&&row('结果核对','工具返回成功与实际修改是否已核实分别统计。缺少回执不能推断成功或失败。'),
      m?.checkpoint&&workerCheckpoint(m),
      ...(r.supplements||[]).map(n=>row('已补充',n.text)),
      row('最后成功',m?.lastSuccess),row('最近进展',m?.lastProgressAt&&format(m.lastProgressAt)),
      m&&workerActivity(p,m,true,at=>at?format(at):''),
      reply?.text&&h('details',null,h('summary',null,'成员交付原文'),box('at9-plain',reply.text)),
      !reply?.text&&!m&&!r.label&&box('at9-subtle','没有可核对的执行回执，无法推断实际结果。'),
      q?.criteria?.length>0&&h('strong',null,'验收依据 · '+(q.author||'本次记录')),
      ...(q?.criteria||[]).map((c,i)=>h('div',{key:i},row(c.passed===true?'通过':c.passed===false?'未通过':'待核验',c.item),
        box('at9-subtle',c.evidence||'未提供实际核验结果'))))
  }
  const options=[['cause','失败原因'],['actual','实际执行'],['advice','解决建议'],['log','完整日志']]
  return box('at143-diagnosis',
    h('div',{className:'at143-reason',title:reason},h('b',null,label+' · '),
      !quality&&r.operationOutcome?.state==='unknown'&&r.label===reason?'操作结果未确认，已阻止重复执行':reason,
      unmet.length>1&&'（共 '+unmet.length+' 项待处理）'),
    h('div',{className:'at143-views',role:'group','aria-label':'核对失败详情'},
      ...options.map(([key,title])=>h('button',{key,type:'button','aria-pressed':view===key,className:'at9-link at143-view-'+key,
        onClick:()=>show(view===key?'':key)},title))),
    view&&h('div',{className:'at143-detail at143-body-expanded'},
      view==='log'?p?.thread&&p?.run?h(RunLog143,{key:p.run,sid,data,p}):box('at9-subtle','没有关联到可查的分工记录。'):
      view==='actual'?actual():
      view==='advice'?h('ol',null,...advice.map((a,i)=>h('li',{key:i},a))):
      box('at143-facts',row('期望',first?.item||t?.task||p?.execution?.task),
        row(quality?'验收记录':'执行回执',reason),
        ...unmet.filter(c=>c!==first).map((c,i)=>h('div',{key:i},row('期望',c.item),row('验收记录',c.evidence||'暂无依据'))),
        !quality&&m?.detail!==reason&&row('执行日志',m?.detail),
        !quality&&r.detail!==reason&&row('失败记录',r.detail),
        warn&&box('at9-subtle','存在未确认的操作，请核实结果后再继续。'))))
}

// An open-ended response is not proof of acceptance. Route it through
// DSH's normal compose/send path with the original scope visible to the user.
function RecoveryFooter143({sid,data,item,later,answerRef}){
  const {plan,project,clarify}=item
  const [target,choose]=useState('')
  const tasks=plan?.tasks.filter(t=>recoverableQuality(t)||failedExecution(t))||[]
  if(plan&&!tasks.length&&!plan.progress?.blocked&&!(plan.focus?.following&&stepDecision(plan)))return null
  if(!clarify&&!plan&&!['blocked','failed','interrupted'].includes(project?.status)&&project?.receipt?.state!=='unconfirmed')return null
  const t=tasks.find(t=>t.run===target)||tasks[0]
  const p=t?data.projects.find(p=>p.run===t.run&&(!t.thread||p.thread===t.thread)&&
    (!p.workflow||p.workflow===plan.id)&&(!p.node||p.node===t.id)):project
  return h(RecoveryReply143,{sid,data,p,t,plan,clarify,tasks,choose,later,answerRef})
}

function RecoveryReply143({sid,data,p,t,plan,clarify,tasks,choose,later,answerRef}){
  const [text,write]=useState(''),[error,report]=useState('')
  const [images,attach]=useState([]),[busy,setBusy]=useState(false)
  const field=useRef(null),lock=useRef(false),origin=useRef(null)
  const step=t?.stageId||t?.id
  const title=clarify?'问题「'+roundExcerpt37(clarify.text||'')+'」':plan?'计划「'+roundExcerpt37(plan.goal||'')+'」'+(step?' · 步骤 '+step:''):
    '分工「'+roundExcerpt37(p?.execution?.task||p?.title||p?.name||'')+'」'
  const ticket=JSON.stringify([sid,data.bindingId,data.team,data.leader,p?.run,p?.thread,p?.receipt?.version,
    clarify?.key,clarify?.intent?.updatedAt,plan?.id,plan?.version,t?.run,t?.quality?.version])
  const change=(next,pictures)=>{
    if(!next&&!pictures.length)origin.current=null
    else if(!origin.current)origin.current=ticket
    write(next);attach(pictures);report('')
  }
  useEffect(()=>{
    answerRef.current=run=>{
      if((text||images.length)&&run!==(t?.run||p?.run))return report('请先处理当前步骤的回答。')
      if(run!==t?.run&&tasks.some(a=>a.run===run))choose(run)
      if(!text.trim())write('请只根据已有日志和回执，列出已确认的结果、未确认的操作和建议核对的位置。不要执行命令、写入文件或重新派单。')
      field.current?.focus()
    }
    return ()=>{answerRef.current=null}
  })
  const put=async()=>{
    if(busy||lock.current||!text.trim()&&!images.length)return
    lock.current=true
    let sent=false
    try{
      const live=activeFlow75(sid,data),input=facade(sid),state=input?.state.getSnapshot()
      if(!live?.canPost||live.leader!==data.leader||live.bindingId!==data.bindingId||live.team!==data.team)
        throw Error('会话已变化，请重新核对。')
      if(origin.current&&origin.current!==ticket)throw Error('分工已更新，请清空后重新核对。')
      if(clarify&&!live.group.some(m=>m.key===clarify.key&&!m.deleted&&!m.edited&&m.version===clarify.version&&
          m.intent?.updatedAt===clarify.intent?.updatedAt&&contract93(live,m)?.clarify))throw Error('问题已更新，请重新核对。')
      if(plan&&!live.workflows?.some(w=>w.id===plan.id&&w.version===plan.version&&(!t||w.tasks.some(a=>
        a.run===t.run&&!a.supersededBy&&a.quality?.version===t.quality?.version))))throw Error('计划已更新，请重新核对。')
      if(p&&!live.projects.some(x=>x.run===p.run&&x.thread===p.thread&&x.receipt?.version===p.receipt?.version&&!x.receipt?.nextRun))
        throw Error('分工已更新，请重新核对。')
      if(state?.phase!=='plain'||state.draft||state.occurrences?.length||state.attachmentIds?.length||
        input.draftSnapshot?.quotes?.length||input.editor?.isComposing?.())throw Error('请先处理主会话中已有的草稿或附件。这里的回答已保留。')
      const anchor=clarify?.key||plan?.anchor||p?.anchor
      const linked=anchor&&topics79(sid,live).some(item=>item.key===anchor)
      const message='关于'+title+'，我的补充是\n'+(text.trim()||'请查看附图。')
      const files=images.map(({data,mediaType},i)=>new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],
        '回答-'+(i+1)+'.jpg',{type:mediaType}))
      const service=ctx.conversation
      if(files.length&&(!service?.createDrafts||!input.addAttachments))throw Error('当前 DSH 不支持添加图片，请更新后重试。')
      // Register images on explicit send only. Inline images are serialized
      // by the native composer under the same checks as ordinary prompts.
      const drafts=files.length?service.createDrafts(sid,files,false):[]
      try{
        if(drafts.length!==files.length||drafts.some(a=>a.kind!=='image')||
          drafts.length&&!input.addAttachments(drafts.map(a=>a.id)))throw Error('图片未完整加入，未发送。')
        const snapshot=input.state.getSnapshot()
        if(snapshot.draft||!input.insertText(message,{start:0,end:0,draftRev:snapshot.draftRev}))throw Error('草稿已变化，请重新核对。')
      }catch(e){
        for(const a of drafts){
          if(input.state.getSnapshot().attachmentIds?.includes(a.id))input.removeAttachment(a.id)
          service.releaseDraftAttachment(a.id)
        }
        throw e
      }
      if(linked)chooseTarget79(sid,anchor,live)
      // Place each picture chip before DSH checks the draft revision. Waiting
      // for the ordinary paste effect can otherwise invalidate the send.
      const missing=drafts.flatMap((a,i)=>input.state.getSnapshot().occurrences?.some(o=>isPicture(o)&&o.ref===a.id)?[]:
        [{source:imageSource,ref:a.id,label:'附图'+(i+1),clipboardText:imageLabel(i+1)}])
      if(missing.length&&input.addReferences&&!input.addReferences(missing))
        throw Error('图片已加入主会话，请核对草稿后发送。')
      const ready=input.state.getSnapshot()
      await new Promise(resolve=>setTimeout(resolve,0))
      if(!field.current||facade(sid)!==input||!activeFlow75(sid,data)?.canPost||!sameDraft96(ready,input.state.getSnapshot())||
        input.editor?.isComposing?.())throw Error('草稿或会话已变化，请核对后发送。')
      if(ready.phase!=='plain'||!ready.draft||drafts.some(a=>!ready.attachmentIds?.includes(a.id)))
        throw Error('请在主会话核对回答及图片，未自动发送。')
      input.submit(undefined,'click')
      sent=true
      later?.()
    }catch(e){report(e.message||'无法发送，请检查主会话草稿后重试。')}
    finally{if(!sent)lock.current=false}
  }
  return box('at143-reply',
    tasks.length>1&&h('select',{'aria-label':'回答对应步骤',value:t.run,disabled:busy||!!text||images.length>0,
      onChange:e=>choose(e.target.value)},...tasks.map(a=>h('option',{key:a.run,value:a.run},'步骤 '+(a.stageId||a.id)+' · '+(data.members.find(m=>m.id===a.member)?.name||a.id)))),
    box('at143-input',
      h(EvidenceImages143,{compact:true,images,onChange:next=>change(field.current?.value??text,next),onBusy:setBusy}),
      h('textarea',{ref:field,rows:1,maxLength:4000,value:text,'aria-label':'自定义回答',placeholder:'请输入回答',
        onChange:e=>change(e.target.value,images),
        onKeyDown:e=>{
          if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent?.isComposing&&!e.isComposing&&e.keyCode!==229){
            e.preventDefault();e.stopPropagation();put()
          }
        }}),
      h('button',{type:'button',className:'at143-send','aria-label':'发送回答',title:'发送给负责人，Shift + Enter 换行',
        onClick:put,disabled:busy||!text.trim()&&!images.length},glyph('send'))),
    error&&h('div',{role:'alert',className:'at9-error'},error))
}
// When replay is unsafe, give the owner concrete ways to resolve the
// reminder without manufacturing a new task or changing the failed receipt.
function BlockedOptions143({sid,data,p,t,plan,later,answerRef,offer=node=>node}){
  const [choice,select]=useState(null),[error,report]=useState(''),[busy,setBusy]=useState(false)
  const lock=useRef(false)
  if(!data.canPost)return box('at9-subtle','当前会话只读，请由有权限的用户处理。')
  const r=p?.receipt,anchor=p?.anchor||'r:'+p?.run,mark=data.inboxArchive?.[anchor]
  const archive=!plan&&!p?.workflow&&mark&&!mark.archived&&['blocked','interrupted','failed'].includes(p?.status)
  const begin=op=>{report('');select({op,run:p?.run,version:r?.version,anchor,stamp:mark?.version,revision:mark?.revision})}
  const cancel=()=>{report('');select(null)}
  const submit=async()=>{
    if(lock.current)return
    setBusy(true);lock.current=true;report('')
    try{
      const live=activeFlow75(sid,data),row=live?.projects?.find(x=>x.run===choice.run&&x.thread===p.thread)
      if(!live?.canPost||live.team!==data.team||live.bindingId!==data.bindingId||!row||row.member!==p.member||
        row.status!==p.status||row.receipt?.nextRun||row.receipt?.version!==choice.version||choice.run!==p.run)
        throw Error('分工已变化，请重新核对。')
      const scope={session:sid,team:data.team,bindingId:data.bindingId}
      if(choice.op==='archive'){
        const current=live.inboxArchive?.[choice.anchor]
        if(!archive||anchor!==choice.anchor||!current||current.archived||current.version!==choice.stamp||current.revision!==choice.revision)
          throw Error('待办已更新，请重新核对。')
        await api('archiveInbox',{...scope,anchor,op:'archive',version:choice.stamp,revision:choice.revision})
      }else{
        if(choice.op!=='verify'||!row.receipt?.mayVerify||!choice.version)throw Error('当前分工无法只读核对。')
        await api('groupControl',{...scope,thread:p.thread,run:p.run,member:p.member,version:choice.version,op:'verify',confirmed:true})
      }
      await refresh(sid,true)
      if(activeFlow75(sid,data))later?.()
    }catch(e){report(e.message||'提交失败，请重新核对。')}
    finally{lock.current=false;setBusy(false)}
  }
  if(choice){
    const dismiss=choice.op==='archive'
    return box('at26-fields at143-body-expanded',
      box('',dismiss?'将收起这个问题下的所有待办。保留失败记录，不会标记成功、停止执行或重试。可在「已归档」恢复。':
        '原成员只读核对本次交付目录的文件快照，可能产生模型费用。不会执行命令或重试写入，外部结果仍需另行核实。'),
      error&&h('div',{className:'at9-error',role:'alert'},error),
      offer(box('at9-links',btn('取消',cancel,'at9-link',busy),btn(busy?'提交中…':dismiss?'确认归档':'确认只读核对',submit,'at9-primary at143-resolve',busy))))
  }
  return box('at26-fields',
    offer(box('at143-choices',
      r?.mayVerify&&r.version&&btn('只读核对交付文件',()=>begin('verify'),'at143-option at143-verify'),
      btn('请负责人核对现有记录',()=>answerRef.current?.(t?.run||p?.run),'at143-option at143-ask'),
      archive&&btn('不再跟进，归档待办',()=>begin('archive'),'at143-option at143-archive'))),
    r?.mayRecheckWrites&&r.request&&h(RecheckWrites113,{sid,data,p,key:p.run+':'+r.request}))
}

function ExecutionRecovery143({sid,data,p,t,plan,later,answerRef,offer=node=>node}){
  const fallback=h(BlockedOptions143,{sid,data,offer,p,t,plan,later,answerRef})
  return box('at26-fields',
    h(RecoveryDetails143,{sid,data,p,t}),
    p?.receipt?h(GroupControls,{sid,data,offer,p,recovery:true,fallback}):fallback)
}
function FullHistoryToggle143({sid,data,p}){
  const [open,toggle]=useState(false)
  return box('at143-history',btn(open?'收起完整日志':'查看完整执行日志',()=>toggle(!open),'at9-link'),
    open&&h(RunLog143,{sid,data,p}))
}
