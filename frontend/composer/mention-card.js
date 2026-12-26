function MentionCard({sid,node,renderFactorySlot}){
  useStyles()
  const outcome=node.outcome,receipt=parseObject(outcome?.text),args=parseObject(node.args)
  const view=useRoom(outcome?.kind==='success'?sid:null)
  const data=view.data,record=commandRecord(sid,data,receipt)
  const {project:p,member,user,reply,notice}=record||{}
  const question=(text,valid)=>{
    const pics=valid&&outcome?.kind==='success'&&receipt?.pictures
    if(!Array.isArray(pics)||!pics.length||!renderFactorySlot)return text
    const used=new Set(),parts=[]
    const draw=(ref,index)=>{
      used.add(index)
      return h('span',{key:'pic'+index,className:'ati-rendered'},
        renderFactorySlot('conversation.images.content',{
          images:[{attachment:ref}],align:'end',
          loadImage:attachment=>ctx.uiConversation.imageUrl(sid,attachment)
        }))
    }
    let start=0,mark
    while((mark=findPicture(text,start))){
      const i=mark.data.index-1
      parts.push(text.slice(start,mark.start),!used.has(i)&&pics[i]?draw(pics[i],i):text.slice(mark.start,mark.end))
      start=mark.end
    }
    parts.push(text.slice(start))
    pics.forEach((ref,i)=>{if(!used.has(i))parts.push(draw(ref,i))})
    return parts
  }
  const [issue,report]=useState('')
  // The leader's real DSH user turn and answer already render in this chat.
  if(outcome?.kind==='success'&&receipt?.mainSession===sid)return null
  // A tester mention reserves a proposal, not a parallel member job.
  // Keep the command prompt and bind only its own acceptance progress,
  // including after reloading or starting another acceptance later.
  if(outcome?.kind==='success'&&receipt?.qaAnchor&&receipt.qaId){
    if(node.commandId&&receipt.qaAnchor!=='c:'+node.commandId)return null
    const valid=data?.sessionId===sid&&receipt.team===data.team&&(!args?.target||args.target===receipt.target)
    const progress=valid&&qaProgressFor(data,receipt.qaAnchor)
    const pending=valid&&(data.qaDiscovery?.anchor===receipt.qaAnchor||data.qaDiscovery?.id===receipt.qaId)
    const label=receipt.name||'测试工程师'
    const submitted=valid&&!pending&&(progress?.submitted||!progress)
    return h('article',{className:'at9 at9-message at-qa-request notranslate',lang:'zh-CN',translate:'no','aria-label':'验收请求 '+label},
      box('at9-question',span('at9-prompt',args?.text?h(React.Fragment,null,h('b',null,'@'+label+' '),args.text):
        node.args?.trim()||'@'+label)),
      submitted&&h(QaSubmission,{key:JSON.stringify([sid,data.bindingId,receipt.qaAnchor,receipt.target,progress?.id]),
        sid,data,receipt,original:args?.text,progress}),
      progress?h(QaProgressCard,{sid,data,progress}):
      pending?box('at9-row',span('at9-fill','等待确认验收范围与资料'),
        btn('选择验收资料',()=>changes.dispatchEvent(new CustomEvent('qa-open',{detail:sid})),'at9-action')):
      view.error?box('at9-error',view.error):!submitted&&box('at9-subtle',data?'此请求暂无进度记录，可在「测试与验收」查看历史报告。':'正在核对验收进度…'),
      progress&&progress.id===data.qaDraft?.id&&h(QaReviewSlot,{sid,id:progress.id}))
  }
  // The intervention already appears under the selected member's work.
  if(args?.op==='supplement'){
    if(outcome?.kind==='success'&&receipt?.noteId)return null
    return box('at9-subtle',outcome?.kind==='error'?outcome.text:'正在核对补充附件…')
  }
  if(args?.thread||receipt?.task){
    // A supplementary message is an acknowledgement, not a synthetic
    // reply. Only display a personal answer after a separate new run.
    const t=data?.currentTask,valid=!!(data?.kind==='task'&&data.sessionId===sid&&receipt?.team===data.team&&
      receipt.thread===t?.thread&&args?.thread===t.thread&&receipt.run&&receipt.requestId&&receipt.requestId===args.requestId&&
      receipt.target===args.target&&receipt.task?.bindingId===data.bindingId)
    const actor=valid&&data.members.find(a=>a.id===receipt.target)
    const rows=valid?(data.detail?.messages||[]).filter(m=>m.run===receipt.run&&(!m.thread||m.thread===receipt.thread)):[]
    const letter=receipt?.mailId&&rows.find(m=>m.kind==='user'&&m.mailId===receipt.mailId&&(!m.toId||m.toId===receipt.target))
    const result=valid&&args.run!==receipt.run&&rows.findLast(m=>m.kind==='reply'&&m.agentId===receipt.target)
    const label=actor?.name||args?.targetName||'成员'
    return h('article',{className:'at9 at9-message at10-ack notranslate',lang:'zh-CN',translate:'no','aria-label':'任务点名 '+label},
      args?.text&&box('at9-question',span('at9-prompt',h('b',null,'@'+label+' '),question(args.text,valid))),
      outcome?.kind==='error'||view.error?box('at9-error',outcome?.kind==='error'?outcome.text:view.error):
      !outcome||!data?box('at9-subtle','正在核对任务…'):
      !valid?box('at9-subtle','未找到与本次点名对应的任务记录。',btn('刷新',()=>refresh(sid,true),'at9-link')):
      box('at9-speech',actor&&face(actor,32),box('at9-body',
        box('at9-byline',h('strong',null,label),actor&&span('at9-role',dutyOf(actor)),
          span('at9-state',letter?.delivery||receipt.delivery||'已提交'),h('time',null,tick(node.time))),
        letter?.deliveryReason&&box('at9-subtle',letter.deliveryReason),
        result?.text&&box('at9-answer',MarkdownText?h(MarkdownText,{text:result.text,labels:markdownLabels}):span('at9-plain',result.text)),
        btn('查看本任务',()=>openPanel(sid,{thread:t.thread}),'at9-link'))))
  }
  const name=reply?.name||p?.name||receipt?.name||args?.targetName
  const who={...member,name:name||'团队成员',isLeader:reply?.isLeader??member?.isLeader}
  const prompt=user?.text||args?.text||(typeof node.args==='string'&&!args?node.args.trim():'')
  const error=outcome?.kind==='error'?outcome.text||'派发失败。':
    outcome&&!receipt?'无法核对这条点名记录。':view.error
  const pending=!outcome||(!error&&!data)
  const running=p&&currentRun(p.status)&&p.status!=='approval'
  const failure=p&&['interrupted','blocked','rejected','failed'].includes(p.status)
  const pick=()=>{
    try{mention(sid,data.team,member);report('')}catch(e){report(e.message)}
  }
  if(record&&data.group?.some(m=>m.run===p.run)&&!error)
    return h(GroupFeed,{sid,data,anchor:'r:'+p.run,direct:p.run,question})
  return h('article',{className:'at9 at9-message notranslate',lang:'zh-CN',translate:'no','aria-label':name?'点名 '+name:'团队点名'},
    prompt&&box('at9-question',
      span('at9-prompt',name&&h('b',null,'@'+name+' '),question(prompt,!!record),
        user?.attachment&&!receipt?.pictures?.length&&span('at9-file',glyph('image'),user.attachment),
        user?.file&&span('at9-file',glyph('clip'),user.file))),
    box('at9-speech',
      member?.enabled&&data?.canPost?
        h('button',{type:'button',className:'at9-face',title:'继续点名 '+name,onClick:pick},face(who,36)):face(who,36),
      box('at9-body',
        box('at9-byline',h('strong',null,who.name),member&&span('at9-role',dutyOf(who)),
          p&&span('at9-state '+p.status,running&&runBars(),statusName(p.status)),
          h('time',{title:format(node.time)},tick(node.time))),
        error?box('at9-error',error):
        pending?box('at9-subtle',outcome?'正在读取任务…':'正在确认点名…'):
        !record?box('at9-subtle','此会话中没有匹配的任务记录。',btn('刷新',()=>refresh(sid,true),'at9-link')):
        box('at9-content',
          reply?.text&&box('at9-answer',MarkdownText?h(MarkdownText,{text:reply.text,labels:markdownLabels}):span('at9-plain',reply.text)),
          p.waiting&&box('at9-subtle',p.waiting.title||'请核对任务后审批。'),
          failure&&box('at9-error',notice?.text||'任务未完成，请核对执行记录。'),
          !reply&&!p.waiting&&!failure&&box('at9-subtle',running?'正在处理你的要求…':'此任务没有可显示的文字回复。'),
          box('at9-links',
            btn(p.waiting?'查看审批':'任务详情',()=>openPanel(sid,{thread:p.thread,run:p.run}),'at9-link'),
            p.sessionId&&btn('原始会话',()=>ctx.uiWorkspace.openSession(p.sessionId),'at9-link'),
            h('span',null,reply?.model||member?.model))),
        issue&&box('at9-error',issue))))
}
hostSlot(ctx,'command',{
  name:'conversation.chat.commandview',key:mentionCommand,inject:sid=>({sid})
},MentionCard)
