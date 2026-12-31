// Model selection is session-owned. Never update a member profile for an
// override and never infer provider identity from the display label.
const scope95=(sid,data)=>({session:sid,bindingId:data.bindingId,team:data.team,leader:data.leader})
const still95=(sid,data)=>{
  const room=latest(sid)
  return !disposed&&room?.sessionId===sid&&room.kind==='team'&&room.bindingId===data.bindingId&&
    room.team===data.team&&room.leader===data.leader&&room.canPost&&!room.denied&&!room.archived
}
const modelName95=m=>m?.model?[m.providerName||m.provider,m.name||m.model].join(' / '):'未选择'
const route95=m=>JSON.stringify([m.provider,m.model])
async function modelCall95(sid,data,op,extra={},signal){
  const res=await api('groupModelCheck',{...scope95(sid,data),op,...extra},signal)
  if(!still95(sid,data)||res.team!==data.team||res.bindingId!==data.bindingId||res.leader!==data.leader)
    throw Error('负责人或会话已变更，请核对后重试。')
  return res
}
function MainModel95({sid,data,disabled,onSaved}){
  const [model,setModel]=useState(null),[busy,wait]=useState(false),[error,warn]=useState(''),[notice,tell]=useState('')
  const request=useRef(null)
  async function run(target){
    if(request.current)return
    const c=request.current=new AbortController(),timer=setTimeout(()=>c.abort(),10000)
    wait(true);warn('');tell('')
    try{
      const res=await modelCall95(sid,data,target?'select':'status',
        target?{provider:model.provider,model:model.model,target}:undefined,c.signal)
      if(c!==request.current)return
      setModel(res)
      if(target){
        tell(res.override?'已切换，仅用于本会话。':'已恢复跟随负责人。')
        refresh(sid,true);onSaved?.()
      }
    }catch(e){
      if(request.current===c)warn(c.signal.aborted?'请求超时，请重新读取当前模型。':e.message)
    }finally{
      clearTimeout(timer)
      if(request.current===c){request.current=null;wait(false)}
    }
  }
  useEffect(()=>{setModel(null);run();return ()=>{request.current?.abort();request.current=null}},[sid,data.bindingId,data.leader])
  const choices=model?.choices||[]
  const value=model?.override?route95(model):'inherit'
  return box('at95-model',
    box('at9-row',h('strong',{className:'at9-fill'},'主会话模型'),btn('重新读取',()=>run(),'at9-link',busy||disabled)),
    model&&h('select',{'aria-label':'主会话模型',disabled:busy||disabled,value,onChange:e=>{
      const key=e.currentTarget.value
      const choice=choices.find(m=>route95(m)===key)
      if(key==='inherit'||choice)run(choice?{provider:choice.provider,model:choice.model}:'inherit')
    }},
    h('option',{value:'inherit'},'跟随负责人 · '+modelName95(model.leaderModel)),
    model.override&&!choices.some(m=>route95(m)===value)&&h('option',{value,disabled:true},modelName95(model)+' · 不可用'),
    ...choices.filter(m=>!model.leaderModel||route95(m)!==route95(model.leaderModel)).map(m=>
      h('option',{value:route95(m),key:route95(m)},modelName95(m)+(m.image?' · 支持图片':'')))),
    box('at9-subtle',busy?'正在核对模型…':notice||'切换立即生效，与输入框同步。保留负责人档案和成员模型。'),
    (error||model?.reason)&&h('div',{className:'at9-error',role:'alert'},error||model.reason))
}

