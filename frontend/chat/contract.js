const taskStates97={pending:'待推进',running:'执行中',review:'待负责人核对',waiting:'待你确认',blocked:'受阻',paused:'已暂停'}
function remaining97(list,index,round,jobs){
  if(!list?.items?.length)return
  const runs=new Map(jobs.map(p=>[p.run,p])),items=[],seen=new Set(),linked=new Set()
  let done=0,stopped=0
  for(const task of list.items){
    if(!task?.id||seen.has(task.id))continue
    const job=task.run&&runs.get(task.run)
    if(task.run&&(!job||job.execution?.leaderReview?.nextRun))continue
    if(task.source&&task.source!==round.anchor){
      const m=index.messages.get(task.source)
      if(!m?.mine||m.deleted||m.edited||m.followup?.anchor!==round.anchor||m.followup.state==='choose')continue
    }
    seen.add(task.id)
    if(task.state==='done'){done++;continue}
    if(task.state==='cancelled'){stopped++;continue}
    if(!Object.hasOwn(taskStates97,task.state))continue
    if(job)linked.add(job.run)
    items.push({...task,job,owner:task.owner||job?.name})
  }
  if(!items.length)return
  const first=items.find(t=>!t.summaryReview&&['waiting','blocked','paused'].includes(t.state)&&t.state===list.state)||
    items.find(t=>!t.summaryReview&&['waiting','blocked','paused'].includes(t.state))||
    items.find(t=>t.state===list.state)||items[0]
  return {items,first,linked,attention:!first.summaryReview&&['waiting','blocked','paused'].includes(first.state),
    summary:['剩余 '+items.length+' 项',done&&'已完成 '+done+' 项',stopped&&'已停止 '+stopped+' 项'].filter(Boolean).join(' · ')}
}

// The contract is a read-only projection of one native user message. A
// proposed next step is never evidence that a worker has received it.
function contract93(data,item){
  if(!item?.mine||item.deleted||item.edited||!item.key.startsWith('u:'))return
  const index=teamRounds37(data),round=index.rounds.get(item.key)
  if(!round||index.owners.get(item.key)!==round||index.messages.get(item.key)!==item||
    item.followup&&item.followup.anchor!==item.key)return
  const {intent:i,scheduler:s,leaderPlan:plan}=item,context=round.context93
  if(i&&(i.source!==item.key||i.anchor!==item.key))return
  const jobs=round.projects.filter(p=>index.runs.get(p.run)===p&&!p.receipt?.nextRun&&
    p.receipt?.state!=='replaced'&&p.execution?.task!==null)
  const tasks=remaining97(item.leaderTasks,index,round,jobs)
  if(!tasks&&!i&&!s&&!plan&&!context)return
  const issue=jobs.find(p=>!p.execution?.leaderReview?.nextRun&&runIssue86(p))
  const review=issue?.execution?.leaderReview
  const ask=review?.action==='ask'&&!review.answered
  const replied=i?.state==='answered'||s?.state==='answered'
  const ended=replied||['cancelled','held','expired','done'].includes(i?.state)
  const confirm=!ended&&(i?.requiresConfirmation||i?.state==='confirm')
  const blocked=!ended&&s?.state==='blocked'
  const sent=s?.state==='started'||i?.state==='started'||jobs.length>0
  const state=replied?'answered':ended?i.state:confirm?'confirm':blocked?'blocked':sent?'started':
    s?.state==='pending'||i?.state==='pending'?'pending':'recorded'
  const reason=replied?issue&&runIssue86(issue):ended?i.reason:confirm?i.question||i.reason||'请说明范围和是否需要执行。':
    blocked?s.reason||'请核对派发条件。':issue?runIssue86(issue):
    plan&&plan.stage!=='diagnose'?null:s?.reason||i?.reason
  const mark=data.inboxArchive?.[item.key]
  const question=mark?.readReply&&mark.readReply===item.delivery80?.readReply&&!mark.restored
  const label=question?(mark.archived?'问答已归档':'已答复'):item.delivery80?(item.delivery80.automatic?'已自动结束':item.delivery80.closed?'已确认归档':item.delivery80.state==='reopened'?'已重新打开':'待你验收'):{answered:'已答复',cancelled:'已撤销',held:'后续已暂停',expired:'已失效',done:'已完成',
    confirm:'待确认',blocked:'接续受阻',started:'已派发',pending:'已登记 · 待派发',recorded:'已登记 · 未派发'}[state]
  const next=ended?null:confirm?'补充说明后再决定是否执行':blocked?'核对派发条件，再安排分工':
    ask?'请回复负责人提出的问题':plan?.next||(!sent&&i?.next?.[0])
  const clarify=!ended&&(confirm||blocked||ask)
  const cancel=!ended&&!sent&&!item.followup&&!i?.plan&&['recorded','confirm'].includes(i?.state)
  return {index,round,context,jobs,tasks,state,reason,label,next,clarify,cancel,
    attention:!!(tasks?.attention||item.delivery80&&!item.delivery80.closed&&!question||clarify||issue||state==='expired'||state==='held')}
}

