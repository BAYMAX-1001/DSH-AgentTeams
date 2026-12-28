// Task affinity lives in the same native draft as the prompt. No global
// "last task" or separate text buffer. The receipt code is resolved only
// after DSH locks the draft, and is never a substitute for authorisation.
const issueSource79='agentteams-topic'
const topicChips79=input=>(input?.occurrences||[]).filter(o=>o.source===issueSource79)
const stale79='原任务已结束或会话已变化，请重新选择任务或独立提问。'
const topicCache79=new WeakMap()
function validTopicMedia79(state){
  if(!state.attachmentIds?.length)return true
  const files=ctx.conversation?.resolveDraftAttachments?.(state.attachmentIds)
  return files?.length===state.attachmentIds.length&&files.every(a=>['image','file'].includes(a.kind))
}
function topics79(sid,data){
  if(!data||data.sessionId!==sid||data.kind!=='team'||!data.bindingId||!data.active||data.pending||!mayPost(data))return []
  if(topicCache79.has(data))return topicCache79.get(data)
  const jobs=new Map(),codes=new Map(),out=[]
  const halted=new Set((data.workControls||[]).filter(w=>w.mode==='halt').map(w=>w.anchor))
  for(const p of data.projects||[]){
    if(!p.anchor?.startsWith('u:')||!['pending','sent'].includes(p.dispatchState))continue
    if(!jobs.has(p.anchor))jobs.set(p.anchor,[])
    jobs.get(p.anchor).push(p)
  }
  for(const m of data.group||[]){
    if(!jobs.has(m.key)||!/^[a-f0-9]{10}$/.test(m.issueCode||''))continue
    codes.set(m.issueCode,(codes.get(m.issueCode)||0)+1)
    if(m.deleted||m.followup||halted.has(m.key))continue
    const group=jobs.get(m.key)
    out.push({key:m.key,code:m.issueCode,label:roundExcerpt37(m.text||'')||'原问题',at:tick(m.time),
      names:[...new Set(group.map(p=>p.name||data.members?.find(a=>a.id===p.member)?.name).filter(Boolean))].join('、'),
      status:group.some(p=>p.status==='approval')?'待审批':group.some(p=>p.receipt?.paused)?'已暂停':
        group.some(p=>p.status==='running')?'执行中':group.some(p=>p.dispatchState==='pending')?'待处理':'待汇总'})
  }
  const unique=out.filter(o=>codes.get(o.code)===1)
  topicCache79.set(data,unique)
  return unique
}
function decode79(ref){
  try{
    const value=JSON.parse(ref)
    if(Array.isArray(value)&&value.length===6&&value.every(v=>typeof v==='string')&&['',' '].includes(value[5]))return value
  }catch{}
  return []
}
function resolve79(sid,data,ref){
  const [session,binding,team,key,code]=decode79(ref)
  if(!sid||session!==sid||data?.sessionId!==sid||binding!==data.bindingId||team!==data.team||
    !data.active||data.kind!=='team'||data.pending||!mayPost(data))return
  if(!key&&!code)return {key:'',label:'独立提问'}
  return topics79(sid,data).find(t=>t.key===key&&t.code===code)
}
const spelling79=ref=>{
  const [sid,,,anchor]=decode79(ref)
  if(!sid)return '未关联'
  const name=resolve79(sid,latest(sid),ref)?.label
  return anchor?'补充 · '+(name?Array.from(name).slice(0,16).join('')+(Array.from(name).length>16?'…':''):'请核对原任务'):'独立提问'
}
function chooseTarget79(sid,anchor,expected){
  const input=facade(sid),state=input?.state.getSnapshot(),host=ctx.sessions.binding(sid)?.session?.getSnapshot()
  const data=latest(sid),choices=topics79(sid,data),pick=choices.find(t=>t.key===anchor)
  const prior=topicChips79(state)
  if(!parts.topic79||host?.sessionId!==sid||host.removed||host.subagent||data?.sessionId!==sid||data.kind!=='team'||
    !data.bindingId||!data.active||data.pending||!mayPost(data)||anchor&&!pick||
    expected&&(expected.team!==data.team||expected.bindingId!==data.bindingId))throw Error(stale79)
  if(state?.phase!=='plain'||input.editor?.isComposing?.()||!input.canInsertReferences?.()||
    prior.length>1||prior.length&&prior[0].offset!==0||/^\s*(?:[/@＠]|【追加 #)/u.test(state.draft))
    throw Error('已有指令、点名或引用位置异常，请先核对输入框。')
  const span={start:0,end:prior.length,draftRev:state.draftRev}
  if(anchor==null){
    if(!prior.length)return true
    if(decode79(prior[0].ref)[5]&&state.draft[prior[0].length]===' ')span.end++
    if(!input.insertText('',span))throw Error('草稿已变化，请重试。')
  }else{
    if(anchor&&(!validTopicMedia79(state)||state.occurrences?.some(o=>o.source!==issueSource79&&!isPicture(o))||input.draftSnapshot?.quotes?.length))
      throw Error('请检查附件是否有效，移除其他引用后再补充。')
    // The native editor inserts a separator only if the draft doesn't
    // already start with one. Remember which space we own on removal.
    const separator=prior.length?decode79(prior[0].ref)[5]||'':state.draft.startsWith(' ')?'':' '
    const ref=JSON.stringify([sid,data.bindingId,data.team,anchor,pick?.code||'',separator])
    const label=spelling79(ref)
    if(!input.insertReference?.({source:issueSource79,ref,label,appearance:'session',clipboardText:label},span))
      throw Error('无法添加关联，请检查草稿后重试。')
  }
  input.focus()
  return true
}
// The reply dialog supplies its own verified text and attachments, not
// chips from the user's ordinary draft. Both paths use the same wire rules.
function topicPrefix79(code,body){
  const prefix='【追加 #'+code+'】',text=body.trim()
  if(body.includes('\n\n')||prefix.length+body.length>2000)throw Error('请移除空行，过长内容可拆开发送或改为独立提问。')
  if(/^(?:另一个问题|另外(?:一个)?问题|新任务|新问题|另外帮我|换个话题)/u.test(text))throw Error('内容要求另开问题，请先切换为独立提问。')
  return !text?prefix+' 请核对补充的附件。':prefix
}
const topicCodec79={
  clipboardText:spelling79,
  async serialize(ref,signal){
    // Host publishes the locked phase immediately after invoking the
    // reference codecs. Never trust a pasted chip in another Session.
    await Promise.resolve()
    const [sid]=decode79(ref)
    if(!sid||signal?.aborted)throw Error(stale79)
    const input=facade(sid),state=input?.state.getSnapshot(),chips=topicChips79(state)
    const host=ctx.sessions.binding(sid)?.session?.getSnapshot(),pick=resolve79(sid,latest(sid),ref)
    if(disposed||!pick||host?.sessionId!==sid||host.removed||host.subagent||state?.phase!=='sending'||
      chips.length!==1||chips[0].offset!==0||chips[0].ref!==ref)throw Error(stale79)
    const body=state.draft.slice(chips[0].length),text=body.trim()
    if(!text&&!state.attachmentIds?.length)throw Error('请先填写要发送的内容。')
    if(/^(?:[/@＠]|【追加 #)/u.test(text))throw Error('点名或发送命令前，请先取消输入框的任务关联。')
    if(!pick.key)return '新问题：'
    if(!validTopicMedia79(state)||state.occurrences.some(o=>o.source!==issueSource79&&!isPicture(o))||input.draftSnapshot?.quotes?.length)
      throw Error('请检查附件是否有效，移除其他引用后再补充。')
    return topicPrefix79(pick.code,body)
  }
}
registerSource('topic79',{trigger:'@',name:issueSource79,showGroupTitle:false,
  async candidates(){return []},onPick(){},codec:topicCodec79},'teams.topic')
// Keep the wire spelling intact for replay and export. A coincidental
// literal in a non-team conversation must still render verbatim.
if(ctx.uiConversation?.userText?.register){
  try{
    ctx.uiConversation.userText.register({id:issueSource79,order:12,match(text,from){
      if(from!==0)return
      const hit=/^【追加 #([a-f0-9]{10})】/u.exec(text)
      if(hit)return {id:issueSource79,start:0,end:hit[0].length,data:{code:hit[1]}}
    }})
    hostSlot(ctx,'topicMessage79',{name:'conversation.user.text.node',key:issueSource79,inject:sid=>({sid})},
      function TopicMessage79({sid,node,raw}){
        const {data}=useRoom(sid)
        const original=data?.kind==='team'&&data.sessionId===sid&&data.group?.find(m=>!m.deleted&&m.issueCode===node.data.code)
        return original?h('span',{className:'at79-prompt',title:roundExcerpt37(original.text||'')},'补充要求'):raw
      })
  }catch{parts.topicMessage79=false}
}
registerSource('supplement',restoreSource,'teams.restoreSupplement')
registerSource('mention',source,'teams.mentions')
