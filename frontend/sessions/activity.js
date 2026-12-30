// One subscription per mounted session ID, shared by the row and hover card.
// The sidebar must never bind the corresponding session or wake its agent.
const activity56=new Map()
const mountedActivity144=new Set()
let activityTimer56,activityPoll56,activityAgain56=false,activityDue56=0
let backgroundDelay56=160
function scheduleActivity56(delay=60,deadline=0){
  // Mounting more virtual rows must not keep postponing the first batch.
  if(!document.hidden&&activityDue56&&activityDue56<=Date.now()+delay)return
  clearTimeout(activityTimer56)
  activityDue56=0
  if(document.hidden||!activity56.size)return
  if(activityPoll56){activityAgain56=true;return}
  activityDue56=Date.now()+delay
  activityTimer56=setTimeout(()=>{activityDue56=0;return pollActivity56(deadline)},delay)
}
function publishActivity56(sub,row){
  if(JSON.stringify(sub.value)===JSON.stringify(row))return
  sub.value=row
  for(const update of sub.listeners)update(row)
}
// Display-only hints. Keys are server-generated digests covering the
// session, current team/binding and work revision. Do not persist row IDs,
// menu permissions, member names, task details or live states.
const badgeStorage56='agentteams.sidebar.24'
const badgeStates56=new Set(['done','failed','stopped','review','attention','input','decision','approval'])
// Same document only. A remounted badge is a paint hint, never an action
// target. Keep no routes, tasks, member names, menu permissions or messages.
const folded56=new Map()
function rememberBadge56(id,row){
  const prior=folded56.get(id)
  folded56.delete(id)
  if(!row||row.discardBadge||row.historyUnavailable)return
  const visible=row.preview||row
  if(!badgeStates56.has(visible.state))return
  const provisional=!!row.preview?.provisional
  const same=prior&&prior.key===row.badgeVersion&&prior.state===visible.state&&prior.provisional===provisional
  if(row.preview&&!provisional&&!same)return
  const at=row.preview&&same?prior.at:Date.now()
  folded56.set(id,{state:visible.state,pending:visible.pending||0,key:row.badgeVersion,provisional,at})
  if(folded56.size>1024)folded56.delete(folded56.keys().next().value)
}
function initialBadge56(id){
  const row={session:id,state:'checking',initial:true,loading:true,items:[]}
  const prior=folded56.get(id),age=prior&&Date.now()-prior.at
  if(prior&&age>=0&&age<(prior.provisional?15000:60000)){
    row.badgeVersion=prior.key
    row.preview={state:prior.state,pending:prior.pending,provisional:prior.provisional}
    row.loading=false
  }else if(prior)folded56.delete(id)
  return row
}
let badgeHints56
const badgeAge56=7*86400000
let memoryOnly56=false
const badgeChanges56=new Set()
function readBadges56(){
  const map=new Map()
  if(memoryOnly56)return badgeHints56||map
  try{
    const text=localStorage.getItem(badgeStorage56)
    if(!text||text.length>160000)return map
    const data=JSON.parse(text)
    if(!Array.isArray(data))return map
    for(const item of data.slice(-1024)){
      if(!Array.isArray(item))continue
      const [key,state,pending,time]=item
      if(typeof key==='string'&&/^[a-f0-9]{64}$/.test(key)&&badgeStates56.has(state)&&
        Number.isSafeInteger(pending)&&pending>=0&&Number.isSafeInteger(time)&&
        time<=Date.now()&&time>Date.now()-badgeAge56)map.set(key,{state,pending,time})
    }
  }catch{return badgeHints56||map}
  return map
}
function forgetBadge56(key){
  if(key&&badgeHints56?.delete(key))badgeChanges56.add(key)
}
function storeBadges56(){
  if(!badgeChanges56.size)return
  // Another window may have verified a different set of sessions since
  // this window loaded. Merge only this poll's changes into its snapshot.
  const changes=Array.from(badgeChanges56,key=>[key,badgeHints56.get(key)])
  badgeChanges56.clear()
  badgeHints56=readBadges56()
  for(const [key,h] of changes){
    badgeHints56.delete(key)
    if(h)badgeHints56.set(key,h)
  }
  while(badgeHints56.size>1024)badgeHints56.delete(badgeHints56.keys().next().value)
  if(memoryOnly56)return
  const data=Array.from(badgeHints56,([key,h])=>[key,h.state,h.pending,h.time])
  try{localStorage.setItem(badgeStorage56,JSON.stringify(data))}catch{memoryOnly56=true}
}
function sidebarRow56(row,deferred){
  if(!row)return
  const key=row.badgeVersion
  if(key)badgeHints56??=readBadges56()
  const hint=badgeHints56?.get(key)
  if(row.state==='checking'&&!row.historyUnavailable&&!row.discardBadge){
    if(key&&badgeStates56.has(row.preview?.state)&&Number.isSafeInteger(row.preview.pending)&&row.preview.pending>=0)return row
    if(hint&&Date.now()-hint.time<badgeAge56)return {...row,preview:{state:hint.state,pending:hint.pending}}
    return {...row,loading:true}
  }
  if(!key)return row
  if(!deferred&&badgeStates56.has(row.state)&&!row.discardBadge){
    const pending=row.pending||0
    if(!hint||hint.state!==row.state||hint.pending!==pending||Date.now()-hint.time>86400000){
      badgeHints56.delete(key)
      badgeHints56.set(key,{state:row.state,pending,time:Date.now()})
      if(badgeHints56.size>1024)badgeHints56.delete(badgeHints56.keys().next().value)
      badgeChanges56.add(key)
    }
  }else forgetBadge56(key)
  return row.state==='checking'&&!row.historyUnavailable?{...row,loading:true}:row
}
// Keep the actual state for subscriptions, menus and panel refresh. Only
// the visible badge and its hover card may show a previous observation.
const visibleBadge56=row=>row?.preview?{...row,...row.preview,historySlow:false,items:[],total:0,count:0}:row
// A cold sidebar can have dozens of dormant rooms. Between regular polls
// ask only for rows deferred by the server, in one bounded batch. No
// second observer or retained list of session IDs survives an unmount.
const waitingHistory56=row=>row?.historySlow||row?.historyUnavailable
function activityBatch149(extra){
  const key=document.querySelector?.('[role=treeitem][data-row-key^="session:"][aria-selected=true]')?.dataset?.rowKey
  const selected=key?.slice(8)
  const ids=[...activity56.keys()]
  const i=ids.indexOf(selected)
  if(i>0)ids.unshift(...ids.splice(i,1))
  if(!extra)return ids
  if(ids.some(id=>activity56.get(id).background))return ids.filter(id=>activity56.get(id).deferred)
  const batch=[]
  let rooms=0
  for(const id of ids){
    if(waitingHistory56(activity56.get(id).value))continue
    const kind=activity56.get(id).deferred
    if(kind==='tail'||kind==='room'&&rooms++<2)batch.push(id)
    if(batch.length===10)break
  }
  return batch
}
async function pollActivity56(deadline=0){
  const extra=Date.now()<deadline
  const list=activityBatch149(extra)
  if(!extra)deadline=Date.now()+1600
  const ctrl=activityPoll56=new AbortController()
  let progress=false,background=false
  // A slow or timed-out first page must not starve every page behind it.
  // Keep a single poll generation and at most two in-flight batches.
  let cursor=0
  const drain=async()=>{
    while(cursor<list.length&&!ctrl.signal.aborted){
      const sessions=list.slice(cursor,cursor+80)
      cursor+=80
      // A manual save may finish while this batch is reading an older label.
      const before=new Map(sessions.map(id=>{
        const sub=activity56.get(id)
        return [id,{sub,value:sub?.value}]
      }))
      const page=new AbortController(),cancel=()=>page.abort()
      ctrl.signal.addEventListener('abort',cancel,{once:true})
      const timer=setTimeout(cancel,9000)
      let response
      try{response=await api('sessionActivity',{sessions,includeIdle:true,background:true,showDetached:true},page.signal)}
      catch(error){
        if(error?.status===401||error?.status===403){
          folded56.clear()
          response={entries:[],background:true}
        }
      }finally{clearTimeout(timer);ctrl.signal.removeEventListener('abort',cancel)}
      if(ctrl!==activityPoll56||ctrl.signal.aborted)return
      // A timeout did not supply a replacement snapshot. A successful
      // response that omits a session still clears an invalid binding.
      if(!Array.isArray(response?.entries)||page.signal.aborted){
        for(const [id,{sub,value}] of before){
          if(!sub||activity56.get(id)!==sub||sub.value!==value||!value)continue
          sub.failedAt??=Date.now()
          if(Date.now()-sub.failedAt>=30000){
            folded56.delete(id)
            publishActivity56(sub,{session:id,state:'checking',historyUnavailable:true,items:[]})
          }
        }
        continue
      }
      if(response.background)background=true
      const batch=new Map((response.entries||[]).map(row=>[row.session,row]))
      const deferred=new Map(response.deferred||[])
      for(const id of sessions){
        const sub=activity56.get(id)
        if(!sub||sub!==before.get(id).sub||sub.value!==before.get(id).value)continue
        sub.failedAt=undefined
        sub.background=response.background
        if(response.background&&sub.value?.badgeVersion!==batch.get(id)?.badgeVersion)forgetBadge56(sub.value?.badgeVersion)
        const row=response.background?sidebarRow56(batch.get(id),deferred.has(id)):batch.get(id)
        if(!deferred.has(id)&&row&&row.state!=='checking'&&(!response.background||sub.deferred))progress=true
        sub.deferred=deferred.get(id)
        // Only refresh a room already mounted in this window. Fast plans
        // can change from idle to review between two room reads.
        const prior=sub.value
        rememberBadge56(id,row)
        publishActivity56(sub,row)
        if(prior&&!prior.initial&&row&&
          ['state','step','pending','done','count','total','kind'].some(k=>row[k]!==prior[k]))for(const request of mountedActivity144)request(id)
      }
    }
  }
  try{
    if(list.length>80)await Promise.all([drain(),drain()])
    else await drain()
  }finally{
    if(ctrl===activityPoll56){
      storeBadges56()
      activityPoll56=null
      const subs=[...activity56.values()]
      const pending=subs.some(sub=>sub.deferred)
      const busy=pending||subs.some(({value})=>value&&!['done','stopped','failed','idle','detached'].includes(value.state))
      // Yield to ordinary polling after a failed/stalled page. Enforce
      // a full pass at the usual busy interval so live changes stay fresh.
      const more=!activityAgain56&&pending&&progress&&subs.some(sub=>sub.deferred&&!waitingHistory56(sub.value))
      if(background&&pending&&!activityAgain56){
        if(progress)backgroundDelay56=160
        scheduleActivity56(Math.min(backgroundDelay56,Math.max(60,deadline-Date.now())),deadline)
        if(!progress)backgroundDelay56=Math.min(800,backgroundDelay56*2)
      }else{
        backgroundDelay56=160
        scheduleActivity56(activityAgain56||more?60:busy?1600:5000,more?deadline:0)
      }
      activityAgain56=false
    }
  }
}
const visibility56=()=>scheduleActivity56()
function badgeStorageChanged56(event){
  if(!memoryOnly56&&!badgeChanges56.size&&(event.key===badgeStorage56||event.key===null))badgeHints56=undefined
}
function watchActivity56(id,set){
  if(!id)return
  if(!activity56.size){
    document.addEventListener('visibilitychange',visibility56)
    globalThis.addEventListener?.('storage',badgeStorageChanged56)
    if(!memoryOnly56)badgeHints56=undefined
  }
  const sub=activity56.get(id)||{listeners:new Set(),value:initialBadge56(id)}
  activity56.set(id,sub)
  sub.listeners.add(set)
  set(sub.value)
  if(sub.listeners.size===1)scheduleActivity56()
  return ()=>{
    sub.listeners.delete(set)
    if(!sub.listeners.size){
      activity56.delete(id)
    }
    if(!activity56.size){
      document.removeEventListener('visibilitychange',visibility56)
      globalThis.removeEventListener?.('storage',badgeStorageChanged56)
      clearTimeout(activityTimer56)
      activityDue56=0
      activityPoll56?.abort()
      activityPoll56=null
      activityAgain56=false
    }
  }
}
function useActivity56(id){
  const [state,set]=useState(()=>activity56.has(id)?{id,row:activity56.get(id).value}:null)
  useEffect(()=>watchActivity56(id,row=>set({id,row})),[id])
  if(!id)return
  if(state?.id===id)return state.row
  if(activity56.has(id))return activity56.get(id).value
  return initialBadge56(id)
}
// A first @mention is plugin-owned. DSH renders a blank tree item without
// trailing slots until the first native prompt. Decorate only those rows,
// without renaming sessions or inserting children into a React list.
function blankRows56(){
  if(typeof MutationObserver==='undefined'||!document.body)return
  const selector='[role=treeitem][data-row-key^="session:"]'
  const mounted=new Map(),style=document.createElement('style')
  style.textContent=progressStyle143
  document.head.append(style)
  function sync(el){
    const id=el.isConnected&&el.matches(selector)&&el.childElementCount===2?el.dataset.rowKey.slice(8):''
    const prev=mounted.get(el)
    if(prev?.id===id)return
    prev?.dispose()
    if(!id)return
    // A blank DSH row has no menu trigger. Offer only our action on
    // right-click and leave the browser menu alone on unrelated rows.
    const open=e=>{
      const row=activity56.get(id)?.value
      if(e.defaultPrevented||!row?.team||!row.bindingId||!followMenus143?.open)return
      e.preventDefault()
      const rect=el.getBoundingClientRect()
      followMenus143.open({kind:blankMenu143,value:{sessionId:id}},
        e.clientX||e.clientY?{x:e.clientX,y:e.clientY}:{x:rect.left,y:rect.bottom})
    }
    el.addEventListener('contextmenu',open)
    const paint=value=>{
      const row=visibleBadge56(value)
      el.toggleAttribute('data-at143-follow',isFollowing143(row))
      if(!row||!tones56[row.state]){
        delete el.dataset.at56Blank
        delete el.dataset.at56Status
        el.style.removeProperty('--at56-tone')
        return
      }
      el.dataset.at56Blank=activityLabel56(row)+activitySuffix56(row)
      el.dataset.at56Status=row.state
      el.style.setProperty('--at56-tone',tone56(row.state))
    }
    const off=watchActivity56(id,paint)
    mounted.set(el,{id,dispose:()=>{el.removeEventListener('contextmenu',open);off();paint();mounted.delete(el)}})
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
  attention:['待处理','panel','#935609','#ffcc7a'],checking:['读取历史','clock','#606976','#b4becd'],
  detached:['仅供查阅','info','#606976','#b4becd'],done:['已完成','check','#177865','#78d8c2']
}
const activityLabel56=row=>row.historyUnavailable?'历史暂不可用':row.loading||row.historySlow?'…':tones56[row.state][0]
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
// Reuse v0.143.1's ongoing marker so upgrading keeps long-running
// conversations highlighted. No user label overrides an execution state.
const isFollowing143=row=>row?.manualProgress==='ongoing'
const blankMenu143='local-team-blank-session'
let followMenus143
const savingFollow143=new Set()
async function toggleFollow143(row){
  const {session,team,bindingId}=row
  if(savingFollow143.has(session))return
  const current=activity56.get(session)?.value
  // DSH dismisses the menu before invoking the action. The row can be
  // unmounted by then. The server also checks the captured binding.
  if(current&&(current.team!==team||current.bindingId!==bindingId||current.manualProgress!==row.manualProgress))
    throw Error('会话已变化，请重新打开菜单。')
  const progress=isFollowing143(row)?'auto':'ongoing'
  savingFollow143.add(session)
  try{
    const result=await api('setSessionProgress',{session,team,bindingId,progress})
    if(result.session!==session||result.team!==team||result.bindingId!==bindingId||result.manualProgress!==progress)
      throw Error('未确认关注状态。')
    const sub=activity56.get(session)
    if(sub?.value?.team===team&&sub.value.bindingId===bindingId)
      publishActivity56(sub,{...sub.value,manualProgress:progress==='auto'?undefined:progress})
  }finally{
    savingFollow143.delete(session)
  }
}
function followActions143({sessionId}){
  const row=activity56.get(sessionId)?.value
  if(!row?.team||!row.bindingId)return []
  return [{id:'follow',label:isFollowing143(row)?'取消关注':'持续关注',icon:{key:'local-team-follow'},
    failureLabel:'未能更新关注状态，请重新打开会话菜单后重试。',run:()=>toggleFollow143(row)}]
}
function FollowIcon143(){
  return h('svg',{width:16,height:16,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
    strokeWidth:1.8,strokeLinejoin:'round','aria-hidden':true},
    h('path',{d:'M12 3l2.9 5.9 6.5.95-4.7 4.58 1.11 6.47L12 17.85 6.19 20.9l1.11-6.47-4.7-4.58 6.5-.95Z'}))
}
function registerFollow143(ctx){
  ctx.inject(['contextMenus'],child=>{
    const menus=child.contextMenus
    if(!menus?.register)return
    child.effect(()=>{followMenus143=menus;return ()=>{if(followMenus143===menus)followMenus143=undefined}},'teams.follow')
    for(const target of ['session','sessionHeader',blankMenu143]){
      child.effect(()=>menus.register({
        target,id:'local-team-follow',order:150,resolve:followActions143,
        // Share the row's batch subscription even when the menu opens
        // from a conversation header while the sidebar is collapsed.
        observe:({sessionId})=>[{
          getSnapshot:()=>activity56.get(sessionId)?.value,
          subscribe:update=>{
            let first=true
            return watchActivity56(sessionId,()=>{if(!first)update();first=false})
          }
        }]
      }),'teams.follow.'+target)
    }
  })
}
function badge56(value){
  const row=visibleBadge56(value)
  const [,icon]=tones56[row.state],label=activityLabel56(row)
  const count=activitySuffix56(row)
  return h('span',{'data-at56-status':row.state,'data-at143-follow':isFollowing143(row)?'':undefined,
    'aria-label':row.loading?'正在核对会话状态':'团队'+label+count+(row.preview?.provisional?'，最近记录预览，正在核实':row.preview?'，上次核实的状态，正在更新':''),style:{
    display:'inline-flex',alignItems:'center',gap:3,fontSize:11,fontWeight:550,lineHeight:'18px',
    whiteSpace:'nowrap',borderRadius:6,padding:'0 5px',fontVariantNumeric:'tabular-nums',
    color:tone56(row.state),background:'color-mix(in srgb,currentColor 9%,transparent)'}},
    h('svg',{width:13,height:13,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:2.1,
      strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:iconPaths[icon]})),label+count)
}
function TeamStatusBadge({sessionId}){
  const row=useActivity56(sessionId)
  if(row&&tones56[row.state])return badge56(row)
  return isFollowing143(row)?h('span',{hidden:true,'data-at143-follow':''}):null
}
function TeamStatusHover({sessionId}){
  const row=visibleBadge56(useActivity56(sessionId))
  if(!row||row.initial&&!row.preview||(!tones56[row.state]&&!isFollowing143(row)))return null
  const line={display:'flex',alignItems:'center',justifyContent:'space-between',gap:12}
  return h('div',{'data-at56-details':row.state,style:{display:'grid',gap:6,marginBlock:6,fontSize:12,minWidth:168}},
    isFollowing143(row)&&h('strong',{className:'at143-followed'},'持续关注'),
    tones56[row.state]&&h('div',{style:line},h('strong',null,'团队进度'),badge56(row)),
    row.preview&&h('span',null,row.preview.provisional?'根据最近记录预览，正在核实完整历史。':'上次核实的状态，正在后台更新。'),
    row.state==='detached'&&h('span',null,'原团队或工作区已移除，无法核实任务进度。'),
    row.state==='checking'&&h('span',null,row.historyUnavailable?'暂时无法核实进度，可打开此会话查看。读取恢复后会自动更新。':
      row.historySlow?'正在后台重试读取会话历史。':'正在读取会话历史。'),
    row.pending>0&&h('div',{style:line},h('strong',null,'待我处理'),h('span',null,row.pending+' 个问题 · 负责人待办')),
    ...row.items.map(({state,name,detail},key)=>h('div',{key,style:line},
      h('span',{style:{maxWidth:116,whiteSpace:'nowrap',textOverflow:'ellipsis',overflow:'hidden'}},name),
      h('span',{style:{color:tone56(state)}},detail))),
    row.total>row.items.length&&h('span',null,'另有 '+(row.total-row.items.length)+' 项，请查看团队面板'))
}
