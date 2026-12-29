function filterOwners142(rows,index){
  const ownersByRow=new Map(),turns=new Map()
  const own=(row,anchor)=>ownersByRow.set(row,ownersByRow.has(row)&&ownersByRow.get(row)!==anchor?null:anchor)
  for(const row of rows){
    const {chatFlowKind:kind,chatTurn:turn}=row.dataset
    const native=row.querySelector('.at18-native[data-group-message]')?.dataset.groupMessage
    const anchor=row.querySelector('[data-at43c-anchor]')?.dataset.at43cAnchor
    const owner=native?index.owners.get(native):index.rounds.get(anchor)
    if(owner)own(row,owner.anchor)
    if(!turn||kind==='command')continue
    if(!turns.has(turn))turns.set(turn,{rows:[],owners:new Set()})
    const entry=turns.get(turn)
    // A team fork inherits DSH messages, not the parent's dispatch DB.
    // Use the host receipt in this turn only for display filtering.
    if(kind==='turn-trigger')entry.receipt=owner
    if(kind==='user'||kind==='steering')entry.receipt=null
    if(owner)entry.owners.add(owner.anchor)
    if(['user','steering','turn-trigger'].includes(kind)&&!owner)entry.unknown=true
    if(kind==='turn-tail'&&native?.startsWith('a:')&&owner){entry.tail=owner;entry.end=entry.rows.length}
    if(kind==='turn-tail'&&!owner&&entry.receipt&&entry.owners.size===1&&!entry.unknown){
      entry.tail=entry.receipt
      entry.end=entry.rows.length
      own(row,entry.tail.anchor)
    }
    entry.rows.push(row)
  }
  for(const {rows,owners,tail,end,unknown} of turns.values()){
    if(!tail)continue
    const whole=!unknown&&owners.size===1
    for(let i=end-1;i>=0;i--){
      const row=rows[i],kind=row.dataset.chatFlowKind
      if(!whole&&['user','steering','turn-trigger'].includes(kind))break
      if(kind==='assistant-step'||whole&&['turn-process','tool-call','context'].includes(kind))own(row,tail.anchor)
    }
  }
  return ownersByRow
}
function excluded43(rows,index,only,owners){
  const hidden=new Set()
  if(index.rounds.has(only))for(const [row,anchor] of owners||filterOwners142(rows,index))if(anchor!==only)hidden.add(row)
  return hidden
}
// A split reasoning row and the public response can have the very
// same node key. Never hide the unpartitioned or response row by key.
function process43(rows,index,nodes){
  const hidden=new Set(),settled=new Set(),attention=new Set()
  for(const row of rows){
    const {chatFlowKind:kind,chatTurn:turn,chatNodeKey:key}=row.dataset
    if(turn&&kind==='turn-tail'&&index.tails.has(row.querySelector('.at18-native[data-group-message]')?.dataset.groupMessage))
      settled.add(turn)
    if(['turn-error','turn-max-tokens','approval'].includes(kind)||
      kind==='tool-call'&&nodes?.get(key)?.data?.root?.isError!==false)attention.add(turn)
  }
  for(const row of rows){
    const {chatFlowKind:kind,chatTurn:turn,chatNodeKey:key,chatGroupPart:part}=row.dataset
    const node=key&&nodes?.get(key)
    if(!node||node.kind!==kind)continue
    if(kind==='context'&&['runtime-context','skill-catalog','time-context'].includes(node.data?.source?.kind))
      hidden.add(row)
    if(!settled.has(turn))continue
    if(kind==='turn-process'&&!attention.has(turn)||kind==='assistant-step'&&part==='reasoning'&&node.data?.status==='settled'||
       kind==='tool-call'&&node.data?.root?.isError===false&&node.data.root.content!=null)hidden.add(row)
  }
  return hidden
}
function mergedRows58(rows,index,original){
  const hidden=new Set(),mounted=new Set(),turns=new Map()
  for(const row of rows){
    const {chatTurn:turn,chatFlowKind:kind}=row.dataset
    const native=row.querySelector('.at18-native[data-group-message]')?.dataset.groupMessage
    const anchor=row.querySelector('[data-at58-anchor]')?.dataset.at58Anchor
    if(anchor&&anchor===native)mounted.add(anchor)
    if(!turn)continue
    if(!turns.has(turn))turns.set(turn,{group:[],sources:[]})
    const t=turns.get(turn)
    if(kind==='turn-tail'){
      if(t.tail)t.unsafe=true
      t.tail=native
    }
    if(kind==='user')t.sources.push(native)
    if(kind==='turn-trigger')t.sources.push(row.querySelector('.at41-reply')?.dataset.at43cAnchor)
    if(['steering','turn-error','turn-max-tokens','approval','command'].includes(kind))t.unsafe=true
    if(['assistant-step','turn-process','turn-tail','turn-trigger'].includes(kind))t.group.push(row)
  }
  for(const {group,sources,tail,unsafe} of turns.values()){
    // Only show the requested original while its navigation is active.
    if(original&&tail===original)continue
    const round=index.tails.get(tail)
    if(unsafe||!round?.dispatch58||!mounted.has(round.anchor)||!round.answers58.some(m=>m.key===tail&&!m.replyTo)||
      sources.some(k=>k!==round.anchor))continue
    for(const el of group)hidden.add(el)
  }
  return hidden
}
function watchFilter43(host,sid,data,only,original,chat){
  const selector='[data-chat-flow-kind]',cache={sid}
  flowSlots142.set(host,cache)
  let observer,reading,closed=false
  let rows,index,owners,byAnchor,marked=new Set(),process=new Set(),merged=new Set()
  cache.masked=(row,anchor)=>marked.has(row)&&owners?.get(row)===anchor
  const mark=(prev,next,attr)=>{
    for(const el of prev)if(!next.has(el))el.removeAttribute(attr)
    for(const el of next)if(!prev.has(el))el.setAttribute(attr,'')
    return next
  }
  const sync=(scan,nextData,nextOnly,nextOriginal)=>{try{
    const nextIndex=teamRounds37(nextData),dirty=scan||index!==nextIndex
    if(scan){
      cache.slots=null
      rows=host.dataset.conversationSession!==sid?[]:Array.from(host.querySelectorAll(selector))
        .filter(row=>row.closest('[data-conversation-content]')===host)
    }
    if(dirty)owners=byAnchor=null
    if(dirty||nextOnly!==only){
      if(!dirty&&byAnchor&&nextIndex.rounds.has(only)&&nextIndex.rounds.has(nextOnly)){
        // Between two mounted questions only these two sets of rows change.
        for(const row of byAnchor.get(only)||[]){marked.add(row);row.setAttribute('data-at43c-skip','')}
        for(const row of byAnchor.get(nextOnly)||[]){row.removeAttribute('data-at43c-skip');marked.delete(row)}
      }else{
        if(!owners&&nextIndex.rounds.has(nextOnly)){
          owners=filterOwners142(rows,nextIndex)
          byAnchor=new Map()
          for(const [row,anchor] of owners){
            if(!byAnchor.has(anchor))byAnchor.set(anchor,[])
            byAnchor.get(anchor).push(row)
          }
        }
        marked=mark(marked,excluded43(rows,nextIndex,nextOnly,owners),'data-at43c-skip')
      }
    }
    if(dirty||nextOriginal!==original)merged=mark(merged,mergedRows58(rows,nextIndex,nextOriginal),'data-at58-merged')
    if(dirty)process=mark(process,process43(rows,nextIndex,chat?.getSnapshot()?.nodes),'data-at43c-process')
    if(reading&&(dirty||data.inboxArchive!==nextData.inboxArchive||nextOnly!==only))
      reading.update(nextData,nextIndex,nextOnly&&byAnchor?byAnchor.get(nextOnly)||[]:rows,nextOnly)
    data=nextData;only=nextOnly;original=nextOriginal;index=nextIndex
  }catch{
    // On a host DOM change prefer a duplicate over a hidden message.
    parts.timeline=false
    reset()
  }}
  const markers=selector+', [data-group-message], [data-at43c-anchor], [data-at58-anchor]'
  const relevant=el=>el.nodeType===1&&(el.matches(markers)||el.querySelector(markers))
  function changed(events){
    if(closed)return
    if(events.some(e=>e.type==='attributes'||[...e.addedNodes,...e.removedNodes].some(relevant)))sync(true,data,only,original)
  }
  function reset(){
    if(closed)return
    closed=true
    observer?.disconnect()
    reading?.close()
    if(flowSlots142.get(host)===cache)flowSlots142.delete(host)
    marked=mark(marked,new Set(),'data-at43c-skip')
    process=mark(process,new Set(),'data-at43c-process')
    merged=mark(merged,new Set(),'data-at58-merged')
    // Detached hosts may keep the cleanup callback or one observer delivery
    // alive. Neither should own the transcript or its per-row indexes.
    cache.slots=cache.masked=null
    host=data=chat=rows=index=owners=byAnchor=reading=observer=null
  }
  try{
    observer=new MutationObserver(changed)
    observer.observe(host,{subtree:true,childList:true,attributeFilter:['data-chat-flow-kind','data-chat-turn',
      'data-chat-node-key','data-chat-group-part','data-at43c-anchor','data-at58-anchor','data-group-message','data-conversation-session']})
    reading=watchReadInbox143(host,sid,chat)
  }catch(error){reset();throw error}
  reset.update=(nextData,nextOnly,nextOriginal)=>{
    if(!closed&&flowSlots142.get(host)===cache)sync(false,nextData,nextOnly,nextOriginal)
  }
  sync(true,data,only,original)
  return reset
}