function delivery93(index,round,p){
  if(p.receipt?.replySeq==null||p.status!=='done'||!p.receipt.accepted||p.receipt.state!=='done')return
  const m=index.messages.get('m:'+p.receipt.replySeq)
  if(m?.kind==='reply'&&!m.deleted&&!m.edited&&m.run===p.run&&m.agent===p.member&&
    m.thread===p.thread&&index.owners.get(m.key)===round)return m
}
function remainingRows97({tasks,index,round},locate,inspect){
  if(!tasks)return
  const row=t=>{
    const {job}=t,reply=job&&delivery93(index,round,job)
    return h('li',{className:'at97-task',key:t.id,'data-state':t.state,'data-run':job?.run},
      h('strong',null,t.summaryReview?'结论待核对':taskStates97[t.state]),
      box('at9-fill',
        t.owner&&h('b',null,t.owner+' · '),t.title||'核对分工',
        t.reason&&t.reason!==taskStates97[t.state]&&t.reason!==t.title&&box('at9-subtle',t.reason),
        t.next&&t.next!==t.reason&&box('at9-subtle','下一步 · '+t.next)),
      job&&box('at97-links',
        btn('查看分工',()=>inspect(job,t.id),'at9-link at97-inspect'),
        reply&&btn('查看交付',()=>locate(reply),'at9-link at93-delivery')))
  }
  const items=[tasks.first,...tasks.items.filter(t=>t!==tasks.first)]
  return box('at97-remaining',h('strong',null,tasks.summary),
    h('ul',null,...items.slice(0,4).map(row)),
    items.length>4&&h('details',null,h('summary',null,'其余 '+(items.length-4)+' 项'),h('ul',null,...items.slice(4).map(row))))
}
function context93(view,locate,inspect){
  const {index,context,round,jobs}=view
  const keys=new Set([round.anchor,...context?.sources||[]])
  const sources=[]
  for(const key of keys){
    const m=index.messages.get(key)
    if(!m?.mine||m.deleted||m.edited||!key.startsWith('u:')||
      m.followup&&m.followup.anchor!==round.anchor)continue
    sources.push(h('button',{key,type:'button',className:'at9-link at93-source',
      'data-source':key,onClick:()=>locate(m)},
      h('strong',null,key===round.anchor?'原问题':'追加'),span('at9-ell',roundExcerpt37(m.text||''))))
  }
  return h('div',{className:'at93-context'},context&&box('at9-subtle',
    context.runs+' 项分工 · '+context.records+' 条记录 · '+context.deliveries+' 条交付 · '+context.checks+' 项验收条件'),
    ...sources,...jobs.filter(p=>!view.tasks?.linked.has(p.run)).map(p=>{
      const reply=delivery93(index,round,p)
      const title=p.execution?.leaderPlan?.title||p.execution?.task||p.title||'查看分工'
      return h('div',{className:'at93-step',key:p.run,'data-run':p.run},
        h('button',{type:'button',className:'at9-link at93-job',onClick:()=>inspect(p)},
          h('strong',null,[p.stage&&'第 '+p.stage+' 步',p.name||'成员'].filter(Boolean).join(' · ')),
          span('at9-ell',roundExcerpt37(title)),span('',p.status==='approval'?'待审批':p.receipt?.label||statusName(p.status))),
        reply&&h('button',{type:'button',className:'at9-link at93-delivery','data-source':reply.key,
          onClick:()=>locate(reply)},'查看交付'))
    }))
}

