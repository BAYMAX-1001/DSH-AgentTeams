// DSH deliberately omits user-actions on admitted steering rows. Read
// the durable message ID from this session's keyed Chat node. The DOM
// gives us only a place to render, never the identity of a message.
function watchGroupRows(root,sid,chat,render){
  const selector=':is([data-chat-flow-kind="steering"],[data-chat-flow-kind="turn-trigger"],[data-chat-flow-kind="context"])[data-chat-node-key]'
  let rows=[],shown=[]
  const sync=()=>{
    const nodes=chat.getSnapshot()?.nodes,targets=new Map()
    for(const entry of rows){
      const {row,seat,key}=entry
      const node=nodes?.get(key)
      entry.node=node
      if(!node||root.dataset.conversationSession!==sid)continue
      const source=node.data?.source,steering=node.kind==='steering'
      const receipt=(node.kind==='turn-trigger'||node.kind==='context')&&
        source?.kind==='agentteams-group-result'&&source.form==='notice'&&typeof source.anchor==='string'&&source.anchor.startsWith('u:')
      if(!steering&&!receipt)continue
      const id=steering?node.data?.messageId:'notice:'+key
      if(!id||targets.has(id)||row.dataset.chatNodeKey!==key||row.dataset.chatFlowKind!==node.kind||
        !row.contains(seat)||row.closest('[data-conversation-content]')!==root)continue
      targets.set(id,{seat,anchor:receipt?source.anchor:null})
    }
    if(shown.length===targets.size&&shown.every(([id,t])=>targets.get(id)?.seat===t.seat&&targets.get(id).anchor===t.anchor))return
    shown=[...targets]
    render(shown)
  }
  const scan=()=>{
    rows=[]
    for(const row of root.querySelectorAll(selector)){
      if(row.closest('[data-conversation-content]')!==root)continue
      const steering=row.dataset.chatFlowKind==='steering'
      if(steering&&row.querySelector('[data-slot="conversation.chat.user-actions"]'))continue
      const seat=steering&&row.querySelector('[data-clock="start"]')||row
      rows.push({row,seat,key:row.dataset.chatNodeKey})
    }
    sync()
  }
  // Reconcile only steering mounts, recycled rows and action-bar swaps.
  // Streaming assistant text and changes inside a feed don't move seats.
  const relevant=el=>el.nodeType===1&&(el.matches(selector)||el.querySelector(selector))
  const observer=new MutationObserver(changes=>{
    if(changes.some(c=>c.type==='attributes'||[...c.addedNodes,...c.removedNodes].some(relevant)||
      c.target.closest('[data-chat-flow-kind="steering"]')&&!c.target.closest('.at18-feed,.at18-native')))scan()
  })
  observer.observe(root,{childList:true,subtree:true,attributeFilter:['data-chat-node-key','data-chat-flow-kind','data-conversation-session']})
  const off=chat.subscribe(()=>{
    const nodes=chat.getSnapshot()?.nodes
    if(rows.some(r=>nodes?.get(r.key)!==r.node))sync()
  })
  scan()
  return ()=>{observer.disconnect();off()}
}
// The host would display a generic execution request with an expandable
// model payload. Label only our own notice with the public user question.
function GroupReceipt({sid,data,anchor}){
  const round=data.group&&teamRounds37(data).rounds.get(anchor)
  const prompt=round?.prompt.mine&&!round.prompt.deleted&&round.prompt.text?.trim()&&round.prompt
  const show=()=>{
    if(scope43(sid,data))return locate43(sid,data,prompt.key)
    const tasks=data.projects.filter(p=>p.anchor===anchor&&!p.parent&&!p.receipt?.nextRun)
    openPanel(sid,{message:prompt.key,run:tasks.length===1?tasks[0].run:undefined})
  }
  return h('div',{className:'at9 at9-row at41-reply','data-at43c-anchor':anchor},span('at9-subtle','团队进展'),
    prompt&&btn(span('at9-ell','回复「'+roundTitle86(round)+'」'),show,'at9-link at86-topic'),
    prompt&&scope43(sid,data)&&btn('查看本题全部消息',()=>filter43(sid,data,anchor),'at9-link'))
}
function filter43(sid,data,anchor){
  const view=display43(sid,data)
  if(!view)return
  if(!anchor)return change43(sid,data,{only:null,jump:null,reveal:null})
  const round=teamRounds37(data).rounds.get(anchor)
  if(!round||round.prompt.deleted)return
  view.folds.set(anchor,false)
  change43(sid,data,{only:anchor,jump:{key:round.prompt.key},reveal:null})
}
