// Use the resident DSH editor, including quotes and attachment ids.
// Keep one in-memory fallback per visible blank, never a global draft.
function blankDrafts58(ctx){
  const sessions=ctx.sessions,conversation=ctx.conversation
  let current,off,timer,serial=0
  const conflicts=new Map()
  const field=id=>{
    const binding=sessions.binding(id)
    return binding&&conversation.input.for(binding.ctx)
  }
  const editable=s=>s&&(s.phase==='plain'||s.phase==='claimed')
  const empty=s=>!s.draft&&!s.attachmentIds?.length&&!s.quotes?.length&&!s.occurrences?.length
  const snapshot=f=>{
    const state=f?.state.getSnapshot()
    if(!editable(state)||empty(state))return
    const doc=f.draftSnapshot||{text:state.draft,references:state.occurrences||[],quotes:state.quotes}
    return {doc,ids:[...(state.attachmentIds||[])],rev:state.draftRev}
  }
  const remember=(id,text)=>{
    if(text){
      if(conflicts.size>=8)conflicts.delete(conflicts.keys().next().value)
      conflicts.set(id,text)
    }else conflicts.delete(id)
    fire('draftConflict58',id)
  }
  function Conflict({sid}){
    const [,update]=useState(0)
    useEffect(()=>{
      const sync=e=>{if(e.detail===sid)update(n=>n+1)}
      changes.addEventListener('draftConflict58',sync)
      return ()=>changes.removeEventListener('draftConflict58',sync)
    },[sid])
    const text=conflicts.get(sid)
    if(!text)return null
    const insert=()=>{
      const f=field(sid),s=f?.state.getSnapshot()
      if(!editable(s))return
      const end=f.projection.detectText.length
      if(f.insertText((s.draft?'\n':'')+text,{start:end,end,draftRev:s.draftRev})){
        remember(sid);f.focus()
      }
    }
    return h('div',{className:'at9 at-native-dock at43c-only',role:'status'},
      h('span',{className:'at9-ell',title:text},'另有未发送草稿 · '+text.slice(0,42)),
      btn('追加文字',insert,'at9-link'),btn('忽略',()=>remember(sid),'at9-link'))
  }
  const unregister=ctx.slots?.inject('conversation.input.dock',()=>ctx.slots.register({
    name:'conversation.input.dock',id:'agentteams-draft-recovery',order:-26,inject:sid=>({sid})
  },Conflict))
  const install=(to,id,copy,from,origin)=>{
    const {ids,doc}=copy,state=to?.state.getSnapshot()
    const fail=()=>{throw Error('未能迁移草稿，内容已留在原会话。')}
    if(!editable(state))return fail()
    if(!empty(state)){
      // Keep both drafts separate. Never silently concatenate two requests.
      if(state.draft!==doc.text&&doc.text)remember(id,doc.text)
      if(ids.length)to.notify?.('info','目标已有草稿，附件仍在原工作区。')
      return
    }
    const binding=sessions.binding(id)
    if(ids.length&&(!from||!binding||!conversation.rebindDraftFiles||!to.addAttachments(ids)))return fail()
    try{
      if(ids.length)conversation.rebindDraftFiles(id,ids,binding.session.getSnapshot().subagent===null)
      // Commands name a recipient or a task in the old room. Transfer
      // their spelling as text only, never the previous command claim.
      to.setDraft(doc.references?.length||doc.quotes?.length?{...doc,command:undefined}:doc.text)
      const applied=to.state.getSnapshot()
      if(applied.draft!==doc.text||ids.some(key=>!applied.attachmentIds?.includes(key)))fail()
      to.persistCurrentDraft?.()
      if(doc.command||doc.references?.length)to.notify?.('info','已保留草稿，请核对新工作区的引用和收件人。')
    }catch(e){
      to.setDraft('')
      for(const key of ids)to.removeAttachment(key)
      if(ids.length)conversation.rebindDraftFiles(origin,ids,true)
      throw e
    }
    const prior=from?.state.getSnapshot()
    if(editable(prior)&&prior.draftRev===copy.rev&&prior.draft===doc.text){
      from.setDraft('')
      for(const key of ids)from.removeAttachment(key)
      from.persistCurrentDraft?.()
    }
  }
  function move(origin,id){
    if(origin===id)return
    const from=field(origin),copy=snapshot(from)
    if(!copy)return
    try{install(field(id),id,copy,from,origin)}
    catch(e){from.notify?.('error','切换未完成，原草稿已保留。');throw e}
  }
  function follow(s){
    const token=++serial
    clearTimeout(timer)
    const old=current
    off?.();off=null
    if(!s){
      const all=Object.values(sessions.list.getSnapshot().byId)
      if(all.some(x=>x.retainedBy?.mainView&&!x.blank)||old&&!sessions.list.getSnapshot().byId[old.sid]?.blank){
        if(old)remember(old.sid)
        current=undefined
      }else timer=setTimeout(()=>{current=undefined},1500)
      return
    }
    const attach=(tries=0)=>{
      if(token!==serial)return
      const f=field(s.sid)
      if(!f){
        if(tries<10)timer=setTimeout(()=>attach(tries+1),40)
        return
      }
      const entry=current={...s}
      const previous=old&&sessions.list.getSnapshot().byId[old.sid]
      const changed=old&&(old.id!==s.id||old.sid===s.sid&&old.preset!==s.preset)
      if(changed&&previous?.blank&&!previous.running&&old.copy&&!old.copy.ids.length&&empty(f.state.getSnapshot())){
        // Host navigation sometimes remounts the blank without invoking
        // beforeOpen. Restore only a still-unsent and unclaimed draft.
        try{install(f,s.sid,old.copy)}catch{remember(s.sid,old.copy.doc.text)}
      }
      const capture=()=>{
        if(token!==serial)return
        const state=f.state.getSnapshot()
        entry.copy=snapshot(f)
        if(!editable(state)&&conflicts.has(s.sid))remember(s.sid)
      }
      capture()
      off=f.state.subscribe(capture)
      f.persistCurrentDraft?.()
    }
    attach()
  }
  return {move,follow,close(){++serial;clearTimeout(timer);off?.();unregister?.();conflicts.clear();current=undefined}}
}
// A workspace pick opens a different blank. A preset pick changes the
// projection on the SAME blank. Never drive navigation from old chat logs.
function linkTeamPicker(ctx){
  const sessions=ctx.sessions.list,spaces=ctx.workspaces.list
  const drafts=blankDrafts58(ctx)
  const last=new Map()
  let prev,lookup,closed=false,queued=false,reopening
  const read=()=>{
    const main=Object.values(sessions.getSnapshot().byId).filter(s=>s.retainedBy?.mainView>0)
    if(main.length!==1)return
    const s=main[0],ws=spaces.getSnapshot()
    if(!s.blank||s.running||s.parentId||s.origin||ws.phase!=='ready'||ws.archivedSessionIds?.includes(s.id))return
    const w=ws.items.find(w=>w.sessionIds.includes(s.id)&&w.path===s.cwd)
    if(w)return {sid:s.id,id:w.workspaceId,preset:s.projectionValues?.agentPreset}
  }
  const same=(a,b)=>a?.sid===b?.sid&&a?.id===b?.id&&a?.preset===b?.preset
  async function update(force=false){
    if(closed)return
    const s=read(),before=prev
    if(!force&&same(s,before))return
    prev=s
    lookup?.abort()
    try{drafts.follow(s)}catch(e){console.warn('[AgentTeams] 草稿同步失败',e)}
    if(!s)return
    const picked=!force&&s.sid===before?.sid&&s.id===before.id
    if(picked&&!s.preset?.startsWith('agentteams-team-'))return
    const controller=lookup=new AbortController()
    try{
      const {pairs:rows}=await api('workspacePairs',{},controller.signal)
      if(controller.signal.aborted||closed||!same(read(),s))return
      const here=rows.find(r=>r.workspaceId===s.id)
      if(here&&here.preset===s.preset){last.set(s.preset,s.id);return}
      if(picked){
        const choices=rows.filter(r=>r.preset===s.preset)
        const target=choices.find(r=>r.workspaceId===last.get(s.preset))||choices[0]
        if(target)await ctx.uiWorkspace.openWorkspace(target.workspaceId,id=>{
          const now=sessions.getSnapshot().byId[s.sid]
          if(controller.signal.aborted||closed||!now?.blank||now.running||now.projectionValues?.agentPreset!==s.preset)
            throw Error('已取消过期的工作区切换')
          drafts.move(s.sid,id)
        },{agentPreset:s.preset})
      }else if(here){
        const result=await ctx.remote.agentPresets.select(s.sid,here.preset)
        if(!result.ok)throw Error(result.error?.message||'团队预设不可用')
      }
    }catch(e){if(!controller.signal.aborted)console.warn('[AgentTeams] 工作区联动失败',e)}
  }
  const sync=()=>{
    // New Session can reuse this very blank and switch it to standard.
    // The host retains the new main view before releasing the previous
    // one. An ordinary manual preset change has no such handoff.
    const current=prev&&sessions.getSnapshot().byId[prev.sid]
    if(current?.blank&&current.retainedBy?.mainView>1&&current.projectionValues?.agentPreset==='standard')
      reopening={sid:prev.sid,id:prev.id,preset:'standard'}
    if(!queued){
      queued=true
      queueMicrotask(()=>{
        queued=false
        const target=reopening
        reopening=undefined
        void update(!!target&&same(target,read()))
      })
    }
  }
  const reload=()=>void update(true)
  const off=sessions.subscribe(sync),stop=spaces.subscribe(sync)
  changes.addEventListener('profiles',reload)
  sync()
  return ()=>{closed=true;lookup?.abort();off();stop();drafts.close();changes.removeEventListener('profiles',reload)}
}
// Keep workspace management reachable inside the plugin, without extra navigation rows.
function installTeamRoutes(register,enterNative,workspace){
  const open=id=>workspace().openSession(id)
  const openWorkspace=id=>workspace().openWorkspace(id)
  register('manager',{name:'main',key:panel,locale:ns},
    ({renderFactorySlot}={})=>h(Panel,{open,openWorkspace,enterNative,renderFactorySlot}))
  const workspacePanel=panel+'-workspaces'
  register('workspaces',{name:'main',key:workspacePanel,locale:ns},
    ({renderFactorySlot}={})=>h(Panel,{open,openWorkspace,enterNative,renderFactorySlot,initialView:'team'}))

}