function evidenceList122({evidence,view,locate}){
  if(!evidence)return null
  const {reports,issues,requirements}=evidence
  const jobs=new Map(view.jobs.map(j=>[j.run,j]))
  const link=(r,detail)=>{
    const job=jobs.get(r.run)
    if(!job||job.member!==r.memberId)return null
    const m=delivery93(view.index,view.round,job)
    const label=[job.name||'成员',r.version,detail].filter(Boolean).join(' · ')
    return m&&m.key===r.source?h('button',{type:'button',className:'at9-link',key:r.run,
      onClick:()=>locate(m),title:'查看本轮原始交付'},label+' ↗'):span('at9-subtle',label)
  }
  const checked=requirements.filter(p=>p.required)
  const summary=checked.length?'逐项核对 · 已回答 '+checked.filter(r=>r.found).length+' / '+checked.length:'本轮交付依据'
  return h('details',{className:'at122-evidence'},
    h('summary',null,summary,issues.length>0&&' · '+issues.length+' 项待核对'),
    ...issues.map((r,i)=>h('div',{className:'at122-issue',key:i},link(r,r.metric)||r.metric)),
    ...requirements.map(p=>h('div',{key:p.id,className:'at122-point'},
      box('at9-row',h('strong',null,p.id),span('at9-fill',p.title),
        span(p.mismatch||p.required&&p.found===false?'at122-issue':'at9-subtle',
          p.mismatch?[p.mismatch.metric,p.mismatch.kind==='disagreement'?'存在分歧':p.mismatch.kind==='unsupported'?'缺少依据':'与交付不符'].filter(Boolean).join(' · '):
            p.found?(p.independent?'负责人独立判断':'已回答'):!p.required?'可选':p.found===false?'未答全':'待核对')),
      p.condition&&box('at9-subtle',p.condition),
      !!p.links.length&&box('at9-row',...p.links.map(r=>link(r))))),
    (reports.length>1||!requirements.length||reports.some(r=>r.state!=='已回报'))&&
      box('at9-row',...reports.map(r=>link(r,r.state))))
}

