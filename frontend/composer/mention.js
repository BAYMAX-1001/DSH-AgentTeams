const mention=(sid,team,member,mode='parallel')=>{
  if(!member?.enabled)throw Error('该成员已停用，请刷新后再试。')
  const target=facade(sid),draft=target?.state.getSnapshot()
  if(!target||!draft)throw Error('请先打开团队会话。')
  if(topicChips79(draft).length)throw Error('点名另开分工前，请先取消输入框的任务关联。')
  const replacing=draft.phase==='claimed'&&draft.claim?.name?.startsWith('agentteams-')
  if(replacing&&supplementTag.test(draft.claim.token))throw Error('已选定补充任务。需要重新点名时，请先切换到「另开一单」。')
  if((draft.phase!=='plain'&&!replacing)||draft.occurrences?.some(o=>!isPicture(o)))throw Error('请先结束当前命令或移除引用，再点名。')
  if(replacing&&mode!=='replace'&&latest(sid)?.kind==='team'&&target.insertText&&target.caretSpan){
    if(draft.claim.name==='agentteams-'+member.id)throw Error('已点名该成员，请选择另一位。')
    const cursor=target.caretSpan().end
    const body=draft.draft.trimStart().slice(draft.claim.token.trimEnd().length).trim()
    if(mode==='relay'&&!body)throw Error('请先填写上一位成员要做的事，再选接力。')
    const join=mode==='relay'?'，然后 ':!body||/[，,、；;。！!？?]$/.test(body)?' ':'，'
    if(cursor<1||!target.insertText(join+'@'+member.name+' ',{start:cursor,end:cursor,draftRev:draft.draftRev}))
      throw Error('无法在当前光标处插入成员，请将光标放在上一位成员的要求后。')
    target.focus()
    return
  }
  const old=addressed(draft.draft,cache.get(sid)?.data?.members||[])
  // A claimed recipient is one atomic node in the editor, regardless of name length.
  const end=replacing?1:old?draft.draft.length-draft.draft.trimStart().length+1+old.name.length:/^\s*[@＠]\s*$/.test(draft.draft)?draft.draft.length:0
  if(!target.beginCommand(claim(sid,team,member),{start:0,end,draftRev:draft.draftRev})){
    if(draft.draft)throw Error('输入内容已变更，请从输入框的 @ 列表重新选择。')
    target.setDraft('@'+member.name+' ')
  }
  target.focus()
}
