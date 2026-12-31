function Delegation58({sid,data,round,display,rows,trails}){
  const {anchor,projects,answers58:answers,dispatch58:dispatch}=round
  const [copied,note]=useState(null)
  useEffect(()=>{
    if(!copied)return
    const timer=setTimeout(()=>note(null),2200)
    return ()=>clearTimeout(timer)
  },[copied])
  const leader=data.members.find(a=>a.id===dispatch.sender)
  const actor=answers.find(m=>m.agent===dispatch.sender)
  const finals=answers.filter(m=>m.replyTo===anchor)
  const current=projects.filter(p=>!p.receipt?.nextRun&&!p.execution?.leaderReview?.nextRun)
  const latest=current.length?current:projects
  const attention=latest.filter(p=>runIssue86(p)||p.execution?.monitor?.level==='warning'&&deadlineTarget(sid,data,p)||
    !['running','queued','recovering','done'].includes(p.status))
  const pending=latest.filter(p=>p.status!=='done')
  const owners=list=>[...new Set(list.map(p=>p.name||data.members.find(a=>a.id===p.member)?.name).filter(Boolean))].join('、')
  const paused=pending.some(p=>p.receipt?.paused||p.receipt?.state==='paused')||
    data.workControls?.some(w=>w.anchor===anchor&&w.mode==='hold'&&!w.released?.length)
  const stopped=pending.length&&pending.every(p=>p.receipt?.state==='stopped'||['stopped','cancelled'].includes(p.status))
  const waiting=latest.some(p=>['pending','sent'].includes(p.dispatchState))
  const highlight=!!(attention.length||pending.length||waiting)
  const phase=stopped?'paused':attention.length?'attention':paused?'paused':'busy'
  const status=stopped?'已停止':attention.some(p=>p.status==='approval')?'等待你的审批':
    attention.some(p=>p.execution?.leaderReview?.action==='ask'&&!p.execution.leaderReview.answered)?'需要你确认':
    attention.some(p=>p.dispatchState==='failed')?'负责人汇总未完成':attention.length?'需要处理':
    paused?'后续分工已暂停':pending.length?pending.every(p=>p.status==='queued')?'已排队':
    pending.every(p=>p.status==='recovering')?'正在恢复':
    pending.every(p=>p.status==='queued'||p.execution?.waiting)?pending.length===1?pending[0].execution.label:'等待中':
    '正在处理':waiting?'等待负责人汇总':
    latest.some(p=>p.summaryAdopted)?'已采用汇总 · 未验收':
    latest.some(p=>p.summaryReview||p.summaryChoice)?'结论待核对':finals.length?'已完成':'成员已交付'
  const leadNotes=answers.filter(m=>!m.replyTo)
  const detail=latest.length>1?(latest.length-pending.length)+' / '+latest.length+' 项已完成':
    !pending.length?'成员已交付':phase==='busy'?pending[0].receipt?.label||'已委派':''
  const target='已委派给 '+(owners(latest)||'团队成员')
  const prompt=round.prompt.text?.trim()||''
  const prefix='@'+(leader?.name||actor?.name)+' '
  const title=roundExcerpt37((prompt.startsWith(prefix)?prompt.slice(prefix.length):prompt)||'团队分工')
  const raw=key=>locate43(sid,data,key,false,{original:true})
  // Use the real DSH action so its permission checks and exact event
  // cutoff are the same as in the unabridged conversation.
  const tail=(event,key)=>{
    const host=event.currentTarget.closest('[data-conversation-content]')
    return host?.dataset.conversationSession===sid&&[...host.querySelectorAll('[data-chat-flow-kind="turn-tail"]')]
      .find(el=>el.querySelector('.at18-native')?.dataset.groupMessage===key)
  }
  const copy=async(event,m)=>{
    const valid=()=>currentMessage(sid,data,m)
    if(!valid())return
    try{
      const images=messagePictures(sid,data,m,[],tail(event,m.key))
      await copyChatParts(chatCopyParts(messageText(m),images),new AbortController().signal,valid)
      note({key:m.key,text:'已复制'})
    }catch{note({key:m.key,text:'复制失败，请检查剪贴板权限'})}
  }
  const fork=(event,key)=>{
    const row=tail(event,key)
    const action=row&&[...row.querySelectorAll('[data-actions-reveal] button')].find(b=>
      /分支|branch|fork/i.test(b.getAttribute('aria-label')||b.title))
    if(action&&!action.disabled&&action.getAttribute('aria-disabled')!=='true')action.click()
    else raw(key)
  }
  const render=m=>h('div',{key:m.key,className:'at58-result','data-group-message':m.key},
    box('at9-answer',MarkdownText?h(MarkdownText,{text:m.text,labels:markdownLabels}):span('at9-plain',m.text)),
    dispatchNotice154(m.dispatchCheck,sid,data,m.originKey),
    h(DeliveryFiles,{sid,data,item:m}),
    box('at58-buttons',btn(copied?.key===m.key?copied.text:'复制',e=>copy(e,m),'at9-link'),h(GroupMenu,{sid,data,item:m}),
      h('details',{className:'at86-tools'},h('summary',null,'更多操作'),
        h('button',{type:'button',className:'at9-link',onClick:e=>fork(e,m.key)},'在新对话中分支'),
        btn('查看原消息',()=>raw(m.key),'at9-link')),h('time',{title:format(m.time)},tick(m.time))))
  return h('div',{className:'at9 at9-message at18-feed at58-turn notranslate','data-at58-anchor':anchor,
    'data-at43c-anchor':anchor,'aria-label':'团队委派与回复'},
    box('at9-speech at18-line',face(leader||{name:actor?.name||'负责人'},36),
      box('at9-body',box('at9-byline',h('strong',null,actor?.name||leader?.name||'负责人'),span('at9-role','负责人')),
        box('at78-block',
        h('div',{className:'at78-card at86-card','data-active':highlight},
        highlight?h('div',{className:'at61-progress','data-phase':phase,title},
          h('span',{className:'at61-copy'},
            h('span',{className:'at61-heading',role:'status','aria-atomic':true},
              round.ordinal86&&span('at9-role','第 '+round.ordinal86+' 次'),
              h('span',{className:'at61-target'},target),
              h('span',{className:'at61-phase'},h('strong',null,status),
                detail&&detail!==status&&detail!=='已接单'&&detail!=='已委派'&&h('span',{className:'at61-meta'},detail))))):
        h('div',{className:'at58-state',title},
          round.ordinal86&&span('at9-role','第 '+round.ordinal86+' 次'),
          h('strong',null,status),span('at86-owner',owners(latest)||'团队成员'),
          latest.length>1&&span('',(latest.length-pending.length)+' / '+latest.length)),
        h(TaskBody78,{sid,data,round,projects:latest,finals,trails,display})),
        ...leadNotes.map(render)),
        box('at62-actions',
          finals.length>0&&btn('查看最新回复',()=>locate43(sid,data,finals.at(-1).key),'at9-link at62-latest'),
          round.extras62?.length>1&&btn('查看全部 '+round.extras62.length+' 条补充',()=>filter43(sid,data,anchor),'at9-link')),
        data.reviewRows&&h(ExecutionSummary59,{sid,data,anchor,projects}),
        attention.map(p=>h('button',{key:p.run,type:'button',className:'at9-link at86-issue',
          'data-at86-issue':p.run,onClick:()=>openRun(sid,p)},
          (p.name||'成员')+' · '+(runIssue86(p)||p.execution?.monitor?.title||p.receipt?.label||statusName(p.status)))),
        ...rows)))
}
// The native turn tail is hidden while its acknowledgement is merged into
// the delegation card. Keep the receipt warning with either copy of the text.
function dispatchNotice154(check,sid,data,anchor){
  if(!check)return null
  const plans=anchor&&['rejected','partial','planned','unconfirmed','draft'].includes(check.state)&&
    planContinuations144(data).filter(t=>t.w.anchor===anchor)
  return h('div',{className:'at9 at144-dispatch-check',role:'status','data-dispatch-check':check.state},
    h('strong',null,check.title),
    h('span',null,check.interruptedFile&&plans?.length===1?'原分工已中断。请先核对本计划的步骤和文件，再从计划中继续。':check.detail),
    plans?.length===1?h(ContinuePlan144,{sid,data,plans,inline:true}):
      check.interruptedFile&&data.canPost&&btn('查看任务记录',()=>openPanel(sid,{taskList:{}}),'at9-link'))
}