function TaskContract93({sid,data,item,dialog=false,onDraft}){
  const [open,toggle]=useState(dialog),[busy,lock]=useState(false),[error,report]=useState('')
  const view=scope43(sid,data)&&contract93(data,item)
  if(!view)return null
  const {state,label,reason,next,attention,clarify,cancel,context,tasks}=view
  const {intent:i,leaderPlan:plan}=item
  const stale='任务已更新，请核对原问题后重试。'
  const act=async fn=>{
    if(busy)return
    lock(true);report('')
    try{
      const live=activeFlow75(sid,data),m=live&&teamRounds37(live).messages.get(item.key)
      const now=m&&contract93(live,m)
      if(!now||m.version!==item.version||m.intent?.updatedAt!==i?.updatedAt)throw Error(stale)
      await fn(live,now)
    }catch(e){report(e.message||stale)}
    finally{lock(false)}
  }
  const revoke=()=>act(async(live,now)=>{
    if(!now.cancel)throw Error(stale)
    await api('groupIntent',{op:'cancel',session:sid,team:live.team,bindingId:live.bindingId,source:item.key,confirmed:true})
    await refresh(sid,true)
  })
  const supplement=()=>act((live,now)=>{
    if(!now.clarify)throw Error(stale)
    const input=facade(sid),draft=input?.state.getSnapshot()
    if(draft?.phase!=='plain'||draft.draft||draft.attachmentIds?.length||draft.occurrences?.length||
      input.draftSnapshot?.quotes?.length||input.editor?.isComposing?.())
      throw Error('输入框已有草稿或正在编辑，请先处理，原内容已保留。')
    if(topics79(sid,live).some(t=>t.key===item.key)){
      chooseTarget79(sid,item.key,live);onDraft?.();return
    }
    const prefix='关于'+format(item.time)+'的问题，我想补充，'
    if(!input.insertText(prefix,{start:0,end:0,draftRev:draft.draftRev}))throw Error('草稿已变化，请重试。')
    onDraft?.();input.focus()
  })
  const locate=m=>act((live,now)=>{
    const record=now.index.messages.get(m.key)
    if(!record||record.deleted||record.edited||record.version!==m.version||
       m.key!==item.key&&!(m.kind==='reply'?now.jobs.some(p=>p.run===m.run&&p.thread===m.thread&&
         delivery93(now.index,now.round,p)===record):record.mine&&now.context?.sources.includes(m.key)))throw Error(stale)
    locate43(sid,live,m.key,true)
  })
  const inspect=(p,id)=>act((live,now)=>{
    const job=now.jobs.find(v=>v.run===p.run&&v.thread===p.thread)
    if(!job||id&&!now.tasks?.items.some(t=>t.id===id&&t.job===job))throw Error(stale)
    openRun(sid,job)
  })
  const field=(name,value)=>value&&h('div',{className:'at93-field'},h('strong',null,name),span('',value))
  const heading=i||plan||item.scheduler?'任务约定':tasks?'任务进度':'任务记录'
  const first=tasks?.first
  const unassigned=i&&first?.state==='pending'&&['pending','recorded'].includes(state)
  const phase=first?.summaryReview&&!clarify&&!attention?'结论待核对':first&&!unassigned&&!item.delivery80&&!['confirm','expired','cancelled'].includes(state)?taskStates97[first.state]:label
  const active=first?.job?.required
  const remaining=active?.reason&&first?.state==='running'?active.reason:''
  const hint=first?['剩余 '+tasks.items.length+' 项',first.owner,clarify&&reason||remaining||
    (tasks.attention?first.reason||first.title:first.title||first.reason)].filter(Boolean).join(' · '):
    reason||next||i?.goal||(context&&context.runs+' 项分工 · '+context.deliveries+' 条交付')
  const shown=text=>text&&tasks?.items.some(t=>t.title===text||t.reason===text)
  return h('section',{className:'at9 at93-contract notranslate','data-source':item.key,'data-anchor':item.key,
    'data-state':state,'data-attention':attention,'aria-label':heading},
    h('button',{type:'button',className:'at9-link at93-toggle','aria-expanded':open,onClick:()=>toggle(!open)},
      h('strong',null,heading),span('at93-state',phase),hint&&span('at9-ell',hint)),
    open&&box('at93-body',
      remainingRows97(view,locate,inspect),
      item.requirementEvidence&&h(evidenceList122,{evidence:item.requirementEvidence,view,locate}),
      reason&&!shown(reason)&&field(attention?'需留意':'进展',reason),
      field('目标',i?.goal),field('范围',i?.scope?.join('、')),
      field('验收条件',i?.acceptance?.join('；')),field('禁止事项',i?.prohibitions?.join('；')),
      field('计划步骤',i?.next?.length===1&&i.next[0]===next||i?.next?.every(shown)?null:i?.next?.join(' → ')),
      !shown(plan?.title)&&field('当前步骤',plan?.title),
      !shown(next)&&field('下一步',next),
      i&&box('at9-subtle at93-origin',i.origin==='leader'?'负责人整理':'系统按原话识别',
        ' · 登记不会授予执行权限。',cancel&&'撤销登记不会停止已派发的分工。'),
      (clarify||cancel)&&box('at93-actions',
        clarify&&!dialog&&btn('补充说明 · 写入草稿',supplement,'at9-link at93-clarify',busy),
        cancel&&btn('撤销登记',revoke,'at9-link at93-cancel',busy)),
      error&&h('div',{className:'at9-error',role:'alert'},error),
      context93(view,locate,inspect)))
}
