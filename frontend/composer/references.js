const facade=sid=>{
  const binding=ctx.sessions.binding(sid)
  return binding&&ctx.conversation.input.for(binding.ctx)
}
const latest=sid=>streams.get(sid)?.view.data||cache.get(sid)?.data
const claim=(session,team,member)=>{
  // Freeze the target and revisions when the chip is chosen, before the
  // user starts composing. Never retarget a draft to another round.
  const frozen=windowStamp(latest(session))
  let retry
  return {
    name:'agentteams-'+member.id,token:'@'+member.name+' ',hint:'直接交给 '+member.name,attachments:true,
    async submit(args,actx,attachments=[]){
      const state=facade(session)?.state.getSnapshot()
      let text=args.trim()
      if(state?.occurrences?.some(isPicture)){
        const images=ctx.conversation.resolveDraftAttachments(state.attachmentIds).filter(a=>a.kind==='image')
        text=pictureCommand(text,state,images)
      }
      if(!text)throw Error('请填写要交给 '+member.name+' 的消息。')
      if(text.length>16000)throw Error('消息最多 16000 字。')
      const pictures=attachments.filter(a=>a.type==='image')
      if(attachments.some(a=>!['image','file'].includes(a.type))||attachments.length-pictures.length>1||
        pictures.length>8||pictures.reduce((n,a)=>n+(a.data?.length||0),0)>8388624)
        throw Error('点名每次最多可附 8 张图片（共 6 MB）和一个文件。')
      const binding=ctx.sessions.binding(session)
      if(!binding||binding.ctx!==actx)throw Error('原会话已切换，请重新点名。')
      if(state?.occurrences?.some(o=>!isPicture(o)))throw Error('点名消息不转发原会话引用，请改为附加原文件。')
      const identity=await read(session)
      const live=latest(session)
      if(identity.kind==='task'){
        if(!frozen||JSON.stringify(windowStamp(live))!==JSON.stringify(frozen)||!canFollow(live))
          throw Error('任务或分工已更新，请核对后重新点名。')
        const actor=live.members?.find(a=>a.id===member.id&&a.name===member.name)
        if(!actor||!taskMember(live,actor))throw Error('此成员目前无法接收本轮补充。')
        if(currentRun(live.currentTask.status)&&(text.length>4000||attachments.length))
          throw Error('执行中可补充 4000 字以内的文字。请在新消息中发送附件。')
      }else if(frozen)throw Error('任务窗口已切换，请重新点名。')
      if(!mayPost(identity)||identity.team!==team||!identity.members?.some(a=>a.id===member.id&&a.enabled&&a.name===member.name))
        throw Error('本会话已无法点名该成员，请刷新团队后重新选择。')
      if(ctx.sessions.binding(session)?.ctx!==actx)throw Error('原会话已切换，请重新点名。')
      if(!retry||retry.text!==text||retry.files.length!==attachments.length||attachments.some((a,i)=>{
        const old=retry.files[i]
        return old.type!==a.type||old.receiptId!==a.receiptId||old.data!==a.data||old.name!==a.name
      }))retry={text,files:attachments,id:newMessageId()}
      const body={...frozen,target:member.id,targetName:member.name,text,requestId:retry.id}
      const result=await ctx.remote.commands.execute(session,'/'+mentionCommand+' '+JSON.stringify(body),attachments)
      if(!result?.ok)throw Error(result?.error?.message||'点名命令未能送达，请检查连接。')
      const outcome=result.value?.result
      if(!outcome)throw Error('当前会话没有点名命令，请从左侧团队入口打开。')
      if(outcome.kind!=='success')return {kind:'error',text:outcome.text||'提交失败，请检查团队设置。'}
      retry=null
      // Only the live owner's send callback may consume a short-lived proposal.
      // A command card can render again on reconnect and must never start work.
      if(identity.kind==='team'&&identity.bindingId&&!attachments.length&&text==='按上次已批准的用例复测'){
        const receipt=parseObject(outcome.text)
        if(receipt?.qaQuick&&receipt.qaIntent==='rerun'&&receipt.qaId&&receipt.qaAnchor&&
          receipt.requestId===body.requestId&&receipt.team===team&&receipt.target===member.id&&
          ctx.sessions.binding(session)?.ctx===actx){
          let result
          try{
            result=await api('browserCheck',{session,bindingId:identity.bindingId,team,op:'quickRetest',
              id:receipt.qaId,token:receipt.qaQuick,anchor:receipt.qaAnchor,requestId:body.requestId})
          }catch{
            // The command was already delivered. Never retry the launch on an
            // ambiguous network result. Reconcile with the persisted card.
          }
          if(result?.action==='choose'&&result.id===receipt.qaId&&ctx.sessions.binding(session)?.ctx===actx)
            changes.dispatchEvent(new CustomEvent('qa-open',{detail:session}))
        }
      }
      refresh(session,true)
      return {kind:'success'}
    }
  }
}
// The editor persists only the visible spelling, never the submit
// closure. A restored supplement must be re-bound by the user. The
// short suffix is a display aid and is never used to look up a job.
// DSH's persisted command schema only accepts a leading slash. Keep
// @ as the primary picker and use a slash spelling for the bound note.
const supplementTag=/^\/补充@(.{1,48})〔#([\w-]{1,8})〕/u
const reselect='原任务已更新或草稿已恢复，请重新选择要补充的任务。'
const restoreSupplement=(data,token)=>{
  const tag=supplementTag.exec(token)
  if(!tag)return
  const a=data?.members?.find(a=>a.name===tag[1])
  return {name:'agentteams-'+(a?.id||'')+':expired',attachments:true,token:tag[0]+' ',hint:reselect,
    async submit(){throw Error(reselect)}}
}
const supplementClaim=(sid,data,member,p)=>{
  const {bindingId,team}=data,{run,thread}=p,version=p.receipt.version
  const name='agentteams-'+member.id+':'+run+':'+version
  let submitting=false,retry
  return {name,attachments:true,token:'/补充@'+member.name+'〔#'+run.slice(0,8)+'〕 ',hint:'补充原任务要求，限 4000 字',
    async submit(args,actx,attachments=[]){
      const live=latest(sid),state=facade(sid)?.state.getSnapshot()
      let text=args.trim()
      const binding=ctx.sessions.binding(sid),host=binding?.session?.getSnapshot()
      const project=live?.projects?.find(x=>x.run===run&&x.thread===thread&&x.member===member.id)
      if(submitting||state?.claim?.name!==name||binding?.ctx!==actx||host&&(host.sessionId!==sid||host.removed||host.subagent)||
        !mayPost(live)||!live.active||live.pending||live.sessionId!==sid||live.kind!=='team'||live.team!==team||live.bindingId!==bindingId||
        !live.members.some(a=>a.id===member.id&&a.enabled&&a.name===member.name)||
        project?.execution?.task===null||live.group?.some(m=>m.kind==='user'&&m.run===run&&m.deleted)||
        project?.receipt?.version!==version||!project?.receipt?.actions?.includes('supplement'))
        throw Error(reselect)
      if(attachments.length!==(state.attachmentIds?.length||0)||!validTopicMedia79(state)||
        state.occurrences?.some(o=>!isPicture(o))||state.quotes?.length||facade(sid)?.draftSnapshot?.quotes?.length)
        throw Error('请检查附件是否有效，移除其他引用后再补充。')
      if(state.occurrences?.some(isPicture)){
        const images=ctx.conversation.resolveDraftAttachments(state.attachmentIds).filter(a=>a.kind==='image')
        text=pictureCommand(text,state,images)
      }
      if(!text&&attachments.length)text='请结合补充的附件核对原要求。'
      if(!text||text.length>4000)throw Error('请填写 4000 字以内的补充要求。')
      if(live.members.some(a=>text.includes('@'+a.name)||text.includes('＠'+a.name)))
        throw Error('补充只发给所选任务。需要多人分工时，请切换到「另开一单」。')
      submitting=true
      try{
        const body={op:'supplement',session:sid,team,bindingId,member:member.id,thread,run,version,text,confirmed:true}
        let result
        if(attachments.length){
          // Only a DSH command can admit actual file uploads. The group
          // control API cannot accept client-provided paths or references.
          const pictures=attachments.filter(a=>a.type==='image')
          if(attachments.some(a=>!['image','file'].includes(a.type))||attachments.length-pictures.length>1||
            pictures.length>8)
            throw Error('补充每次最多 8 张图片（共 6 MB）和一个文件。')
          const ids=JSON.stringify(state.attachmentIds)
          if(!retry||retry.ids!==ids||retry.text!==text)retry={id:newMessageId(),ids,text}
          const command='/'+mentionCommand+' '+JSON.stringify({...body,requestId:retry.id})
          const response=await ctx.remote.commands.execute(sid,command,attachments)
          if(!response?.ok)throw Error(response?.error?.message||'补充未确认，请核对原任务。')
          const outcome=response.value?.result
          if(outcome?.kind!=='success')throw Error(outcome?.text||'补充未确认，请核对原任务。')
          result=parseObject(outcome.text)
        }else result=await api('groupControl',body)
        if(!result?.noteId||result.member!==member.id||result.thread!==thread||result.run!==run)
          throw Error('未能确认补充是否送达，请先核对原任务记录。')
        return {kind:'success',text:'已加入 '+member.name+' 的原任务，将在下一步处理。'}
      }finally{submitting=false;refresh(sid,true)}
    }}
}
const exact=(sid,data,token)=>{
  if(!mayPost(data))return
  const member=data.members?.find(a=>taskMember(latest(sid)||data,a)&&'@'+a.name===token.trimEnd())
  return member?claim(sid,data.team,member):undefined
}
const source={
  trigger:'@',name:'agentteams',order:-100,showGroupTitle:false,
  async candidates({sessionId},{query,signal,position,quoted}){
    if(quoted)return []
    const info=await read(sessionId).catch(()=>null)
    if(!mayPost(info)||signal.aborted)return []
    if(position!=='leading'){
      const draft=info.kind==='team'&&facade(sessionId)?.state.getSnapshot()
      if(!draft||supplementTag.test(draft.claim?.token)||!(draft.phase==='plain'||draft.phase==='claimed'&&draft.claim?.name?.startsWith('agentteams-'))||draft.occurrences?.some(o=>!isPicture(o)))return []
    }
    return info.members.filter(a=>taskMember(latest(sessionId)||info,a)&&a.name.toLowerCase().includes(query.toLowerCase())).map(a=>({
      name:a.name,section:'团队成员 · '+info.name,description:[dutyOf(a),a.model].filter(Boolean).join(' · '),
      icon:()=>face(a,22),value:JSON.stringify([info.team,a.id,a.name])
    }))
  },
  onPick({session,candidate,position,span}){
    const [team,id,name]=JSON.parse(candidate.value)
    const sid=session.sessionId,choice=claim(sid,team,{id,name})
    if(position==='inline'){
      // A DSH command chip must be first. Move just the selected token,
      // leaving the rest of the editor and all image positions intact.
      const target=facade(sid),state=target?.state.getSnapshot()
      if(supplementTag.test(state?.claim?.token))return 'handled'
      if(state?.phase==='claimed'&&state.claim?.name?.startsWith('agentteams-')){
        if(state.draftRev===span.draftRev&&span.start>=1&&target.insertText('@'+name+' ',span))target.focus()
        return 'handled'
      }
      if(state?.phase!=='plain'||state.draftRev!==span.draftRev||!target.insertText('',span))return 'handled'
      const rev=target.state.getSnapshot().draftRev
      if(!target.beginCommand(choice,{start:0,end:0,draftRev:rev})){
        target.insertText('@'+name+' ',{start:span.start,end:span.start,draftRev:rev})
        target.notify?.('error','未绑定收件人，请点「@ 成员」后再发送。')
      }
      target.focus()
      return 'handled'
    }
    return {claim:choice}
  },
  matchSpace({sessionId},token){
    const picked=exact(sessionId,cache.get(sessionId)?.data,token)
    if(picked)return {claim:picked}
  },
  async matchClaim({sessionId},token){return exact(sessionId,await read(sessionId).catch(()=>null),token)}
}
const restoreSource={
  trigger:'/',name:'agentteams-supplement',showGroupTitle:false,async candidates(){return []},onPick(){},
  async matchClaim({sessionId},token){
    if(supplementTag.test(token))return restoreSupplement(await read(sessionId).catch(()=>null),token)
  },
  async matchEnter(_,line){
    if(supplementTag.test(line))throw Error(reselect)
  }
}
const registerSource=(key,handler,label)=>ctx.effect(()=>{
  try{
    const off=ctx.inputTriggers.registerSource(handler)
    parts[key]=true
    return ()=>{delete parts[key];off?.()}
  }catch{parts[key]=false}
},label)