// Observe the actual final response, not the question, progress card,
// navigation excerpt or the action buttons below the response. Reuse the
// transcript's existing mount/recycle scan and keep one timer per room.
function watchReadInbox143(host,sid,chat){
  let doc=host.ownerDocument,win=doc?.defaultView
  if(!win?.IntersectionObserver||!doc.hasFocus||!doc.elementFromPoint)return
  const targets=new Map(),visible=new Set()
  let data,timer,frame,busy=false,closed=false
  const pause=()=>{
    win?.clearTimeout(timer)
    for(const row of targets.values())row.since=null
  }
  const foreground=()=>!closed&&host.isConnected&&host.dataset.conversationSession===sid&&
    doc.visibilityState==='visible'&&doc.hasFocus()&&!doc.querySelector('dialog[open],[aria-modal="true"]:not([hidden])')&&
    activeFlow75(sid,data)
  const shown=el=>{
    if(!el.isConnected||el.closest('[data-conversation-content]')!==host||
      el.closest('[hidden],[inert],[aria-hidden="true"],details:not([open]),[data-at43c-skip],[data-at58-merged],[data-at37-fold],[data-at18-hidden]')||
      el.checkVisibility?.({opacityProperty:true,visibilityProperty:true,contentVisibilityAuto:true})===false)return false
    const {left,width,height,bottom}=el.getBoundingClientRect()
    if(width<=0||height<=0)return false
    // For a long answer require its end to be visible, including enough
    // text above the last line. A covered or clipped response won't hit.
    const x=left+width/2
    return [Math.min(12,height*.2),Math.min(120,height*.7)].every(d=>el.contains(doc.elementFromPoint(x,bottom-d)))
  }
  const check=()=>{
    if(closed)return
    win.clearTimeout(timer)
    const live=visible.size&&foreground()
    if(!live){pause();return}
    const now=win.performance.now(),items=[],sending=new Set()
    let delay=Infinity
    for(const el of visible){
      const row=targets.get(el)
      if(!row||row.sent||sending.has(row.id))continue
      const {anchor,version,revision,readReply}=row,current=live.inboxArchive?.[anchor]
      if(!current||current.archived||current.restored||current.version!==version||
        current.revision!==revision||current.readReply!==readReply||!shown(el)){row.since=null;continue}
      row.since??=now
      const left=1800-(now-row.since)
      if(left>0)delay=Math.min(delay,left)
      else if(!busy&&items.length<32){
        sending.add(row.id)
        row.sent=true
        items.push({anchor,version,revision,readReply})
      }
    }
    if(items.length){
      busy=true
      api('archiveInbox',{session:sid,team:live.team,bindingId:live.bindingId,op:'read',items})
        .then(result=>{if(!closed&&result.updated?.length)return refresh(sid,true)})
        .catch(()=>{
          // A failed read must not permanently mute the response. Retry once
          // after a new visibility interval, never retain a room-wide id log.
          for(const row of targets.values())if(sending.has(row.id)&&!row.retried){
            row.sent=false;row.retried=true;row.since=null
          }
        }).finally(()=>{busy=false;if(!closed)check()})
    }else if(Number.isFinite(delay))timer=win.setTimeout(check,Math.ceil(delay))
  }
  const changed=()=>{
    if(frame==null&&visible.size)frame=win.requestAnimationFrame(()=>{frame=null;check()})
  }
  let observer=new win.IntersectionObserver(events=>{
    if(closed)return
    for(const {target,isIntersecting} of events){
      const row=targets.get(target)
      if(!row)continue
      if(isIntersecting)visible.add(target)
      else{visible.delete(target);row.since=null}
    }
    check()
  },{threshold:[0,.25,.5,.75,1]})
  const reset=()=>{pause();changed()}
  const listeners=[[win,'blur',pause],[win,'focus',changed],[doc,'visibilitychange',reset],
    [doc,'scroll',changed],[win,'resize',changed],[doc,'toggle',reset],[doc,'close',reset]]
  for(const [source,name,fn] of listeners)source.addEventListener(name,fn,true)
  return {
    update(next,index,rows,only){
      if(closed)return
      data=next
      const found=new Set()
      if(data.inboxArchive)for(const tail of rows){
        if(tail.dataset.chatFlowKind!=='turn-tail')continue
        const readReply=tail.querySelector('.at18-native[data-group-message]')?.dataset.groupMessage
        const round=index.tails.get(readReply),anchor=round?.anchor,mark=data.inboxArchive[anchor]
        if(!anchor||only&&only!==anchor||!mark?.readReply||mark.readReply!==readReply||
          mark.archived||mark.restored||round.summary!==readReply||index.owners.get(readReply)!==round)continue
        const el=tail.previousElementSibling
        if(!el||el.dataset.chatFlowKind!=='assistant-step'||!tail.dataset.chatTurn||
          el.dataset.chatTurn!==tail.dataset.chatTurn||el.dataset.chatGroupPart==='reasoning')continue
        const nodes=chat?.getSnapshot()?.nodes
        const final=nodes?.get(tail.dataset.chatNodeKey)?.data?.closing?.finalNode
        const step=nodes?.get(el.dataset.chatNodeKey)?.data?.finalNode
        if(final?.messageId&&'a:'+final.messageId!==readReply||final?.seq!=null&&step?.seq!==final.seq)continue
        const {version,revision}=mark,id=JSON.stringify([anchor,version,revision,readReply])
        found.add(el)
        if(targets.get(el)?.id===id)continue
        targets.set(el,{anchor,version,revision,readReply,id})
        observer.observe(el)
      }
      for(const el of targets.keys())if(!found.has(el)){
        observer.unobserve(el);targets.delete(el);visible.delete(el)
      }
      changed()
    },
    close(){
      if(closed)return
      closed=true;pause();observer.disconnect()
      if(frame!=null)win.cancelAnimationFrame(frame)
      for(const [source,name,fn] of listeners)source.removeEventListener(name,fn,true)
      visible.clear();targets.clear()
      listeners.length=0
      host=chat=data=doc=win=observer=null
    }
  }
}
