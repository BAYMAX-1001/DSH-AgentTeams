function flowMessages75(data,{run,anchor,workflow,node}){
  const index=flowIndex75(data)
  const p=run&&index.runs.get(run),c=run&&index.chains.get(run)
  const planId=workflow?.id||workflow
  const w=planId&&data.workflows?.find(w=>w.id===planId)
  if(planId&&!w||run&&(!p||planId&&p.workflow!==planId||p.node&&node&&p.node!==(node.id||node)))return []
  const chat=p&&(p.anchor||'r:'+run)
  if(run&&anchor&&![chat,c?.key,c?.source,w?.anchor].includes(anchor))return []
  const source=c?.source||w?.anchor||anchor||chat
  const owner=index.rounds.get(chat)||index.owners.get(chat)||index.rounds.get(source)||index.owners.get(source)
  const entries=[]
  const add=(label,m)=>{
    if(m&&!m.deleted&&index.messages.get(m.key)===m&&!entries.some(row=>row.m===m))entries.push({label,m})
  }
  if(!(chat||w?.anchor||anchor)?.startsWith('w:'))add('定位原始需求',owner?.prompt)
  const rows=index.byRun.get(run)||[]
  for(const m of rows)if(m.kind==='user')add('定位委派消息',m)
  const notes=rows.filter(m=>m.kind==='intervention')
  if(notes.length)add('定位最近追加',notes.at(-1))
  const replies=rows.filter(m=>m.kind==='reply'&&m.agent===p.member)
  for(const m of replies)add('定位交付结果',m)
  for(const m of owner?.answers58||[]){
    if(m.replyTo!==owner.anchor)continue
    // A summary may refer only to a subset of parallel assignments.
    if(run&&(m.replySources?.length?!replies.some(r=>m.replySources.includes(r.key)):
      owner.projects.length!==1||owner.projects[0].run!==run))continue
    add('定位负责人汇总',m)
  }
  return entries
}
function flowMessageTargets(sid,data,ref){
  if(!scope43(sid,data))return []
  const targets=flowMessages75(data,ref)
  return targets.map(({label,m},i)=>({
    label:targets.some((t,j)=>j!==i&&t.label===label)?label+' · '+(i+1)+' '+roundExcerpt37(m.text||'').slice(0,18):label,
    action:()=>{
      const live=activeFlow75(sid,data),view=live&&display43(sid,live)
      if(!view)return
      if(!flowMessages75(live,ref).some(t=>t.m.key===m.key&&t.m.run===m.run&&t.m.thread===m.thread)){
        change43(sid,live,{flowPreview:{key:null}});return
      }
      locate43(sid,live,m.key,true)
    }
  }))
}
function sourceTargets97(sid,data,runs,anchor){
  const seen=new Set(),options=[]
  for(const [i,run] of runs.entries()){
    const ref={run,anchor},rows=flowMessages75(data,ref)
    const actions=flowMessageTargets(sid,data,ref)
    for(const [j,{m}] of rows.entries()){
      if(seen.has(m.key)||!actions[j])continue
      seen.add(m.key)
      const action=actions[j],name=flowIndex75(data).runs.get(run)?.name
      const suffix=runs.length>1&&m.run?' · '+(i+1)+' '+(name||'成员'):''
      options.push({...action,label:action.label+suffix})
    }
  }
  return options
}
function messageBox75(slot){
  if(!slot.classList.contains('at18-native'))return slot
  const row=slot.closest('[data-chat-flow-kind]'),prev=row?.previousElementSibling
  if(slot.dataset.groupMessage.startsWith('a:')&&prev?.dataset.chatFlowKind==='assistant-step'&&prev.dataset.chatTurn===row.dataset.chatTurn&&
    prev.dataset.chatGroupPart!=='reasoning')return prev
  // Native slots use display:contents. Measure a child, not the slot.
  const node=row?.querySelector(':scope > [data-slot="conversation.chat.node"]')
  return Array.from(node?.children||[]).find(el=>el.getBoundingClientRect().height>0)||row||slot
}
// The timeline observer invalidates this index on mounts and recycled
// message IDs. Keep duplicate slots: a folded copy may precede a visible one.
const flowSlots142=new WeakMap()
function messageSlots142(host,key){
  const cache=flowSlots142.get(host)
  if(!cache||cache.sid!==host.dataset.conversationSession)return host.querySelectorAll('[data-group-message]')
  if(!cache.slots){
    cache.slots=new Map()
    for(const slot of host.querySelectorAll('[data-group-message]')){
      const id=slot.dataset.groupMessage
      if(!cache.slots.has(id))cache.slots.set(id,[])
      cache.slots.get(id).push(slot)
    }
  }
  return cache.slots.get(key)||[]
}
function findMessage75(host,key,original=false,filter){
  for(const slot of messageSlots142(host,key)){
    if(original&&!slot.classList.contains('at18-native'))continue
    if(slot.dataset.groupMessage!==key||slot.closest('[data-conversation-content]')!==host||slot.classList.contains('at75-linked'))continue
    const el=messageBox75(slot)
    if(el.getBoundingClientRect().height>0)return el
    // A previous question filter can hide a mounted prompt. Measure just
    // this owned row before deciding to reveal the entire transcript.
    if(filter){
      const row=slot.closest('[data-chat-flow-kind]'),cache=flowSlots142.get(host)
      if(cache?.sid===host.dataset.conversationSession&&cache?.masked?.(row,filter)&&row.hasAttribute('data-at43c-skip')){
        row.removeAttribute('data-at43c-skip')
        try{
          const visible=messageBox75(slot)
          if(visible.getBoundingClientRect().height>0)return visible
        }
        finally{row.setAttribute('data-at43c-skip','')}
      }
    }
  }
}
function flowPort75(host){
  const body=host.querySelector('[data-conversation-scroll]')
  if(body&&body.closest('[data-conversation-content]')===host)return body
  for(let el=host.querySelector('[data-chat-flow-kind]')?.parentElement||host;el;el=el.parentElement){
    if(el.scrollHeight>el.clientHeight&&/^(auto|scroll|overlay)$/.test(el.ownerDocument.defaultView.getComputedStyle(el).overflowY))return el
  }
  return host
}
function clearFlowHover75(view){
  for(const el of view.flowHover||[])if(el.getAttribute('data-at43c-focus')==='hover')el.removeAttribute('data-at43c-focus')
  view.hoverRun=null;view.flowHover=[]
}
function hoverFlowMessage(sid,data,run,on){
  const view=display43(sid,data),host=view?.flowHost
  if(!host?.isConnected||host.dataset.conversationSession!==sid)return
  if(!on&&view.hoverRun!==run)return
  clearFlowHover75(view)
  if(!on||!run||!activeFlow75(sid,data))return
  const viewport=flowPort75(host).getBoundingClientRect()
  for(const m of flowIndex75(latest(sid)).byRun.get(run)||[]){
    if(m.kind!=='reply'&&m.kind!=='user')continue
    const el=findMessage75(host,m.key)
    if(!el||el.hasAttribute('data-at43c-focus'))continue
    const rect=el.getBoundingClientRect()
    if(rect.bottom<=viewport.top||rect.top>=viewport.bottom)continue
    el.setAttribute('data-at43c-focus','hover')
    view.flowHover.push(el)
    view.hoverRun=run
  }
}
function rememberFlow75(view,anchor){
  const host=view.flowHost
  if(!host?.isConnected)return
  const port=flowPort75(host),viewport=port.getBoundingClientRect()
  const back={scroll:port.scrollTop,anchor,fold:view.folds.get(anchor),only:view.only,reveal:view.reveal}
  // Hit-test visible rows instead of measuring thousands of off-screen
  // slots. A native assistant's action slot often lives in the next row.
  const doc=host.ownerDocument
  function* visible(){
    if(!doc?.elementsFromPoint){yield* host.querySelectorAll('[data-group-message]');return}
    const seen=new Set()
    for(const y of [.2,.5,.85]){
      for(const el of doc.elementsFromPoint(viewport.left+viewport.width/2,viewport.top+viewport.height*y)){
        const row=el.closest('[data-chat-flow-kind]')
        if(!row||seen.has(row)||row.closest('[data-conversation-content]')!==host)continue
        seen.add(row)
        yield* row.querySelectorAll('[data-group-message]')
        if(row.dataset.chatFlowKind==='assistant-step'&&row.dataset.chatTurn&&row.nextElementSibling?.dataset.chatTurn===row.dataset.chatTurn)
          yield* row.nextElementSibling.querySelectorAll('[data-group-message]')
      }
    }
  }
  for(const slot of visible()){
    if(slot.closest('[data-conversation-content]')!==host||slot.classList.contains('at75-linked'))continue
    const rect=messageBox75(slot).getBoundingClientRect()
    if(rect.height&&rect.bottom>viewport.top&&rect.top<viewport.bottom){
      back.key=slot.dataset.groupMessage;back.top=rect.top-viewport.top
      break
    }
  }
  if(!back.key)back.bottom=port.scrollHeight-port.scrollTop-port.clientHeight
  return back
}
// Resolve the original run in the destination room, including old detached
// assignments. A title or another run by the same member is never a link.
function locateTask97(sid,data,ref){
  const live=activeFlow75(sid,data)
  if(!live||ref.session!==sid||ref.team!==live.team||ref.bindingId!==live.bindingId)return false
  const p=teamRounds37(live).runs.get(ref.run)
  if(!p||p.thread!==ref.thread)return false
  const rows=flowMessages75(live,{run:p.run})
  const target=rows.find(t=>t.label==='定位原始需求')||rows.find(t=>t.label==='定位委派消息')||
    rows.find(t=>t.label==='定位交付结果')
  if(!target){
    if(typeof timer115==='function')timer115(live,'jump')?.({fallback:true})
    change43(sid,live,{jump:null,flowPreview:{key:null},flowBack:null,flowNote:null})
    return true
  }
  const note=target.label==='定位原始需求'?'已定位原问题':'原问题不可用，已'+target.label
  locate43(sid,live,target.m.key,true,{note})
  return true
}
function restoreFold97(view,back){
  if(!back?.anchor)return
  if(back.fold==null)view.folds.delete(back.anchor)
  else view.folds.set(back.anchor,back.fold)
}
function returnFlow75(sid,data){
  const live=activeFlow75(sid,data),view=live&&display43(sid,live),back=view?.flowBack
  if(!back)return
  restoreFold97(view,back)
  change43(sid,live,{flowBack:null,flowPreview:null,flowNote:null,only:back.only,reveal:back.reveal,jump:{back}})
}
const jumpNow142=()=>globalThis.performance?.now?.()??Date.now()
function locate43(sid,data,key,fromFlow=false,{filter,note,original=false}={}){
  const start=jumpNow142()
  const measured=typeof timer115==='function'?timer115(data,'jump'):undefined
  const view=display43(sid,data),index=teamRounds37(data)
  const item=index.messages.get(key)||index.rounds.get(key)?.prompt
  if(!view||!item||item.deleted||index.messages.get(item.key)!==item)return
  key=item.key
  const round=index.owners.get(key)
  if(view.flowHost){
    hoverFlowMessage(sid,data,view.hoverRun,false)
    const previous=(view.jump?.pending||view.flowPreview?.windowed)&&view.flowBack
    if(previous)restoreFold97(view,previous)
    view.flowBack=previous?{...previous,anchor:round?.anchor,fold:view.folds.get(round?.anchor)}:rememberFlow75(view,round?.anchor)
  }
  if(round&&(filter||key!==round.prompt.key&&!item.replyTo))view.folds.set(round.anchor,false)
  // Do not narrow the chat to an unloaded question. Apply the filter once
  // its own prompt has a real, measurable row.
  const mounted=filter&&(!view.flowHost||findMessage75(view.flowHost,key,original,filter))
  const only=mounted?filter:round?.anchor===view.only?view.only:null
  const jump={key,fromFlow,filter,note,original,measured,pending:true,start,restoring:mounted?jumpNow142():undefined}
  change43(sid,data,{only,reveal:key,flowNote:note,flowPreview:null,jump})
}
// DSH prepends history to one session. A newer request can await an
// in-flight read even if it needs a deeper page. Only the current jump
// decides whether the resulting page is sufficient.
const historyReads142=new WeakMap()
// A native read can outlive every requesting view. Attach one continuation
// outside jump43 so cancelling a jump can detach its host and snapshot now.
function settleHistory142(pending,read){
  const finish=success=>{
    read.session=null
    const listeners=read.listeners
    read.listeners=null
    for(const resume of listeners)resume(success)
  }
  pending.then(()=>finish(true),()=>finish(false))
}
function jump43(host,sid,data,jump){
  const {key}=jump
  let view=display43(sid,data),session=ctx.sessions.binding(sid)?.session,detach
  let frame,timer,focus,attempt=0,requested=false,stopped=false
  const current=()=>{
    const binding=ctx.sessions.binding(sid)
    return !stopped&&host.isConnected&&host.dataset.conversationSession===sid&&display43(sid,data)?.jump===jump&&
      binding?.sessionId===sid&&binding.session===session&&activeFlow75(sid,data)
  }
  // A host event sequence is never a member's message sequence. Old
  // @commands may have no hostSeq. Read older pages only while advancing.
  let firstSeen,waiting=0,filtered=!!jump.filter&&jump.filter===view?.only,paged=false,started,loadMs=0,restoring=jump.restoring
  const now=jumpNow142
  // Only while DSH is prepending a large native page, let the browser
  // skip off-screen layout. Restore full layout before verifying the target.
  let skipping=false
  const restoreLayout=()=>{
    if(skipping){host.removeAttribute('data-at142-loading');skipping=false}
  }
  const sample=fallback=>{
    restoreLayout()
    jump.pending=false
    jump.measured?.({fallback,paged,loadMs:loadMs+(started==null?0:now()-started),restoreMs:restoring==null?0:now()-restoring})
  }
  const loading=live=>{
    if(!view.flowPreview?.loading)change43(sid,live,{flowPreview:{key,loading:true}})
  }
  // A single native loadThrough can span thousands of turns. Keep the
  // original deadline for ordinary rooms and always allow cancellation.
  const deadline=Date.now()+Math.min(120000,Math.max(20000,data.group.length*6))
  const loadPage=(live,item,immediate)=>{
    const binding=ctx.sessions.binding(sid)
    if(!session||binding.sessionId!==sid||Date.now()>=deadline)return false
    const state=session.getSnapshot()
    if(state.openState!=='open'||state.removed)return false
    const seq=item.hostSeq??teamRounds37(live).messages.get(item.anchor)?.hostSeq
    const entries=binding.eventSource?.getSnapshot()?.entries
    const first=entries?.[0]?.event?.seq
    const known=Number.isSafeInteger(seq)&&seq>=0
    let read=historyReads142.get(view)
    if(read?.session!==session||read.deadline<=Date.now())read=null
    if(!read&&(!state.hasMore||known&&first!=null&&seq>=first))return false
    // loadThrough mounts every intervening turn, including its native
    // action slots. A deep read can stall the renderer for minutes. Keep
    // the actual record and its verified replies in a bounded chat window.
    const index=teamRounds37(live)
    if(!read&&state.hasMore&&index.rounds.size>=32){
      // Measure the resulting native window against its newest event. The
      // first event moves on every page load, even after returning to chat.
      const last=entries?.at(-1)?.event?.seq
      const owner=index.owners.get(key)
      // Native DSH cannot unmount a page after loadThrough. When the
      // host exposes a real page range, even a near miss can prepend
      // hundreds of rows. Prefer the exact bounded view for off-page IDs.
      const pagedRange=Number.isSafeInteger(last)&&last>first
      const far=known&&Number.isSafeInteger(first)?pagedRange||first-seq>800:
        pagedRange||!owner||Array.from(index.rounds.keys()).indexOf(owner.anchor)<index.rounds.size-80
      if(far){
        sample(true)
        change43(sid,live,{flowPreview:{key,windowed:true,filter:jump.filter},flowNote:null})
        return true
      }
    }
    // Fetch on the first frame only when the host confirms the target
    // predates the visible page. Other targets may still be mounting.
    if(!read&&immediate&&(!known||!Number.isSafeInteger(first)||state.loadingOlder))return false
    if(!read&&state.loadingOlder&&waiting++<100){
      paged=true
      started??=now()
      loading(live)
      timer=setTimeout(find,120)
      return true
    }
    if(!read){
      if(state.loadingOlder)return false
      const through=known&&typeof session.loadThrough==='function'
      if(!through&&(typeof session.loadOlder!=='function'||!Number.isSafeInteger(first)||firstSeen!=null&&first>=firstSeen))return false
      loading(live)
      paged=true
      started??=now()
      if(through&&index.rounds.size>=160&&first-seq>350&&host.setAttribute){
        host.setAttribute('data-at142-loading','')
        skipping=true
      }
      const pending=Promise.resolve(through?session.loadThrough(seq):session.loadOlder())
      read={session,listeners:new Set(),first,through:through?seq:null,deadline}
      historyReads142.set(view,read)
      settleHistory142(pending,read)
    }else{
      paged=true
      started??=now()
      loading(live)
    }
    firstSeen=read.first
    requested=true
    const resume=success=>{
      detach=null
      read.listeners?.delete(resume)
      if(!current())return
      clearTimeout(timer);attempt=0
      loadMs+=now()-started
      started=undefined
      if(success&&(!known||read.through==null||seq<read.through))requested=false
      frame=requestAnimationFrame(find)
    }
    timer=setTimeout(()=>resume(false),Math.max(1,deadline-Date.now()))
    read.listeners.add(resume)
    detach=()=>read.listeners?.delete(resume)
    return true
  }
  const fail=(live,flowPreview)=>{
    sample(true)
    const back=display43(sid,live).flowBack
    if(back)restoreFold97(display43(sid,live),back)
    change43(sid,live,{flowPreview,...(back?{only:back.only,reveal:back.reveal}:{})})
  }
  // DSH restores the previous scroll offset after prepending old turns.
  // Check the rendered row after that layout, before claiming success.
  let unwatch
  const position=()=>{
    const large=focus.getBoundingClientRect().height>flowPort75(host).clientHeight/2
    focus.scrollIntoView({block:large?'start':'center',inline:'nearest',behavior:'instant'})
  }
  const landed=live=>{
    unwatch?.()
    focus.setAttribute('data-at43c-focus','')
    sample(false)
    change43(sid,live,{flowPreview:null})
    timer=setTimeout(()=>focus?.removeAttribute('data-at43c-focus'),1900)
  }
  const verifyPage=port=>{
    let retries=0,stable=0
    const inputs=['wheel','pointerdown','touchstart','keydown']
    const interrupt=()=>{
      unwatch?.()
      const live=current()
      if(!live)return
      cancelAnimationFrame(frame)
      sample(true)
      change43(sid,live,{jump:null,flowPreview:null,flowNote:'已停止定位'})
    }
    unwatch=()=>{for(const type of inputs)port.removeEventListener?.(type,interrupt,true)}
    for(const type of inputs)port.addEventListener?.(type,interrupt,{capture:true,passive:true})
    const verify=()=>{
      const live=current()
      if(!live){unwatch?.();return}
      focus=findMessage75(host,key,jump.original)
      const r=focus?.getBoundingClientRect(),p=port.getBoundingClientRect()
      if(r&&r.bottom>p.top&&r.top<p.bottom){
        if(++stable===2){landed(live);return}
      }else{
        stable=0
        if(++retries>3){unwatch();fail(live,{key});return}
        if(focus)position()
      }
      frame=requestAnimationFrame(verify)
    }
    frame=requestAnimationFrame(verify)
  }
  const find=()=>{
    const live=current()
    if(!live)return
    if(jump.back){
      const back=jump.back,port=flowPort75(host),el=back.key&&findMessage75(host,back.key)
      port.scrollTop=el?port.scrollTop+el.getBoundingClientRect().top-port.getBoundingClientRect().top-back.top:
        back.bottom!=null?port.scrollHeight-port.clientHeight-back.bottom:back.scroll
      return
    }
    const item=teamRounds37(live).messages.get(key)
    if(!item||item.deleted){
      fail(live,{key:null})
      return
    }
    focus=findMessage75(host,key,jump.original)
    if(!focus){
      if(item.anchor?.startsWith('w:')){
        fail(live,{key,sidebar:true})
        return
      }
      if(!requested&&attempt<=1)try{if(loadPage(live,item,attempt===0))return}catch{requested=true}
      if(++attempt<10){timer=setTimeout(find,55);return}
      // The host may have paged the message out of the scrollport.
      // Keep the inspected graph in place and show an explicit fallback.
      fail(live,{key})
      return
    }
    restoring??=now()
    if(jump.filter&&!filtered){
      filtered=true
      change43(sid,live,{only:jump.filter})
      frame=requestAnimationFrame(find)
      return
    }
    if(skipping){
      restoreLayout()
      focus=findMessage75(host,key,jump.original)
      if(!focus){fail(live,{key});return}
    }
    position()
    if(paged)verifyPage(flowPort75(host))
    else landed(live)
  }
  frame=requestAnimationFrame(find)
  const progress=jump.pending&&setTimeout(()=>{
    const live=current()
    if(live&&jump.pending)loading(live)
  },Math.max(0,300-(now()-jump.start)))
  return ()=>{
    if(stopped)return
    stopped=true
    detach?.();restoreLayout();unwatch?.()
    cancelAnimationFrame(frame);clearTimeout(timer);clearTimeout(progress)
    focus?.removeAttribute('data-at43c-focus')
    host=data=jump=view=session=focus=unwatch=detach=null
  }
}
// Host rows have no one-to-one correspondence to questions. In
// particular, steering can share a turn, and a notice can open a new
// turn. A durable assistant tail is required before filtering a body.
