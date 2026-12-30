// One pass per loaded window, then only append deltas. Retain labels and
// timings, never prompt content, reasoning, tool arguments or errors.
function leaderTimeline55(){
  let current,revision,dirty
  const finished=new Map()
  function stage(label,time){
    if(!current||current.label===label)return
    current.label=label
    current.log.push({label,time})
    if(current.log.length>32){current.log.shift();current.truncated=true}
    dirty=true
  }
  function start(turn,time){
    current={turn,start:time,log:[],calls:new Set()}
    stage('负责人已接收',time)
  }
  function finish(label,time){
    stage(label,time)
    const {anchor,receipt,turn}=current
    if(anchor)finished.set(receipt?'receipt:'+turn:anchor,{...current,end:time,calls:undefined})
    current=null
    dirty=true
  }
  function output(type,time){
    if(!current.first){
      current.first={time,kind:type==='text'?'正文':'工具调用'}
      dirty=true
    }
    stage(type==='text'?'正在回复':'正在准备操作',time)
  }
  function accept(event){
    if(!event?.data||!Number.isFinite(event.time))return
    const {type,data:d,time}=event
    if(type==='turn/start')return start(d.turn,time)
    if(!current||d.turn!=null&&d.turn!==current.turn)return
    switch(type){
      case 'turn/end':{
        const reason=d.reason?.kind
        const label=reason==='completed'?'本轮已完成':reason==='aborted'?'本轮已取消':reason==='interrupted'?'本轮已中断':
          reason==='max-tokens'?'达到输出上限':reason==='error'?'本轮出错':reason==='blocked'?'本轮受阻':'本轮已结束'
        return finish(label,time)
      }
      case 'user/message':{
        const src=d.source
        const receipt=src?.kind==='agentteams-group-result'&&src.form==='notice'&&src.anchor?.startsWith?.('u:')
        const anchor=receipt?src.anchor:src?.kind==='user'&&d.id?'u:'+d.id:null
        if(!anchor||current.anchor===anchor)return
        // A steer may enter the open turn after the previous step's
        // tools returned. Its timing must not include the first request.
        if(current.anchor){
          const turn=current.turn
          finish('收到后续输入',time)
          start(turn,time)
        }
        current.anchor=anchor
        current.receipt=!!receipt
        dirty=true
        if(receipt)stage('正在核对成员回执',time)
        else if(current.label==='负责人已接收')stage('等待模型响应',time)
        return
      }
      case 'compaction/start':return stage('正在整理长对话',time)
      case 'compaction/end':return stage(d.error?'历史整理失败，请核对上下文用量':'已结束历史整理',time)
      case 'step/start':return stage('等待模型响应',time)
      case 'llm/retry':return stage('等待重试模型请求',time)
      case 'llm/retry-started':return stage('正在重试模型请求',time)
      case 'assistant/live-chunk':{
        const c=d.chunk?.type
        if(c==='reasoning-delta')return stage('模型正在处理',time)
        if(c==='text-delta'&&d.chunk.text||c==='tool-call-delta')return output(c==='text-delta'?'text':'tool',time)
        return
      }
      case 'assistant/message':{
        // During replay the durable record contains the original chunk
        // timestamps. Do not replay the same steps over live updates.
        const stream=Array.isArray(d.stream)?d.stream:[]
        const first=stream.find(c=>c.type==='text-chunks'||c.type==='tool-call-chunks')
        if(first)output(first.type==='text-chunks'?'text':'tool',Number.isFinite(first.time0)?first.time0:time)
        else if(d.message?.content?.some?.(p=>p.type==='text'))output('text',time)
        return
      }
      case 'tool/call':
        if(!current.first)output('tool',time)
        current.calls.add(d.callId)
        return stage(d.name==='group_mention'?'正在派发分工':d.name==='group_review'?'正在核对交付':
          ['read','glob','grep','group_history','group_knowledge','group_read_attachment'].includes(d.name)?'正在查阅资料':
          ['write','edit','apply_patch'].includes(d.name)?'正在处理文件':'正在执行操作',time)
      case 'tool/result':
        current.calls.delete(d.message?.toolCallId)
        return stage(current.calls.size?'仍有操作在执行':d.message?.isError?'操作返回错误':'已收到操作结果',time)
    }
  }
  return {
    read(snapshot){
      if(!snapshot||snapshot.revision===revision&&revision!=null)return false
      const {change}=snapshot
      dirty=false
      if(snapshot.revision===revision+1&&change?.kind==='append'){
        for(const e of change.entries)accept(e.event)
      }else if(snapshot.revision===revision+1&&change?.kind==='settle-assistant'&&change.entry){
        accept(change.entry.event)
      }else{
        finished.clear();current=null;dirty=true
        for(const e of snapshot.entries||[])accept(e.event)
      }
      revision=snapshot.revision
      return dirty
    },
    get current(){return current},
    finished
  }
}
function duration55(ms){
  const seconds=Math.max(0,ms)/1000
  if(seconds<60)return Number(seconds.toFixed(1))+' 秒'
  return Math.floor(seconds/60)+' 分 '+Math.floor(seconds%60)+' 秒'
}
function LeaderLine55({item,approval}){
  const [now,clock]=useState(()=>Date.now())
  useEffect(()=>{
    if(item.end!=null)return
    const timer=setInterval(()=>clock(Date.now()),1000)
    return ()=>clearInterval(timer)
  },[item.end])
  const done=item.end!=null,elapsed=(item.end??now)-item.start
  if(!done&&!approval&&!item.pending&&elapsed<1000)return null
  const phase=approval?'等待你的审批':item.label
  return h('details',{className:'at9 at55-leader notranslate'+(done?' at55-finished':'')+(approval?' at55-approval':''),
    'data-at55-anchor':item.anchor,'data-at55-turn':item.turn,translate:'no'},
    h('summary',{title:'展开或收起本轮进度'},
      span('at55-phase',h('span',{'aria-live':'polite'},phase)),
      span('at55-time',duration55(elapsed)),span('at55-open','进度')),
    box('at55-content',
      approval&&box('at55-hint','请核对当前会话的审批卡，确认操作和范围。'),
      item.first&&box('at55-first','首次'+item.first.kind+' · '+duration55(item.first.time-item.start)),
      h('ol',null,...item.log.map((e,i)=>h('li',{key:i},h('time',null,duration55(e.time-item.start)),e.label))),
      item.truncated&&span('at55-hint','仅显示最近 32 项进度。')))
}
function LeaderRows55({sid,root,only,data}){
  const binding=ctx.sessions.binding(sid)
  const [lines,show]=useState(null)
  onLayout(()=>{
    const host=root.current?.closest('[data-conversation-content]')
    const source=binding?.eventSource,session=binding?.session
    if(!source?.subscribe||!source.getSnapshot||host?.dataset.conversationSession!==sid)return
    const timeline=leaderTimeline55(),seats=new Map(),receipts=new Map()
    const selector='.at18-native[data-group-message^="u:"],.at41-reply[data-at43c-anchor]'
    let pending,approval
    const draw=()=>{
      const rows=[]
      if(host.dataset.conversationSession===sid&&ctx.sessions.binding(sid)===binding){
        const add=(item,seat)=>{
          rows.push({item:{...item,log:item.log.slice(),calls:undefined},seat,
            approval:!!approval&&item.end==null&&!item.pending&&
              (!approval.callId||item.calls.has(approval.callId))})
        }
        const active=timeline.current
        if(active){
          const seat=seats.get(active.receipt?'receipt:'+active.turn:active.anchor)
          add(active,seat)
        }else if(pending&&Number.isFinite(pending.time)){
          add({pending:true,log:[{time:pending.time,label:'已提交'}],start:pending.time,label:'已提交'})
        }
      }
      show({binding,rows,seats,receipts,finished:timeline.finished})
    }
    const scan=()=>{
      seats.clear();receipts.clear()
      for(const slot of host.querySelectorAll(selector)){
        if(slot.closest('[data-conversation-content]')!==host)continue
        const row=slot.closest('[data-chat-flow-kind]')
        if(!row)continue
        const key=slot.dataset.groupMessage||'receipt:'+row.dataset.chatTurn
        if(seats.has(key))continue
        seats.set(key,row)
        if(!slot.dataset.groupMessage){
          const anchor=slot.dataset.at43cAnchor
          if(!receipts.has(anchor))receipts.set(anchor,[])
          receipts.get(anchor).push(key)
        }
      }
      draw()
    }
    const update=()=>{if(timeline.read(source.getSnapshot()))draw()}
    const sync=()=>{
      const echo=session?.getSnapshot?.()?.pendingSubmissions?.find(e=>e.placement==='transcript')
      const interaction=pendingActions55?.getSnapshot?.()?.get(sid)
      const next=interaction?.kind==='approval'?interaction:null
      if(echo===pending&&approval===next)return
      pending=echo;approval=next;draw()
    }
    const relevant=el=>el.nodeType===1&&(el.matches(selector)||el.querySelector(selector))
    const observer=new MutationObserver(changes=>{
      if(changes.some(e=>e.type==='attributes'||[...e.addedNodes,...e.removedNodes].some(relevant)))scan()
    })
    observer.observe(host,{subtree:true,childList:true,attributeFilter:['data-conversation-session','data-group-message','data-chat-turn','data-at43c-anchor']})
    const off=source.subscribe(update),offSession=session?.subscribe?.(sync),offApproval=pendingActions55?.subscribe?.(sync)
    timeline.read(source.getSnapshot());sync();scan()
    return ()=>{off?.();offSession?.();offApproval?.();observer.disconnect()}
  },[sid,binding,root])
  if(lines?.binding!==binding||!lines)return null
  // Changing the question only selects progress lines. Keep the event
  // history, mounted rows and subscriptions intact across selections.
  const rows=[]
  if(only)for(const key of [only,...lines.receipts.get(only)||[]]){
    const item=lines.finished.get(key),seat=lines.seats.get(key)
    if(item&&item.anchor===only&&seat)rows.push({item,seat,approval:false})
  }
  return rows.concat(lines.rows).map(({item,seat,approval})=>{
    if(only&&only!==item.anchor||item.anchor&&data.group.some(m=>m.key===item.anchor&&m.deleted))return null
    const key=JSON.stringify([sid,item.turn,item.anchor,item.start])
    const line=h(LeaderLine55,{key,item,approval})
    return seat?createPortal(line,seat,key):line
  })
}
