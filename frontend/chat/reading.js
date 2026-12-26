// A persisted preference belongs to the exact binding. Search, focus
// and manual exceptions are transient and die with the room stream.
const modes43={brief:'精简',team:'协作',detail:'详细'}
function scope43(sid,data){
  return data?.sessionId===sid&&data.kind==='team'&&data.canPost&&data.active!==false&&
    !data.denied&&!data.archived&&!data.pending&&data.team&&data.bindingId&&Array.isArray(data.group)?
    JSON.stringify([sid,data.team,data.bindingId]):null
}
function display43(sid,data){
  const scope=scope43(sid,data),st=scope&&streams.get(sid)
  if(!st||scope43(sid,st.view.data)!==scope)return
  if(st.display43?.scope!==scope){
    const key='agentteams.chat.mode.'+scope
    let mode
    try{mode=localStorage.getItem(key)}catch{}
    st.display43={scope,key,mode:Object.hasOwn(modes43,mode)?mode:'team',folds:new Map()}
  }
  return st.display43
}
function useDisplay43(sid,data){
  const [,update]=useState(0),view=display43(sid,data)
  onLayout(()=>{
    if(!view)return
    const redraw=e=>{if(e.detail===view.scope)update(n=>n+1)}
    changes.addEventListener('teamDisplay43',redraw)
    return ()=>changes.removeEventListener('teamDisplay43',redraw)
  },[view?.scope])
  return view
}
function change43(sid,data,patch){
  const view=display43(sid,data)
  if(!view)return
  if(patch.mode){
    view.folds.clear()
    try{localStorage.setItem(view.key,patch.mode)}catch{}
  }
  Object.assign(view,patch)
  fire('teamDisplay43',view.scope)
}
function collapsed43(round,view){
  return !!(view&&round?.complete&&(view.folds.get(round.anchor)??
    (view.mode==='brief'||view.mode==='team'&&round.old)))
}
function branch43(sid,data,item){
  const scope=scope43(sid,data)
  if(!scope||item.deleted||!item.run||!item.thread)return
  const index=teamRounds37(data),p=index.runs.get(item.run),current=index.messages.get(item.key)
  if(!p||p.thread!==item.thread||!current||current.deleted||current.version!==item.version||
     current.run!==item.run||current.thread!==item.thread||current.kind!==item.kind||current.agent!==item.agent||
     index.owners.get(item.key)?.anchor!==item.anchor||!item.anchor||!p.member||item.mine&&item.kind==='user'&&p.plan||
     (item.kind==='progress'||item.kind==='reply')&&item.agent!==p.member)return
  const member=data.members.find(a=>a.id===p.member&&a.enabled)
  if(!member)return
  const receipt=p.receipt
  const active=receipt?.version&&!receipt.nextRun&&receipt.actions?.includes('supplement')&&['running','queued','approval'].includes(p.status)
  const done=p.status==='done'&&['done','replaced'].includes(receipt?.state)&&item.kind==='reply'&&!!current.text?.trim()
  if(!active&&!done)return
  return {scope,member,run:p.run,thread:p.thread,version:receipt.version,op:active?'supplement':'follow'}
}
// The durable assistant-actions slot is in turn-tail, not assistant-step.
// Mark only its own siblings, leaving host nodes, events and context intact.
// Failure and length notices can coexist with a durable closing response.
function safeTail37(row,sid){
  const turn=row?.dataset.chatTurn
  if(!turn||row.closest('[data-conversation-content]')?.dataset.conversationSession!==sid)return false
  for(const side of ['previousElementSibling','nextElementSibling']){
    for(let el=row[side];el?.dataset.chatTurn===turn;el=el[side]){
      // One DSH turn can contain several separately addressed prompts.
      // A single tail cannot safely fold the answers before an interjection.
      if(['steering','turn-error','turn-max-tokens'].includes(el.dataset.chatFlowKind))return false
    }
  }
  return true
}
function foldNative37(row,sid,anchor){
  const turn=row?.dataset.chatTurn
  if(!turn||row.closest('[data-conversation-content]')?.dataset.conversationSession!==sid)return
  const marked=[]
  const mark=(node,mode)=>{
    node.setAttribute('data-at37-fold',mode)
    marked.push(node)
  }
  for(let el=row.previousElementSibling;el;el=el.previousElementSibling){
    if(el.dataset.chatTurn!==turn)break
    const kind=el.dataset.chatFlowKind
    if(kind==='assistant-step'||kind==='turn-process'||el.hasAttribute('data-step-process'))mark(el,'body')
    else if(el.querySelector('.at18-native[data-group-message]')?.dataset.groupMessage===anchor)mark(el,'prompt')
  }
  mark(row,'tail')
  return ()=>{for(const el of marked)el.removeAttribute('data-at37-fold')}
}
function TeamRound37({sid,data,anchor,direct,item,row,children}){
  const [expanded,setExpanded]=useState(null)
  const index=data?.sessionId===sid&&data.kind==='team'&&data.canPost&&data.group?teamRounds37(data):null
  const round=item?index?.tails.get(item.key):index?.rounds.get(anchor)
  // The closing tail owns the combined summary when a leader and peers
  // both answered. Its prompt marker also hides the attached GroupFeed.
  // Bound team roots fold the feed only. Legacy, unbound transcripts
  // retain their original whole-round control.
  const enabled=!data?.bindingId&&!!round?.compact&&(item?round.tail===item.key&&safeTail37(row,sid):!round.tail&&(!direct||anchor==='r:'+direct))
  const key=enabled?JSON.stringify([sid,round.anchor]):null
  const open=enabled&&expanded===key
  const folded=enabled&&!open
  onLayout(()=>{
    if(folded&&item)return foldNative37(row,sid,round.anchor)
  },[row,sid,folded,item?.key,round?.anchor])
  if(!enabled)return children??null
  const people=[...round.people.values()]
  return h(React.Fragment,null,
    h('div',{className:'at9 at37-round notranslate','data-at37-compact':folded?'':undefined},
      h('button',{type:'button',className:'at37-switch','aria-expanded':open,
        onClick:()=>setExpanded(open?null:key)},
        h('span',{className:'at37-label'},open?'收起本轮':'展开本轮',h('span',{'aria-hidden':true},open?'⌃':'⌄')),
        folded&&people.map(a=>h('span',{key:a.id,className:'at37-person'},
          face(a,24),h('strong',null,a.name),h('span',null,roundExcerpt37(a.text)))))),
    open?children:null)
}
