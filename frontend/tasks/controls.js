const groupOps={supplement:'补充要求',pause:'暂停后续',continue:'继续执行',stop:'停止执行',
  remaining:'仅继续剩余工作',retry:'单独重试',reassign:'改派',takeover:'负责人接管',rework:'局部返工'}
function WorkNotice1201({sid,data,source,offer=node=>node}){
  const notice=data.workNotices?.find(n=>n.source===source)
  const [busy,lock]=useState(false),[error,report]=useState('')
  if(!notice)return null
  // A live conditional follow-up has its own receipt, including the active
  // instruction and the original question. Keep error, choice and work controls.
  if(!notice.mode&&!notice.failed&&!notice.choices?.length&&notice.anchor){
    const index=teamRounds37(data),item=index.rounds.get(source)?.prompt
    if(item?.followup?.anchor===notice.anchor&&item.followup.effective&&
      !index.feeds.get(source)?.items?.length&&!index.plans.get(source))return null
  }
  const act=async(op,anchor)=>{
    if(busy)return
    lock(true);report('')
    try{
      await api('groupWork',{session:sid,bindingId:data.bindingId,team:data.team,source,
        op,anchor,version:notice.version,confirmed:true})
    }catch(e){report(e.message||'操作未确认，请刷新后核对。')}
    finally{lock(false);refresh(sid,true)}
  }
  return h('div',{className:'at9 at1201-notice',role:'status','data-error':!!notice.failed,'data-operation-scope':notice.mode==='scope'?'':undefined},
    h('strong',null,notice.message),
    notice.failed&&notice.version&&data.canPost&&offer(btn('重新核对并执行',()=>act('retry'),'at9-link',busy)),
    notice.anchor!==source&&notice.anchor?.startsWith('u:')&&btn('定位原问题',()=>locate43(sid,data,notice.anchor),'at9-link'),
    notice.mode==='hold'&&!notice.failed&&!notice.choices?.length&&
      data.workControls?.some(w=>w.anchor===notice.anchor&&w.mode==='hold'&&!w.inFlight&&w.revision===notice.revision)&&
      h(WorkControls,{sid,data,offer,anchor:notice.anchor,inline:true}),
    !!notice.choices?.length&&data.canPost&&offer(box('at9-row',
      ...notice.choices.map(c=>btn(c.title,()=>act('choose',c.anchor),'at9-action',busy)),
      btn('取消本次指令',()=>act('dismiss'),'at9-link',busy))),
    error&&box('at9-error',error))
}
function WorkControls({sid,data,anchor,inline=false,offer=node=>node}){
  const [form,edit]=useState(null),[error,report]=useState(''),[busy,lock]=useState(false)
  const submitting=useRef(false)
  const work=data.workControls?.find(w=>w.anchor===anchor)
  if(!work||!data.canPost)return null
  const held=work.mode==='hold',stopped=work.mode==='halt'
  const approval=held&&work.confirmation&&work.scope==='writes'
  const actions={hold:'暂停本次分工',release:stopped?'解除停止':approval?'批准修复':'全部继续',
    wake:'单独继续',halt:'停止本次分工'}
  const show=op=>{edit({op,version:work.version});report('')}
  const control=(op,icon)=>h('button',{type:'button',className:'at9-link at31-'+op,
    disabled:busy,onClick:()=>show(op),title:actions[op]},glyph(icon),
    inline&&!approval?(op==='release'?'继续':'暂停'):actions[op])
  const submit=async(decision=form)=>{
    if(busy||submitting.current||decision.version!==work.version)return false
    submitting.current=true;lock(true)
    try{
      await api('groupWork',{session:sid,bindingId:data.bindingId,team:data.team,anchor,confirmed:true,...decision})
      edit(null);report('')
      await refresh(sid,true)
    }catch(e){report(e.message||'操作未确认，请刷新后核对。');refresh(sid,true);return false}
    finally{submitting.current=false;lock(false)}
  }
  const stale=form&&form.version!==work.version
  const open=work.runs.filter(run=>!work.released.includes(run))
  const choice=open.map(run=>data.projects.find(p=>p.run===run)).filter(Boolean)
  if(inline&&stopped)return null
  if(inline&&approval&&!offer.approval&&scope43(sid,data)&&!offer.dialog){
    // The transcript receipt is a link to the one live decision, including
    // after a rejection. It must not open another confirmation beneath it.
    return btn(actions.release,()=>requestAction143(sid,data,{hold:anchor}),'at9-link at31-release',busy)
  }
  if(inline&&approval&&!form&&offer.approval){
    const release=()=>submit({op:'release',version:work.version})
    return box('at78-control',error&&box('at9-error',error),offer(offer.approval({
      key:[anchor,work.version],title:'是否批准本次分工继续修改？',allowLabel:actions.release,
      description:'仅放行本次分工的原定范围。拒绝后保持暂停，可稍后处理。',
      ready:()=>!busy&&!submitting.current,allow:release
    },control('release','play'))))
  }
  const stop='中止本次成员分支，未启动的工作将停止调度。已写文件和外部操作会保留。'
  const confirmation=()=>{
    const reject=()=>{edit(null);report('')}
    const buttons=box('at9-links',btn('取消',reject,'at9-link',busy),
      btn('确认'+actions[form.op],()=>submit(),'at9-primary at31-confirm',busy||stale||form.op==='wake'&&!form.run))
    if(form.op!=='halt'||stale||!offer.operation)return buttons
    return offer.operation({
      key:['halt',anchor,form.version],title:'停止本次分工？',description:stop,allowLabel:'确认停止本次分工',
      ready:()=>!busy&&!submitting.current,reject,allow:()=>{
        const current=activeFlow75(sid,data)?.workControls?.find(w=>w.anchor===anchor)
        if(!current||current.version!==form.version||current.mode==='halt'){
          report('分工有变化，请取消后重新核对。');return false
        }
        return submit()
      }
    },buttons)
  }
  return h('div',{className:inline?'at78-control':'at26-controls at26-fields','data-confirm':!!form},
    !inline&&held&&box('at9-small',work.released.length?'部分继续 · 其余分支已暂停':work.message||'本次分工已暂停，执行中的模型请求会先结束'),
    !inline&&stopped&&box('at9-small','本次分工已停止。解除后已取消的分支仍需手动重试。'),
    !form&&offer((inline?(held?control('release','play'):control('hold','pause')):box('at9-links',
      (!held&&!stopped||held&&work.released.length>0)&&control('hold','pause'),
      held&&!work.confirmation&&choice.length>0&&control('wake','step'),
      (held||stopped)&&control('release','play'),
      !stopped&&control('halt','stop')))),
    form&&box('at26-fields',
      h('strong',null,actions[form.op]),
      form.op==='wake'&&opts([['','选择分支'],...choice.map(p=>[p.run,p.name+' · '+(p.todo||p.title||p.run).slice(0,28)])],
        form.run||'',run=>edit({...form,run}),'选择单独继续的分支'),
      box('at9-subtle',form.op==='halt'?stop:
        form.op==='wake'?'仅放行所选分支，仍需满足前置条件和独立审批。':
        form.op==='hold'?'当前模型请求可先结束，暂停后续分工。同群其他请求不受影响。':
        approval?'批准后，本次分工可按原范围继续修改。其他分工和独立审批不受影响。':'只解除当前分工的限制，单独暂停的步骤仍需手动继续。'),
      stale&&box('at9-error','分工有变化，请取消后重新核对。'),
      offer(confirmation())),
    error&&box('at9-error',error))
}
function QualityReview({sid,data,p,plan,disabled=false,compact=false,recovery=false,offer=node=>node}){
  const q=p.quality
  const [draft,set]=useState(null),[busy,lock]=useState(false),[error,report]=useState('')
  const saving=useRef(false)
  const w=plan||data.workflows?.find(a=>a.tasks.some(t=>t.run===p.run&&!t.supersededBy))
  const manual=q.status==='failed'
  const missing=q.criteria.filter(r=>r.passed!==true)
  const changed=draft&&(draft.version!==q.version||draft.planVersion!==w?.version||draft.run!==p.run)
  const blocked=disabled||!!w?.held||!!w?.draft?.length||w&&w.state!=='active'
  const invalid=!draft||busy||!data.canPost||draft.loading||changed||blocked||
    (draft.review||!manual)&&draft.evidence.some((v,i)=>!q.criteria[i]?.passed&&!v?.trim())
  const begin=review=>{
    report('')
    set({run:p.run,version:q.version,planVersion:w?.version,review,
      evidence:q.criteria.map(r=>r.passed?r.evidence:'')})
  }
  const submit=async()=>{
    if(saving.current||invalid)return
    saving.current=true;lock(true)
    try{
      await api('groupQuality',{session:sid,bindingId:data.bindingId,team:data.team,run:p.run,
        version:draft.version,evidence:draft.evidence,confirmed:true,
        ...draft.review&&draft.images?.length&&{images:draft.images},
        ...(manual||draft.review)&&{decision:draft.review?'recheck':'acceptFailed',workflow:w.id,planVersion:draft.planVersion}})
      set(null);report('')
    }catch(e){report(e.message||'提交失败，请核对后重试。')}
    finally{try{await refresh(sid,true)}finally{saving.current=false;lock(false)}}
  }
  return box('at26-fields at26-controls',
    !compact&&h('strong',null,'验收 · '+q.label),
    !compact&&box('at9-small',q.author+' · 通过 '+q.criteria.filter(r=>r.passed).length+' / '+q.criteria.length),
    !recovery&&compact&&!draft&&missing.length>0&&box('at9-plain',[q.label,missing[0].item,missing[0].evidence,missing.length>1&&'另有 '+(missing.length-1)+' 项'].filter(Boolean).join(' · ')),
    ...(compact&&!draft?[]:q.criteria).map((r,i)=>h('div',{key:i},
      box('at9-small',(r.passed===null?'待核验':r.passed?'通过':'未通过')+' · '+r.item),
      r.evidence&&box('at9-subtle',r.evidence),
      draft&&r.passed!==true&&h('textarea',{rows:2,maxLength:600,'aria-label':'核验依据 '+(i+1),placeholder:manual&&!draft.review?'验收说明（可选）':'实际核对了什么，结果如何？',
        value:draft.evidence[i]||'',disabled:busy,onChange:e=>{
          const evidence=draft.evidence.slice();evidence[i]=e.target.value;set({...draft,evidence})
        }}))),
    draft?.review&&h(EvidenceImages143,{images:draft.images||[],disabled:busy||blocked||!!changed,
      onChange:images=>set(d=>d?.review?{...d,images}:d),
      onBusy:loading=>set(d=>d?.review?{...d,loading}:d)}),
    q.status==='stale'&&!recovery&&box('at9-error',q.issues[0]),
    error&&box('at9-error',error),
    data.canPost&&(q.status==='pending'||manual&&w)&&missing.length>0&&(!draft?
      offer(box(compact||recovery?'at143-choices':'at9-links',
        w&&btn('补充并重验',()=>begin(true),'at9-action at143-review'+(compact||recovery?' at143-option':''),busy||blocked),
        btn(manual?'人工验收并继续':'补充验收依据',()=>begin(false),'at9-link at143-accept'+(compact||recovery?' at143-option':''),busy||blocked))):
      box('at26-fields',box('at9-subtle',draft.review?'负责人模型只核对以上补充依据，不调用工具或重跑步骤。全部通过后按计划继续。':
        manual?'你将接受当前交付并放行后续依赖。原失败记录会保留，其他审批仍然有效。':
        '确认后将记录为用户核验通过，并放行满足条件的后续任务。'),
        changed&&box('at9-error','计划或验收版本已变化，请取消后重新核对。'),
        offer(box('at9-links',btn('取消',()=>{set(null);report('')},'at9-link',busy),
        btn(draft.review?(busy?'正在复验…':'提交复验'):manual?'确认验收并继续':'确认逐项通过',submit,'at9-primary at143-submit',invalid))))))
}
function GroupControls({sid,data,p,command,recovery=false,fallback,offer=node=>node}){
  const r=p.receipt
  const [form,edit]=useState(null),[busy,working]=useState(false),[error,report]=useState('')
  const op=form?.op,lock=useRef(false)
  const candidates=replacementMembers(data,p)
  const remaining=op==='remaining',review=r.recovery
  const reuse=recovery&&p.workflow&&review?.allowed&&review.writes>0&&r.actions?.includes('remaining')
  const actions=(r.actions||[]).filter(a=>Object.hasOwn(groupOps,a)&&
    (a!=='retry'||r.operationOutcome?.state!=='unknown')&&
    (!reuse||!['retry','takeover','reassign'].includes(a))&&
    (a!=='reassign'||candidates.length)&&(a!=='remaining'||review?.allowed))
  const ticket={session:sid,team:data.team,bindingId:data.bindingId,thread:p.thread,run:p.run,version:r.version}
  const available=data.canPost&&!!r.version&&!r.nextRun
  const summary=!recovery&&!command&&available&&!op&&p.summaryChoice
  const resolveSummary=async op=>{
    if(lock.current||!summary)return
    lock.current=true;working(true);report('')
    try{
      await api('groupSummaryWake',{...ticket,leader:data.leader,version:summary.version,op,confirmed:true})
      await refresh(sid,true)
    }catch(e){report(e.message||'汇总状态已变化，请刷新后核对。');refresh(sid,true)}
    finally{lock.current=false;working(false)}
  }
  const stale=form&&(!available||!actions.includes(op)||Object.keys(ticket).some(k=>ticket[k]!==form[k])||
    form.target&&!(remaining&&form.target===p.member)&&!candidates.some(a=>a.id===form.target))
  const invalid=busy||stale||op==='reassign'&&!form.target||remaining&&!form.reviewed||
    ['supplement','rework','remaining'].includes(op)&&!form.text?.trim()
  const reportSteps=p.execution?.task!==null&&p.progress?.at(-1)?.steps||[]
  const pending=reportSteps.filter(s=>s.state!=='done')
  useEffect(()=>{
    if(!command||command.run!==p.run||!data.canPost||lock.current)return
    if(!available||command.version!==r.version||!actions.includes(command.op)){
      report('执行状态已变化，请重新选择操作。')
      return
    }
    // A menu opens a review form only. Never issue a mutation on mount.
    if(form?.text||form?.target){report('请先处理未提交的分工修改。');return}
    report('')
    edit({...ticket,op:command.op})
  },[command])
  const run=async values=>{
    if(lock.current||!available||invalid)return false
    lock.current=true;working(true);report('')
    try{
      const result=await api('groupControl',{...values,confirmed:true})
      edit(null)
      await refresh(sid,true)
      if(!recovery&&result?.run&&result.run!==p.run)openRun(sid,result)
    }catch(e){report(e.message||'操作未确认，请核对任务进度。');refresh(sid,true);return false}
    finally{lock.current=false;working(false)}
  }
  const begin=op=>{
    if(lock.current||!available||stale||!actions.includes(op))return
    report('')
    if(!recovery&&['continue','pause'].includes(op))return run({...ticket,op})
    edit({...ticket,op})
  }
  if(recovery&&fallback&&!op&&(!available||!actions.length))return fallback
  const recipient=op==='takeover'?data.members?.find(a=>a.id===data.leader||a.isLeader)?.name||'负责人':
    candidates.find(a=>a.id===form?.target)?.name||(op==='reassign'?'选择接手人':p.name)
  const warning=op==='stop'?'停止此分支。已执行的工具操作和文件修改将保留。':
    r.warning||'请先核对原会话。确认后会发起新的模型请求，并保留原分支。'
  const confirmation=()=>{
    const reject=()=>{edit(null);report('')}
    const buttons=box('at9-links',btn('取消',reject,'at9-link',busy),
      btn('确认'+groupOps[op],()=>run(form),'at9-primary at26-apply',invalid))
    if(!offer.operation||!['stop','retry'].includes(op)||stale)return buttons
    return offer.operation({
      key:[op,form.run,form.thread,form.version],title:groupOps[op]+' · '+p.name+'？',
      description:warning,allowLabel:'确认'+groupOps[op],ready:()=>!busy&&!lock.current,
      reject,allow:()=>{
        const current=activeFlow75(sid,data)?.projects?.find(row=>row.run===form.run&&row.thread===form.thread)
        const receipt=current?.receipt
        if(!receipt||receipt.nextRun||receipt.version!==form.version||!receipt.actions?.includes(op)||
          op==='retry'&&receipt.operationOutcome?.state==='unknown'){
          report('执行状态已变化，请取消并重新选择。');return false
        }
        return run(form)
      }
    },buttons)
  }
  const reviewed=()=>{
    const label='我已核对回执和文件，只继续上述剩余工作。'
    const checked=!!form.reviewed,disabled=!!(busy||stale||!form.text?.trim())
    const onChange=value=>edit({...form,reviewed:value})
    return typeof teamUi146!=='undefined'&&teamUi146?.Checkbox?
      h(teamUi146.Checkbox,{label,checked,disabled,onChange}):
      h('label',null,h('input',{type:'checkbox',checked,disabled,onChange:e=>onChange(e.target.checked)}),label)
  }
  return box(recovery?'at26-fields':'at26-fields at26-controls',
    !recovery&&box('at9-subtle',[r.detail,r.advice].filter(Boolean).join(' ')),
    !recovery&&r.resumes>0&&box('at9-subtle','原会话自动续跑 '+r.resumes+' 次'+(r.resumeReason?' · '+r.resumeReason:'')),
    ...(recovery?[]:r.supplements||[]).map((n,i)=>h('div',{key:n.id||i,className:'at9-small'},'补充 · '+noteStatus[n.status]+'　'+n.text)),
    error&&box('at9-error',error),
    !recovery&&!op&&review&&!review.allowed&&box('at9-subtle','已确认 '+review.confirmed+' 次操作 · 未确认 '+review.unknown+' 次。'+review.reason),
    !recovery&&!op&&deadlineAction(sid,data,p,true,offer),
    summary&&box('at9-subtle',summary.reread?'原文可能被截断。补读仅使用已授权的原文和交付。':'成员已完成交付，可只请负责人修正汇总。',
      ' 采用本次汇总只收起本版提醒，保留差异记录，不会验收或推进计划。'),
    data.canPost&&!op&&offer(box(recovery?'at143-choices':'at9-links',
      summary&&summary.reread&&btn('只读补读并重新汇总',()=>resolveSummary('reread'),'at9-primary at149-reread',busy),
      summary&&btn('仅重新汇总',()=>resolveSummary('summary'),(summary.reread?'at9-action':'at9-primary')+' at149-summary',busy),
      summary&&btn('采用本次汇总（不验收）',()=>resolveSummary('adopt'),'at9-action at149-adopt',busy),
      ...(available?actions:[]).map(a=>h('button',{key:a,type:'button',className:'at9-action at26-'+a+(recovery?' at143-option':''),
        disabled:busy,onClick:()=>begin(a)},groupOps[a])))),
    op&&box('at26-fields',
      h('strong',null,groupOps[op]+' · '+(recovery?recipient:p.name)),
      remaining&&review&&box('at109-review',
        box('',h('b',null,'已确认'), ' · '+review.confirmed+' 次操作，其中读取文件 '+review.reads+' 次、写入 '+review.writes+' 次。'),
        workerWrites104(p.execution?.monitor?.checkpoint?.writes),
        box('',h('b',null,'未确认'),' · '+review.unknown+' 次操作。成员自报的步骤仍需核对。'),
        box('',h('b',null,'剩余步骤'),' · '+(pending.length?'按成员上次汇报列出，请自行核对范围。':'缺少未完成步骤清单，请对照原会话填写。')),
        pending.length>0&&h('ol',null,...pending.map((item,i)=>h('li',{key:i},item.title,' · ',
          ({active:'中断前进行中',next:'待执行',blocked:'受阻'})[item.state]))),
        p.sessionId&&btn('查看原成员会话',()=>viewRun(sid,p),'at9-link'),
        opts([[p.member,p.name+' · 原成员'],...candidates.map(a=>[a.id,a.name+' · 接手'])],form.target||p.member,
          target=>edit({...form,target,reviewed:false}),'继续执行的成员')),
      op==='reassign'&&opts([['','选择接手人'],...candidates.map(a=>[a.id,a.name+' · '+a.model])],form.target||'',
        target=>edit({...form,target}),'选择接手人'),
      !['stop','pause','continue'].includes(op)&&h('textarea',{rows:recovery?2:3,maxLength:4000,value:form.text||'',disabled:busy,
        'aria-label':groupOps[op],placeholder:remaining?'只填写尚未完成的工作及交付要求（必填）':op==='supplement'?'补充本次执行要求':op==='rework'?'需要修订哪些内容？':'补充说明（可选）',
        onChange:e=>edit({...form,text:e.target.value,...remaining&&{reviewed:false}})}),
      op==='pause'?box('at9-subtle','暂停本分工的后续执行。'):
        op==='continue'?box('at9-subtle','恢复本分工的后续执行。'):
        op==='supplement'?box('at9-subtle','在当前分支的下一步送达。如果本轮已结束，成员会在原分支继续处理。'):
        remaining?box('at26-fields',
          box('at9-subtle','确认后新建分支，保留原分工。仅转交本次填写的范围和已核验交付快照，不转发原指令或附件。新分支不能执行命令、外发或转派。'),
          reviewed()):
        box('at9-subtle',warning),
      stale&&box('at9-error','执行状态已变化，请取消并重新选择。'),
      offer(confirmation())))
}
function ExecutionDetails({sid,data,p,offer=node=>node}){
  const [ask,confirm]=useState(null),[notice,report]=useState(''),[working,wait]=useState(false)
  const lock=useRef(false)
  const stale=ask&&(p.receipt.version!==ask.version||ask.seq!==p.compact?.seq||!p.compact.allowed)
  const submit=async()=>{
    if(!ask||stale||lock.current)return
    lock.current=true;wait(true);report('')
    try{
      const result=await api('groupCompact',{...ask,confirmed:true})
      report(result.count?'已压缩 '+result.count+' 项分支历史。群消息保持完整。'+
        (result.compression?compressionText17(result.compression):''):'当前没有可压缩的历史。')
    }catch(e){report(e.message||'请核对原始会话。')}
    finally{lock.current=false;wait(false);confirm(null);refresh(sid,true)}
  }
  const begin=()=>confirm({session:sid,bindingId:data.bindingId,team:data.team,run:p.run,thread:p.thread,
    branch:p.sessionId,version:p.receipt.version,seq:p.compact.seq})
  return h('section',{'aria-label':'上下文管理',className:'at26-fields at35-execution'},
    p.execution?.context?.compression&&box('at9-subtle',compressionText17(p.execution.context.compression)),
    data.canPost&&p.compact&&!currentRun(p.status)&&p.status!=='queued'&&
      (ask?offer(box('at26-fields',
        box('at9-subtle','仅汇总该分支的旧上下文，保留群消息和原始记录。DSH 可能发起计费的摘要请求。'),
        stale&&box('at9-error','分支已变化，请刷新后再试。'),
        box('at9-links',btn('取消',()=>confirm(null),'at9-link',working),
          btn(working?'正在压缩…':'确认压缩',submit,'at9-primary at35-confirm',working||stale)))):
        p.compact.allowed?offer(box('at9-links',btn('压缩分支上下文',begin,'at9-action at35-compact',working))):
          box('at9-subtle',p.compact.reason)),
    notice&&h('div',{className:'at9-subtle',role:'status'},notice))
}
