function flowMessages75(data,{run,anchor,workflow,node}){
  const index=flowIndex75(data)
  const p=run&&index.runs.get(run),c=run&&index.chains.get(run)
  const planId=workflow?.id||workflow
  const w=planId&&data.workflows?.find(w=>w.id===planId)
  if(planId&&!w||run&&(!p||planId&&p.workflow!==planId||p.node&&node&&p.node!==(node.id||node)))return []
  const chat=p&&(p.anchor||'r:'+run)
  if(run&&anchor&&![chat,c?.key,c?.source,w?.anchor].includes(anchor))return []
  const source=c?.source||w?.anchor||anchor||chat
  const owner=index.rounds.get(source)||index.owners.get(source)||index.rounds.get(chat)
  const entries=[]
  const add=(label,m)=>{
    if(m&&!m.deleted&&index.messages.get(m.key)===m&&!entries.some(row=>row.m===m))entries.push({label,m})
  }
  if(!(chat||w?.anchor||anchor)?.startsWith('w:'))add('定位原始需求',owner?.prompt||index.messages.get(source))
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
function messageBox75(slot){
  if(!slot.classList.contains('at18-native'))return slot
  const row=slot.closest('[data-chat-flow-kind]'),prev=row?.previousElementSibling
  if(slot.dataset.groupMessage.startsWith('a:')&&prev?.dataset.chatFlowKind==='assistant-step'&&prev.dataset.chatTurn===row.dataset.chatTurn&&
    prev.dataset.chatGroupPart!=='reasoning')return prev
  // Native slots use display:contents. Measure a child, not the slot.
  const node=row?.querySelector(':scope > [data-slot="conversation.chat.node"]')
  return Array.from(node?.children||[]).find(el=>el.getBoundingClientRect().height>0)||row||slot
}
function findMessage75(host,key){
  for(const slot of host.querySelectorAll('[data-group-message]')){
    if(slot.dataset.groupMessage!==key||slot.closest('[data-conversation-content]')!==host)continue
    const el=messageBox75(slot)
    if(el.getBoundingClientRect().height>0)return el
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
function hoverFlowMessage(sid,data,run,on){
  const view=display43(sid,data),host=view?.flowHost
  if(!host?.isConnected||host.dataset.conversationSession!==sid)return
  if(!on&&view.hoverRun!==run)return
  for(const el of view.flowHover||[])if(el.getAttribute('data-at43c-focus')==='hover')el.removeAttribute('data-at43c-focus')
  view.hoverRun=null;view.flowHover=[]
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
  // Preserve a visual anchor across a fold or a change of chat filter.
  for(const slot of host.querySelectorAll('[data-group-message]')){
    if(slot.closest('[data-conversation-content]')!==host)continue
    const rect=messageBox75(slot).getBoundingClientRect()
    if(rect.height&&rect.bottom>viewport.top&&rect.top<viewport.bottom){
      back.key=slot.dataset.groupMessage;back.top=rect.top-viewport.top
      break
    }
  }
  return back
}
function returnFlow75(sid,data){
  const live=activeFlow75(sid,data),view=live&&display43(sid,live),back=view?.flowBack
  if(!back)return
  if(back.fold==null)view.folds.delete(back.anchor)
  else view.folds.set(back.anchor,back.fold)
  change43(sid,live,{flowBack:null,flowPreview:null,only:back.only,reveal:back.reveal,jump:{back}})
}
function locate43(sid,data,key,fromFlow=false){
  const view=display43(sid,data),index=teamRounds37(data)
  const item=index.messages.get(key),round=index.owners.get(key)
  if(!view||!item||item.deleted)return
  if(fromFlow){
    hoverFlowMessage(sid,data,view.hoverRun,false)
    view.flowBack=rememberFlow75(view,round?.anchor)
  }
  if(round&&key!==round.prompt.key&&!item.replyTo)view.folds.set(round.anchor,false)
  change43(sid,data,{only:round?.anchor===view.only?view.only:null,reveal:key,flowPreview:null,jump:{key,fromFlow}})
}
function jump43(host,sid,data,jump){
  const {key}=jump
  let frame,timer,focus,attempt=0,requested=false,stopped=false
  const current=()=>!stopped&&host.isConnected&&host.dataset.conversationSession===sid&&display43(sid,data)?.jump===jump
  // Only an explicit node action may fetch a missing page. DSH owns the
  // event window. A session seq and a member's message seq are unrelated.
  const loadPage=(live,item)=>{
    const binding=ctx.sessions.binding(sid),session=binding?.session
    const seq=item.hostSeq??teamRounds37(live).messages.get(item.anchor)?.hostSeq
    if(!Number.isSafeInteger(seq)||seq<0||binding?.sessionId!==sid||typeof session?.loadThrough!=='function')return false
    const state=session.getSnapshot()
    if(state.openState!=='open'||!state.hasMore||state.removed||state.loadingOlder)return false
    const first=binding.eventSource?.getSnapshot()?.entries?.[0]?.event?.seq
    if(first!=null&&seq>=first)return false
    requested=true
    const pending=session.loadThrough(seq)
    change43(sid,live,{flowPreview:{key,loading:true}})
    let resumed=false
    const resume=()=>{
      if(resumed||!current()||ctx.sessions.binding(sid)?.session!==session||!activeFlow75(sid,data))return
      resumed=true;clearTimeout(timer);attempt=0
      change43(sid,live,{flowPreview:null})
      frame=requestAnimationFrame(find)
    }
    timer=setTimeout(resume,15000)
    Promise.resolve(pending).then(resume,resume)
    return true
  }
  const find=()=>{
    if(!current())return
    if(jump.back){
      const back=jump.back,port=flowPort75(host),el=back.key&&findMessage75(host,back.key)
      port.scrollTop=el?port.scrollTop+el.getBoundingClientRect().top-port.getBoundingClientRect().top-back.top:back.scroll
      return
    }
    const live=jump.fromFlow?activeFlow75(sid,data):data
    if(!live)return
    const item=teamRounds37(live).messages.get(key)
    if(!item||item.deleted){
      if(jump.fromFlow)change43(sid,live,{flowPreview:{key:null}})
      return
    }
    focus=findMessage75(host,key)
    if(!focus){
      if(jump.fromFlow&&item.anchor?.startsWith('w:')){
        change43(sid,live,{flowPreview:{key,sidebar:true}})
        return
      }
      if(jump.fromFlow&&!requested&&attempt===1)try{if(loadPage(live,item))return}catch{/* A legacy host can still show the public record. */}
      if(++attempt<10){timer=setTimeout(find,55);return}
      // The host may have paged the message out of the scrollport.
      // Keep the inspected graph in place and show an explicit fallback.
      if(jump.fromFlow)change43(sid,live,{flowPreview:{key}})
      else openPanel(sid,{message:key,run:item.run})
      return
    }
    focus.setAttribute('data-at43c-focus','')
    const large=focus.getBoundingClientRect().height>flowPort75(host).clientHeight/2
    focus.scrollIntoView({block:large?'start':'center',inline:'nearest',behavior:'instant'})
    timer=setTimeout(()=>focus.removeAttribute('data-at43c-focus'),1900)
  }
  frame=requestAnimationFrame(find)
  return ()=>{stopped=true;cancelAnimationFrame(frame);clearTimeout(timer);focus?.removeAttribute('data-at43c-focus')}
}
// Host rows have no one-to-one correspondence to questions. In
// particular, steering can share a turn, and a notice can open a new
// turn. A durable assistant tail is required before filtering a body.
