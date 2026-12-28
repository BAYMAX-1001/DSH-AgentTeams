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
function publishActivity56(sub,row){
  if(JSON.stringify(sub.value)===JSON.stringify(row))return
  sub.value=row
  for(const update of sub.listeners)update(row)
}
async function pollActivity56(){
  const list=[...activity56.keys()]
  const ctrl=activityPoll56=new AbortController()
  let busy=false
  try{
    for(let start=0;start<list.length&&!ctrl.signal.aborted;start+=80){
      const sessions=list.slice(start,start+80)
      // A manual save may finish while this batch is reading an older label.
      const before=new Map(sessions.map(id=>[id,activity56.get(id)?.value]))
      const timer=setTimeout(()=>ctrl.abort(),9000)
      let entries
      try{entries=(await api('sessionActivity',{sessions,includeIdle:true},ctrl.signal)).entries||[]}
      catch{}finally{clearTimeout(timer)}
      if(ctrl!==activityPoll56)return
      // A timeout did not supply a replacement snapshot. A successful
      // response that omits a session still clears an invalid binding.
      if(!entries)continue
      const batch=new Map(entries.map(row=>[row.session,row]))
      for(const id of sessions){
        const sub=activity56.get(id),row=batch.get(id)
        if(!sub||sub.value!==before.get(id))continue
        if(row&&!['done','stopped','failed','idle'].includes(row.state))busy=true
        publishActivity56(sub,row)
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
    if(!sub.listeners.size){
      activity56.delete(id)
      if(progressMenu143?.session===id)progressMenu143.close()
    }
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
// trailing slots until the first native prompt. Remove our temporary button
// when DSH mounts the real slot or recycles this row for another session.
function blankRows56(){
  const style=document.createElement('style')
  style.textContent=progressStyle143
  document.head.append(style)
  if(typeof MutationObserver==='undefined'||!document.body)return ()=>style.remove()
  const selector='[role=treeitem][data-row-key^="session:"]'
  const mounted=new Map()
  function sync(el){
    const prev=mounted.get(el)
    const count=el.childElementCount-Number(prev?.button.parentElement===el)
    const id=el.isConnected&&el.matches(selector)&&count===2?el.dataset.rowKey.slice(8):''
    if(prev?.id===id)return
    prev?.dispose()
    if(!id)return
    const button=document.createElement('button'),badge=document.createElement('span')
    button.className='at143-progress-trigger'
    button.type='button'
    button.dataset.at143Session=id
    button.setAttribute('aria-haspopup','menu')
    button.append(badge)
    button.onpointerdown=button.onmousedown=button.ondblclick=e=>e.stopPropagation()
    button.onclick=e=>toggleProgress143(e,id)
    button.onkeydown=e=>progressKey143(e,id)
    const paint=row=>{
      if(!row||!tones56[row.state]){
        delete el.dataset.at56Blank
        button.remove()
        return
      }
      const {text,state,manual,compact}=progressLabel143(row)
      el.dataset.at56Blank=text
      badge.textContent=compact||text
      badge.dataset.at143Compact=!!compact
      badge.dataset.at56Status=row.state
      badge.dataset.at143Manual=manual
      badge.dataset.at143Pending=row.pending||0
      badge.style.color=tone56(state)
      button.title='设置主任务进度 · '+text
      button.disabled=!row.team||!row.bindingId
      if(button.parentElement!==el)el.append(button)
    }
    const off=watchActivity56(id,paint)
    mounted.set(el,{id,button,dispose:()=>{off();paint();mounted.delete(el)}})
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
  return ()=>{observer.disconnect();for(const sub of mounted.values())sub.dispose();progressMenu143?.close();style.remove()}
}
const tones56={
  idle:['标进度','clock','#606976','#b4becd'],ongoing:['进行中','pulse','#215bc0','#90baff'],deferred:['暂缓','pause','#826112','#ebc65e'],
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
const progressChoices143={auto:'自动',ongoing:'进行中',paused:'暂缓',done:'已完成'}
function progressLabel143(row){
  const manual=Object.hasOwn(progressChoices143,row.manualProgress)?row.manualProgress:'auto'
  const actual=tones56[row.state][0]+activitySuffix56(row)
  if(manual==='auto')return {state:row.state,manual,text:actual,compact:actual.length>5?actual.replace(' · ','\n'):undefined}
  // The owner can keep the larger task open after a child delivers. A live
  // run, failure, or pending decision still carries its original signal.
  const quiet=['done','idle'].includes(row.state)
  const state=quiet?(manual==='paused'?'deferred':manual):row.state
  const detail=quiet?(row.pending?' · 待处理 '+row.pending:''):' · '+actual
  const label=progressChoices143[manual]
  // The strip shares a 32px row with the title and native quick actions.
  // Keep the actual state in the hover card and the pending count in view.
  const active=['running','failed','alert'].includes(row.state)
  const compact=row.pending?label+(active?' · '+tones56[row.state][0]:'')+'\n待处理 '+row.pending:
    !quiet?label+'\n'+actual:undefined
  return {state,manual,text:label+detail,compact}
}
let progressMenu143
function progressKey143(e,id){
  if(['Enter',' ','ArrowDown','ArrowUp'].includes(e.key))e.stopPropagation()
  if(e.key==='ArrowDown'||e.key==='ArrowUp')toggleProgress143(e,id)
}
// One native, light-dismissible popover for all virtualized rows. It lives
// outside the host's click-to-navigate tree and needs no global listeners.
function toggleProgress143(e,session){
  e.preventDefault();e.stopPropagation()
  const button=e.currentTarget,doc=button.ownerDocument
  const same=button===progressMenu143?.button
  progressMenu143?.close()
  const row=activity56.get(session)?.value
  if(same||!row?.team||!row.bindingId)return
  const {team,bindingId}=row
  const menu=doc.createElement('div')
  menu.className='at143-progress-menu'
  menu.setAttribute('popover','auto')
  menu.setAttribute('role','menu')
  menu.setAttribute('aria-label','标记主任务进度')
  const close=restore=>{
    if(progressMenu143?.menu!==menu)return
    progressMenu143=null
    button.setAttribute('aria-expanded','false')
    menu.remove()
    if(restore&&button.isConnected)button.focus({preventScroll:true})
  }
  progressMenu143={session,button,menu,close}
  button.setAttribute('aria-expanded','true')
  menu.ontoggle=event=>{if(event.newState==='closed')close()}
  const title=doc.createElement('strong'),hint=doc.createElement('p')
  title.textContent='主任务进度'
  hint.textContent='仅标记进度，不影响执行和验收。'
  menu.append(title,hint)
  let saving=false
  const selected=row.manualProgress||'auto'
  const save=async progress=>{
    if(saving||progressMenu143?.menu!==menu)return
    const current=activity56.get(session)?.value
    if(!button.isConnected||button.dataset.at143Session!==session||current?.team!==team||
      current.bindingId!==bindingId||(current.manualProgress||'auto')!==selected)return close()
    if(progress===selected)return close(true)
    saving=true
    menu.setAttribute('aria-busy','true')
    try{
      const result=await api('setSessionProgress',{session,team,bindingId,progress})
      if(result.session!==session||result.team!==team||result.bindingId!==bindingId||result.manualProgress!==progress)
        throw Error('未确认进度，请刷新后核对。')
      close(true)
      const sub=activity56.get(session)
      if(sub?.value?.team===team&&sub.value.bindingId===bindingId){
        publishActivity56(sub,{...sub.value,manualProgress:progress==='auto'?undefined:progress})
        changes.dispatchEvent(new CustomEvent('sessionProgress',{detail:session}))
      }
    }catch(error){
      hint.setAttribute('role','alert')
      hint.textContent=error.message||'设置失败，请重试。'
    }finally{
      saving=false
      menu.removeAttribute('aria-busy')
      scheduleActivity56(0)
    }
  }
  const choices=Object.entries(progressChoices143).map(([value,label])=>{
    const item=doc.createElement('button')
    item.type='button'
    item.tabIndex=-1
    item.dataset.at143Progress=value
    item.setAttribute('role','menuitemradio')
    item.setAttribute('aria-checked',String(selected===value))
    item.textContent=label
    item.onclick=()=>save(value)
    menu.append(item)
    return item
  })
  menu.onkeydown=e=>{
    e.stopPropagation()
    if(e.key==='Tab')return close(true)
    if(e.key==='Escape'){e.preventDefault();return close(true)}
    const index=choices.indexOf(doc.activeElement),n=choices.length
    const next={ArrowDown:(index+1)%n,ArrowUp:(index+n-1)%n,Home:0,End:n-1}
    if(Object.hasOwn(next,e.key)){e.preventDefault();choices[next[e.key]].focus()}
  }
  doc.body.append(menu)
  menu.showPopover?.()
  if(!menu.showPopover)menu.onfocusout=e=>{if(!menu.contains(e.relatedTarget))close()}
  const rect=button.getBoundingClientRect(),win=doc.defaultView
  const clamp=(x,max)=>Math.max(8,Math.min(x,max-8))
  menu.style.left=clamp(rect.right-menu.offsetWidth,win.innerWidth-menu.offsetWidth)+'px'
  const y=rect.bottom+menu.offsetHeight+12<=win.innerHeight?rect.bottom+4:rect.top-menu.offsetHeight-4
  menu.style.top=clamp(y,win.innerHeight-menu.offsetHeight)+'px'
  choices.find(item=>item.dataset.at143Progress===selected)?.focus({preventScroll:true})
}
function badge56(row,trailing=false){
  const {state,text,manual,compact}=progressLabel143(row)
  return h('span',{'data-at56-status':row.state,'data-at143-manual':manual,'data-at143-pending':row.pending||0,
    'data-at143-compact':trailing&&!!compact,
    'aria-label':'团队'+text,className:'at143-progress-label',style:{color:tone56(state)}},
    h('svg',{width:13,height:13,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:2.1,
      strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:iconPaths[tones56[state][1]]})),trailing&&compact||text)
}
function TeamStatusBadge({sessionId}){
  const row=useActivity56(sessionId)
  if(!row||!tones56[row.state])return null
  if(!row.team||!row.bindingId)return badge56(row)
  const label='设置主任务进度 · '+progressLabel143(row).text
  const stop=e=>e.stopPropagation()
  return h('button',{type:'button',className:'at143-progress-trigger','data-at143-session':sessionId,
    'aria-label':label,title:label,'aria-haspopup':'menu',onPointerDown:stop,onMouseDown:stop,onDoubleClick:stop,
    onClick:e=>toggleProgress143(e,sessionId),onKeyDown:e=>progressKey143(e,sessionId)},badge56(row,true))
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
