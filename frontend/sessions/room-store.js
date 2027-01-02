const parts=state.parts
parts.navigate=typeof ctx.uiWorkspace?.openSession==='function'
parts.editor=typeof ctx.conversation?.input?.for==='function'
const hostSlot=(host,key,options,component)=>{
  const fail=()=>{parts[key]=false;console.warn('[AgentTeams] 入口未注册',options.name)}
  try{
    host.slots.inject(options.name,()=>{
      try{
        const off=host.slots.register(options,component)
        parts[key]=true
        return ()=>{delete parts[key];off?.()}
      }catch{fail()}
    })
  }catch{fail()}
}
const cache=new Map(),pending=new Map(),streams=new Map(),intents=new Map()
// Native Chat intentionally ignores command-only activity. Contribute a
// separate activity signal for our receipts, without a synthetic turn.
const activity='local-team-receipts'
if(ctx.uiConversation?.events?.register&&ctx.uiConversation?.views?.register){
  ctx.uiConversation.events.register({kind:activity,target:activity,
    match:e=>e.type==='command/run'&&e.data.name===mentionCommand?{role:'start',id:String(e.data.commandId)}:null,
    start:()=>true,update:()=>true,
    buildViewNode:c=>({key:c.key,id:c.id,kind:activity,target:activity,data:true})})
  ctx.uiConversation.views.register({target:activity,isActive:v=>v===true,create:()=>{
    let shown=false
    return {empty:false,replace:({nodes})=>shown=nodes.length>0,apply:({upserts})=>shown=shown||upserts.length>0}
  }})
}
let right=null,disposed=false,generation=0
// The transcript is virtualized. Keep one scoped sheet while any team
// surface is mounted, instead of copying it into every command record.
let stylesheet,users=0
function useStyles(visible=true){
  const effect=React.useInsertionEffect||useEffect
  effect(()=>{
    if(!visible)return
    if(!stylesheet){
      stylesheet=document.createElement('style')
      stylesheet.textContent=nativeStyle
      document.head.append(stylesheet)
    }
    users++
    return ()=>{if(--users===0){stylesheet.remove();stylesheet=null}}
  },[visible])
}
const read=async session=>{
  const current=cache.get(session)
  if(current&&current.expires>Date.now())return current.data
  if(pending.has(session))return pending.get(session)
  const token=generation
  const promise=api('identity',{session}).then(data=>{
    if(!disposed&&token===generation){
      if(cache.size>=48)cache.delete(cache.keys().next().value)
      cache.set(session,{data,expires:Date.now()+(data.speaker?15000:1800)})
    }
    return data
  }).finally(()=>{if(pending.get(session)===promise)pending.delete(session)})
  pending.set(session,promise)
  return promise
}
// A single snapshot and poller serves every command card, the dock and
// the right pane. No per-message requests or subscriptions on plain chats.
const streamFor=sid=>{
  if(!streams.has(sid))streams.set(sid,{sid,listeners:new Set(),view:{sid},timer:0,last:0})
  return streams.get(sid)
}
function unpack49(previous,packet){
  const prior=previous.data
  if(!packet.format)return packet
  if(packet.format==='full')return packet.data
  const invalid=()=>{throw Error('会话快照已失效，正在重新读取。')}
  if(!prior||!previous.revision)return invalid()
  if(packet.format==='same'&&previous.revision===packet.revision)return prior
  if(packet.format!=='delta'||packet.base!==previous.revision||!packet.rest||
    ['sessionId','team','bindingId'].some(k=>packet.rest[k]!==prior[k]))return invalid()
  const data={...packet.rest}
  for(const [key,rows] of Object.entries(packet.delta)){
    const archive=key==='inboxArchive'&&packet.sparse===true
    if(!archive&&!['group','projects','callChains','members','tasks','workflows','reviewRows','taskContexts','workControls','archivedPlans','messages'].includes(key))return invalid()
    if(packet.sparse===true){
      const {length,edits}=rows||{}
      if(!Number.isSafeInteger(length)||length<0||length>128000||!Array.isArray(edits))return invalid()
      const old=prior[key]
      if(!edits.length&&old&&(archive?Object.keys(old).length:old.length)===length){data[key]=old;continue}
      const next=(archive?Object.entries(old||{}):old||[]).slice(0,length)
      let last=-1
      for(const edit of edits){
        if(!Array.isArray(edit)||edit.length!==2)return invalid()
        const [i,value]=edit
        if(!Number.isSafeInteger(i)||i<=last||i>next.length||i>=length||value==null||
          archive&&(!Array.isArray(value)||value.length!==2||typeof value[0]!=='string'))return invalid()
        next[i]=value
        last=i
      }
      if(next.length!==length)return invalid()
      data[key]=archive?Object.fromEntries(next):next
      continue
    }
    if(!Array.isArray(rows))return invalid()
    // An unchanged section keeps its immutable identity across policy-only
    // updates. Never reuse on truncation, missing rows or change of binding.
    const old=prior[key]
    data[key]=old?.length===rows.length&&rows.every((v,i)=>v===null&&old[i]!=null)
      ?old:rows.map((v,i)=>v===null?(old?.[i]??invalid()):v)
  }
  return data
}
const reviewPrefs=new Map()
const reviewKey=id=>'agentteams.review59.'+id
const enabled59=id=>{
  if(!id)return false
  if(reviewPrefs.has(id))return reviewPrefs.get(id)
  try{return localStorage.getItem(reviewKey(id))==='1'}catch{return false}
}
const refresh=async(sid,force=false)=>{
  const st=streams.get(sid)
  if(!st||disposed||!st.listeners.size)return
  if(st.loading){
    if(!force)return
    // A pre-click poll must not satisfy a post-commit refresh. All clicks
    // during this read share the same fresh pass, including its completion.
    if(!st.nextRead){
      let resolve
      const done=new Promise(r=>{resolve=r})
      st.nextRead={done,resolve}
    }
    return st.nextRead.done
  }
  clearTimeout(st.timer)
  if(document.hidden&&!force)return
  st.loading=true
  const ctrl=st.controller=typeof AbortController==='undefined'?null:new AbortController()
  st.deadline=ctrl&&setTimeout(()=>ctrl.abort(),30000)
  let result
  try{
    // Only the stream holds the previous snapshot while waiting for DSH.
    // A closed room can drop it even if the transport ignores abort().
    const workspace=st.view.data?.workspaceId
    const reviewWorkspace=enabled59(workspace)?workspace:undefined
    const packet=await api('sessionInfo',{session:sid,protocol:1,watchWorkflow:true,revision:st.view.revision,indexSections:true,messageRows:true,sparseRows:true,reviewWorkspace},ctrl?.signal)
    if(disposed||streams.get(sid)!==st||!st.listeners.size)return
    const data=unpack49(st.view,packet)
    if(data.kind==='team'&&data.workspaceId!==workspace&&enabled59(data.workspaceId))st.again=true
    if(data.sessionId!==sid||!Array.isArray(data.members)||!Array.isArray(data.projects))throw Error('团队会话绑定已变更。')
    // Resume only the visible root after reconnect. Never ask from sidebar
    // projections, and never re-open a card the user explicitly skipped.
    if(data.kind==='team'&&data.canPost&&!document.hidden&&data.workflows?.some(w=>w.tasks?.some(t=>t.restoreApproval))&&
      document.querySelector('[data-conversation-session]')?.dataset.conversationSession===sid){
      for(const w of data.workflows){
        if(w.state!=='active'||w.held||w.draft?.length||!w.tasks.some(t=>t.restoreApproval))continue
        const key=JSON.stringify([data.bindingId,w.id,w.version])
        st.resumingApprovals??=new Set()
        if(st.resumingApprovals.has(key))continue
        st.resumingApprovals.add(key)
        void api('operationApproval',{session:sid,team:data.team,bindingId:data.bindingId,id:w.id,version:w.version,resume:true})
          .catch(()=>{}).finally(()=>{if(streams.get(sid)===st)refresh(sid,true)})
      }
    }
    if(isWorkspace(data)&&data.kind==='task'){
      const t=data.currentTask
      if(!t?.thread||data.thread!==t.thread||t.session&&t.session!==sid)throw Error('找不到与当前窗口匹配的任务。')
      const d=await api('detail',{session:sid,id:t.thread},ctrl?.signal)
      if(d.id!==t.thread||d.owner!==data.team||!d.window||d.window.thread!==t.thread||
        d.window.session&&d.window.session!==sid||d.window.bindingId!==data.bindingId||d.window.run!==d.run)
        throw Error('任务窗口已变更，请重新打开。')
      Object.assign(data,{detail:d,currentTask:d.window,run:d.run,revision:archiveVersion(d.window),archived:d.window.archived})
    }
    st.workflowCursor=packet.workflowCursor
    if(packet.format!=='same')result={sid,data,revision:packet.format?packet.revision:undefined}
    st.failures=0
  }catch(e){
    st.failures=Math.min((st.failures||0)+1,4)
    result={sid,error:ctrl?.signal.aborted?'读取超时，将自动重试。':e.message||'无法读取团队会话。'}
  }
  finally{
    clearTimeout(st.deadline);st.deadline=null
    const next=st.nextRead
    st.nextRead=null
    st.loading=false;st.controller=null
    if(next){
      if(!disposed&&streams.get(sid)===st&&st.listeners.size){
        next.resolve(refresh(sid,true))
      }else next.resolve()
      return
    }
    if(!disposed&&streams.get(sid)===st&&st.listeners.size){
      st.last=Date.now()
      if(result){
        st.view=result
        if(result.data?.kind==='team'&&typeof activity56!=='undefined'&&activity56.has(sid))scheduleActivity56()
        for(const notify of st.listeners)notify(st.view)
        if(disposed||streams.get(sid)!==st||!st.listeners.size)return
      }
      const current=st.view.data
      if(force&&current?.workflows?.some(w=>w.state==='active'||w.draft?.length))
        st.warm=Math.max(st.warm||0,Date.now()+7000)
      const active=current?.externalRuns?.some(r=>r.status==='planning'||r.status==='running')||current?.projects.some(p=>currentRun(p.status)||p.status==='queued')||current?.tasks?.some(t=>!t.archived&&(currentRun(t.status)||t.queued))||
        currentRun(current?.currentTask?.status)||current?.currentTask?.validation?.state==='running'||current?.tasks?.some(t=>t.validation?.state==='running')
      const delay=st.again?0:st.view.error?Math.min(30000,3750*2**st.failures):active?1200:st.warm>Date.now()?1600:20000
      st.again=false
      st.timer=setTimeout(()=>refresh(sid),delay)
    }
  }
}
// Only an open task-progress tab waits for a plan change. A single request
// serves every such tab on this room stream. No timer fetches extra snapshots
// on idle rooms. Keep the ordinary poller for legacy and offline backends.
function watchProgress42(sid,team,bindingId){
  const st=streams.get(sid)
  if(!st?.workflowCursor||!team||!bindingId||typeof AbortController==='undefined')return
  if(st.watch?.team!==team||st.watch?.bindingId!==bindingId){
    st.watch?.dispose()
    const watch=st.watch={team,bindingId,users:0}
    let timer,controller,deadline
    const active=()=>!disposed&&!document.hidden&&streams.get(sid)===st&&st.watch===watch&&
      st.listeners.size&&st.view.data?.bindingId===bindingId&&st.view.data.team===team
    const wait=async()=>{
      if(!active()||!st.workflowCursor)return
      const request=controller=new AbortController()
      deadline=setTimeout(()=>request.abort(),18000)
      let delay=3000
      try{
        const cursor=st.workflowCursor
        const reply=await api('watchWorkflow',{session:sid,team,bindingId,cursor},request.signal)
        if(!active()||controller!==request||request.signal.aborted)return
        if(reply.changed===true&&cursor===st.workflowCursor){
          // One read after the batch. Newer changes during this read will
          // invalidate its cursor even if a poll was already in flight.
          await refresh(sid,true)
        }
        if(typeof reply.changed==='boolean')delay=reply.changed?320:40
      }catch{/* retain the normal snapshot on a dropped notification */}
      finally{
        if(controller===request){
          clearTimeout(deadline)
          controller=null
          if(active())timer=setTimeout(wait,delay)
        }
      }
    }
    const stop=()=>{
      clearTimeout(timer);clearTimeout(deadline)
      controller?.abort();controller=null
    }
    const sync=()=>{stop();if(active())timer=setTimeout(wait,0)}
    watch.dispose=()=>{
      document.removeEventListener('visibilitychange',sync)
      stop()
      if(st.watch===watch)st.watch=null
    }
    document.addEventListener('visibilitychange',sync)
    sync()
  }
  const watch=st.watch
  watch.users++
  return ()=>{if(!--watch.users)watch.dispose()}
}
function releaseStream149(st){
  st.watch?.dispose()
  clearTimeout(st.timer);clearTimeout(st.nativeTimer);clearTimeout(st.deadline)
  st.listeners.clear()
  st.nextRead?.resolve();st.nextRead=null
  st.display43=null;st.view={sid:st.sid}
  st.controller?.abort()
}
function useRoom(sid){
  const [view,setView]=useState(()=>sid?streams.get(sid)?.view:null)
  useEffect(()=>{
    if(!sid){setView(null);return}
    const st=streamFor(sid)
    st.listeners.add(setView);setView(st.view)
    // Prepending history mounts many action slots at once. Reuse the
    // current room snapshot while navigating. Normal polling stays live.
    if(!st.last||Date.now()-st.last>3000&&!st.display43?.jump?.pending)refresh(sid)
    return ()=>{
      st.listeners.delete(setView)
      if(!st.listeners.size&&streams.get(sid)===st){streams.delete(sid);releaseStream149(st)}
    }
  },[sid])
  return view?.sid===sid?view:{sid}
}
const invalidate=()=>{
  generation++;cache.clear();pending.clear()
  for(const sid of streams.keys())refresh(sid,true)
}
ctx.effect(()=>{
  const onActivity144=id=>{
    const st=streams.get(id)
    if(!disposed&&st?.listeners.size&&st.view.data?.kind==='team')refresh(id,true)
  }
  if(typeof mountedActivity144!=='undefined')mountedActivity144.add(onActivity144)
  const visible=()=>{if(!document.hidden)for(const sid of streams.keys())refresh(sid)}
  changes.addEventListener('profiles',invalidate)
  changes.addEventListener('entered',invalidate)
  document.addEventListener('visibilitychange',visible)
  return ()=>{
    disposed=true
    if(typeof mountedActivity144!=='undefined')mountedActivity144.delete(onActivity144)
    changes.removeEventListener('profiles',invalidate)
    changes.removeEventListener('entered',invalidate)
    document.removeEventListener('visibilitychange',visible)
    for(const st of streams.values())releaseStream149(st)
    cache.clear();streams.clear();pending.clear();intents.clear()
  }
},'teams.sessionCache')
