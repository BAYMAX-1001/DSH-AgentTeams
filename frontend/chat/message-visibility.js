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
  let rows,index,owners,marked=new Set(),process=new Set(),merged=new Set()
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
    if(dirty)owners=null
    if(dirty||nextOnly!==only){
      if(nextOnly)owners??=filterOwners142(rows,nextIndex)
      marked=mark(marked,excluded43(rows,nextIndex,nextOnly,owners),'data-at43c-skip')
    }
    if(dirty||nextOriginal!==original)merged=mark(merged,mergedRows58(rows,nextIndex,nextOriginal),'data-at58-merged')
    if(dirty)process=mark(process,process43(rows,nextIndex,chat?.getSnapshot()?.nodes),'data-at43c-process')
    data=nextData;only=nextOnly;original=nextOriginal;index=nextIndex
  }catch{
    // On a host DOM change prefer a duplicate over a hidden message.
    parts.timeline=false
    reset()
  }}
  const markers=selector+', [data-group-message], [data-at43c-anchor], [data-at58-anchor]'
  const relevant=el=>el.nodeType===1&&(el.matches(markers)||el.querySelector(markers))
  const observer=new MutationObserver(events=>{
    if(events.some(e=>e.type==='attributes'||[...e.addedNodes,...e.removedNodes].some(relevant)))sync(true,data,only,original)
  })
  function reset(){
    observer.disconnect()
    if(flowSlots142.get(host)===cache)flowSlots142.delete(host)
    mark(marked,new Set(),'data-at43c-skip')
    mark(process,new Set(),'data-at43c-process')
    mark(merged,new Set(),'data-at58-merged')
  }
  observer.observe(host,{subtree:true,childList:true,attributeFilter:['data-chat-flow-kind','data-chat-turn',
    'data-chat-node-key','data-chat-group-part','data-at43c-anchor','data-at58-anchor','data-group-message','data-conversation-session']})
  reset.update=(nextData,nextOnly,nextOriginal)=>{
    if(flowSlots142.get(host)===cache)sync(false,nextData,nextOnly,nextOriginal)
  }
  sync(true,data,only,original)
  return reset
}