// Admission is deliberately split from dispatch. A slow check must not send
// replacement text, drop attachments, override an IME or duplicate a click.
function sameDraft96(a,b){
  return b?.phase==='plain'&&b.draftRev===a.draftRev&&b.draft===a.draft&&
    JSON.stringify(a.attachmentIds||[])===JSON.stringify(b.attachmentIds||[])
}
function MainDelivery96({sid,data,input,useAccess}){
  const field=facade(sid),canSend=useAccess?.('session/prompt')
  const request=useRef(null),[checking,setChecking]=useState(false),[error,warn]=useState(''),[failed,setFailed]=useState(null)
  const [rejection,setRejection]=useState(null),[notice,tell]=useState('')
  const history=data.mainDelivery,top=history?.items?.[0]
  const lastScript=useRef(null),[hiddenScript,hideScript]=useState('')
  const recent=data.externalRuns?.[0],script=recent&&recent.id!==hiddenScript&&recent.status!=='stopped'?recent:null
  const route=ctx.sessions.binding(sid)
  const guard=async(state,send,restore=false)=>{
    if(request.current)return
    const token=request.current=new AbortController()
    const slow=setTimeout(()=>setChecking(true),350),deadline=setTimeout(()=>token.abort(),8000)
    const editable=()=>request.current===token&&ctx.sessions.binding(sid)===route&&still95(sid,data)&&
      facade(sid)===field&&sameDraft96(state,field.state.getSnapshot())&&!field.editor?.isComposing?.()
    let model
    warn('');setFailed(null);tell('')
    try{
      if(!editable())throw Error('草稿或会话已变化，请核对后重新发送。')
      // Only inspect an explicit user command. The server is authoritative
      // about quoting, negations, membership, scope and enabled versions.
      if(!restore&&!state.occurrences?.length&&!field.draftSnapshot?.quotes?.length&&
        /^(?:\/(?:工作流|workflow)\s|(?:请|麻烦)?(?:帮我)?(?:使用|运行|执行|启动|调用)[^\n]{0,260}工作流)/iu.test(state.draft.trim())){
        if(state.attachmentIds?.length)throw Error('请将附件存入工作区并在工作流参数中指定路径。')
        if(lastScript.current?.rev!==state.draftRev||lastScript.current?.text!==state.draft)
          lastScript.current={rev:state.draftRev,text:state.draft,id:newMessageId()}
        const result=await api('externalWorkflow',{op:'command',session:sid,team:data.team,bindingId:data.bindingId,
          requestId:lastScript.current.id,text:state.draft},token.signal)
        if(result.matched){
          if(editable())field.setDraft('')
          refresh(sid,true)
          return
        }
        if(!editable())throw Error('草稿已变化，请核对后重新发送。')
      }
      model=await modelCall95(sid,data,restore?'select':'check',
        restore?{provider:restore.provider,model:restore.model,target:'inherit'}:{},token.signal)
      if(model.reason)throw Error(model.reason)
      const ids=state.attachmentIds||[]
      if(ids.length){
        const files=ctx.conversation.resolveDraftAttachments(ids)
        if(files.length!==ids.length)throw Error('附件尚未就绪，请核对附件。')
        if(!model.image&&files.some(a=>a.kind==='image'))throw Error('当前模型不支持图片，请选择支持图片的模型。')
      }
      if(!editable())throw Error('检查期间草稿或会话发生变化，请确认后再发送。')
      send()
    }catch(e){
      if(token===request.current){
        warn(token.signal.aborted?'模型检查超时，未提交消息。':e.message||'模型检查失败，未提交消息。')
        if(editable())setFailed({state,model})
      }
    }finally{
      clearTimeout(slow);clearTimeout(deadline)
      if(token===request.current){request.current=null;setChecking(false)}
    }
  }
  onLayout(()=>{
    if(!canSend||!field)return
    const detach=gate79(sid,field,null,guard)
    if(!detach)warn('当前 DSH 不支持发送前检查，请核对负责人模型。')
    return ()=>{detach?.();request.current?.abort();request.current=null}
  },[field,route,canSend,sid,data.bindingId,data.leader])
  useEffect(()=>{
    const events=route?.eventSource
    let timer
    const off=events?.subscribe?.(()=>{
      const event=events.getSnapshot()?.entries?.at(-1)?.event
      if(event?.type==='turn/end'||event?.type==='model/selection'){
        clearTimeout(timer)
        timer=setTimeout(()=>refresh(sid,true),80)
      }
    })
    return ()=>{clearTimeout(timer);off?.()}
  },[route,sid])
  useEffect(()=>{
    if(!top||top.reason!=='blocked')return
    const c=new AbortController()
    modelCall95(sid,data,'check',{},c.signal).then(r=>{if(!c.signal.aborted)setRejection(r.rejection)}).catch(()=>{})
    return ()=>c.abort()
  },[top?.key,sid])
  const valid=failed&&sameDraft96(failed.state,input)
  const selectLeader=()=>{
    if(!valid||!failed.model?.override||!canSend||!field)return
    // Re-enter the native path, including the issue picker, after switching.
    guard(failed.state,()=>queueMicrotask(()=>{
      if(still95(sid,data)&&ctx.sessions.binding(sid)===route&&field===facade(sid)&&
        sameDraft96(failed.state,field.state.getSnapshot())&&!field.editor?.isComposing?.())
        field.submit(undefined,'click')
    }),failed.model)
  }
  const {item,summary}=useDeliveryRows96({sid,data,field,canSend,warn,tell,setFailed,rejection})
  const summaries=data.summaryAlerts||[]
  if(!history&&!checking&&!error&&!notice&&!summaries.length&&!script)return null
  return box('at96-delivery',
    script&&h('div',{key:script.id,className:'at33-progress','aria-live':'polite'},
      box('at9-row',h('strong',{className:'at9-fill'},'工作流 · '+script.name),
        span('at9-subtle',({done:'已完成',planning:'准备中',running:'运行中',waiting:'待处理',failed:'未完成'})[script.status]||''),
        ['waiting','failed'].includes(script.status)&&btn('重新检查',async()=>{
          try{await api('externalWorkflow',{op:'resume',run:script.id,session:sid,team:data.team,bindingId:data.bindingId});refresh(sid,true)}
          catch(e){warn(e.message)}
        },'at9-link'),
        btn('收起',()=>hideScript(script.id),'at9-link')),
      h('div',{className:'at33-output'},script.message)),
    checking&&h('div',{role:'status'},'正在检查主会话模型…'),
    error&&h('div',{role:'alert',className:'at96-problem'},
      box('at9-row',h('strong',{className:'at9-fill'},valid?'未发送 · 草稿已保留':'需要核对'),
        btn('关闭',()=>{warn('');setFailed(null)},'at9-link')),
      h('div',null,error),
      valid&&failed.model&&box('at9-subtle','当前 '+modelName95(failed.model)+' · 负责人 '+modelName95(failed.model.leaderModel)),
      valid&&box('at9-row',failed.model?.override&&btn('使用负责人模型发送',selectLeader,'at9-link'),
        btn('重新检查并发送',()=>field?.submit(undefined,'click'),'at9-link'))),
    notice&&box('at9-row',span('at9-fill',notice),btn('关闭',()=>tell(''),'at9-link')),
    summaries.length>0&&h('details',{className:'at96-history',open:true},
      h('summary',null,'团队回执 · '+summaries.length+' 组结果等待汇总核对'),
      ...summaries.map(summary)),
    top&&h('details',{key:top.key,open:!top.older,className:'at96-history'},
      h('summary',null,top.older?'历史发送异常 · '+history.count+' 条待核对':top.label+' · '+history.count+' 条待核对'),
      ...history.items.map(item),history.count>history.items.length&&box('at9-subtle','处理后可查看更早的记录。')))
}

