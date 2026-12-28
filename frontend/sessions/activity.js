// One subscription per mounted session ID, shared by the row and hover card.
// The sidebar must never bind the corresponding session or wake its agent.
const activity56=new Map()
let activityTimer56,activityPoll56,activityAgain56=false
function scheduleActivity56(delay=60){
  clearTimeout(activityTimer56)
  if(document.hidden||!activity56.size)return
  if(activityPoll56){activityAgain56=true;return}
  activityTimer56=setTimeout(pollActivity56,delay)
}
async function pollActivity56(){
  const list=[...activity56.keys()]
  const ctrl=activityPoll56=new AbortController()
  let busy=false
  try{
    for(let start=0;start<list.length&&!ctrl.signal.aborted;start+=80){
      const sessions=list.slice(start,start+80)
      const timer=setTimeout(()=>ctrl.abort(),9000)
      let entries
      try{entries=(await api('sessionActivity',{sessions},ctrl.signal)).entries||[]}
      catch{}finally{clearTimeout(timer)}
      if(ctrl!==activityPoll56)return
      // A timeout did not supply a replacement snapshot. A successful
      // response that omits a session still clears an invalid binding.
      if(!entries)continue
      const batch=new Map(entries.map(row=>[row.session,row]))
      for(const id of sessions){
        const sub=activity56.get(id),row=batch.get(id)
        if(!sub)continue
        if(row&&!['done','stopped','failed'].includes(row.state))busy=true
        if(JSON.stringify(sub.value)===JSON.stringify(row))continue
        sub.value=row
        for(const update of sub.listeners)update(row)
      }
    }
  }finally{
    if(ctrl===activityPoll56){
      activityPoll56=null
      scheduleActivity56(activityAgain56?60:busy?1600:5000)
      activityAgain56=false
    }
  }
}
const visibility56=()=>scheduleActivity56()
function watchActivity56(id,set){
  if(!id)return
  if(!activity56.size)document.addEventListener('visibilitychange',visibility56)
  const sub=activity56.get(id)||{listeners:new Set()}
  activity56.set(id,sub)
  sub.listeners.add(set)
  set(sub.value)
  if(sub.listeners.size===1)scheduleActivity56()
  return ()=>{
    sub.listeners.delete(set)
    if(!sub.listeners.size)activity56.delete(id)
    if(!activity56.size){
      document.removeEventListener('visibilitychange',visibility56)
      clearTimeout(activityTimer56)
      activityPoll56?.abort()
      activityPoll56=null
      activityAgain56=false
    }
  }
}
function useActivity56(id){
  const [row,set]=useState(()=>activity56.get(id)?.value)
  useEffect(()=>watchActivity56(id,set),[id])
  return row?.session===id?row:undefined
}
// A first @mention is plugin-owned. DSH renders a blank tree item without
// trailing slots until the first native prompt. Decorate only those rows,
// without renaming sessions or inserting children into a React list.
function blankRows56(){
  if(typeof MutationObserver==='undefined'||!document.body)return
  const selector='[role=treeitem][data-row-key^="session:"]'
  const mounted=new Map(),style=document.createElement('style')
  style.textContent='[data-at56-blank]::after{content:attr(data-at56-blank);color:var(--at56-tone);font-size:11px;line-height:18px;font-weight:550;white-space:nowrap;border-radius:6px;padding:0 5px;background:color-mix(in srgb,currentColor 9%,transparent)}'
  document.head.append(style)
  function sync(el){
    const id=el.isConnected&&el.matches(selector)&&el.childElementCount===2?el.dataset.rowKey.slice(8):''
    const prev=mounted.get(el)
    if(prev?.id===id)return
    prev?.dispose()
    if(!id)return
    const paint=row=>{
      if(!row||!tones56[row.state]){
        delete el.dataset.at56Blank
        delete el.dataset.at56Status
        el.style.removeProperty('--at56-tone')
        return
      }
      el.dataset.at56Blank=tones56[row.state][0]+activitySuffix56(row)
      el.dataset.at56Status=row.state
      el.style.setProperty('--at56-tone',tone56(row.state))
    }
    const off=watchActivity56(id,paint)
    mounted.set(el,{id,dispose:()=>{off();paint();mounted.delete(el)}})
  }
  const observer=new MutationObserver(changes=>{
    for(const change of changes){
      // Right-hand member transcripts contain no left-hand session rows.
      if(change.target.closest?.('[data-sidebar-chat]'))continue
      if(mounted.has(change.target)||change.target.matches?.(selector))sync(change.target)
      for(const el of change.addedNodes)if(el.nodeType===1){
        if(el.matches(selector))sync(el)
        else if(el.childElementCount)el.querySelectorAll(selector).forEach(sync)
      }
    }
    for(const [el,sub] of mounted)if(!el.isConnected)sub.dispose()
  })
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-row-key']})
  document.querySelectorAll(selector).forEach(sync)
  return ()=>{observer.disconnect();for(const sub of mounted.values())sub.dispose();style.remove()}
}
const tones56={
  running:['运行中','pulse','#215bc0','#90baff'],waiting:['等待中','clock','#805509','#ffcc7a'],
  approval:['待审批','panel','#995206','#ffc078'],summary:['汇总中','branch','#6745b7','#c5adff'],
  paused:['已暂停','pause','#826112','#ebc65e'],stopped:['已停止','stop','#606976','#b4becd'],
  alert:['异常','info','#b04915','#ffad74'],failed:['失败','info','#bf3a43','#ff9c9c'],
  input:['待补充','chat','#9a5106','#ffc078'],review:['待验收','panel','#935609','#ffcc7a'],
  decision:['待确认','panel','#935609','#ffcc7a'],advance:['待推进','branch','#6745b7','#c5adff'],archive:['待归档','folder','#177865','#78d8c2'],
  attention:['待处理','panel','#935609','#ffcc7a'],checking:['核对中','clock','#606976','#b4becd'],
  done:['已完成','check','#177865','#78d8c2']
}
function tone56(state){
  const [,,light,dark]=tones56[state]
  return 'light-dark('+light+','+dark+')'
}
function activitySuffix56(row){
  if(row.step)return ' '+row.step+(row.pending>1?' · 待处理 '+row.pending:'')
  if(row.pending){
    if(['attention','approval','input','decision','review','advance','archive'].includes(row.state))return ' '+row.pending
    return ' · 待处理 '+row.pending
  }
  return row.count>1&&row.state!=='done'?' '+row.count:''
}
function badge56(row){
  const [label,icon]=tones56[row.state]
  const count=activitySuffix56(row)
  return h('span',{'data-at56-status':row.state,'aria-label':'团队'+label+count,style:{
    display:'inline-flex',alignItems:'center',gap:3,fontSize:11,fontWeight:550,lineHeight:'18px',
    whiteSpace:'nowrap',borderRadius:6,padding:'0 5px',fontVariantNumeric:'tabular-nums',
    color:tone56(row.state),background:'color-mix(in srgb,currentColor 9%,transparent)'}},
    h('svg',{width:13,height:13,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:2.1,
      strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:iconPaths[icon]})),label+count)
}
function TeamStatusBadge({sessionId}){
  const row=useActivity56(sessionId)
  return row&&tones56[row.state]?badge56(row):null
}
function TeamStatusHover({sessionId}){
  const row=useActivity56(sessionId)
  if(!row||!tones56[row.state])return null
  const line={display:'flex',alignItems:'center',justifyContent:'space-between',gap:12}
  return h('div',{'data-at56-details':row.state,style:{display:'grid',gap:6,marginBlock:6,fontSize:12,minWidth:168}},
    h('div',{style:line},h('strong',null,'团队进度'),badge56(row)),
    row.pending>0&&h('div',{style:line},h('strong',null,'待我处理'),h('span',null,row.pending+' 个问题 · 负责人待办')),
    ...row.items.map(({state,name,detail},key)=>h('div',{key,style:line},
      h('span',{style:{maxWidth:116,whiteSpace:'nowrap',textOverflow:'ellipsis',overflow:'hidden'}},name),
      h('span',{style:{color:tone56(state)}},detail))),
    row.total>row.items.length&&h('span',null,'另有 '+(row.total-row.items.length)+' 项，请查看团队面板'))
}