// The dock alone owns submit interception and model checks. A dialog shares
// just the selected row's explicit actions, never a second composer guard.
function DeliveryDecision143({sid,data,summaryKey,deliveryKey,onDone,useAccess,offer=node=>node}){
  const canSend=useAccess?.('session/prompt')
  const [error,warn]=useState(''),[notice,tell]=useState('')
  const {item,summary}=useDeliveryRows96({sid,data,offer,field:facade(sid),canSend,warn,tell,onDone,dialog:true})
  if(!!summaryKey===!!deliveryKey)return null
  const row=summaryKey?data.summaryAlerts?.find(r=>r.run===summaryKey):data.mainDelivery?.items?.find(r=>r.key===deliveryKey)
  if(!row)return null
  return box('at26-fields at143-delivery',
    summaryKey?summary(row):item(row),
    error&&h('div',{role:'alert',className:'at9-error'},error),
    notice&&h('div',{role:'status'},notice))
}

function useDeliveryRows96({sid,data,field,canSend,warn,tell,setFailed,rejection,onDone,dialog,offer=node=>node}){
  const [busy,setBusy]=useState(false),pending=useRef(null)
  onLayout(()=>()=>{pending.current=null},[sid,data.bindingId,data.leader])
  const act=async(row,op,isSummary=false)=>{
    if(pending.current||!still95(sid,data)||op!=='dismiss'&&!canSend)return
    const token=pending.current={}
    setBusy(true);warn('');setFailed?.(null);tell('')
    try{
      const result=await api(isSummary?'groupSummaryWake':'groupDelivery',
        {...scope95(sid,data),op,...isSummary?{run:row.run}:{key:row.key}})
      if(op!=='restore')refresh(sid,true)
      if(pending.current!==token||!still95(sid,data))return
      if(isSummary){
        const blocked=result.summaryAlerts?.find(i=>i.run===row.run)
        if(blocked){warn(blocked.reason);return}
        if(op==='wake')tell('已重新核对汇总条件。成员任务不会重复执行。')
      }else if(op==='restore'){
        if(!field||field!==facade(sid)||result.key!==row.key)throw Error('会话已变化，请在原会话恢复。')
        const state=field.state.getSnapshot()
        if(state.phase!=='plain'||state.draft||state.occurrences?.length||state.attachmentIds?.length||
          field.draftSnapshot?.quotes?.length||field.editor?.isComposing?.())throw Error('请先处理输入框中的草稿，再恢复原文。')
        field.setDraft(result.text)
        if(field.state.getSnapshot().draft!==result.text)throw Error('无法完整恢复草稿，请核对输入框。')
        field.persistCurrentDraft?.();field.focus()
        tell('已恢复文字，尚未发送。'+(result.files?'请重新添加 '+result.files+' 个附件。':'请核对后发送。'))
      }
      onDone?.()
    }catch(e){
      if(pending.current===token)warn(e.message||'操作失败，请刷新后重试。')
    }finally{
      if(pending.current===token){pending.current=null;setBusy(false)}
    }
  }
  const item=row=>{
    const detail=rejection?.turn===row.turn&&rejection?.messageIds?.includes(row.id)?rejection.reason:null
    const target=data.group?.find(m=>m.key==='u:'+row.id&&!m.deleted)
    return h('div',{className:'at96-item',key:row.key},
      box('at9-row',h('strong',{className:'at9-fill'},new Date(row.time).toLocaleString()+' · '+row.label),
        offer(btn('忽略',()=>act(row,'dismiss'),'at9-link',busy))),
      h('div',null,detail||(!row.admitted?'这条消息未进入执行，未自动重发。':'已进入执行，可能已产生更改。请先核对原消息和任务进度。')),
      row.files>0&&!row.admitted&&box('at9-subtle','原消息含 '+row.files+' 个附件，恢复文字后需重新添加。'),
      !row.admitted&&row.hasText&&offer(btn('恢复文字到草稿',()=>act(row,'restore'),'at9-link at96-restore',busy||!canSend||!field)),
      !dialog&&row.admitted&&target&&btn('查看原消息',()=>locate43(sid,data,target.key),'at9-link'))
  }
  const summary=row=>{
    const original=data.group?.find(m=>m.key===row.anchor&&!m.deleted)
    const project=data.projects?.find(p=>p.run===row.run)
    return h('div',{className:'at96-item',key:row.run},
      original&&box('at9-ell',roundExcerpt37(original.text||'')),
      h('div',null,row.reason),
      offer(box('at9-row',!dialog&&original&&btn('定位原问题',()=>locate43(sid,data,row.anchor),'at9-link'),
        !dialog&&project&&btn('查看交付',()=>openRun(sid,project),'at9-link'),
        row.retryable?btn('重新检查汇总',()=>act(row,'wake',true),'at9-link',busy||!canSend):
          btn('忽略提醒',()=>act(row,'dismiss',true),'at9-link',busy))))
  }
  return {item,summary}
}
