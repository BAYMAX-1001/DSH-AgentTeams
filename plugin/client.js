// Generated from frontend/entry.js by node frontend/build.mjs. Edit the source files, not this bundle.
try {
window.__ModuleLoader__.load({
  id:'dsh-agent-teams-local',
  factory(require) {
    const React = require('react')
    const {createElement:h,useEffect,useState,useRef} = React
    const ns = 'local.agentteams', panel = 'local-agent-teams'
    const api = async (action,params={},signal) => {
      const resp = await fetch('/plugins/dsh-agent-teams-local/api',{method:'POST',
        headers:{'Content-Type':'application/json','X-Dsh-Teams':'1'},body:JSON.stringify({action,...params}),signal})
      const data = await resp.json().catch(() => ({}))
      const generationFailed=action==='browserCheck'&&params.op==='generation'&&data.diagnostic
      if (!resp.ok || data.error&&!generationFailed) throw new Error(data.error || '无法连接团队服务（'+resp.status+'）')
      return data
    }
    let QaHandbookControl
    function downloadQa(name,text){
      const a=document.createElement('a')
      a.href=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}));a.download=name
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
    }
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
          let entries=[]
          try{entries=(await api('sessionActivity',{sessions},ctrl.signal)).entries||[]}
          catch{}finally{clearTimeout(timer)}
          if(ctrl!==activityPoll56)return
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
      advance:['待推进','branch','#6745b7','#c5adff'],archive:['待归档','folder','#177865','#78d8c2'],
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
        if(['attention','approval','input','review','advance','archive'].includes(row.state))return ' '+row.pending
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
    function Icon({size=18}) {
      return h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round','aria-hidden':true},
        h('circle',{cx:9,cy:8,r:3.5}),h('path',{d:'M2 20v-1a6 6 0 0 1 6-5h2a6 6 0 0 1 6 5v1 M16 5a3 3 0 0 1 0 6m2 4a5 5 0 0 1 4 5'}))
    }
    const style = `
    .at-home{--line:color-mix(in srgb,currentColor 13%,transparent);--muted:color-mix(in srgb,currentColor 65%,transparent);--wash:color-mix(in srgb,currentColor 4%,transparent);--accent:#167866;--pale:color-mix(in srgb,#169c83 10%,transparent);height:100%;width:100%;overflow:auto;font:14px/1.6 system-ui,"Microsoft YaHei",sans-serif;color:inherit;container-type:inline-size}
    .at-home *{box-sizing:border-box}
    .at-wrap{max-width:1090px;margin:auto;padding:36px 5% 40px}
    .at-home h1,.at-home h2,.at-home h3,.at-home p{margin:0}
    .at-home h1{font-size:24px;letter-spacing:-.6px;font-weight:650}
    .at-home h2{font-size:18px;font-weight:640}
    .at-home h3{font-size:15px;font-weight:620}
    .at-home button,.at-home input,.at-home textarea,.at-home select{font:inherit;color:inherit;transition:background .15s;border-radius:9px}
    .at-home button{cursor:pointer;background:none;border:1px solid transparent;padding:6px 11px;white-space:nowrap}
    .at-home button:disabled{opacity:.48;cursor:default}
    .at-home button:hover:not(:disabled),.at-home .at-card:hover{background:var(--wash)}
    .at-home button:focus-visible,.at-home input:focus,.at-home select:focus,.at-home textarea:focus{outline:2px solid #149c84;outline-offset:1px}
    .at-home button.primary{color:white;background:#137964;font-weight:550;padding:7px 16px}
    .at-home button.primary:hover:not(:disabled){background:#0a6655}
    .at-home button.border{border-color:var(--line)}
    .at-home button.danger,.at-home .at-error{color:#d75542}
    .at-home .at-error{background:color-mix(in srgb,#e46647 9%,transparent);padding:10px 14px;border-radius:10px;margin:14px 0;overflow-wrap:anywhere}
    .at-row{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
    .at-between{justify-content:space-between}
    .at-fill{flex:1;min-width:0;overflow-wrap:anywhere}
    .at-sub{font-size:12px;color:var(--muted);overflow-wrap:anywhere}
    .at-library-head>.at-fill{flex-basis:min(238px,100%)}
    @container(max-width:900px){
      .at-library-head{justify-content:flex-start}
      .at-library-head>.at-fill{flex-basis:100%;margin-bottom:5px}
    }
    .at-nav{display:flex;gap:16px;border-bottom:1px solid var(--line);margin:22px 0}
    .at-nav-tabs{display:flex;flex-wrap:wrap;gap:2px 24px;min-width:0}
    .at-home .at-nav button{border:0;border-bottom:2px solid transparent;border-radius:0;padding:9px 0;color:var(--muted)}
    .at-home .at-nav button.on{color:inherit;border-color:#149c84;font-weight:650}
    .at-home .at-nav button.at-self-home{display:inline-flex;align-items:center;gap:9px;align-self:center;flex:none;
      margin:0 0 6px auto;padding:4px 11px 4px 4px;font-size:14px;font-weight:600;color:var(--accent);
      border:1px solid color-mix(in srgb,var(--accent) 24%,transparent);border-radius:12px;background:var(--pale)}
    .at-home .at-nav button.at-self-home .ico{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round}
    .at-home .at-nav button.at-self-home:is(:hover,:focus-visible){border-color:var(--accent);background:color-mix(in srgb,var(--accent) 15%,transparent)}
    @container(max-width:640px){
      .at-nav{flex-direction:column-reverse}
      .at-nav-tabs{column-gap:14px}
      .at-home .at-nav button.at-self-home{margin-bottom:0}
    }
    @container(max-width:388px){
      .at-nav-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
      .at-home .at-nav-tabs button{overflow:hidden;text-overflow:ellipsis}
    }
    .at-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:16px}
    .at-card,.at-box{border:1px solid var(--line);border-radius:16px;padding:19px;min-width:0;overflow-wrap:anywhere}
    .at59-review summary{cursor:pointer;line-height:1.65}
    .at59-review details[open] summary{font-weight:600;margin-bottom:6px}
    .at59-review .at59-json{max-height:300px;overflow:auto;white-space:pre-wrap;font-size:12px;padding:12px;border:1px solid var(--line);border-radius:9px}
    .at-card{display:flex;flex-direction:column;gap:15px}
    .at-card .at26-library{margin-top:auto}
    .at-card .at26-library>summary{cursor:pointer;color:var(--muted);font-size:13px;padding:5px 0;width:fit-content}
    .at-card .at26-library>summary:focus-visible{outline:2px solid #149c84;outline-offset:3px;border-radius:3px}
    .at-card .at26-library[open]>.at-row{margin-top:5px}
    .at-card .at26-enter{margin-top:auto}
    .at-card .at26-enter+.at26-library{margin-top:-9px}
    .at-avatar{width:40px;height:40px;display:grid;place-items:center;color:var(--accent);background:var(--pale);font-weight:650;border-radius:13px;font-size:17px;flex:none}
    .at-avatar.group{background:color-mix(in srgb,#537ad4 12%,transparent);color:#6083ce}
    .at-home .at-tag{background:var(--wash);font-size:12px;border-radius:6px;padding:2px 7px;overflow-wrap:anywhere}
    .at-home .at-green{background:var(--pale);color:var(--accent)}
    .at-desc{color:var(--muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;height:44px}
    .at-home .at-empty{text-align:center;padding:56px 12px;border:1px dashed var(--line);border-radius:16px}
    .at-empty .at-avatar{margin:0 auto 15px;width:58px;height:58px;border-radius:20px}
    .at-home .at-empty p{color:var(--muted);margin:8px auto 22px;max-width:350px}
    .at-home input:not([type=checkbox],[type=radio]),.at-home textarea,.at-home select{border:1px solid var(--line);padding:8px 10px;background:transparent;width:100%;min-width:0}
    .at-home select option{background:Canvas;color:CanvasText}
    .at-home textarea{resize:vertical;display:block;min-height:76px}
    .at-home input[type=checkbox],.at-home input[type=radio]{accent-color:#137964;width:16px;height:16px;flex:none}
    .at-home label{display:flex;gap:8px;align-items:center}
    .at-home label.at-field{align-items:stretch;flex-direction:column;gap:6px}
    .at-home .at-form{display:flex;flex-direction:column;gap:18px;margin:18px auto;width:min(100%,690px)}
    .at54-form h1:focus,.at54-preview h1:focus{outline:none}
    .at54-steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
    .at54-steps span{border-top:3px solid var(--line);padding-top:7px;font-size:13px;color:var(--muted)}
    .at54-steps span[aria-current]{border-color:#149c84;color:inherit;font-weight:650}
    .at54-summary{background:var(--pale);border-radius:12px;padding:12px 16px;overflow-wrap:anywhere}
    .at54-summary p{white-space:pre-wrap;max-height:9em;overflow:auto}
    .at54-question{border:0;padding:0;margin:0;min-width:0}
    .at54-question legend{font-weight:600;overflow-wrap:anywhere;max-width:100%}
    .at54-choice{margin:7px 0;padding:8px 12px;border:1px solid var(--line);border-radius:10px;cursor:pointer}
    .at54-choice:hover{background:var(--wash)}
    .at54-choice:has(:checked){border-color:#149c84;background:var(--pale)}
    .at54-choice input{margin:0}
    .at-home .at54-preview>.at-field textarea{min-height:220px}
    .at-split{display:grid;grid-template-columns:1fr 1fr;gap:14px}
    .at-item{padding:12px 0;border-bottom:1px solid var(--line)}
    .at-home .at-log{text-align:left;padding:12px 6px;white-space:normal;display:flex;width:100%;align-items:center;gap:10px;border-bottom:1px solid var(--line);border-radius:0}
    .at-truncate{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .at-home .at-transcript{display:flex;flex-direction:column;gap:16px;padding:24px 0;max-width:850px;margin:auto}
    .at-home .at-speech{padding:14px 17px;border:1px solid var(--line);border-radius:14px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.72}
    .at-home .at-me{background:var(--pale);align-self:flex-end;border:0;max-width:91%}
    .at-home .at-logline{font-size:12px;color:var(--muted);border-left:2px solid #27977f;padding-left:10px;overflow-wrap:anywhere}
    .at-home .at-compose{margin:0 auto;padding:14px;max-width:850px;border:1px solid var(--line);border-radius:16px;box-shadow:0 5px 24px #00000007}
    .at-home .at-compose textarea{border:0;margin-bottom:10px;resize:vertical;outline-offset:0}
    .at-home .at-compose select{width:auto;max-width:100%;font-size:13px}
    .at-home .at-wait{color:var(--accent);background:var(--pale);padding:12px 15px;border-radius:10px}
    .at-home .at-stack{display:flex;flex-direction:column;gap:13px;min-width:0}
    .at-home .at-scroll{max-height:420px;overflow:auto}
    .at-home .at-section{padding:10px 14px;border:1px solid var(--line);border-radius:12px}
    .at-home .at-section summary{cursor:pointer;font-weight:550}
    .at-home .at-section[open] summary{margin-bottom:12px}
    .at-home .at-node{padding:7px 12px;border-left:2px solid #2e9683;background:var(--wash);border-radius:0 8px 8px 0}
    .at-home progress{width:100%;accent-color:#137964;height:8px}
    .at-home .at-nav{flex-shrink:0}
    .at-home .at-stack button{max-width:100%;overflow:hidden;text-overflow:ellipsis}
    .at-home code{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}
    .at-home button.at-choose{padding:3px;display:inline-flex;align-items:center;gap:6px}
    .at-home button.at-choose[aria-pressed=true]{border-color:#159879;background:var(--pale)}
    .at-home .at-room-wrap{height:100%;max-width:1100px;margin:auto;padding:12px 3%;box-sizing:border-box}
    .at-room{height:100%;display:flex;flex-direction:column;gap:10px;min-height:0}
    .at-room>.at-section{max-height:32%;overflow:auto;flex-shrink:0}
    .at-roster{display:flex;align-items:center;gap:10px;overflow:auto;flex:none}
    .at-home .at-stream{flex:1;min-height:110px;display:flex;flex-direction:column;overflow:auto;overscroll-behavior:contain;gap:18px;padding:18px;background:var(--wash);border-radius:14px}
    .at-home .at-stream>*{flex-shrink:0}
    .at-message{display:flex;gap:10px;align-items:flex-start;min-width:0}
    .at-message.mine{flex-direction:row-reverse}
    .at-body{max-width:min(82%,760px);min-width:0}
    .at-message.mine .at-body{display:flex;flex-direction:column;align-items:flex-end}
    .at-message .at-row{font-size:13px;margin-bottom:5px;gap:6px}
    .at-bubble{position:relative;width:fit-content;max-width:100%;background:light-dark(#fff,#292d32);box-shadow:0 1px 3px #0000000d;border:1px solid var(--line);border-radius:3px 13px 13px;padding:10px 14px;line-height:1.72;white-space:pre-wrap;overflow-wrap:anywhere}
    .mine .at-bubble{border-radius:13px 3px 13px 13px;background:#a9ed96;color:#123821;border-color:#00000006}
    .at-home .at-bubble b{font-weight:600;color:#17604b}
    .at-home .at-room .at-compose{width:100%;max-width:none;padding:10px 14px}
    .at-home .at-room textarea{margin:0;min-height:52px;max-height:20vh}
    .at-entry{position:relative}
    .at-suggest{position:absolute;z-index:5;bottom:calc(100% + 12px);width:min(100%,380px);max-height:35vh;overflow:auto;background:light-dark(#fff,#222629);border:1px solid var(--line);border-radius:12px;padding:8px;box-shadow:0 8px 32px #0002}
    .at-suggest>.at-sub{padding:3px 10px}
    .at-home .at-suggest button{display:flex;align-items:center;width:100%;gap:8px;text-align:left;white-space:normal;overflow-wrap:anywhere}
    .at-home .at-suggest button[aria-selected=true]{background:var(--pale)}
    .at-home .at-suggest button>.at-sub{margin-left:auto}
    .at-home .at-center{align-self:center;text-align:center;color:var(--muted);font-size:12px;max-width:96%;overflow-wrap:anywhere}
    .at-home .at-compose .at-send{background:#0d8b55;color:white;min-width:74px}
    @container(max-width:560px){.at-home .at-stream{padding:10px}.at-room .at-sub.at-tip{display:none}.at-home .at-room-wrap{padding:8px}.at-room{gap:6px}}
    @media(prefers-color-scheme:dark){.at-home{--accent:#55c7b0}}
    @container(max-width:560px){.at-wrap{padding:20px 14px}.at-split{grid-template-columns:1fr}.at-nav{gap:13px}.at-home h1{font-size:21px}.at-card,.at-box{padding:14px}.at-home button{padding:6px 9px}}
    `
    const iconPaths={
      pencil:'M4 16 16.5 3.5a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3L8 20l-5 1 1-5ZM14.5 5.5l4 4',
      expand:'M9 4H4v5M15 4h5v5M4 15v5h5M20 15v5h-5',minus:'M5 12h14',
      backStep:'M19 5 9 12l10 7ZM5 5v14',
      image:'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15 8h.01',
      plus:'M12 5v14M5 12h14',x:'M6 6l12 12M18 6 6 18',chev:'m9 6 6 6-6 6',down:'m6 9 6 6 6-6',arrow:'M4 12h16m-5-5 5 5-5 5',check:'m5 12 4.5 4.5L19 7',
      left:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM9 4v16',
      right:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM15 4v16',
      grid:'M3 5q0-2 2-2h3q2 0 2 2v3q0 2-2 2H5q-2 0-2-2ZM14 5q0-2 2-2h3q2 0 2 2v3q0 2-2 2h-3q-2 0-2-2ZM3 16q0-2 2-2h3q2 0 2 2v3q0 2-2 2H5q-2 0-2-2ZM14 16q0-2 2-2h3q2 0 2 2v3q0 2-2 2h-3q-2 0-2-2Z',
      team:'M13.8 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM3 20v-1a5 5 0 0 1 5-5h3.5a5 5 0 0 1 5 5v1M17 4.6a3.8 3.8 0 0 1 0 7.2M18.5 14.8Q22 16 22 20',
      history:'M3.6 10a8.6 8.6 0 1 1 1.2 7M3 4.5V10h5.5M12 7.5V12l3.5 2',
      search:'M18 10.6a7.4 7.4 0 1 1-14.8 0 7.4 7.4 0 0 1 14.8 0Zm-2 5.2 5 5',
      folder:'M3 6a2 2 0 0 1 2-2h5l2.4 3H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18',
      chat:'M20.5 14.4C19.3 18 16 20 12 20c-1.7 0-3.1-.3-4.5-.8L3 20.5l1.3-4.1A8.4 8.4 0 0 1 3 12c0-4.8 4-8.4 9-8.4s9 3.6 9 8.4c0 .8-.2 1.7-.5 2.4ZM8 10h8M8 14h5',
      settings:'M12 3l2 .2.9 2.1 1.8.8 2.1-.7 2.1 3.3-1.5 1.7v3.1l1.5 1.8-2.1 3.3-2.1-.7-1.8.8-.9 2.1-4 .1-.9-2.2-1.8-.8-2.1.7-2.1-3.3 1.5-1.8v-3.1L3.1 8.7l2.1-3.3 2.1.7 1.8-.8.9-2.1ZM15.2 12a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 0 1 6.4 0Z',
      pause:'M8 5v14M16 5v14',play:'M7 4.5 19 12 7 19.5Z',
      clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
      chart:'M4 20v-7h3v7ZM10.5 20V4h3v16ZM17 20V9h3v11Z',
      book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
      pulse:'M2 12h5l3-8 4 16 3-8h5',
      panel:'M7 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 3h6q1 0 1 1v2q0 1-1 1H9q-1 0-1-1V4q0-1 1-1Zm-2 9 1.5 1.5 3-3m2.5 2h3M7 17h3m4 0h3',
      branch:'M3 12h3q3 0 3-3V7q0-2 2-2h10M9 12h12M6 12q3 0 3 3v2q0 2 2 2h10m-3-3 3 3-3 3M18 2l3 3-3 3m0 1 3 3-3 3',
      at:'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM16 8v6q0 2.5 2.3 2.5c3.6 0 4-6.9.4-10.6A9 9 0 1 0 16 20',
      clip:'M20.4 11.2 11.6 20a5.6 5.6 0 0 1-8-8L13 2.9a3.8 3.8 0 0 1 5.4 5.4l-9.2 9.1a2 2 0 0 1-2.9-2.8l8.2-8.2',
      send:'M21 3 3 10.4l7.5 2.8 3 7.8L21 3ZM10.5 13.2 21 3',
      file:'M6 3h8l5 5v11q0 2-2 2H6q-2 0-2-2V5q0-2 2-2ZM13 3v6h6M8 13h7m-7 4h5',
      sheet:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 9h18M3 15h18M10 9v12',
      download:'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
      more:'M5 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2M19 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2',
      step:'M5 5l10 7-10 7ZM19 5v14',reset:'M3.5 10a8.5 8.5 0 1 1 1.8 7.4M3 4v6h6',
      info:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5M12 7.5h.01',
      stop:'M6 5h12q1 0 1 1v12q0 1-1 1H6q-1 0-1-1V6q0-1 1-1Z'
    };
    const artwork={
      lead:['#c7ebdc','<path d="M19 45Q4 45 6 31q6-2 12 7 0-11 7-13 6 11-1 19" fill="#248977"/><path d="M36 24q4-12 12-11l3 10" fill="#228677"/><path fill="#35ad92" d="M14 45Q13 24 41 21t31 22q0 21-29 22-24 0-29-20Z"/><path fill="#fff9db" stroke="none" d="M24 54Q47 38 70 49q-4 14-26 14-14 0-20-9Z"/><path d="M37 44q-10-8-16 0 3 9 14 6" fill="#268f81"/><path d="M46 38v3m15-4v3" stroke-width="3.5"/><path d="M50 44q3 5 7 0"/><path d="M42 45h3m17-1h3" stroke="#f39f8e" stroke-width="3.3"/><path stroke="#fff" d="M29 29q4-3 10-3"/><circle cx="65" cy="17" r="4" fill="#effefb" stroke="#65b7a4" stroke-width="1.6"/>'],
      gold:['#ffebb9','<path d="M22 38Q5 22 6 35q1 7 6 9-10 8-1 12 6 2 14-7" fill="#f39c43"/><path d="M31 23q8-16 19-8l-3 10" fill="#ee8c39"/><path d="M21 51C10 26 43 13 58 24Q77 36 65 53 47 73 21 51Z" fill="#ffca44"/><path stroke="none" fill="#fff1bf" d="M28 52q18-8 37-5-8 17-29 10Z"/><path d="M32 40q-6-3-10 3 3 7 10 4" fill="#eca040"/><path d="M42 35v3m16-3v3" stroke-width="3.7"/><path d="M48 41q3 5 6 0"/><path d="M37 42h4m19 0h4" stroke="#ff9674" stroke-width="3.8"/><path d="M29 30q3-3 8-4" stroke="white"/><path d="M64 9v11m-5-5h10" stroke="#e99e31" stroke-width="2.6"/>'],
      blue:['#cee6ff','<path d="M25 47Q16 53 11 44 4 45 6 34q7-1 11 5 1-9 8-9 3 6-1 12" fill="#5c95ed"/><path d="M18 50C31 46 24 25 46 23S73 40 68 52Q62 68 36 64 22 61 18 50Z" fill="#5c9deb"/><path d="M30 58q22-14 38-10-3 15-23 15-10 0-15-5Z" fill="#fff8e9" stroke="none"/><path d="M38 47q-10-3-10 4 2 9 11 4" fill="#4987d3"/><path d="M45 40v2m15-2v2" stroke-width="3.4"/><path d="M50 46q3 4 6 0"/><path d="M40 47h4m17-1h3" stroke="#ffaf9e" stroke-width="3.4"/><path d="M45 19q-1-10-9-7m10 7q2-11 10-8" stroke="#4b9cdf" stroke-width="3.4"/><path d="M33 35q2-4 6-5" stroke="white"/>'],
      pink:['#f9d9d4','<path fill="#ff9687" d="M18 40q-3-23 21-23 24 0 23 25 0 6 5 8 7 4 2 11-6 4-13-3-3 14-16 3-10 12-16-3-10 9-15 1-2-7 5-9 5-2 4-10Z"/><path d="M25 58v-4m15 7v-5m16 2v-5" fill="none"/><path d="M31 37v3m18-3v3" stroke-width="3.6"/><ellipse cx="40" cy="44" rx="4.7" ry="3.9" fill="#f3736e"/><path d="M25 43h4m22 0h4" stroke="#f3757d" stroke-width="4"/><path d="M25 31q2-5 7-6" stroke="#fff1de" stroke-width="3.2"/><path d="M52 20q2-12 11-7 5 6-7 10" fill="#ffe69a"/><path d="M52 20q-10-10-12-2-1 6 12 5" fill="#ffdf78"/>'],
      me:['#eee6d9','<path d="M13 83Q15 58 39 57t29 26" fill="#5a7066"/><path d="M20 44q-4-25 19-28Q64 18 61 44q8-4 6 5-1 6-8 5-7 12-19 12T21 54q-9 0-8-7 0-4 7-3Z" fill="#ffdbb7"/><path d="M17 44Q6 31 19 20q4-11 16-8Q49 6 53 15q18 3 10 28-8-4-10-17-4 9-21 9l3-5q-5 6-18 14Z" fill="#43403b"/><g stroke-width="2"><circle cx="30" cy="45" r="8" fill="#fff" fill-opacity=".43"/><circle cx="50" cy="45" r="8" fill="#fff" fill-opacity=".43"/><path d="M38 44h4M30 44v2m20-2v2M37 55q3 4 7 0"/></g>']
    };
    // Encode only the built-in illustrations. Uploaded avatars still use the validated JPEG path.
    const portraits=Object.fromEntries(Object.entries(artwork).map(([key,[bg,art]])=>[key,
      'data:image/svg+xml;charset=UTF-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="'+bg+'"/><g stroke="#2b3837" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4">'+art+'</g></svg>')]))
    const glyph=(name,cls='')=>h('svg',{className:'ico '+cls,viewBox:'0 0 24 24','aria-hidden':true},h('path',{d:iconPaths[name],style:name==='pause'?{strokeWidth:3.2}:undefined}))
    const modes={agent:'我的智能体',team:'我的团队',log:'任务记录',usage:'用量与审计'}
    const states={approval:'等待审批',recovering:'恢复中',rejected:'已拒绝',running:'运行中',done:'已完成',blocked:'待处理',interrupted:'已中断',queued:'等待接力',cancelled:'已取消'}
    const route=m=>JSON.stringify([m.provider,m.model])
    const opts=(values,selected,onChange,label)=>h('select',{value:selected,onChange:e=>onChange(e.target.value),'aria-label':label},values.map(([id,name])=>h('option',{key:id,value:id},name)))
    const btn=(label,onClick,className='',disabled=false)=>h('button',{type:'button',className,onClick,disabled},label)
    const box=(cls,...children)=>h('div',{className:cls},...children)
    const row=(...kids)=>box('at-row',...kids)
    const line=(...kids)=>box('at-row at-between',...kids)
    const hint=text=>box('at-sub',text)
    const tag=(text,ok)=>h('span',{className:'at-tag'+(ok?' at-green':'')},text)
    const check=(label,value,set,disabled)=>h('label',null,h('input',{type:'checkbox',checked:!!value,onChange:e=>set(e.target.checked),disabled}),label)
    const field=(label,el)=>h('label',{className:'at-field'},label,el)
    const input=(value,set,placeholder,max=48,area=false)=>h(area?'textarea':'input',{value:value||'',onChange:e=>set(e.target.value),placeholder,maxLength:max,...area?{rows:4}:{}})
    const faces=['🐟','🐠','🐱','🐶','🦊','🐼','🐧','🐰','🐻','🤖']
    const tints=['#cdeaff','#fff0bd','#ffe0cf','#e9dbff','#ffdac8','#d5f0e1','#d3e2ff','#ffdeeb','#f2dec6','#c6eeee']
    function portrait(a){
      if(a.avatar?.startsWith('data:image/jpeg;base64,'))return {src:a.avatar}
      const label=a.name||''
      const hash=Array.from(label).reduce((n,c)=>(n*31+c.codePointAt(0))>>>0,0)
      if(a.avatar?.startsWith('face-')){
        const index=Number(a.avatar.slice(5))
        if(index===0||index===1)return {src:portraits[index?'gold':'lead']}
        if(faces[index])return {symbol:faces[index],tint:tints[index]}
      }
      if((a.channel==='qq'||/bot/i.test(label))&&!/鱼|鲸/.test(label))return {symbol:faces[9],tint:tints[9]}
      const selected=/黄鱼|金鱼/.test(label)?'gold':/章鱼|丸子/.test(label)?'pink':/鲸|蓝鱼/.test(label)?'blue':
        /鱼/.test(label)?'lead':['lead','gold','blue','pink'][hash%4]
      return {src:portraits[selected]}
    }
    function face(a,size=40){
      const p=portrait(a)
      const style={display:'inline-grid',placeItems:'center',flex:'none',width:size,height:size,fontSize:typeof size==='number'?Math.round(size*.62):'calc(var(--av,38px)*.62)',lineHeight:1,
        background:p.tint,borderRadius:typeof size==='number'?Math.round(size*.25):'inherit',objectFit:'cover',verticalAlign:'middle'}
      return p.src?h('img',{style,src:p.src,alt:a.name?a.name+'的头像':''}):h('span',{style,'aria-hidden':true},p.symbol)
    }
    // Personal appearance stays in this browser. Never include these bytes in
    // an agent profile, message, exported workflow, or model context.
    const selfKey='agentteams.appearance.self-v1'
    const selfWatchers=new Set()
    const readSelf=()=>{
      try{
        const value=localStorage.getItem(selfKey)
        return value&&value.length<=65536&&/^(?:face-\d|data:image\/jpeg;base64,[A-Za-z0-9+/]+=*)$/.test(value)?value:''
      }catch{return ''}
    }
    const notifySelf=()=>{for(const sync of selfWatchers)sync()}
    const syncSelf=e=>{if(e.key===null||e.key===selfKey)notifySelf()}
    function useSelf(){
      const [avatar,set]=useState(readSelf)
      useEffect(()=>{
        const sync=()=>set(readSelf())
        if(!selfWatchers.size)globalThis.addEventListener?.('storage',syncSelf)
        selfWatchers.add(sync)
        sync()
        return ()=>{
          selfWatchers.delete(sync)
          if(!selfWatchers.size)globalThis.removeEventListener?.('storage',syncSelf)
        }
      },[])
      return avatar
    }
    const myFace=(avatar,size)=>avatar?face({avatar,name:'我'},size):
      h('img',{src:portraits.me,alt:'我的头像',width:size,height:size,style:{flex:'none',borderRadius:Math.round(size*.25),verticalAlign:'middle'}})
    function SelfEditor({initial,dismiss}){
      const modal=useRef(null),[value,choose]=useState(initial),[error,report]=useState(''),[decoding,wait]=useState(false)
      useEffect(()=>{
        const el=modal.current
        if(!el.open)el.showModal()
        return ()=>el.close()
      },[])
      const save=()=>{
        if(decoding)return
        try{
          if(readSelf()!==initial){report('头像已在其他页面更改，请重新打开后编辑。');return}
          if(value)localStorage.setItem(selfKey,value)
          else localStorage.removeItem(selfKey)
        }catch{report('浏览器无法保存头像，请检查本站的存储权限或可用空间。');return}
        notifySelf();dismiss()
      }
      return h('dialog',{ref:modal,className:'at-self-dialog notranslate','aria-label':'我的头像',
        onClick:e=>{if(e.target===modal.current)dismiss()},
        onKeyDown:e=>{if(e.key==='Escape')e.stopPropagation()},
        onCancel:e=>{e.preventDefault();dismiss()}},
        h('style',null,`
          dialog.at-self-dialog{margin:auto;padding:0;width:min(414px,calc(100vw - 28px));max-height:calc(100dvh - 36px);
            overflow:auto;box-sizing:border-box;border:1px solid light-dark(#dee6e5,#384148);border-radius:18px;
            color:light-dark(#172120,#ededee);background:light-dark(#fff,#232627);box-shadow:0 18px 72px #0b1c2333;
            font:14px/1.5 system-ui,"Microsoft YaHei",sans-serif;text-align:start}
          .at-self-dialog::backdrop{background:#0b1c2352}
          .at-self-dialog .self-shell{padding:22px;display:grid;gap:16px;min-width:0}
          .at-self-dialog .self-shell button{box-sizing:border-box;color:inherit;background:transparent;display:inline-flex;align-items:center;
            justify-content:center;font:inherit;font-size:13px;border:1px solid light-dark(#dbe3e0,#505655);border-radius:9px;cursor:pointer;padding:6px 12px}
          .at-self-dialog .self-shell button:is(:focus-visible,:hover){background:light-dark(#f1f8f6,#183b35);border-color:#168b74}
          .at-self-dialog .self-shell button.self-apply{background:#117762;border-color:#117762;color:white;font-weight:600}
          .at-self-dialog .self-shell button:disabled{opacity:.48;cursor:default}
          .at-self-dialog .self-sample,.at-self-dialog .self-ops,.at-self-dialog .self-foot{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
          .at-self-dialog .self-sample{gap:18px}
          .at-self-dialog .self-note{font-size:12px;color:light-dark(#657570,#b6bfbd);line-height:1.6}
          .at-self-dialog .self-options{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;margin-top:6px}
          .at-self-dialog .self-options button{border-color:transparent;padding:5px 0}
          .at-self-dialog .self-options button[aria-pressed=true]{background:light-dark(#e8f6f0,#183b35);border-color:#138269}
          .at-self-dialog .self-foot{justify-content:flex-end}
          .at-self-dialog .self-shell strong{font-size:17px}
          .at-self-dialog .self-shell [role=alert]{font-size:13px;color:light-dark(#b02a28,#ff9286)}
        `),
        box('self-shell',h('strong',null,'我的头像'),
          h(PortraitEditor,{personal:true,agent:{avatar:value},change:({avatar})=>choose(avatar),report,wait}),
          error&&h('div',{role:'alert'},error),
          box('self-note','只保存在当前浏览器，供此 DSH 地址下的所有团队使用。不会更改 DSH 账号头像。'),
          box('self-foot',btn('取消',dismiss),btn(decoding?'处理图片中…':'保存头像',save,'self-apply',value===initial||decoding||!!error))))
    }
    function SelfAvatar({size=26,place}){
      const avatar=useSelf(),[editing,start]=useState(null)
      if(!place)return myFace(avatar,size)
      return h(React.Fragment,null,
        h('button',{type:'button',className:'at-self-'+place,'aria-label':'更换我的头像',title:'更换我的头像','aria-haspopup':'dialog',
          onClick:e=>{e.stopPropagation();start(avatar)}},myFace(avatar,size),
          place==='home'&&h(React.Fragment,null,'我的头像',glyph('pencil'))),
        editing!==null&&h(SelfEditor,{initial:editing,dismiss:()=>start(null)}))
    }
    function PortraitEditor({agent,change,report,personal=false,wait}){
      const picker=useRef(null),ticket=useRef(0)
      useEffect(()=>()=>{ticket.current++},[])
      const select=avatar=>{ticket.current++;change({avatar});report('');wait?.(false)}
      async function choose(file){
        if(!file)return
        const id=++ticket.current
        let url
        wait?.(true)
        try{
          if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>6*1024*1024)throw Error()
          url=URL.createObjectURL(file)
          const img=new Image()
          img.src=url
          await img.decode()
          if(id!==ticket.current)return
          const w=img.naturalWidth,h=img.naturalHeight,n=Math.min(w,h)
          if(!n||w*h>40000000)throw Error()
          const canvas=document.createElement('canvas')
          canvas.width=canvas.height=160
          const ctx=canvas.getContext('2d')
          ctx.fillStyle='#fff';ctx.fillRect(0,0,160,160)
          ctx.drawImage(img,(w-n)/2,(h-n)/2,n,n,0,0,160,160)
          select(canvas.toDataURL('image/jpeg',.87))
        }catch{if(id===ticket.current)report('请使用 6 MB 以内的 PNG、JPEG 或 WebP 头像')}
        finally{if(id===ticket.current)wait?.(false);if(url)URL.revokeObjectURL(url)}
      }
      const file=h('input',{type:'file',hidden:true,accept:'image/png,image/jpeg,image/webp',ref:picker,
        'aria-label':personal?'上传我的头像':'上传智能体头像',onChange:e=>{choose(e.target.files[0]);e.target.value=''}})
      const buttons=[btn('上传头像',()=>picker.current?.click(),'border'),btn('恢复默认',()=>select(''))]
      const choices=faces.map((f,i)=>h('button',{type:'button',key:i,className:'at-choose','aria-label':'使用头像 '+f,
        'aria-pressed':agent.avatar==='face-'+i,onClick:()=>select('face-'+i)},face({avatar:'face-'+i},32)))
      if(personal)return h(React.Fragment,null,box('self-sample',myFace(agent.avatar,76),
        box('',file,box('self-ops',...buttons),box('self-note','PNG、JPEG 或 WebP，最大 6 MB',h('br'),'自动居中裁为正方形'))),
        box('',box('self-note','或选择一个内置头像'),box('self-options',...choices)))
      return box('at-stack',row(face(agent,56),h('strong',null,'智能体头像'),file,...buttons),row(...choices))
    }
    function addressed(text,people){
      if(!/^\s*[@＠]/.test(text))return
      const rest=text.trimStart().slice(1)
      return [...people].sort((a,b)=>b.name.length-a.name.length).find(a=>rest.startsWith(a.name))
    }
    const format=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
    const currentRun=status=>['running','approval','recovering'].includes(status)
    const bytes=n=>!Number.isFinite(n)?'大小未知':n>=1048576?(n/1048576).toFixed(1)+' MB':n>=1024?(n/1024).toFixed(1)+' KB':n+' B'
    const stepState=n=>n.waitingForCapacity?'等待名额':n.native&&n.state==='failed'?'失败':n.claimed===false?'待认领':n.held&&n.state!=='running'?'已暂停':({
      pending:'等待中',running:n.held?'暂停中':'执行中',done:'已完成',failed:'未完成',invalid:'格式错误',blocked:'已阻塞'
    }[n.state]||states[n.state]||'等待中')
    const tick=t=>t?new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}):''
    const stamp=t=>t?new Date(t).toLocaleDateString('zh-CN',{year:'numeric',month:'numeric',day:'numeric'}):''
    const span=(className,...children)=>h('span',{className},...children)
    const runBars=()=>span('eq',h('i'),h('i'),h('i'),h('i'))
    function elapsed(ms){
      if(!Number.isFinite(ms)||ms<0)return ''
      if(ms<1000)return Math.floor(ms)+' 毫秒'
      const seconds=Math.floor(ms/1000),m=Math.floor(seconds/60),h=Math.floor(m/60)
      return h?h+' 小时 '+m%60+' 分':m?m+' 分 '+seconds%60+' 秒':seconds+' 秒'
    }
    const tokensLabel=value=>Number.isFinite(value)?value.toLocaleString('zh-CN')+' Token':''
    const metrics=node=>[elapsed(node.stats?.elapsedMs),tokensLabel(node.stats?.tokens)].filter(Boolean).join(' · ')
    const failureOf=node=>node.stats?.error||node.error||''
    const cleanRows=value=>value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean)
    const documentFormats='.md,.mdx,.txt,.feature,.csv,.tsv,.yaml,.yml,.json,.html,.htm,.docx,.xlsx'
    const readAttachment=f=>new Promise((ok,fail)=>{
      const reader=new FileReader()
      reader.onload=()=>ok(reader.result.split(',')[1]);reader.onerror=()=>fail(Error('文件读取失败'))
      reader.readAsDataURL(f)
    })
    // A retry after a lost response must keep the same identity for the same message.
    function newMessageId(){
      if(globalThis.crypto?.randomUUID)return crypto.randomUUID()
      const bytes=globalThis.crypto?.getRandomValues(new Uint8Array(16))
      if(!bytes)throw Error('浏览器无法安全生成投递编号，请在本机或 HTTPS 打开 DSH。')
      bytes[6]=bytes[6]&15|64;bytes[8]=bytes[8]&63|128
      return [...bytes].map((x,i)=>([4,6,8,10].includes(i)?'-':'')+x.toString(16).padStart(2,'0')).join('')
    }
    const workspaceStyle=`
    .at-home .at10-manager{padding:18px 20px;border:1px solid var(--line);border-radius:17px;margin:0 0 24px;background:linear-gradient(115deg,color-mix(in srgb,#159878 5%,transparent),transparent 68%)}
    .at-home .at10-top,.at-home .at10-buttons,.at-home .at10-bound,.at-home .at10-path,.at-home .at10-confirmRow{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
    .at-home .at10-top,.at-home .at10-bound,.at-home .at10-confirmRow{justify-content:space-between}
    .at-home .at10-top h2{font-size:17px;margin:0}
    .at-home .at10-head{font-size:16px;font-weight:600;margin:0 0 13px}
    .at-home .at10-form{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:13px 16px;margin:15px 0 0;padding:15px;border-radius:12px;border:1px solid var(--line);background:color-mix(in srgb,Canvas 90%,transparent)}
    .at-home .at10-form label{display:grid;gap:6px;min-width:0;font-size:13px}
    .at-home .at10-form select{width:100%;min-width:0}
    .at-home .at10-note,.at-home .at10-confirmRow,.at-home .at10-form .at10-switch{grid-column:1/-1}
    .at-home .at10-form .at10-switch{display:flex;align-items:flex-start;color:light-dark(#8d520d,#ecbb7c);gap:7px;cursor:pointer}
    .at-home .at10-switch input{width:15px;margin:3px 0;accent-color:#107960}
    .at-home .at10-bound{border-top:1px solid var(--line);padding:14px 0 0;margin:14px 0 0}
    .at-home .at10-path{gap:5px;color:var(--muted);font-size:12px;overflow-wrap:anywhere;line-height:1.6}
    .at-home .at10-path .ico,.at-home .at10-buttons .ico{display:block;flex:none;width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linejoin:round;stroke-linecap:round}
    .at-home .at10-note{padding:10px 13px;background:var(--wash);border-radius:10px;display:grid;gap:4px;overflow-wrap:anywhere;font-size:12.5px}
    .at-home .at10-path+.at10-path{margin-top:3px}
    .at-home .at10-bound .at-fill{min-width:155px}
    .at-home .at10-bound .at-tag{margin-inline-start:7px}
    .at-home .at10-quick{color:light-dark(#0d745f,#7edabe);font-size:12.5px}
    .at-home .at10-manager button{font-size:13px}
    .at-home .at10-summary{margin-top:12px;font-size:12.5px;color:var(--muted)}
    @media(max-width:740px){.at-home .at10-manager{padding:14px}.at-home .at10-form{grid-template-columns:minmax(0,1fr);padding:12px}.at-home .at10-buttons{gap:6px}.at-home .at10-buttons button{padding:6px 9px}}
    `
    const attentionStyle=`
      .at16{--sea:light-dark(#106e5e,#73d7be);--line:color-mix(in srgb,currentColor 12%,transparent);--sub:color-mix(in srgb,currentColor 66%,transparent);--tint:color-mix(in srgb,var(--sea) 7%,transparent);margin:12px 0 6px;min-width:0;color:inherit;font:13px/1.55 system-ui,"Microsoft YaHei",sans-serif}
      .at16 .at16-row,.at16 .at16-tabs,.at16 .at16-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0}
      .at16 .at16-head{width:100%;padding:9px 11px;border-radius:10px;background:var(--tint);font-weight:600;color:var(--sea);border:0;text-align:start}
      .at16 .at16-head svg{width:17px;height:17px;stroke:currentColor;fill:none;stroke-width:1.7}
      .at16 .at16-fill{flex:1;min-width:0;overflow-wrap:anywhere}
      .at16 small{font:12px/1.6 system-ui;color:var(--sub);overflow-wrap:anywhere}
      .at16 .at16-badge{background:var(--sea);color:light-dark(white,#113b34);border-radius:18px;min-width:20px;padding:1px 6px;text-align:center;font-size:11px}
      .at16 button,.at16 select{font:inherit;color:inherit;max-width:100%;padding:4px 7px;border:1px solid transparent;background:transparent;border-radius:7px;cursor:pointer}
      .at16 select{border-color:var(--line);min-width:0}.at16 option{background:Canvas;color:CanvasText}
      .at16 button:hover,.at16 .at16-tabs button[aria-pressed=true]{background:var(--tint);color:var(--sea)}
      .at16 button:disabled{cursor:default;opacity:.58}
      .at16 .at16-body{padding:10px 2px 5px;display:flex;flex-direction:column;gap:9px}
      .at16 .at16-tabs{gap:2px;font-size:12px}
      .at16 .at16-title{display:block;font-size:14px;font-weight:600;color:inherit;white-space:normal;text-align:start;padding:1px 0;overflow-wrap:anywhere}
      .at16 .at16-entry{padding:10px 2px;border-top:1px solid var(--line)}
      .at16 .at16-entry .at16-kind{font-size:12px;font-weight:600;color:var(--sea)}
      .at16 .at16-entry[data-priority=high] .at16-kind{color:light-dark(#a34c0b,#fdbe81)}
      .at16 .at16-note{border-left:3px solid var(--sea);padding:5px 10px;background:var(--tint);overflow-wrap:anywhere}
      .at16 .at16-day{padding:8px 0;border-top:1px solid var(--line);overflow-wrap:anywhere}
      .at16 .at16-ack,.at16 .at16-refresh{color:var(--sea);font-size:12px;padding-block:2px}
      .at16 div.at16-settings{display:grid;gap:11px;padding:5px}
      .at16 .at16-settings label{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
      .at16 .at16-seen{opacity:.8}.at16 .at16-error{color:light-dark(#ab3737,#ffadad)}
      .at16 .at16-list{max-height:min(56vh,600px);overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable}
      .at9 .at16 .at16-list{max-height:none;overflow:visible}
      .at16 :is(select,button):focus-visible{outline:2px solid var(--sea);outline-offset:1px}
      .at16 .at48,.at16 .at48-form,.at16 .at48-rule,.at16 .at48-log{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;overflow-wrap:anywhere}
      .at16 .at48-rule,.at16 .at48-log{border-top:1px solid var(--line);padding:10px 0 3px;gap:5px}
      .at16 .at48 .at48-main{color:var(--sea);background:var(--tint);font-weight:600}
      .at16 .at48 .at48-danger{color:light-dark(#a34035,#ffc2ad)}
      .at16 .at48 .at48-form>label{display:grid;gap:4px}
      .at16 .at48 :is(textarea,input:not([type=checkbox]),select){font:inherit;width:100%;min-width:0;box-sizing:border-box;padding:6px 8px;color:inherit;background:transparent;border:1px solid var(--line);border-radius:7px}
      .at16 .at48 textarea{resize:vertical;min-height:72px;white-space:pre-wrap}
      .at16 .at48 input[type=checkbox]{accent-color:var(--sea);margin-inline-end:6px}
      .at16 .at48 .at48-check{display:flex;align-items:center;cursor:pointer}
      .at16 .at48 .at48-active{font-size:12px;color:var(--sea);font-weight:600}
      .at16 .at48 summary{cursor:pointer;color:var(--sea);font-size:12px}
      .at16 .at48 .at48-text{white-space:pre-wrap;max-height:180px;overflow:auto}
      .at16 .at48 .at48-detail{display:block;text-align:start;padding:2px 0;color:var(--sea);white-space:normal}
      .at16 .at48 .at48-actions{gap:3px}
    `
    function AutomationPanel({session,bindingId,team,changed,inspect,group}){
      const [data,show]=useState(null),[busy,wait]=useState(false),[error,report]=useState('')
      const [draft,edit]=useState(null),[ask,confirm]=useState(null),[notice,tell]=useState('')
      const live=useRef(false),lock=useRef(false),seq=useRef(0),last=useRef('')
      const route={session,bindingId,team}
      const load=async(op='list',values={},quiet=false)=>{
        if(lock.current||quiet&&document.hidden)return
        const current=++seq.current
        if(!quiet){lock.current=true;wait(true);report('');tell('')}
        try{
          const result=await api('groupAutomation',{...route,op,...values})
          if(!live.current||seq.current!==current)return
          if(result.session!==session||result.team!==team||result.bindingId!==bindingId||!Array.isArray(result.rules))
            throw Error('请重新打开原团队会话。')
          const progress=JSON.stringify(result.rules.map(r=>r.history.map(l=>l.jobs.map(j=>[j.run,j.status,j.reply]))))
          if(op==='list'&&last.current&&last.current!==progress)changed?.()
          last.current=progress
          show(result)
          if(op!=='list'){
            edit(null);confirm(null);changed?.()
            if(op==='edit'||op==='create')tell('已保存并停用。确认要求和成员后可启用。')
            if(op==='delete')tell('已删除规则和运行记录。原群交付已保留。')
          }
        }catch(e){
          if(live.current&&seq.current===current){
            report(e.message||'请刷新后核对自动化状态。')
            if(op==='list')show(null)
          }
        }finally{
          if(!quiet){lock.current=false;if(live.current&&seq.current===current)wait(false)}
        }
      }
      useEffect(()=>{
        live.current=true;load()
        return ()=>{live.current=false;seq.current++}
      },[])
      const watching=!ask&&!draft&&data?.rules.some(r=>r.enabled||r.history.some(l=>l.jobs.some(j=>currentRun(j.status))))
      useEffect(()=>{
        if(!watching)return
        const timer=setInterval(()=>load('list',{},true),15000)
        return ()=>clearInterval(timer)
      },[watching])
      const when=ts=>new Date(ts).toLocaleString('zh-CN',{timeZone:data.zone,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
      const cadence=r=>r.cadence==='interval'?'每 '+r.minutes+' 分钟':(r.cadence==='daily'?'每天 ':'周一至周五 ')+r.time
      const begin=r=>{
        tell('');report('');confirm(null)
        edit({scope:data.scope,id:r?.id,revision:r?.revision,title:r?.title||'',text:r?.text||'',
          members:r&&!r.needsReview?r.targets.map(a=>a.id):[],cadence:r?.cadence||'daily',time:r?.time||'09:00',minutes:r?.minutes||60})
      }
      const change=patch=>edit({...draft,...patch})
      const editor=()=>box('at48-form',
        h('strong',null,draft.id?'编辑自动化':'新建自动化'),
        h('label',null,'规则名称',input(draft.title,title=>change({title}),'如「晨间简报」')),
        h('label',null,'执行要求',input(draft.text,text=>change({text}),'汇总本群昨天的交付，标出未解决的问题和今天的优先事项。',4000,true)),
        h('div',null,'执行成员 · 可并行选择 1–3 人',
          ...data.members.map(a=>h('div',{key:a.id,className:'at48-check'},check(a.name+' · '+a.model,draft.members.includes(a.id),
            on=>change({members:on?[...draft.members,a.id]:draft.members.filter(id=>id!==a.id)}),
            !draft.members.includes(a.id)&&draft.members.length>=3)))),
        h('label',null,'执行频率',opts([['daily','每天'],['weekdays','周一至周五'],['interval','固定间隔']],draft.cadence,
          cadence=>change({cadence}),'执行频率')),
        draft.cadence==='interval'?h('label',null,'执行间隔',opts(data.intervals.map(n=>[n,n+' 分钟']),draft.minutes,
          n=>change({minutes:Number(n)}),'执行间隔')):
          h('label',null,'执行时间 · '+data.zone,h('input',{type:'time',value:draft.time,onChange:e=>change({time:e.target.value})})),
        h('small',null,'保存后保持停用。启用后仅在此会话执行。'),
        box('at16-row',btn('取消',()=>edit(null),'',busy),btn('保存规则',()=>load(draft.id?'edit':'create',draft),'at48-main',
          busy||!draft.title.trim()||!draft.text.trim()||!draft.members.length||draft.cadence!=='interval'&&!draft.time)))
      const replies=new Map(group.filter(m=>m.kind==='reply'&&!m.deleted).map(m=>[m.key,m]))
      const delivery=(j,n)=>{
        if(!j.run)return h('div',{key:n},j.label)
        const reply=j.reply&&replies.get(j.reply)
        const visible=reply&&reply.run===j.run&&reply.thread===j.thread
        return h('div',{key:j.run},
          visible?h('details',null,h('summary',null,j.name+' · 查看交付'),
            box('at48-text',reply.text),btn('查看任务进度 ›',()=>inspect(j),'at48-detail',busy)):
            btn(j.name+' · '+j.label+' ›',()=>inspect(j),'at48-detail',busy),
          (j.status==='blocked'||j.status==='interrupted')&&h('small',null,j.detail,' ',j.advice))
      }
      const entry=(log,i)=>h('div',{key:i,className:'at48-log'},
        h('small',null,when(log.created),' · ',log.planned?'定时':'手动',log.state==='started'?'':log.state==='skipped'?' · 已跳过':' · 未启动'),
        log.reason&&h('div',{className:log.state==='failed'?'at16-error':''},log.reason),
        ...log.jobs.map(delivery))
      const rule=r=>{
        const {id,revision}=r,values={id,revision,scope:data.scope}
        const question=ask?.id===id
        const actions={enable:'启用',run:'立即运行',delete:'删除'}
        const askFor=op=>{tell('');confirm({...values,op})}
        const members=r.targets.map(a=>a.name).join('、')
        return h('section',{key:id,className:'at48-rule'},
          box('at16-row',h('strong',{className:'at16-fill'},r.title),
            r.enabled?span('at48-active','已启用'):h('small',null,'已停用')),
          h('div',null,members,' · ',cadence(r)),
          r.enabled&&h('small',null,'下次执行 · '+when(r.next)),
          r.needsReview&&box('at16-error','成员、权限或时区已变化，请编辑并重新确认。'),
          question?box('at16-note',
            ask.op==='delete'?'删除规则和这份运行记录？已提交的任务和原群交付会保留。':
              '确认'+actions[ask.op]+'？'+members+' 将使用各自的模型在本会话执行，可能产生费用。'+(ask.op==='run'?'手动运行不会启用规则。':''),
            ask.op!=='delete'&&box('at48-text',r.text),
            box('at16-row',btn('取消',()=>confirm(null),'',busy),
              btn('确认'+actions[ask.op],()=>load(ask.op,{...ask,confirmed:true}),ask.op==='delete'?'at48-danger':'at48-main',busy))):
            h(React.Fragment,null,
              h('details',null,h('summary',null,'查看要求'),box('at48-text',r.text)),
              box('at16-row at48-actions',
                r.enabled?btn('停用',()=>load('disable',values),'at48-main',busy):btn('启用',()=>askFor('enable'),'at48-main',busy||r.needsReview),
                btn('立即运行',()=>askFor('run'),'',busy||r.needsReview),
                btn('编辑',()=>begin(r),'',busy),btn('删除',()=>askFor('delete'),'at48-danger',busy))),
          r.history.length?entry(r.history[0],0):h('small',null,'还没有运行记录。'),
          r.history.length>1&&h('details',null,h('summary',null,'更早记录 · '+(r.history.length-1)),...r.history.slice(1).map(entry)))
      }
      return h('section',{className:'at48','aria-label':'团队自动化'},
        box('at16-row',h('strong',{className:'at16-fill'},'团队自动化'),
          !draft&&!ask&&btn(busy?'加载中…':'刷新',()=>load(),'at16-refresh',busy),
          data&&!draft&&!ask&&btn('新建规则',()=>begin(),'at48-main',busy||!data.members.length||data.rules.length>=12)),
        error&&h('div',{className:'at16-error',role:'alert'},error),
        notice&&h('small',{role:'status'},notice),
        data&&h(React.Fragment,null,
          h('small',null,'按 DSH 主机时间执行 · '+data.zone,'。仅限本群授权的记录、附件和知识，交付文字，不外发。',data.approval?'本团队仍需审批。':''),
          !data.members.length&&h('small',null,'请先在团队中启用至少一名负责人以外的成员。'),
          draft?editor():data.rules.length?data.rules.map(rule):h('div',null,'还没有规则。可定时整理进展或检查遗漏。'),
          h('small',null,'需保持 DSH 运行。会话忙碌或延误超过 5 分钟时跳过。本轮失败、中断或被拒绝时停用。停用不终止已提交的分工。')))
    }
    function AttentionCenter({sources,open,native=false,changed,automation,workerAlerts=[],workerAction}){
      const [expanded,expand]=useState(false),[filter,choose]=useState(''),[tab,view]=useState('alerts')
      const [result,publish]=useState(null),[issue,report]=useState(''),[busy,wait]=useState(false)
      const [day,pickDay]=useState(0),[onlyUnread,unreadOnly]=useState(false)
      const mounted=useRef(false),seq=useRef(0),lock=useRef(false)
      const available=sources.filter(s=>s.session)
      const selected=available.filter(s=>native||!filter||s.session===filter)
      const signature=JSON.stringify(selected.map(s=>[s.session,s.bindingId]))
      const rows=signature===result?.key?result.rows:[]
      const known=selected.reduce((n,s)=>n+(s.unread||0),0)
      const unread=expanded&&rows.length?rows.reduce((n,s)=>n+s.unread,0):known
      const link=(s,extra={})=>({session:s.session,bindingId:s.bindingId,...extra})
      const load=async(quiet=false)=>{
        if(lock.current||!mounted.current||quiet&&document.hidden)return
        const task=++seq.current
        if(!quiet)wait(true)
        try{
          const results=await Promise.allSettled(selected.map(async s=>{
            const r=await api('attention',link(s))
            if(r.session!==s.session||!r.settings||!Array.isArray(r.alerts)||!Array.isArray(r.daily))throw Error('当前会话已改变，请重新打开。')
            return {...r,source:s}
          }))
          if(!mounted.current||task!==seq.current)return
          const problem=results.find(r=>r.status==='rejected')
          report(problem?.reason?.message||'')
          const fresh=results.filter(r=>r.status==='fulfilled').map(r=>r.value)
          publish({key:signature,rows:fresh})
          if(fresh.some(r=>(r.settings.interval?r.unread:0)!==(r.source.unread||0)))changed?.()
        }finally{if(mounted.current&&task===seq.current)wait(false)}
      }
      useEffect(()=>{
        mounted.current=true
        if(expanded)load()
        return ()=>{mounted.current=false;seq.current++}
      },[signature,expanded])
      // Refresh one open panel after the native count changes. Never start
      // background scans for a source where the user switched them off.
      const stamp=JSON.stringify(selected.map(s=>s.unread||0))
      const lastStamp=useRef(stamp)
      useEffect(()=>{
        if(lastStamp.current!==stamp&&expanded&&!busy)load(true)
        lastStamp.current=stamp
      },[stamp])
      const act=async(row,action,extra)=>{
        if(lock.current||busy)return
        const current=++seq.current
        lock.current=true;wait(true);report('')
        try{
          const r=await api(action,link(row.source,extra))
          if(!mounted.current||current!==seq.current)return
          if(action==='attentionOpen'){
            if(r.task?.sourceSession!==row.session||r.task?.bindingId!==row.source.bindingId||
               r.thread!==extra.thread||r.run!==extra.run)throw Error('任务已变化，请刷新。')
            changed?.()
            await open(r)
          }else{
            if(r.session!==row.session)throw Error('工作区已变更，请刷新。')
            changed?.()
            publish({key:signature,rows:rows.map(a=>a.session===row.session?{...r,source:a.source}:a)})
          }
        }catch(e){if(mounted.current&&current===seq.current)report(e.message)}
        finally{lock.current=false;if(mounted.current&&current===seq.current)wait(false)}
      }
      if(!available.length)return null
      const alerts=rows.flatMap(r=>r.alerts.map(a=>({...a,row:r}))).sort((a,b)=>Number(a.seen)-Number(b.seen)||
        Number(['done','code'].includes(a.kind))-Number(['done','code'].includes(b.kind))||b.since-a.since)
      const items=alerts.filter(a=>!onlyUnread||!a.seen)
      const count=name=>rows.reduce((sum,r)=>sum+(r.counts?.[name]||0),0)
      const option=(value,name)=>h('option',{key:value,value},name)
      const tabBtn=(id,label)=>h('button',{type:'button',className:'at16-'+id,'aria-pressed':tab===id,onClick:()=>view(id)},label)
      const line=(a,i)=>{
        const call=action=>act(a.row,action,{token:a.token,thread:a.thread,run:a.run})
        return h('div',{key:a.token,className:'at16-entry'+(a.seen?' at16-seen':''),'data-priority':['blocked','approval','stalled','stopped'].includes(a.kind)?'high':'normal'},
          box('at16-row',h('span',{className:'at16-kind'},a.label),h('small',{className:'at16-fill'},native?'':a.row.source.label),
            h('small',null,format(a.since)),a.seen?h('small',null,'已读'):btn('标为已读',()=>call('attentionRead'),'at16-ack',busy)),
          btn(a.title+' ›',()=>call('attentionOpen'),'at16-title',busy),h('small',null,a.suggestion))
      }
      const setup=r=>{
        const settings=r.settings
        const select=(name,label,choices)=>h('label',null,label,h('select',{'aria-label':label,value:settings[name],disabled:busy,
          onChange:e=>act(r,'watchSettings',{revision:settings.revision,interval:settings.interval,slow:settings.slow,[name]:Number(e.target.value)})},
          ...choices.map(n=>option(n,n?n+' 分钟':'关闭自动巡检'))))
        return h('div',{key:r.session,className:'at16-settings'},!native&&h('strong',null,r.source.label),
          select('interval','巡检间隔',[0,1,5,15,30]),select('slow','执行较久提醒',[1,5,10,15,30,60]),
          h('small',null,'仅检查本会话创建的任务。关闭后可手动刷新。上次检查 '+format(settings.checked)))
      }
      const daily=r=>{
        const d=r.daily[day]
        if(!d)return null
        const status={interrupted:'中断',rejected:'驳回',blocked:'受阻',done:'交付'}
        return h('section',{key:r.session,className:'at16-day'},
          !native&&h('strong',null,r.source.label),
          box('at16-row',h('strong',null,d.deliveries.length+' 次交付'),h('small',null,d.problems.length+' 次中断或异常')),
          ...[...d.deliveries,...d.problems].sort((a,b)=>b.created-a.created).map((a,i)=>h('div',{key:i},
            h('small',null,format(a.created).split(' ').at(-1)+' · '+status[a.status]+' · '),a.title,
            h('small',null,a.round>1?' · 第 '+a.round+' 轮':'',a.archived?' · 已归档':''))),
          !d.deliveries.length&&!d.problems.length&&h('small',null,'当日没有交付或异常记录。'))
      }
      return h('section',{className:'at16','aria-label':'待处理中心'},
        h('style',null,attentionStyle),
        h('button',{type:'button',className:'at16-head','aria-expanded':expanded,disabled:busy,
          onClick:()=>{expand(!expanded);report('')}},
          h('svg',{viewBox:'0 0 24 24','aria-hidden':true},h('path',{d:'M5 16v-6a7 7 0 0 1 14 0v6l2 2H3zM10 21h4'})),
          box('at16-fill','待处理中心'),unread>0&&h('span',{className:'at16-badge'},unread+' 未读'),
          workerAlerts.length>0&&h('span',{className:'at16-badge'},workerAlerts.length+' 项分工需关注'),
          h('small',null,expanded?'收起':automation?'提醒、日报与自动化':'提醒与日报'),
          native&&glyph(expanded?'down':'chev','at26-caret')),
        expanded&&box('at16-body',
          !native&&h('select',{'aria-label':'提醒来源',disabled:busy,value:filter,onChange:e=>{choose(e.target.value);report('')}},
            option('','全部工作区 · 团队会话'),...available.map(s=>option(s.session,s.label))),
          box('at16-row',box('at16-fill at16-tabs',tabBtn('alerts','提醒'),tabBtn('report','日报'),
            automation&&tabBtn('automation','自动化'),tabBtn('settings','巡检设置')),
            tab!=='automation'&&btn(busy?'检查中…':'刷新',()=>load(),'at16-refresh',busy)),
          tab==='automation'&&automation&&h(AutomationPanel,{key:signature,...automation,changed}),
          tab!=='automation'&&issue&&h('div',{className:'at16-error',role:'alert'},issue),
          !selected.length&&h('small',null,'请先选择有效的会话。'),
          rows.length>0&&tab!=='settings'&&tab!=='automation'&&box('at16-row',h('small',{className:'at16-fill'},
            '当前执行 '+count('active')+' · 排队 '+count('queued')+' · 暂停 '+count('paused')+' · 待审批 '+count('approval')),
            tab==='alerts'&&h('label',null,h('input',{type:'checkbox',checked:onlyUnread,onChange:e=>unreadOnly(e.target.checked)}),' 只看未读')),
          tab==='alerts'&&workerAlerts.length>0&&box('at16-list',...workerAlerts.map(p=>
            h('div',{className:'at16-item',key:p.run},
              btn(p.name+' · '+p.execution.monitor.title+' ›',()=>automation.inspect(p),'at16-title',busy),
              h('small',null,p.execution.monitor.detail),workerAction?.(p)))),
          rows.length>0&&tab==='alerts'&&box('at16-list',...items.map(line),!items.length&&!workerAlerts.length&&h('small',null,onlyUnread?'已全部阅读。':'当前没有待处理的提醒。')),
          rows.length>0&&tab==='report'&&h(React.Fragment,null,
            h('select',{'aria-label':'日报日期',value:day,onChange:e=>pickDay(Number(e.target.value))},
              ...rows[0].daily.map((d,i)=>option(i,d.day+(i===0?' · 今天':i===1?' · 昨天':'')))),
            box('at16-list',...rows.map(daily)),box('at16-note','下一步建议 · ',alerts.find(a=>!a.seen)?.suggestion||rows[0].next)),
          tab==='settings'&&box('at16-list',...rows.map(setup),
            h('small',null,'本机自动巡检不调用模型，不发送外部通知。'))))
    }
    function WorkspaceManager({profiles,renderFactorySlot,open,createTeam}){
      const [data,setData]=useState(null),[error,report]=useState(''),[busy,setBusy]=useState(false)
      const [mode,show]=useState(''),[picker,pick]=useState(false),[workspaceId,choose]=useState('')
      const [team,select]=useState(''),[ack,confirm]=useState(false)
      const [removing,askRemove]=useState(null),[notice,tell]=useState('')
      const anchor=useRef(null),epoch=useRef(0),alive=useRef(true),lock=useRef(false)
      const teams=profiles.filter(p=>p.kind==='team'),spaces=data?.workspaces||[]
      const bindings=(data?.bindings||[]).filter(b=>b.active)
      const profile=id=>profiles.find(p=>p.id===id)
      const missing=b=>b.teamMissing??!profile(b.team)
      const available=bindings.filter(b=>!missing(b))
      const entry=spaces.find(w=>w.id===workspaceId)
      const previous=bindings.find(b=>b.workspaceId===workspaceId)
      const target=profile(team)
      const switching=!!previous&&!!team&&previous.team!==team
      const load=async(chosen='')=>{
        const ticket=++epoch.current
        try{
          const next=await api('workspaceInfo')
          if(!alive.current||ticket!==epoch.current)return
          setData(next);report('');confirm(false)
          if(chosen){
            if(!next.workspaces?.some(w=>w.id===chosen))throw Error('DSH 工作区列表已变化，请刷新后重新选择。')
            choose(chosen);confirm(false)
            const bound=next.bindings?.find(b=>b.workspaceId===chosen&&b.active)
            if(bound)select(bound.team)
          }
        }catch(e){if(alive.current&&ticket===epoch.current)report(e.message)}
      }
      useEffect(()=>{
        alive.current=true;load()
        return ()=>{alive.current=false;epoch.current++}
      },[profiles])
      useEffect(()=>{
        if(mode||!bindings.length)return
        const timer=setInterval(()=>{if(!document.hidden&&!lock.current)load()},30000)
        return ()=>clearInterval(timer)
      },[mode,bindings.length])
      const start=(kind,wid='',id='')=>{
        report('');tell('');askRemove(null);show(kind);pick(kind==='new');confirm(false);choose(wid)
        select(id||teams[0]?.id&&teams.length===1&&teams[0].id||'')
        if(kind==='existing')load()
      }
      const run=async (fn,after)=>{
        if(lock.current)return
        lock.current=true;setBusy(true);report('');tell('');askRemove(null)
        try{
          const destination=await fn()
          if(!alive.current)return
          if(after)return await after(destination)
          const sid=destination?.sessionId||destination?.session
          if(!sid)throw Error('未能打开工作区会话，请刷新后重试。')
          fire('entered',{session:sid});open(sid)
        }catch(e){
          if(alive.current){await load();report(e.message)}
        }finally{lock.current=false;if(alive.current)setBusy(false)}
      }
      const go=(id,kind)=>run(()=>{
        const b=bindings.find(v=>v.workspaceId===id)
        if(!b)throw Error('工作区已变化，请重新选择。')
        return api('openWorkspace',{workspaceId:id,kind,team:b.team,revision:b.revision,bindingId:b.id})
      })
      const bind=()=>run(async()=>{
        if(!entry||!target||switching&&!ack)throw Error('请确认工作区和团队。')
        const result=await api('bindWorkspace',{workspaceId,team,...(previous?{revision:previous.revision}:{})})
        fire('profiles',{});return result
      })
      const unbind=b=>run(()=>api('unbindWorkspace',{
        workspaceId:b.workspaceId,bindingId:b.id,team:b.team,revision:b.revision,confirmed:true
      }),async result=>{
        if(!result.removed||result.bindingId!==b.id)throw Error('未能确认绑定已移除，请刷新工作区。')
        setData(current=>({...current,bindings:current.bindings.filter(v=>v.id!==b.id)}))
        tell('已移除团队绑定。可随时通过「绑定已有工作区」重新绑定。')
        fire('profiles',{})
        await load()
      })
      const canPick=typeof renderFactorySlot==='function'
      const pickerView=canPick&&renderFactorySlot('workspace.picker',{
        open:picker,anchorRef:anchor,selectedId:workspaceId||undefined,
        onPick:id=>{pick(false);show('new');choose('');load(id)},onClose:()=>pick(false)
      },{fallback:picker?box('at10-summary','当前 DSH 未加载目录选择器。可以绑定下方已有工作区，或先在 DSH 侧栏添加目录。'):null})
      return h('section',{className:'at10-manager','aria-label':'团队工作区'},
        h('style',null,workspaceStyle),
        box('at10-top',
          box('at-fill',h('h2',null,'团队工作区'),hint('同一个团队可用于不同目录。会话和任务按工作区分开。')),
          box('at10-buttons',
            h('button',{type:'button',ref:anchor,className:'primary at10-create',disabled:busy,onClick:()=>start('new')},'新建团队工作区'),
            btn('绑定已有工作区',()=>start('existing'),'border at10-bind',busy))),
        pickerView,
        mode&&box('at10-form',
          h('label',null,'DSH 工作区',opts([['','选择工作区'],...spaces.map(w=>[w.id,w.name+' · '+w.path])],workspaceId,id=>{
            choose(id);confirm(false);report('')
            const b=bindings.find(v=>v.workspaceId===id)
            if(b)select(b.team)
          },'选择工作区')),
          h('label',null,'固定团队',opts([['','选择团队'],...teams.map(t=>[t.id,t.name])],team,id=>{select(id);confirm(false)},'选择团队')),
          box('at10-note',
            entry?box('at10-path',glyph('folder'),entry.path):box('at10-path',canPick?'可从 DSH 选取目录或选择已登记的工作区。':'请先在 DSH 侧栏添加目录，再刷新工作区。'),
            target&&box('at10-path',glyph('team'),target.name+' · '+(profile(target.leader)?.name||'负责人')+' 负责 · '+target.members.length+' 人'),
            box('at10-path','沿用 DSH 与成员的工具权限。任务各自保存资料和产物，绑定不会授予额外写入权限。'),
            !teams.length&&btn('先新建团队',createTeam,'at10-quick'),
            canPick&&btn('从 DSH 选择或添加目录',()=>pick(true),'at10-quick')),
          switching&&h('label',{className:'at10-switch'},h('input',{type:'checkbox',checked:ack,onChange:e=>confirm(e.target.checked)}),
            '确认把此工作区从「'+(profile(previous.team)?.name||'原团队')+'」切换到「'+target?.name+'」。旧会话将保留。'),
          box('at10-confirmRow',btn('刷新工作区',()=>load(),'at10-quick',busy),
            box('at10-buttons',btn('取消',()=>{show('');pick(false);report('')},'border',busy),
              btn(previous&&!switching?'打开团队会话':switching?'确认切换团队':'确认绑定并打开',
                previous&&!switching?()=>go(workspaceId,'team'):bind,'primary at10-confirm',busy||!entry||!target||switching&&!ack)))),
        error&&h('div',{role:'alert',className:'at-error'},error),
        notice&&h('div',{role:'status',className:'at10-summary'},notice),
        !data&&!error&&box('at10-summary','正在读取工作区…'),
        !!available.length&&!mode&&h(AttentionCenter,{key:available.map(b=>[b.id,b.session].join('/')).join('|'),
          changed:()=>load(),sources:available.map(b=>{
            const label=(spaces.find(w=>w.id===b.workspaceId)?.name||'工作区')+' · '+b.name
            return {session:b.session,bindingId:b.id,label,unread:b.unread}
          }),
          open:async res=>{
            const session=res.sessionId||res.session||res.task.sourceSession
            fire('entered',{session})
            await open(session)
          }}),
        data&&!bindings.length&&!mode&&box('at10-summary','还没有绑定的工作区。选择目录和团队后即可打开团队会话。'),
        ...bindings.map(b=>{
          const w=spaces.find(v=>v.id===b.workspaceId),name=w?.name||b.name||'工作区',p=!missing(b)&&profile(b.team)
          const pending=missing(b)&&removing?.id===b.id&&removing.revision===b.revision
          return h('article',{key:b.id,className:'at10-bound'},
            box('at-fill',h('strong',null,name),tag(p?.name||'原团队',true),box('at10-path',glyph('folder'),b.workspace||w?.path),
              pending?h('div',{role:'alert',className:'at10-note'},'确认移除此目录的团队绑定？DSH 工作区、目录文件、消息渠道关联和历史记录都会保留。'):
                box('at10-path',p?'负责人 · '+(profile(p.leader)?.name||'已停用'):missing(b)?'原团队已删除，可更换团队或移除绑定。':'原团队不可用，请刷新工作区。')),
            pending?box('at10-buttons',
              btn('取消',()=>askRemove(null),'border at10-unbind-cancel',busy),
              btn('确认移除',()=>unbind(removing),'danger border at10-unbind-confirm',busy)):
              box('at10-buttons',
              btn('团队会话',()=>go(b.workspaceId,'team'),'border at10-group',busy||!p),
              p&&h(WorkspaceRepo,{binding:b,disabled:busy}),
              btn('更换团队',()=>start('existing',b.workspaceId,p?.id),'at10-quick',busy),
              missing(b)&&btn('移除绑定',()=>{show('');pick(false);report('');tell('');askRemove(b)},'danger at10-unbind',busy)))
        }))
    }
    const channelStyle=`
    .at47-page{--at47-ink:light-dark(#106958,#65dcc1);max-width:780px;margin:auto;padding:20px clamp(12px,3.6cqw,28px) 36px}
    .at47-page .at47-picker{display:flex;gap:8px;flex-wrap:wrap}
    .at47-picker button.at47-type{display:inline-flex;align-items:center;gap:7px;padding:7px 12px;border:1px solid var(--line);font-weight:550;max-width:100%;white-space:normal;overflow-wrap:anywhere}
    .at47-picker .at47-type[aria-pressed=true]{color:var(--at47-ink);border-color:currentColor;background:var(--pale)}
    .at47-dot{width:7px;height:7px;border-radius:50%;background:currentColor;opacity:.32}
    .at47-dot.ok{background:var(--at47-ink);opacity:1}
    .at47-page .at47-summary{border-block:1px solid var(--line);padding:15px 0;margin-top:4px}
    .at47-page .at47-title{font-size:16px;font-weight:600;overflow-wrap:anywhere}
    .at47-page .at47-status{color:var(--at47-ink);background:var(--pale);padding:3px 9px;border-radius:7px;font-size:13px}
    .at47-page .at47-target{background:var(--wash);padding:15px 16px;border-radius:12px;overflow-wrap:anywhere}
    .at47-page .at47-target .at-sub{margin-top:4px;font-family:ui-monospace,monospace}
    .at47-page .at47-options{max-height:238px;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:3px}
    .at47-options button.at47-item{width:100%;text-align:left;display:flex;align-items:center;gap:10px;white-space:normal;padding:8px 10px}
    .at47-options button[aria-pressed=true]{color:var(--at47-ink);background:var(--pale)}
    .at47-options .at47-item>svg{width:18px;height:18px;flex:0 0 18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
    .at47-page .at47-note{font-size:13px;color:var(--muted);overflow-wrap:anywhere}
    .at47-page .at47-note a{color:var(--at47-ink)}
    .at47-page .at47-guide{background:var(--wash);border-radius:12px;padding:14px 16px}
    .at47-guide a{color:var(--at47-ink);text-underline-offset:3px}
    .at47-guide textarea{width:100%;font:13px/1.6 ui-monospace,monospace;resize:vertical;white-space:pre-wrap}
    .at47-page button.at47-help{color:var(--at47-ink)}
    .at47-page .at47-check{color:var(--at47-ink);font-size:13px}
    @container(max-width:420px){.at47-page .at-box{padding:13px}.at47-page .at47-target{padding:12px}.at47-page .at47-picker{gap:6px}}
    `
    function ChannelIcon({size=18}){
      return h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
        h('path',{d:'M19 11V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h1v4l4-4h2M7 8h8M7 12h4'}),
        h('path',{d:'M15 15h6l-2-2m2 6h-6l2 2'}))
    }
    function ChannelGuide(){
      const [guide,setGuide]=useState(''),[error,fail]=useState(''),[copied,mark]=useState(false)
      const area=useRef(null)
      useEffect(()=>{
        const ctrl=new AbortController()
        api('channelGuide',{},ctrl.signal).then(({text})=>{
          if(!text)throw Error('未找到接入指南')
          if(!ctrl.signal.aborted)setGuide(text)
        }).catch(()=>{if(!ctrl.signal.aborted)fail('无法读取接入指南，请检查插件内的 CHANNEL_ADAPTER.md。')})
        return ()=>ctrl.abort()
      },[])
      const copy=async()=>{
        try{await navigator.clipboard.writeText(guide);fail('');mark(true)}
        catch{
          mark(false);area.current?.focus();area.current?.select()
          fail('请用 Ctrl+C 或 ⌘C 复制已选中的指南。')
        }
      }
      return box('at47-guide at-stack',
        h('strong',null,'接入其他消息渠道'),
        box('at47-note','把指南交给开发智能体，并告诉它要接入的平台和网关项目位置。指南不含本机账号、密钥或会话记录。'),
        guide&&row(btn(copied?'已复制指南':'复制给智能体',copy,'primary'),
          h('a',{href:'data:text/markdown;charset=utf-8,'+encodeURIComponent(guide),download:'CHANNEL_ADAPTER.md'},'下载 Markdown')),
        error&&h('div',{role:'alert',className:'at47-note'},error),
        guide?h('textarea',{ref:area,'aria-label':'渠道接入指南',value:guide,readOnly:true,rows:8,spellCheck:false}):!error&&hint('读取指南中…'))
    }
    function QQInbound({source}){
      const [last,record]=useState(source.inbound),[error,fail]=useState('')
      useEffect(()=>{
        const ctrl=new AbortController()
        let timer
        record(source.inbound);fail('')
        async function verify(){
          if(ctrl.signal.aborted)return
          if(!document.hidden){
            try{
              const {inbound}=await api('qqRouteStatus',{peer:source.peer,session:source.session},ctrl.signal)
              if(ctrl.signal.aborted)return
              record(inbound);fail('')
              if(inbound?.matched)return
            }catch(e){if(ctrl.signal.aborted)return;fail(e.message)}
          }
          timer=setTimeout(verify,5000)
        }
        if(!source.inbound?.matched)timer=setTimeout(verify,3000)
        return ()=>{clearTimeout(timer);ctrl.abort()}
      },[source])
      if(error)return hint(error)
      if(!last)return hint('等待 QQ 来信验证。请从该来源发一条普通消息，群聊需 @机器人。')
      return last.matched?box('at47-check','已核对 QQ 来信的目标会话 · ',new Date(last.at).toLocaleTimeString()):
        h('div',{className:'at-error',role:'alert'},'最近一次 QQ 来信未能打开目标会话。请重新扫描并核对绑定。')
    }
    function ChannelSessions(){
      const [guide,showGuide]=useState(false)
      const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(true)
      const [type,setType]=useState(''),[peer,setPeer]=useState(''),[query,setQuery]=useState(''),[pick,setPick]=useState('')
      const [confirm,setConfirm]=useState(false),[notice,tell]=useState(''),[edit,setEdit]=useState(false)
      const request=useRef(null)
      const clear=()=>{setQuery('');setPick('');setConfirm(false);setEdit(false)}
      const reload=async change=>{
        request.current?.abort()
        const ctrl=request.current=new AbortController()
        setBusy(true);setError('');tell('')
        try{
          if(change){
            const saved=await api('switchChannelSession',change,ctrl.signal)
            if(ctrl.signal.aborted)return
            if(saved.session!==change.session)throw Error('未能确认目标，请重新扫描。')
          }
          const result=await api('channelSessions',{},ctrl.signal)
          if(ctrl.signal.aborted)return
          const current=result.channels.find(c=>c.type===type)||result.channels[0]
          const options=result.sources.filter(s=>s.type===current?.type)
          setData(result);clear();setType(current?.type||'')
          setPeer(options.find(s=>s.peer===peer)?.peer||options[0]?.peer||'')
          if(change){
            if(options.some(s=>s.peer===peer&&s.session===change.session))tell(type==='qq'?'已切换当前 QQ 来源的主会话。':'已切换。后续消息将进入下方主会话。')
            else setError('未能核实最新关联，请重新扫描。')
          }
        }catch(e){if(!ctrl.signal.aborted){setError(e.message);setData(null);clear()}}
        finally{if(!ctrl.signal.aborted)setBusy(false)}
      }
      useEffect(()=>{reload();return ()=>request.current?.abort()},[])
      const platform=data?.channels.find(c=>c.type===type)
      const sources=data?.sources.filter(s=>s.type===type)||[]
      const source=sources.find(s=>s.peer===peer)
      const now=source&&data.sessions.find(s=>s.id===source.session)
      const show=s=>(s.team&&!s.title.startsWith('团队')?'团队 · ':'')+s.title
      const eligible=data?.sessions.filter(s=>!s.occupied&&!s.busy)||[]
      const available=eligible.filter(s=>(show(s)+' '+s.workspace+' '+s.id).toLowerCase().includes(query.trim().toLowerCase()))
      const next=available.find(s=>s.id===pick)
      const choose=id=>{setPick(id);setConfirm(false)}
      const scan=()=>reload()
      const select=c=>{
        if(busy||type===c.type)return
        setType(c.type);setPeer(data.sources.find(s=>s.type===c.type)?.peer||'');clear();tell('');setError('')
      }
      const switchable=source?.writable&&!source.busy&&!busy
      const session=(s,id)=>box('at-fill',h('strong',null,s?show(s):id?'未列出的会话':'尚未关联'),
        s&&box('at47-note',s.workspace),id&&hint(id))
      const info=platform&&(platform.failed?'扫描异常':!platform.gateways?'已发现插件':!platform.connected?'未连接':
        !sources.length?'等待首条消息':sources.some(s=>s.writable)?'可配置':'仅查看')
      return box('at-home notranslate',h('style',null,style+channelStyle),
        box('at-stack at47-page',
          line(h('h2',null,'消息渠道'),row(h('button',{type:'button',className:'at47-help','aria-expanded':guide,
            onClick:()=>showGuide(!guide)},guide?'收起指南':'接入指南'),btn(busy?'正在读取…':'重新扫描',scan,'border',busy))),
          guide&&h(ChannelGuide),
          h('p',null,'将外部消息接入 DSH 主会话，共用对话历史。选择团队会话后，由负责人接收消息。'),
          error&&h('div',{className:'at-error',role:'alert'},error),
          notice&&h('div',{role:'status',className:'at47-status'},notice),
          data?.incomplete&&box('at-error','部分渠道无法读取。请检查接入插件后重新扫描，期间暂停切换。'),
          data&&!platform&&box('at-box at-stack',h('strong',null,'未发现消息渠道'),hint('请先在 DSH Web 中安装并配置消息插件，再重新扫描。')),
          platform&&h(React.Fragment,null,
            h('div',{className:'at47-picker',role:'group','aria-label':'渠道类型'},...data.channels.map(c=>
              h('button',{key:c.type,type:'button',className:'at47-type',disabled:busy,'aria-pressed':type===c.type,onClick:()=>select(c)},
                h('span',{className:'at47-dot'+(c.connected&&!c.failed?' ok':'')}),c.label))),
            box('at-stack at47-summary',line(h('span',{className:'at47-title'},platform.label,' · ',sources.length,' 个来源'),
              box('at47-note',info)),
              !platform.gateways?hint('已安装对应插件，尚未提供会话接口。请启用兼容的消息网关或适配器后重新扫描。'):
                !platform.connected?hint('请在对应插件中完成账号连接，再重新扫描。'):
                !source&&hint('请从该渠道给机器人发一条消息，再重新扫描以获取来源。'),
              source&&field('消息来源',opts(sources.map(s=>[s.peer,s.label]),peer,v=>{if(!busy){setPeer(v);clear();tell('')}},'消息来源')),
              source&&box('at-stack at47-target',line(h('strong',null,'当前主会话'),
                box('at47-status',source.busy?'处理中':source.session?'已关联':'未关联')),
                session(now,source.session),
                type==='qq'&&source.session&&h(QQInbound,{key:source.peer+source.session,source}),
                !edit&&row(btn(source.session?'切换主会话':'关联主会话',()=>setEdit(true),'border',!switchable),
                  source.busy?hint('等待当前工作完成后重新扫描。'):!source.writable&&hint('当前来源未开放切换。')))),
            source&&edit&&box('at-stack at-box',
              line(h('h3',null,'选择主会话'),btn('取消',clear,'',busy)),
              input(query,v=>{setQuery(v);choose(eligible.find(s=>s.id===v.trim())?.id||'')},'搜索标题、工作区或完整会话 ID',160),
              available.length?h('div',{className:'at47-options',role:'group','aria-label':'目标主会话'},...available.map(s=>
                h('button',{key:s.id,className:'at47-item',type:'button',disabled:busy,'aria-pressed':s.id===pick,onClick:()=>choose(s.id)},
                  box('at-fill',show(s),hint(s.workspace+' · '+s.id.slice(-8))),s.id===pick&&glyph('check')))):
                hint('没有匹配的空闲主会话。正在执行、已关联或已归档的会话不会列出。'),
              next&&box('at47-target',session(next,next.id)),
              hint('只切换后续消息。原记录和定时任务保留，消息回传沿用对应插件的设置。'),
              source.group&&check('确认群成员可以使用此会话，并看到基于会话历史和资料的回复。',confirm,setConfirm,busy),
              row(btn(source.session?'确认切换':'确认关联',()=>reload({type,peer,previous:source.session,session:pick,confirmGroup:confirm}),
                'primary',!switchable||!next||source.group&&!confirm)))),
          box('at47-note','扫描当前 DSH Web 的接入插件与运行中的网关。添加微信、飞书等插件后可重新扫描，切换会话需要插件提供相应接口。')))
    }
    const agentExamples=[
      ['代码审查','帮我创建一个代码审查助手，专注发现可能影响上线的缺陷，按严重程度列出证据和修复建议。'],
      ['产品设计','我想要一个产品经理，帮我把零散想法整理成开发团队能直接执行的需求。'],
      ['写作编辑','我需要一位中文编辑，保留我的语气，帮我修改文章并说明重要改动。']
    ]
    const draftSteps=step=>box('at54-steps',...['描述需求','确认细节','预览并保存'].map((s,i)=>
      h('span',{key:s,'aria-current':i===step?'step':undefined},s)))
    function AgentBuilder({models,value,update,preview,cancel}){
      const [error,report]=useState(''),[busy,wait]=useState(false)
      const pending=useRef(null),heading=useRef(null)
      const {requirement,modelKey,questions,choices,extra,previous}=value
      const asking=questions.length>0
      const model=models.find(m=>route(m)===modelKey)
      useEffect(()=>()=>pending.current?.abort(),[])
      useEffect(()=>{heading.current?.focus()},[asking])
      const change=patch=>{report('');update({...value,...patch})}
      const stop=()=>{
        pending.current?.abort()
        pending.current=null;wait(false)
      }
      const pick=(i,fields)=>change({choices:choices.map((c,j)=>j===i?{...c,...fields}:c)})
      const answers=questions.map(({question,options},i)=>{
        const choice=choices[i]
        return {question,answer:choice.index===-1?choice.custom.trim():options[choice.index]||''}
      })
      const ready=!!model&&!!requirement.trim()&&answers.every(a=>a.answer)
      const manual=()=>{
        const role=[requirement.trim(),...answers.map(a=>a.question+'\n'+a.answer),extra.trim()].filter(Boolean).join('\n\n')
        preview({...value,previous:null,manual:true,needsImages:false,advice:''},
          {kind:'agent',name:'',role,provider:model.provider,model:model.model,enabled:true,policy:'none',allowDelegate:false,channel:'web'})
      }
      async function generate(){
        if(!ready||pending.current)return
        const task=pending.current=new AbortController()
        wait(true);report('')
        try{
          const result=await api('generateAgent',{requirement,provider:model.provider,model:model.model,answers,supplement:extra},task.signal)
          if(task.signal.aborted)return
          if(!asking&&result.questions?.length){
            change({questions:result.questions,choices:result.questions.map(()=>({index:null,custom:''}))})
          }else if(result.profile?.name&&result.profile.role){
            preview({...value,previous:null,manual:false,advice:result.advice,needsImages:result.needsImages},result.profile)
          }else throw Error('未收到智能体草稿，请确认前端和服务版本一致。')
        }catch(e){
          if(!task.signal.aborted)report(e.message||'生成失败，请稍后重试。')
        }finally{
          if(pending.current===task){pending.current=null;wait(false)}
        }
      }
      const editRequest=()=>change({questions:[],choices:[]})
      const option=(i,label,index)=>h('label',{key:index,className:'at54-choice'},
        h('input',{type:'radio',name:'answer-'+i,value:index,checked:choices[i].index===index,
          disabled:busy,onChange:()=>pick(i,{index})}),h('span',{className:'at-fill'},label),index===0&&tag('推荐',true))
      return h('section',{className:'at-form at54-form','aria-label':'AI 创建智能体'},
        line(h('h1',{tabIndex:-1,ref:heading},asking?'确认工作要求':'AI 创建智能体'),
          btn('取消',()=>{stop();cancel()},'border')),
        draftSteps(asking?1:0),
        asking?h(React.Fragment,null,
          box('at54-summary',line(h('strong',null,'你的需求'),btn('修改需求',editRequest,'',busy)),h('p',null,requirement)),
          line(h('strong',null,'有 '+questions.length+' 个问题需要确认'),btn('全部采用推荐',()=>change({
            choices:choices.map(c=>({...c,index:0}))}),'at-green',busy)),
          questions.map(({question,options},i)=>h('fieldset',{key:i,className:'at54-question',disabled:busy},
            h('legend',null,(i+1)+'. '+question),
            ...options.map((s,j)=>option(i,s,j)),option(i,'自己填写',-1),
            choices[i].index===-1&&h('textarea',{'aria-label':'第 '+(i+1)+' 题自定义回答',rows:2,autoFocus:true,
              maxLength:1000,placeholder:'写下你希望它怎么做',value:choices[i].custom,onChange:e=>pick(i,{custom:e.target.value})}))),
          field('补充要求（可选）',h('textarea',{value:extra,rows:3,maxLength:2000,disabled:busy,
            placeholder:'还可以补充示例、语气、限制或交付格式',onChange:e=>change({extra:e.target.value})}))):
          box('at-stack',
            field('你希望智能体做什么？',h('textarea',{className:'at54-request',rows:6,maxLength:4000,value:requirement,
              disabled:busy,placeholder:'例如，做一个能读设计文档和源码的测试工程师，帮我找出遗漏的测试场景。',
              onChange:e=>change({requirement:e.target.value})})),
            line(requirement.trim()?hint('可以描述工作目标、限制和希望得到的结果。'):row(hint('试试这些示例'),...agentExamples.map(([name,prompt])=>
              btn(name,()=>change({requirement:prompt}),'border',busy))),hint(requirement.length+' / 4000')),
            extra&&field('补充要求',h('textarea',{value:extra,maxLength:2000,disabled:busy,onChange:e=>change({extra:e.target.value})})),
            hint('如果需求明确，将直接生成草稿。需要确认时会给出推荐答案，也可以自己填写。')),
        field('生成模型',h('select',{'aria-label':'生成模型',disabled:busy||!models.length,value:modelKey,onChange:e=>change({modelKey:e.target.value})},
          h('option',{value:''},models.length?'选择 DSH 模型':'暂无可用模型'),
          ...models.map(m=>h('option',{key:route(m),value:route(m)},m.providerName+' / '+m.name+(m.image?' · 支持图片':''))))),
        hint(models.length?'需求和回答将发给所选模型。它也是新智能体的初始模型，保存前可以更换。':'请在 DSH 设置里启用模型后重新打开此页。'),
        error&&h('div',{role:'alert',className:'at-error at-stack'},error,
          ready&&row(btn('用已有要求手动填写',manual,'border',busy))),
        busy?h('div',{role:'status',className:'at-row at-between'},
          h('span',null,asking?'正在整理工作要求并生成草稿…':'正在分析需求…'),btn('停止生成',stop,'border')):
        line(previous?btn('返回原草稿',()=>preview(previous.state,previous.draft),'border'):
          hint(asking?'每题选择一项或填写自己的答案。':'预览后由你决定是否保存。'),
          btn(asking?'生成智能体草稿':'分析需求',generate,'primary',!ready)))
    }
    const reviewKinds={leader:'负责人直答',mention:'点名成员',dispatch:'负责人委派',plan:'多步计划',unknown:'其他'}
    const reviewStates={approval:'待审批',paused:'等待继续',running:'执行中',attention:'需核对',summaryFailed:'汇总失败',
      summary:'等待汇总',done:'已完成',stopped:'已停止',unknown:'未确认'}
    const reviewTime=n=>Number.isFinite(n)?elapsed(n):'未知'
    const reviewTokens=n=>Number.isFinite(n)?(n>0&&n<100?'<0.01':Number((n/10000).toFixed(2)))+' 万 Token':'未上报'
    const reviewFee=n=>Number.isFinite(n)?'¥'+n.toFixed(5):'未知'
    const repeatHint60=h=>h&&[h.reads?'同一请求重复读取相同版本及范围 '+h.reads+' 次':'',
      h.dispatches?'同一成员收到相同任务文本 '+h.dispatches+' 次重复委派':'',
      '建议核对是否需要再次读取或独立复核。'].filter(Boolean).join(' · ')
    const reviewTotals=r=>[r.mainTokens!=null?'负责人 '+reviewTokens(r.mainTokens):null,
      r.workers?'成员 '+reviewTokens(r.workerTokens):null,r.summaryTokens!=null?'汇总 '+reviewTokens(r.summaryTokens):null,
      r.usage&&'输入 '+reviewTokens(r.usage.input)+'（含缓存读取 '+reviewTokens(r.usage.cacheRead)+'）',
      r.usage&&'输出 '+reviewTokens(r.usage.output),
      '重试 '+r.retries+' 次','续跑 '+r.resumes+' 次','估算费用 '+reviewFee(r.fee)].filter(Boolean).join(' · ')
    function ProjectReview59({profiles}){
      const [open,toggle]=useState(false),[sessions,list]=useState([]),[selected,select]=useState('')
      const [result,show]=useState(null),[loading,load]=useState(false),[error,report]=useState('')
      const [preview,inspect]=useState(false),[details,detail]=useState(false),[rev,update]=useState(0)
      const current=sessions.find(s=>s.session===selected)
      useEffect(()=>{
        if(!open)return
        let active=true
        const ctrl=typeof AbortController==='undefined'?null:new AbortController()
        load(true);report('');show(null);inspect(false)
        const op=current?'read':'list'
        api('projectReview',{op,...current&&{session:current.session,workspaceId:current.workspaceId,
          team:current.team,bindingId:current.bindingId,details}},ctrl?.signal).then(r=>{
          if(!active)return
          if(current){
            const ua=globalThis.navigator?.userAgent||''
            const browser=['Edg','Chrome','Firefox','Version'].map(k=>ua.match(new RegExp(k+'/([0-9.]{1,40})'))).find(Boolean)
            show({...r,preview:{...r.preview,browser:browser?.[0]||'未知'}})
          }
          else list(r.sessions)
        }).catch(e=>{if(active)report(e.message||'复盘暂时不可用')}).finally(()=>{if(active)load(false)})
        return ()=>{active=false;ctrl?.abort()}
      },[open,current,details,rev])
      const reset=()=>{show(null);inspect(false);report('');detail(false)}
      const json=preview&&result?JSON.stringify(result.preview,null,2):''
      function save(){
        if(!json)return
        const url=URL.createObjectURL(new Blob([json],{type:'application/json'}))
        const a=document.createElement('a')
        a.href=url;a.download='AgentTeams-review-'+Date.now()+'.json';a.click()
        setTimeout(()=>URL.revokeObjectURL(url),30000)
      }
      const label=s=>[s.workspace,profiles.find(p=>p.id===s.team)?.name,format(s.created),s.session.slice(-6)].filter(Boolean).join(' · ')
      return h('section',{className:'at-box at-stack at59-review','aria-label':'项目复盘'},
        line(h('h2',null,'项目复盘'),h('button',{type:'button',className:'border at59-open','aria-expanded':open,
          onClick:()=>{reset();select('');list([]);toggle(!open)}},open?'收起':'选择团队会话')),
        !open&&hint('按原始需求查看交付耗时、重试和用量。仅在本机读取，导出前可预览。'),
        open&&h(React.Fragment,null,
          field('工作区 · 团队会话',opts([['','选择要复盘的会话'],...sessions.map(s=>[s.session,label(s)])],selected,
            id=>{reset();select(id)},'选择要复盘的会话')),
          line(hint('按实际委派和回执关联。历史分支只统计新请求，重试用量已包含在各项中。'),
            btn('刷新',()=>{show(null);inspect(false);update(n=>n+1)},'border',loading)),
          loading&&h('div',{role:'status'},'正在核对本机会话记录…'),
          error&&h('div',{className:'at-error',role:'alert'},error),
          !loading&&!error&&!sessions.length&&hint('暂无可复盘的团队会话。'),
          result&&box('at-stack',
            line(h('strong',null,result.rows.length+' 项需求'),hint('未归属 · '+result.preview.orphanCalls+' 次模型请求，'+result.preview.orphanRuns+' 项分工')),
            ...result.preview.groups.map(g=>h('div',{className:'at-item',key:g.kind},
              line(h('strong',null,reviewKinds[g.kind]+' · '+g.count+' 项'),tag(reviewTokens(g.tokens)+(g.incomplete?' · 不完整':''))),
              hint('已完成 '+g.states.done+' 项 · 中位耗时 '+reviewTime(g.medianMs)+'（'+g.finishedSamples+' 项可计时） · 验收通过 '+g.passed+' 项 · 未通过 '+g.failed+' 项'),
              hint('重试 '+g.retries+' 次 · 续跑 '+g.resumes+' 次 · 已恢复 '+g.recovered+' 项分工 · 当前告警 '+g.alerts+' 项'),
              (g.repeatReads>0||g.repeatDispatches>0)&&hint('可核对 · 重复读取 '+g.repeatReads+' 次 · 同文委派 '+g.repeatDispatches+' 次'),
              hint('每项合格交付成本 '+reviewFee(g.costPerPass)+' · '+g.unpriced+' 项费用未知'))),
            hint('只统计明确的验收结论。缺少价格、漏报或无法归属时不推算单价。未关联的外部验收和人工耗时不计。'),
            ...result.rows.map(r=>h('details',{key:r.key,className:'at-item'},
              h('summary',null,reviewStates[r.state]+' · '+r.title),
              hint([reviewKinds[r.kind],format(r.start),reviewTokens(r.tokens)+(r.partial?'（不完整）':'')].join(' · ')),
              hint('首次结果 '+reviewTime(r.firstMs)+' · 总耗时 '+reviewTime(r.elapsedMs)),
              r.workers>0&&hint('成员交付 '+reviewTime(r.workerMs)+' · 交付至汇总 '+reviewTime(r.summaryMs)),
              hint(reviewTotals(r)),r.hints&&hint(repeatHint60(r.hints)),hint('验收 · '+({passed:'已通过',failed:'未通过',unknown:'无明确结论'}[r.verdict])))),
            result.rows.length>0&&line(check('附带匿名逐项数据',details,v=>{inspect(false);show(null);detail(v)}),
              btn(preview?'关闭预览':'预览脱敏报告',()=>inspect(!preview),'border at59-preview')),
            preview&&box('at-stack',hint('下方是将要保存的完整 JSON。仅下载到本机，不会上传。'),
              h('pre',{className:'at59-json',tabIndex:0},json),btn('下载脱敏报告',save,'primary at59-save')))))
    }
    function Panel({open,openWorkspace,enterNative,renderFactorySlot,initialView,routeSession,initialProject,initialTeam,close}) {
      const [data,setData]=useState({profiles:[],models:[],threads:[],peers:[]})
      const [view,setView]=useState(initialView||'agent'),[draft,setDraft]=useState(null),[chat,setChat]=useState(null)
      const [builder,setBuilder]=useState(null)
      const draftTitle=useRef(null)
      useEffect(()=>{
        const title=draftTitle.current
        if(title){
          title.focus({preventScroll:true})
          title.closest('.at-home').scrollTop=0
        }
      },[!!builder&&!!draft])
      const [handoffs,setHandoffs]=useState([])
      const [error,setError]=useState(''),[busy,setBusy]=useState(false),[ready,setReady]=useState(false)
      const [text,setText]=useState(''),[image,setImage]=useState(null)
      const [query,setQuery]=useState(''),[confirm,setConfirm]=useState(false)
      const bottom=useRef(null),files=useRef(null),docs=useRef(null)
      const [file,setFile]=useState(null)
      const [note,setNote]=useState(null),[rate,setRate]=useState({})
      const [extra,setExtra]=useState(''),[feedback,setFeedback]=useState(''),[focus,setFocus]=useState('all'),[qqText,setQqText]=useState('')
      const [qqFile,setQqFile]=useState(''),[peer,setPeer]=useState(''),[preview,setPreview]=useState(null)
      const pendingDirect=useRef(null),revision=useRef(0)
      const {profiles,threads,models}=data
      const find=id=>profiles.find(p=>p.id===id)
      const avatar=(a,size=40)=>a.kind==='team'?box('at-avatar group',h(Icon,{size:22})):face({...a,avatar:find(a.id)?.avatar},size)
      const agents=profiles.filter(p=>p.kind==='agent')
      const modelOf=a=>models.find(m=>route(m)===route(a))
      // A bound task can only be inspected or changed through its own DSH
      // session (or its verified source). Do not carry that route into legacy chats.
      const bound=!!routeSession&&chat?.id===initialProject
      const quick=bound&&!chat?.window,archived=bound&&!!chat?.window?.archived
      const detailOf=id=>api('detail',{id,...(routeSession&&id===initialProject?{session:routeSession}:{})})
      const windowParams=()=>bound?{session:routeSession,run:chat.run,windowRevision:chat.window?.windowRevision??chat.window?.revision}:{}
      const reload=async()=>{const list=await api('list');setData(list);setReady(true);return list}
      const action=async fn=>{
        if(busy)return
        revision.current++
        setBusy(true);setError('')
        try{await fn()}catch(e){setError(e.message)}finally{revision.current++;setBusy(false)}
      }
      useEffect(()=>{action(async()=>{
        if(initialTeam){
          setView('team')
          const list=await reload()
          const item=list.profiles.find(a=>a.kind==='team'&&a.id===initialTeam)
          if(!item)throw Error('未找到该团队。')
          edit(item);return
        }
        if(initialProject){
          setView('log')
          const d=await detailOf(initialProject)
          setChat(d)
        }
        await reload()
      })},[])
      useEffect(()=>{
        if(!currentRun(chat?.status)||busy)return
        let closed=false,timer
        const poll=async()=>{
          try{
            const token=revision.current,d=await detailOf(chat.id)
            if(closed||token!==revision.current)return
            setChat(d)
            if(!['running','approval','recovering'].includes(d.status)){await reload();return}
          } catch(e){if(!closed)setError(e.message)}
          if(!closed)timer=setTimeout(poll,1200)
        }
        timer=setTimeout(poll,650)
        return ()=>{closed=true;clearTimeout(timer)}
      },[chat?.id,chat?.status,busy])
      useEffect(()=>{if(chat?.messages?.length)bottom.current?.scrollIntoView({block:'nearest'})},[chat?.messages?.length,chat?.id])
      const reset=()=>{
        setBuilder(null)
        pendingDirect.current=null
        setHandoffs([])
        setNote(null);setExtra('');setFeedback('');setFocus('all');setText('');setImage(null);setFile(null)
        setConfirm(false);setError('');setQuery('');setQqText('');setQqFile('');setPeer('');setPreview(null)
      }
      const back=next=>{reset();setDraft(null);setChat(null);setView(next);action(reload)}
      const edit=p=>{reset();setDraft(p)}
      const build=()=>{
        reset()
        setBuilder({requirement:'',extra:'',questions:[],choices:[],modelKey:models.length===1?route(models[0]):''})
      }
      const previewAgent=(state,profile)=>{setBuilder(state);setDraft(profile);setError('')}
      const reviseAgent=()=>{
        setBuilder({...builder,previous:{state:builder,draft}})
        setDraft(null);setError('')
      }
      const create=kind=>edit(kind==='team'?{kind,name:'',members:[],leader:'',role:''}:{kind:'agent',name:'',role:'',provider:'',model:'',effort:'',enabled:true,channel:'web'})
      const change=patch=>setDraft(d=>({...d,...patch}))
      const newChat=p=>{
        reset()
        setChat({owner:p.id,messages:[],links:[],snapshot:{...p,agents:[p],leader:p.id}})
      }
      const resume=id=>action(async()=>{const d=await detailOf(id);reset();setChat(d)})
      const submitProfile=(op,successors)=>action(async()=>{
        await api(op,{profile:draft,successors})
        changes.dispatchEvent(new Event('profiles'))
        await reload()
        setView(draft.kind);setDraft(null);setBuilder(null);setConfirm(false);setHandoffs([])
      })
      const send=()=>action(async()=>{
        if(!text.trim()||currentRun(chat.status)||chat.snapshot.kind!=='agent')return
        const {id}=await api('start',{owner:chat.owner,thread:chat.id,text,file,image,mode:'work'})
        setText('');setImage(null);setFile(null)
        setChat(await detailOf(id))
        await reload()
      })
      const attach=file=>action(async()=>{
        if(!file)return
        if(!/^image\/(png|jpeg|webp|gif)$/.test(file.type)||file.size>6291456)return setError('请选择 6 MB 以内的 PNG、JPEG、WebP 或 GIF 图片')
        const data=await readAttachment(file)
        setImage({mediaType:file.type,name:file.name,data})
      })
      const alert=error&&h('div',{role:'alert',className:'at-error'},error)
      const uploads=useRef(null)
      const number=(label,v,onChange,placeholder='0 表示不限')=>field(label,h('input',{type:'number',inputMode:'decimal',value:v??'',min:0,placeholder,onChange:e=>onChange(e.target.value)}))
      const section=(title,...body)=>h('details',{className:'at-section'},h('summary',null,title),box('at-stack',...body))
      const saveRate=()=>action(async()=>{await api('price',rate);await reload();setFeedback('计价与预算已更新')})
      const update=(name,p={})=>action(async()=>{
        const body={id:chat.id,run:chat.run,slot:chat.waiting?.slot,round:chat.collab?.round,revision:chat.collab?.revision,...p,...windowParams()}
        if(name==='direct'||bound&&name==='intervene'){
          const key=JSON.stringify([body.id,body.run,body.round,body.agent,body.text])
          if(pendingDirect.current?.key!==key)pendingDirect.current={key,id:newMessageId()}
          body.requestId=pendingDirect.current.id
        }
        try{
          if(archived)throw Error('本任务已归档，请在来源会话中恢复。')
          if(bound&&!quick&&(name==='direct'||name==='intervene')){
            await api('followTask',{...body,thread:chat.id,target:body.agent})
          }else await api(name,body)
        }
        catch(e){
          if(['control','direct','approve','rework','hold','retryNative'].includes(name)){
            try{setChat(await detailOf(chat.id))}catch{/* Preserve the original operation error. */}
          }
          throw e
        }
        if(name==='direct'||bound&&name==='intervene')pendingDirect.current=null
        if(['direct','intervene','approve'].includes(name))setExtra('')
        const d=await detailOf(chat.id);setChat(d)
        if(name==='memo'){setNote(null);setFeedback('项目记忆已保存')}
        if(name==='intervene')setFeedback(bound?'已提交到本任务。':'已记录补充，下个步骤将读取')
        await reload()
      })
      const uploadFile=(f,first=false)=>action(async()=>{
        if(!f)return
        if(f.size>6291456)throw Error('单个上传文件不能超过 6 MB')
        const data=await readAttachment(f)
        if(first){setFile({name:f.name,data});return}
        const result=await api('upload',{id:chat.id,file:{name:f.name,data},...windowParams()})
        setChat(await detailOf(chat.id))
        setFeedback('已上传至 '+result.name)
      })
      const download=path=>action(async()=>{
        const file=await api('download',{id:chat.id,path,...windowParams()})
        const el=document.createElement('a')
        const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(file.data),c=>c.charCodeAt(0))],{type:'application/octet-stream'}))
        el.href=url;el.download=file.name;el.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
      })
      function events(rows){
        return rows?.length?box('at-scroll',rows.map(r=>h('div',{key:r.id,className:'at-item'},line(row(tag(r.action),hint(find(r.actor)?.name||r.actor)),hint(format(r.ts))),r.detail&&hint(r.detail),r.thread&&threads.some(t=>t.id===r.thread)&&!chat&&btn('查看任务',()=>resume(r.thread),'border')))):hint('暂无操作记录')
      }
      function budget(){
        const {usage:u}=data
        const group=(title,values)=>box('at-box',h('h3',null,title),
          !values.length&&hint('模型回报 Token 用量后，这里会开始统计。'),
          values.map(v=>h('div',{className:'at-item',key:v.id||route(v)},
            h('strong',null,v.id?find(v.id)?.name||'已删除档案':v.provider+' / '+v.model),
            line(tag(v.tokens.toLocaleString()+' tokens',true),hint(v.calls+' 次 · '+(v.unpriced?'含未计价请求':'已计价')+' ¥'+Number(v.fee||0).toFixed(5))),
            hint('输入 '+v.input+' · 输出 '+v.output))))
        return box('at-stack',
          h(ProjectReview59,{profiles:data.profiles}),
          box('at-grid',group('按智能体',u.agents),group('按团队',u.owners.filter(v=>find(v.id)?.kind==='team')),group('按模型',u.models)),
          box('at-box at-stack',h('h2',null,'模型计价与累计预算'),
            hint('按每百万 Token 录入人民币单价。未录入时只统计用量。新单价仅影响之后的请求，缓存按输入计。预算在下一次调用前检查，已发出的请求可能超出限额。'),
            opts([['','选择要配置的模型'],...models.map(m=>[route(m),m.providerName+' / '+m.name])],rate.model?route(rate):'',v=>{
              const m=models.find(x=>route(x)===v)
              setRate(m?{model:m.model,provider:m.provider,...u.prices.find(x=>route(x)===v)}:{});setFeedback('')
            },'选择要配置的模型'),
            rate.model&&box('at-split',...[['输入单价','inRate'],['输出单价','outRate'],['累计 Token 上限','budget'],['累计费用上限（元）','costLimit']].map(([label,key])=>number(label,rate[key],v=>setRate({...rate,[key]:v}),key.endsWith('Rate')?'未计价':'0 表示不限'))),
            rate.model&&row(btn('保存计价与预算',saveRate,'primary',busy),hint(feedback))),
          section('操作审计 · 最近 200 条',events(u.events)))
      }
      function grants(a){
        const tokens=(key,label,placeholder,picks)=>box('at-stack',
          field(label,input(Array.isArray(a[key])?a[key].join(', '):a[key]||'',v=>change({[key]:v}),placeholder,3000)),
          box('at-row',...picks.slice(0,48).map(name=>{
            const list=String(a[key]||'').split(/[\s,，]+/).filter(Boolean)
            const on=list.includes(name)
            return btn((on?'✓ ':'＋ ')+name,()=>change({[key]:on?list.filter(x=>x!==name):[...list,name]}),on?'at-green':'border')
          })))
        return box('at-box at-stack',h('h3',null,'工具和技能权限'),
          opts([['none','仅对话和图片'],['read','基础只读工具'],['custom','自定义工具清单'],['inherit','沿用 DSH 工具权限']],a.policy||'read',policy=>change({policy}),'工具权限'),
          check('担任负责人时允许委派成员',a.policy!=='none'&&(a.allowDelegate??(a.policy==='inherit')),allowDelegate=>change({allowDelegate}),a.policy==='none'),
          check('允许作为测试智能体执行已授权验收',a.policy!=='none'&&!!a.acceptance,acceptance=>change({acceptance}),a.policy==='none'),
          a.policy!=='none'&&a.acceptance&&box('at-stack',hint('接单时自动读取验收手册，按确认的范围执行并核对证据。'),
            QaHandbookControl?h(QaHandbookControl,{doc:'handbook',disabled:busy}):btn('下载测试工程师验收手册',()=>action(async()=>{
              const {text}=await api('acceptanceHandbook')
              if(!text)throw Error('缺少 TEST_ENGINEER.md，请修复插件安装。')
              downloadQa('测试工程师验收手册.md',text)
            }),'border',busy)),
          a.acceptance&&a.policy!=='none'&&hint('需在团队主会话选定此成员并确认用例。验收可单独授权本轮测试数据的写入，不能自行切换网址或扩大范围。'),
          hint('团队委派会生成独立任务。托管会话禁用原生 QQ 发送工具，外发文字须在 Web 预览确认。'),
          hint('权限实时生效。只读模式允许读取任务文件、搜索和项目内成员问答。开放终端或继承 DSH 时，工具可能访问任务目录外的文件。'),
          a.policy==='custom'&&tokens('tools','允许的工具','工具名，用逗号分隔',[...new Set(['read','read_image','glob','grep','edit','write','pwsh','bash','web_search','web_fetch','team_send','team_inbox','team_reply','group_send','group_inbox','group_reply',...(data.tools||[]).filter(t=>!t.startsWith('mcp__')&&t!=='skill'&&t!=='run_code')])]),
          a.policy!=='none'&&section('Skills 与 MCP',
            hint('技能与工具分别授权。成员使用自己的技能清单，沿用 DSH 工具权限不会自动开放全部技能。'),
            check('允许 DSH 已启用的全部技能',a.skillMode==='inherit',v=>change({skillMode:v?'inherit':'selected'})),
            a.skillMode!=='inherit'&&tokens('skills','允许的技能','填写 DSH 技能名称，空白表示不允许',data.skills||[]),
            check('允许 DSH 已启用的全部 MCP 工具',a.mcpMode==='inherit',v=>change({mcpMode:v?'inherit':'selected'})),
            a.mcpMode!=='inherit'&&tokens('mcp','允许的 MCP 服务或具体工具','服务名或 mcp__服务名__工具名',(data.tools||[]).filter(x=>x.startsWith('mcp__')))))
      }
      function workflow(){
        const nodes=chat.stages||[]
        const done=nodes.filter(n=>n.state==='done').length
        const pending=chat.status==='approval',running=chat.status==='running'
        return box('at-stack',
          box('at-box at-stack',
            line(h('h3',null,'本轮工作流'),row(tag(chat.origin),tag(done+' / '+nodes.length+' 步'),btn('更新',()=>resume(chat.id),'border',busy))),
            nodes.length>0&&h('progress',{value:done,max:nodes.length,'aria-label':'执行进度'}),
            running&&chat.heartbeat&&hint('最近心跳 · '+format(chat.heartbeat)),
            nodes.map((n,i)=>h('div',{key:n.slot,className:'at-node'},line(row(tag((i+1)+' · '+n.phase),
              h('strong',null,n.claimed===false?'待认领':n.name),hint(n.model)),tag(stepState(n),n.state==='done')),
              n.todo&&hint(n.todo),n.after?.length>0&&hint('依赖 '+n.after.join('、')),n.attempt>1&&hint('尝试 '+n.attempt+' 次'),
              metrics(n)&&hint(metrics(n)),failureOf(n)&&hint(failureOf(n)))),
            !archived&&chat.resumable&&!chat.native?.canRetry&&row(btn('从未完成步骤恢复',()=>update('resume'),'border',busy),hint('请先检查上次失败步骤有无已执行的写入操作。'))),
          section('项目记忆与文件 · '+(chat.files?.length||0),
            field('项目记忆',input(note??chat.memory,setNote,'仅在这个任务中共享',12000,true)),
            row(btn('保存记忆',()=>update('memo',{text:note}),'border',busy||archived||note===null),hint(feedback)),
            hint(chat.cwd),h('input',{type:'file',ref:uploads,hidden:true,onChange:e=>{uploadFile(e.target.files[0]);e.target.value=''}}),
            row(btn('上传到共享目录',()=>uploads.current.click(),'border',busy||archived),hint('单个文件最大 6 MB，不覆盖同名文件。')),
            chat.files?.map(f=>h('div',{key:f.path},line(box('at-fill',f.path,hint(Math.ceil(f.size/1024)+' KB')),btn('下载',()=>download(f.path),'border',busy||f.size>16777216))))),
          section('执行与工具审计',events(chat.audit)),
          !archived&&(pending||running)&&box('at-box at-stack',
            h('h3',null,pending?chat.waiting?.title:'人工介入'),
            hint('补充会在下一个模型步骤加入。若需改变正在执行的操作，请先停止。'),
            input(extra,setExtra,pending?'审批备注或补充要求':'补充本轮要求',3000,true),
            row(btn('补充要求',()=>update('intervene',{text:extra}),'border',busy||!extra.trim()),
              pending&&btn('批准',()=>update('approve',{yes:true,note:extra}),'primary',busy),
              pending&&btn('拒绝',()=>update('approve',{yes:false,note:extra}),'danger',busy),hint(feedback))))
      }
      function editor(){
        const a=draft,team=a.kind==='team',info=modelOf(a),label=team?'团队':'智能体'
        const invalidTimeout=[a.idleTimeout,a.totalTimeout].some(value=>{
          const seconds=Number(value||0)
          return seconds!==0&&(!Number.isInteger(seconds)||seconds<15||seconds>86400)
        })
        const roster=team?a.members:[]
        const testers=team?agents.filter(p=>p.enabled&&p.acceptance&&p.policy!=='none'&&roster.some(m=>m.id===p.id)):[]
        const testing=!!(testers.length||a.provisionTester)&&a.testerEnabled!==false
        const affected=profiles.filter(p=>p.members?.some(m=>m.id===a.id))
        const led=affected.filter(t=>t.leader===a.id)
        const others=confirm?affected.filter(t=>t.leader!==a.id):[]
        const transfers=!team&&(confirm||!a.enabled)?led.map(t=>{
          const options=agents.filter(m=>m.id!==a.id&&m.enabled&&modelOf(m)&&t.members.some(v=>v.id===m.id))
          const pick=handoffs.find(v=>v.team===t.id&&v.revision===t.revision)
          const selected=options.some(m=>m.id===pick?.successor)?pick.successor:''
          return {t,options,selected}
        }):[]
        const incomplete=transfers.some(v=>!v.selected)
        const submit=()=>submitProfile(confirm?'remove':'save',transfers.map(({t,selected})=>({team:t.id,revision:t.revision,successor:selected})))
        const toggle=(p,yes)=>{
          const members=yes?[...roster,{id:p.id,duty:''}]:roster.filter(m=>m.id!==p.id)
          change({members,leader:members.some(m=>m.id===a.leader)?a.leader:(!a.id&&!roster.length?p.id:'')})
        }
        return box(builder?'at-form at54-preview':'at-form',
          line(h('h1',builder?{ref:draftTitle,tabIndex:-1}:null,builder?'预览智能体':(a.id?'编辑':'新建')+label),row(
            builder&&btn('调整需求',reviseAgent,'border',busy),btn('取消',()=>back(view),'border',busy))),
          builder&&draftSteps(2),
          builder&&box('at54-summary at-stack',
            h('strong',null,builder.manual?'手动填写 · 已带入你的要求和回答，请补充名称并核对正文':'草稿 · 可以直接修改，保存后生效'),
            builder.advice&&h('p',null,builder.advice),
            builder.needsImages&&!info?.image&&h('p',{role:'alert'},'这项工作需要看图，请在下方选择支持图片的模型。'),
            agents.some(p=>p.name.toLowerCase()===a.name.trim().toLowerCase())&&h('p',{role:'alert'},'已有同名智能体，请修改名称。'),
            hint('写入、终端、技能和成员委派需要在下方手动授权。')),
          !team&&h(PortraitEditor,{agent:a,change,report:setError}),
          field(label+'名称',input(a.name,name=>change({name}),team?'例如，产品研发组':'例如，视觉分析师')),
          field(team?'团队职责（可选）':'角色与工作要求（可选）',input(a.role,role=>change({role}),'说明擅长的工作、交付要求或需要注意的事项',team?3000:5000,true)),
          builder&&a.role.length>5000&&h('div',{className:'at-error',role:'alert'},'已完整保留输入。保存前请将工作要求缩短 '+(a.role.length-5000)+' 字。'),
          team?box('at-box',line(h('h2',null,'固定成员'),tag(roster.length+' 人')),
            hint('勾选成员，指定一位负责人。更换负责人后沿用原团队会话和聊天记录，下一轮使用新负责人的模型与权限。'),
            agents.map(p=>{
              const member=roster.find(m=>m.id===p.id)
              return h('div',{className:'at-item',key:p.id},
                line(check(p.name,member,yes=>toggle(p,yes),!p.enabled&&!member),tag(p.enabled?p.model:'已停用'),member&&h('label',null,h('input',{type:'radio',name:'lead',disabled:!p.enabled||!modelOf(p),checked:a.leader===p.id,onChange:()=>change({leader:p.id})}),'负责人')),
                member&&input(member.duty,duty=>change({members:roster.map(m=>m.id===p.id?{...m,duty}:m)}),'团队内分工（可选）',500))
            }),!agents.length&&hint('请先创建智能体。')):h(React.Fragment,null,
              field('绑定 DSH 模型',opts([['','请选择模型'],...models.map(m=>[route(m),m.providerName+' / '+m.name+(m.image?' · 支持图片':'')])],info?route(info):'',v=>{
                const m=models.find(x=>route(x)===v)
                change({provider:m?.provider||'',model:m?.model||'',vision:!!m?.image && a.vision,effort:''})
              },'绑定模型')),
              a.model&&!info&&hint('原模型 '+a.model+' 不可用，请在 DSH 设置中检查提供商。'),
              info&&row(tag(info.model),tag(info.image?'可接收图片':'未声明图片能力',info.image)),
              info?.efforts.length>0&&field('推理强度',opts([['','模型默认'],...info.efforts.map(e=>[e.id,e.name])],a.effort,v=>change({effort:v}),'推理强度')),
              check('优先交给这位成员识别团队图片',a.vision,v=>change({vision:v}),!info?.image),
              check('启用智能体',a.enabled,enabled=>{setHandoffs([]);change({enabled})},confirm),
              led.length>0&&a.enabled&&!confirm&&hint('停用或删除时，需为每个负责的团队指定接任者。'),
              affected.length>0&&hint('所在团队：'+affected.map(p=>p.name).join('、'))),
          team?box('at-stack',
            box('at-box',h('h2',null,'内置角色'),
              check('需求审查智能体',a.reviewEnabled===true,reviewEnabled=>change({reviewEnabled})),
              hint('负责人派单或提交总计划后自动送审。审查独立使用负责人模型，只向你提示风险，不会暂停执行或自行改计划。'),
              check('测试智能体',testing,on=>change({testerEnabled:on,provisionTester:on&&!testers.length})),
              hint(testers.length?(testing?'使用团队成员 · ':'已暂停本团队验收 · ')+testers.map(p=>p.name).join('、'):
                testing?'保存后加入专职测试工程师，初始模型沿用负责人。':'开启后自动配备测试工程师，无需手动创建。'),
              hint('在团队会话的「测试与验收」中按工作区设置浏览器和数据权限。关闭测试角色保留成员与历史报告。')),
            check('自动多步计划',a.autoPlan!==false,autoPlan=>change({autoPlan})),
            a.autoPlan!==false&&field('计划委派方式',opts([['direct','直接委派'],['confirm','委派前确认']],a.dispatchMode||'direct',
              dispatchMode=>change({dispatchMode}),'计划委派方式')),
            hint('团队会话默认沿用这里的设置，可在任务进度单独切换。普通分工照常直接委派。'),
            check('分工执行前和最终交付前由我审批',a.approval,approval=>change({approval})),
            a.approval&&hint('团队审批始终生效，直接委派也需要审批。')):grants(a),
          section(team?'团队长期记忆':'个人长期记忆',input(a.memory,memory=>change({memory}),team?'该团队所有新任务可用，适合存放团队规范':'个人独立对话共用，不自动带入团队',12000,true)),
          section('预算、超时与重试',box('at-split',
            number('累计 Token 上限',a.budget,budget=>change({budget})),
            number('累计费用上限（元）',a.costLimit,costLimit=>change({costLimit})),
            !team&&number('每次分工联网次数',a.groupSearchLimit??8,groupSearchLimit=>change({groupSearchLimit})),
            !team&&number('每次分工工具 Token 阈值',a.groupTokenLimit,groupTokenLimit=>change({groupTokenLimit})),
            number('单步超时（秒）',a.timeout??900,timeout=>change({timeout}),'最短 15 秒'),
            number('暂时性错误重试次数',a.retries??1,retries=>change({retries}),'0 至 3 次'),
            number('无进展超时（秒）',a.idleTimeout??0,idleTimeout=>change({idleTimeout})),
            number('分工总时限（秒）',a.totalTimeout??0,totalTimeout=>change({totalTimeout}))),
            hint('团队分工的无进展超时和总时限可填 15 至 86400 秒。0 表示此处不设置，团队与成员都设置时取较小值。'),
            hint('模型输出、工具完成等实际进展会重置无进展计时。总时限从开始执行算起，包含等待审批和续跑。默认单步 900 秒且未设总时限时，近期有进展可自动延长两次，每次 15 分钟。设置总时限后自动延长最多到总时限。也可在告警中手动加时。'),
            hint('成员任务断流或超时时，确认没有写入、外发或未完成工具后可在原会话续跑。次数取团队和成员设置中的较小值，填 0 关闭。'),
            !team&&hint('团队群中，搜索和网页读取各计一次。达到 Token 阈值后，停止调用工具，仍可回复。填 0 可关闭对应限制。'),
            hint('团队和成员同时设置时取较小值。费用上限需先在用量页填写模型单价。')),
          a.id&&hint('已有任务保留原模型和分工。工具权限、长期记忆和预算在后续调用时更新。'),
          team&&roster.length>0&&!find(a.leader)?.enabled&&hint('请明确选择一名已启用的成员担任负责人。'),
          others.length>0&&hint('删除前请先从以下团队移出该成员：'+others.map(t=>t.name).join('、')),
          transfers.length>0&&box('at-box at-stack',h('h3',null,'指定接任者'),
            hint((confirm?'删除时将从下列团队移除原负责人。':'停用后原负责人保留为停用成员。')+'交接与本次操作同时生效，原会话保留。'),
            ...transfers.map(({t,options,selected})=>h('div',{className:'at-stack',key:t.id},
              field(t.name+' · 新负责人',opts([['','请选择接任者'],...options.map(m=>[m.id,m.name+' · '+m.model])],selected,
                successor=>setHandoffs(prev=>[...prev.filter(v=>v.team!==t.id),{team:t.id,revision:t.revision,successor}]),t.name+' 的接任者')),
              !options.length&&hint('暂无可接任成员。请先在「我的团队」添加其他已启用且模型可用的成员。')))),
          alert,
          !confirm&&invalidTimeout&&h('div',{className:'at-error',role:'alert'},'请在「预算、超时与重试」中将无进展超时和分工总时限设为 0 或 15 至 86400 的整数。'),
          confirm?box('at-box',h('p',null,'确认删除“'+a.name+'”？历史任务保留为只读记录。'),row(btn('返回',()=>{setConfirm(false);setHandoffs([])},'border',busy),btn('确认删除',submit,'danger',busy||incomplete||!!others.length))):
          line(a.id?btn('删除'+label,()=>{setConfirm(true);setHandoffs([])},'danger',busy):hint('模型凭证由 DSH 管理'),btn('保存'+label,submit,'primary',busy||incomplete||invalidTimeout||!a.name.trim()||!!builder&&a.role.length>5000||(team?!find(a.leader)?.enabled:(!info&&a.enabled)))))
      }
      function logs(list) {
        return list.map(t=>h('button',{className:'at-log',key:t.id,onClick:()=>resume(t.id),disabled:busy},
          box('at-fill',box('at-truncate',t.title),hint((find(t.owner)?.name||'已删除的档案')+' · '+format(t.updated))),
          tag(states[t.status],t.status==='done'),' ›'))
      }
      function conversation(toolsOnly=false) {
        const s=chat.snapshot,group=s.kind==='team',profile=find(chat.owner),running=chat.status==='running'
        const targets=(data.peers||[]).filter(p=>p.owner===chat.owner&&p.reachable&&(chat.origin!=='QQ'||p.thread===chat.id))
        const destination=chat.origin==='QQ'?(targets[0]?.peer||''):peer
        const hist=threads.filter(t=>t.owner===s.id)
        const total=chat.messages.reduce((n,m)=>n+(m.tokens || 0),0)
        const members=s.agents.map(a=>h('div',{key:a.id,className:'at-item'},
          line(row(avatar(a),box('at-fill',h('h3',null,a.name),hint(a.provider+' / '+a.model)),
            group&&s.leader===a.id&&tag('负责人',true),a.duty&&tag(a.duty)),
            chat.links.some(l=>l.agent===a.id)&&btn('打开 DSH 会话 ↗',()=>open(chat.links.find(l=>l.agent===a.id).session),'border'))))
        const variants=chat.messages.filter(m=>m.kind!=='receipt'&&m.kind!=='step')
        const phase=chat.messages.filter(m=>m.kind==='step').at(-1)
        const tools=box('at-stack',
          chat.id&&workflow(),
          profile&&targets.length>0&&chat.id&&section('发送到 QQ',
            hint('每次只发送一段文字或一个已交付文件，确认有效期两分钟。'),
            opts([['','选择唯一收件会话'],...targets.map(p=>[p.peer,p.alias])],destination,v=>{setPeer(v);setPreview(null);setFeedback('')},'QQ 收件人'),
            chat.status==='done'&&chat.files?.length>0&&opts([['','发送文字'],...chat.files.filter(f=>f.size<=16777216).map(f=>[f.path,'文件 · '+f.path])],qqFile,v=>{setQqFile(v);setPreview(null);setFeedback('')},'发送内容'),
            !qqFile&&input(qqText,v=>{setQqText(v);setPreview(null);setFeedback('')},'输入要发送到 QQ 的文字',1700,true),
            preview?box('at-item at-stack',h('strong',null,preview.from+' → '+preview.label),
              preview.group&&hint('这是群聊，所有群成员可见。'),
              h('div',{style:{whiteSpace:'pre-wrap'}},preview.text),
              row(btn('取消',()=>setPreview(null),'border',busy),btn('确认发送',()=>action(async()=>{
                setPreview(null);setFeedback('')
                await api('sendqq',{ticket:preview.ticket})
                setQqText('');setQqFile('');setFeedback('已提交给 QQ · '+preview.label)
              }),'primary',busy))):
              btn('预览发送内容',()=>action(async()=>{
                setFeedback('');setPreview(await api('previewqq',{id:profile.id,thread:chat.id,peer:destination,text:qqText,path:qqFile}))
              }),'border',busy||!destination||(!qqFile&&!qqText.trim())),
            hint(feedback)))
        if(toolsOnly)return tools
        return box('',
          line(btn('‹ 返回',()=>back(view),'border',busy),!group&&profile&&chat.id&&btn('＋ 新对话',()=>newChat(profile),'border',busy)),
          box('at-item',line(row(avatar(s),box('at-fill',h('h2',null,s.name),hint(group?s.agents.length+' 名成员 · '+s.agents.find(a=>a.id===s.leader)?.name+' 负责':s.agents[0].model))),chat.status&&tag(states[chat.status],chat.status==='done')),
            h('details',{style:{marginTop:12}},h('summary',{style:{cursor:'pointer',fontSize:13}},group?'成员与原始会话':'模型与原始会话'),members,
              chat.cwd&&hint('任务目录 · '+chat.cwd),total>0&&hint('已记录的模型用量 · '+total.toLocaleString()+' tokens'))),
          tools,
          chat.id?box('at-transcript',variants.map(m=>message(m,s.agents,group?s.leader:null)),running&&box('at-wait',line(phase?phase.name+' · '+phase.phase+'…':'正在启动…',btn('停止',()=>action(()=>api('stop',{id:chat.id})),'border',busy)),hint('如需审批或查看工具进度，请展开上方的原始会话。')),
          h('div',{ref:bottom})):box('at-transcript',hint(group?'发送任务后，团队将按此名单协作。也可以只向指定成员提问。':'开始独立对话，消息不会自动分享给所在团队。')),
          alert,
          chat.origin==='QQ'?hint('QQ 历史仅供查阅。请在 QQ 继续，或新建 Web 对话。'):
          group?hint('此处保留团队历史记录。请在 DSH 会话中选择团队继续协作。'):
          profile?['running','approval','recovering'].includes(chat.status)?null:box('at-compose',
            h('textarea',{rows:3,placeholder:'输入消息…',value:text,maxLength:16000,onChange:e=>setText(e.target.value),onKeyDown:e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}),
            image&&row(tag(image.name),btn('移除图片',()=>setImage(null))),
            file&&row(tag(file.name),btn('移除文件',()=>setFile(null))),
            h('input',{type:'file',hidden:true,ref:docs,onChange:e=>{uploadFile(e.target.files[0],true);e.target.value=''}}),
            line(row(
              h('input',{type:'file',accept:'image/png,image/jpeg,image/webp,image/gif',hidden:true,ref:files,onChange:e=>{attach(e.target.files[0]);e.target.value=''}}),
              btn('＋ 图片',()=>files.current?.click(),'border',busy||running),btn('＋ 文件',()=>docs.current?.click(),'border',busy||running)),
              btn(running?'运行中':'发送 ↑',send,'primary',busy||running||!text.trim()))):
            hint('档案已删除，历史记录只供查看。'),
          !chat.id&&hist.length>0&&box('at-transcript',h('h3',null,'继续上次的工作'),logs(hist.slice(0,8))))
      }
      function message(m,people,leader,onMention){
        if(m.kind==='notice')return h('div',{key:m.seq,className:'at-center'},m.text)
        if(m.kind!=='reply'&&m.kind!=='user')return h('div',{key:m.seq,className:'at-center'},m.phase||m.name,' · ',m.text)
        const mine=m.kind==='user'
        const member=people.find(a=>m.agentId?a.id===m.agentId:a.name===m.name)
        const sender={name:m.name||'未知成员',id:member?.id}
        const canMention=member?.enabled!==false&&member&&onMention
        return h('div',{key:m.seq,className:'at-message'+(mine?' mine':'')},
          mine?h(SelfAvatar,{size:40}):canMention?
            h('button',{type:'button',className:'at-choose',title:'@'+member.name,onClick:()=>onMention(member)},avatar(sender)):avatar(sender),
          box('at-body',row(!mine&&h('strong',null,sender.name),
            !mine&&(m.isLeader??(!!leader&&member?.id===leader))&&tag('负责人',true),
            !mine&&m.phase&&!['负责人','成员回复','直接对话'].includes(m.phase)&&tag(m.phase),
            !mine&&m.model&&hint(m.model),hint(format(m.time))),
            box('at-bubble',mine&&m.to&&h('b',null,'@'+m.to+' '),m.attachment&&hint('图片 · '+m.attachment),m.file&&hint('文件 · shared/'+m.file),m.text)))
      }
      function library() {
        const team=view==='team',history=view==='log'
        const filtered=profiles.filter(a=>a.kind===view)
        const list=(history?threads:filtered).filter(p=>[p.name,p.title,p.role,find(p.owner)?.name].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
        const add=()=>team&&!agents.length?create('agent'):create(view)
        const addText=team&&agents.length?'＋ 新建团队':'＋ 新建智能体'
        return box('',
          box('at-row at-between at-library-head',box('at-fill',h('h1',null,'智能体与团队'),hint('使用 DSH 中的模型，单独对话或交给固定团队。')),
            btn('加载检查',()=>window.open('/plugins/dsh-agent-teams-local/diagnostics','_blank','noopener'),'border'),
            btn('刷新',()=>action(reload),'border',busy),
            view==='agent'&&btn('AI 创建智能体',build,'at-green',busy||!ready),
            view==='agent'&&btn('测试工程师模板',()=>edit({kind:'agent',name:'测试工程师',provider:'',model:'',effort:'',enabled:true,
              policy:'read',channel:'web',allowDelegate:false,acceptance:true,
              role:'根据已批准的测试用例执行浏览器与接口验收。核对测试范围，给出步骤证据、覆盖缺口和待修复项，遇到环境或授权问题先报告。'}),'border',busy||!ready),
            ['agent','team'].includes(view)&&btn(addText,add,'primary',busy||!ready)),
          box('at-nav',box('at-nav-tabs',...Object.entries(modes).map(([key,name])=>btn(name+(key==='usage'?'':' '+(key==='log'?threads.length:profiles.filter(a=>a.kind===key).length)),()=>back(key),view===key?'on':'',busy))),
            h(SelfAvatar,{place:'home',size:34})),
          alert,
          !ready?hint('正在读取 DSH 模型和本地档案…'):view==='usage'?budget():h(React.Fragment,null,
            team&&enterNative&&h(WorkspaceManager,{profiles,renderFactorySlot,open,createTeam:add}),
            team&&enterNative&&h('h2',{className:'at10-head'},'固定团队'),
            history&&box('at-item',row(...[['all','全部'],['running','运行中'],['approval','待审批'],['blocked','待处理'],['done','已完成']].map(([key,name])=>btn(name,()=>setFocus(key),key===focus?'primary':'border')))),
            (history?threads:filtered).length>4&&h('div',{style:{marginBottom:16}},input(query,setQuery,history?'搜索任务或智能体':'搜索名称或职责',120)),
            !list.length?box('at-empty',box('at-avatar',h(Icon,{size:30})),h('h2',null,query?'没有匹配项':history?'还没有任务记录':team?'组建固定团队':'创建第一位智能体'),
              h('p',null,query?'试试其他关键词。':history?'单聊和团队任务将在这里保存。':team?'选择已有智能体和负责人。保存后，下一次只需输入任务。':'为它选择擅长的工作和模型。保存后可立即对话，也能加入多个团队。'),
              !query&&!history&&btn(addText,add,'primary',busy)):history?logs(list.filter(t=>focus==='all'||t.status===focus)):
            box('at-grid',list.map(p=>{
              const members=team?p.members.map(m=>find(m.id)):[p]
              const unavailable=members.find(a=>!a?.enabled || !modelOf(a))
              const owned=threads.filter(t=>t.owner===p.id)
              const recent=owned[0]
              const resumeTask=t=>btn(t.status==='approval'?'待审批 ›':currentRun(t.status)?'查看进度 ›':
                ['blocked','interrupted'].includes(t.status)?'继续处理 ›':'继续上次 ›',()=>resume(t.id),'',busy)
              return h('article',{className:'at-card',key:p.id},
                line(row(avatar(p),box('at-fill',h('h2',null,p.name),hint(team?p.members.length+' 人 · '+find(p.leader)?.name+' 负责':modelOf(p)?.providerName || p.provider))),btn('编辑',()=>edit(p),'border',busy)),
                row(team?members.map(a=>h('span',{key:a.id,className:'at-tag'},a.name)):tag(p.model),!team&&modelOf(p)?.image&&tag('支持图片',true)),
                box('at-desc',p.role|| (team?'已保存成员与分工':'独立智能体')),
                unavailable&&hint(unavailable.name+(!unavailable.enabled?' 已停用':' 的模型不可用')),
                box('at-row at-between at26-enter',
                  btn(team?'进入团队':'独立对话',()=>team?action(()=>enterNative(p.id)):newChat(p),'primary',busy||(!team&&!!unavailable)),
                  !team&&recent&&resumeTask(recent)))
            }))))
      }
      return h('div',{className:'at-home notranslate',lang:'zh-CN',translate:'no'},h('style',null,style),box('at-wrap',close&&btn('‹ 原会话',close,'border'),
        draft?editor():builder?h(AgentBuilder,{models,value:builder,update:setBuilder,preview:previewAgent,cancel:()=>back(view)}):chat?conversation():library()))
    }
    // Keep DSH's own markdown, tool cards, file picker and input state intact.
    // Its assistant renderer is a single keyed slot with no prefix extension.
    const pastLeaders=new WeakMap()
    function decorate(root,speaker,mention,team){
      const selector='[data-chat-flow-kind="assistant-step"]:not([data-chat-group-part="reasoning"])'
      // Page translators can replace React's text nodes with wrappers. Subsequent
      // chunks then update detached nodes, leaving just the start of each paragraph.
      // Protect the team transcript before new steps arrive, never the composer
      // or the whole DSH page. The host may remount or reuse its chat column.
      const flow='[data-chat-flow]',targets=team?flow+','+selector:selector
      const guarded=new Map()
      const protect=el=>{
        if(guarded.has(el))return
        const prior=el.getAttribute('translate'),hadClass=el.classList.contains('notranslate')
        guarded.set(el,()=>{
          if(!hadClass)el.classList.remove('notranslate')
          if(el.getAttribute('translate')!=='no')return
          if(prior===null)el.removeAttribute('translate')
          else el.setAttribute('translate',prior)
        })
        el.setAttribute('translate','no')
        el.classList.add('notranslate')
      }
      const badge=(speaker,mention)=>{
        const node=document.createElement(mention?'button':'div')
        node.className='at-native-sender notranslate'
        node.setAttribute('translate','no')
        node.lang='zh-CN'
        if(mention){node.type='button';node.title='@'+speaker.name;node.onclick=mention}
        const p=portrait(speaker)
        const img=document.createElement(p.src?'img':'span')
        if(p.src){img.src=p.src;img.alt=''}else{img.textContent=p.symbol;img.style.background=p.tint}
        node.append(img,document.createTextNode(speaker.name))
        if(speaker.isLeader){
          const role=document.createElement('small')
          role.textContent='负责人';node.append(role)
        }
        return node
      }
      const mark=row=>{
        if(row.closest('[data-conversation-content]')!==root)return
        if(team&&row.matches(flow))return protect(row)
        if(team&&!row.closest(flow))protect(row)
        if(row.querySelector(':scope > .at-native-sender'))return
        const past=pastLeaders.get(row)
        row.prepend(badge(past||speaker,past?null:mention))
      }
      const changeAuthor=e=>{
        const target=e.target
        if(target.closest('[data-conversation-content]')!==root||!target.matches(selector))return
        target.querySelector(':scope > .at-native-sender')?.remove()
        mark(target)
      }
      root.addEventListener('at-leader',changeAuthor)
      const observer=new MutationObserver(changes=>{
        for(const change of changes)for(const el of change.addedNodes){
          if(el.nodeType!==1||el.classList.contains('at-native-sender'))continue
          if(el.matches(targets))mark(el)
          el.querySelectorAll(targets).forEach(mark)
        }
        for(const [el,restore] of guarded)if(!root.contains(el)){
          restore();guarded.delete(el)
        }
      })
      root.querySelectorAll(targets).forEach(mark)
      observer.observe(root,{childList:true,subtree:true})
      return ()=>{
        observer.disconnect()
        root.removeEventListener('at-leader',changeAuthor)
        for(const restore of guarded.values())restore()
        root.querySelectorAll('.at-native-sender').forEach(n=>{
          if(n.closest('[data-conversation-content]')===root)n.remove()
        })
      }
    }
    const nativeStyle=`
      /* Team conversation */
      /* Use the host scrollport and native thumb so navigation and scroll-follow keep working. */
      [data-conversation-scroll]:has([data-at37-team]){
        --at37-thumb:light-dark(#83949c,#879caa);
        --at37-thumb-hover:light-dark(#47636e,#c0d5e1);
        scrollbar-width:auto;scrollbar-gutter:stable
      }
      [data-conversation-scroll]:has([data-at37-team])::-webkit-scrollbar{width:13px}
      [data-conversation-scroll]:has([data-at37-team])::-webkit-scrollbar-track{background:color-mix(in srgb,currentColor 6%,transparent);border-radius:9px}
      [data-conversation-scroll]:has([data-at37-team])::-webkit-scrollbar-thumb{min-height:36px;border:2px solid transparent;border-radius:9px;background:var(--at37-thumb);background-clip:padding-box}
      [data-conversation-scroll]:has([data-at37-team])::-webkit-scrollbar-thumb:is(:hover,:active){background-color:var(--at37-thumb-hover)}
      [data-at37-fold="body"],[data-at37-fold="prompt"]>[data-slot="conversation.chat.node"],[data-at37-fold="prompt"]>.at18-feed,
      [data-at37-fold="tail"]>[data-slot="conversation.chat.node"]{display:none!important}
      .at37-round{margin-block:5px;min-width:0}
      .at37-switch{display:flex;align-items:center;box-sizing:border-box;width:100%;cursor:pointer;text-align:start;border:0;background:none;color:inherit;padding:3px 0;gap:5px;font:inherit;border-radius:10px}
      [data-at37-compact]>.at37-switch{display:grid;grid-template-columns:minmax(0,1fr) auto;background:var(--at9-wash);padding:8px 12px;gap:5px 10px}
      .at37-switch:hover{background:color-mix(in srgb,var(--at9-sea) 8%,transparent)}
      .at37-switch:focus-visible{outline:2px solid var(--at9-sea);outline-offset:2px}
      .at37-label{color:var(--at9-sea);font-size:12px;white-space:nowrap;display:flex;align-items:center;gap:5px}
      [data-at37-compact] .at37-label{grid-column:2;grid-row:1}
      .at37-person{grid-column:1;display:flex;align-items:center;gap:7px;min-width:0}
      .at37-person strong,.at37-person>span:last-child{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .at37-person strong{max-width:36%;flex:none}
      .at37-person>span:last-child{color:var(--at9-dim)}
      .at37-files{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;max-width:100%;margin:8px 0}
      .at37-file,.at37-head{display:flex;gap:8px;align-items:center;min-width:0}
      .at37-file{max-width:100%;width:440px;box-sizing:border-box;border-radius:10px;border:1px solid var(--at9-border);padding:3px 9px 3px 3px}
      .at37-files .at37-name{border:none;flex:1;gap:9px;min-width:0;justify-content:flex-start;white-space:normal}
      .at37-name span,.at37-head strong{min-width:0;overflow-wrap:anywhere}
      .at37-name small{display:block;color:var(--at9-dim);font-size:12px}
      .at37-files .at9-link,.at37-file .at9-icon,.at37-head button{flex:none;white-space:nowrap}
      .at37-preview .ico,.at37-files .ico{flex:none;width:16px;height:16px;stroke:currentColor;stroke-width:1.7;fill:none;stroke-linecap:round;stroke-linejoin:round}
      .at37-name .ico,.at37-head .ico{color:var(--at9-sea);width:21px;height:21px}
      .at37-preview{display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;box-sizing:border-box;text-align:start}
      .at37-preview.at38-drawer{position:fixed;z-index:2147483400;inset:0 0 0 auto;width:min(570px,100vw);background:light-dark(#fff,#222326);color:light-dark(#222629,#eee);border-left:1px solid var(--at9-border);box-shadow:-6px 0 40px #1029201f}
      .at37-head{padding:14px 16px 10px}
      .at76-files{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:6px;min-width:0;width:100%}
      .at76-file{display:flex;flex-wrap:wrap;align-items:center;gap:5px;min-width:0}
      .at76-file .at76-open,.at76-file .at76-save{display:inline-flex;align-items:center;gap:6px;max-width:100%;font:inherit;color:var(--at9-sea,#0d806a);border:0;background:none;padding:5px 6px;line-height:1.45;cursor:pointer;border-radius:7px;text-align:start}
      .at76-file .at76-open{flex:1;min-width:0;overflow-wrap:anywhere}
      .at76-file .at76-save{flex:none;font-size:12px}
      .at76-file button:is(:hover,:focus-visible){background:var(--at9-pale,#10837012)}
      .at76-file .ico{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.7;flex:none}
      .at76-file .at9-error{width:100%}
      .at76-file button:disabled{cursor:default;opacity:.55}
      .at37-preview .at76-report{width:100%;flex:1;min-height:0;background:white;border:0}
      dialog.at76-drawer{position:fixed;inset:0 0 0 auto;margin:0;padding:0;width:min(640px,100vw);max-width:none;max-height:none;height:100dvh;border:0;border-left:1px solid var(--at9-border);background:light-dark(#fff,#222326);color:light-dark(#222629,#eee);box-sizing:border-box}
      dialog.at76-drawer::backdrop{background:#0b1c2329}
      .at37-head strong{font-size:14px}
      .at38-bar{padding:0 14px 10px;border-bottom:1px solid var(--at9-border);display:flex;gap:6px;align-items:center;flex-wrap:wrap}
      .at38-bar .at9-link[aria-pressed=true]{background:var(--at9-pale);font-weight:600}
      .at38-bar button.at9-link{padding:5px 8px}
      .at37-body{flex:1;min-height:0;padding:18px;overflow:auto;overscroll-behavior:contain;user-select:text;overflow-wrap:anywhere}
      .at37-body .at38-source{margin:0;font:14px/1.7 ui-monospace,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;tab-size:4}
      .at37-body .at38-picture{display:block;margin:auto;max-width:100%;max-height:100%;object-fit:contain}
      .at37-body .at38-original{max-width:none;max-height:none}
      .at38-markdown{font-size:15px;line-height:1.72}
      .at38-grid{border-collapse:collapse;font-size:13px;line-height:1.5}
      .at38-grid :is(th,td){border:1px solid var(--at9-border);padding:6px 9px;white-space:pre-wrap;text-align:start;min-width:74px;max-width:360px;vertical-align:top}
      .at38-grid th{background:var(--at9-wash);font-weight:600}
      .at38-fileMenu .at9-subtle{padding:4px 12px}
      .at38-notice{margin-bottom:12px}
      .at46-search{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,7em);gap:6px}
      .at46-center .at46-filters{display:flex;flex-wrap:wrap;gap:4px}
      .at9 .at46-filters .at9-link{font-size:12px;padding:4px 8px;border-radius:7px}
      .at9 .at46-filters .at9-link[aria-pressed=true]{background:var(--at9-pale);font-weight:600}
      .at46-center .at46-file{border-top:1px solid var(--at9-border);min-width:0}
      .at9 .at46-center .at46-name{width:100%;text-align:start;color:inherit;gap:8px;padding:7px 4px;font-size:13px;border-radius:6px}
      .at46-name:hover{background:var(--at9-wash)}
      .at46-name .ico{color:var(--at9-sea);flex:none}
      .at46-name small{display:block;margin-top:2px}
      .at97-file-mode{padding:3px 4px;font-size:13px}
      .at97-doc-name{display:flex;min-width:0;align-items:baseline}
      .at97-suffix{color:var(--at9-sea);flex:none;font-weight:550}
      .at46-name .at9-count{flex:none}
      .at82-baseline,.at98-origin,.at98-links{overflow-wrap:anywhere}
      .at98-links{font-size:12px;min-width:0}
      .at98-links summary{color:var(--at9-sea);cursor:pointer}
      .at98-links[open] summary{margin-bottom:5px}
      .at98-links select{min-width:0;width:100%;font-size:13px}
      .at9 .at98-links button.at9-link{text-align:start;white-space:normal;overflow-wrap:anywhere}
      .at46-center .at46-selected{padding:0 2px 6px}
      .at46-center .at46-actions{display:flex;align-items:center;flex-wrap:wrap;gap:5px 10px}
      .at9 .at46-actions .at9-link{font-size:13px;white-space:nowrap}
      .at46-actions .at9-error,.at46-actions .at9-subtle{flex-basis:100%}
      .at37-receipt{display:flex;align-items:baseline;flex-wrap:wrap;gap:3px 12px;font-size:15px;line-height:1.65}
      .at37-receipt .at9-link,.at37-result>summary{font-size:13px;line-height:1.7}
      .at37-result>summary{cursor:pointer;color:var(--at9-sea);width:fit-content;padding-block:2px}
      .at37-result[open]>.at9-answer{margin-block:5px 8px;padding-inline-start:12px;border-inline-start:2px solid var(--at9-border);overflow-wrap:anywhere}
      .at37-progress{margin-top:3px;white-space:pre-wrap;overflow-wrap:anywhere}
      .at46-center .at26-fields{grid-template-columns:minmax(0,1fr)}
      .at46-center .at82-status{border-top:1px solid var(--at9-border);padding-top:6px}
      .at46-center .at82-request{min-width:0}
      .at82-heading{background:var(--at9-wash);padding:8px 9px;border-radius:8px 8px 0 0;line-height:1.55}
      .at82-heading .at9-row{flex-wrap:wrap;gap:4px 8px}
      .at82-heading .at9-link{font-size:12px}
      .at46-center .at82-compare{justify-self:start;font-size:13px}
      .at46-center .at82-baseline{border-top:1px solid var(--at9-border);padding-top:8px}
      .at82-diff{overflow:auto;max-height:min(45vh,340px);overscroll-behavior:contain;user-select:text;font:12px/1.6 ui-monospace,Consolas,monospace;border-radius:5px}
      .at82-diff>div{display:flex;gap:8px;padding:3px 6px}
      .at82-diff span{flex:none;font-weight:600;user-select:none}
      .at82-diff code{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;min-width:0;tab-size:2}
      .at82-add{background:#169a6819}
      .at82-remove{background:#dd514719}
      .at82-add span{color:var(--at9-sea)}
      .at82-remove span{color:light-dark(#a42923,#ffa59f)}
      .at55-log{--tone:var(--at9-sea);font-size:12.5px;line-height:1.6;min-width:0;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere}
      .at55-log[data-level=warning]{--tone:light-dark(#905908,#ffc669)}
      .at55-log[data-level=danger]{--tone:var(--at9-warn)}
      .at55-log:is([data-level=warning],[data-level=danger]){border-inline-start:3px solid var(--tone);border-radius:7px;padding:6px 10px;background:color-mix(in srgb,var(--tone) 7%,transparent);margin-block:4px}
      .at55-head,.at55-times{display:flex;gap:2px 11px;align-items:baseline;flex-wrap:wrap}
      .at55-head strong{color:var(--tone);font-weight:600}
      .at84-checkpoint{margin-block:5px;padding-block:5px;border-block:1px solid color-mix(in srgb,currentColor 14%,transparent);font-size:12.5px;line-height:1.65;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
      .at84-checkpoint .at55-times{color:inherit;font-size:inherit}
      .at84-checkpoint b{font-weight:600}
      .at9 .at55-log .at9-link{padding:2px 0;font-size:12.5px}
      .at9 .at55-log .at9-link:hover{text-decoration:underline;text-underline-offset:3px}
      .at55-head .ico{width:13px;height:13px}
      .at55-times,.at55-note,.at55-event time{font-size:12px;color:var(--at9-dim);font-variant-numeric:tabular-nums}
      .at55-history{margin:6px 0;max-height:min(280px,35dvh);overflow:auto;overscroll-behavior:contain;padding-inline-end:4px}
      .at55-event{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px;padding-block:5px;border-top:1px solid var(--at9-border)}
      .at55-event b{font-weight:550}
      .at55-event[data-level=danger] b{color:var(--at9-warn)}
      .at55-event[data-level=warning] b{color:light-dark(#905908,#ffc669)}
      .at9 .at-deadline{display:flex;align-items:center;flex-wrap:wrap;gap:5px 10px;min-width:0;padding-block:5px;font-size:12.5px;font-variant-numeric:tabular-nums}
      .at-deadline .at-deadline-time{display:flex;align-items:center;gap:5px;color:var(--tone,var(--at9-sea))}
      .at-deadline .at-deadline-time .ico{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8}
      .at-deadline .at-deadline-options{display:flex;flex-wrap:wrap;gap:5px}
      .at9 .at-deadline .at9-action{font-size:12px;font-weight:550;color:var(--at9-sea);background:var(--at9-pale);padding:4px 8px;min-height:28px;white-space:nowrap}
      .at9 .at-deadline .at9-action:hover:not(:disabled){color:white;background:#107761}
      .at-deadline [role=status]{color:var(--at9-sea)}
      .at-deadline .at9-error{margin:0}
      .at18-progress>.at55-log{flex-basis:100%;color:light-dark(#263c41,#e7eef0)}
      .at43c-tools,.at43c-only,.at43c-round,.at43c-progress{display:flex;align-items:center;min-width:0;gap:6px}
      .at43c-tools{flex:none;padding-inline:3px;font-size:13px;white-space:nowrap}
      .at43c-tools select{min-width:0;width:7.5em;height:30px;padding:0 5px;border-radius:8px;border:1px solid var(--at9-border);background:transparent;color:inherit;font:inherit;cursor:pointer;text-overflow:ellipsis}
      .at43c-tools select:hover{background:var(--at9-wash)}
      .at43c-tools option{background:light-dark(#fff,#252629)}
      .at43c-tools select:focus-visible{outline:2px solid var(--at9-sea);outline-offset:1px}
      .at43c-only{justify-content:space-between;background:var(--at9-pale);padding:4px 10px;border-radius:9px;margin-bottom:5px;font-size:13px}
      .at43c-only button{white-space:nowrap;flex:none}
      .at9.at62-notice,.at9.at62-follow{display:flex;align-items:center;gap:6px 12px;flex-wrap:wrap;min-width:0;font-size:14px;line-height:1.6;overflow-wrap:anywhere;
        background:var(--at9-pale);color:var(--at9-sea);padding:9px 13px;border-radius:10px;margin-block:6px}
      .at9.at62-notice{border-inline-start:3px solid currentColor;font-size:15px}
      .at9.at62-notice[data-attention=true],.at9.at62-follow[data-attention=true]{background:light-dark(#fff1dc,#452a13);color:light-dark(#884105,#ffce98)}
      .at62-notice .at9-ell,.at62-follow .at9-ell{flex:1 1 140px;min-width:0;text-align:start}
      .at62-follow select{max-width:100%;min-width:0;flex:1 1 200px;padding:5px;border:1px solid var(--at9-border);border-radius:7px;background:var(--at9-bg);color:inherit}
      .at9.at93-contract{align-self:stretch;min-width:0;max-width:100%;margin-block:5px;text-align:start;
        --at93-tone:var(--at9-sea);border-inline-start:2px solid color-mix(in srgb,var(--at93-tone) 45%,transparent)}
      .at93-contract[data-attention=true]{--at93-tone:light-dark(#904605,#ffbf84);background:color-mix(in srgb,var(--at93-tone) 6%,transparent)}
      .at9.at93-contract .at93-toggle,.at9.at93-contract :is(.at93-job,.at93-source){display:flex;min-width:0;width:100%;
        justify-content:flex-start;gap:8px;font-size:13px;box-sizing:border-box;padding:4px 9px;color:inherit}
      .at93-toggle:before{content:'';flex:none;width:6px;height:6px;border:solid var(--at93-tone);border-width:0 1.5px 1.5px 0;
        transform:rotate(-45deg);margin-inline-end:2px}
      .at93-toggle[aria-expanded=true]:before{transform:rotate(45deg)}
      .at93-contract .at9-ell{flex:1 1 0;text-align:start}
      .at93-contract .at93-toggle .at9-ell,.at93-field strong{color:var(--at9-dim)}
      .at93-contract .at93-state,.at93-contract .at93-source strong,.at93-contract .at93-job strong{color:var(--at93-tone)}
      .at93-contract .at93-state{font-weight:600}
      .at93-contract .at93-body{padding:5px 12px 7px;display:grid;gap:4px;grid-template-columns:minmax(0,1fr)}
      .at93-contract .at93-field{display:grid;grid-template-columns:4.5em minmax(0,1fr);gap:6px}
      .at93-contract .at93-field strong{font-weight:500}
      .at93-contract .at93-context{padding-top:5px;border-top:1px solid var(--at9-border);margin-top:4px}
      .at93-contract .at93-step,.at93-contract .at93-actions{display:flex;align-items:center;gap:6px;min-width:0}
      .at93-contract .at93-actions{flex-wrap:wrap}
      .at93-contract .at93-job{flex:1}
      .at93-contract .at93-job strong{max-width:35%}
      .at93-contract .at93-delivery{flex:none}
      .at97-remaining{padding-block:3px 6px;margin-bottom:3px;border-bottom:1px solid var(--at9-border)}
      .at97-remaining ul{padding:0;margin:0;list-style:none}
      .at97-remaining summary{cursor:pointer;color:var(--at9-sea);font-size:12px}
      .at97-task{display:flex;gap:5px 10px;align-items:baseline;padding-block:5px;min-width:0}
      .at97-task>strong{color:var(--at9-sea);font-size:12px;min-width:4.8em}
      .at97-task:is([data-state=blocked],[data-state=waiting],[data-state=paused])>strong{color:light-dark(#904605,#ffbf84)}
      .at97-task .at97-links{display:flex;flex-wrap:wrap;gap:3px}
      @container (max-width:390px){
        .at9.at93-contract .at93-toggle{flex-wrap:wrap;gap:2px 7px}
        .at93-contract .at93-toggle .at9-ell{flex-basis:100%;padding-inline-start:17px}
        .at93-contract .at93-step{flex-wrap:wrap;gap:0}
        .at93-contract .at93-step .at93-job{flex-basis:100%}
        .at97-task{flex-wrap:wrap}
        .at97-task .at97-links{flex:1 0 100%;padding-inline-start:4.8em}
      }
      .at9 .at80-close,.at9 .at80-alert,.at9 .at80-item{margin-block:8px;padding:10px 12px;border-radius:10px;background:var(--at9-pale);font-size:14px;line-height:1.6;overflow-wrap:anywhere;min-width:0}
      .at9 .at80-alert{color:light-dark(#83410c,#ffd29a);background:light-dark(#fff5e7,#3c2a19);border-inline-start:3px solid light-dark(#ce7a24,#ffc379)}
      .at9 .at80-alert .at9-link{color:inherit;text-decoration:underline;text-underline-offset:3px}
      .at80-row{display:flex;align-items:center;gap:4px 12px;flex-wrap:wrap;min-width:0}
      .at80-row>strong,.at80-row>b{flex:auto}
      .at80-row>svg{width:16px;height:16px;flex:none}
      .at80-inspect,.at80-feedback,.at80-confirm{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;margin-top:8px}
      .at80-feedback select,.at80-feedback textarea{font:inherit;min-width:0;max-width:100%;padding:7px;border-radius:7px;border:1px solid var(--at9-border);background:var(--at9-bg);color:inherit;resize:vertical}
      .at80-confirm{border-top:1px solid var(--at9-border);padding-block-start:8px}
      .at80-inbox .at97-inbox-group{margin:0 2px 4px 14px;padding:6px 0 0 12px;border-left:1px solid var(--at9-border);font-size:13px;min-width:0}
      .at26-toolbox .at80-inbox details.at97-inbox-group>summary{position:relative;display:flex;align-items:center;gap:8px;width:fit-content;list-style:none;cursor:pointer;color:var(--at9-muted);background:transparent;padding:5px 7px;border-radius:6px;font-weight:500}
      .at26-toolbox .at80-inbox details.at97-inbox-group>summary:hover{background:var(--at9-wash);color:var(--at9-sea)}
      .at97-inbox-group:not([open])>:not(summary){display:none!important}
      .at97-inbox-group>summary::before{content:"";position:absolute;right:100%;top:50%;width:12px;border-top:1px solid var(--at9-border)}
      .at97-inbox-group>summary::after{content:"";width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(-45deg);margin-right:3px}
      .at97-inbox-group[open]>summary::after{transform:rotate(45deg);margin-top:-3px}
      .at80-inbox .at97-archive-hint{margin:2px 6px 7px;font-size:12px;line-height:1.5}
      .at80-inbox .at97-inbox-group .at97-archived{margin:0;padding:9px 6px;background:transparent;border-radius:0;border-top:1px solid var(--at9-border);font-size:13px}
      .at97-archived .at97-inbox-head>strong{font-weight:500}
      .at97-archived .at97-inbox-actions>.at9-link{font-size:12px}
      .at80-inbox .at97-archive{flex:none}
      .at80-inbox .at62-follow{margin:8px 0}
      .at80-inbox .at80-item .at80-close{padding:0;margin-bottom:0}
      .at80-inbox .at81-section,.at80-inbox .at81-question,.at80-inbox .at80-row>*{min-width:0;max-width:100%}
      .at9 .at81-question{padding:9px 11px;background:var(--at9-wash);font-size:13px}
      .at81-question>.at97-inbox-head{margin-bottom:3px}
      .at97-inbox-head{display:flex;align-items:center;flex-wrap:wrap;gap:4px 12px;min-width:0}
      .at97-inbox-head>strong{min-width:0;flex:1 1 7em;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
      .at97-inbox-actions{display:flex;align-items:center;gap:8px;flex:none;margin-inline-start:auto;max-width:100%;justify-content:flex-end;flex-wrap:wrap}
      .at97-inbox-actions>.at9-link{flex:none;white-space:nowrap}
      .at81-question .at80-row{gap:3px 8px}
      .at81-question .at80-row>strong{flex:1 1 125px}
      .at81-question .at80-row>.at9-link{margin-inline-start:auto}
      .at81-question .at81-run,.at81-question .at81-plan{border-top:1px solid var(--at9-border);margin-top:7px;padding-top:7px}
      .at81-question .at81-run strong,.at81-question .at81-plan strong{font-size:12px;color:var(--at9-sea)}
      .at81-question .at81-task,.at81-question .at81-reason{font-size:12px;margin-block-start:2px}
      .at81-question .at81-task{color:var(--at9-dim)}
      .at81-question .at81-run[data-attention=true] strong,.at80-inbox .at9-count.at81-pending{color:light-dark(#904608,#ffd29a)}
      .at81-question .at62-follow>.at9-link.at9-ell{display:none}
      .at81-question .at80-close{background:transparent}
      .at62-notice .at9-link,.at62-follow .at9-link,.at62-follow strong,.at62-notice strong{font-weight:600;font-size:inherit;color:inherit}
      .at58-turn .at62-actions{display:flex;align-items:center;flex-wrap:wrap;gap:5px 14px;margin-block:7px}
      .at58-turn .at62-actions:empty{display:none}
      .at58-turn .at86-tools summary{cursor:pointer;min-width:0;color:var(--at9-dim)}
      .at58-turn .at86-tools[open] summary{display:inline-block;margin-inline-end:4px}
      .at58-turn .at58-buttons time{color:var(--at9-dim)}
      .at9.at41-reply .at86-topic{justify-content:flex-start;flex:1 1 100px}
      .at9.at41-reply .at86-topic~button{flex-shrink:0}
      .at9.at-native-dock:has(>.at86-unread,>.at86-parallel){flex-wrap:wrap}
      .at86-unread,.at86-parallel{flex:0 0 100%;min-width:0;max-width:100%;box-sizing:border-box;overflow:auto}
      .at86-unread{max-height:min(23vh,166px)}
      .at86-unread .at62-notice{font-size:14px;margin-block:3px;padding:5px 10px;gap:2px 10px}
      .at86-parallel{display:flex;align-items:center;gap:5px;white-space:nowrap;padding-block:3px;scrollbar-width:thin}
      .at86-parallel>strong{font-size:12px;color:var(--at9-dim)}
      .at9 .at86-parallel button{flex:none;min-width:0;max-width:min(22em,77%);padding:4px 8px;background:var(--at9-wash)}
      .at86-parallel button .at9-ell{color:inherit;font-weight:500}
      .at9 .at86-parallel button:is(:hover,[aria-current]){background:var(--at9-pale)}
      .at9 .at86-parallel button[data-attention=true]{color:var(--at9-warn)}
      .at43c-round{flex-wrap:wrap;justify-content:flex-end;font-size:12px;border-top:1px solid var(--at9-border);padding-top:4px}
      .at43c-round:empty{display:none}
      .at43c-round .at43c-fold{margin-inline-end:auto}
      .at43c-fold::before{content:'⌄';margin-inline-end:5px}
      .at43c-fold[aria-expanded=true]::before{content:'⌃'}
      .at43c-progress .at37-progress{flex:1 1 12em;margin:0;color:inherit}
      .at43c-progress>.at18-tools{margin-inline-start:auto}
      .at43c-ref,.at43c-follow{font-size:12px;white-space:nowrap}
      [data-at43c-focus]{outline:2px solid light-dark(#22836e,#64d8bf);outline-offset:3px;border-radius:8px;background:color-mix(in srgb,#27b294 8%,transparent)}
      [data-at43c-skip],[data-at43c-process],[data-at58-merged]{display:none!important}
      .at58-turn .at58-state{display:flex;align-items:center;gap:5px 10px;flex-wrap:wrap;font-size:15px;line-height:1.6;
        margin-block:6px;color:light-dark(#142f30,#eefdfa)}
      .at58-turn .at58-state strong{color:var(--at9-sea);font-size:15px;font-weight:650}
      .at58-turn .at58-events{display:flex;flex-direction:column;gap:12px;padding:8px 0 8px 12px;border-inline-start:2px solid var(--at9-border)}
      .at58-turn .at58-result+.at58-result{margin-top:14px;border-top:1px solid var(--at9-border);padding-top:12px}
      .at58-turn .at58-buttons{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:12px;margin-top:6px}
      .at58-turn .at58-result .at9-answer{margin-top:10px}
      .at58-turn .at61-progress{--tone:light-dark(#006952,#74efd1);--ink:light-dark(#102f2c,#f0fffc);display:flex;gap:5px 16px;align-items:center;flex-wrap:wrap;
        position:relative;margin:8px 0 10px;padding:10px 14px;border-radius:10px;max-width:100%;box-sizing:border-box;
        border:1px solid color-mix(in srgb,var(--tone) 27%,transparent);border-inline-start:4px solid var(--tone);
        background:color-mix(in srgb,var(--tone) 8%,transparent)}
      .at58-turn .at61-progress[data-phase=attention]{--tone:light-dark(#984004,#ffc883);--ink:light-dark(#482716,#fff3de)}
      .at58-turn .at61-progress[data-phase=paused]{--tone:light-dark(#3f5274,#c3d6fb);--ink:light-dark(#182941,#eef5ff)}
      .at58-turn button[aria-expanded]{scroll-margin-block:90px}
      .at61-progress .at61-copy{display:grid;gap:4px;flex:1 1 300px;min-width:0;line-height:1.55}
      .at61-progress .at61-heading,.at61-progress .at61-phase{display:flex;align-items:center;gap:4px 10px;flex-wrap:wrap}
      .at61-progress .at61-phase{color:var(--tone);font-size:16px;gap:7px}
      .at61-progress .at61-phase strong{font-size:16px;font-weight:700;color:inherit}
      .at58-turn .at61-target{font-size:16px;font-weight:700;overflow-wrap:anywhere}
      .at61-progress .at61-target{color:var(--ink)}
      .at61-progress .at61-meta{font-size:15px;color:var(--ink);overflow-wrap:anywhere}
      .at61-progress .at61-meta{font-weight:550}
      .at61-phase::before{content:'';width:8px;height:8px;border-radius:50%;background:currentColor;flex:none}
      .at61-progress[data-phase=busy] .at61-phase::before{width:11px;height:11px;border:2px solid currentColor;border-inline-end-color:transparent;background:none}
      @media(prefers-reduced-motion:no-preference){.at61-progress[data-phase=busy] .at61-phase::before{animation:at61-spin 1s linear infinite}}
      @keyframes at61-spin{to{transform:rotate(360deg)}}
      .at9 .at78-block{display:flex;flex-direction:column;min-width:0}
      .at9 .at78-block>.at58-result{order:-1}
      .at9 .at78-card{border:1px solid var(--at9-border);border-radius:13px;max-width:100%;min-width:0;margin:12px 0;
        overflow-wrap:anywhere;container-type:inline-size;font-size:14px;line-height:1.55;box-sizing:border-box}
      /* The conversation card also mounts outside the sidebar's icon styles. */
      .at78-card :is(.at78-point,.at78-person,.at78-flow,.at78-note,.at78-footer) svg.ico{display:block;flex:none;
        width:15px;height:15px;stroke:currentColor;stroke-width:1.8;fill:none;stroke-linejoin:round;stroke-linecap:round}
      .at78-card .at78-point svg.ico{stroke-width:2.4}
      .at78-card .at78-person>svg.ico{color:var(--at9-dim)}
      .at9 .at78-card .at61-progress,.at9 .at78-card .at58-state{margin:0;border:0;padding:11px 14px;
        border-radius:12px 12px 0 0;background:color-mix(in srgb,var(--tone,var(--at9-sea)) 6%,transparent)}
      .at78-card .at61-phase strong{white-space:nowrap}
      .at9 .at78-card .at78-head{padding:11px 14px;display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;
        border-radius:12px 12px 0 0;background:color-mix(in srgb,var(--at9-sea) 6%,transparent)}
      .at78-card .at78-head strong{flex:1 1 160px;font-size:15px}
      .at9 .at86-card{margin:7px 0;border-radius:10px}
      .at9 .at86-card :is(.at61-progress,.at58-state,.at78-head){padding:8px 12px;border-radius:9px;gap:4px 10px}
      .at86-card .at61-phase strong{font-size:14px}
      .at86-card .at61-meta,.at86-card .at86-owner{font-size:13px;font-weight:400}
      .at86-card .at86-owner{color:var(--at9-dim)}
      .at86-card .at61-progress .at61-phase{font-size:14px}
      .at86-card .at61-progress[data-phase=busy] .at61-phase:before{width:8px;height:8px}
      .at78-person .at86-delivery{font-size:13px;color:var(--at9-sea);white-space:nowrap}
      .at9 .at86-issue{font-size:14px;font-weight:600;color:var(--at9-warn);min-width:0}
      .at9 .at86-card[data-active=false] .at80-close{padding:5px 12px;margin:0;background:none}
      .at9 .at86-card[data-active=false] .at58-state{font-size:13px}
      .at9 .at86-card[data-active=false] .at58-state strong{font-size:14px}
      @container (max-width:345px){
        .at86-card .at61-heading{flex-direction:column;align-items:flex-start;gap:2px}
      }
      .at78-card .at78-meter{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(82px,100%),1fr));
        margin:14px 10px 8px;row-gap:6px;align-items:stretch}
      .at78-card .at78-meter .at78-stage{position:relative;display:flex;flex-direction:column;align-items:center;
        background:transparent;gap:6px;padding:5px;border:0;border-radius:8px;color:var(--at9-dim);min-width:0;
        text-align:center;font:inherit;font-size:13px;line-height:1.35;cursor:pointer;white-space:normal}
      .at78-card .at78-meter .at78-stage:hover,.at9 .at78-card .at78-person:hover{background:var(--at9-wash)}
      .at78-card .at78-stage[data-tone=done],.at78-card .at78-stage[data-tone=running]{color:var(--at9-sea)}
      .at78-card .at78-stage[data-tone=hold],.at78-card .at78-stage[data-tone=error]{color:var(--at9-warn)}
      .at78-card .at78-stage[aria-current=step]{font-weight:650}
      .at78-card .at78-stage[data-track=true]:not(:last-child):after{position:absolute;content:'';top:15px;left:calc(50% + 15px);
        width:calc(100% - 30px);height:2px;background:var(--at9-border)}
      .at78-card .at78-stage[data-track=true][data-tone=done]:after{background:color-mix(in srgb,currentColor 58%,transparent)}
      .at78-card .at78-short{display:none}
      .at78-card .at78-point{display:grid;place-items:center;border-radius:50%;width:21px;height:21px;
        font-size:12px;color:inherit;background:var(--at9-wash);box-sizing:border-box}
      .at78-card .at78-stage[aria-current=step] .at78-point{box-shadow:0 0 0 3px var(--at9-pale);border:2px solid currentColor}
      .at78-card .at78-stage[data-tone=done] .at78-point{background:var(--at9-sea);color:light-dark(white,#052d21)}
      .at78-card .at78-workers{padding:8px 0;margin-inline:12px;border-top:1px solid var(--at9-border)}
      .at9 .at78-card .at78-person{display:flex;align-items:center;gap:8px;min-width:0;width:100%;cursor:pointer;line-height:1.5;
        font-size:14px;font-family:inherit;color:inherit;border:0;border-radius:7px;padding:6px 4px;text-align:start;background:transparent}
      .at78-card .at78-person strong{max-width:30%;flex:none;overflow-wrap:anywhere}
      .at78-card .at78-person[aria-expanded=true]{background:var(--at9-pale);color:var(--at9-sea)}
      .at78-member .at78-task{display:block;color:var(--at9-dim);font-size:12px}
      .at78-member .at58-events{margin:6px 0 9px 14px;min-width:0;border-color:var(--at9-pale)}
      .at78-member .at58-events>.at78-flow{align-self:flex-start;font-size:13px}
      .at78-member .at37-delivery>.at9-answer{margin-block:6px;max-width:100%;overflow-x:auto}
      .at78-card .at78-history{border-top:1px solid var(--at9-border);margin-top:6px;padding:6px 0 0}
      .at78-card .at78-label{flex:1;min-width:0;overflow-wrap:anywhere}
      .at78-card .at78-person small{font-size:12px;color:var(--at9-dim)}
      .at9 .at78-card .at78-note{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;
        width:calc(100% - 24px);box-sizing:border-box;gap:4px 9px;margin:5px 12px 10px;
        border-radius:7px;padding:7px 9px;font-size:13px;line-height:1.5;color:inherit;text-align:start;background:var(--at9-wash)}
      .at78-note strong{color:var(--at9-sea)}
      .at9 .at78-footer{display:flex;align-items:center;flex-wrap:wrap;gap:5px 12px;
        border-top:1px solid var(--at9-border);padding:8px 12px;background:var(--at9-wash);border-radius:0 0 12px 12px}
      .at9 .at78-footer .at9-link{font-size:13px;padding:4px 2px;white-space:nowrap;overflow-wrap:normal;flex:none}
      .at78-footer>.at78-details{margin-inline-end:auto;font-weight:600}
      .at78-footer>.at78-control{flex:none;max-width:100%;display:flex;align-items:center}
      .at78-footer>.at78-control .at9-links{flex-wrap:wrap}
      .at78-footer>.at78-control[data-confirm=true]{display:block;flex-basis:100%;border-top:1px solid var(--at9-border);padding:8px 0}
      .at78-card .at78-notice{margin-inline:13px}
      @container (max-width:480px){
        .at9 .at78-card .at78-note{grid-template-columns:minmax(0,1fr) auto}
        .at9 .at78-card .at78-note svg.ico{grid-area:1/2/3/3}
      }
      @container (max-width:375px){
        .at78-card .at78-meter:not([data-direct=true]){grid-template-columns:repeat(2,minmax(0,1fr))}
        .at78-card .at78-meter[data-direct=true]{grid-template-columns:repeat(4,minmax(0,1fr));margin-inline:6px}
        .at78-card .at78-stage[data-track=true] .at78-long{display:none}
        .at78-card .at78-short{display:inline}
        .at9 .at78-card .at61-progress{padding:9px 11px}
        .at78-member .at58-events{margin-inline-start:3px;padding-inline-start:7px}
        .at78-member .at9-speech{gap:6px}
        .at78-card .at78-person small{display:none}
        .at9 .at78-footer{padding-inline:8px;gap:4px 6px}
        .at9 .at78-footer .at9-link{font-size:12.5px;gap:3px}
        .at9 .at78-footer>.at78-details svg.ico{display:none}
      }
      /* Keep the last action clear of DSH's floating jump-to-bottom button. */
      .at9 .at78-footer:has(.at78-control[data-confirm=false]){padding-inline-end:42px}
      @container (max-width:277px){
        .at9 .at78-footer:has(.at78-control[data-confirm=false]){display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
        .at9 .at78-footer>.at78-control{justify-content:center}
        .at9 .at78-footer>.at78-details{margin-inline-end:0}
      }
      .at9 .at59-summary{font-size:12.5px;color:var(--at9-dim);margin:6px 0;line-height:1.65}
      .at9 .at59-summary summary{cursor:pointer;overflow-wrap:anywhere}
      .at9 .at59-summary summary:hover{color:var(--at9-sea)}
      .at9 .at59-summary[open]{padding:8px 12px;background:var(--at9-wash);border-radius:9px}
      .at9 .at59-worker{border-top:1px solid var(--at9-border);padding-top:6px;margin-top:6px}
      .at9 .at59-summary .at59-warn{color:var(--at9-warn)}
      .at10-space .at59-option{display:flex;align-items:center;gap:6px;padding:5px 7px;font-size:13px;cursor:pointer}
      @media(max-width:700px){.at43c-tools{padding:0}.at43c-tools select{font-size:12px;padding:0 2px;width:6.3em}}
      /* End team conversation */
      .at18-feed{margin-block:18px 4px;padding:0;display:flex;flex-direction:column;gap:12px;text-align:start;align-self:stretch}
      .at18-line{padding:5px 0;align-self:stretch}
      .at18-line .at9-byline{display:flex;flex-wrap:wrap;align-items:center;margin-bottom:4px}
      .at18-line .at9-byline strong{font-size:16px}
      .at18-order{font-size:16px;line-height:1.7;white-space:pre-wrap;color:light-dark(#101e23,#f2faf9);overflow-wrap:anywhere}
      .at18-order .at18-markdown{white-space:normal;min-width:0;max-width:100%;overflow-x:auto;margin-top:5px}
      .at18-order .at18-markdown>div{font:inherit;color:inherit}
      .at18-order .at18-markdown p:not(:has(br)){white-space:pre-wrap}
      .at18-order .at18-markdown:has(>div>p:only-child),.at18-order .at18-markdown>div:has(>p:only-child){display:contents}
      .at18-order .at18-markdown>div>p:only-child{display:inline}
      .at18-feed .at18-order .at18-tag{font-weight:700}
      .at18-feed .at37-accepted .at37-receipt{font-size:16px;font-weight:600;color:var(--at9-sea)}
      .at18-feed .at37-progress,.at18-feed .at18-progress{font-size:15px;color:light-dark(#172d31,#e0f4f1)}
      .at18-feed .at18-progress>.at18-check+span{font-weight:600}
      .at18-tag,.at18-more,.at18-palette button,.at18-badge{border:0;cursor:pointer;border-radius:6px;padding:2px 6px;font:inherit;color:var(--at9-sea);background:var(--at9-pale)}
      .at18-tag{font-weight:550;margin-inline-end:6px}
      .at18-own{gap:9px;align-items:center;margin-bottom:6px}
      .at18-progress{display:flex;flex-wrap:wrap;align-items:center;gap:5px 10px;color:var(--at9-dim);font-size:12.5px;padding-inline-start:47px;line-height:1.6}
      .at18-check{font-weight:600;color:var(--at9-sea)}
      .at18-tools,.at18-native{display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap}
      [data-conversation-content] [data-clock]:has(.at18-native[data-group-message]){opacity:1!important;visibility:visible;flex-wrap:wrap;height:auto;row-gap:4px}
      .at18-tools .at18-more{font-size:12px;letter-spacing:1px;line-height:22px;min-width:28px;display:inline-grid;place-items:center;color:var(--at9-dim);background:transparent}
      .at18-tools .at18-more:hover,.at18-tools .at18-more[aria-expanded=true]{background:var(--at9-wash);color:inherit}
      .at18-tools .at18-badge{font-size:12px}
      .at18-menu{position:fixed;z-index:2147483500;width:min(214px,calc(100vw - 16px));max-height:calc(100dvh - 16px);overflow:auto;overscroll-behavior:contain;box-sizing:border-box;padding:6px;border-radius:13px;border:1px solid var(--at9-border);box-shadow:0 8px 32px #1112,0 1px 4px #1111;color:light-dark(#222629,#eee);background:light-dark(#fff,#252629);text-align:start}
      .at18-menu.form{width:min(350px,calc(100vw - 16px));padding:15px;display:grid;gap:10px}
      .at18-menu textarea,.at18-menu select{box-sizing:border-box;background:var(--at9-wash);border:1px solid var(--at9-border);border-radius:8px;width:100%;color:inherit;font:inherit;padding:8px;min-width:0;resize:vertical}
      .at18-menu option{background:light-dark(white,#252629);color:inherit}
      .at26-choices{display:flex;flex-wrap:wrap;gap:5px;padding:4px 0}
      .at26-choices button{flex:1;min-width:max-content;background:var(--at9-wash);color:inherit;font:inherit;font-size:13px;padding:6px 10px;border:1px solid transparent;border-radius:7px;cursor:pointer}
      .at26-choices button[aria-pressed=true]{color:var(--at9-sea);border-color:var(--at9-sea);font-weight:600}
      .at26-fields{display:grid;gap:8px;min-width:0;font-size:13px;overflow-wrap:anywhere}
      .at35-execution{padding:10px;border:1px solid var(--at9-border);border-radius:10px;gap:5px}
      .at9 .at97-task-row{position:relative;min-width:0;background:var(--at9-wash);border:1px solid transparent;border-radius:9px}
      .at9 .at97-task-row:hover,.at9 .at97-task-row:focus-within,.at9 .at97-task-row[data-picked=true]{border-color:var(--at9-sea)}
      .at9 .at35-entry{display:grid;width:100%;gap:4px;text-align:left;min-width:0;padding:10px;color:inherit;border:0;background:transparent;cursor:pointer}
      .at9 .at35-entry>.at9-link{justify-self:start;margin-right:76px;pointer-events:none}
      .at9 .at97-view-progress{position:absolute;right:10px;bottom:10px}
      .at26-fields :is(textarea,select,input:not([type=checkbox])){box-sizing:border-box;background:var(--at9-wash);border:1px solid var(--at9-border);border-radius:8px;width:100%;color:inherit;font:inherit;padding:8px;min-width:0;resize:vertical}
      .at26-fields label{display:flex;align-items:flex-start;gap:6px;min-width:0;cursor:pointer}
      .at26-fields input[type=checkbox]{flex:none;margin:3px 0;accent-color:var(--at9-sea)}
      .at26-fields .at9-links{display:flex;flex-wrap:wrap;gap:8px}
      .at26-fields.at-qa{padding-block:8px;gap:10px}
      .at73-checks{display:grid;gap:2px}
      .at73-check{display:grid;grid-template-columns:16px max-content minmax(0,1fr);align-items:baseline;gap:8px;padding:6px 2px;font-size:13px;line-height:1.45}
      .at73-check b{font-weight:500}
      .at73-check span:first-child{text-align:center;font-weight:700;color:var(--at9-sea)}
      .at73-check span:last-child{text-align:right;overflow-wrap:anywhere;color:var(--at9-muted,inherit);opacity:.82}
      .at73-check.note span:first-child{color:inherit;opacity:.6}
      .at73-check.block span{color:var(--at9-warn);opacity:1}
      .at-qa .at77-prefs{display:grid;gap:5px;min-width:0;padding:9px 11px;background:var(--at9-wash);border-radius:10px}
      .at-qa .at77-prefs label{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:27px}
      .at-qa .at77-prefs select{width:auto;max-width:62%;padding:5px 7px;background:light-dark(white,#252629)}
      .at-qa .at77-prefs input[role=switch]{box-sizing:border-box;margin:0;border:none}
      .at-qa .at77-prefs :disabled{opacity:.55;cursor:default}
      .at-qa .at77-prefs label:has(:disabled){cursor:default}
      .at-review{font-size:14px;line-height:1.6;margin-block:8px;text-align:start;overflow-wrap:anywhere}
      .at-review summary{cursor:pointer}
      .at-review .at-review-risk{color:light-dark(#96420a,#ffc481);font-weight:600}
      .at-review label{display:flex;align-items:flex-start;gap:8px;padding-block:6px}
      .at-review input{flex:none;accent-color:var(--at9-sea);margin-block-start:5px}
      .at-review-inbox{max-height:min(34vh,340px);overflow:auto}
      .at-qa .at73-check[hidden]{display:none}
      .at-qa .at77-links{display:grid;gap:2px;min-width:0}
      .at-qa .at77-links>.at72-library{padding:0}
      .at-qa .at77-links>.at72-library>summary{display:flex;align-items:center;padding:7px 9px;gap:7px;border-radius:7px}
      .at-qa .at77-links .at26-caret{width:14px;height:14px}
      .at73-draft{width:100%;max-height:42vh;overflow:auto;padding:10px 14px;border:1px solid var(--at9-sea);border-radius:12px;font-size:13px;display:grid;gap:6px;overflow-wrap:anywhere}
      dialog.at75-window{width:min(760px,96vw);max-height:92dvh;margin:auto;padding:0;border:1px solid var(--at9-border);border-radius:18px;background:light-dark(white,#202323);color:light-dark(#1b2628,#eef3f3);box-shadow:0 24px 88px #0003}
      .at75-window::backdrop{background:#10212655}
      .at74-project{display:flex;flex-direction:column;max-height:90dvh;font-size:14px;line-height:1.5}
      .at75-top,.at75-bottom{padding:14px 22px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
      .at75-top{border-bottom:1px solid var(--at9-border)}
      .at75-top strong{font-size:17px}
      .at75-bottom{border-top:1px solid var(--at9-border)}
      .at75-content{padding:16px 22px;overflow:auto;overscroll-behavior:contain;min-height:0}
      .at75-section{display:grid;grid-template-columns:minmax(0,1fr);gap:9px}
      .at75-section+.at75-section{margin-top:18px}
      .at74-project .at89-row{display:grid;grid-template-columns:5em minmax(0,1fr) auto;align-items:baseline;gap:10px;border-bottom:1px solid var(--at9-border);padding-bottom:9px}
      .at89-value,.at89-detail,.at74-project .at75-guide{min-width:0;overflow-wrap:anywhere}
      .at89-value details[open]{max-height:145px;overflow:auto}
      .at89-row[data-missing=true] .at89-value{color:var(--at9-warn)}
      .at89-detail[hidden]{display:none}
      .at74-project .at89-detail{margin-top:0;padding:0 0 12px;border-bottom:1px solid var(--at9-border)}
      .at74-project .at89-row .at9-link{white-space:nowrap}
      @media(max-width:520px){.at74-project .at89-row{grid-template-columns:1fr auto;gap:3px 8px}.at89-row .at89-value{grid-row:2;grid-column:1/-1}}
      .at74-project :is(.at75-control,input[type=url],input[type=search]){box-sizing:border-box;display:block;width:100%;min-width:0;border:1px solid var(--at9-border);border-radius:8px;padding:8px 10px;background:var(--at9-wash);color:inherit;font:inherit;resize:vertical}
      .at74-project .at75-list{overflow:auto;max-height:200px;border:1px solid var(--at9-border);border-radius:10px}
      .at75-list .at75-option{padding:7px 10px;display:flex;align-items:center;gap:8px;margin:0;overflow-wrap:anywhere}
      .at75-option+.at75-option{border-top:1px solid var(--at9-border)}
      .at75-option:has(input:checked){background:var(--at9-pale)}
      .at74-project .at75-option label{flex:1;min-width:0}
      .at74-project select{color:inherit;background:light-dark(#fff,#242729);padding:4px 6px;border:1px solid var(--at9-border);border-radius:6px;max-width:100%}
      .at74-project .at9-row{flex-wrap:wrap;gap:7px}
      .at75-route{display:flex;gap:14px;flex-wrap:wrap;padding:10px 12px;border-radius:10px;background:var(--at9-wash)}
      .at75-route label{flex:1 1 200px;align-items:center;justify-content:space-between}
      .at75-route input[role=switch]{appearance:none;cursor:pointer;flex:none;width:34px;height:20px;border-radius:20px;background:var(--at9-dim);padding:3px}
      .at75-route input[role=switch]:checked{background:var(--at9-sea)}
      .at75-route input[role=switch]::before{content:"";display:block;width:14px;height:14px;background:white;border-radius:50%}
      .at75-route input[role=switch]:checked::before{transform:translateX(14px)}
      .at75-alert{display:flex;align-items:center;gap:8px;padding:10px 16px;border-radius:12px;background:var(--at9-pale);width:100%;flex-wrap:wrap}
      .at-qa-progress{--qa-color:var(--at9-sea);margin-block:6px;padding:9px 12px;min-width:0;max-width:100%;border-radius:10px;
        background:color-mix(in srgb,var(--qa-color) 6%,transparent);border:1px solid color-mix(in srgb,var(--qa-color) 19%,transparent);overflow-wrap:anywhere}
      .at-qa-progress[data-state=hold]{--qa-color:light-dark(#96560a,#efbd67)}
      .at-qa-progress[data-state=running]{--qa-color:light-dark(#1167bd,#7ac9fb)}
      .at-qa-progress[data-state=error]{--qa-color:var(--at9-warn)}
      .at-qa-progress .at9-row{flex-wrap:wrap;gap:4px 10px}
      .at-qa-progress .at9-row strong{display:flex;align-items:center;gap:6px;color:var(--qa-color);font-size:14px;max-width:100%;flex:none}
      .at-qa-progress .at9-row strong svg{display:block;flex:none;width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
      .at-qa-progress .at9-row button{white-space:nowrap;margin-inline-start:auto}
      .at-qa-progress progress{display:block;width:100%;accent-color:var(--qa-color);height:6px;margin-top:6px}
      .at-qa-request .at9-question{margin-bottom:6px}
      .at-qa-submission{box-sizing:border-box;width:min(100%,640px);margin:0 0 14px auto;padding:10px 12px;display:grid;gap:7px;
        border-radius:12px;border:1px solid var(--at9-border);font-size:13px;line-height:1.5;overflow-wrap:anywhere}
      .at-qa-submission header{display:flex;gap:5px 10px;flex-wrap:wrap;align-items:center}
      .at-qa-submission header strong{color:var(--at9-sea);margin-inline-end:auto}
      .at-qa-submission ul{list-style:none;display:grid;gap:6px;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));margin:0;padding:0}
      .at-qa-submission li{display:flex;gap:9px;align-items:center;background:var(--at9-wash);border-radius:8px;min-width:0;padding:7px 10px}
      .at-qa-submission li svg{width:18px;height:18px;flex:none;fill:none;stroke:var(--at9-sea);stroke-width:1.7;stroke-linejoin:round;stroke-linecap:round}
      .at-qa-submission li b{font-weight:550;display:block;white-space:pre-wrap}
      .at-qa-request .at73-draft{box-sizing:border-box;max-height:none;border-color:var(--at9-border);margin:6px 0;grid-template-columns:minmax(0,1fr)}
      .at-qa-request .at73-draft details[open]{max-height:45vh;overflow:auto}
      .at-qa-request :is(button,summary,textarea){scroll-margin-block:72px min(24vh,190px)}
      .at-qa-plan{min-width:0;padding:8px 10px}
      .at-qa-plan .at50-wrap{margin-block:6px}
      .at-qa-plan .at75-guide{margin-block:6px;overflow-wrap:anywhere}
      .at75-guide{border-left:3px solid var(--at9-sea);padding:7px 12px;background:var(--at9-pale);border-radius:0 7px 7px 0;font-size:13px}
      .at74-project summary{cursor:pointer;color:var(--at9-sea)}
      .at74-project details[open]>summary{margin-bottom:8px}
      @media(max-width:520px){.at75-content,.at75-top,.at75-bottom{padding:10px 12px}.at75-route{gap:8px}.at75-list .at75-option{flex-wrap:wrap}}
      .at74-project label{display:flex;gap:7px;align-items:baseline;cursor:pointer}
      .at74-project label input[type=checkbox]{accent-color:var(--at9-sea);flex:none}
      .at74-project .at74-offers{display:flex;flex-flow:row wrap;gap:6px}
      .at74-project .at74-offers button{border:1px solid var(--at9-line);padding:5px 9px;border-radius:8px;text-align:left;max-width:100%;white-space:normal;overflow-wrap:anywhere}
      .at74-project .at74-offers button[aria-pressed=true]{border-color:var(--at9-sea);color:var(--at9-sea)}
      .at73-draft progress{width:100%;accent-color:var(--at9-sea)}
      .at73-draft summary{cursor:pointer;color:var(--at9-sea);font-weight:600;padding:4px 0}
      .at73-draft .at9-row{flex-wrap:wrap}
      .at73-draft .at75-advice{display:grid;min-width:0;gap:8px;padding:12px;background:var(--at9-wash);border:1px solid var(--at9-border);border-radius:10px}
      .at73-draft .at75-advice textarea{box-sizing:border-box;width:100%;min-height:78px;resize:vertical;padding:9px 11px;line-height:1.55;color:inherit;background:light-dark(white,#222626);border:1px solid var(--at9-border);border-radius:8px;font:inherit}
      .at73-draft .at75-advice textarea:focus{outline:2px solid var(--at9-sea);outline-offset:1px}
      .at73-draft .at52-case{border-top:1px solid var(--at9-border);padding:8px 2px;line-height:1.65}
      .at73-draft .at75-prior{padding:6px 10px;border-left:2px solid var(--at9-border);color:var(--at9-dim)}
      .at73-draft .at75-new{padding:6px 10px;border-left:2px solid var(--at9-sea);background:var(--at9-pale)}
      .at73-draft .at75-buttons{justify-content:flex-end;gap:10px}
      .at-qa .at53-diagnostic{border-inline-start:3px solid var(--at9-warn);padding:10px;background:color-mix(in srgb,var(--at9-warn) 4%,transparent)}
      .at-qa .at53-diagnostic button{justify-self:start}
      .at-qa .at-qa-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(138px,100%),1fr));gap:8px}
      .at-qa .at-qa-field{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;cursor:auto}
      .at-qa article{padding:10px;border:1px solid var(--at9-border);border-radius:10px;display:grid;gap:6px}
      .at-qa .at-qa-good{color:var(--at9-sea)}
      .at-qa .at67-index{grid-template-columns:minmax(0,1fr);gap:9px;overflow-wrap:anywhere}
      .at67-index .at67-metrics{display:flex;flex-wrap:wrap;gap:4px 12px;color:var(--at9-sea);font-size:12px}
      .at67-index .at67-module{display:grid;grid-template-columns:16px minmax(0,1fr) auto;align-items:start;gap:7px;padding:7px 0}
      .at67-index .at67-module input[type=checkbox]{margin-top:3px}
      .at67-index details>summary{cursor:pointer;padding:5px 0}
      .at67-index .at9-row{flex-wrap:wrap;gap:6px}
      .at67-index .at9-row button{white-space:normal;text-align:start}
      .at67-index .at9-row input:not([type=checkbox]){flex:1 1 130px;min-width:0}
      .at67-index .at67-module small{display:block}
      .at-qa .at53-location{gap:9px;grid-template-columns:minmax(0,1fr)}
      .at-qa .at53-location .at9-row{gap:8px;flex-wrap:wrap}
      .at-qa .at53-location .at52-pick button{width:100%;text-align:start;padding:6px;overflow-wrap:anywhere}
      .at-qa .at53-location .at9-action{white-space:nowrap}
      .at-qa .at52-pick,.at-qa .at52-list{max-height:270px;overflow:auto;overscroll-behavior:contain}
      .at-qa .at52-pick label{display:flex;align-items:flex-start;gap:7px;padding:5px 0;overflow-wrap:anywhere}
      .at-qa .at52-upload{position:relative;justify-self:start;color:var(--at9-sea);cursor:pointer;padding:4px}
      .at26-fields .at53-upload{position:relative;align-items:center;overflow:hidden}
      .at-qa .at52-upload:focus-within,.at26-fields .at53-upload:focus-within{outline:2px solid currentColor;border-radius:5px}
      .at-qa .at52-upload input,.at26-fields .at53-upload input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
      .at-qa progress{width:100%;accent-color:var(--at9-sea)}
      .at72-references,.at72-library,.at72-trace{min-width:0;max-width:100%;overflow-wrap:anywhere;font-size:13px}
      .at72-references,.at72-library{padding:6px 10px}
      .at85-stats{display:grid;gap:3px;padding:7px 10px;margin:4px 0 8px;border-radius:7px;background:var(--at9-wash);font-variant-numeric:tabular-nums}
      .at85-stats strong{font-size:13px;color:var(--at9-sea);font-weight:600}
      .at72-reference,.at72-timeline{border-inline-start:2px solid var(--at9-border);margin:8px 0;padding:2px 10px}
      .at72-reference[data-id]:focus{outline:none;border-color:var(--at9-sea);background:var(--at9-pale)}
      .at94-graph{margin:6px 0;line-height:1.55;min-width:0;border:1px solid var(--at9-border);border-radius:10px;padding:4px 10px}
      .at94-graph>summary{font-weight:550;font-variant-numeric:tabular-nums}
      .at94-body{display:grid;grid-template-columns:minmax(0,1fr);gap:7px;padding:5px 0;container-type:inline-size}
      .at94-picker{min-width:0;width:100%;box-sizing:border-box;color:inherit;background:light-dark(white,#252629);
        font:inherit;padding:5px 7px;border:1px solid var(--at9-border);border-radius:7px;text-overflow:ellipsis}
      .at94-focus{padding:7px 10px;border:1px solid var(--at9-sea);border-radius:8px;background:var(--at9-pale)}
      .at94-focus .at9-row,.at94-pages{flex-wrap:wrap;gap:3px 8px}
      .at94-focus strong{flex-basis:8em}
      .at94-focus .at94-jump{white-space:normal}
      .at94-count,.at94-name b{font-size:12px;color:var(--at9-sea);font-weight:550}
      .at94-branches{margin:-7px 0 0 14px}
      .at94-edge{display:grid;grid-template-columns:30px minmax(0,1fr);align-items:center;position:relative;padding-top:7px;--wire:var(--at9-sea)}
      .at94-edge::before{position:absolute;content:"";border-left:1.5px solid var(--at9-sea);left:0;top:0;bottom:0}
      .at94-edge:last-child::before{bottom:calc(50% - 3.5px)}
      .at94-edge[data-kind=topic]{--wire:var(--at9-dim)}
      .at94-graph .at94-edge svg.at94-wire{width:30px;height:16px;color:var(--wire);fill:none;stroke:currentColor;stroke-width:1.5;stroke-linejoin:round}
      .at94-graph .at94-node{display:grid;grid-template-columns:minmax(0,1fr);gap:4px 12px;cursor:pointer;
        font:inherit;color:inherit;text-align:start;white-space:normal;overflow-wrap:anywhere;min-width:0;
        padding:7px 10px;background:transparent;border:1px solid var(--at9-border);border-radius:8px}
      .at94-edge[data-kind=topic] .at94-node{border-style:dashed}
      .at94-edge[data-kind=topic] .at94-name b{color:inherit}
      .at94-graph .at94-node:hover{background:var(--at9-wash);border-color:var(--at9-sea)}
      .at94-graph :is(.at94-picker,.at94-node,.at94-focus):focus-visible{outline:2px solid var(--at9-sea);outline-offset:1px}
      .at94-name,.at94-proof{display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:1px}
      .at94-proof,.at94-pages{font-size:12px}
      .at94-evidence{color:var(--at9-dim)}
      .at94-pages{justify-content:center}
      .at94-pages button:disabled{opacity:.5;cursor:default}
      @container (min-width:440px){.at94-graph .at94-node{grid-template-columns:repeat(2,minmax(0,1fr))}}
      .at72-trace{border:1px solid var(--at9-border);border-radius:12px;overflow:hidden;margin-block:6px}
      .at72-heading{display:flex;text-align:start;align-items:center;width:100%;gap:8px;font-weight:600;color:var(--at9-sea);background:color-mix(in srgb,var(--at9-sea) 6%,transparent);padding:9px 12px}
      .at72-heading svg{width:16px;height:16px;flex-shrink:0}
      .at72-content{padding:10px 12px;min-width:0}
      .at72-content progress,.at72-step img{width:100%;accent-color:var(--at9-sea)}
      .at72-step{padding-block:8px;border-block-start:1px solid var(--at9-border)}
      .at72-content summary,.at72-library summary,.at72-references summary{cursor:pointer;padding-block:4px;color:var(--at9-sea)}
      .at72-flow{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(128px,100%),1fr));gap:8px 18px;margin-top:6px}
      .at72-flow button{position:relative;border:1px solid var(--at9-border);border-radius:9px;display:grid;align-content:start;gap:2px;padding:7px;text-align:start;font-size:12px}
      .at72-flow button span{font-weight:650;color:var(--at9-sea)}
      .at72-flow button[data-ok=false] span{color:#ce593d}
      .at72-flow button[aria-pressed=true]{border-color:var(--at9-sea);background:color-mix(in srgb,var(--at9-sea) 9%,transparent)}
      .at72-flow button:not(:last-child)::after{content:'→';position:absolute;inset-inline-end:-16px;top:calc(50% - 9px);opacity:.65}
      .at72-step pre,.at72-references pre{max-height:18rem;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;padding:8px;border-radius:6px;background:color-mix(in srgb,currentColor 5%,transparent)}
      .at-qa .at52-case{border-top:1px solid var(--at9-border);padding:9px 2px;overflow-wrap:anywhere;line-height:1.65}
      .at-qa article,.at45-note{min-width:0;overflow-wrap:anywhere}
      .at45-note{min-width:0;border-top:1px solid var(--at9-border);padding-top:7px}
      .at45-note summary{cursor:pointer;line-height:1.65}
      .at45-note .at9-plain,.at45-source .at9-plain{margin-top:6px;max-height:24dvh;overflow:auto;line-height:1.65}
      .at45-choice{display:grid;gap:6px;border-radius:10px;padding:10px;background:var(--at9-wash);min-width:0}
      .at45-choice .at9-links,.at45-note .at9-links{margin-top:0}
      .at45-choice .at9-action{justify-self:start}
      .at45-source summary{color:var(--at9-sea);cursor:pointer}
      .at45-actions{flex-wrap:wrap}
      .at45-actions button{white-space:nowrap}
      .at35-node{border-left:2px solid var(--at9-sea);padding:7px 0 7px 10px;min-width:0}
      .at35-node details>summary{cursor:pointer;color:var(--at9-sea);font-size:12px}
      .at35-node details[open]>summary{margin-bottom:5px}
      .at42-flow{--up:light-dark(#265caa,#9ac6ff);--down:light-dark(#914d04,#f4bd7d)}
      .at42-flow [data-relation=upstream]{--side:var(--up)}
      .at42-flow [data-relation=downstream]{--side:var(--down)}
      .at42-flow [data-relation=selected]{--side:var(--at9-sea)}
      .at42-flow [data-relation=other]{--side:var(--at9-dim)}
      .at42-flow .at42-badge{font-size:11px;color:var(--side);flex:none;font-weight:550}
      .at9 .at42-flow .at35-node:is([data-relation=upstream],[data-relation=downstream],[data-relation=selected]){
        background:color-mix(in srgb,var(--side) 8%,var(--node-bg));border-color:var(--side)}
      .at9 .at42-flow .at35-node[data-relation=other]{border-color:var(--at9-border)}
      .at42-flow .at35-node{padding:9px 8px 9px 10px;border-radius:3px 9px 9px 3px;gap:5px}
      .at42-flow .at35-node .at9-links{margin-top:0}
      .at9 .at42-flow .at42-step{display:grid;gap:4px;width:100%;padding:0;user-select:text;justify-content:stretch;cursor:pointer}
      .at42-step .at9-row{flex-wrap:wrap}
      .at42-flow .at42-history{border-top:1px solid var(--at9-border);padding-top:5px}
      .at42-flow .at42-version{border-radius:8px;padding:8px;margin-top:5px;background:var(--at9-wash);gap:5px}
      .at42-flow .at42-version .at9-row,.at42-preview .at9-row{flex-wrap:wrap}
      .at42-flow .at42-version .at9-action{font-size:12px;padding:4px 7px}
      .at42-file{font-size:12px;overflow-wrap:anywhere;min-width:0}
      .at42-file code{font-size:11px;color:var(--at9-dim);user-select:all}
      .at42-preview{padding:10px;border:1px solid var(--at9-sea);border-radius:10px;background:var(--node-bg);scroll-margin:12px}
      .at42-preview .at42-affected{display:grid;gap:4px;font-size:12px;padding:6px 0;border-top:1px solid var(--at9-border)}
      .at42-preview .at9-error{margin:0}
      .at42-preview .at42-consequence{font-size:12px;color:var(--down)}
      .at50-wrap{--good:light-dark(#007b66,#46dfbf);--run:light-dark(#1167bd,#55cfff);--idle:light-dark(#677b92,#91a5c4);
        --bad:light-dark(#b73636,#ff887e);--hold:light-dark(#99600c,#ffbf63);--draft:light-dark(#6b50bf,#b8a0ff);
        --ink:light-dark(#19304b,#e6f3ff);--tile:light-dark(#fff,#162236);--hair:light-dark(#dce5ee,#2b394c);
        --canvas:light-dark(#f6f9fd,#0c1525);--dots:light-dark(#dae4ee,#23334c);
        min-width:0;border:1px solid var(--hair);border-radius:12px;color:var(--ink);overflow:hidden}
      .at50-wrap [data-tone=done]{--tone:var(--good)}
      .at50-wrap [data-tone=running]{--tone:var(--run)}
      .at50-wrap [data-tone=wait]{--tone:var(--idle)}
      .at50-wrap [data-tone=error]{--tone:var(--bad)}
      .at50-wrap [data-tone=hold]{--tone:var(--hold)}
      .at50-wrap :is([data-tone=draft],[data-tone=review]){--tone:var(--draft)}
      .at50-wrap :is([data-relation=upstream],.at50-up){--trace:var(--draft)}
      .at50-wrap :is([data-relation=downstream],.at50-down){--trace:var(--good)}
      .at50-wrap [data-relation=selected]{--trace:var(--run)}
      .at50-wrap [data-relation=other]{opacity:.68}
      .at50-wrap[data-diagram=step] [data-relation=other]{opacity:.9}
      .at50-wrap .ico{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
      .at50-wrap :is(button,input):focus-visible,.at50-surface:focus-visible{outline:2px solid var(--run);outline-offset:-2px}
      .at50-row,.at50-control,.at50-hint,.at50-player,.at50-head,.at50-ribbon,.at50-zoom,.at50-id,.at50-person,.at50-label,.at50-running,.at50-progress,.at50-mode{
        display:flex;align-items:center;min-width:0;gap:8px}
      .at50-row{flex-wrap:wrap;gap:4px 8px}
      .at50-summary{padding:6px 9px 6px 12px;border-bottom:1px solid var(--hair)}
      .at50-summary>.ico{color:var(--run)}
      .at50-summary .at9-fill,.at50-muted{color:var(--idle);font-size:12px;white-space:nowrap}
      .at50-wrap .at50-control{font:inherit;font-size:12px;gap:5px;cursor:pointer;justify-content:center;color:inherit;
        border:0;background:none;border-radius:7px;padding:6px;line-height:1.3;white-space:nowrap;flex:none}
      .at50-wrap .at50-open,.at50-wrap .at50-control:enabled:hover{color:var(--run);background:color-mix(in srgb,var(--run) 10%,transparent)}
      .at50-wrap .at50-control:disabled{opacity:.38;cursor:default}
      .at50-surface{min-height:0;min-width:0;overflow:auto;display:flex;scrollbar-width:thin;
        scrollbar-color:color-mix(in srgb,var(--idle) 48%,transparent) transparent;
        background:radial-gradient(var(--dots) .85px,transparent 1px) center/14px 14px,var(--canvas)}
      .at50-area{flex:none;margin:auto;overflow:clip;position:relative}
      .at50-surface{cursor:grab;user-select:none}
      .at50-surface[data-panning]{cursor:grabbing}
      .at75-anchor{position:absolute}
      .at50-wrap .at75-anchor>.at50-node{inset:0;width:100%;height:100%}
      .at50-wrap .at75-more{position:absolute;bottom:6px;right:7px;width:26px;height:24px;display:grid;place-items:center;
        color:var(--idle);background:var(--tile);border:1px solid var(--hair);border-radius:7px;cursor:pointer;padding:0;opacity:0;pointer-events:none}
      .at50-wrap .at75-more:hover,.at50-wrap .at75-more:focus-visible{color:var(--run);border-color:var(--run)}
      .at75-anchor:is(:hover,:focus-within) .at75-more,.at75-anchor .at75-more[aria-expanded=true]{opacity:1;pointer-events:auto}
      .at75-anchor:is(:hover,:focus-within) .at50-person{padding-right:25px}
      .at75-anchor:is(:hover,:focus-within) .at50-tag{display:none}
      @media(hover:none),(pointer:coarse){
        .at50-wrap .at75-more{opacity:1;pointer-events:auto}
        .at75-anchor .at50-person{padding-right:26px}
        .at75-anchor .at50-tag{display:none}
      }
      .at75-popup.at18-menu{width:min(196px,calc(100vw - 16px));font-size:13px;display:grid;gap:1px}
      .at75-popup .at75-choice:has(+.at75-close){padding-inline-end:32px}
      .at75-popup .at75-close{position:absolute;top:10px;right:9px}
      .at75-popup .ico{width:16px;height:16px;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;fill:none;flex:none}
      .at75-popup button.at75-choice{display:flex;align-items:center;gap:9px;text-align:left;font:inherit;cursor:pointer;color:inherit;
        background:none;border:0;border-radius:7px;padding:8px 10px;min-height:34px;width:100%}
      .at75-popup button.at75-choice:is(:hover,:focus-visible,[aria-expanded=true]){background:var(--at9-wash);color:var(--at9-sea)}
      .at75-popup button.at75-choice[data-danger]{color:light-dark(#b82829,#ff938a)}
      .at75-popup .at75-sep{border:0;border-top:1px solid var(--at9-border);margin:4px 7px}
      .at75-popup .at75-next{margin-left:auto}
      .at75-popup.at75-record{width:min(390px,calc(100vw - 16px));padding:12px;gap:8px}
      .at75-popup.at75-record .at55-log{margin:0}
      .at50-wires{position:absolute;inset:0;fill:none;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
      .at50-trace{color:var(--trace,var(--tone));stroke:currentColor;stroke-width:1.6}
      .at50-trace[data-tone=wait]:not([data-relation]){stroke-dasharray:4 5;opacity:.72}
      .at50-trace[data-relation]:not([data-relation=other]){stroke-width:2.4}
      .at50-arrow{fill:currentColor;stroke:none}
      .at50-stream{stroke:light-dark(#97eaff,#d1faff);stroke-width:2.4;stroke-dasharray:6 40}
      @media(prefers-reduced-motion:no-preference){
        .at50-stream{animation:at50-flow 1.55s linear infinite}
        .at50-node{transition:border-color .15s,box-shadow .15s,opacity .15s}
      }
      @keyframes at50-flow{to{stroke-dashoffset:-46}}
      .at50-wrap .at50-node{--rim:var(--trace,var(--tone));position:absolute;overflow:hidden;display:flex;flex-direction:column;align-items:stretch;
        justify-content:center;border-radius:8px;text-align:left;gap:1px;cursor:pointer;font:inherit;font-size:12px;line-height:1.4;color:var(--ink);
        padding:3px 5px;border:1px solid color-mix(in srgb,var(--rim) 55%,var(--hair));
        background:linear-gradient(112deg,color-mix(in srgb,var(--rim) 9%,transparent),transparent 70%),var(--tile);box-shadow:0 2px 5px #071b3a08}
      .at50-id{font:600 12px/1.4 ui-monospace,Consolas,monospace;gap:4px;justify-content:center}
      .at50-wrap .at50-node[data-relation]:not([data-relation=other]),.at50-wrap .at50-node:is(:hover,:focus-visible){
        border-color:var(--rim);opacity:1;box-shadow:0 0 0 2px color-mix(in srgb,var(--rim) 16%,transparent)}
      .at50-hint{font-size:12px;color:var(--idle);padding:9px 12px;gap:6px}
      .at50-hint .ico{width:14px;height:14px}
      .at50-info{padding:8px 12px 10px;display:grid;grid-template-columns:minmax(0,1fr);gap:4px;font-size:12px}
      .at50-info .at50-control:not(.at50-jump){margin-inline-start:auto}
      .at50-info .at50-row:last-child,.at50-person{color:var(--idle)}
      .at50-info :is(.at50-up,.at50-down),.at50-tag{color:var(--trace)}
      .at50-info .at50-jump{color:var(--trace);padding:2px 6px;background:color-mix(in srgb,var(--trace) 10%,transparent);
        max-width:10em;display:block;overflow:hidden;text-overflow:ellipsis}
      .at50-info strong{max-width:45%}
      .at50-text{overflow:auto;white-space:pre-wrap;max-height:90px}
      .at50-reason{color:var(--hold);overflow:auto;max-height:46px}
      .at50-label{font:500 12px/1.5 system-ui,sans-serif;gap:4px;white-space:nowrap;color:var(--tone)}
      .at50-label .ico{width:14px;height:14px;stroke-width:2}
      .at50-wrap .at50-dialog{color-scheme:dark;--ink:#eff6ff;--good:#49e2bc;--idle:#9caec7;--run:#4ddaff;--hold:#ffc878;--bad:#ff9182;--draft:#c09aff;
        --hair:#233249;--tile:#111f34;--canvas:#091222;--dots:#203249;
        width:min(1440px,95vw);max-width:100vw;height:min(890px,92dvh);max-height:100dvh;inset:0;margin:auto;padding:0;
        border:1px solid #354760;background:#0e192c;color:var(--ink);border-radius:20px;box-shadow:0 36px 120px #020a1c66;
        overflow:auto;overscroll-behavior:contain;container:at50-wide / inline-size;font:13px/1.5 system-ui,"Microsoft YaHei",sans-serif}
      .at50-dialog::backdrop{background:#050e20a8;backdrop-filter:blur(6px)}
      .at50-shell{display:flex;flex-direction:column;min-height:100%;height:100%;background:linear-gradient(115deg,#142641aa,transparent 55%)}
      .at50-head,.at50-ribbon,.at50-player,.at50-inspect{flex:none;padding:16px 24px;gap:16px}
      .at50-head{padding-block:19px;gap:13px}
      .at50-head strong{display:block;font-size:17px;font-weight:600}
      .at50-mark{display:grid;place-items:center;color:var(--run);background:linear-gradient(135deg,#28c7fa23,#2388f80e);border:1px solid #55d9ff54;border-radius:13px;width:44px;height:44px}
      .at50-dialog .at50-mark .ico{width:25px;height:25px}
      .at50-eyebrow{display:flex;gap:10px;align-items:center;font-size:12px;color:var(--idle);margin-bottom:3px}
      .at50-mode,.at50-running{color:var(--run);gap:6px}
      .at50-mode:before{content:'';width:6px;height:6px;background:currentColor;box-shadow:0 0 9px currentColor;border-radius:50%}
      .at50-dialog .at50-control{color:#cbdaec;min-width:30px;min-height:30px}
      .at50-head>.at50-control{border:1px solid #32435a;width:32px;height:32px}
      .at50-ribbon{border-block:1px solid var(--hair);padding-block:10px;background:#0b16277d;flex-wrap:wrap;gap:7px 22px;font-size:12px}
      .at50-progress{gap:14px}
      .at50-done{font-size:13px;font-variant-numeric:tabular-nums;font-weight:600}
      .at50-meter{display:flex;gap:3px;width:clamp(84px,14vw,180px)}
      .at50-meter i{flex:1;height:5px;border-radius:2px;background:var(--tone)}
      .at50-meter i[data-tone=wait]{background:#34455d}
      .at50-zoom{margin-inline-start:auto;gap:2px;background:#101d31;border:1px solid #30415a;border-radius:8px}
      .at50-zoom .at50-control:nth-child(2){font:12px ui-monospace,Consolas,monospace;width:48px}
      .at50-dialog .at50-surface{overscroll-behavior:contain;flex:1;min-height:154px;
        background:radial-gradient(ellipse at 50% 50%,#133c6c33,transparent 75%),
          radial-gradient(var(--dots) .95px,transparent 1px) center/18px 18px,var(--canvas)}
      .at50-dialog .at50-node{border-radius:13px;justify-content:space-between;padding:12px 14px 13px;gap:5px;
        box-shadow:inset 0 1px #fff1,0 7px 16px #0002;border-color:color-mix(in srgb,var(--rim) 43%,var(--hair))}
      .at50-dialog .at50-node[data-tone=running]{border-color:var(--run);box-shadow:inset 0 0 22px #42cdff0c,0 0 18px #23c6ff24}
      .at50-dialog .at50-node[data-relation=selected]{background:linear-gradient(120deg,#154162,#14294a);box-shadow:0 0 0 3px #3ccdfa40,0 0 28px #2cbaff40}
      .at50-dialog .at50-id{justify-content:space-between;gap:8px}
      .at50-dialog .at50-id>.at9-ell{color:#bbd0ea;background:#93beff17;border-radius:5px;padding:2px 6px;min-width:22px;text-align:center}
      .at50-dialog .at50-title{display:-webkit-box;overflow:hidden;-webkit-line-clamp:2;-webkit-box-orient:vertical;
        font-size:14px;font-weight:600;line-height:1.45;overflow-wrap:anywhere;white-space:normal}
      .at50-person{font-size:12px;min-height:20px;gap:6px}
      .at50-tag{margin-inline-start:auto;font-size:11px;white-space:nowrap}
      .at50-dialog .at50-trace{stroke-width:1.8}
      .at50-dialog .at50-trace[data-tone=running]{filter:drop-shadow(0 0 4px #3ccffb66)}
      .at50-player{border-top:1px solid var(--hair);gap:5px;padding-block:12px}
      .at50-player time{font:12px ui-monospace,Consolas,monospace;color:var(--run)}
      .at50-wrap .at50-dialog .at50-player input[type=range]{appearance:auto;accent-color:var(--run);flex:1;width:auto;min-width:32px;
        margin:0 10px;cursor:pointer;border:0;box-shadow:none;background:none;padding:0;height:20px}
      .at50-player .at50-control:nth-child(2){border:1px solid #42d8ff55;color:var(--run);background:#42d8ff12}
      .at50-inspect{border-top:1px solid var(--hair);padding-block:12px;background:#101d30;max-height:27dvh;overflow:auto}
      .at50-inspect :is(.at50-hint,.at50-info){padding:0;min-height:30px}
      .at50-inspect .at50-info{font-size:13px}
      .at50-inspect .at50-text{max-height:76px}
      @container at50-wide (max-width:670px){
        .at50-dialog :is(.at50-head,.at50-ribbon,.at50-player,.at50-inspect){padding:10px 12px}
        .at50-dialog .at50-head strong{font-size:14px}
        .at50-dialog :is(.at50-meter,.at50-mark,.at50-muted){display:none}
        .at50-dialog .at50-ribbon{gap:4px 10px}
        .at50-dialog .at50-player{flex-wrap:wrap;gap:2px}
        .at50-wrap .at50-dialog .at50-player input[type=range]{order:-1;flex-basis:100%;margin:0}
        .at50-player time{margin-left:auto}
      }
      .at26-file{font-size:12px;opacity:.8;overflow-wrap:anywhere}
      .at26-controls{padding:9px 0;margin-top:8px;border-top:1px solid var(--at9-border)}
      .at26-controls .at9-subtle{white-space:normal;overflow-wrap:anywhere}
      .at26-controls .at9-links button{font-size:13px}
      .at26-guide{padding:5px 10px 8px;font-size:12px;line-height:1.5;color:var(--at9-dim)}
      .at18-menu hr{margin:5px 4px;border:0;border-block-start:1px solid var(--at9-border)}
      .at18-menu .at18-choice{display:block;padding:7px 12px;font:inherit;font-size:14px;text-align:start;border:0;background:none;color:inherit;cursor:pointer;width:100%;border-radius:7px}
      .at18-menu .at18-choice:hover,.at18-menu .at18-choice:focus-visible{background:var(--at9-wash)}
      .at18-menu .at18-choice.danger{color:var(--at9-warn)}
      .at18-quote{border-inline-start:3px solid var(--at9-sea);padding-inline-start:9px;max-height:8em;overflow:auto;color:var(--at9-dim);white-space:pre-wrap}
      .at18-palette{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:1px;padding:2px 0}
      .at18-palette button{font:18px/32px "Segoe UI Emoji","Apple Color Emoji",emoji;padding:0;background:none;border-radius:8px}
      .at18-palette button:hover,.at18-palette button[aria-checked=true]{background:var(--at9-pale)}
      .at18-palette button[aria-checked=true]{box-shadow:inset 0 0 0 1px var(--at9-sea)}
      .at38-fileMenu .at18-choice img{width:16px;height:16px;vertical-align:middle;margin-inline-end:8px}
      .at18-removed{color:var(--at9-dim);font-size:12px;text-align:center;margin:10px auto}
      [data-at18-hidden]>[data-slot="conversation.chat.node"],[data-at18-hidden]>.at-native-sender{display:none!important}
      .at18-board{border-top:1px solid var(--at9-border);padding:10px 0 5px;margin-top:14px}
      .at19-tree{--rail:color-mix(in srgb,var(--at9-sea) 18%,var(--at9-border));--branch:28px;border-top:none;margin-top:0;padding:12px 0 0;min-width:0}
      .at19-tree svg:not(.at50-wires){width:15px;height:15px;fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round;stroke-width:1.8;flex:none}
      .at19-tree .at19-chains:not([hidden]){padding-top:6px}
      .at19-tree .at64-policy{margin:0 2px 8px;min-width:0;font-size:13px}
      .at19-tree .at64-policy>summary{display:flex;align-items:center;gap:6px;flex-wrap:wrap;cursor:pointer;
        padding:7px 9px;background:var(--at9-wash);border-radius:9px;list-style:none}
      .at19-tree .at64-policy>summary>strong{font-size:13px;color:var(--at9-sea)}
      .at19-tree .at64-policy>summary>svg{margin-inline-start:auto}
      .at19-tree .at64-policy[open]>summary>svg{transform:rotate(90deg)}
      .at64-policy .at26-fields{padding:9px 8px 5px;gap:9px}
      .at64-policy .at9-row{flex-wrap:wrap;gap:6px}
      .at97-progress,.at97-stage,.at97-round{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;overflow-wrap:anywhere;padding:10px 12px;border-radius:10px;background:var(--at9-wash)}
      .at97-progress{background:none;padding:6px 0 10px}
      .at97-round{margin:8px 10px}
      .at97-stage{background:var(--at9-pale)}
      :is(.at64-policy,.at97-progress) .at64-options{display:flex;flex-wrap:wrap;gap:3px;padding:3px;background:var(--at9-wash);border-radius:9px}
      .at9 :is(.at64-policy,.at97-progress) .at64-options button{font-size:13px;padding:4px 9px;color:inherit;border-radius:7px}
      .at9 :is(.at64-policy,.at97-progress) .at64-options button[aria-pressed=true]{color:var(--at9-sea);background:var(--at9-pale);font-weight:650}
      .at64-policy .at26-fields label{align-items:center}
      .at64-policy input[type=checkbox]{appearance:none;border:0;padding:3px;width:35px;height:21px;border-radius:14px;
        background:light-dark(#8b959c,#737b81);cursor:pointer;display:flex;align-items:center}
      .at64-policy input[type=checkbox]::before{content:'';display:block;width:15px;height:15px;border-radius:50%;background:light-dark(#fff,#20262a)}
      .at64-policy input[type=checkbox]:checked{background:var(--at9-sea);justify-content:flex-end}
      @media(forced-colors:active){.at64-policy input[type=checkbox]{appearance:auto}.at64-policy input[type=checkbox]::before{display:none}}
      .at19-tree .at19-chain{border:1px solid var(--at9-border);border-radius:12px;overflow:hidden}
      .at19-chain+.at19-chain{margin-top:10px}
      .at19-tree .at63-plan{min-width:0;gap:7px;padding:10px 12px;overflow-wrap:anywhere}
      .at19-tree .at19-chains>.at63-plan{padding:0 4px 9px}
      .at19-tree .at63-plan .at9-links{margin:0;flex-wrap:wrap}
      .at19-tree .at63-plan .at9-links button{font-size:13px}
      .at19-tree .at63-plan .at9-primary{padding:7px 12px;border-radius:8px}
      .at19-tree .at63-prior{background:var(--at9-wash);padding:8px 10px;border-radius:9px;color:var(--at9-sea);font-size:13px}
      .at65-ordinary{min-width:0;padding:10px 12px 0}
      .at65-ordinary .at65-metrics{font-size:11.5px;line-height:16px;color:var(--idle);font-variant-numeric:tabular-nums}
      .at65-ordinary .at65-peek{display:inline-flex;align-items:center;color:var(--trace,var(--run));gap:2px}
      .at65-ordinary .at65-peek .ico{width:13px;height:13px}
      .at65-ordinary [aria-expanded=true] .at65-peek .ico{transform:rotate(180deg)}
      .at65-ordinary .at50-wrap>.at65-detail{border-top:1px solid var(--hair);padding:7px 12px}
      .at65-detail .at65-summary{display:grid;grid-template-columns:minmax(0,1fr);gap:3px}
      .at65-detail .at50-muted{white-space:normal;overflow-wrap:anywhere}
      .at66-actions{align-items:center;display:flex;flex-wrap:wrap;gap:2px 10px;min-width:0}
      .at9 :is(.at66-actions,.at65-detail .at55-head) .at9-link{padding:3px 0;font-size:12.5px;white-space:nowrap}
      .at66-actions .at37-actions,.at65-detail .at37-actions{order:2;flex:none}
      .at66-actions .at37-original,.at65-detail .at37-original{order:-1}
      .at66-actions .at55-toggle,.at65-detail .at55-toggle{flex:none}
      .at50-wrap .at50-node[data-current=true]{background:linear-gradient(125deg,color-mix(in srgb,var(--run) 12%,transparent),transparent 80%),var(--tile);border:2px solid var(--run)}
      .at50-wrap .at50-node[data-current=true][data-relation=other]{opacity:1}
      .at66-stage{border-inline-start:2px solid var(--at9-sea);padding-inline-start:9px}
      .at76-flow{grid-template-columns:minmax(0,1fr);font-variant-numeric:tabular-nums}
      .at76-heading strong{font-size:15px;line-height:1.5}
      .at76-progress{font-size:12px;color:var(--flow-blue);margin-bottom:2px;font-weight:550}
      .at76-track{padding:5px 9px;background:var(--at9-pale);color:var(--at9-sea);border-radius:8px}
      .at9 .at76-flow button.at76-nav{font-size:12.5px;white-space:nowrap;color:var(--at9-sea);font-weight:550}
      .at76-rounds{min-width:0;border:1px solid var(--at9-border);border-radius:10px}
      .at76-rounds>.at9-row{padding:9px 11px}
      .at9 .at76-flow .at76-expand{display:flex;width:100%;padding:7px 10px;gap:6px;color:var(--at9-sea);font-weight:550}
      .at9 .at76-flow .at76-round{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;gap:7px;width:100%;border-radius:0;
        padding:10px;border-top:1px solid var(--at9-border)}
      .at76-rounds .at76-round:last-child{border-radius:0 0 10px 10px}
      .at76-ordinal{font-weight:550;font-size:12px;white-space:nowrap;color:var(--flow-blue)}
      .at76-brief{display:-webkit-box;overflow:hidden;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere}
      .at76-round .at76-about{min-width:0}
      .at76-round .at76-tone{font-size:12px;max-width:6em;color:var(--at9-dim)}
      .at76-round .at76-tone[data-tone=done]{color:var(--at9-sea)}
      .at76-round .at76-tone[data-tone=running]{color:var(--flow-blue)}
      .at76-round .at76-tone[data-tone=error]{color:var(--at9-warn)}
      .at76-rounds>:is(.at9-subtle,.at9-error){padding:5px 10px}
      .at9.at-step-focus{display:flex;align-items:center;gap:10px;flex:0 0 100%;box-sizing:border-box;margin-block:5px;border-radius:9px;padding:6px 10px;background:var(--at9-pale);text-align:start}
      .at-step-focus strong{color:var(--at9-sea);font-size:14px}
      .at-step-focus button,.at-step-focus .at9-role{flex:none;white-space:nowrap}
      .at-step-focus .at9-error,.at-step-review .at9-error{margin:0}
      .at-step-review{grid-template-columns:minmax(0,1fr);gap:5px;border:1px solid var(--at9-border);border-radius:10px;padding:8px 10px}
      .at-step-review>.at9-row>strong,.at-step-review summary{color:var(--at9-sea)}
      .at-step-review summary{cursor:pointer;font-weight:550;padding-block:4px}
      .at-step-review details{min-width:0;border-top:1px solid var(--at9-border)}
      .at-step-preview{max-height:40dvh;overflow:auto;overscroll-behavior:contain;background:var(--at9-wash);padding:6px 10px;border-radius:7px}
      .at-step-preview .at38-markdown{font-size:13px}
      .at-step-preview :is(h1,h2,h3){font-size:14px;margin:10px 0 4px}
      .at-step-preview pre{white-space:pre-wrap;overflow-wrap:anywhere}
      .at66-proposal{padding:10px;background:var(--at9-wash);border:1px solid var(--at9-border);border-radius:10px}
      .at66-proposal textarea{width:100%;min-height:64px;resize:vertical}
      .at66-proposal .at9-error{margin:0}
      .at66-saved{display:grid;gap:6px;grid-template-columns:minmax(0,1fr)}
      .at66-saved select{min-width:0;max-width:100%}
      .at66-actions strong{order:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
      .at65-detail :is(.at65-warning,.at55-log:has(.at55-history)){flex-basis:100%}
      .at65-ordinary .at50-dialog{--at9-sea:var(--run);--at9-dim:var(--idle);--at9-warn:var(--bad);--at9-border:var(--hair)}
      .at65-stage{min-width:0;border-top:1px solid var(--at9-border);padding-top:10px}
      .at65-tabs{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
      .at65-tabs:before{content:"分步查看";font-size:12px;color:var(--at9-dim);margin-right:4px}
      .at19-tree .at65-tabs button{cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:4px 9px;
        background:var(--at9-wash);font:500 12px/1.6 system-ui;border:1px solid transparent;color:var(--at9-dim);border-radius:7px}
      .at19-tree .at65-tabs button:is([aria-pressed=true],:hover){color:var(--at9-sea);border-color:color-mix(in srgb,var(--at9-sea) 32%,transparent);background:var(--at9-pale)}
      .at65-assign{padding:8px 10px;background:var(--at9-wash);border-radius:10px}
      .at65-person{display:grid;gap:6px;min-width:0}
      .at65-alert{padding:6px 8px;font-size:12px}
      .at50-wrap .at50-node[data-boundary]{background:var(--canvas);border-style:dashed;cursor:default;box-shadow:none}
      .at50-wrap .at50-node .at50-label{overflow:hidden;max-width:78%;text-overflow:ellipsis}
      .at50-wrap .at50-node .at50-label .ico{flex:none}
      .at50-wrap>.at50-surface .at50-node{padding:9px 10px;gap:3px;justify-content:flex-start;border-radius:10px}
      .at50-wrap>.at50-surface .at50-id{justify-content:space-between;font:600 12px/1.45 system-ui}
      .at50-wrap>.at50-surface .at50-title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;
        font-size:13px;font-weight:600;line-height:1.35;text-align:start;white-space:normal;overflow:hidden;overflow-wrap:anywhere}
      .at50-wrap .at50-node .at50-person{margin-top:auto;overflow:hidden;flex:none}
      .at50-wrap .at50-node .at50-person img{flex:none}
      .at50-wrap .at65-action{font-size:11.5px;line-height:16px;color:var(--tone);min-height:16px}
      .at50-wrap .at50-summary strong{max-width:60%}
      .at50-wrap>.at50-surface{max-height:min(54dvh,438px)}
      .at50-wrap [data-tone=running].at50-node{box-shadow:0 0 0 2px color-mix(in srgb,var(--run) 12%,transparent),0 3px 14px #2388f819}
      @media(prefers-reduced-motion:no-preference){
        .at50-node[data-tone=running] .at50-label .ico{animation:at65-pulse 1.8s ease-in-out infinite}
      }
      @keyframes at65-pulse{50%{opacity:.48;transform:scale(1.14)}}
      .at19-tree .at63-graph summary{font-size:13px;cursor:pointer;color:var(--at9-sea);padding-block:4px}
      .at19-tree .at63-graph{min-width:0;border-top:1px solid var(--at9-border);padding-top:6px}
      .at19-tree [hidden]{display:none!important}
      .at19-tree .at19-root{display:flex;width:100%;min-width:0;text-align:start;align-items:flex-start;gap:9px;cursor:pointer;
        padding:11px 12px;background:color-mix(in srgb,currentColor 3%,transparent);font:inherit;color:inherit;border:none}
      .at19-tree .at19-root:hover{background:var(--at9-wash)}
      .at19-personal{position:relative}
      .at19-tree .at19-personal .at19-root{padding-inline-start:47px}
      .at19-tree .at19-personal button.at-self-chain{position:absolute;z-index:1;top:11px;left:11px;display:grid;place-items:center;
        padding:0;background:none;border:0;border-radius:7px;cursor:pointer}
      .at19-tree .at19-personal .at-self-chain:is(:hover,:focus-visible){box-shadow:0 0 0 2px var(--at9-sea)}
      .at19-tree .at19-root:focus-visible{outline:2px solid var(--at9-sea);outline-offset:-2px}
      .at19-root>img{margin-top:1px}
      .at19-tree .at19-body{display:block;min-width:0;flex:1;line-height:1.5}
      .at19-tree .at19-line{display:flex;align-items:center;gap:6px;min-width:0;min-height:21px}
      .at19-line strong{font-size:13.5px;font-weight:600}
      .at19-line .at9-role{flex:none}
      .at19-tree .at19-stamp{font-size:11.5px;color:var(--at9-dim);flex:none}
      .at19-tree .at19-message{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:13px;margin-top:2px;line-height:1.55}
      .at19-root[aria-expanded=false] .at19-message{-webkit-line-clamp:1}
      .at19-tree .at19-line>.ico{color:var(--at9-dim);height:13px;width:13px}
      .at19-tree .at19-summary{margin-inline-start:auto;display:flex;align-items:center;gap:6px;font-size:11.5px;white-space:nowrap;color:var(--at9-dim)}
      .at19-tree .at19-summary svg{width:14px;height:14px}
      .at19-tree .at19-status{display:inline-flex;align-items:center;gap:5px;flex:none;font-size:11.5px;line-height:1.6;margin-inline-start:auto;white-space:nowrap;color:var(--at9-dim)}
      .at19-tree .at19-status:before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
      .at19-tree .at19-status.done,.at19-tree .at19-note{color:var(--at9-sea)}
      .at19-tree .at19-status.running,.at19-tree .at19-status.recovering{color:light-dark(#2762be,#92c5ff)}
      .at19-tree .at19-status.running:before{box-shadow:0 0 0 3px color-mix(in srgb,currentColor 13%,transparent)}
      .at19-tree .at19-status.approval{color:light-dark(#996116,#eeb35c)}
      .at19-tree .at19-status:is(.failed,.interrupted,.blocked,.rejected),.at19-tree .at19-failure{color:var(--at9-warn)}
      .at19-tree .at19-info{border-top:1px solid var(--at9-border);padding:11px 13px 12px}
      .at19-tree .at19-info .at9-taskBody{padding:0;border:0;margin:0}
      .at19-tree .at19-info .at9-result{margin-top:6px}
      .at19-tree .at19-info .at9-plain{max-height:24dvh;overflow:auto}
      .at19-tree .at19-info .at9-small{margin:6px 0}
      .at19-tree .at19-info .at9-links{margin-top:8px}
      .at19-tree .at19-detailHead{flex-wrap:wrap}
      .at19-tree .at19-progress{font-size:12px;color:var(--at9-dim);margin:8px 0}
      .at19-tree .at19-progress summary{cursor:pointer;color:var(--at9-sea)}
      .at19-tree .at19-progress time{font-variant-numeric:tabular-nums;margin-inline-end:6px}
      .at19-tree .at19-status.waiting{color:light-dark(#7054af,#c8acff)}
      .at19-root .at19-status{background:color-mix(in srgb,currentColor 8%,transparent);border-radius:7px;padding:1px 7px}
      .at19-chain>.at26-controls{padding:7px 10px;margin:0}
      .at19-chain>.at26-controls>.at9-links{justify-content:flex-end;gap:4px;margin:0;color:inherit}
      .at19-chain>.at26-controls>.at9-links button{font-size:12px;font-weight:500;color:color-mix(in srgb,currentColor 74%,transparent);padding:4px 8px;gap:4px}
      .at19-chain>.at26-controls>.at9-links button:is(:hover,:focus-visible){color:var(--at9-sea);background:var(--at9-pale)}
      .at19-chain>.at26-controls>.at9-links .at31-halt:is(:hover,:focus-visible){color:var(--at9-warn);background:color-mix(in srgb,currentColor 8%,transparent)}
      .at19-chain>.at26-controls>.at9-links .ico{width:14px;height:14px}
      @container at-native (max-width:420px){
        .at19-tree{--branch:26px}
        .at19-tree .at19-root{padding-inline:9px}
        .at19-tree .at19-line{gap:4px}
        .at19-tree .at19-line .at9-role{max-width:32%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      }
      @container at-native (max-width:320px){
        .at19-tree .at19-stamp{display:none}
        .at19-tree .at19-root .at19-line{flex-wrap:wrap}
        .at19-chain>.at26-controls{padding-inline:5px}
        .at19-chain>.at26-controls>.at9-links button{padding-inline:4px}
      }
      .at18-board .at9-ell{display:block}
      .at18-anchor{max-height:10em;overflow:auto;white-space:pre-wrap}
      .at-native-sender,.at-native-dock{display:flex;align-items:center;gap:8px;color:inherit;font:600 14px/1.4 system-ui;border:0;background:none;padding:0;margin:0 0 7px;text-align:left;overflow-wrap:anywhere}

      .at50-wrap button.at50-node[data-boundary]{cursor:pointer}
      .at50-wrap .at97-source .at50-text{white-space:pre-wrap;overflow-wrap:anywhere;max-height:12em;overflow:auto}
      [data-chat-flow-kind="assistant-step"]:has(> .at-native-sender):not(:has(> [data-slot="conversation.chat.node"]:empty)){padding-inline-start:50px;position:relative}
      [data-chat-flow-kind="assistant-step"]:has(> [data-slot="conversation.chat.node"]:empty)>.at-native-sender{display:none}
      [data-chat-flow-kind="assistant-step"]>.at-native-sender{min-height:25px;position:relative}
      .at-native-sender span,.at-native-sender img{position:absolute;inset-inline-start:-50px;top:0}
      .at-native-sender span,.at-native-sender img{display:grid;place-items:center;width:38px;height:38px;border-radius:10px;font-size:24px;object-fit:cover;flex:none}
      .at-native-sender small{font-size:12px;color:light-dark(#137964,#63d1ae);background:#15987916;padding:3px 7px;border-radius:5px}
      button.at-native-sender,.at-native-dock button{cursor:pointer}
      .at9{--at9-sea:light-dark(#0b735f,#72dfc4);--at9-dim:color-mix(in srgb,currentColor 63%,transparent);--at9-wash:color-mix(in srgb,currentColor 4%,transparent);--at9-border:color-mix(in srgb,currentColor 13%,transparent);--at9-pale:light-dark(#e8f5ef,#163d35);--at9-warn:light-dark(#ac4636,#ffab9f);font:13px/1.58 system-ui,"Microsoft YaHei",sans-serif;font-weight:400;overflow-wrap:anywhere;color:inherit;min-width:0}
      .at9:is(.at9-message,.at9-side),.at9-question,.at9-speech,.at9-side *{box-sizing:border-box}
      .at9-row,.at9-byline,.at9-links,.at9-sideFoot,.at9-person,.at9-state,.at9-file{display:flex;align-items:center;gap:7px;min-width:0}
      .at9-fill{flex:1;min-width:0}.at9-ell{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
      .at9 .at9-subtle,.at9-byline time,.at9-links,.at9-count{font-size:12px;color:var(--at9-dim)}
      .at9 .at9-subtle{font-weight:400;line-height:1.6}
      .at9 .at9-role,.at9 .at9-count{font-size:11px;background:var(--at9-wash);border-radius:5px;padding:1px 6px;color:var(--at9-dim);font-weight:500}
      .at9 .at9-state{font-size:11.5px;color:var(--at9-dim);gap:4px;white-space:nowrap}
      .at9 .eq{display:inline-flex;align-items:center;gap:2px;height:12px}
      .at9 .eq i{display:block;background:currentColor;border-radius:2px;width:2px;height:7px;animation:at9-wave 1.2s ease-in-out infinite}
      .at9 .eq i:nth-child(2){animation-delay:-.6s;height:11px}
      .at9 .eq i:nth-child(3){animation-delay:-.3s;height:9px}
      .at9 .eq i:nth-child(4){animation-delay:-.9s;height:6px}
      @keyframes at9-wave{0%,100%{transform:scaleY(.65)}50%{transform:scaleY(1.18)}}
      @media(prefers-reduced-motion:reduce){.at9 .eq i{animation:none}}
      .at9 .at9-state.done,.at9 .at9-state.running,.at9 .at9-state.recovering{color:var(--at9-sea)}
      .at9 .at9-state.approval{color:light-dark(#945a12,#ffbc6b)}
      .at9 .at9-state.blocked,.at9 .at9-state.interrupted,.at9 .at9-state.failed{color:var(--at9-warn)}
      .at9 .at9-error{color:var(--at9-warn);font-size:12px;font-weight:400;white-space:pre-wrap;overflow-wrap:anywhere;margin:7px 0}
      .at9 .at9-plain{display:block;white-space:pre-wrap;overflow-wrap:anywhere}
      .at9 .at9-small{font-size:12.5px;line-height:1.6;white-space:pre-wrap}
      .at9 :is(.at9-face,.at9-link,.at9-icon,.at9-at,.at9-primary,.at9-action,.at9-taskTitle,.at9-launch,.at9-toggle,.at9-mention){cursor:pointer;border:0;background:transparent;color:inherit;font:inherit;display:inline-flex;align-items:center;justify-content:center;gap:5px;text-align:start;border-radius:8px;padding:6px 9px;transition:background .15s}
      .at9 :is(.at9-face,.at9-link,.at9-icon,.at9-at,.at9-primary,.at9-action,.at9-taskTitle,.at9-launch,.at9-toggle,.at9-mention):focus-visible,.at9-side :is(input,textarea):focus-visible{outline:2px solid var(--at9-sea);outline-offset:2px}
      .at9 :is(.at9-face,.at9-link,.at9-icon,.at9-at,.at9-action,.at9-taskTitle,.at9-launch,.at9-toggle,.at9-mention):hover{background:var(--at9-wash)}
      .at9 :is(.at9-launch,.at9-primary,.at9-at,.at9-action):disabled{opacity:.5;cursor:default}
      .at9 .at9-primary{background:light-dark(#147a66,#148775);color:white;min-height:32px;font-weight:550;white-space:nowrap;padding:6px 12px}
      .at9 .at9-primary:hover:not(:disabled){background:#116c5b}
      .at9 .at9-wide{width:100%;margin-top:12px}
      .at9 .at9-icon{width:27px;height:27px;padding:3px;color:var(--at9-dim)}
      .at9 .at9-action{border:1px solid var(--at9-border)}
      .at9 .at9-link{padding:2px 4px;font-size:12px;color:var(--at9-sea)}
      :is([data-chat-flow-kind="turn-trigger"],[data-chat-flow-kind="context"]):has(> .at41-reply)>[data-slot="conversation.chat.node"]{display:none!important}
      .at9.at41-reply{padding:6px 10px;background:var(--at9-wash);border-radius:9px}
      .at41-reply .at9-subtle{white-space:nowrap}
      .at41-reply .at9-link{min-width:0}
      .at9 .at9-at{background:var(--at9-pale);color:var(--at9-sea);font-size:14px;font-weight:600;padding:2px 7px}
      .at9 .at9-face{padding:0;flex:none}
      .at9-side .ico,.at9-file .ico{display:block;flex:none;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
      .at9.at-native-dock{box-sizing:border-box;width:calc(100% - 2 * var(--dsh-composer-side-clearance,16px));max-width:var(--dsh-composer-card-max-width,872px);margin-inline:auto;text-align:start}
      .at9.at-native-dock:empty{display:none}
      .at9.at-native-dock:has(>.at79-scope){flex-wrap:wrap}
      .at79-scope{display:grid;width:100%;min-width:0;gap:4px;font-weight:400;box-sizing:border-box}
      .at79-scope .at79-row{display:flex;min-width:0;gap:4px;align-items:center;flex-wrap:wrap;padding-inline:4px}
      .at79-scope button.at9-link{font-size:13px;display:inline-flex;align-items:center;gap:5px;min-width:0;padding:5px 7px}
      .at79-scope .at79-choices{display:grid;min-width:0;gap:2px;max-height:min(42vh,340px);overflow:auto;border:1px solid var(--at9-border);background:light-dark(#fff,#1d2020);border-radius:12px;padding:7px}
      .at79-scope .at79-choice{display:flex;align-items:center;justify-content:flex-start;gap:8px;color:inherit;min-width:0;width:100%;padding:8px;border-radius:8px;text-align:left;font-size:13px}
      .at79-scope .at79-choice[aria-pressed=true],.at79-scope .at79-choice:hover{background:var(--at9-pale);color:var(--at9-sea)}
      .at79-choice .at9-fill{display:grid;gap:2px;overflow-wrap:anywhere;white-space:normal}
      .at79-choice .at9-subtle{white-space:normal}
      .at79-scope .at79-title{padding:4px 7px;display:flex;align-items:center;justify-content:space-between;font-size:13px;font-weight:600}
      .at79-scope .at79-state{flex:none;font-size:12px;color:var(--at9-sea)}
      .at79-scope .at79-choice .ico,.at9 .at79-clear .ico{flex:none;width:16px;height:16px;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;fill:none}
      .at9.at-tools .at-tool.at79-clear{padding:0;width:23px;margin-inline-start:-3px}
      .at79-scope .at79-choice{border:0;background:none;box-sizing:border-box;cursor:pointer}
      .at79-prompt{display:inline-flex;align-items:center;font-weight:550;font-size:.9em;border-radius:6px;padding:1px 6px;margin-inline-end:6px;background:light-dark(#def3ed,#193d34);color:light-dark(#006c57,#7fdbc2)}
      @media(pointer:coarse){.at79-scope button,.at79-scope button.at9-link{min-height:44px}}
      .at9.at-native-dock:has(>.at55-leader,>.at75-back,>.at-step-focus){flex-wrap:wrap}
      .at9.at-native-dock>.at75-back{flex:0 0 100%;box-sizing:border-box;flex-wrap:wrap;font-weight:400}
      .at75-back .at75-linked{flex:1 0 100%;box-sizing:border-box;min-width:0;padding:4px}
      .at75-linked>.at9-row{flex-wrap:wrap;gap:3px 7px;margin-bottom:3px}
      .at75-linked .at9-ell{max-width:9em}
      .at75-linked summary{cursor:pointer;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
      .at75-back .at75-return{margin-inline-start:auto}
      .at9.at55-leader{flex:1 0 100%;min-width:0;width:100%;box-sizing:border-box;margin:6px 0 3px;font:400 13px/1.6 system-ui;text-align:left;color:light-dark(#526068,#bdc8ca)}
      .at55-leader>summary{display:flex;align-items:center;gap:10px;max-width:100%;width:fit-content;cursor:pointer;list-style:none;border-radius:6px;padding:2px 4px}
      .at55-leader>summary::-webkit-details-marker{display:none}
      .at55-leader>summary:hover{background:var(--at9-wash)}
      .at55-phase:before{content:'';display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:9px;background:currentColor;vertical-align:2px}
      .at55-leader:not(.at55-finished) .at55-phase{color:var(--at9-sea)}
      .at55-leader.at55-approval .at55-phase{color:light-dark(#985314,#edb66d)}
      .at55-time,.at55-open,.at55-content{font-size:12px;font-variant-numeric:tabular-nums}
      .at55-open{white-space:nowrap}
      .at55-open:after{content:'›';display:inline-block;margin-left:5px}
      .at55-leader[open] .at55-open:after{transform:rotate(90deg)}
      .at55-content{padding:3px 12px;margin:4px 7px;border-left:1px solid var(--at9-border);overflow-wrap:anywhere}
      .at55-content ol{list-style:none;margin:3px 0;padding:0;max-height:180px;overflow:auto}
      .at55-content time{display:inline-block;margin-right:10px;min-width:74px}
      .at55-first{color:var(--at9-sea)}
      .at9.at-native-dock:has(>.at40-busy,>.at43b){flex-wrap:wrap}
      .at9.at-native-dock:has(>.at43b){gap:2px}
      .at43b{container:at43b / inline-size;flex:0 0 100%;min-width:0;box-sizing:border-box;background:light-dark(#f5f6f6,#282b2c);border-radius:11px;padding:3px 5px;font-size:12px;line-height:1.5}
      .at43b .ico{flex:none;width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
      .at43b .at43b-head,.at43b .at43b-row,.at43b .at43b-actions{display:flex;align-items:center;gap:5px;min-width:0}
      .at43b .at43b-actions{flex-wrap:wrap;gap:4px 7px}
      .at43b button{white-space:nowrap;min-height:28px}
      .at43b button.at9-action,.at43b button.at9-primary{padding:3px 9px}
      .at43b button.at9-link{padding:3px 6px;gap:3px}
      .at43b button.at9-taskTitle{min-width:0;flex:1;justify-content:start;padding:4px 5px;gap:7px;line-height:1.45}
      .at43b button.at43b-toggle{font-weight:600;color:inherit}
      .at43b button.at43b-note{background:var(--at9-pale);font-weight:550}
      .at43b button.at43b-extend{background:light-dark(#fff1dc,#452a13);color:light-dark(#884105,#ffce98);font-weight:600}
      .at43b button.at43b-stop{color:var(--at9-warn)}
      .at43b button:disabled{opacity:.55;cursor:default}
      .at43b .at43b-row{flex:1;gap:3px}
      .at43b .at43b-row b{max-width:26%;font-weight:600}
      .at43b .at43b-time{font-variant-numeric:tabular-nums;color:var(--at9-dim);font-size:11.5px}
      .at43b .at43b-list,.at43b .at43b-controls{max-height:min(24dvh,188px);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
      .at43b .at43b-list .at43b-row,.at43b .at43b-controls{border-top:1px solid var(--at9-border);padding-block:2px}
      .at43b .at43b-controls{display:grid;gap:5px;padding:6px 5px}
      .at43b .at43b-controls select{font:inherit;padding:4px;min-width:0;max-width:100%;background:transparent;color:inherit;border:1px solid var(--at9-border);border-radius:6px}
      .at43b [data-open=true] .at43b-task{max-height:4.4em;overflow:auto;white-space:pre-wrap;text-overflow:clip}
      .at43b .at43b-id{color:var(--at9-dim);font:11px/1.5 ui-monospace,monospace;user-select:all}
      .at43b .at9-error{margin:3px 6px}
      .at43b .at43b-level,.at43b [data-state=paused],.at43b [data-state=stopping]{color:light-dark(#955707,#fdc17c)}
      @container at43b (max-width:570px){
        .at43b .at43b-head{flex-wrap:wrap;gap:0 3px}
        .at43b .at43b-head>.at43b-row{flex-basis:100%;order:1}
        .at43b .at43b-all{margin-inline-start:auto}
        .at43b .at43b-row button.at9-taskTitle{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;gap:1px 5px}
        .at43b .at43b-row .at43b-task{grid-column:1/-1;grid-row:2}
        .at43b .at43b-row b{max-width:100%}
        .at43b .at43b-row button.at9-taskTitle:has(.at43b-level){grid-template-columns:auto minmax(0,1fr) auto auto auto}
        .at43b .at43b-level span{display:none}
        .at43b .at43b-level{font-size:11px;padding:0 4px;border-radius:4px;background:var(--at9-wash)}
      }
      @container at43b (max-width:300px){
        .at43b button.at9-link{padding-inline:3px}
        .at43b .at43b-row .at43b-face{display:none}
        .at43b .at43b-row button.at9-taskTitle{grid-template-columns:minmax(0,1fr) auto auto}
        .at43b .at43b-row button.at9-taskTitle:has(.at43b-level){grid-template-columns:minmax(0,1fr) auto auto auto}
      }
      .at40-busy{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;width:100%;padding:3px 6px;box-sizing:border-box}
      .at40-busy .at9-subtle{flex:1 1 210px;min-width:0}
      .at40-busy .at9-action{color:var(--at9-sea);background:var(--at9-pale);border-color:transparent;font-weight:550;padding:4px 10px}
      .at42-work{width:100%;min-width:0;padding:5px 6px 7px;box-sizing:border-box}
      .at42-work .at9-row{flex-wrap:wrap;gap:5px}
      .at42-work .at9-row strong{max-width:40%;font-size:12px}
      .at42-work .at9-action{font-size:12px;padding:4px 9px}
      .at42-work .at9-action[aria-pressed=true]{background:var(--at9-pale);color:var(--at9-sea);border-color:transparent;font-weight:600}
      .at42-work .at9-action[aria-expanded=true]{border-color:var(--at9-sea)}
      .at42-work .at9-error{margin:3px 0}
      .at42-work .at42-list{margin-top:5px;max-height:min(25dvh,184px);overflow:auto;overscroll-behavior:contain;border:1px solid var(--at9-border);border-radius:10px}
      .at42-order{display:flex;align-items:center;min-width:0;padding:3px 6px;gap:6px}
      .at42-order+.at42-order,.at42-list details{border-top:1px solid var(--at9-border)}
      .at42-order .at9-taskTitle{min-width:0;flex:1;display:block;font-size:12px;padding:4px 6px}
      .at42-order .at9-taskTitle[aria-pressed=true]{background:var(--at9-pale)}
      .at42-order .at9-taskTitle:disabled{cursor:default}
      .at42-order .at9-taskTitle .at9-subtle{font-size:11px}
      .at42-order .at9-taskTitle .at9-plain{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin-top:1px}
      .at42-order .at9-link{flex:none}
      .at42-list summary{font-size:12px;padding:5px 12px;cursor:pointer;color:var(--at9-dim)}
      .at42-target{display:flex;align-items:center;gap:5px;margin-top:4px;min-width:0;font-size:12px}
      .at42-target b{color:var(--at9-sea);font-weight:550}
      .at9-links,.at9-sideFoot,.at9-byline{flex-wrap:wrap}
      .at9.at-tools,.at9.at-head{display:inline-flex;flex:none;align-items:center;gap:3px;vertical-align:middle;white-space:nowrap}
      .at9.at-tools .at-tool,.at9.at-head .at-tool{height:32px;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:0 7px;border-radius:8px;border:0;background:none;cursor:pointer;color:var(--dsw-alias-label-secondary,inherit);font:inherit;font-size:13px;line-height:18px;white-space:nowrap}
      .at9.at-tools .at-tool:hover,.at9.at-head .at-tool:hover,.at9.at-tools .at-tool[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover,var(--at9-wash));color:var(--dsw-alias-label-primary,inherit)}
      .at9 .at-tool:disabled{opacity:.45;cursor:default}
      .at9 .at-tool svg{display:block;flex:none}
      .at9 .at-tool.at-targeted{color:var(--at9-sea)}
      .at9 .at-busy{font-size:11px;color:var(--at9-sea);padding:2px 5px;background:var(--at9-pale);border-radius:5px}
      .at9.at-tools .at9-toggle{width:30px;padding:0}
      .at9.at-native-dock>.at-tools{margin-bottom:5px}
      .at9.at-native-dock>.at9-subtle{padding:4px 8px 6px}
      .at9.at-people{box-sizing:border-box;position:fixed;z-index:100000;overflow:auto;overscroll-behavior:contain;max-width:calc(100vw - 20px);width:308px;padding:5px;border:1px solid var(--dsw-alias-border-l2,var(--at9-border));background:var(--dsw-specific-input-major,light-dark(white,#252729));color:var(--dsw-alias-label-primary,inherit);border-radius:14px;box-shadow:0 6px 26px #0002,0 2px 6px #0001}
      .at-people .at-people-title{padding:6px 9px;font-size:12px;color:var(--at9-dim);display:flex;align-items:center;gap:8px}
      .at-people .at-person{display:flex;align-items:center;text-align:start;font:inherit;gap:10px;color:inherit;cursor:pointer;width:100%;padding:7px 9px;border-radius:9px;background:transparent;border:0;box-sizing:border-box}
      .at-people .at-person:focus,.at-people .at-person:hover{background:var(--dsw-alias-interactive-bg-hover,var(--at9-wash));outline:none}
      .at-people .at-person:focus-visible{box-shadow:inset 0 0 0 1px var(--at9-sea)}
      .at-people .at-person b,.at-people .at-person small{display:block}
      .at-people .at-person b{font-weight:550}
      .at-people .at-person small{color:var(--at9-dim);font-size:11.5px}
      .at-people .at-selected{color:var(--at9-sea);font-weight:550}
      @container (max-width:590px){.at9.at-tools .at-tool,.at9.at-head .at-tool{width:30px;padding:0}.at-tools .at-label,.at-head .at-label,.at-head .at-busy{display:none}}
      @media(max-width:650px){.at9.at-head .at-tool{width:30px;padding:0}.at-head .at-label,.at-head .at-busy{display:none}}
      .at9-inline{max-height:46dvh;height:400px;border:1px solid var(--at9-border);margin-top:10px;border-radius:13px;overflow:hidden}
      .at9-message{width:100%;padding:4px 0 12px;font-size:14px;line-height:1.65}
      .at9-question{display:flex;justify-content:flex-end;margin-bottom:21px}
      .at9-prompt{max-width:86%;font-size:14px;background:var(--at9-wash);padding:11px 16px;border-radius:17px 17px 4px 17px;white-space:pre-wrap;overflow-wrap:anywhere}
      .at9-prompt b{color:var(--at9-sea);font-weight:550}
      .at9-file{font-size:12px;color:var(--at9-dim);margin-top:6px}
      .at9-speech{display:flex;align-items:flex-start;gap:12px}
      .at9-body{flex:1;min-width:0}
      .at9-byline{min-height:27px;gap:8px;margin-bottom:5px;font-size:13.5px}
      .at9-byline time{font-variant-numeric:tabular-nums}
      .at9-links{margin-top:8px;gap:4px 10px}
      .at9-answer{font-size:15px;line-height:1.7;min-width:0;overflow-wrap:anywhere}
      .at9-side{display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;background:transparent;container:at-native / inline-size}
      .at9-sideTop,.at9-sideFoot{padding:15px 16px;border-bottom:1px solid var(--at9-border);flex:none}
      .at9-sideTop>.at9-row>svg{color:var(--at9-sea)}
      .at9-side h2,.at9-side h3{color:inherit;line-height:1.55;font-weight:600;margin:0}
      .at9-side h2{font-size:15px}
      .at9-side h3{font-size:13px;display:flex;align-items:center;gap:8px;margin:19px 0 7px}
      .at9-side .at9-scroll h3:first-child{margin-top:10px}
      .at9-sideFoot{border-bottom:0;border-top:1px solid var(--at9-border);padding:12px 16px;gap:8px}
      .at9-scroll{min-height:0;overflow:auto;flex:1;padding:4px 16px 20px;overscroll-behavior:contain}
      .at9-person{padding:8px 0;gap:10px}
      .at9-person strong{font-size:13px;font-weight:550}
      .at9-sideTop>.at9-subtle{margin-top:3px}
      .at9-empty,.at9-form,.at9-approval,.at9-result{background:var(--at9-wash);border-radius:10px;padding:11px 12px;font-size:12.5px;line-height:1.65;margin-top:9px}
      .at9-empty{color:var(--at9-dim)}
      .at9-form label{font-weight:500;cursor:pointer}
      .at9-form .at9-row{justify-content:space-between;flex-wrap:wrap}
      .at9-form .at9-row label{display:flex;align-items:center;font-size:12px;gap:5px}
      .at9-form input[type=checkbox]{appearance:auto;width:14px;height:14px;margin:0;accent-color:var(--at9-sea)}
      .at9-form textarea,.at9-approval input{display:block;margin:7px 0 10px;border:1px solid var(--at9-border);background:light-dark(#fff,#242826);font:inherit;color:inherit;width:100%;border-radius:9px;resize:vertical;padding:9px 10px;min-width:0}
      .at9-approval .at9-plain,.at9-result .at9-plain{max-height:32dvh;overflow:auto;margin-top:8px}
      .at9-result summary{cursor:pointer}
      .at9-task{margin:8px 0;border:1px solid var(--at9-border);border-radius:11px;overflow:hidden}
      .at9-task.selected{border-color:color-mix(in srgb,var(--at9-sea) 40%,transparent)}
      .at9-task .at9-taskTitle{display:block;width:100%;padding:10px 11px;white-space:normal}
      .at9-title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin-top:5px;font-weight:500;overflow-wrap:anywhere;line-height:1.6}
      .at9-taskTitle .ico{width:14px;height:14px;color:var(--at9-dim)}
      .at9-task.selected .ico{transform:rotate(90deg)}
      .at9-taskBody{padding:8px 11px 10px;border-top:1px solid var(--at9-border)}
      .at9-progress progress{width:100%;display:block;margin:8px 0;height:5px;accent-color:var(--at9-sea)}
      .at9-step{padding:7px 0;font-size:12px}
      .at9-step .at9-small{font-size:12px;overflow-wrap:anywhere;margin:3px 0}
      .at9-dot{display:block;width:7px;height:7px;border-radius:50%;background:var(--at9-border)}
      .at9-dot.done{background:var(--at9-sea)}.at9-dot.running{background:#5a97d1}.at9-dot.failed{background:var(--at9-warn)}
      .at10-tabs,.at10-actions,.at10-taskFoot,.at10-summaryRow{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:10px}
      .at10-tabs{background:var(--at9-wash);border-radius:10px;padding:3px}
      .at10-tabs button.at9-link{flex:1;color:var(--at9-dim);text-align:center;padding:5px 3px;white-space:nowrap}
      .at10-tabs button.active{color:var(--at9-sea);background:light-dark(white,#343a39);box-shadow:0 1px 3px #0001;cursor:default}
      .at10-task .at10-taskFoot{margin:0;padding:0 8px 7px;align-items:flex-start}
      .at10-taskFoot:empty{display:none}.at10-taskFoot .at10-archive{margin-left:auto}
      .at10-receipt{font-size:12px;flex:1;min-width:0;padding:2px 3px}
      .at10-receipt summary{cursor:pointer;color:var(--at9-sea)}
      .at10-receipt .at9-plain,.at10-output .at9-plain{margin:6px 0;max-height:34dvh;overflow:auto}
      .at10-output .at9-plain{border-left:2px solid var(--at9-sea);padding-inline-start:10px;line-height:1.75}
      .at10-compose select,.at10-compose input[type=text]{display:block;margin:6px 0 10px;border:1px solid var(--at9-border);background:light-dark(#fff,#242826);font:inherit;color:inherit;width:100%;border-radius:8px;padding:8px 9px;min-width:0}
      .at10-compose>.at9-subtle{margin-bottom:9px}.at10-window .at9-step+.at9-step{border-top:1px solid var(--at9-border)}
      .at10-summaryRow{justify-content:space-between;margin-bottom:6px}.at10-actions .at10-stop{color:var(--at9-warn)}
      .at10-files .at9-link{width:100%;justify-content:flex-start;white-space:nowrap}.at10-files .at9-link .at9-ell{flex:1}
      .at10-more{margin:0 0 10px}.at10-more summary{cursor:pointer;color:var(--at9-sea);font-size:12px}
      .at10-more .at10-remove{max-width:100%;overflow-wrap:anywhere}.at10-compose input[hidden]{display:none}
      .at10-space .at9-sideFoot{justify-content:space-between}
      .at10-space .at9-sideTop{padding-block:12px;max-height:72%;overflow-y:auto;overscroll-behavior:contain}
      .at10-space .at26-headline{gap:9px}
      .at10-space .at26-emblem{display:grid;place-items:center;flex:none;width:36px;height:36px;border-radius:11px;background:var(--at9-pale);color:var(--at9-sea)}
      .at10-space .at26-headline>.at97-open-tools{flex:none;padding:5px 7px;color:var(--at9-dim)}
      .at10-space .at26-headline>.at97-open-tools[aria-expanded=true]{background:var(--at9-pale);color:var(--at9-sea)}
      .at10-space .at26-headline>.at9-icon{flex:none}
      .at10-space .at10-back{margin-top:6px}
      .at10-space .at26-tools>section+section{border-top:1px solid var(--at9-border);margin-top:12px}
      .at10-space .at26-tools>section>h3:first-child{font-size:14px;margin:10px 0 7px}
      .at88-tools{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
      .at10-space .at88-tools button{padding:8px;font-size:13px;border:1px solid var(--at9-border);border-radius:8px}
      .at97-preferences{display:grid;grid-template-columns:minmax(0,1fr);gap:4px}
      .at97-preferences .at59-option input{flex:none;accent-color:var(--at9-sea)}
      .at97-preferences .at59-switch .at9-subtle{padding:0 7px 3px}
      .at88-quick{display:flex;gap:3px;align-items:stretch;margin-top:10px}
      .at10-space .at9-scroll>[hidden],.at10-space [data-at88-tool][hidden]{display:none!important}
      .at10-space .at97-back-tools{color:var(--at9-muted);margin:2px 0 8px;font-size:13px}
      .at97-back-tools .ico{transform:rotate(180deg)}
      .at10-space .at9-scroll[data-at97-view]:not([data-at97-view=home]) :is(.at97-overview,.at26-members,.at19-tree){margin-top:0;padding-top:0;border-top:none}
      .at10-space .at88-quick button,.at10-space .at88-tools button{min-height:30px;min-width:0;color:inherit;line-height:1.4}
      .at10-space .at88-quick button{flex:auto;white-space:nowrap;justify-content:center;padding-inline:4px;border-radius:7px}
      .at88-quick button .ico,.at88-tools button .ico{width:15px;height:15px;flex:none;color:var(--at9-sea)}
      .at10-space .at88-quick button[aria-pressed=true]{color:var(--at9-sea);background:var(--at9-pale);font-weight:600}
      .at10-space .at88-tools button{justify-content:flex-start}
      .at10-space .at88-tools button:hover{background:var(--at9-pale)}
      @container at-native (min-width:440px){
        .at88-tools{grid-template-columns:repeat(3,minmax(0,1fr))}
      }
      @container at-native (min-width:590px){
        .at88-tools{grid-template-columns:repeat(4,minmax(0,1fr))}
      }
      @container at-native (max-width:395px){
        .at88-quick button .ico{display:none}
      }
      @container at-native (max-width:325px){
        .at10-space .at88-quick button{font-size:12px;padding-inline:2px}
        .at10-space .at88-tools button{padding-inline:3px}
      }
      @container at-native (max-width:260px){
        .at88-quick{flex-wrap:wrap;gap:2px}
        .at88-tools{grid-template-columns:1fr}
      }
      .at26-tools .at43c-display{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;padding:3px 4px 8px 7px;border-bottom:1px solid var(--at9-border)}
      .at26-tools .at55-answers{min-width:0}
      .at26-tools .at55-answers .at43c-display{border:0;padding-bottom:2px}
      .at26-tools .at55-answers .at9-subtle{padding:2px 7px 5px}
      .at26-tools .at43c-modes{display:flex;flex:1;max-width:208px;padding:2px;gap:2px;background:var(--at9-wash);border-radius:8px}
      .at26-tools .at43c-modes button{flex:1;min-width:39px;white-space:nowrap;padding:4px 6px;border-radius:6px;color:var(--at9-dim)}
      .at26-tools .at43c-modes button[aria-pressed=true]{background:light-dark(white,#363b40);color:var(--at9-sea);font-weight:600;box-shadow:0 1px 3px #0001}
      .at10-space .at26-members,.at10-space .at26-tasks{border-top:1px solid var(--at9-border);margin-top:16px;padding-top:3px}
      .at10-space .at26-tasks h3{font-size:14px;min-height:27px}
      .at10-space .at26-tasks h3>.ico{color:var(--at9-sea)}
      .at10-space .at26-sectionHead{display:flex;align-items:center;position:relative;gap:6px;min-width:0;padding-inline:6px;border-radius:8px}
      .at10-space .at26-sectionHead:has(.at26-fold:hover){background:var(--at9-wash)}
      .at10-space .at26-sectionHead:has(.at26-fold:focus-visible){outline:2px solid var(--at9-sea)}
      .at10-space .at26-sectionHead .at26-fold{position:static;flex:1;min-width:0;min-height:40px;justify-content:flex-start;gap:8px;padding:0;background:none;color:inherit;font-size:14px;outline:none}
      .at10-space .at26-fold::after{content:"";position:absolute;inset:0}
      .at10-space .at26-fold>svg{color:var(--at9-sea);width:17px;height:17px;flex:none}
      .at10-space .at26-sectionHead>.at26-caret{width:14px;height:14px;flex:none;color:var(--at9-dim);pointer-events:none}
      .at10-space .at26-sectionHead>button+button{position:relative;flex:none;font-weight:500;gap:4px}
      .at10-space .at26-members:has(.at26-fold[aria-expanded=false]){margin-top:8px}
      .at10-space .at19-chains[hidden]{display:none!important}
      .at10-space .at26-members .at9-person{padding:7px 0;gap:10px}
      .at10-space .at9-person .at9-at{background:none;border:1px solid var(--at9-border);color:var(--at9-dim);flex:none;width:28px;height:28px;padding:0}
      .at10-space .at9-person .at9-at:is(:hover,:focus-visible){background:var(--at9-pale);color:var(--at9-sea);border-color:transparent}
      .at10-space .at26-presence{display:flex;align-items:center;gap:5px;flex:none;font-size:12px;color:var(--at9-dim)}
      .at10-space .at26-presence:before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
      .at10-space .at26-presence[data-state="执行中"]{color:light-dark(#2762be,#92c5ff)}
      .at10-space .at26-presence[data-state="预算受限"]{color:var(--at9-warn)}
      .at10-space .at26-members .at9-person .at9-row{gap:5px}
      .at10-space .at26-members .at9-role{max-width:54%}
      .at10-space .at26-members .at9-person[data-leader=true] .at9-role{background:var(--at9-pale);color:var(--at9-sea)}
      .at10-space .at26-members .at9-person[data-disabled=true]{opacity:.65}
      .at10-space .at26-members .at17-member{font-size:12px;margin-top:1px}
      .at26-toolbox{border-top:1px solid var(--at9-border);margin-top:10px;padding-top:9px}
      .at60-options{width:100%;font-size:13px;padding:6px}
      .at60-options summary{cursor:pointer}
      .at60-pins{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(115px,100%),1fr));gap:7px;margin:8px 0}
      .at60-pins label{display:flex;gap:4px;align-items:start}
      .at60-pins input{flex:none;accent-color:var(--at9-sea)}
      .at60-today{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin:4px 0 0;padding-top:0;border:none}
      .at60-today>.at80-inbox:has(>.at26-tool[aria-expanded=true]){padding-bottom:0}
      .at60-today>.at80-inbox[hidden]{display:none}
      .at60-section{min-width:0;display:grid;gap:4px}
      .at60-section>strong{font-size:13px;margin:4px 0}
      .at88-attention,.at88-modules,.at60-part{display:contents}
      .at60-part[data-hidden=true]:not(:has([role=alert],.at9-approval,.at9-error,dialog[open],.at16-badge)){display:none}
      .at88-calls[data-hidden=true]:not(:focus-within):not(:has([role=alert],.at9-approval,.at19-info,dialog[open],details[open],textarea)){display:none}
      .at60-part>.at16{margin:0}
      .at60-part>.at18-board:has(>.at26-tool[aria-expanded=true]){padding-bottom:10px}
      .at10-space [data-at88-tool] :is(.at26-tool,.at26-fold,.at16-head){scroll-margin-top:8px}
      .at60-part>.at18-board{min-width:0;margin:0;padding:0;border:none}
      .at26-toolbox>.at18-board,.at26-toolbox>.at16{min-width:0;margin:0;padding:0;border:none}
      .at26-toolbox .at26-tool,.at26-toolbox .at16 .at16-head{display:flex;align-items:center;justify-content:flex-start;flex-wrap:nowrap;gap:10px;min-height:40px;width:100%;margin:0;padding:7px 6px;border-radius:8px;background:transparent;color:inherit;font:inherit;cursor:pointer}
      .at26-toolbox .at26-tool strong,.at26-toolbox .at16-fill{font-size:13px;font-weight:550}
      .at26-toolbox .at26-tool>svg:first-child,.at26-toolbox .at16-head>svg:first-child{color:var(--at9-sea);width:17px;height:17px;flex:none}
      .at26-toolbox .at26-tool .at26-caret,.at26-toolbox .at16-head .at26-caret{width:14px;height:14px;color:var(--at9-dim)}
      .at26-toolbox .at26-tool .at26-pending{color:var(--at9-sea);background:var(--at9-pale)}
      .at26-toolbox summary::-webkit-details-marker{display:none}
      .at26-toolbox details[open]>summary .at26-caret{transform:rotate(90deg)}
      .at26-toolbox :is(.at26-tool,.at16 .at16-head):hover{background:var(--at9-wash)}
      .at26-toolbox :is(.at26-tool,.at16 .at16-head)[aria-expanded=true],.at26-toolbox details[open]>summary{background:var(--at9-pale);color:var(--at9-sea)}
      .at26-toolbox>.at18-board:has(>.at26-tool[aria-expanded=true]),.at26-toolbox>details[open]{padding-bottom:12px}
      .at26-toolbox>.at18-board>.at26-fields,.at26-toolbox>.at28-mail>.at9-subtle{padding-inline:6px}
      .at26-toolbox>.at28-mail>.at9-subtle{margin-block:8px}
      .at19-chain>.at26-toolbox{margin:0 10px 4px;border-top:1px solid var(--at9-border)}
      .at19-chain .at28-mail>.at26-fields{padding:7px 6px;gap:4px}
      @container at-native (max-width:360px){
        .at10-space .at26-members .at9-person,.at10-space .at26-headline{gap:7px}
        .at26-toolbox .at16-head:has(.at16-badge) small{display:none}
      }
      .at10-space .at26-secondary{color:var(--at9-dim);padding:5px 0;font-size:12px}
      .at10-space .at26-secondary[aria-expanded=true] svg{transform:rotate(180deg)}
      .at10-space .at26-secondary .ico{height:13px;width:13px}
      .at10-space .at26-tasks{scroll-margin-top:7px}
      .at10-space .at26-tasks h3:focus-visible{outline:2px solid var(--at9-sea);outline-offset:2px}
      .at9-sideFoot .at26-legacy{width:100%}
      .at9-sideFoot .at26-legacy summary{cursor:pointer;color:var(--at9-dim);font-size:12px}
      .at9-sideFoot .at26-legacy summary:focus-visible{outline:2px solid var(--at9-sea);outline-offset:2px}
      @container at-native (max-width:295px){
        .at10-space .at26-emblem,.at26-toolbox .at16-head small{display:none}
      }
      .at12-choice{margin:8px 0 11px}
      .at12-choice label{display:inline-flex;align-items:center;gap:6px}
      .at12-source{margin:12px 0;min-width:0;overflow-wrap:anywhere}
      dialog.at90-center{position:fixed;inset:0;margin:auto;padding:0;overflow:hidden;width:min(656px,calc(100vw - 24px));max-width:none;max-height:calc(100dvh - 28px);border:1px solid var(--at9-border);border-radius:17px;background:light-dark(#fff,#222726);color:inherit;box-shadow:0 18px 72px #0b1c2333;font:inherit;text-align:start}
      dialog.at90-center[open]{display:flex;flex-direction:column}
      .at90-center::backdrop{background:#0b1c235c}
      .at90-center .at90-head,.at90-center .at90-foot{display:flex;align-items:center;gap:12px;justify-content:space-between}
      .at90-head,.at90-foot{flex:none;padding:13px 21px}
      .at90-head{border-bottom:1px solid var(--at9-border)}
      .at90-head h2{font-size:17px}
      .at90-body{padding:15px 21px;min-height:0;overflow:auto;overscroll-behavior:contain}
      .at90-tabs button,.at90-presets button,.at95-answers button{font:inherit;color:inherit;border:0;border-radius:8px;padding:6px 9px;cursor:pointer;background:transparent;text-align:start}
      .at90-center :is(button,select,summary):focus-visible{outline:2px solid var(--at9-sea);outline-offset:2px}
      .at90-center button:disabled{cursor:default}
      .at90-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));padding:4px;gap:3px;margin:13px 21px 0;background:var(--at9-wash);border-radius:11px}
      .at90-tabs button{padding:6px 2px;text-align:center}
      .at90-tabs button span{display:block;font-size:11px;opacity:.78}
      .at90-tabs button[aria-pressed=true]{background:light-dark(white,#363b40);color:var(--at9-sea);box-shadow:0 1px 4px #0002}
      .at90-presets,.at95-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
      .at90-presets button{border:1px solid var(--at9-border);padding:9px 12px;border-radius:10px}
      .at90-presets button:not(:disabled):hover{border-color:var(--at9-sea)}
      .at90-presets button[aria-pressed=true]{background:var(--at9-pale);border-color:var(--at9-sea)}
      .at90-presets button[aria-pressed=true] .at9-row,.at90-effective strong,.at90-layers [data-active=true]{color:var(--at9-sea)}
      .at90-effective,.at90-warnings{font-size:12px;padding:10px 13px;border-radius:10px;background:var(--at9-wash)}
      .at90-effective strong{font-size:13px}
      .at90-layers{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-top:1px solid var(--at9-border);margin-top:7px;padding-top:7px}
      .at90-layers>div{display:flex;align-items:center;gap:3px 8px;justify-content:center;flex-wrap:wrap}
      .at90-layers>div+div{border-inline-start:1px solid var(--at9-border)}
      .at90-layers b{font-weight:500}
      .at90-warnings{color:light-dark(#81500e,#ffcf8c);background:light-dark(#fff7e7,#3c301f);margin-top:10px}
      .at90-warnings ul{list-style:disc;margin:3px 0 0;padding-inline-start:19px}
      .at95-fields{display:grid;grid-template-columns:minmax(0,1fr);gap:7px;margin-top:13px}
      .at95-fields+.at95-fields{border-top:1px solid var(--at9-border);padding-top:14px}
      .at95-fields .at95-subhead{margin-top:8px}
      .at95-grid{gap:7px 23px}
      .at95-answers{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
      .at95-answers button{border:1px solid var(--at9-border);text-align:center}
      .at95-answers button[aria-pressed=true]{border-color:var(--at9-sea);color:var(--at9-sea);background:var(--at9-pale);font-weight:600}
      .at95-answers button:not(:disabled):hover{border-color:var(--at9-sea)}
      .at95-field{display:flex;gap:6px;align-items:center;min-height:27px}
      .at95-field,.at95-limit{min-width:0;cursor:pointer;font-size:13px}
      .at95-limit{display:grid;grid-template-columns:minmax(0,1fr);gap:4px}
      .at95-limit input,.at95-field select{font:inherit;color:inherit;min-width:0;max-width:100%;border:1px solid var(--at9-border);border-radius:7px;background:light-dark(white,#303735);padding:5px 8px}
      .at95-field input[role=switch]{appearance:none;margin:0;position:relative;flex:none;width:33px;height:19px;border:0;border-radius:12px;background:light-dark(#abbab6,#65716d);cursor:pointer}
      .at95-field input[role=switch]:before{content:"";position:absolute;left:3px;top:3px;width:13px;height:13px;border-radius:50%;background:white}
      .at95-field input[role=switch]:checked{background:light-dark(#147a66,#148775)}
      .at95-field input[role=switch]:checked:before{left:17px}
      .at95-field input[role=switch]:disabled{cursor:default;opacity:.65}
      .at95-confirm,.at90-center .at95-error{flex:none;padding:10px 21px;margin:0;border-top:1px solid var(--at9-border)}
      .at95-confirm{background:light-dark(#fff7e7,#3c301f);font-size:13px;max-height:45dvh;overflow:auto}
      .at95-confirm ul{list-style:disc;padding-inline-start:18px}
      .at95-confirm .at9-row{justify-content:flex-end;flex-wrap:wrap;gap:7px 15px;margin-top:8px}
      .at90-warnings .at95-test{margin-top:6px}
      .at90-foot{border-top:1px solid var(--at9-border);font-size:12px}
      .at90-foot [role=status]{color:var(--at9-sea)}
      @media(max-width:500px){
        .at90-body,.at90-head,.at90-foot{padding:11px 13px}
        .at90-center .at90-foot{flex-wrap:wrap;gap:7px}
        .at90-tabs{margin:10px 13px 0}
        .at95-grid{grid-template-columns:1fr;gap:5px}
        .at90-presets{grid-template-columns:1fr;gap:4px}
        .at90-presets button{padding:6px 10px}
        .at90-layers>div{flex-direction:column}
      }
      @media(max-height:370px){
        .at90-head,.at90-foot{padding-block:5px}
        .at90-head .at9-subtle,.at90-tabs button span{display:none}
        .at90-tabs{margin-top:5px}
        .at95-confirm{padding:7px 12px}
      }
      @media(max-width:370px){
        .at90-tabs button span{display:none}
        .at90-center .at90-foot:has(.at95-undo) [role=status]{flex:1 0 100%}
        .at90-center .at95-confirm .at9-primary{white-space:normal}
      }
      @media(forced-colors:active){
        .at95-field input[role=switch]{appearance:auto}
        .at95-field input[role=switch]:before{display:none}
      }
      .at95-model{display:grid;gap:6px;padding-block:12px;border-top:1px solid var(--at9-border);min-width:0}
      .at95-model select{box-sizing:border-box;border:1px solid var(--at9-border);border-radius:9px;color:inherit;background:var(--at9-wash);padding:8px;max-width:100%;min-width:0;font:inherit}
      .at96-delivery{max-height:30dvh;overflow:auto;overscroll-behavior:contain;flex:1 1 100%;min-width:0;font-size:13px;line-height:1.55;overflow-wrap:anywhere}
      .at96-delivery .at9-row{flex-wrap:wrap}
      .at96-delivery .at96-problem,.at96-history{padding:8px 12px;border-radius:10px;background:light-dark(#fff6e5,#372e20);color:light-dark(#824505,#ffd59e);margin-block:4px}
      .at96-history summary{font-weight:600;cursor:pointer}
      .at96-item{border-top:1px solid var(--at9-border);padding:6px 0;margin-top:6px}
      .at96-item .at9-link,.at96-problem .at9-link{font-weight:600;min-height:28px}
      .at96-delivery .at9-subtle{overflow-wrap:anywhere}
      .at12-source{padding-block:10px;border-block:1px solid var(--at9-border)}
      .at12-source .at9-row{flex-wrap:wrap;justify-content:space-between}
      .at12-source .at9-subtle{margin-top:4px}
      .at12-source summary{cursor:pointer}
      .at12-source .at12-checks,.at12-source .at12-file{padding:9px 0;border-top:1px solid var(--at9-border);font-size:12.5px}
      .at12-source .at12-checks,.at12-source .at12-file:first-child{margin-top:9px}
      .at12-file .at9-role{display:inline-block;margin-inline-end:6px}
      .at12-source .at12-diff{display:block;max-height:38dvh;overflow:auto;margin:8px 0 0;padding:9px;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--at9-wash);border-radius:7px;font:12px/1.6 ui-monospace,Consolas,monospace;tab-size:2}
      .at12-source .at12-note{margin:9px 0;font-size:12px}
      .at12-source .at12-note textarea{margin-bottom:0}
      .at17-options,.at17-results{display:grid;gap:8px;padding:12px;margin:9px 0;border:1px solid var(--at9-border);border-radius:10px;background:var(--at9-wash);font-size:13px}
      .at17-record,.at17-results>*{min-width:0;overflow-wrap:anywhere}
      .at17-results code{display:block;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;padding:3px 0}
      .at17-step{border-inline-start:2px solid var(--at9-border);padding-inline-start:10px;margin:8px 0}
      .at17-results .at17-ok{color:var(--at9-sea);font-weight:550}
      .at17-record summary{line-height:1.65}.at17-options label,.at17-results label{font-weight:500;display:flex;gap:7px;align-items:center}
      .at14-board,.at42-flow{--node-bg:light-dark(#fff,#252b2b);--flow-edge:light-dark(#9aaead,#829391);--flow-blue:light-dark(#2665aa,#97c4fd);--flow-hold:light-dark(#985a10,#f5c27f);min-width:0}
      .at14-board h3{flex-wrap:wrap}.at14-board h3 .ico,.at14-title .ico{color:var(--at9-sea)}
      .at14-board h3 .at9-count{margin-inline-start:auto;font-variant-numeric:tabular-nums}
      .at14-board progress{appearance:none;border:0;border-radius:3px;background:var(--at9-wash);overflow:hidden}
      .at14-board progress::-webkit-progress-bar{background:transparent}
      .at14-board progress::-webkit-progress-value{background:var(--at9-sea);border-radius:3px}
      .at14-board progress::-moz-progress-bar{background:var(--at9-sea)}
      .at14-caption,.at14-title,.at14-actions,.at14-route,.at14-by,.at14-calls>li>.at9-row{display:flex;align-items:center;flex-wrap:wrap;gap:5px 8px;min-width:0}
      .at14-caption{margin:5px 0 7px;justify-content:space-between}
      .at14-caption .at9-link{padding:1px;font-size:11.5px}
      .at14-graph{max-height:clamp(206px,42dvh,480px);overflow:auto;overscroll-behavior:contain;border-radius:10px;border:1px solid var(--at9-border);background:radial-gradient(var(--at9-border) .7px,transparent .85px) center/13px 13px,light-dark(#f7f9f9,#ffffff03)}
      .at14-map{position:relative;isolation:isolate;width:100%}
      .at14-lines{position:absolute;inset:0;pointer-events:none;width:100%;height:100%;fill:none;stroke:var(--flow-edge);stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}
      .at14-edge.active{stroke:var(--at9-sea);stroke-width:2}
      .at9 .at14-node{display:flex;flex-direction:column;justify-content:center;align-items:stretch;gap:3px;position:absolute;border:1px solid var(--at9-border);background:var(--node-bg);border-radius:9px;box-shadow:0 1px 2px #001d1610;padding:6px 9px;color:inherit;text-align:start;cursor:pointer;font:inherit;line-height:1.4;min-width:0}
      .at9 .at14-node:hover,.at14-node.related{border-color:color-mix(in srgb,var(--at9-sea) 54%,transparent)}
      .at9 .at14-node[aria-expanded=true]{border-color:var(--at9-sea);background:var(--at9-pale);box-shadow:0 0 0 2px color-mix(in srgb,var(--at9-sea) 16%,transparent)}
      .at14-node:focus-visible,.at14-board summary:focus-visible,.at14-board select:focus-visible,.at14-graph:focus-visible{outline:2px solid var(--at9-sea);outline-offset:2px}
      .at14-node .at9-row{gap:4px}.at14-node b{font-size:12.5px;font-weight:600}.at14-node .at14-todo{font-size:11.5px;color:var(--at9-dim)}
      .at14-status{display:inline-flex;gap:4px;align-items:center;font-size:11px;color:var(--at9-dim);white-space:nowrap}
      .at14-status:before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor;flex:none}
      .at14-status.done{color:var(--at9-sea)}.at14-status.running{color:var(--flow-blue)}
      .at14-status.hold,.at14-status.stopping{color:var(--flow-hold)}
      .at14-status:is(.stopped,.failed,.invalid,.blocked),.at9 .at14-stop{color:var(--at9-warn)}
      .at14-inspector{padding:10px 11px 4px;margin:8px 0;border:1px solid var(--at9-border);border-radius:10px;font-size:12.5px}
      .at14-title strong{font-size:13px;flex:1;min-width:45px}.at14-title .at9-icon{width:23px;height:23px}
      .at14-actions{gap:6px;margin:8px 0}.at14-actions .at9-action{font-size:12px;padding:5px 8px}
      .at14-actions .ico{width:13px;height:13px}.at14-inspector .at9-form{margin:8px 0}
      .at14-inspector .at9-form select{max-width:100%}
      .at14-route{margin:4px 0;gap:3px 6px}.at14-route .at9-link{padding:1px 3px;overflow-wrap:anywhere;white-space:normal}
      .at14-inspector .at9-plain,.at14-dialogs .at9-plain,.at14-record{max-height:30dvh;overflow:auto;line-height:1.7;margin:5px 0;white-space:pre-wrap;overflow-wrap:anywhere}
      .at14-stats{display:grid;grid-template-columns:auto minmax(0,1fr);gap:3px 10px;margin:8px 0;font-size:12px}
      .at14-stats dt{color:var(--at9-dim)}.at14-stats dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
      .at14-fold{font-size:12px;margin-top:6px;min-width:0;border-top:1px solid var(--at9-border)}
      .at14-fold>summary,.at14-thread>summary{cursor:pointer;line-height:1.6;padding:7px 0;font-weight:550}
      .at14-fold .at9-count{margin-inline-start:6px}.at14-fold[open]{padding-bottom:5px}
      .at14-fold .at14-fold{margin:2px 0 0 6px;padding-inline-start:5px}
      .at14-calls,.at14-letters{list-style:none;margin:0;padding:0;max-height:34dvh;overflow:auto}
      .at14-calls li{padding:5px 0;border-top:1px solid var(--at9-border);overflow-wrap:anywhere}
      .at14-calls code,.at14-letters code{font:12px/1.6 ui-monospace,monospace;white-space:pre-wrap}
      .at14-calls time,.at14-by time{font-size:11px;color:var(--at9-dim);font-variant-numeric:tabular-nums}
      .at14-calls .at9-error{margin:0}.at14-thread{margin:5px 0;padding:0 10px;border-radius:8px;background:var(--at9-wash)}
      .at14-thread>summary{font-size:12px}.at14-letters li{margin:3px 0 10px;border-inline-start:2px solid var(--at9-border);padding-inline-start:8px}
      .at14-letters li.support{border-color:light-dark(#c68229,#e6b275)}.at14-letters li.answer{border-color:var(--at9-sea)}
      .at14-by{font-size:11.5px}.at14-by strong{font-weight:550}.at14-by .at9-role{color:var(--at9-sea)}
      .at14-letters .at9-plain{font-size:12.5px;margin:3px 0;max-height:none}
      .at14-calls li:first-child{border-top:0}
      @container at-native (max-width:320px){.at9 .at14-node{padding-inline:6px}.at14-inspector{padding-inline:8px}.at14-inspector .at9-form{padding:8px}.at14-actions .at9-action{padding:5px 6px}}
      .at10-space button.at9-link:disabled{opacity:.5;cursor:default}
      @container at-native (max-height:380px){.at9-sideTop,.at9-sideFoot{padding-block:7px}.at10-tabs{margin-top:4px}}
      @container at-native (max-width:295px){.at9-sideTop,.at9-sideFoot,.at9-scroll{padding-inline:10px}.at9-person{gap:7px}.at9-person .at9-role{max-width:54%}}
      @media(max-width:650px){.at9-speech{gap:8px}.at9-prompt{max-width:93%}}
      .at-native-room{width:min(1420px,96vw);height:min(880px,94dvh);padding:0;border-radius:18px;border:1px solid #8884;color:CanvasText;background:Canvas;margin:auto;overflow:hidden;box-shadow:0 12px 70px #0002}
      .at-native-room::backdrop{background:#12233855;backdrop-filter:blur(3px)}
    `
    const changes=new EventTarget()
    let repositoryUi
    const sourceTitle56={session:'会话指定',workspace:'工作区默认',git:'工作区 Git',none:'未绑定'}
    const repositoryStyle=`
      .at56-repo{--sea:light-dark(#087463,#6ad6bf);--line:color-mix(in srgb,currentColor 14%,transparent);--muted:color-mix(in srgb,currentColor 68%,transparent);display:grid;grid-template-columns:minmax(0,1fr);gap:13px;font-size:13px;line-height:1.5;min-width:0;padding:10px 6px;overflow-wrap:anywhere}
      .at56-repo *{box-sizing:border-box;min-width:0}
      .at56-repo .summary56{border-left:3px solid var(--sea);padding:9px 11px;background:color-mix(in srgb,var(--sea) 7%,transparent);border-radius:3px 8px 8px 3px}
      .at56-repo .summary56 strong,.at56-repo .ok56{color:var(--sea)}
      .at56-repo .path56{font-family:ui-monospace,monospace;font-size:12px;user-select:text;white-space:normal}
      .at56-repo small{font-size:12px;color:var(--muted)}
      .at56-repo .row56{display:flex;gap:7px;align-items:center;flex-wrap:wrap}
      .at56-repo .tabs56{display:flex;gap:3px;background:color-mix(in srgb,currentColor 5%,transparent);padding:3px;border-radius:9px}
      .at56-repo .tabs56 button{flex:1;border:0}
      .at56-repo button,.at56-dialog button{font:inherit;cursor:pointer;color:inherit;background:transparent;border:1px solid var(--line);border-radius:7px;padding:6px 10px;white-space:normal}
      .at56-repo button:hover{background:color-mix(in srgb,currentColor 6%,transparent)}
      .at56-repo button[aria-pressed=true]{background:light-dark(#fff,#303332);color:var(--sea);font-weight:600;box-shadow:0 1px 4px #1111}
      .at56-repo button.commit56{background:#107763;color:#fff;border-color:transparent;font-weight:600}
      .at56-repo button:disabled{opacity:.52;cursor:default}
      .at56-repo label{display:grid;grid-template-columns:minmax(0,1fr);gap:5px;font-weight:550}
      .at56-repo :is(input,select){font:inherit;font-weight:400;color:inherit;background:color-mix(in srgb,currentColor 3%,transparent);border:1px solid var(--line);border-radius:8px;padding:8px;width:100%;text-overflow:ellipsis}
      .at56-repo .error56{color:light-dark(#b13d27,#ff9981)}
      .at56-repo .folders56{display:grid;max-height:150px;overflow:auto}
      .at56-repo .folders56 button{text-align:left;border:0}
      dialog.at56-dialog{background:Canvas;color:CanvasText;padding:18px;border:1px solid #8884;border-radius:16px;width:min(510px,94vw);margin:auto;max-height:90dvh;box-sizing:border-box;overflow:auto;box-shadow:0 12px 56px #0002}
      dialog.at56-dialog::backdrop{background:#16212455}
      .at56-dialog>header{display:flex;align-items:center;justify-content:space-between;padding-inline:6px;font-size:16px}
    `
    function RepositoryEditor({target,onSource}){
      const [info,set]=useState(null),[scope,tab]=useState(target.session?'session':'workspace')
      const [repo,pick]=useState(''),[path,typePath]=useState(''),[git,typeGit]=useState(''),[listing,list]=useState(null)
      const [error,report]=useState(''),[busy,lock]=useState(false),[note,tell]=useState(''),[pending,ask]=useState('')
      const epoch=useRef(0)
      const reset=(data,next)=>{
        set(data);tab(next);pick((next==='session'?data.sessionRepo:data.workspaceRepo)||'')
        typePath('');typeGit(data.git);list(null);ask('');report('');tell('');onSource?.(data.source)
      }
      const request=async op=>{
        const seq=++epoch.current
        lock(true);report('');tell('')
        try{
          const data=await api('repositoryBinding',{...target,op,scope,confirmed:op!=='status',revision:info?.revision,
            ...op==='save'&&{git,...repo===':add:'?{path}:{repo}}})
          if(epoch.current!==seq)return
          reset(data,scope)
          if(op!=='status'){
            tell(data.result?data.result.status+' · '+(data.result.head?.slice(0,8)||data.result.path):scope==='session'?'已保存本会话设置':'已保存工作区默认设置')
            fire('repository56',{workspaceId:data.workspaceId})
          }
        }catch(e){if(epoch.current===seq){report(e.message);ask('')}}
        finally{if(epoch.current===seq)lock(false)}
      }
      useEffect(()=>{request('status');return ()=>{epoch.current++}},[])
      const browse=async folder=>{
        lock(true);report('')
        try{
          if(!folder&&repositoryUi?.pickDirectory){
            try{
              const value=await repositoryUi.pickDirectory()
              if(value){typePath(value);list(null)}
              return
            }catch{}
          }
          const v=await repositoryUi.listDirectory(folder||path.trim()||undefined)
          typePath(v.path);list(v)
        }catch{report('无法打开目录选择器，请粘贴本机绝对路径。')}
        finally{lock(false)}
      }
      const local=scope==='session',current=info?.current
      const chosen=info?.repos.find(x=>x.id===repo)
      const dirty=info&&(repo!==(local?info.sessionRepo:info.workspaceRepo)||git!==info.git)
      const control=(text,fn,disabled=false,cls='')=>btn(text,fn,cls,busy||disabled)
      return h('div',{className:'at56-repo'},
        h('style',null,repositoryStyle),
        !info&&!error&&box('','正在读取仓库设置…'),
        info&&h(React.Fragment,null,
          box('summary56',h('strong',null,(target.session?'当前生效':'默认仓库')+' · '+sourceTitle56[info.source]),
            current?.unavailable?box('error56','绑定目录已失效，请重新选择'):current?.path?box('path56',current.path):
            box('',info.git?'需要分析代码时拉取到专用目录。':'未配置代码仓库，沿用工作区目录。'),
            info.git&&box('path56','Git · '+info.git),
            !!info.git&&(local||!target.session||!info.sessionRepo)&&!current?.unavailable&&!dirty&&!pending&&box('row56',control(current?.path?'拉取最新代码':'拉取到本地',()=>ask(current?.path?'pull':'prepare'))),
            pending&&box('',h('small',null,current?.path?'将更新上方目录的当前分支。非空目录须匹配 origin，仅允许快进。':'将从上方 Git 地址拉取到工作区专用目录。'),
              box('row56',control('取消',()=>ask('')),control(busy?'拉取中…':'确认拉取',()=>request(pending),false,'commit56')))),
          !pending&&h(React.Fragment,null,
            target.session&&box('tabs56',...[['session','当前会话'],['workspace','工作区默认']].map(([id,label])=>
              h('button',{type:'button',key:id,'aria-pressed':scope===id,disabled:busy,onClick:()=>reset(info,id)},label))),
            h('label',null,local?'本会话本地仓库':'工作区本地仓库',
              h('select',{value:repo,disabled:busy,onChange:e=>{pick(e.target.value);list(null);report('');tell('')}},
                h('option',{value:''},local?'跟随工作区':'不指定本地仓库'),
                repo&&repo!==':add:'&&!chosen&&h('option',{disabled:true,value:repo},'原目录不可用'),
                ...info.repos.map(w=>h('option',{key:w.id,value:w.id},w.name+' · '+w.path)),
                h('option',{value:':add:'},'＋ 选择其他目录…'))),
            repo===':add:'&&h(React.Fragment,null,
              box('row56',h('input',{style:{flex:'1 1 150px'},'aria-label':'本地仓库路径',value:path,disabled:busy,placeholder:'本机文件夹绝对路径',
                onChange:e=>{typePath(e.target.value);list(null)}}),control('浏览…',()=>browse())),
              listing&&box('folders56',listing.crumbs?.length>1&&control('上一级',()=>browse(listing.crumbs.at(-2).path)),
                ...listing.entries.map(w=>h('button',{key:w.path,type:'button',disabled:busy,onClick:()=>browse(w.path)},w.name)))),
            !local&&h('label',null,'Git 仓库地址',h('input',{value:git,disabled:busy,placeholder:'https://github.com/组织/项目.git',
              onChange:e=>{typeGit(e.target.value);tell('');report('')}})),
            h('small',null,local?'会话仓库优先。选择「跟随工作区」可解除单独绑定，成员跟随本会话。':
              '本地仓库优先于 Git 地址。仅影响跟随此工作区的会话。支持 HTTPS、SSH，请勿填写令牌或密码。'),
            box('row56',control('保存绑定',()=>request('save'),!dirty||repo===':add:'&&!path.trim(),'commit56'),
              control('刷新',()=>request('status'))))),
        note&&h('div',{role:'status',className:'ok56'},note),
        error&&box('error56',h('div',{role:'alert'},error),!info&&control('重试',()=>request('status'))))
    }
    function WorkspaceRepo({binding,disabled}){
      const [open,show]=useState(false),ref=useRef(null)
      useEffect(()=>{if(open&&ref.current&&!ref.current.open)ref.current.showModal()},[open])
      return h(React.Fragment,null,btn('代码仓库',()=>show(true),'at10-quick',disabled),
        open&&h('dialog',{ref,className:'at56-dialog notranslate','aria-label':'工作区代码仓库',onCancel:()=>show(false)},
          h('header',null,h('strong',null,'工作区代码仓库'),btn('关闭',()=>show(false))),
          h(RepositoryEditor,{target:{bindingId:binding.id,workspaceId:binding.workspaceId,team:binding.team}})))
    }
    // Use the resident DSH editor, including quotes and attachment ids.
    // Keep one in-memory fallback per visible blank, never a global draft.
    function blankDrafts58(ctx){
      const sessions=ctx.sessions,conversation=ctx.conversation
      let current,off,timer,serial=0
      const conflicts=new Map()
      const field=id=>{
        const binding=sessions.binding(id)
        return binding&&conversation.input.for(binding.ctx)
      }
      const editable=s=>s&&(s.phase==='plain'||s.phase==='claimed')
      const empty=s=>!s.draft&&!s.attachmentIds?.length&&!s.quotes?.length&&!s.occurrences?.length
      const snapshot=f=>{
        const state=f?.state.getSnapshot()
        if(!editable(state)||empty(state))return
        const doc=f.draftSnapshot||{text:state.draft,references:state.occurrences||[],quotes:state.quotes}
        return {doc,ids:[...(state.attachmentIds||[])],rev:state.draftRev}
      }
      const remember=(id,text)=>{
        if(text){
          if(conflicts.size>=8)conflicts.delete(conflicts.keys().next().value)
          conflicts.set(id,text)
        }else conflicts.delete(id)
        fire('draftConflict58',id)
      }
      function Conflict({sid}){
        const [,update]=useState(0)
        useEffect(()=>{
          const sync=e=>{if(e.detail===sid)update(n=>n+1)}
          changes.addEventListener('draftConflict58',sync)
          return ()=>changes.removeEventListener('draftConflict58',sync)
        },[sid])
        const text=conflicts.get(sid)
        if(!text)return null
        const insert=()=>{
          const f=field(sid),s=f?.state.getSnapshot()
          if(!editable(s))return
          const end=f.projection.detectText.length
          if(f.insertText((s.draft?'\n':'')+text,{start:end,end,draftRev:s.draftRev})){
            remember(sid);f.focus()
          }
        }
        return h('div',{className:'at9 at-native-dock at43c-only',role:'status'},
          h('span',{className:'at9-ell',title:text},'另有未发送草稿 · '+text.slice(0,42)),
          btn('追加文字',insert,'at9-link'),btn('忽略',()=>remember(sid),'at9-link'))
      }
      const unregister=ctx.slots?.inject('conversation.input.dock',()=>ctx.slots.register({
        name:'conversation.input.dock',id:'agentteams-draft-recovery',order:-26,inject:sid=>({sid})
      },Conflict))
      const install=(to,id,copy,from,origin)=>{
        const {ids,doc}=copy,state=to?.state.getSnapshot()
        const fail=()=>{throw Error('未能迁移草稿，内容已留在原会话。')}
        if(!editable(state))return fail()
        if(!empty(state)){
          // Keep both drafts separate. Never silently concatenate two requests.
          if(state.draft!==doc.text&&doc.text)remember(id,doc.text)
          if(ids.length)to.notify?.('info','目标已有草稿，附件仍在原工作区。')
          return
        }
        const binding=sessions.binding(id)
        if(ids.length&&(!from||!binding||!conversation.rebindDraftFiles||!to.addAttachments(ids)))return fail()
        try{
          if(ids.length)conversation.rebindDraftFiles(id,ids,binding.session.getSnapshot().subagent===null)
          // Commands name a recipient or a task in the old room. Transfer
          // their spelling as text only, never the previous command claim.
          to.setDraft(doc.references?.length||doc.quotes?.length?{...doc,command:undefined}:doc.text)
          const applied=to.state.getSnapshot()
          if(applied.draft!==doc.text||ids.some(key=>!applied.attachmentIds?.includes(key)))fail()
          to.persistCurrentDraft?.()
          if(doc.command||doc.references?.length)to.notify?.('info','已保留草稿，请核对新工作区的引用和收件人。')
        }catch(e){
          to.setDraft('')
          for(const key of ids)to.removeAttachment(key)
          if(ids.length)conversation.rebindDraftFiles(origin,ids,true)
          throw e
        }
        const prior=from?.state.getSnapshot()
        if(editable(prior)&&prior.draftRev===copy.rev&&prior.draft===doc.text){
          from.setDraft('')
          for(const key of ids)from.removeAttachment(key)
          from.persistCurrentDraft?.()
        }
      }
      function move(origin,id){
        if(origin===id)return
        const from=field(origin),copy=snapshot(from)
        if(!copy)return
        try{install(field(id),id,copy,from,origin)}
        catch(e){from.notify?.('error','切换未完成，原草稿已保留。');throw e}
      }
      function follow(s){
        const token=++serial
        clearTimeout(timer)
        const old=current
        off?.();off=null
        if(!s){
          const all=Object.values(sessions.list.getSnapshot().byId)
          if(all.some(x=>x.retainedBy?.mainView&&!x.blank)||old&&!sessions.list.getSnapshot().byId[old.sid]?.blank){
            if(old)remember(old.sid)
            current=undefined
          }else timer=setTimeout(()=>{current=undefined},1500)
          return
        }
        const attach=(tries=0)=>{
          if(token!==serial)return
          const f=field(s.sid)
          if(!f){
            if(tries<10)timer=setTimeout(()=>attach(tries+1),40)
            return
          }
          const entry=current={...s}
          const previous=old&&sessions.list.getSnapshot().byId[old.sid]
          const changed=old&&(old.id!==s.id||old.sid===s.sid&&old.preset!==s.preset)
          if(changed&&previous?.blank&&!previous.running&&old.copy&&!old.copy.ids.length&&empty(f.state.getSnapshot())){
            // Host navigation sometimes remounts the blank without invoking
            // beforeOpen. Restore only a still-unsent and unclaimed draft.
            try{install(f,s.sid,old.copy)}catch{remember(s.sid,old.copy.doc.text)}
          }
          const capture=()=>{
            if(token!==serial)return
            const state=f.state.getSnapshot()
            entry.copy=snapshot(f)
            if(!editable(state)&&conflicts.has(s.sid))remember(s.sid)
          }
          capture()
          off=f.state.subscribe(capture)
          f.persistCurrentDraft?.()
        }
        attach()
      }
      return {move,follow,close(){++serial;clearTimeout(timer);off?.();unregister?.();conflicts.clear();current=undefined}}
    }
    // A workspace pick opens a different blank. A preset pick changes the
    // projection on the SAME blank. Never drive navigation from old chat logs.
    function linkTeamPicker(ctx){
      const sessions=ctx.sessions.list,spaces=ctx.workspaces.list
      const drafts=blankDrafts58(ctx)
      const last=new Map()
      let prev,lookup,closed=false,queued=false
      const read=()=>{
        const main=Object.values(sessions.getSnapshot().byId).filter(s=>s.retainedBy?.mainView>0)
        if(main.length!==1)return
        const s=main[0],ws=spaces.getSnapshot()
        if(!s.blank||s.running||s.parentId||s.origin||ws.phase!=='ready'||ws.archivedSessionIds?.includes(s.id))return
        const w=ws.items.find(w=>w.sessionIds.includes(s.id)&&w.path===s.cwd)
        if(w)return {sid:s.id,id:w.workspaceId,preset:s.projectionValues?.agentPreset}
      }
      const same=(a,b)=>a?.sid===b?.sid&&a?.id===b?.id&&a?.preset===b?.preset
      async function update(force=false){
        if(closed)return
        const s=read(),before=prev
        if(!force&&same(s,before))return
        prev=s
        lookup?.abort()
        try{drafts.follow(s)}catch(e){console.warn('[AgentTeams] 草稿同步失败',e)}
        if(!s)return
        const picked=!force&&s.sid===before?.sid&&s.id===before.id
        if(picked&&!s.preset?.startsWith('agentteams-team-'))return
        const controller=lookup=new AbortController()
        try{
          const {pairs:rows}=await api('workspacePairs',{},controller.signal)
          if(controller.signal.aborted||closed||!same(read(),s))return
          const here=rows.find(r=>r.workspaceId===s.id)
          if(here&&here.preset===s.preset){last.set(s.preset,s.id);return}
          if(picked){
            const choices=rows.filter(r=>r.preset===s.preset)
            const target=choices.find(r=>r.workspaceId===last.get(s.preset))||choices[0]
            if(target)await ctx.uiWorkspace.openWorkspace(target.workspaceId,id=>{
              const now=sessions.getSnapshot().byId[s.sid]
              if(controller.signal.aborted||closed||!now?.blank||now.running||now.projectionValues?.agentPreset!==s.preset)
                throw Error('已取消过期的工作区切换')
              drafts.move(s.sid,id)
            },{agentPreset:s.preset})
          }else if(here){
            const result=await ctx.remote.agentPresets.select(s.sid,here.preset)
            if(!result.ok)throw Error(result.error?.message||'团队预设不可用')
          }
        }catch(e){if(!controller.signal.aborted)console.warn('[AgentTeams] 工作区联动失败',e)}
      }
      const sync=()=>{if(!queued){queued=true;queueMicrotask(()=>{queued=false;void update()})}}
      const reload=()=>void update(true)
      const off=sessions.subscribe(sync),stop=spaces.subscribe(sync)
      changes.addEventListener('profiles',reload)
      sync()
      return ()=>{closed=true;lookup?.abort();off();stop();drafts.close();changes.removeEventListener('profiles',reload)}
    }
    // Keep workspace management reachable inside the plugin, without extra navigation rows.
    function installTeamRoutes(register,enterNative,workspace){
      const open=id=>workspace().openSession(id)
      const openWorkspace=id=>workspace().openWorkspace(id)
      register('manager',{name:'main',key:panel,locale:ns},
        ({renderFactorySlot}={})=>h(Panel,{open,openWorkspace,enterNative,renderFactorySlot}))
      const workspacePanel=panel+'-workspaces'
      register('workspaces',{name:'main',key:workspacePanel,locale:ns},
        ({renderFactorySlot}={})=>h(Panel,{open,openWorkspace,enterNative,renderFactorySlot,initialView:'team'}))

    }
    const mentionCommand='agentteams-mention',sideId='local-agent-teams.session',sideKind='agentteams'
    let MarkdownText,MarkdownDelegateProvider
    try{({MarkdownText,MarkdownDelegateProvider}=require('@deepseek-ai/dsh-client-ui-primitives/client'))}catch{/* Older clients show plain text. */}
    const markdownLabels={code:{copyLabel:'复制',copiedLabel:'已复制',toolbarLabels:{codeLabel:'代码',wrapLabel:'自动换行',unwrapLabel:'取消换行'}},footnotes:'脚注'}
    const parseObject=text=>{
      try{
        const value=JSON.parse(text)
        return value&&typeof value==='object'&&!Array.isArray(value)?value:null
      }catch{return null}
    }
    const isWorkspace=info=>!!(info?.bindingId&&info.workspaceId&&['team','task'].includes(info.kind))
    const teamRoot=info=>!!info?.team&&(info.isTeamRoot===true||isWorkspace(info))
    const mayPost=info=>teamRoot(info)&&info.canPost===true&&!info.archived&&!info.denied
    const routeLabel=info=>({team:'团队会话',task:'任务窗口'})[info?.kind]
    const directoryName=info=>info.workspaceName||(info.workspace||'').split(/[\\/]/).filter(Boolean).pop()||'工作区'
    const archiveVersion=t=>t?.windowRevision??t?.revision
    const windowStamp=data=>{
      const t=data?.currentTask,d=data?.detail
      if(data?.kind!=='task'||!t?.thread||!t.run||data.thread!==t.thread)return null
      return {thread:t.thread,run:t.run,windowRevision:archiveVersion(t),revision:d?.collab?.revision??t.projectRevision,round:d?.collab?.round??t.round}
    }
    const taskState=t=>t.archived?'已归档':t.queued?'排队中'+(t.position?' · 第 '+t.position+' 位':''):t.paused?'已暂停':
      t.status==='done'&&t.validation?.current?({running:'验证中',pending:'待验证',failed:'验证失败',review:'待核对',cancelled:'验证取消',interrupted:'验证中断',passed:'验证通过'}[t.validation.state]||'已完成'):statusName(t.status)
    const canFollow=data=>mayPost(data)&&!!windowStamp(data)&&data.currentTask.status!=='recovering'&&
      !data.detail?.waiting?.slot?.startsWith('final')&&data.detail?.phase!=='review'
    const taskMember=(data,a)=>{
      if(!a.enabled||data?.kind!=='task')return !!a.enabled
      if(!canFollow(data))return false
      const d=data.detail
      if(!currentRun(data.currentTask.status)||!d)return true
      const assignments=d.stages?.filter(s=>s.phase==='执行任务'&&!s.archived)||[]
      if(!d.collab?.enabled){
        const target=d.target||data.projects?.find(p=>p.run===data.currentTask.run)?.member
        return !target||target===a.id
      }
      if(a.id===data.leader||a.isLeader||!assignments.length)return true
      return assignments.some(s=>s.agent===a.id&&s.claimed!==false&&!['stopping','stopped'].includes(s.state))&&
        !assignments.some(s=>s.after?.includes(a.name)&&s.state!=='pending')
    }
    const fire=(type,detail)=>changes.dispatchEvent(new CustomEvent(type,{detail}))
    const statusName=status=>states[status]||({idle:'空闲',pending:'待开始',failed:'未完成',paused:'已暂停'}[status])||'待核对'
    const dutyOf=a=>a?.isLeader?'负责人':a?.duty||a?.role||'执行成员'
    const threadKind=p=>({mention:'点名',delegate:'负责人委派',work:'协作执行'}[p.kind]||'项目')
    // The durable command only identifies the request. Never render data for
    // a different session, team, thread, run or participant as its reply.
    function commandRecord(sid,data,receipt){
      if(!receipt?.thread||!receipt.run||!receipt.target||data?.sessionId!==sid||receipt.team!==data.team)return null
      const project=data.projects?.find(p=>p.thread===receipt.thread&&p.run===receipt.run&&p.kind==='mention'&&p.member===receipt.target)
      if(!project)return null
      const messages=(data.messages||[]).filter(m=>m.run===project.run&&m.thread===project.thread)
      const member=data.members.find(a=>a.id===project.member)
      const user=messages.find(m=>m.kind==='user')
      const reply=messages.findLast(m=>m.kind==='reply'&&m.agentId===project.member)
      const notice=messages.findLast(m=>m.kind==='notice')
      return {project,member,user,reply,notice}
    }
    // DSH owns the editor, uploads, permissions, sending and gallery. Each
    // inline editor reference points at an attachment ID in that same draft.
    // Only a human-readable ordinal enters the transcript or model request.
    const imageSource='agentteams-image'
    const isPicture=o=>o.source===imageSource
    const imageLabel=n=>'【附图'+n+'】'
    function findPicture(text,from){
      const re=/【附图([1-9]\d{0,2})】/g
      re.lastIndex=from
      const hit=re.exec(text)
      if(hit)return {id:imageSource,start:hit.index,end:re.lastIndex,data:{index:Number(hit[1])}}
    }
    function imageSpan(field,id){
      const state=field.state.getSnapshot(),p=field.projection
      const at=state.occurrences.find(o=>isPicture(o)&&o.ref===id)
      if(!at||!p||p.clipboardText!==state.draft)return
      const prior=[...state.occurrences,...p.quotes].filter(o=>o.offset<at.offset)
      const cmd=p.command?.token.trimEnd().length||1
      const start=at.offset-(cmd-1)-prior.reduce((n,o)=>n+o.length-1,0)
      if(p.detectText[start]!=='\uFFFC')return
      return {start,end:start+1,draftRev:state.draftRev}
    }
    function movePicture(field,item){
      // The native caret is retained when clicking an inline control. Remove
      // only the atomic chip, never the surrounding text, quotes or command.
      const range=imageSpan(field,item.ref),cursor=field.caretSpan().end
      if(!range||!field.canInsertReferences()||cursor===range.start||cursor===range.end)return
      if(!field.insertText('',range))return
      const pos=cursor>range.end?cursor-1:cursor
      const span={start:pos,end:pos,draftRev:field.state.getSnapshot().draftRev}
      if(!field.insertReference(item,span))field.addReferences([item])
      field.focus()
    }
    // Command submissions use the clipboard projection instead of the ordinary
    // reference codec. Resolve positions against the current attachment order.
    function pictureCommand(text,state,images){
      const chips=state.occurrences.filter(isPicture)
      if(!chips.length)return text
      const base=state.draft.indexOf(text,state.claim?.token.trimEnd().length||0)
      if(base<0)throw Error('图文内容有变动，请检查后再发送。')
      for(const o of [...chips].reverse()){
        const index=images.findIndex(i=>i.id===o.ref),at=o.offset-base
        if(index<0||at<0||text.slice(at,at+o.length)!==o.clipboardText)
          throw Error('草稿图片已失效，请移除后重新粘贴。')
        text=text.slice(0,at)+imageLabel(index+1)+text.slice(at+o.length)
      }
      return text
    }
    const inlineCSS=`
      [data-composer-chip="agentteams-image"]:has(.ati-draft){display:inline-block;vertical-align:middle;max-width:100%;line-height:1;margin:5px 2px;white-space:normal}
      [data-composer-chip="agentteams-image"]:has(.ati-draft)>:not(.ati-draft){display:none!important}
      .ati-draft{display:inline-flex;max-width:100%;position:relative;vertical-align:middle;border-radius:10px;overflow:hidden;background:color-mix(in srgb,currentColor 6%,transparent);box-shadow:0 0 0 1px color-mix(in srgb,currentColor 12%,transparent);user-select:none}
      .ati-draft img{display:block;max-width:min(224px,50vw);max-height:144px;object-fit:contain;border-radius:9px}
      .ati-draft button{font:12px/1.3 system-ui;display:flex;align-items:center;justify-content:center;cursor:pointer;border:0;padding:0;background:none;color:inherit}
      .ati-draft button.ati-action{position:absolute;z-index:1;color:#fff;background:#15202cdb;border-radius:6px;padding:4px 7px;opacity:0;box-shadow:0 1px 4px #15202c26}
      .ati-draft:is(:hover,:focus-within) .ati-action,.ati-draft.ati-gone .ati-action{opacity:1}
      .ati-draft button.ati-action:hover{background:#147361}
      .ati-draft button.ati-move{bottom:5px;right:5px}
      .ati-draft button.ati-remove{font:17px/1 system-ui;right:5px;top:5px;width:23px;height:23px;border-radius:50%}
      .ati-gone{padding:10px 34px 10px 10px;font:12px/1.4 system-ui;color:#ba5c26}
      .ati-draft:has(.ati-move){min-width:94px;min-height:56px;justify-content:center}
      @media(hover:none){.ati-draft button.ati-action{opacity:1}}
      [data-composer-card] [data-ati-hidden],[data-message-attachments]:has(.ati-homed):not(:has(.ati-gallery:not(.ati-homed),[title])){display:none!important}
      .ati-homed,.ati-target:has(.ati-rendered)>.ati-fallback{display:none!important}
      .ati-gallery:not(.ati-homed){display:contents}
      .ati-rendered{display:inline-block;max-width:100%;vertical-align:middle;margin:5px 1px;line-height:normal;white-space:normal}
      .ati-rendered img{max-width:100%;height:auto}
      .ati-rendered button{max-width:100%}
    `
    // One system clipboard item can carry several representations. DSH and
    // rich editors get the original files, bitmap-only apps get one PNG.
    const clipboardRaster=/^image\/(png|jpeg|webp|gif)$/i
    function chatCopyParts(text,images){
      const parts=[],used=new Set()
      let start=0,match
      while((match=findPicture(text,start))){
        const i=match.data.index-1
        parts.push(text.slice(start,match.start))
        if(images[i]&&!used.has(i)){parts.push(images[i]);used.add(i)}
        else parts.push(text.slice(match.start,match.end))
        start=match.end
      }
      parts.push(text.slice(start))
      images.forEach((image,i)=>{if(!used.has(i))parts.push(image)})
      return parts
    }
    async function readChatImage(url,signal){
      // Only URLs already resolved by the session's image service. Never
      // follow a URL in a message or fetch remote Markdown on a copy click.
      if(!/^blob:|^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(url))throw Error('图片尚未加载')
      const response=await fetch(url,{signal})
      if(!response.ok)throw Error('图片已失效')
      return response.blob()
    }
    async function clipboardPng(blobs){
      if(blobs.length===1&&blobs[0].type==='image/png')return blobs[0]
      const frames=[]
      try{
        let width=0,height=0,pixels=0
        for(const blob of blobs){
          const frame=await createImageBitmap(blob)
          frames.push(frame)
          width=Math.max(width,frame.width);height+=frame.height
          pixels+=frame.width*frame.height
          if(pixels>64000000)throw Error('图片尺寸过大，请分开复制')
        }
        const scale=Math.min(1,8192/width,16384/height,Math.sqrt(24000000/(width*height)))
        const canvas=document.createElement('canvas')
        canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale)
        const ctx=canvas.getContext('2d')
        let y=0
        for(const frame of frames){
          ctx.drawImage(frame,0,Math.round(y*scale),Math.ceil(frame.width*scale),Math.round((y+frame.height)*scale)-Math.round(y*scale))
          y+=frame.height
        }
        return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('图片转换失败')),'image/png'))
      }finally{for(const frame of frames)frame.close()}
    }
    async function copyChatParts(parts,signal,valid){
      const plain=parts.filter(p=>typeof p==='string').join('')
      const sources=parts.filter(p=>typeof p==='function')
      if(!sources.length)return navigator.clipboard.writeText(plain)
      if(!navigator.clipboard?.write||typeof ClipboardItem!=='function')throw Error('当前浏览器无法复制图片，请使用本机或 HTTPS 页面并允许剪贴板权限')
      const check=()=>{
        if(signal.aborted||!valid())throw Error('消息已变化，请重新选择')
      }
      const images=Promise.all(sources.map(load=>load(signal))).then(blobs=>{
        check()
        if(blobs.some(b=>!b.size||!clipboardRaster.test(b.type)))throw Error('无法读取消息图片')
        return blobs
      })
      const html=images.then(async blobs=>{
        const urls=await Promise.all(blobs.map(blob=>new Promise((resolve,reject)=>{
          const reader=new FileReader()
          reader.onerror=()=>reject(Error('无法读取图片'))
          reader.onload=()=>resolve(reader.result)
          reader.readAsDataURL(blob)
        })))
        check()
        let index=0
        const body=parts.map(p=>typeof p==='string'?
          p.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replace(/\r?\n/g,'<br>'):
          '<img src="'+urls[index++]+'" alt="附图'+index+'">').join('')
        return new Blob(['<div data-dsh-chat-copy="1" style="white-space:pre-wrap">'+body+'</div>'],{type:'text/html'})
      })
      const png=images.then(clipboardPng).then(blob=>{check();return blob})
      // Begin the write during user activation, even if loading a large
      // attachment takes longer. Observe both promises on early denial.
      const formats={'text/html':html,'image/png':png}
      if(plain)formats['text/plain']=new Blob([plain],{type:'text/plain'})
      const pending=Promise.all([html,png])
      try{
        await Promise.all([pending,navigator.clipboard.write([new ClipboardItem(formats)])])
      }catch(e){await pending.catch(()=>{});throw e}
      return sources.length
    }
    function pasteChatImages(event){
      const transfer=event.clipboardData
      if(!transfer||event.defaultPrevented||!event.target?.closest?.('[data-composer-card] [contenteditable="true"]'))return
      const html=transfer.getData('text/html')
      if(!html.includes('data-dsh-chat-copy="1"')||html.length>48*1024*1024)return
      // Read inert inline data only. Dispatch through the standard DSH file
      // intake so the host still validates file count, size and permissions.
      try{
        const files=new DataTransfer()
        for(const hit of html.matchAll(/<img\b[^>]*?\ssrc="data:image\/(png|jpeg|webp|gif);base64,([a-zA-Z0-9+/]+=*)"/gi)){
          if(files.files.length>=32)return
          const bytes=Uint8Array.from(atob(hit[2]),c=>c.charCodeAt(0))
          files.items.add(new File([bytes],'image-'+(files.files.length+1)+'.'+hit[1],{type:'image/'+hit[1]}))
        }
        if(!files.files.length)return
        files.setData('text/plain',transfer.getData('text/plain'))
        const paste=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:files})
        if(paste.clipboardData?.files.length&&!event.target.dispatchEvent(paste)){
          event.preventDefault();event.stopImmediatePropagation()
        }
      }catch{} // Older webviews can still paste the standard PNG.
    }
    function installPictures(ctx){
      const conversation=ctx.get?.('conversation')
      if(!ctx.uiConversation?.userText||!conversation?.resolveDraftAttachments||!conversation.releaseDraftAttachment)return
      const {createPortal}=require('react-dom')
      const {useLayoutEffect}=React
      if(!createPortal||!useLayoutEffect)return
      const drafts=new Map()
      const imagesOf=field=>conversation.resolveDraftAttachments(field.state.getSnapshot().attachmentIds).filter(a=>a.kind==='image')
      const number=id=>{
        const field=drafts.get(id)
        if(!field||!field.state.getSnapshot().occurrences.some(o=>isPicture(o)&&o.ref===id))return 0
        return imagesOf(field).findIndex(a=>a.id===id)+1
      }
      ctx.effect(()=>{
        const css=document.createElement('style')
        css.textContent=inlineCSS
        document.head.append(css)
        return ()=>{css.remove();drafts.clear()}
      },'teams.inlineImageStyles')
      ctx.effect(()=>ctx.inputTriggers.registerSource({
        trigger:'@',name:imageSource,showGroupTitle:false,async candidates(){return []},onPick(){},
        codec:{
          clipboardText:id=>imageLabel(number(id)||1),
          async serialize(id){
            const n=number(id)
            if(!n)throw Error('草稿图片已失效，请删除后重新粘贴。')
            return imageLabel(n)
          }
        }
      }),'teams.inlineImages')
      ctx.uiConversation.userText.register({id:imageSource,order:10,match:findPicture})
      ctx.slots.inject('conversation.user.text.node',()=>ctx.slots.register({
        name:'conversation.user.text.node',key:imageSource
      },({node,raw})=>h('span',{className:'ati-target','data-ati-index':node.data.index},
        h('span',{className:'ati-fallback'},raw))))
      // Match only siblings in the same user message. DSH passes a single
      // authorized image to each gallery slot. Unmarked messages keep the
      // original factory, compact layout and any separate file cards.
      function Gallery({images,loadImage,align,compact,thumbnail,renderFactorySlot}){
        const here=useRef(null),[target,setTarget]=useState(null)
        useLayoutEffect(()=>{
          const row=here.current?.closest('[data-message-attachments]')
          const stack=row?.parentElement
          if(!stack)return
          const update=()=>{
            const index=[...row.querySelectorAll('.ati-gallery')].indexOf(here.current)+1
            const next=index&&stack.querySelector('[data-message-bubble] .ati-target[data-ati-index="'+index+'"]')
            setTarget(next||null)
          }
          update()
          const observer=new MutationObserver(update)
          observer.observe(stack,{childList:true,subtree:true,attributeFilter:['data-ati-index']})
          return ()=>observer.disconnect()
        },[])
        const gallery=renderFactorySlot('conversation.images.content',{images,loadImage,align,compact:target?false:compact,thumbnail})
        return h('span',{ref:here,className:'ati-gallery'+(target?' ati-homed':'')},
          target?createPortal(h('span',{className:'ati-rendered'},gallery),target):gallery)
      }
      ctx.slots.inject('conversation.chat.user.images',()=>ctx.slots.register({
        name:'conversation.chat.user.images',priority:50
      },Gallery))
      function Pictures({sid,input}){
        const last=useRef(null),[shown,show]=useState([])
        const binding=ctx.sessions.binding(sid)
        const field=binding&&conversation.input.for(binding.ctx)
        const pending=input.attachmentIds,locked=!['plain','claimed'].includes(input.phase)
        // An adopted draft can be ready before Lexical mounts the new
        // contenteditable. Its revision does not change when the root arrives.
        const [editorRoot,mount]=useState(null)
        useLayoutEffect(()=>field?.editor?.registerRootListener?.(root=>mount(root)),[field])
        useLayoutEffect(()=>{
          if(!field?.editor?.getRootElement||!field.projection||!field.caretSpan||!field.insertReference||!field.insertText||!pending)return
          const root=field.editor.getRootElement(),card=root?.closest('[data-composer-card]')
          if(!card)return
          const current=field.state.getSnapshot()
          if(current.draftRev!==input.draftRev||current.attachmentIds!==pending)return
          const refs=current.occurrences.filter(isPicture)
          const images=imagesOf(field)
          const prev=last.current?.field===field?last.current:null
          const owned=refs.map(o=>o.ref)
          const next=images.map(a=>a.id)
          if(!locked){
            last.current={field,ids:next,owned}
            // Deleting a chip must never leave a hidden image in a submission.
            for(const id of prev?.owned||[]){
              if(!owned.includes(id)&&next.includes(id)&&field.removeAttachment(id))conversation.releaseDraftAttachment(id)
            }
            const fresh=images.flatMap((a,i)=>owned.includes(a.id)||prev?.ids.includes(a.id)?[]:
              [{source:imageSource,ref:a.id,label:'附图'+(i+1),clipboardText:imageLabel(i+1)}])
            if(fresh.length&&(!current.claim||current.claim.name.startsWith('agentteams-'))&&field.addReferences(fresh))return
          }
          if(!refs.length){
            show(old=>old.length?[]:old)
            return
          }
          const render=()=>{
            const chips=[...root.querySelectorAll('[data-composer-chip="'+imageSource+'"]')]
            const list=refs.flatMap((o,i)=>{
              if(!chips[i])return []
              const image=images.find(a=>a.id===o.ref)
              const button=image&&[...card.querySelectorAll('[role="group"] button img')].find(el=>el.src===image.previewUrl)?.closest('button')
              return [{o,field,chip:chips[i],image,button,busy:button?.getAttribute('aria-busy')}]
            })
            show(old=>old.length===list.length&&list.every((a,i)=>a.chip===old[i].chip&&a.image===old[i].image&&
              a.button===old[i].button&&a.busy===old[i].busy&&a.o.ref===old[i].o.ref&&a.field===old[i].field)?old:list)
          }
          for(const a of images)drafts.set(a.id,field)
          render()
          const observer=new MutationObserver(render)
          observer.observe(card,{childList:true,subtree:true,attributeFilter:['aria-busy','src']})
          return ()=>{
            observer.disconnect()
            for(const a of images)if(drafts.get(a.id)===field)drafts.delete(a.id)
          }
        },[field,pending,input.draftRev,input.phase,editorRoot])
        useLayoutEffect(()=>{
          const hidden=new Set()
          const hide=el=>{el.setAttribute('data-ati-hidden','');hidden.add(el)}
          for(const {button,chip} of shown){
            if(!chip.isConnected||!button?.isConnected||!button.title||button.getAttribute('aria-busy')==='true')continue
            const rail=button.closest('[role="group"]')
            const item=rail&&[...rail.children].find(el=>el.contains(button))
            if(!item)continue
            hide(item)
            const holder=rail.parentElement?.parentElement
            if(holder&&holder.closest('[data-composer-card]')&&!holder.contains(chip)&&[...rail.children].every(el=>hidden.has(el)))hide(holder)
          }
          return ()=>{for(const el of hidden)el.removeAttribute('data-ati-hidden')}
        },[shown,input.phase,pending])
        return shown.map(({o,chip,field:owner,image,button})=>{
          if(field!==owner)return null
          const remove=()=>{
            const range=imageSpan(field,o.ref)
            if(!locked&&range&&field.insertText('',range))field.focus()
          }
          const action=(label,kind,click,content)=>h('button',{type:'button',className:'ati-action ati-'+kind,disabled:locked,
            title:label,'aria-label':label,onClick:e=>{e.stopPropagation();click()}},content)
          const preview=()=>field.editor.getRootElement()?.closest('[data-composer-card]')
          return createPortal(h('span',{className:'ati-draft'+(image?'':' ati-gone'),contentEditable:false,
            onMouseDown:e=>e.preventDefault(),onClick:e=>e.stopPropagation()},
            image?h('button',{type:'button',title:'查看原图',onClick:()=>{
              if(button?.isConnected)button.click()
              else [...preview()?.querySelectorAll('button img')||[]].find(el=>el.src===image.previewUrl)?.closest('button')?.click()
            }},h('img',{src:image.previewUrl,alt:image.file.name||'截图',draggable:false})):
            '图片已失效，请重新粘贴',
            image&&action('先点正文选位置，再将此图移至光标','move',()=>movePicture(field,o),'移至光标'),
            action('移除图片','remove',remove,'×')),chip,o.ref)
        })
      }
      ctx.slots.inject('conversation.input.dock',()=>ctx.slots.register({
        name:'conversation.input.dock',id:'local-inline-images',order:-25,inject:sid=>({sid})
      },Pictures))
    }
    function installNative(ctx,enterNative,state){
      // Keep host slot failures local. Only advertise the panel after both
      // its tab and renderer register. Until then use the inline team pane.
      const parts=state.parts
      parts.navigate=typeof ctx.uiWorkspace?.openSession==='function'
      parts.editor=typeof ctx.conversation?.input?.for==='function'
      const hostSlot=(host,key,options,component)=>{
        const fail=()=>{parts[key]=false;console.warn('[AgentTeams] 入口未注册',options.name)}
        try{
          host.slots.inject(options.name,()=>{
            try{
              const off=host.slots.register(options,component)
              parts[key]=true
              return ()=>{delete parts[key];off?.()}
            }catch{fail()}
          })
        }catch{fail()}
      }
      const cache=new Map(),pending=new Map(),streams=new Map(),intents=new Map()
      // Native Chat intentionally ignores command-only activity. Contribute a
      // separate activity signal for our receipts, without a synthetic turn.
      const activity='local-team-receipts'
      if(ctx.uiConversation?.events?.register&&ctx.uiConversation?.views?.register){
        ctx.uiConversation.events.register({kind:activity,target:activity,
          match:e=>e.type==='command/run'&&e.data.name===mentionCommand?{role:'start',id:String(e.data.commandId)}:null,
          start:()=>true,update:()=>true,
          buildViewNode:c=>({key:c.key,id:c.id,kind:activity,target:activity,data:true})})
        ctx.uiConversation.views.register({target:activity,isActive:v=>v===true,create:()=>{
          let shown=false
          return {empty:false,replace:({nodes})=>shown=nodes.length>0,apply:({upserts})=>shown=shown||upserts.length>0}
        }})
      }
      let right=null,disposed=false,generation=0
      // The transcript is virtualized. Keep one scoped sheet while any team
      // surface is mounted, instead of copying it into every command record.
      let stylesheet,users=0
      function useStyles(visible=true){
        const effect=React.useInsertionEffect||useEffect
        effect(()=>{
          if(!visible)return
          if(!stylesheet){
            stylesheet=document.createElement('style')
            stylesheet.textContent=nativeStyle
            document.head.append(stylesheet)
          }
          users++
          return ()=>{if(--users===0){stylesheet.remove();stylesheet=null}}
        },[visible])
      }
      const read=async session=>{
        const current=cache.get(session)
        if(current&&current.expires>Date.now())return current.data
        if(pending.has(session))return pending.get(session)
        const token=generation
        const promise=api('identity',{session}).then(data=>{
          if(!disposed&&token===generation){
            if(cache.size>=48)cache.delete(cache.keys().next().value)
            cache.set(session,{data,expires:Date.now()+(data.speaker?15000:1800)})
          }
          return data
        }).finally(()=>{if(pending.get(session)===promise)pending.delete(session)})
        pending.set(session,promise)
        return promise
      }
      // A single snapshot and poller serves every command card, the dock and
      // the right pane. No per-message requests or subscriptions on plain chats.
      const streamFor=sid=>{
        if(!streams.has(sid))streams.set(sid,{sid,listeners:new Set(),view:{sid},timer:0,last:0})
        return streams.get(sid)
      }
      function unpack49(previous,packet){
        const prior=previous.data
        if(!packet.format)return packet
        if(packet.format==='full')return packet.data
        const invalid=()=>{throw Error('会话快照已失效，正在重新读取。')}
        if(!prior||!previous.revision)return invalid()
        if(packet.format==='same'&&previous.revision===packet.revision)return prior
        if(packet.format!=='delta'||packet.base!==previous.revision||!packet.rest||
          ['sessionId','team','bindingId'].some(k=>packet.rest[k]!==prior[k]))return invalid()
        const data={...packet.rest}
        for(const [key,rows] of Object.entries(packet.delta)){
          if(!['group','projects','callChains','members','tasks','workflows','reviewRows'].includes(key)||!Array.isArray(rows))return invalid()
          data[key]=rows.map((v,i)=>v===null?(prior[key]?.[i]??invalid()):v)
        }
        return data
      }
      const reviewPrefs=new Map()
      const reviewKey=id=>'agentteams.review59.'+id
      const enabled59=id=>{
        if(!id)return false
        if(reviewPrefs.has(id))return reviewPrefs.get(id)
        try{return localStorage.getItem(reviewKey(id))==='1'}catch{return false}
      }
      const refresh=async(sid,force=false)=>{
        const st=streams.get(sid)
        if(!st||disposed||!st.listeners.size)return
        if(st.loading){if(force)st.again=true;return}
        clearTimeout(st.timer)
        if(document.hidden&&!force)return
        st.loading=true
        const ctrl=st.controller=typeof AbortController==='undefined'?null:new AbortController()
        const deadline=ctrl&&setTimeout(()=>ctrl.abort(),30000)
        const previous=st.view
        try{
          const workspace=previous.data?.workspaceId
          const reviewWorkspace=enabled59(workspace)?workspace:undefined
          const packet=await api('sessionInfo',{session:sid,protocol:1,revision:previous.revision,reviewWorkspace},ctrl?.signal)
          const data=unpack49(previous,packet)
          if(data.kind==='team'&&data.workspaceId!==workspace&&enabled59(data.workspaceId))st.again=true
          if(data.sessionId!==sid||!Array.isArray(data.members)||!Array.isArray(data.projects))throw Error('团队会话绑定已变更。')
          if(isWorkspace(data)&&data.kind==='task'){
            const t=data.currentTask
            if(!t?.thread||data.thread!==t.thread||t.session&&t.session!==sid)throw Error('找不到与当前窗口匹配的任务。')
            const d=await api('detail',{session:sid,id:t.thread},ctrl?.signal)
            if(d.id!==t.thread||d.owner!==data.team||!d.window||d.window.thread!==t.thread||
              d.window.session&&d.window.session!==sid||d.window.bindingId!==data.bindingId||d.window.run!==d.run)
              throw Error('任务窗口已变更，请重新打开。')
            Object.assign(data,{detail:d,currentTask:d.window,run:d.run,revision:archiveVersion(d.window),archived:d.window.archived})
          }
          if(packet.format!=='same'){
            st.view={sid,data,revision:packet.format?packet.revision:undefined}
            if(data.kind==='team'&&typeof activity56!=='undefined'&&activity56.has(sid))scheduleActivity56()
          }
          st.failures=0
        }catch(e){
          st.failures=Math.min((st.failures||0)+1,4)
          st.view={sid,error:ctrl?.signal.aborted?'读取超时，将自动重试。':e.message||'无法读取团队会话。'}
        }
        finally{
          clearTimeout(deadline)
          st.loading=false;st.controller=null
          if(!disposed&&streams.get(sid)===st&&st.listeners.size){
            st.last=Date.now()
            if(st.view!==previous)for(const notify of st.listeners)notify(st.view)
            const current=st.view.data
            const active=current?.requirementReviewPending||current?.qaProgress?.active||current?.projects.some(p=>currentRun(p.status)||p.status==='queued')||current?.tasks?.some(t=>!t.archived&&(currentRun(t.status)||t.queued))||
              currentRun(current?.currentTask?.status)||current?.currentTask?.validation?.state==='running'||current?.tasks?.some(t=>t.validation?.state==='running')
            const delay=st.again?0:st.view.error?Math.min(30000,3750*2**st.failures):active?1200:st.warm>Date.now()?1600:20000
            st.again=false
            st.timer=setTimeout(()=>refresh(sid),delay)
          }
        }
      }
      function useRoom(sid){
        const [view,setView]=useState(null)
        useEffect(()=>{
          if(!sid)return
          const st=streamFor(sid)
          st.listeners.add(setView);setView(st.view)
          if(!st.last||Date.now()-st.last>3000)refresh(sid)
          return ()=>{
            st.listeners.delete(setView)
            if(!st.listeners.size){clearTimeout(st.timer);st.controller?.abort();streams.delete(sid)}
          }
        },[sid])
        return view?.sid===sid?view:{sid}
      }
      const invalidate=()=>{
        generation++;cache.clear();pending.clear()
        for(const sid of streams.keys())refresh(sid,true)
      }
      ctx.effect(()=>{
        const visible=()=>{if(!document.hidden)for(const sid of streams.keys())refresh(sid)}
        changes.addEventListener('profiles',invalidate)
        changes.addEventListener('entered',invalidate)
        document.addEventListener('visibilitychange',visible)
        return ()=>{
          disposed=true
          changes.removeEventListener('profiles',invalidate)
          changes.removeEventListener('entered',invalidate)
          document.removeEventListener('visibilitychange',visible)
          for(const st of streams.values()){clearTimeout(st.timer);st.controller?.abort()}
          cache.clear();streams.clear();pending.clear();intents.clear()
        }
      },'teams.sessionCache')
      const facade=sid=>{
        const binding=ctx.sessions.binding(sid)
        return binding&&ctx.conversation.input.for(binding.ctx)
      }
      const latest=sid=>streams.get(sid)?.view.data||cache.get(sid)?.data
      const claim=(session,team,member)=>{
        // Freeze the target and revisions when the chip is chosen, before the
        // user starts composing. Never retarget a draft to another round.
        const frozen=windowStamp(latest(session))
        let retry
        return {
          name:'agentteams-'+member.id,token:'@'+member.name+' ',hint:'直接交给 '+member.name,attachments:true,
          async submit(args,actx,attachments=[]){
            const state=facade(session)?.state.getSnapshot()
            let text=args.trim()
            if(state?.occurrences?.some(isPicture)){
              const images=ctx.conversation.resolveDraftAttachments(state.attachmentIds).filter(a=>a.kind==='image')
              text=pictureCommand(text,state,images)
            }
            if(!text)throw Error('请填写要交给 '+member.name+' 的消息。')
            if(text.length>16000)throw Error('消息最多 16000 字。')
            const pictures=attachments.filter(a=>a.type==='image')
            if(attachments.some(a=>!['image','file'].includes(a.type))||attachments.length-pictures.length>1||
              pictures.length>8||pictures.reduce((n,a)=>n+(a.data?.length||0),0)>8388624)
              throw Error('点名每次最多可附 8 张图片（共 6 MB）和一个文件。')
            const binding=ctx.sessions.binding(session)
            if(!binding||binding.ctx!==actx)throw Error('原会话已切换，请重新点名。')
            if(state?.occurrences?.some(o=>!isPicture(o)))throw Error('点名消息不转发原会话引用，请改为附加原文件。')
            const identity=await read(session)
            const live=latest(session)
            if(identity.kind==='task'){
              if(!frozen||JSON.stringify(windowStamp(live))!==JSON.stringify(frozen)||!canFollow(live))
                throw Error('任务或分工已更新，请核对后重新点名。')
              const actor=live.members?.find(a=>a.id===member.id&&a.name===member.name)
              if(!actor||!taskMember(live,actor))throw Error('此成员目前无法接收本轮补充。')
              if(currentRun(live.currentTask.status)&&(text.length>4000||attachments.length))
                throw Error('执行中可补充 4000 字以内的文字。请在新消息中发送附件。')
            }else if(frozen)throw Error('任务窗口已切换，请重新点名。')
            if(!mayPost(identity)||identity.team!==team||!identity.members?.some(a=>a.id===member.id&&a.enabled&&a.name===member.name))
              throw Error('本会话已无法点名该成员，请刷新团队后重新选择。')
            if(ctx.sessions.binding(session)?.ctx!==actx)throw Error('原会话已切换，请重新点名。')
            if(!retry||retry.text!==text||retry.files.length!==attachments.length||attachments.some((a,i)=>{
              const old=retry.files[i]
              return old.type!==a.type||old.receiptId!==a.receiptId||old.data!==a.data||old.name!==a.name
            }))retry={text,files:attachments,id:newMessageId()}
            const body={...frozen,target:member.id,targetName:member.name,text,requestId:retry.id}
            const result=await ctx.remote.commands.execute(session,'/'+mentionCommand+' '+JSON.stringify(body),attachments)
            if(!result?.ok)throw Error(result?.error?.message||'点名命令未能送达，请检查连接。')
            const outcome=result.value?.result
            if(!outcome)throw Error('当前会话没有点名命令，请从左侧团队入口打开。')
            if(outcome.kind!=='success')return {kind:'error',text:outcome.text||'提交失败，请检查团队设置。'}
            retry=null
            // Only the live owner's send callback may consume a short-lived proposal.
            // A command card can render again on reconnect and must never start work.
            if(identity.kind==='team'&&identity.bindingId&&!attachments.length&&text==='按上次已批准的用例复测'){
              const receipt=parseObject(outcome.text)
              if(receipt?.qaQuick&&receipt.qaIntent==='rerun'&&receipt.qaId&&receipt.qaAnchor&&
                receipt.requestId===body.requestId&&receipt.team===team&&receipt.target===member.id&&
                ctx.sessions.binding(session)?.ctx===actx){
                let result
                try{
                  result=await api('browserCheck',{session,bindingId:identity.bindingId,team,op:'quickRetest',
                    id:receipt.qaId,token:receipt.qaQuick,anchor:receipt.qaAnchor,requestId:body.requestId})
                }catch{
                  // The command was already delivered. Never retry the launch on an
                  // ambiguous network result. Reconcile with the persisted card.
                }
                if(result?.action==='choose'&&result.id===receipt.qaId&&ctx.sessions.binding(session)?.ctx===actx)
                  changes.dispatchEvent(new CustomEvent('qa-open',{detail:session}))
              }
            }
            refresh(session,true)
            return {kind:'success'}
          }
        }
      }
      // The editor persists only the visible spelling, never the submit
      // closure. A restored supplement must be re-bound by the user. The
      // short suffix is a display aid and is never used to look up a job.
      // DSH's persisted command schema only accepts a leading slash. Keep
      // @ as the primary picker and use a slash spelling for the bound note.
      const supplementTag=/^\/补充@(.{1,48})〔#([\w-]{1,8})〕/u
      const reselect='原任务已更新或草稿已恢复，请重新选择要补充的任务。'
      const restoreSupplement=(data,token)=>{
        const tag=supplementTag.exec(token)
        if(!tag)return
        const a=data?.members?.find(a=>a.name===tag[1])
        return {name:'agentteams-'+(a?.id||'')+':expired',attachments:true,token:tag[0]+' ',hint:reselect,
          async submit(){throw Error(reselect)}}
      }
      const supplementClaim=(sid,data,member,p)=>{
        const {bindingId,team}=data,{run,thread}=p,version=p.receipt.version
        const name='agentteams-'+member.id+':'+run+':'+version
        let submitting=false,retry
        return {name,attachments:true,token:'/补充@'+member.name+'〔#'+run.slice(0,8)+'〕 ',hint:'补充原任务要求，限 4000 字',
          async submit(args,actx,attachments=[]){
            const live=latest(sid),state=facade(sid)?.state.getSnapshot()
            let text=args.trim()
            const binding=ctx.sessions.binding(sid),host=binding?.session?.getSnapshot()
            const project=live?.projects?.find(x=>x.run===run&&x.thread===thread&&x.member===member.id)
            if(submitting||state?.claim?.name!==name||binding?.ctx!==actx||host&&(host.sessionId!==sid||host.removed||host.subagent)||
              !mayPost(live)||!live.active||live.pending||live.sessionId!==sid||live.kind!=='team'||live.team!==team||live.bindingId!==bindingId||
              !live.members.some(a=>a.id===member.id&&a.enabled&&a.name===member.name)||
              project?.execution?.task===null||live.group?.some(m=>m.kind==='user'&&m.run===run&&m.deleted)||
              project?.receipt?.version!==version||!project?.receipt?.actions?.includes('supplement'))
              throw Error(reselect)
            if(attachments.length!==(state.attachmentIds?.length||0)||!validTopicMedia79(state)||
              state.occurrences?.some(o=>!isPicture(o))||state.quotes?.length||facade(sid)?.draftSnapshot?.quotes?.length)
              throw Error('请检查附件是否有效，移除其他引用后再补充。')
            if(state.occurrences?.some(isPicture)){
              const images=ctx.conversation.resolveDraftAttachments(state.attachmentIds).filter(a=>a.kind==='image')
              text=pictureCommand(text,state,images)
            }
            if(!text&&attachments.length)text='请结合补充的附件核对原要求。'
            if(!text||text.length>4000)throw Error('请填写 4000 字以内的补充要求。')
            if(live.members.some(a=>text.includes('@'+a.name)||text.includes('＠'+a.name)))
              throw Error('补充只发给所选任务。需要多人分工时，请切换到「另开一单」。')
            submitting=true
            try{
              const body={op:'supplement',session:sid,team,bindingId,member:member.id,thread,run,version,text,confirmed:true}
              let result
              if(attachments.length){
                // Only a DSH command can admit actual file uploads. The group
                // control API cannot accept client-provided paths or references.
                const pictures=attachments.filter(a=>a.type==='image')
                if(attachments.some(a=>!['image','file'].includes(a.type))||attachments.length-pictures.length>1||
                  pictures.length>8)
                  throw Error('补充每次最多 8 张图片（共 6 MB）和一个文件。')
                const ids=JSON.stringify(state.attachmentIds)
                if(!retry||retry.ids!==ids||retry.text!==text)retry={id:newMessageId(),ids,text}
                const command='/'+mentionCommand+' '+JSON.stringify({...body,requestId:retry.id})
                const response=await ctx.remote.commands.execute(sid,command,attachments)
                if(!response?.ok)throw Error(response?.error?.message||'补充未确认，请核对原任务。')
                const outcome=response.value?.result
                if(outcome?.kind!=='success')throw Error(outcome?.text||'补充未确认，请核对原任务。')
                result=parseObject(outcome.text)
              }else result=await api('groupControl',body)
              if(!result?.noteId||result.member!==member.id||result.thread!==thread||result.run!==run)
                throw Error('未能确认补充是否送达，请先核对原任务记录。')
              return {kind:'success',text:'已加入 '+member.name+' 的原任务，将在下一步处理。'}
            }finally{submitting=false;refresh(sid,true)}
          }}
      }
      const exact=(sid,data,token)=>{
        if(!mayPost(data))return
        const member=data.members?.find(a=>taskMember(latest(sid)||data,a)&&'@'+a.name===token.trimEnd())
        return member?claim(sid,data.team,member):undefined
      }
      const source={
        trigger:'@',name:'agentteams',order:-100,showGroupTitle:false,
        async candidates({sessionId},{query,signal,position,quoted}){
          if(quoted)return []
          const info=await read(sessionId).catch(()=>null)
          if(!mayPost(info)||signal.aborted)return []
          if(position!=='leading'){
            const draft=info.kind==='team'&&facade(sessionId)?.state.getSnapshot()
            if(!draft||supplementTag.test(draft.claim?.token)||!(draft.phase==='plain'||draft.phase==='claimed'&&draft.claim?.name?.startsWith('agentteams-'))||draft.occurrences?.some(o=>!isPicture(o)))return []
          }
          return info.members.filter(a=>taskMember(latest(sessionId)||info,a)&&a.name.toLowerCase().includes(query.toLowerCase())).map(a=>({
            name:a.name,section:'团队成员 · '+info.name,description:[dutyOf(a),a.model].filter(Boolean).join(' · '),
            icon:()=>face(a,22),value:JSON.stringify([info.team,a.id,a.name])
          }))
        },
        onPick({session,candidate,position,span}){
          const [team,id,name]=JSON.parse(candidate.value)
          const sid=session.sessionId,choice=claim(sid,team,{id,name})
          if(position==='inline'){
            // A DSH command chip must be first. Move just the selected token,
            // leaving the rest of the editor and all image positions intact.
            const target=facade(sid),state=target?.state.getSnapshot()
            if(supplementTag.test(state?.claim?.token))return 'handled'
            if(state?.phase==='claimed'&&state.claim?.name?.startsWith('agentteams-')){
              if(state.draftRev===span.draftRev&&span.start>=1&&target.insertText('@'+name+' ',span))target.focus()
              return 'handled'
            }
            if(state?.phase!=='plain'||state.draftRev!==span.draftRev||!target.insertText('',span))return 'handled'
            const rev=target.state.getSnapshot().draftRev
            if(!target.beginCommand(choice,{start:0,end:0,draftRev:rev})){
              target.insertText('@'+name+' ',{start:span.start,end:span.start,draftRev:rev})
              target.notify?.('error','未绑定收件人，请点「@ 成员」后再发送。')
            }
            target.focus()
            return 'handled'
          }
          return {claim:choice}
        },
        matchSpace({sessionId},token){
          const picked=exact(sessionId,cache.get(sessionId)?.data,token)
          if(picked)return {claim:picked}
        },
        async matchClaim({sessionId},token){return exact(sessionId,await read(sessionId).catch(()=>null),token)}
      }
      const restoreSource={
        trigger:'/',name:'agentteams-supplement',showGroupTitle:false,async candidates(){return []},onPick(){},
        async matchClaim({sessionId},token){
          if(supplementTag.test(token))return restoreSupplement(await read(sessionId).catch(()=>null),token)
        },
        async matchEnter(_,line){
          if(supplementTag.test(line))throw Error(reselect)
        }
      }
      const registerSource=(key,handler,label)=>ctx.effect(()=>{
        try{
          const off=ctx.inputTriggers.registerSource(handler)
          parts[key]=true
          return ()=>{delete parts[key];off?.()}
        }catch{parts[key]=false}
      },label)
      // Task affinity lives in the same native draft as the prompt. No global
      // "last task" or separate text buffer. The receipt code is resolved only
      // after DSH locks the draft, and is never a substitute for authorisation.
      const issueSource79='agentteams-topic'
      const topicChips79=input=>(input?.occurrences||[]).filter(o=>o.source===issueSource79)
      const stale79='原任务已结束或会话已变化，请重新选择任务或独立提问。'
      const topicCache79=new WeakMap()
      function validTopicMedia79(state){
        if(!state.attachmentIds?.length)return true
        const files=ctx.conversation?.resolveDraftAttachments?.(state.attachmentIds)
        return files?.length===state.attachmentIds.length&&files.every(a=>['image','file'].includes(a.kind))
      }
      function topics79(sid,data){
        if(!data||data.sessionId!==sid||data.kind!=='team'||!data.bindingId||!data.active||data.pending||!mayPost(data))return []
        if(topicCache79.has(data))return topicCache79.get(data)
        const jobs=new Map(),codes=new Map(),out=[]
        const halted=new Set((data.workControls||[]).filter(w=>w.mode==='halt').map(w=>w.anchor))
        for(const p of data.projects||[]){
          if(!p.anchor?.startsWith('u:')||!['pending','sent'].includes(p.dispatchState))continue
          if(!jobs.has(p.anchor))jobs.set(p.anchor,[])
          jobs.get(p.anchor).push(p)
        }
        for(const m of data.group||[]){
          if(!jobs.has(m.key)||!/^[a-f0-9]{10}$/.test(m.issueCode||''))continue
          codes.set(m.issueCode,(codes.get(m.issueCode)||0)+1)
          if(m.deleted||m.followup||halted.has(m.key))continue
          const group=jobs.get(m.key)
          out.push({key:m.key,code:m.issueCode,label:roundExcerpt37(m.text||'')||'原问题',at:tick(m.time),
            names:[...new Set(group.map(p=>p.name||data.members?.find(a=>a.id===p.member)?.name).filter(Boolean))].join('、'),
            status:group.some(p=>p.status==='approval')?'待审批':group.some(p=>p.receipt?.paused)?'已暂停':
              group.some(p=>p.status==='running')?'执行中':group.some(p=>p.dispatchState==='pending')?'待处理':'待汇总'})
        }
        const unique=out.filter(o=>codes.get(o.code)===1)
        topicCache79.set(data,unique)
        return unique
      }
      function decode79(ref){
        try{
          const value=JSON.parse(ref)
          if(Array.isArray(value)&&value.length===6&&value.every(v=>typeof v==='string')&&['',' '].includes(value[5]))return value
        }catch{}
        return []
      }
      function resolve79(sid,data,ref){
        const [session,binding,team,key,code]=decode79(ref)
        if(!sid||session!==sid||data?.sessionId!==sid||binding!==data.bindingId||team!==data.team||
          !data.active||data.kind!=='team'||data.pending||!mayPost(data))return
        if(!key&&!code)return {key:'',label:'独立提问'}
        return topics79(sid,data).find(t=>t.key===key&&t.code===code)
      }
      const spelling79=ref=>{
        const [sid,,,anchor]=decode79(ref)
        if(!sid)return '未关联'
        const name=resolve79(sid,latest(sid),ref)?.label
        return anchor?'补充 · '+(name?Array.from(name).slice(0,16).join('')+(Array.from(name).length>16?'…':''):'请核对原任务'):'独立提问'
      }
      function chooseTarget79(sid,anchor,expected){
        const input=facade(sid),state=input?.state.getSnapshot(),host=ctx.sessions.binding(sid)?.session?.getSnapshot()
        const data=latest(sid),choices=topics79(sid,data),pick=choices.find(t=>t.key===anchor)
        const prior=topicChips79(state)
        if(!parts.topic79||host?.sessionId!==sid||host.removed||host.subagent||data?.sessionId!==sid||data.kind!=='team'||
          !data.bindingId||!data.active||data.pending||!mayPost(data)||anchor&&!pick||
          expected&&(expected.team!==data.team||expected.bindingId!==data.bindingId))throw Error(stale79)
        if(state?.phase!=='plain'||input.editor?.isComposing?.()||!input.canInsertReferences?.()||
          prior.length>1||prior.length&&prior[0].offset!==0||/^\s*(?:[/@＠]|【追加 #)/u.test(state.draft))
          throw Error('已有指令、点名或引用位置异常，请先核对输入框。')
        const span={start:0,end:prior.length,draftRev:state.draftRev}
        if(anchor==null){
          if(!prior.length)return true
          if(decode79(prior[0].ref)[5]&&state.draft[prior[0].length]===' ')span.end++
          if(!input.insertText('',span))throw Error('草稿已变化，请重试。')
        }else{
          if(anchor&&(!validTopicMedia79(state)||state.occurrences?.some(o=>o.source!==issueSource79&&!isPicture(o))||input.draftSnapshot?.quotes?.length))
            throw Error('请检查附件是否有效，移除其他引用后再补充。')
          // The native editor inserts a separator only if the draft doesn't
          // already start with one. Remember which space we own on removal.
          const separator=prior.length?decode79(prior[0].ref)[5]||'':state.draft.startsWith(' ')?'':' '
          const ref=JSON.stringify([sid,data.bindingId,data.team,anchor,pick?.code||'',separator])
          const label=spelling79(ref)
          if(!input.insertReference?.({source:issueSource79,ref,label,appearance:'session',clipboardText:label},span))
            throw Error('无法添加关联，请检查草稿后重试。')
        }
        input.focus()
        return true
      }
      const topicCodec79={
        clipboardText:spelling79,
        async serialize(ref,signal){
          // Host publishes the locked phase immediately after invoking the
          // reference codecs. Never trust a pasted chip in another Session.
          await Promise.resolve()
          const [sid]=decode79(ref)
          if(!sid||signal?.aborted)throw Error(stale79)
          const input=facade(sid),state=input?.state.getSnapshot(),chips=topicChips79(state)
          const host=ctx.sessions.binding(sid)?.session?.getSnapshot(),pick=resolve79(sid,latest(sid),ref)
          if(disposed||!pick||host?.sessionId!==sid||host.removed||host.subagent||state?.phase!=='sending'||
            chips.length!==1||chips[0].offset!==0||chips[0].ref!==ref)throw Error(stale79)
          const body=state.draft.slice(chips[0].length),text=body.trim()
          if(!text&&!state.attachmentIds?.length)throw Error('请先填写要发送的内容。')
          if(/^(?:[/@＠]|【追加 #)/u.test(text))throw Error('点名或发送命令前，请先取消输入框的任务关联。')
          if(!pick.key)return '新问题：'
          const prefix='【追加 #'+pick.code+'】'
          if(!validTopicMedia79(state)||state.occurrences.some(o=>o.source!==issueSource79&&!isPicture(o))||input.draftSnapshot?.quotes?.length)
            throw Error('请检查附件是否有效，移除其他引用后再补充。')
          if(body.includes('\n\n')||prefix.length+body.length>2000)throw Error('请移除空行，过长内容可拆开发送或改为独立提问。')
          if(/^(?:另一个问题|另外(?:一个)?问题|新任务|新问题|另外帮我|换个话题)/u.test(text))throw Error('内容要求另开问题，请先切换为独立提问。')
          return !text?prefix+' 请核对补充的附件。':prefix
        }
      }
      registerSource('topic79',{trigger:'@',name:issueSource79,showGroupTitle:false,
        async candidates(){return []},onPick(){},codec:topicCodec79},'teams.topic')
      // Keep the wire spelling intact for replay and export. A coincidental
      // literal in a non-team conversation must still render verbatim.
      if(ctx.uiConversation?.userText?.register){
        try{
          ctx.uiConversation.userText.register({id:issueSource79,order:12,match(text,from){
            if(from!==0)return
            const hit=/^【追加 #([a-f0-9]{10})】/u.exec(text)
            if(hit)return {id:issueSource79,start:0,end:hit[0].length,data:{code:hit[1]}}
          }})
          hostSlot(ctx,'topicMessage79',{name:'conversation.user.text.node',key:issueSource79,inject:sid=>({sid})},
            function TopicMessage79({sid,node,raw}){
              const {data}=useRoom(sid)
              const original=data?.kind==='team'&&data.sessionId===sid&&data.group?.find(m=>!m.deleted&&m.issueCode===node.data.code)
              return original?h('span',{className:'at79-prompt',title:roundExcerpt37(original.text||'')},'补充要求'):raw
            })
        }catch{parts.topicMessage79=false}
      }
      registerSource('supplement',restoreSource,'teams.restoreSupplement')
      registerSource('mention',source,'teams.mentions')
      const mention=(sid,team,member,mode='parallel')=>{
        if(!member?.enabled)throw Error('该成员已停用，请刷新后再试。')
        const target=facade(sid),draft=target?.state.getSnapshot()
        if(!target||!draft)throw Error('请先打开团队会话。')
        if(topicChips79(draft).length)throw Error('点名另开分工前，请先取消输入框的任务关联。')
        const replacing=draft.phase==='claimed'&&draft.claim?.name?.startsWith('agentteams-')
        if(replacing&&supplementTag.test(draft.claim.token))throw Error('已选定补充任务。需要重新点名时，请先切换到「另开一单」。')
        if((draft.phase!=='plain'&&!replacing)||draft.occurrences?.some(o=>!isPicture(o)))throw Error('请先结束当前命令或移除引用，再点名。')
        if(replacing&&mode!=='replace'&&latest(sid)?.kind==='team'&&target.insertText&&target.caretSpan){
          if(draft.claim.name==='agentteams-'+member.id)throw Error('已点名该成员，请选择另一位。')
          const cursor=target.caretSpan().end
          const body=draft.draft.trimStart().slice(draft.claim.token.trimEnd().length).trim()
          if(mode==='relay'&&!body)throw Error('请先填写上一位成员要做的事，再选接力。')
          const join=mode==='relay'?'，然后 ':!body||/[，,、；;。！!？?]$/.test(body)?' ':'，'
          if(cursor<1||!target.insertText(join+'@'+member.name+' ',{start:cursor,end:cursor,draftRev:draft.draftRev}))
            throw Error('无法在当前光标处插入成员，请将光标放在上一位成员的要求后。')
          target.focus()
          return
        }
        const old=addressed(draft.draft,cache.get(sid)?.data?.members||[])
        // A claimed recipient is one atomic node in the editor, regardless of name length.
        const end=replacing?1:old?draft.draft.length-draft.draft.trimStart().length+1+old.name.length:/^\s*[@＠]\s*$/.test(draft.draft)?draft.draft.length:0
        if(!target.beginCommand(claim(sid,team,member),{start:0,end,draftRev:draft.draftRev})){
          if(draft.draft)throw Error('输入内容已变更，请从输入框的 @ 列表重新选择。')
          target.setDraft('@'+member.name+' ')
        }
        target.focus()
      }
      const openRecord=(sid,params={})=>fire('team-record',{session:sid,...params})
      const openPanel=(sid,options={})=>{
        if(right&&parts.pane&&right.mounted.getSnapshot()===sid){
          if(options.toggle&&right.active?.()?.kind===sideKind&&right.isExpanded?.()&&right.toggleExpanded)right.toggleExpanded()
          else right.openTab(sideKind,{params:options})
        }else fire('inline',{session:sid,...options})
      }
      const navigate=async(session,options)=>{
        if(!session)throw Error('没有找到对应的会话，请刷新后重试。')
        if(options)intents.set(session,{options,until:Date.now()+15000})
        try{await ctx.uiWorkspace.openSession(session)}
        catch(e){intents.delete(session);throw e}
      }
      const swap=async(data,kind,options)=>{
        const res=await api('openWorkspace',{workspaceId:data.workspaceId,team:data.team,bindingId:data.bindingId,
          revision:data.bindingRevision??data.revision,kind})
        if(res.bindingId!==data.bindingId||res.kind!==kind)throw Error('工作区绑定已更换，请从团队工作区重新进入。')
        await navigate(res.sessionId||res.session,options)
      }
      const openResult=async(sid,data,res)=>{
        const t=res?.task
        if(!t?.thread||t.bindingId!==data.bindingId||t.sourceSession!==sid||res.thread!==t.thread)
          throw Error('请刷新后在当前会话的任务列表中核对这份任务。')
        if(!t.session&&!t.sessionId||t.fallback||res.fallback)return openRecord(sid,{thread:t.thread,routeSession:sid})
        try{await navigate(t.sessionId||t.session,{thread:t.thread})}
        catch{openRecord(sid,{thread:t.thread,routeSession:sid})}
      }
      const messageText=m=>(m?.to?'@'+m.to+' ':'')+(m?.text||'')
      const openRun=(sid,p)=>openPanel(sid,{thread:p.thread,run:p.run})
      const viewRun=(sid,p)=>p.sessionId?Promise.resolve().then(()=>ctx.uiWorkspace.openSession(p.sessionId)).catch(()=>openRun(sid,p)):openRun(sid,p)
      // A handoff can continue an existing chain from a new chat turn. Keep
      // the two identities separate, and join historical runs by ID only.
      const flowCache75=new WeakMap()
      function flowIndex75(data){
        if(flowCache75.has(data))return flowCache75.get(data)
        const index=teamRounds37(data),chains=new Map(),messages=new Map(),tasks=new Map()
        for(const c of data.callChains||[])for(const n of c.nodes)chains.set(n.run,c)
        for(const m of data.group){
          if(!m.run||m.deleted||index.messages.get(m.key)!==m)continue
          const p=index.runs.get(m.run)
          if(!p||p.thread!==m.thread||(p.anchor||'r:'+p.run)!==m.anchor)continue
          if(!messages.has(m.run))messages.set(m.run,[])
          messages.get(m.run).push(m)
        }
        for(const w of data.workflows||[])for(const t of w.tasks||[]){
          for(const v of [...(t.versions||[]),t])if(v.run){
            const p=index.runs.get(v.run)
            if(!p||p.workflow!==w.id||p.node!==t.id||p.anchor!==w.anchor)continue
            tasks.set(v.run,{workflow:w.id,phase:t.phase||t.stageId||t.id,node:t.id,round:v.round})
          }
        }
        const result={...index,chains,byRun:messages,tasks}
        flowCache75.set(data,result)
        return result
      }
      function flowLinks75(sid,data,item){
        if(!scope43(sid,data)||!item||item.deleted)return []
        const index=flowIndex75(data)
        const accepted=item.kind==='accepted',job=accepted&&index.runs.get(item.run)
        if(accepted?(!job?.receipt?.accepted||job.thread!==item.thread||job.member!==item.agent):index.messages.get(item.key)!==item)return []
        const owner=index.owners.get(item.key)
        const anchor=owner?.anchor||item.anchor
        const candidates=new Set()
        const shared=item.mine&&item.kind==='user'&&index.runs.get(item.run)?.plan===anchor&&item.key===owner?.prompt.key
        if(item.run&&!shared){
          if(accepted||index.byRun.get(item.run)?.includes(item))candidates.add(item.run)
        }else if(anchor){
          const next=item.followup?.nextRun||index.messages.get(item.originKey)?.followup?.nextRun
          if(next){
            if(index.runs.get(next)?.anchor===anchor)candidates.add(next)
          }else if(item.replySources?.length){
            for(const key of item.replySources){
              const m=index.messages.get(key)
              if(m?.kind==='reply'&&m.anchor===anchor&&index.byRun.get(m.run)?.includes(m))candidates.add(m.run)
            }
          }else{
            for(const p of owner?.projects||[])candidates.add(p.run)
            for(const c of data.callChains||[])if(c.source===item.key)for(const n of c.nodes)candidates.add(n.run)
          }
        }
        const nodes=[],steps=new Map(),plans=new Set()
        if(!item.run)for(const w of data.workflows||[])if(w.id&&w.anchor===anchor)plans.add(w.id)
        for(const run of candidates){
          const p=index.runs.get(run),t=index.tasks.get(run),c=index.chains.get(run)
          if(!p||p.workflow&&!t||data.callChains&&!c&&!t)continue
          const target={...t,run,anchor:c?.key||p.anchor||'r:'+run}
          const actor=p.name||data.members.find(m=>m.id===p.member)?.name||'成员'
          const label=[actor,t?.phase,t?.round&&'第 '+t.round+' 轮',p.execution?.task===null?'':(p.todo||p.title||p.execution?.task)?.slice(0,28)].filter(Boolean).join(' · ')
          nodes.push({label,focus:{...target,view:'node'}})
          if(t){
            plans.add(t.workflow)
            const key=JSON.stringify([t.workflow,t.phase,t.round])
            if(!steps.has(key))steps.set(key,{label:t.phase+(t.round?' · 第 '+t.round+' 轮':''),focus:{...target,view:'step'}})
          }
        }
        const links=[]
        for(const [title,entries] of [['查看执行节点',nodes],['查看所属步骤',[...steps.values()]]]){
          entries.forEach(({label,focus},i)=>links.push({focus,label:entries.length===1?title:title+' '+(i+1)+' · '+label}))
        }
        for(const workflow of plans)links.push({label:'查看完整计划',focus:{view:'plan',workflow,anchor}})
        return links
      }
      function activeFlow75(sid,data){
        const live=latest(sid)
        if(scope43(sid,data)&&scope43(sid,live)===scope43(sid,data)&&ctx.sessions.binding(sid)&&
           (!right||right.mounted.getSnapshot()===sid))return live
      }
      function GroupMenu({sid,data,item,native=false,relayOnly=false,edition}){
        const [files,include]=useState([])
        const [view,set]=useState(''),[error,report]=useState(''),[value,edit]=useState(''),[busy,wait]=useState(false)
        const [recipient,choose]=useState('')
        const button=useRef(null),popup=useRef(null),lock=useRef(false),req=useRef(null)
        const [showFlow,pinFlow]=useState(false),submenu=useRef(null)
        const close=()=>{if(!lock.current){pinFlow(false);set('');report('')}}
        const people=data.members.filter(a=>a.enabled)
        const member=people.find(a=>a.id===item.agent)
        const leader=people.find(a=>a.id===data.leader)
        const p=data.projects.find(p=>p.run===item.run&&(!item.thread||p.thread===item.thread))
        const scope=scope43(sid,data),index=scope&&teamRounds37(data)
        const parent=index?.owners.get(item.key),branch=branch43(sid,data,item)
        const selected=useRef(null)
        const focus=()=>button.current?.focus?.({preventScroll:true})
        const act=async fn=>{
          if(lock.current)return
          lock.current=true;wait(true);report('')
          try{await fn();set('');refresh(sid,true)}
          catch(e){report(e.message||'操作未完成')}
          finally{lock.current=false;wait(false)}
        }
        const mark=(op,extra)=>act(()=>api('groupMark',{session:sid,team:data.team,bindingId:data.bindingId,
          key:item.key,version:item.version,op,...extra}))
        const select=mode=>{
          pinFlow(false);report('');set(mode);req.current=null;include([])
          selected.current=mode===branch?.op?branch:null
          const assigned=parent&&p&&!p.plan&&p.thread===item.thread&&people.find(a=>a.id===p.member)
          choose(edition?'':(selected.current?.member||(mode==='reply'?assigned||member||leader:mode==='hand'?leader:people.find(a=>a.id!==(relayOnly?p?.member:item.agent)&&!a.isLeader)))?.id||'')
          edit(mode==='edit'?item.text:mode==='hand'?'请接手这条消息，结合已有结果安排后续工作并汇总。':'')
        }
        const send=()=>act(async()=>{
          const a=people.find(a=>a.id===recipient)
          if(!a||!mayPost(data)||data.sessionId!==sid)throw Error('请重新选择本群成员')
          const live=latest(sid),pinned=selected.current
          if(scope&&(scope43(sid,live)!==scope||!ctx.sessions.binding(sid)))throw Error('团队会话已切换，请重新选择消息。')
          if(edition&&(!scope||view!=='forward'||!button.current||right&&right.mounted.getSnapshot()!==sid||
             !live.members.some(m=>m.id===a.id&&m.enabled&&m.name===a.name)||
             !matchDelivery(live,{sid,team:data.team,bindingId:data.bindingId,owner:item.key,revision:item.version,...edition})))
            throw Error('文件或成员已变化，请返回交付中心重新选择。')
          if(pinned){
            const now=branch43(sid,live,item)
            if(!now||now.op!==view||now.scope!==pinned.scope||now.run!==pinned.run||now.thread!==pinned.thread||
               now.version!==pinned.version||now.member.id!==pinned.member.id||a.id!==pinned.member.id||a.name!==pinned.member.name)
              throw Error('原分工已更新，请重新选择消息。')
            if(view==='supplement'){
              const text=value.trim()
              if(!text||text.length>4000)throw Error('请填写 4000 字以内的补充要求。')
              const {thread,run,version}=pinned
              const result=await api('groupControl',{op:view,session:sid,team:data.team,bindingId:data.bindingId,
                thread,run,version,member:a.id,text,confirmed:true})
              if(!result.noteId||result.member!==a.id||result.thread!==thread||result.run!==run)
                throw Error('未能确认补充是否送达，请先核对原任务记录。')
              return
            }
          }
          const body={target:a.id,targetName:a.name,team:data.team,bindingId:data.bindingId,
            text:value.trim()||(edition?'请查收所选版本。':view==='forward'?'请查收这条转发。':''),
            quote:{key:item.key,version:item.version,kind:view==='follow'?'reply':view,
              ...(edition?{indices:[edition.index],ordinal:edition.ordinal}:files.length?{indices:files}:{})}}
          const hash=JSON.stringify(body)
          if(req.current?.hash!==hash)req.current={id:newMessageId(),hash}
          const result=await ctx.remote.commands.execute(sid,'/'+mentionCommand+' '+JSON.stringify({...body,requestId:req.current.id}),[])
          const done=result?.value?.result
          if(!result?.ok||done?.kind!=='success')throw Error(done?.text||result?.error?.message||'发送未确认，请检查当前会话')
          if(scope&&display43(sid,data)?.only)change43(sid,data,{only:null})
        })
        onLayout(()=>{
          if(!view||!popup.current||!button.current)return
          const el=popup.current,trigger=button.current,doc=trigger.ownerDocument,win=doc.defaultView
          const source=el.querySelector('.at18-chain')
          function place(){
            const rect=trigger.getBoundingClientRect()
            const x=Math.max(8,Math.min(win.innerWidth-el.offsetWidth-8,rect.right-el.offsetWidth))
            const y=rect.bottom+6+el.offsetHeight<=win.innerHeight-8?rect.bottom+6:Math.max(8,rect.top-el.offsetHeight-6)
            Object.assign(el.style,{left:x+'px',top:y+'px'})
            const fly=submenu.current
            if(!fly||!source)return
            const bounds=el.getBoundingClientRect(),row=source.getBoundingClientRect()
            const left=bounds.right+fly.offsetWidth<win.innerWidth-8?bounds.right-1:
              Math.max(8,bounds.left-fly.offsetWidth+1)
            Object.assign(fly.style,{left:left+'px',top:Math.max(8,Math.min(row.top-6,win.innerHeight-fly.offsetHeight-8))+'px'})
          }
          place()
          // The native side pane can still be animating when the user opens the menu.
          const settling=[80,200,400,700].map(ms=>win.setTimeout(place,ms))
          const away=e=>{if(!el.contains(e.target)&&!trigger.contains(e.target))close()}
          const escape=e=>{
            if(e.key==='Escape'||e.key==='ArrowLeft'&&showFlow){
              e.preventDefault();e.stopPropagation()
              if(showFlow){pinFlow(false);source?.focus({preventScroll:true})}
              else{close();focus()}
            }
          }
          doc.addEventListener('pointerdown',away,true)
          doc.addEventListener('keydown',escape,true)
          win.addEventListener('resize',place)
          doc.addEventListener('scroll',place,true)
          el.querySelector('textarea')?.focus({preventScroll:true})
          return ()=>{settling.forEach(id=>win.clearTimeout(id));doc.removeEventListener('pointerdown',away,true);doc.removeEventListener('keydown',escape,true)
            win.removeEventListener('resize',place);doc.removeEventListener('scroll',place,true)}
        },[view,error,showFlow])
        useEffect(()=>{close()},[sid,scope,item.key,item.version])
        if(item.deleted)return null
        const line=(op,label,click,danger)=>h('button',{key:op,type:'button',className:'at18-choice at18-'+op+(danger?' danger':''),
          role:'menuitem',disabled:busy,onClick:click},label)
        const clip=text=>act(()=>navigator.clipboard.writeText(text))
        const quote=messageText(item)
        const from=item.mine?'我':item.name
        const form=['reply','hand','forward','relay','follow','supplement'].includes(view)
        const title=edition?'转交指定版本':{reply:'引用追问',hand:'交给负责人',forward:'转发给群成员',relay:'@ 成员接力',edit:'编辑我的消息',delete:'移除群消息',
          follow:'继续这项分工',supplement:'补充本次分工'}[view]
        const onTask=view==='supplement'||view==='follow'
        const stale=onTask&&(!branch||branch.op!==view||branch.version!==selected.current?.version||
          branch.run!==selected.current?.run||branch.thread!==selected.current?.thread||branch.member.id!==selected.current?.member.id)
        const link=()=>{const u=new URL(location.pathname,location.origin)
          u.hash='team-message='+encodeURIComponent(JSON.stringify([sid,item.key]));clip(u.href)}
        const accepted=item.kind==='accepted'
        const flow=view==='menu'?flowLinks75(sid,data,item):[]
        const inspect=target=>{
          const live=activeFlow75(sid,data)
          const message=live&&(accepted?item:teamRounds37(live).messages.get(item.key))
          if(!message||message.version!==item.version||!flowLinks75(sid,live,message).some(link=>
             JSON.stringify(link.focus)===JSON.stringify(target))){
            pinFlow(false);report('消息或任务进度已更新，请重新选择。');return
          }
          close()
          openPanel(sid,{focusFlow:{...target,team:live.team,bindingId:live.bindingId,nonce:newMessageId()}})
        }
        const menu=view&&h('div',{ref:popup,role:view==='menu'?'menu':'dialog','aria-label':title||'群消息操作',
          lang:'zh-CN',className:'at9 at18-menu notranslate'+(view==='menu'?'':' form'),
          onPointerOver:e=>{
            const over=e.target.closest('button')
            if(showFlow&&over&&!submenu.current?.contains(over)&&!over.matches('.at18-chain'))pinFlow(false)
          },
          onClick:e=>e.stopPropagation(),onKeyDown:e=>e.stopPropagation()},
          view==='menu'?h(React.Fragment,null,
            !accepted&&h(React.Fragment,null,
            h('div',{className:'at18-palette',role:'group','aria-label':'表情反应'},
              ...['👍','❤️','🎉','👀','✅','😄'].map((e,i)=>{
                const label=(item.emoji===e?'取消':'')+['赞','喜欢','庆祝','关注','确认','开心'][i]
                return h('button',{key:e,type:'button',role:'menuitemcheckbox',disabled:busy,title:label,'aria-label':label,
                  'aria-checked':item.emoji===e,onClick:()=>mark('emoji',{emoji:e})},e)
              })),h('hr'),
            line('reply','引用追问',()=>select(branch?.op==='supplement'?'supplement':'reply')),
            branch?.op==='follow'&&line('follow','继续这项分工',()=>select('follow')),
            parent&&!parent.prompt.deleted&&parent.prompt.key!==item.key&&line('origin','定位原问题',()=>{close();locate43(sid,data,parent.prompt.key)}),
            parent&&!parent.prompt.deleted&&line('filter','筛选此问题及回复',()=>{close();filter43(sid,data,parent.anchor)})),
            flow.length>0&&h('button',{type:'button',className:'at18-choice at18-chain',role:'menuitem',disabled:busy,
              'aria-haspopup':'menu','aria-expanded':showFlow,onPointerEnter:e=>{if(e.pointerType==='mouse')pinFlow(true)},
              onClick:()=>pinFlow(true),onKeyDown:e=>{
                if(e.key!=='ArrowRight'&&e.key!=='Enter'&&e.key!==' ')return
                e.preventDefault();pinFlow(true)
                requestAnimationFrame(()=>submenu.current?.querySelector('button')?.focus({preventScroll:true}))
              }},h('span',{'aria-hidden':true,style:{float:'right'}},'›'),'在任务进度中查看'),
            showFlow&&flow.length>0&&h('div',{ref:submenu,role:'menu','aria-label':'在任务进度中查看',className:'at9 at18-menu at75-flow notranslate',
              style:{width:flow.length>3?'min(310px,calc(100vw - 16px))':undefined,maxHeight:'min(410px,calc(100dvh - 16px))',overflowWrap:'anywhere'},
              onKeyDown:e=>{
                if(e.key!=='ArrowUp'&&e.key!=='ArrowDown')return
                const all=Array.from(e.currentTarget.querySelectorAll('button'))
                e.preventDefault();all[(all.indexOf(e.target)+(e.key==='ArrowUp'?-1:1)+all.length)%all.length]?.focus()
              }},...flow.map(({label,focus},i)=>line('route'+i,label,()=>inspect(focus)))),
            !accepted&&h(React.Fragment,null,
            line('relay','@ 成员接力',()=>select('relay')),
            data.canPost&&line('remember','保存到知识库',()=>{close();openPanel(sid,{remember:item.key})}),
            data.canPost&&/^[ua]:/.test(item.key)&&line('summarize','总结到知识库',()=>{close();openPanel(sid,{remember:item.key,summarize:true})}),
            !item.mine&&!member?.isLeader&&leader&&line('hand','交给负责人',()=>select('hand')),
            p&&line('inspect','查看执行过程',()=>{close();viewRun(sid,p)}),
            h('hr'),line('resolve',item.solved?'重新打开讨论':'标记已解决',()=>mark('solved')),
            line('pin',item.pin?'取消置顶':'置顶',()=>mark('pin')),
            h('hr'),line('forward','转发',()=>select('forward')),
            line('copy','复制',()=>act(()=>copyChatParts(chatCopyParts(quote,messagePictures(sid,data,item,[],button.current)),
              new AbortController().signal,()=>currentMessage(sid,data,item)))),line('link','复制链接',link),
            item.mine&&line('edit','编辑',()=>select('edit')),
            line('delete','删除',()=>select('delete'),true))):
            h(React.Fragment,null,h('strong',null,title),
              box('at18-quote',from+' · '+quote.slice(0,240)),
              form&&h('select',{'aria-label':'本群收件人',value:recipient,disabled:onTask||view==='hand'||busy,onChange:e=>choose(e.target.value)},
                h('option',{value:'',disabled:true},'选择成员'),
                ...people.map(a=>h('option',{key:a.id,value:a.id},'@'+a.name+' · '+a.model))),
              onTask&&box('at9-subtle',view==='supplement'?'只补充给这次分工，不会新建任务。':'原分工已完成。将引用这条回复，请原成员接着处理。'),
              stale&&h('div',{role:'alert',className:'at9-error'},'原分工已更新。请保留你的文字，重新选择消息。'),
              edition?box('at9-subtle','引用原消息，只附上「'+edition.name+'」第 '+edition.ordinal+' 版 · '+bytes(edition.bytes)):
              form&&view!=='supplement'&&item.media?.length>0&&box('at26-fields',
                box('at9-subtle','选择一起发送的附件，默认只引用文字。'),
                ...item.media.map(f=>h('label',{key:f.index},
                  h('input',{type:'checkbox',checked:files.includes(f.index),disabled:busy,
                    onChange:e=>include(e.target.checked?[...files,f.index]:files.filter(i=>i!==f.index))}),
                  f.name+' · '+Math.ceil(f.bytes/1024)+' KB'))),
              view==='delete'||view==='edit'?box('at9-subtle','仅更新群聊展示与后续群记录。DSH 原始记录和已执行的工作保留。'):null,
              view!=='delete'&&h('textarea',{'aria-label':title,rows:4,disabled:busy,value,maxLength:view==='edit'?16000:view==='supplement'?4000:3600,
                placeholder:view==='forward'?'补充说明（可选）':'输入消息…',onChange:e=>edit(e.target.value)}),
              box('at9-links',btn('取消',close,'at9-action',busy),
                btn(view==='delete'?'确认删除':view==='edit'?'保存':'发送',()=>form?send():view==='edit'?mark('edit',{text:value}):mark('delete',{confirmed:true}),
                  'at9-primary at18-submit',busy||stale||form&&!recipient||!['delete','forward'].includes(view)&&!value.trim()))),
          error&&box('at9-error',error))
        if(relayOnly||edition)return h('span',{className:'at9 at18-tools'},
          h('button',{type:'button',ref:button,className:edition?'at9-link at46-share':'at9-link at19-relay','aria-haspopup':'dialog','aria-expanded':!!view,
            disabled:busy,onClick:()=>view?close():select(edition?'forward':'relay')},edition?'转交成员':'@ 接力'),
          menu&&createPortal(menu,button.current?.ownerDocument.body||document.body))
        return h('span',{className:'at9 at18-tools'},
          item.emoji&&btn(item.emoji,()=>mark('emoji',{emoji:item.emoji}),'at18-badge',busy),
          item.pin&&span('at18-badge','置顶'),item.solved&&span('at18-badge','已解决'),
          item.edited&&span('at9-subtle','已编辑'),
          branch&&btn(branch.op==='supplement'?'补充本次':'继续分工',()=>select(branch.op),'at9-link at43c-follow',busy),
          !native&&!item.mine&&member&&!member.isLeader&&item.kind==='reply'&&leader&&btn('交给负责人',()=>select('hand'),'at9-link at18-handoff',busy),
          h('button',{type:'button',ref:button,className:'at18-more',title:'更多操作','aria-label':from+' 的消息操作',
            'aria-haspopup':'menu','aria-expanded':!!view,onClick:()=>view?close():select('menu')},'•••'),
          menu&&createPortal(menu,button.current?.ownerDocument.body||document.body))
      }
      // Render only host-confirmed assignments and replies. The user message
      // or command receipt owns the anchor, so parallel turns cannot mix.
      const noteStatus={queued:'已排队',sent:'已排队',delivered:'已送达',done:'已回应',cancelled:'已取消'}
      // Build one index per immutable room snapshot. Only real prompts start a
      // round. Delegations, progress, retries and late replies stay on their anchor.
      const roundCache37=new WeakMap()
      function teamRounds37(data){
        // Normal updates replace the snapshot. Also tolerate a host appending
        // receipts or replacing a collection before the next snapshot arrives.
        const cached=roundCache37.get(data)
        if(cached&&cached.group===data.group&&cached.messages===data.group.length&&
          cached.projects===data.projects&&cached.jobs===data.projects.length&&
          cached.workflows===data.workflows&&cached.plans===data.workflows?.length&&
          cached.contexts===data.taskContexts&&cached.count===data.taskContexts?.length)return cached.index
        const rounds=new Map(),tails=new Map(),roster=new Map(data.members.map(a=>[a.id,a]))
        const messages=new Map(),runs=new Map(),owners=new Map()
        // A feed can exist without a prompt, e.g. a standalone workflow.
        // Keep it separate from round ownership and preserve the server order.
        const feeds=new Map(),plans=new Map()
        const feedFor=anchor=>{
          if(!feeds.has(anchor))feeds.set(anchor,{items:[],projects:[]})
          return feeds.get(anchor)
        }
        const add=(anchor,prompt)=>{
          if(!rounds.has(anchor))rounds.set(anchor,{anchor,prompt,people:new Map(),projects:[]})
          return rounds.get(anchor)
        }
        for(const p of data.projects)runs.set(p.run,runs.has(p.run)?null:p)
        for(const m of data.group){
          messages.set(m.key,messages.has(m.key)?null:m)
          if(m.anchor)feedFor(m.anchor).items.push(m)
          if(m.key?.startsWith('u:'))add(m.key,m)
          else if(m.mine&&m.kind==='user'&&m.run&&m.anchor==='r:'+m.run)add(m.anchor,m)
        }
        let user
        for(const m of data.group){
          if(m.key?.startsWith('u:'))user=rounds.get(m.key)
          else if(m.key?.startsWith('a:')){
            // An asynchronous answer may close a separate, notice-woken turn
            // after several newer questions. Never fold that turn into another.
            const origin=m.replyTo??m.originKey
            const owner=origin==null&&!data.bindingId?user:rounds.get(origin)
            if(!owner)continue
            if(!owner.answers58)owner.answers58=[]
            owner.answers58.push(m)
            owner.tail=m.key
            tails.set(m.key,owner)
            if(m.deleted||m.edited||m.replyTo)owner.protected=true
            if(m.replyTo&&!m.deleted&&m.text?.trim())owner.summary=m.key
          }
          const p=runs.get(m.run)
          const owner=tails.get(m.key)||rounds.get(m.key)||
            (p&&p.thread===m.thread&&(p.anchor||'r:'+p.run)===m.anchor&&rounds.get(m.anchor))
          if(owner&&messages.get(m.key)===m)owners.set(m.key,owner)
        }
        for(const p of data.projects){
          const anchor=p.anchor||'r:'+p.run
          feedFor(anchor).projects.push(p)
          const r=rounds.get(anchor)
          if(!r)continue
          r.projects.push(p)
          if(p.status!=='done'||p.waiting||p.quality?.status==='failed')r.protected=r.pending=true
          const reply=messages.get('m:'+p.receipt?.replySeq)
          if(!p.receipt?.accepted||p.receipt.state!=='done'||p.receipt.paused||!reply||reply.deleted||reply.agent!==p.member||
            reply.kind!=='reply'||reply.run!==p.run||owners.get(reply.key)!==r||!reply.text?.trim())r.pending=true
        }
        for(const w of data.workflows||[]){
          if(!plans.has(w.anchor))plans.set(w.anchor,w)
          const r=rounds.get(w.anchor)
          if(r&&(w.state!=='done'||w.draft?.length||w.held))r.protected=r.pending=true
        }
        for(const m of data.group){
          if(m.deleted||!m.agent||!m.text?.trim())continue
          const r=m.kind==='reply'?rounds.get(m.anchor):tails.get(m.key)
          if(!r||m.kind!=='reply'&&r.tail!==m.key)continue
          const a=roster.get(m.agent)
          r.people.set(m.agent,{id:m.agent,name:m.name||a?.name||'原成员',avatar:a?.avatar,text:m.text})
        }
        const old=new Set([...rounds.keys()].slice(0,-5)),titles=new Map()
        for(const r of rounds.values()){
          // Distinguish even identical excerpts in receipts and filters. The
          // ordinal is display-only. Navigation always uses the original key.
          if(!r.prompt.deleted&&!r.prompt.followup&&r.prompt.text){
            const title=roundExcerpt37(r.prompt.text)
            const previous=titles.get(title)
            if(previous){
              previous.ordinal86??=1
              r.ordinal86=previous.ordinal86+1
            }
            titles.set(title,r)
          }
          r.old=old.has(r.anchor)
          r.compact=r.old&&!r.protected&&r.people.size>0
          r.complete=!r.pending&&r.projects.length>0&&!r.prompt.deleted&&owners.get(r.prompt.key)===r
          // Only explicit server-owned delegations participate. Never match
          // on text, arrival order, or the last job assigned to a member.
          const dispatch=r.projects.find(p=>p.kind==='group'&&p.dispatchState&&!p.parent&&p.sender&&p.sender!==p.member&&
            p.anchor===r.anchor&&runs.get(p.run)===p)
          if(data.bindingId&&dispatch&&r.anchor.startsWith('u:')&&!r.prompt.deleted&&owners.get(r.anchor)===r&&
             !r.answers58?.some(m=>m.nativeAttachments)&&!plans.has(r.anchor)&&
             (dispatch.sender===data.leader||r.answers58?.some(m=>m.agent===dispatch.sender&&m.formerLeader))){
            r.dispatch58=dispatch
            r.answers58=(r.answers58||[]).filter(m=>!m.deleted&&m.text?.trim()&&owners.get(m.key)===r&&
              (m.agent===dispatch.sender||m.agent===data.leader)&&!m.media?.length)
          }
        }
        // The user's extra message still owns its real DSH turn. Link only
        // the filtered view, never move that answer into the original card.
        for(const r of rounds.values()){
          const origin=rounds.get(r.prompt.followup?.anchor)
          if(!origin||origin.prompt.deleted||origin===r||r.projects.length||r.prompt.deleted)continue
          r.parent62=origin.anchor
          ;(origin.extras62??=[]).push(r.prompt)
          owners.set(r.anchor,origin)
          for(const m of r.answers58||[])owners.set(m.key,origin)
        }
        // Task memory is a projection of this snapshot. It does not reassign
        // native message ownership, even for explicit workflow supplements.
        for(const context of data.taskContexts||[]){
          const r=rounds.get(context.anchor)
          if(r)r.context93=r.context93===undefined?context:null
        }
        const index={rounds,tails,owners,messages,runs,feeds,plans}
        roundCache37.set(data,{index,group:data.group,messages:data.group.length,projects:data.projects,
          jobs:data.projects.length,workflows:data.workflows,plans:data.workflows?.length,
          contexts:data.taskContexts,count:data.taskContexts?.length})
        return index
      }
      function roundTitle86(round){
        return (round.ordinal86?'第 '+round.ordinal86+' 次 · ':'')+roundExcerpt37(round.prompt.text||'')
      }
      // Older summaries may cover only some siblings. A receipt from a
      // different thread or a replaced worker cannot close another branch.
      function pendingResults86(index,round,projects,finals){
        const covered=new Set(finals.flatMap(m=>m.replySources||[]))
        const results=[]
        for(const p of projects){
          if(p.receipt?.replySeq==null||p.receipt.nextRun||p.execution?.leaderReview?.nextRun||
            index.runs.get(p.run)!==p||p.execution?.task===null)continue
          const m=index.messages.get('m:'+p.receipt.replySeq)
          if(!m||m.deleted||m.kind!=='reply'||m.agent!==p.member||m.run!==p.run||
            m.thread!==p.thread||index.owners.get(m.key)!==round||!m.text?.trim()&&!m.media?.length)continue
          if(covered.has(m.key)&&p.dispatchState!=='failed')continue
          // Legacy notices without a source list are unambiguous only for a
          // single delivery, after a successful dispatch and no retries.
          if(round.projects.length===1&&p.dispatchState==='done'&&finals.some(a=>
            !a.replySources?.length&&a.time>=m.time))continue
          results.push(m)
        }
        return results.sort((a,b)=>a.time-b.time)
      }
      function runIssue86(p){
        const quality=p.quality||p.execution?.quality
        if(p.status==='approval')return '处理审批'
        if(p.execution?.leaderReview?.action==='ask')return p.execution.leaderReview.reason||'需要你确认'
        if(p.dispatchState==='failed')return '汇总失败，查看交付'
        if(['failed','pending','stale'].includes(quality?.status))return quality.status==='failed'?'验收未通过':'等待你核验'
        if(p.receipt?.state==='unconfirmed')return '交付待核对'
        if(['blocked','interrupted','failed','rejected'].includes(p.status)||p.execution?.monitor?.level==='danger')
          return p.execution?.monitor?.title||p.receipt?.label||'执行异常'
      }
      function roundExcerpt37(text){
        const plain=text.slice(0,1200).replace(/!?\[([^\]]*)\]\([^)]+\)/g,'$1')
          .replace(/^[\s#>*+\x60-]+|\*\*|\x60+/g,'').replace(/\s+/g,' ').trim()
        const chars=Array.from(plain)
        return chars.slice(0,68).join('')+(chars.length>68?'…':'')||'查看回复'
      }
      // Manual expansion and focus belong to one binding and last only for this room stream.
      function scope43(sid,data){
        return data?.sessionId===sid&&data.kind==='team'&&data.canPost&&data.active!==false&&
          !data.denied&&!data.archived&&!data.pending&&data.team&&data.bindingId&&Array.isArray(data.group)?
          JSON.stringify([sid,data.team,data.bindingId]):null
      }
      function display43(sid,data){
        const scope=scope43(sid,data),st=scope&&streams.get(sid)
        if(!st||scope43(sid,st.view.data)!==scope)return
        if(st.display43?.scope!==scope)st.display43={scope,folds:new Map()}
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
        Object.assign(view,patch)
        fire('teamDisplay43',view.scope)
      }
      function collapsed43(round,view){
        return !!(view&&round?.complete&&view.folds.get(round.anchor)!==false)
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
      // Only server-confirmed attachments carry download identities. A link
      // can select one unique attachment, but never supplies a path to the API.
      function DeliveryFiles({sid,data,item,row}){
        const files=deliveryEntries(item)
        if(item.deleted||!files?.length||!data.bindingId||data.sessionId!==sid)return null
        return h(DeliveryList,{sid,team:data.team,bindingId:data.bindingId,files,row,owner:item.key,revision:item.version,
          key:JSON.stringify([sid,data.team,data.bindingId,item.key,item.version,files])})
      }
      const deliveryKind='agentteams-delivery',deliveryId='local-agent-teams.delivery'
      const deliveryTargets=new WeakMap()
      let fileActions,deliveryMenus,desktopFiles,dismissDrawer,pendingActions55
      const deliveryEntries=item=>item.kind==='reply'?
        item.media?.map(f=>({...f,key:item.key,run:item.run,version:item.version})):item.deliveries
      // Only original attachments receive an ordinal. References in a
      // leader summary and later forwarding receipts are not new versions.
      function edition46(item,f){
        const ordinal=item.fileVersions?.[f.index]
        if(item.deleted||!Number.isSafeInteger(ordinal)||ordinal<1||!f.name||
          !(item.kind==='reply'||item.mine||item.key.startsWith('a:')))return
        return {...f,key:item.key,version:item.version,run:item.run,author:item.name,ordinal,shared:item.kind!=='reply'}
      }
      function deliveryGroups46(items){
        const groups=new Map()
        for(let i=items.length-1;i>=0;i--){
          const item=items[i]
          if(item.deleted||!item.media?.length)continue
          for(let j=item.media.length-1;j>=0;j--){
            const f=edition46(item,item.media[j])
            if(!f)continue
            const name=f.name.normalize('NFC')
            if(!groups.has(name))groups.set(name,[])
            const id=JSON.stringify([f.key,f.run,f.index,f.version,f.ordinal])
            groups.get(name).push({id,item,f})
          }
        }
        return [...groups]
      }
      // Only cache the source versions. Queries, selected files and downloads
      // remain local to the user interface and never enter this cache.
      const deliveryCache46=new WeakMap()
      function deliveryIndex46(data){
        const cached=deliveryCache46.get(data)
        if(cached&&cached.group===data.group&&cached.count===data.group.length)return cached.versions
        const versions=deliveryGroups46(data.group)
        deliveryCache46.set(data,{group:data.group,count:data.group.length,versions})
        return versions
      }
      // Preserve the server ordinal for reads. History and "多版本" are scoped
      // to the owning request, even when another request uses the same name.
      const archiveCache82=new WeakMap()
      function deliveryArchive82(data,index){
        const versions=deliveryIndex46(data),cached=archiveCache82.get(versions)
        if(cached?.index===index)return cached.files
        const folders=new Map()
        for(const [name,list] of versions)for(const edition of list){
          const {item}=edition
          if(index.messages.get(item.key)!==item)continue
          const job=item.run&&index.runs.get(item.run)
          const trusted=!item.run||job&&job.thread===item.thread&&(job.anchor||'r:'+job.run)===item.anchor&&
            (item.kind!=='reply'||job.member===item.agent)
          const owner=trusted&&index.owners.get(item.key)
          const prompt=owner&&!owner.prompt.deleted&&index.messages.get(owner.prompt.key)===owner.prompt?owner.prompt:null
          const plan=trusted&&!prompt&&item.anchor?.startsWith('w:')&&index.plans.get(item.anchor)
          const key=prompt?owner.anchor:plan?plan.anchor:'file:'+item.key
          if(!folders.has(key)){
            const ack=prompt?.delivery80
            const folder={key,prompt,title:prompt?.text||plan?.goal||'',closed:ack?.closed===true,
              pending:ack?.closed===false,time:prompt?.time||item.time,closedAt:ack?.closedAt}
            folders.set(key,{folder,files:new Map(),time:0})
          }
          const group=folders.get(key)
          group.time=Math.max(group.time,item.time||0)
          if(!group.files.has(name))group.files.set(name,[])
          const before=job?.receipt?.op==='rework'?job.receipt.previousRun:job?.execution?.followupOf
          const review=before&&index.runs.get(before)?.execution?.leaderReview
          const revisionOf=trusted&&before&&(job.receipt?.op==='rework'||review?.action==='rework'&&review.nextRun===item.run)
          group.files.get(name).push({...edition,folder:group.folder,...revisionOf&&{revisionOf:before}})
        }
        const files=[...folders.values()].sort((a,b)=>b.time-a.time).flatMap(group=>[...group.files])
        archiveCache82.set(versions,{index,files})
        return files
      }
      // A publication is a view of an immutable attachment. Neither the filename
      // nor the ordinal used by DSH to authorise reads is changed here.
      const publicationCache97=new WeakMap()
      // Only remove trailing revision notes. A business qualifier such as
      // "手机版" or "演示版" is part of the title and must stay distinct.
      function revision98(stem){
        const suffix=stem.match(/(?:[ _.-]+|(?<=[\u3400-\u9fff])|(?=[（(第]))[（(]?(?:v(?:ersion)?[ ._-]*(\d{1,6}(?:\.\d{1,6}){0,3})|第?\s*(\d{1,6}(?:\.\d{1,6}){0,3})\s*版|第([一二三四五六七八九十])版|初稿|修订[版稿]?|更新[版稿]|终稿|定稿|最终版|draft|revised|final)[)）]?$/iu)
        if(!suffix?.index)return {base:stem}
        const base=stem.slice(0,suffix.index).trimEnd()
        const tag=suffix[1]||suffix[2]||(suffix[3]?String('一二三四五六七八九十'.indexOf(suffix[3])+1):undefined)
        return {base,tag,marked:true}
      }
      function publication97(name,request){
        const ext=name.match(/\.[^.]+$/)?.[0]||''
        const {base,tag,marked}=revision98(name.slice(0,name.length-ext.length))
        const output=/(?:生成|导出|输出|交付|写出|保存|提供|制作|整理|产出|create|export|generate|deliver|write)/i
        const asked=output.test(request),text=request.normalize('NFC').toLowerCase()
        const at=text.lastIndexOf(name.toLowerCase()),tail=text.slice(at+name.length)
        const explicit=at>=0&&!/[a-z0-9_.-]$/.test(text.slice(0,at))&&!/^[a-z0-9_-]/.test(tail)&&
          (output.test(text.slice(0,at))||/^[”」’》）)\s]*(?:作为|列为|是)(?:本次|正式|最终)?交付/.test(tail))
        const artifact=/调试|运行日志|过程记录|原始响应|执行证据|临时文件|(?:^|[-_. ])(?:debug|logs?|trace|evidence|stdout|stderr|snapshot|tmp|temp|raw|dump|cache)(?:[-_. ]|$)/i.test(base)
        if(artifact&&!explicit)return
        const report=/报告|简报|测试结果|验收结果|report/i.test(base)
        const cases=/测试用例|用例集|测试清单|(?:^|[-_. ])(?:test[-_ ]?)?cases?(?:[-_. ]|$)|测试场景|测试方案|用例/i.test(base)||/^\.feature$/i.test(ext)
        const design=/设计|架构|方案|原型|design|architecture/i.test(base)
        const docs=/需求|规格|接口文档|说明|手册|规范|清单|总结|指南|openapi|swagger|readme|requirements?|(?:^|[-_. ])prd$/i.test(base)
        const document=/^\.(?:md|markdown|mdown|mkdn?|docx?|pdf|pptx?|xlsx?|odt|ods|odp|rtf|feature)$/i.test(ext)
        const structured=/^\.(?:txt|html?|csv|tsv|json|ya?ml|xml|drawio|xmind|svg|sql)$/i.test(ext)
        const format=asked&&ext.length>1&&text.replace(/[a-z0-9_\u3400-\u9fff-]+\.[a-z0-9]+/g,' ').split(/[^a-z0-9]+/).includes(ext.slice(1).toLowerCase())
        if(!explicit&&!document&&!(structured&&(report||cases||design||docs||format)))return
        const category=report?'报告':cases?'测试用例':design?'设计文档':/需求|规格|(?:^|[-_. ])prd$/i.test(base)?'需求文档':
          /手册|指南|使用说明/.test(base)?'使用说明':explicit||format?'指定交付':'文档'
        // Match exact subjects, not substrings or similarity scores. Only aliases
        // with a revision marker or an explicit rework link can join below.
        const topic=base.toLowerCase().replace(/(?<=[\u3400-\u9fff])[ _-]+(?=[\u3400-\u9fff])/gu,'')
          .replace(/(设计|需求)(?:说明书?|文档)$/u,'$1').replace(/测试用例集$/u,'测试用例')
        return {name:base+ext,base,ext,tag,category,topic,marked}
      }
      function canLink98(a,b){
        return a?.id&&b?.id&&a.id!==b.id&&a.folder.key===b.folder.key&&a.ext&&
          a.ext.toLowerCase()===b.ext.toLowerCase()&&a.category===b.category
      }
      function formalArchive97(archive,links){
        const cache=publicationCache97.get(archive)
        if(cache&&cache.links===links)return cache.result
        const files=new Map(),subjects=new Map(),byId=new Map()
        for(const [name,items] of archive){
          const {folder}=items[0]
          const info=publication97(name,folder.title)
          if(!info)continue
          const key=JSON.stringify([folder.key,info.name])
          const subject=JSON.stringify([folder.key,info.ext.toLowerCase(),info.category,info.topic])
          for(const entry of items){
            if(entry.item.mine)continue
            if(!files.has(key)){
              files.set(key,[])
              if(!subjects.has(subject))subjects.set(subject,[])
              subjects.get(subject).push(files.get(key))
            }
            const list=files.get(key)
            const v={...entry,category:info.category,tag:info.tag,ext:info.ext,series:info.name,marked:info.marked}
            list.push(v)
            if(v.id)byId.set(v.id,list)
          }
        }
        const join=(from,to,why)=>{
          for(const v of from){
            v.association=why
            to.push(v)
            if(v.id)byId.set(v.id,to)
          }
          from.length=0
        }
        for(const groups of subjects.values()){
          if(groups.length<2)continue
          const unmarked=groups.filter(list=>list.some(v=>!v.marked))
          const owners=new Map()
          // Two different titles handed in together may be independent documents.
          let ambiguous=false
          for(const list of groups)for(const v of list){
            if(!v.item.key)continue
            if(owners.has(v.item.key)&&owners.get(v.item.key)!==list)ambiguous=true
            owners.set(v.item.key,list)
          }
          if(ambiguous)continue
          const revised=groups.length===2&&groups.some((list,i)=>list.some(v=>v.revisionOf&&groups[1-i].some(other=>other.item.run===v.revisionOf)))
          if(!revised&&unmarked.length>1)continue
          const target=unmarked[0]||groups[0]
          for(const list of groups)if(list!==target)join(list,target,revised?'原分工返工':'同一主题的修订稿')
        }
        // Manual links only reference two real immutable editions. Revalidate
        // both on every new snapshot, never reattach by filename after withdrawal.
        for(const pair of links||[]){
          if(!Array.isArray(pair)||pair.length!==2)continue
          const from=byId.get(pair[0]),to=byId.get(pair[1])
          if(!from||!to||from===to||!canLink98(from[0],to[0]))continue
          join(from,to,'手动关联')
        }
        const result=[]
        for(const list of files.values()){
          if(!list.length)continue
          const name=list[0].series
          result.push([name,list])
          const ext=name.match(/\.[^.]+$/)?.[0]||'',base=name.slice(0,name.length-ext.length)
          // Distinct filenames can carry explicit revisions. Feed time breaks
          // ties across names. Repeated exports of one revision stay distinct.
          // Within a single batch keep a manually nominated original before
          // its appended revisions. Host attachment indices can be alphabetical.
          const seriesOrder=links?.length?new Map(list.map((v,i)=>[v.series,i])):null
          list.sort((a,b)=>a.item.time-b.item.time||(seriesOrder&&seriesOrder.get(a.series)-seriesOrder.get(b.series))||
            a.f.ordinal-b.f.ordinal||a.f.index-b.f.index)
          const reserved=new Set(list.map(v=>v.tag).filter(Boolean)),used=new Map()
          let next=1
          for(const v of list){
            while(reserved.has(String(next)))next++
            const tag=v.tag||String(next++)
            next=Math.max(next,parseInt(tag,10)+1)
            const repeat=(used.get(tag)||0)+1
            used.set(tag,repeat)
            v.displayName=list.length===1?v.f.name:base+'_v'+tag+(repeat>1?'_r'+repeat:'')+ext
          }
          list.reverse()
        }
        publicationCache97.set(archive,{links,result})
        return result
      }
      const searchFields46={auto:'智能匹配',file:'文件名',category:'交付类型',author:'成员',message:'原消息',request:'原需求'}
      function filterDeliveries46(all,query='',filter='all',field='auto'){
        const byEdition=(groups,test)=>groups.map(([name,list])=>[name,list.filter(test)])
          .filter(([,list])=>list.length)
        // Changing category must only narrow the results, never switch a
        // filename hit to a different file mentioned in the same message.
        const category=rows=>{
          if(filter==='many'){
            const multiple=new Set(all.flatMap(([,list])=>list.length>1?list:[]))
            return rows.filter(([,list])=>multiple.has(list[0]))
          }
          if(filter==='team'||filter==='mine')return byEdition(rows,({item})=>filter==='mine'?item.mine:!item.mine)
          return rows
        }
        const normal=s=>(s||'').normalize('NFKC').toLowerCase()
        const words=normal(query).trim().split(/\s+/)
        if(!words[0])return {groups:category(all)}
        const matches=value=>{
          const text=normal(value)
          return words.every(word=>text.includes(word))
        }
        // A single reply may name every file in the batch.
        for(const key of field==='auto'?['file','category','author','message','request']:[field]){
          const found=key==='file'?all.flatMap(([name,list])=>{
            const hits=matches(name)?list:list.filter(v=>matches(v.displayName)||matches(v.f.name))
            return hits.length?[[name,hits]]:[]
          }):
            key==='category'?byEdition(all,v=>matches(v.category)):
            byEdition(all,({item,folder})=>matches(key==='author'?item.name:key==='request'?folder?.title:item.text))
          if(found.length)return {groups:category(found),matched:key}
        }
        return {groups:[]}
      }

      // Trim the shared ends before computing a bounded longest common
      // subsequence. Keep only changed lines, with their original line numbers.
      function deliveryDiff82(before,after){
        if(before===after)return {added:0,removed:0,lines:[]}
        const split=text=>text?text.split(/\r\n?|\n/):[]
        const a=split(before),b=split(after)
        let start=0,endA=a.length,endB=b.length
        while(start<endA&&start<endB&&a[start]===b[start])start++
        while(start<endA&&start<endB&&a[endA-1]===b[endB-1]){endA--;endB--}
        const m=endA-start,n=endB-start
        if(m+n>8192||m*n>1000000)return null
        const width=n+1,table=new Uint16Array((m+1)*width)
        for(let i=m-1;i>=0;i--)for(let j=n-1;j>=0;j--){
          const k=i*width+j
          table[k]=a[start+i]===b[start+j]?1+table[k+width+1]:Math.max(table[k+1],table[k+width])
        }
        const lines=[]
        let i=0,j=0
        while((i<m||j<n)&&lines.length<160){
          const k=i*width+j
          if(i<m&&j<n&&a[start+i]===b[start+j]){i++;j++;continue}
          const remove=i<m&&(j===n||table[k+width]>=table[k+1])
          const at=start+(remove?i++:j++)
          lines.push({remove,number:at+1,text:(remove?a:b)[at]})
        }
        return {removed:m-table[0],added:n-table[0],lines}
      }
      // Resolve both identities in the same live request before and after the
      // asynchronous reads. A withdrawn edition must never fall back to another.
      async function compareEditions82(scope,base,target,signal,links){
        const editions=[base,target],limit=262144
        const validate=()=>{
          const data=latest(scope.sid)
          if(signal.aborted||right&&right.mounted.getSnapshot()!==scope.sid||
            !scope43(scope.sid,data)||!editions.every(({f})=>matchDelivery(data,{...f,...scope,owner:f.key,revision:f.version})))
            throw Error('附件已失效或会话已切换，请重新选择。')
          const files=deliveryArchive82(data,teamRounds37(data))
          const archive=target.displayName?formalArchive97(files,links):files
          if(base.id===target.id||!archive.some(([,list])=>list[0].folder.key===target.folder.key&&
            editions.every(v=>list.some(entry=>entry.id===v.id))))
            throw Error('文件归属已变化，请重新选择同一需求的版本。')
        }
        validate()
        if(editions.some(({f})=>f.bytes>limit))return {notice:'文件超过 256 KB，仅比较文件信息。可分别预览或下载。'}
        const binaryNotice={notice:'此格式不支持文本对比，可分别预览或下载原文件。'}
        if(editions.some(({f})=>raster(f)||binary(f)))return binaryNotice
        const files=await Promise.all(editions.map(({f})=>fetchDelivery(scope,f,signal)))
        validate()
        const [before,after]=files.map(({raw})=>deliveryText(raw,limit).text)
        if(before===undefined||after===undefined)return binaryNotice
        const diff=deliveryDiff82(before,after)
        if(!diff)return {notice:'变更行过多，仅比较文件信息。可分别预览或下载。'}
        if(!diff.added&&!diff.removed)return {notice:files[0].raw===files[1].raw?'两版内容相同。':'仅换行格式或 UTF-8 字节顺序标记有变化。'}
        return diff
      }
      function DeliveryDiff82({scope,base,target,links}){
        const [result,setResult]=useState(null),[attempt,retry]=useState(0)
        onLayout(()=>{
          const request=new AbortController()
          compareEditions82(scope,base,target,request.signal,links).then(value=>{
            if(!request.signal.aborted)setResult(value)
          }).catch(e=>{
            if(!request.signal.aborted)setResult({error:e.message||'暂时无法读取附件。'})
            request.abort()
          })
          return ()=>request.abort()
        },[attempt,links])
        if(result?.error)return h('div',{className:'at9-error',role:'alert'},result.error,
          btn('重试',()=>{setResult(null);retry(attempt+1)},'at9-link'))
        if(!result||result.notice)return h('div',{className:'at9-subtle',role:'status'},result?.notice||'正在读取两个版本…')
        const {added,removed,lines}=result
        return box('at26-fields',
          h('strong',{role:'status'},'新增 '+added+' 行 · 删除 '+removed+' 行'),
          h('div',{className:'at82-diff',tabIndex:0,role:'region','aria-label':'文本差异，减号为基准版行号，加号为目标版行号'},
            ...lines.map(({remove,number,text},i)=>h('div',{key:i,className:remove?'at82-remove':'at82-add'},
              h('span',null,(remove?'−':'+')+number),h('code',null,text||'↵')))),
          lines.length<added+removed&&box('at9-subtle','仅显示前 '+lines.length+' 行变化。'))
      }
      // Save just opaque edition IDs within one live room binding. A link can
      // change the display and comparison group only, never an attachment route.
      function useLinks98(scope){
        const key='agentteams.delivery98.'+scope
        const read=()=>{
          let links
          try{links=JSON.parse(localStorage.getItem(key))}catch{}
          return {key,links:Array.isArray(links)?links.filter(v=>Array.isArray(v)&&v.length===2&&v.every(id=>typeof id==='string')):[]}
        }
        const [state,set]=useState(read)
        const current=state.key===key?state:read()
        const save=links=>{
          const next={key,links}
          try{
            if(links.length)localStorage.setItem(key,JSON.stringify(links))
            else localStorage.removeItem(key)
          }catch{next.temporary=true}
          set(next)
        }
        return {...current,save}
      }
      function VersionLinks98({choice,list,all,links,change}){
        const [target,select]=useState('')
        const editions=new Map(list.map(v=>[v.id,v]))
        const active=links.filter(([a,b])=>editions.has(a)&&editions.has(b))
        const candidates=all.filter(([,vs])=>vs!==list&&canLink98(choice,vs[0]))
        if(!active.length&&!candidates.length)return null
        const candidate=candidates.find(([,vs])=>vs[0].id===target)
        return h('details',{className:'at98-links'},
          h('summary',null,'关联改名版本'+(active.length?' · 已关联 '+active.length+' 次':'')),
          box('at26-fields',
            box('at9-subtle','仅合并本需求下同类、同格式文件的版本列表，原件保留。关联保存在本浏览器。'),
            candidates.length>0&&opts([['','选择原文档'],...candidates.map(([name,vs])=>[vs[0].id,name+' · '+vs.length+' 版'])],
              candidate?target:'',select,'选择要关联的原文档'),
            candidate&&btn('将本组 '+list.length+' 版并入「'+candidate[0]+'」',()=>change([...links,[choice.id,target]]),'at9-link'),
            ...active.map(pair=>h('button',{type:'button',className:'at9-link',key:JSON.stringify(pair),
              onClick:()=>change(links.filter(p=>p!==pair))},'解除关联 · '+editions.get(pair[0]).f.name+' 与 '+editions.get(pair[1]).f.name))))
      }
      function DeliveryCenter({sid,data,dedicated=false}){
        // Opening the host preview unmounts the team pane. Keep only the
        // selection and filters in this live room, never the fetched bytes.
        const view=display43(sid,data),initial=view?.files46
        const [expanded,toggle]=useState(initial?.open||false),[query,search]=useState(initial?.query||''),[filter,show]=useState(initial?.filter||'all')
        const [picked,select]=useState(initial?.picked||null),[take,more]=useState(initial?.take||8)
        const [field,setField]=useState(initial?.field||'auto'),[status,setStatus]=useState(initial?.status||'all')
        const [attachments,setAttachments]=useState(!!initial?.attachments)
        const open=dedicated||expanded
        onLayout(()=>{if(view)view.files46={open:expanded,query,filter,field,picked,take,status,attachments}},[view,expanded,query,filter,field,picked,take,status,attachments])
        const bound=scope43(sid,data),{links,save,temporary}=useLinks98(bound)
        if(!bound)return null
        const scope={sid,team:data.team,bindingId:data.bindingId}
        const archive=deliveryArchive82(data,teamRounds37(data))
        const all=attachments?archive:formalArchive97(archive,links)
        const filtered=!!query.trim()||filter!=='all'||status!=='all'
        const visible=status==='all'?all:all.filter(([,list])=>list[0].folder.closed===(status==='closed'))
        const {groups,matched}=filterDeliveries46(visible,query,filter,field)
        const reset=()=>{more(8);select(null)}
        const fileKey=([name,list])=>JSON.stringify([list[0].folder.key,name])
        const history=open&&new Map(visible.map(row=>[fileKey(row),row[1]]))
        const author=v=>v.item.name+' · '+format(v.item.time)
        const label=v=>(v.displayName||'第 '+v.f.ordinal+' 版')+' · '+author(v)
        const controls=(v,main)=>h(DeliveryList,{key:v.id,...scope,owner:v.item.key,revision:v.item.version,files:[v.displayName?{...v.f,downloadName:v.displayName}:v.f],
          tools:h(React.Fragment,null,btn('定位来源',()=>locate43(sid,data,v.item.key),'at9-link at46-locate'),
            main&&h(GroupMenu,{sid,data,item:v.item,edition:v.f}))})
        const card=row=>{
          const [name,versions]=row,key=fileKey(row),expanded=picked?.key===key
          // Pin concrete sources, independent of list order or new arrivals.
          const choice=expanded&&versions.find(v=>v.id===picked.id)
          const list=history.get(key),base=choice&&list.find(v=>v.id===picked.base)
          const comparing=choice&&!!picked.base
          const current=choice||versions[0],{f}=current
          const shown=current.displayName||name
          const suffix=current.displayName&&shown.match(/_v[0-9.]+(?:_r\d+)?\.[^.]+$/)?.[0]
          const pick=id=>select({key,id,base:comparing?(id===picked.base?picked.id:picked.base):null})
          const compare=()=>select({...picked,base:comparing?null:(list[list.indexOf(choice)+1]||list[0]).id})
          const option=v=>[v.id,label(v)]
          const description=v=>box('at9-subtle',bytes(v.f.bytes)+' · '+(v.f.mediaType||v.f.name.split('.').pop())+' · '+roundExcerpt37(messageText(v.item)))
          const relink=next=>{
            if(!choice||scope43(sid,latest(sid))!==bound)return
            const updated=formalArchive97(archive,next)
            const row=updated.find(([,items])=>items.some(v=>v.id===choice.id))
            if(!row)return
            save(next)
            if(filter==='many'&&row[1].length===1)show('all')
            more(Math.max(take,updated.indexOf(row)+1))
            select({key:fileKey(row),id:choice.id})
          }
          const change=base&&f.bytes-base.f.bytes
          return h('div',{key,className:'at46-file'},
            h('button',{type:'button',className:'at9-link at9-row at46-name','aria-expanded':expanded,title:shown,
              onClick:()=>expanded?select(null):pick(versions[0].id)},
              glyph(raster(f)?'image':/\.[ct]sv$/i.test(name)?'sheet':'file'),
              span('at9-fill',h('strong',{className:'at97-doc-name'},span('at9-ell',suffix?shown.slice(0,-suffix.length):shown),suffix&&span('at97-suffix',suffix)),
                !expanded&&h('small',{className:'at9-subtle at9-ell'},attachments?label(current):current.category+' · '+author(current))),
              list.length>1&&span('at9-count',list.length+' 版'),glyph(expanded?'down':'chev')),
            expanded&&box('at26-fields at46-selected',
              !choice&&h('div',{className:'at9-subtle',role:'status'},'所选版本已失效，请重新选择。'),
              comparing&&h('strong',null,'目标版本'),
              versions.length>1||!choice?opts([...(!choice?[['','选择版本']]:[]),...versions.map(option)],choice?.id||'',pick,'选择 '+name+' 的版本'):
                box('at9-subtle',label(choice)),
              choice&&choice.displayName&&box('at9-subtle at98-origin',choice.category+
                (choice.association?' · '+choice.association:'')+(choice.f.name!==choice.displayName?' · 原件 '+choice.f.name:'')),
              choice&&description(choice),
              choice&&controls(choice,true),
              choice&&!attachments&&!comparing&&h(VersionLinks98,{key:'links:'+choice.id,choice,list,all,links,change:relink}),
              choice&&(list.length>1||comparing)&&btn(comparing?'结束对比':'对比版本',compare,'at9-link at82-compare'),
              comparing&&box('at26-fields at82-baseline',
                h('strong',null,'基准版本'),
                !base&&h('div',{className:'at9-subtle',role:'status'},'基准版本已失效，请重新选择。'),
                opts([...(!base?[['','选择基准版本']]:[]),...list.filter(v=>v.id!==choice.id).map(option)],base?.id||'',
                  id=>select({...picked,base:id}),'选择 '+name+' 的基准版本'),
                base&&description(base),base&&controls(base,false),
                base&&box('at9-subtle',(attachments?'第 '+base.f.ordinal+' 版 → 第 '+f.ordinal+' 版':base.displayName+' → '+shown)+' · '+(change?(change>0?'增加 ':'减少 ')+bytes(Math.abs(change)):'大小相同')),
                base&&h(DeliveryDiff82,{key:JSON.stringify([scope,base.f,f]),scope,base,target:choice,links}))))
        }
        const folders=new Map()
        if(open)for(const row of groups.slice(0,take)){
          const {folder}=row[1][0]
          if(!folders.has(folder))folders.set(folder,[])
          folders.get(folder).push(row)
        }
        const section=([folder,rows])=>h('section',{className:'at82-request',key:folder.key},
          box('at82-heading',
            h('strong',null,folder.title?roundExcerpt37(folder.title):'独立附件'),
            box('at9-row',span('at9-subtle at9-fill',(folder.closed?'已归档':folder.pending?'待验收':'未归档')+' · '+format(folder.closedAt||folder.time)),
              folder.prompt&&btn('定位需求',()=>locate43(sid,data,folder.prompt.key),'at9-link'))),
          ...rows.map(card))
        return h('section',{className:'at18-board at26-fields at46-center','aria-label':'交付中心'},
          !dedicated&&toolHeading('folder','交付中心',expanded,()=>toggle(!expanded),'at46-toggle',span('at9-count',filtered?groups.length+' / '+all.length:all.length)),
          open&&box('at26-fields',
            (dedicated||archive.length>0)&&box('at9-row at97-file-mode',
              box('at9-row at9-fill',h('strong',null,attachments?'全部附件':'正式交付'),
                dedicated&&span('at9-count',filtered?groups.length+' / '+all.length:all.length)),
              (archive.length>0||attachments)&&btn(attachments?'返回正式交付':'查看全部附件',()=>{setAttachments(!attachments);reset();show('all');search('');setField('auto');setStatus('all')},'at9-link at97-file-switch')),
            temporary&&box('at9-subtle','浏览器未能保存版本关联，本次查看仍然有效。'),
            !all.length&&!filtered?box('at9-subtle',attachments?'暂无附件。':archive.length?'暂无正式交付。上传资料和过程文件可在全部附件中查看。':'暂无交付文档。'):
            h(React.Fragment,null,
              box('at46-search',
                h('input',{type:'search','aria-label':'搜索共享文件',placeholder:field==='auto'?'搜索文件、成员或需求':'搜索'+searchFields46[field],value:query,
                  onChange:e=>{search(e.target.value);reset()}}),
                opts(Object.entries(searchFields46).filter(([id])=>!attachments||id!=='category'),field,value=>{setField(value);reset()},'搜索范围')),
              attachments&&box('at46-filters',...Object.entries({all:'全部',team:'团队交付',mine:'我上传的',many:'多版本'}).map(([id,label])=>
                h('button',{type:'button',className:'at9-link',key:id,'aria-pressed':filter===id,onClick:()=>{show(id);reset()}},label))),
              h('div',{className:'at46-filters at82-status',role:'group','aria-label':'按需求归档状态筛选'},
                ...Object.entries({all:'全部需求',open:'未归档',closed:'已归档'}).map(([id,label])=>
                  h('button',{type:'button',className:'at9-link',key:id,'aria-pressed':status===id,onClick:()=>{setStatus(id);reset()}},label)),
                !attachments&&all.some(([,rows])=>rows.length>1)&&h('button',{type:'button',className:'at9-link','aria-pressed':filter==='many',
                  onClick:()=>{show(filter==='many'?'all':'many');reset()}},'多版本')),
              filtered&&box('at9-row',
                h('span',{className:'at9-subtle at9-fill',role:'status'},!groups.length?'没有匹配的文件。':
                  (matched?searchFields46[matched]+'匹配 · ':'')+groups.length+' 个文件'),
                btn('清除筛选',()=>{search('');show('all');setField('auto');setStatus('all');reset()},'at9-link'))),
            data.workspaceId&&h(QaDeliveries,{sid,data,hidden:filtered,formal:!attachments}),
            ...[...folders].map(section),
            groups.length>take&&btn('查看更多 · 还有 '+(groups.length-take)+' 个文件',()=>more(take+8),'at9-link')))
      }
      const raster=f=>f.type==='image'&&/^image\/(?:jpeg|png|gif|webp)$/.test(f.mediaType)
      const binary=f=>/\.(?:pdf|docx?|xlsx?|pptx?|zip|rar|7z|gz|tar|exe|dll|mp[34]|m4a|webm|wav|mov|avi|woff2?|ttf)$/i.test(f.name)
      function deliveryModes(f){
        if(raster(f))return [['image','图片预览'],['original','原始尺寸']]
        if(binary(f))return [['info','文件信息']]
        if(/\.(?:md|mdown|markdown|mkd|mkdn)$/i.test(f.name)&&MarkdownText&&MarkdownDelegateProvider)
          return [['markdown','Markdown 阅读'],['source','源码']]
        if(/\.[ct]sv$/i.test(f.name))return [['table','表格'],['source','纯文本']]
        return [['source','纯文本']]
      }
      // The sidebar can outlive the virtualized chat row. Resolve the chosen
      // identity in a live room snapshot, including the leader's referring row.
      function matchDelivery(data,selection){
        if(!selection||!data||data.sessionId!==selection.sid||data.team!==selection.team||data.bindingId!==selection.bindingId||
          data.active===false||data.canPost===false)return
        const {owner,revision,key,run,index,version}=selection
        const item=data.group?.find(m=>m.key===owner&&m.version===revision&&!m.deleted)
        if(selection.ordinal!==undefined){
          if(!scope43(selection.sid,data)||!item||owner!==key||revision!==version||item.run!==run)return
          const media=item.media?.find(f=>f.index===index)
          const f=media&&edition46(item,media)
          if(f?.ordinal===selection.ordinal&&f.name===selection.name&&f.bytes===selection.bytes&&
            f.type===selection.type&&f.mediaType===selection.mediaType)return f
          return
        }
        const hit=item&&deliveryEntries(item)?.find(f=>f.key===key&&f.run===run&&f.index===index&&f.version===version)
        if(!hit||owner===key)return hit
        const source=data.group.find(m=>m.kind==='reply'&&m.key===key&&m.run===run&&m.version===version&&!m.deleted)
        if(source?.media?.some(f=>f.index===index&&f.name===hit.name&&f.type===hit.type&&f.bytes===hit.bytes&&f.mediaType===hit.mediaType))
          return hit
      }
      async function fetchDelivery({sid,team,bindingId},f,signal){
        const {key,version,run,index}=f
        let file
        try{file=await api(f.shared?'groupSharedFile':'groupFile',
          {session:sid,team,bindingId,key,version,run,index,...f.shared?{ordinal:f.ordinal}:{}},signal)}
        catch(e){
          if(e.message?.includes('未知操作'))throw Error('团队服务尚未加载文件接口，请重新启动 DSH Web 后刷新页面。')
          throw e
        }
        if(file?.name!==f.name||file.index!==index||file.bytes!==f.bytes||file.type!==f.type||file.mediaType!==f.mediaType||
          typeof file.data!=='string'||file.data.length>8388608||!Number.isSafeInteger(file.bytes)||file.bytes<0||
          typeof file.name!=='string'||!file.name||/[<>:"/\\|?*\x00-\x1f\x7f]/.test(file.name)||file.name.startsWith('.')||file.name.endsWith('.'))
          throw Error('附件信息已变化，请刷新群聊后重试')
        let raw
        try{raw=atob(file.data)}catch{}
        if(raw?.length!==file.bytes)throw Error('附件不完整，请重试')
        return {raw,data:file.data}
      }
      function deliveryText(raw,limit){
        const cut=raw.length>limit
        let text
        try{
          const part=Uint8Array.from(raw.slice(0,limit),c=>c.charCodeAt(0))
          if(!part.includes(0))text=new TextDecoder('utf-8',{fatal:true}).decode(part,{stream:cut})
        }catch{}
        return {text,cut}
      }
      // Limit cell count separately from byte size. CSV content stays text,
      // including formulas, quoted separators and embedded newlines.
      function deliveryTable(text,separator){
        const rows=[]
        let row=[],cell='',quoted=false,trimmed=false
        for(let i=0;i<=text.length;i++){
          const c=text[i]
          if(c==='"'&&quoted&&text[i+1]==='"'){cell+='"';i++;continue}
          if(c==='"'&&(quoted||!cell)){quoted=!quoted;continue}
          if(i<text.length&&(quoted||c!==separator&&c!=='\r'&&c!=='\n')){cell+=c;continue}
          if(i===text.length&&!cell&&!row.length)break
          if(row.length<40)row.push(cell)
          else trimmed=true
          cell=''
          if(c===separator)continue
          if(c==='\r'&&text[i+1]==='\n')i++
          rows.push(row);row=[]
          if(rows.length===200){if(i+1<text.length)trimmed=true;break}
        }
        return h(React.Fragment,null,
          trimmed&&box('at9-subtle at38-notice','表格最多显示 200 行、40 列。'),
          h('table',{className:'at38-grid'},h('tbody',null,...rows.map((cells,i)=>
            h('tr',{key:i},...cells.map((value,j)=>h(i?'td':'th',{key:j},value)))))))
      }
      function deliveryBody(view){
        const {f,mode,image,text,cut}=view
        if(image)return h('img',{className:'at38-picture'+(mode==='original'?' at38-original':''),src:image,alt:f.name,onError:view.failImage})
        if(text===undefined)return box('at9-subtle','此格式无法预览，可下载原文件后用本机应用打开。')
        if(text==='')return box('at9-subtle','空文件')
        // Isolate the host's untrusted GFM renderer from conversation file
        // handlers. Break remote image syntax before parsing (also references)
        // and leave the exact source available via the source switch/download.
        const content=mode==='markdown'&&MarkdownText&&MarkdownDelegateProvider?
          h('div',{className:'at38-markdown',ref:root=>{
            for(const a of root?.querySelectorAll('a[href]')||[]){
              if(!/^https?:$/i.test(a.protocol))a.removeAttribute('href')
              else {a.target='_blank';a.rel='noopener noreferrer'}
            }
          }},h(MarkdownDelegateProvider,null,h(MarkdownText,{text:text.replaceAll('![','!\u200b['),labels:markdownLabels,omitHtml:true}))):
          mode==='table'?deliveryTable(text,/\.tsv$/i.test(f.name)?'\t':','):
            h('pre',{className:'at38-source'},text)
        return h(React.Fragment,null,cut&&box('at9-subtle at38-notice','仅预览前 256 KB，下载可查看完整文件。'),content)
      }
      // Only the desktop's explicit save-as receipt can identify a local copy.
      // Never open a message path, renamed executable, or network destination.
      function desktopDocument(f,path){
        if(typeof path!=='string'||!/^(?:[a-z]:[\\/]|\/(?!\/))/i.test(path)||
          /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(path)||path.slice(2).includes(':')||
          path.split(/[\\/]/).some(p=>p==='.'||p==='..'))return
        const name=path.split(/[\\/]/).at(-1)
        const ext=f.name.match(/\.(?:md|markdown|mkd|mkdn|mdown|txt|log|sql|json|csv|tsv|pdf|docx|pptx|xlsx|png|jpe?g|gif|webp)$/i)?.[0]
        return ext&&name.toLowerCase().endsWith(ext.toLowerCase())?name:null
      }
      function applicationIcon(app){
        const src=app?.icon
        return {key:'open-in-app.application',...typeof src==='string'&&src.length<262144&&
          /^data:image\/(?:png|jpeg|webp|x-icon|svg\+xml);base64,[a-z0-9+/]+=*$/i.test(src)?{src}:{}}
      }
      async function savedCopy(f,path,current,signal){
        const host=desktopFiles,name=desktopDocument(f,path)
        if(!name||!host?.canOpen||!host.open)return
        try{
          const capable=await host.canOpen()
          if(!current()||!capable?.ok||capable.value!==true)return
          const launch=async request=>{
            if(!current()||host!==desktopFiles||!(await host.open({path,...request},signal)).ok)throw Error('无法打开已保存的副本')
          }
          deliveryMenus?.notify?.('已另存为 '+name,true,{label:'在文件夹中显示',failureLabel:'无法显示保存位置',
            run:()=>launch({action:'reveal'})})
          const apps=await host.applications?.({path},signal)
          if(!current()||!apps?.ok||!Array.isArray(apps.value))return
          const choices=apps.value.filter(a=>typeof a?.id==='string'&&a.id&&typeof a.name==='string'&&a.name)
            .map((a,i)=>({id:'app'+i,label:a.name+(a.default?'（默认）':''),icon:applicationIcon(a),run:()=>launch({application:a.id})}))
          if(choices.length)return {f,name,choices}
        }catch{/* Saving succeeded even when the optional desktop lookup failed. */}
      }
      async function saveDelivery(doc,f,raw,action,current,signal){
        const copy=action==='copyImage'
        // DSH rewrites a conflicting extension from the MIME, e.g. octet-stream
        // turns report.md into report.bin. Keep the server-validated name when
        // the snapshot does not declare a type. Never infer active HTML or JS.
        const type=raster(f)?f.mediaType:fileActions?.save?'':'application/octet-stream'
        const blob=new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type})
        const url=URL.createObjectURL(blob)
        if(copy||fileActions?.save){
          const source={name:f.name,mediaType:blob.type,url,read:async signal=>{
            if(signal.aborted||!current())throw Error('请从当前群聊重新选择附件')
            return blob
          }}
          try{
            if(copy){await fileActions.copyImage(source);return '已复制图片'}
            const result=await fileActions.save(source,action)
            if(result?.status==='cancelled')return ''
            if(action==='saveAs'&&fileActions?.canSaveAs&&result?.status==='saved'&&current())
              return await savedCopy(f,result.path,current,signal)||'已保存文件'
            return result?.status==='saved'?'已保存文件':'已请求下载'
          }finally{URL.revokeObjectURL(url)}
        }
        try{
          if(action==='saveAs')throw Error('此客户端不支持另存为，请使用下载')
          const a=doc.createElement('a')
          a.href=url;a.download=f.name;a.click()
          return '已请求下载'
        }finally{setTimeout(()=>URL.revokeObjectURL(url),30000)}
      }
      function originalFile({sid,team,bindingId},{key,version,run,index},signal){
        return api('groupFileLocation',{session:sid,team,bindingId,key,version,run,index},signal)
      }
      function useDelivery(scope,root){
        const request=useRef(null)
        const [saved,setSaved]=useState(null)
        const [view,setView]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,tell]=useState('')
        const cancel=()=>{request.current?.abort();request.current=null}
        const close=()=>{cancel();setSaved(null);setView(null);setBusy(false);setError('');tell('')}
        onLayout(()=>cancel,[])
        const run=async(f,op,mode=deliveryModes(f)[0][0])=>{
          cancel()
          const controller=request.current=new AbortController()
          const current=()=>!controller.signal.aborted&&(!right||right.mounted.getSnapshot()===scope.sid)
          if(!current())return
          setError('');tell('');setBusy(true);setSaved(null)
          const preview=op==='preview'
          if(preview)setView({f,mode})
          let checked=op==='name'
          try{
            let message
            if(op==='name'){await navigator.clipboard.writeText(f.name);message='已复制文件名'}
            else if(op==='original'){
              checked=true
              const loc=await originalFile(scope,f,controller.signal)
              if(!current())return
              if(!loc.path||loc.path!==mode.path||loc.relativePath!==mode.relativePath)
                throw Error('原文件已变更，请下载交付时的版本。')
              if(mode.copy){
                await navigator.clipboard.writeText(loc[mode.copy])
                message='已复制路径'
              }else{
                if(mode.host!==desktopFiles||desktopDocument(f,loc.path)!==f.name||
                  !(await desktopFiles.open({path:loc.path,...mode.request},controller.signal))?.ok)
                  throw Error('无法在本机打开文件，请检查默认应用或下载文件。')
              }
            }
            else{
              const {raw,data}=await fetchDelivery(scope,f,controller.signal)
              if(!current())return
              checked=true
              if(preview){
                if(raster(f))setView({f,mode,image:'data:'+f.mediaType+';base64,'+data,
                  failImage:()=>setView(v=>v?.f===f?{f,mode:'info'}:v)})
                else setView({f,mode,...binary(f)?{}:deliveryText(raw,262144)})
              }else if(op==='copy'){
                const {text}=deliveryText(raw,raw.length)
                if(text===undefined)throw Error('此附件不是 UTF-8 文本，请下载原文件。')
                await navigator.clipboard.writeText(text)
                message='已复制全文'
              }else message=await saveDelivery(root.current.ownerDocument,f.downloadName?{...f,name:f.downloadName}:f,raw,op,current,controller.signal)
            }
            if(current()&&message){
              if(typeof message==='string')tell(message)
              else setSaved(message)
            }
          }catch(e){
            if(!current())return
            if(!checked)setView(v=>v&&{f,mode,failed:true})
            setError(checked&&['copy','copyImage','name'].includes(op)&&!e.message?.includes('UTF-8')?
              '无法复制，请检查剪贴板权限。':e.message||'暂时无法读取附件')
          }finally{if(current())setBusy(false)}
        }
        const choices=saved?.choices.map(({id,label,icon,run})=>({id,label,icon,run:async()=>{
          try{await run();setError('')}catch{setError('无法用该应用打开已保存的副本，请检查文件位置。')}
        }}))
        const status=h(React.Fragment,null,
          error?h('div',{className:'at9-error',role:'alert'},error):notice&&h('div',{className:'at9-subtle',role:'status'},notice),
          saved&&h('details',{className:'at38-notice'},h('summary',{className:'at9-link'},'打开已另存的副本 · '+saved.name),
            ...choices.map(a=>h('button',{key:a.id,type:'button',className:'at9-action',onClick:a.run},a.label))))
        function panel(dismiss,drawer=false){
          if(!view)return null
          const {f,mode,failed}=view
          const modes=deliveryModes(f)
          return h('aside',{ref:drawer?undefined:root,className:'at9 at37-preview notranslate'+(drawer?' at38-drawer':''),'aria-label':'预览 '+f.name,
            onKeyDown:e=>{if(e.key==='Escape'){e.stopPropagation();e.preventDefault();dismiss()}}},
            box('at37-head',glyph('file'),box('at9-fill',h('strong',null,f.name),box('at9-subtle',
              (f.ordinal?'第 '+f.ordinal+' 版 · ':'')+(f.author?f.author+' · ':'')+bytes(f.bytes))),
              btn('下载',()=>run(f,'download'),'at9-primary',busy||failed),btn('关闭',dismiss,'at9-action')),
            !failed&&box('at38-bar',
              ...modes.map(([id,label])=>h('button',{key:id,type:'button',className:'at9-link','aria-pressed':id===mode,
                disabled:busy,onClick:()=>setView({...view,mode:id})},label)),
              box('at9-fill'),view.text!==undefined&&btn('复制全文',()=>run(f,'copy'),'at9-link',busy),
              fileActions?.canSaveAs&&btn('另存为…',()=>run(f,'saveAs'),'at9-link',busy)),
            h('div',{className:'at37-body',key:mode,'aria-live':'polite'},status,
              failed?btn('重新读取',()=>run(f,'preview',mode),'at9-action',busy):
              busy&&!view.image&&view.text===undefined?'正在读取附件…':deliveryBody(view)))
        }
        const savedApps=f=>saved&&['key','run','index','version'].every(k=>f[k]===saved.f[k])?choices:[]
        return {run,close,view,busy,status,panel,savedApps}
      }
      function DeliveryPanel({scope,f,dismiss}){
        const root=useRef(null),reader=useDelivery(scope,root)
        onLayout(()=>{reader.run(f,'preview',scope.mode)},[])
        return reader.panel(dismiss)
      }
      // The host persists tab parameters. Keep only document references there,
      // never model output, uploaded material, report HTML or unsaved edits.
      const qaDocuments={
        cases:['测试用例.md','本次用例'],design:['设计依据.md','本次用例'],previous:['验收用例-上一稿.md','上一稿'],
        brief:['本轮设计.md','编辑中的设计稿'],handbook:['测试工程师验收手册.md','验收手册'],
        'cases.md':['测试用例','验收报告'],'report.md':['测试结果','验收报告'],'report.html':['图文报告','验收报告'],
        'design.md':['设计依据','验收报告'],'evidence.json':['执行证据','验收报告']
      }
      const qaReport=doc=>Object.hasOwn(qaDocuments,doc)&&doc.includes('.')
      const qaName=({doc,qaId})=>qaReport(doc)?qaId.slice(0,8)+'-'+doc:qaDocuments[doc][0]
      function validQaScope(data,scope){
        if(!data||data.sessionId!==scope.sid||data.team!==scope.team||data.bindingId!==scope.bindingId||
          !data.active||!data.canPost||typeof scope.qaId!=='string'||!scope.qaId)return false
        if(qaReport(scope.doc))return true
        const draft=data.qaDraft
        return ['cases','design','previous'].includes(scope.doc)&&draft?.id===scope.qaId&&
          !!scope.qaHash&&(!draft.hash||draft.hash===scope.qaHash)&&!draft.revising
      }
      async function qaRead(scope,signal){
        const {sid,team,bindingId,doc,qaId:id,qaHash}=scope
        const params={session:sid,team,bindingId,id}
        let text
        if(doc==='handbook')text=(await api('acceptanceHandbook',{},signal)).text
        else if(qaReport(doc))text=(await api('browserCheck',{...params,op:'report',name:doc},signal)).text
        else if(['cases','design','previous'].includes(doc)){
          const result=await api('browserCheck',{...params,op:'generation'},signal)
          if(!result.plan||result.plan.hash!==qaHash)throw Error('用例版本已变化，请回到主会话重新选择。')
          text=doc==='previous'?result.review?.markdown:result[doc]
        }
        if(typeof text!=='string')throw Error('文档已不可用，请重新选择。')
        return text
      }
      function QaReader({scope,dismiss,direct,drawer=false}){
        useStyles()
        const {doc,qaId,qaHash}=scope,name=qaName(scope),ref=useRef(null)
        const [text,show]=useState(direct),[error,warn]=useState(''),[rev,retry]=useState(0),[note,tell]=useState('')
        const modes=doc==='report.html'?[['html','图文报告'],['source','源码']]:
          doc==='evidence.json'?[['json','格式化 JSON'],['source','原文']]:deliveryModes({name})
        const [mode,select]=useState(modes[0][0])
        onLayout(()=>{
          if(!drawer)return
          const el=ref.current
          if(!el.open)el.showModal()
          return ()=>el.close()
        },[drawer])
        useEffect(()=>{
          if(direct!==undefined)return
          const ctrl=new AbortController()
          qaRead(scope,ctrl.signal).then(v=>{if(!ctrl.signal.aborted)show(v)}).catch(e=>{if(!ctrl.signal.aborted)warn(e.message)})
          return ()=>ctrl.abort()
        },[rev])
        const ready=typeof text==='string'
        const copy=async()=>{
          try{await navigator.clipboard.writeText(text);tell('已复制全文')}
          catch{tell('无法复制，请检查剪贴板权限')}
        }
        let content=text
        if(ready&&mode==='json')try{content=JSON.stringify(JSON.parse(text),null,2)}catch{}
        const reader=h('aside',{className:'at9 at37-preview notranslate','aria-label':'预览 '+name,'data-qa-file':doc,
          onKeyDown:e=>{if(e.key==='Escape'){e.stopPropagation();e.preventDefault();dismiss()}}},
          box('at37-head',glyph('file'),box('at9-fill',h('strong',null,qaReport(doc)?qaDocuments[doc][0]+' · '+doc:name),box('at9-subtle',
            [qaDocuments[doc][1],(doc==='previous'?text?.match(/\n([0-9a-f]{64})\s/)?.[1]:qaHash||qaId)?.slice(0,8)].filter(Boolean).join(' · '))),
            btn('下载',()=>downloadQa(name,text),'at9-primary',!ready),btn('关闭',dismiss,'at9-action')),
          ready&&box('at38-bar',...modes.map(([key,label])=>h('button',{type:'button',key,className:'at9-link','aria-pressed':mode===key,onClick:()=>select(key)},label)),
            box('at9-fill'),note&&h('span',{role:'status'},note),btn('复制全文',copy,'at9-link')),
          ready&&mode==='html'?h('iframe',{title:'图文验收报告',className:'at76-report',sandbox:'',referrerPolicy:'no-referrer',
            srcDoc:'<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
              '<style>body{overflow-wrap:anywhere}body dd,body dt{min-width:0;margin:0}body dl{grid-template-columns:minmax(4em,24%) minmax(0,1fr)}body pre{white-space:pre-wrap}body header,body article{padding:15px}</style>'+text}):
          h('div',{className:'at37-body',key:mode,'aria-live':'polite'},
            error?box('at9-error',error,btn('重新读取',()=>{warn('');retry(n=>n+1)},'at9-link')):
            !ready?'正在读取文档…':deliveryBody({f:{name},mode,text:content})))
        return drawer?createPortal(h('dialog',{ref,className:'at9 at76-drawer','aria-label':'右侧预览',
          onCancel:e=>{e.preventDefault();e.stopPropagation();dismiss()}},reader),document.body):reader
      }
      function QaFile({sid,data,doc,id,hash,text,disabled}){
        useStyles()
        const [drawer,show]=useState(false),[error,warn]=useState(''),[busy,lock]=useState(false)
        const scope={sid,team:data?.team,bindingId:data?.bindingId,doc,qaId:id,qaHash:hash}
        const name=qaName(scope),label=qaReport(doc)?qaDocuments[doc][0]+' · '+doc:name
        const open=()=>{
          warn('')
          if(sid&&right?.mounted.getSnapshot()===sid&&parts.delivery&&parts.filePane){
            dismissDrawer?.()
            if(right.openContent)try{return right.openContent(deliveryKind,scope,{key:'preview',destination:'sidebar'})}catch{}
            if(right.openTab)try{return right.openTab(deliveryKind,{params:scope})}catch{}
          }
          show(true)
        }
        const save=async()=>{
          warn('');lock(true)
          try{downloadQa(name,text??await qaRead(scope))}
          catch(e){warn(e.message)}
          finally{lock(false)}
        }
        return box('at76-file',
          h('button',{type:'button',className:'at76-open',title:'在右侧预览 · '+label,'data-qa-open':doc,disabled,onClick:open},glyph('file'),label),
          h('button',{type:'button',className:'at76-save',title:'下载 '+name,'aria-label':'下载 '+name,disabled:disabled||busy,onClick:save},busy?'下载中…':'下载'),
          error&&box('at9-error',error),
          drawer&&h(QaReader,{scope,direct:text,drawer:true,dismiss:()=>show(false)}))
      }
      function DeliveryTab({sid,useTabInfo}){
        const {tab}=useTabInfo()
        const scope=tab.navigation?.params
        const shown=tab.visible!==false&&scope?.sid===sid&&right?.mounted.getSnapshot()===sid
        useStyles()
        const {data,error}=useRoom(shown?sid:null)
        if(tab.visible===false)return null
        const dismiss=()=>{
          if(right?.mounted.getSnapshot()===sid){
            if(tab.actions?.close)tab.actions.close()
            else if(right.close)right.close(tab.id)
            else right.hide(tab.id)
          }
        }
        if(scope?.doc){
          if(!shown||!validQaScope(data,scope))return box('at9 at37-body',error||(shown&&!data?'正在核对验收文档…':'文档已变化或会话已切换，请重新选择。'),btn('关闭',dismiss,'at9-link'))
          return h(QaReader,{key:JSON.stringify([tab.navigation.revision,sid,scope.qaId,scope.qaHash,scope.doc]),scope,dismiss})
        }
        const f=shown&&matchDelivery(data,scope)
        if(!f)return box('at9 at37-body',error||(shown&&!data?'正在核对交付文件…':'附件已失效或已撤回，请从当前群聊重新选择。'))
        return h(DeliveryPanel,{key:tab.navigation.revision,scope,f,dismiss})
      }
      function DeliveryList({sid,team,bindingId,files,row,owner,revision,tools}){
        const list=useRef(null),popup=useRef(null),targetRef=useRef(null)
        const [menu,setMenu]=useState(null)
        const reader=useDelivery({sid,team,bindingId},list)
        const current=()=>list.current&&(!right||right.mounted.getSnapshot()===sid)
        const open=(f,mode=deliveryModes(f)[0][0])=>{
          if(!current())return
          dismissDrawer?.()
          reader.close()
          const {key,run,index,version}=f
          const scope={sid,team,bindingId,owner,revision,key,run,index,version,mode}
          if(f.ordinal)Object.assign(scope,{ordinal:f.ordinal,name:f.name,bytes:f.bytes,type:f.type,mediaType:f.mediaType})
          if(right?.openContent&&parts.delivery&&parts.filePane)try{
            return right.openContent(deliveryKind,scope,{key:'preview',destination:'sidebar'})
          }catch{/* Older hosts may only support page tabs. */}
          if(right?.openTab&&parts.delivery&&parts.filePane)try{
            return right.openTab(deliveryKind,{params:scope})
          }catch{/* The session may not have an adopted sidebar store yet. */}
          return reader.run(f,'preview',mode)
        }
        const lookup=useRef(null)
        const present=async(e,f,anchor)=>{
          e.preventDefault();e.stopPropagation()
          if(!current()||reader.busy)return
          const trigger=e.currentTarget,rect=trigger.getBoundingClientRect()
          const point=anchor||!e.clientX&&!e.clientY?{x:rect.left,y:rect.bottom+4}:{x:e.clientX,y:e.clientY}
          lookup.current?.abort()
          const controller=lookup.current=new AbortController()
          const signal=controller.signal,host=desktopFiles
          const choose=fn=>()=>{controller.abort();setMenu(null);if(current())return fn()}
          const action=(id,label,separatorBefore=false)=>({id,label,separatorBefore,run:choose(()=>reader.run(f,id))})
          // Keep immediately actionable rows stable while the original and its
          // registered desktop applications are checked. Never reopen a popup.
          const quick=[
            {id:'preview',icon:{key:'open-in-app.sidebar'},label:'在侧边面板中打开',run:choose(()=>open(f))},
            action('name','复制文件名'),
            ...(raster(f)?fileActions?.copyImage?[action('copyImage','复制图片')]:[]:binary(f)?[]:[action('copy','复制全文')]),
            action('download','下载原文件',true),
            ...(fileActions?.canSaveAs?[action('saveAs','另存为…')]:[])
          ]
          const saved=reader.savedApps(f).map(a=>({...a,label:'已另存副本 · '+a.label,run:choose(a.run)}))
          const withApps=choices=>choices.length?[{id:'openWith',label:'打开方式',separatorBefore:true,children:choices}]:[]
          let items=[...quick,...withApps(saved)]
          const native=deliveryMenus,listeners=new Set()
          if(native){
            const value=targetRef.current={sessionId:sid,key:f.key,index:f.index,version:f.version,run:f.run}
            deliveryTargets.set(value,{
              getSnapshot:()=>items,
              subscribe(fn){
                listeners.add(fn)
                return ()=>{listeners.delete(fn);if(!listeners.size)controller.abort()}
              }
            })
            native.open({kind:deliveryKind,value},point)
          }else setMenu({...point,items,trigger,signal})
          if(!['localhost','127.0.0.1','[::1]'].includes(globalThis.location?.hostname))return
          const publish=next=>{
            if(signal.aborted||!current())return
            items=next
            if(native){for(const fn of [...listeners])fn()}
            else setMenu(old=>old?.signal===signal?{...old,items}:old)
          }
          try{
            const [loc,capability]=await Promise.all([
              originalFile({sid,team,bindingId},f,signal),
              host?.open&&Promise.resolve().then(()=>host.canOpen()).catch(()=>null)
            ])
            if(signal.aborted||!current()||!loc?.path)return
            const capable=capability?.ok&&capability.value===true&&host===desktopFiles&&desktopDocument(f,loc.path)===f.name
            const original=(id,label,request,copy,separatorBefore=false)=>({id,label,separatorBefore,
              run:choose(()=>reader.run(f,'original',{...loc,host,request,copy}))})
            const paths=[original('path','复制路径',null,'path',!capable),original('relative','复制相对路径',null,'relativePath')]
            if(!capable)return publish([...quick,...withApps(saved),...paths])
            const reveal={...original('reveal',/^[a-z]:/i.test(loc.path)?'在文件资源管理器中显示':'在文件夹中显示',{action:'reveal'}),icon:{key:'open-in-app.reveal'}}
            const update=apps=>publish([...quick,...withApps([
              {...original('default','系统默认应用',{}),icon:applicationIcon(apps.find(a=>a.default))},
              ...apps.map((a,i)=>({...original('app-'+i,a.name,{application:a.id}),icon:applicationIcon(a)})),
              ...saved]),reveal,...paths])
            update([])
            const response=await host.applications?.({path:loc.path},signal)
            if(response?.ok&&Array.isArray(response.value)){
              const apps=response.value.filter(a=>typeof a?.id==='string'&&a.id&&typeof a.name==='string'&&a.name)
              if(apps.length)update(apps)
            }
          }catch{/* Preview and download remain available without a local original. */}
        }
        onLayout(()=>{
          const dismiss=()=>{
            lookup.current?.abort()
            if(targetRef.current&&deliveryMenus?.active?.getSnapshot()?.value===targetRef.current)deliveryMenus.close()
          }
          const mounted=right?.mounted
          const off=mounted?.subscribe?.(()=>{
            if(mounted.getSnapshot()!==sid){dismiss();setMenu(null);reader.close()}
          })
          return ()=>{off?.();dismiss()}
        },[])
        onLayout(()=>{
          const el=popup.current
          if(!menu||!el)return
          const doc=el.ownerDocument,win=doc.defaultView
          el.style.left=Math.max(8,Math.min(menu.x,win.innerWidth-el.offsetWidth-8))+'px'
          el.style.top=Math.max(8,Math.min(menu.y,win.innerHeight-el.offsetHeight-8))+'px'
          const resize=()=>{lookup.current?.abort();setMenu(null)}
          const away=e=>{if(!el.contains(e.target))resize()}
          const key=e=>{
            if(e.key==='Tab'){resize();return}
            if(!['ArrowDown','ArrowUp','Escape','Home','End'].includes(e.key))return
            e.preventDefault();e.stopPropagation()
            if(e.key==='Escape'){resize();menu.trigger.focus({preventScroll:true});return}
            const buttons=[...el.querySelectorAll('button')]
            const index=buttons.indexOf(doc.activeElement)
            buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(index+(e.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length]?.focus()
          }
          if(!el.contains(doc.activeElement))el.querySelector('button')?.focus({preventScroll:true})
          doc.addEventListener('pointerdown',away,true)
          doc.addEventListener('keydown',key,true)
          win.addEventListener('resize',resize)
          return ()=>{doc.removeEventListener('pointerdown',away,true);doc.removeEventListener('keydown',key,true);win.removeEventListener('resize',resize)}
        },[menu])
        onLayout(()=>{
          if(!reader.view)return
          const doc=list.current.ownerDocument
          dismissDrawer=reader.close
          const escape=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();reader.close()}}
          doc.addEventListener('keydown',escape,true)
          return ()=>{
            if(dismissDrawer===reader.close)dismissDrawer=undefined
            doc.removeEventListener('keydown',escape,true)
          }
        },[!!reader.view])
        onLayout(()=>{
          let target=list.current?.closest('.at9-speech')?.querySelector('.at9-answer')
          if(row){
            const host=row.closest('[data-conversation-content]'),turn=row.dataset.chatTurn
            if(!turn||host?.dataset.conversationSession!==sid)return
            target=[...host.querySelectorAll('[data-chat-flow-kind="assistant-step"]')]
              .filter(el=>el.dataset.chatTurn===turn&&el.dataset.chatGroupPart!=='reasoning').at(-1)
          }
          if(!target)return
          const intercept=e=>{
            if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return
            const a=e.target.closest?.('a[href]')
            if(!a||!target.contains(a)||a.hasAttribute('download'))return
            let href
            try{href=decodeURIComponent(a.getAttribute('href')).replaceAll('\\','/')}catch{return}
            if(!/^(?:\.\/)?deliverables\/[^?#:]+$/.test(href)||href.split('/').slice(1).some(p=>!p||p==='..'||p==='.'))return
            const found=files.filter(f=>f.name===href.split('/').at(-1))
            if(found.length!==1)return
            e.preventDefault();e.stopPropagation();open(found[0])
          }
          target.addEventListener('click',intercept,true)
          return ()=>target.removeEventListener('click',intercept,true)
        },[row])
        const drawer=reader.view&&createPortal(reader.panel(reader.close,true),list.current.ownerDocument.body)
        if(tools)return h('div',{ref:list,className:'at46-actions'},
          btn('预览',()=>open(files[0]),'at9-link at46-preview',reader.busy),
          btn('下载',()=>reader.run(files[0],'download'),'at9-link at46-download',reader.busy),
          tools,!reader.view&&reader.status,drawer)
        const choice=({id,label,run,icon})=>h('button',{type:'button',role:'menuitem',key:id,className:'at18-choice',onClick:run},
          icon?.src?h('img',{src:icon.src,alt:'',onError:e=>{e.currentTarget.hidden=true}}):icon?glyph('file'):null,label)
        return h('div',{ref:list,className:'at9 at37-files notranslate','aria-label':'交付文件'},
          ...files.map((f,i)=>h('div',{className:'at37-file',key:f.key+':'+f.index,onContextMenu:e=>present(e,f),
            onKeyDown:e=>{if(e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey)present(e,f,true)}},
            h('button',{type:'button',className:'at9-action at37-name',title:'在右侧查看 · 右键选择打开方式',onClick:()=>open(f)},
              glyph(raster(f)?'image':/\.[ct]sv$/i.test(f.name)?'sheet':'file'),h('span',null,h('strong',null,f.name),
                h('small',null,(f.author?f.author+' · ':'')+bytes(f.bytes)+(files.filter(v=>v.name===f.name).length>1?' · 附件 '+(i+1):'')))),
            h('button',{type:'button',className:'at9-link','aria-label':'下载 '+f.name,onClick:()=>reader.run(f,'download'),disabled:reader.busy},glyph('download'),'下载'),
            h('button',{type:'button',className:'at9-icon','aria-label':'文件操作 '+f.name,'aria-haspopup':'menu',title:'文件操作和打开方式',
              onClick:e=>present(e,f,true),disabled:reader.busy},glyph('more')))),
          !reader.view&&reader.status,
          drawer,
          menu&&createPortal(h('div',{ref:popup,role:'menu','aria-label':'文件操作',className:'at9 at18-menu at38-fileMenu notranslate'},
            ...menu.items.map(item=>h(React.Fragment,{key:item.id},item.separatorBefore&&h('hr'),
              item.children?h(React.Fragment,null,box('at9-subtle',item.label),...item.children.map(choice)):choice(item)))),list.current.ownerDocument.body))
      }
      function ReviewOption59({data}){
        const id=data.workspaceId
        const [enabled,set]=useState(()=>enabled59(id))
        const [temporary,warn]=useState(false)
        const change=e=>{
          const value=e.target.checked
          reviewPrefs.set(id,value);set(value)
          try{
            if(value)localStorage.setItem(reviewKey(id),'1')
            else localStorage.removeItem(reviewKey(id))
            warn(false)
          }catch{warn(true)}
          for(const [sid,st] of streams)if(st.view.data?.workspaceId===id)refresh(sid,true)
        }
        return box('at59-switch',
          h('label',{className:'at59-option'},h('input',{type:'checkbox',className:'at59-enable',checked:enabled,onChange:change}),'显示执行摘要 · 本工作区'),
          temporary&&box('at9-subtle','当前浏览器仅本次生效'),
          enabled&&data.review59?.unavailable&&box('at9-subtle','摘要暂时不可用，仍可查看协作过程。'))
      }
      function NextStep59({sid,data,p}){
        const monitor=p.execution?.monitor
        const receipt=p.receipt
        const delivery=data.group.find(m=>m.run===p.run&&m.kind==='reply'&&!m.deleted&&m.text&&
          (receipt?.replySeq==null||m.key==='m:'+receipt.replySeq))
        const active=currentRun(p.status)&&p.status!=='approval'&&receipt?.state!=='paused'
        const risk=p.execution?.tools?.some(t=>['running','interrupted'].includes(t.state))||receipt?.toolCount>0||p.execution?.toolCount>0
        const alert=monitor?.level==='danger'||monitor?.level==='warning'
        const advice=p.status==='approval'?'正在等你审批，确认前不会继续。':
          receipt?.state==='paused'?'后续步骤已暂停，可在「任务进度」中打开对应分工，核对后继续。':
          p.execution?.leaderReview?.action==='ask'?'负责人正在等待你补充信息，请查看原问题下的追问。':
          p.dispatchState==='failed'&&p.status==='done'?'成员已交付，负责人汇总未完成。先核对下方原结果，无需再次派单。':
          receipt?.state==='stopped'||p.status==='cancelled'?'已停止。请核对停止前已执行的操作。':
          !active&&(alert||['blocked','interrupted','failed','rejected'].includes(p.status))?
            risk?'已有工具调用，请先核对文件、外发或提交结果。未确认前不要重复执行。':monitor?.advice||'先核对执行日志和原会话，再决定是否继续。':
          alert?monitor.advice||'检查最近一次有效进展。':null
        const last=monitor?.lastProgressAt,deadline=monitor?.deadlineAt
        return box('at59-worker',
          box('at9-row',h('strong',null,p.name||'成员'),p.execution?.label||receipt?.label||statusName(p.status),
            p.status==='approval'&&btn('处理审批',()=>openRun(sid,p),'at9-link'),
            p.sessionId&&btn('原会话 ↗',()=>viewRun(sid,p),'at9-link')),
          box('',[monitor?.lastSuccess?'最后成功 · '+monitor.lastSuccess:null,last?'最近进展 '+tick(last):null,
            active&&deadline?(deadline>Date.now()?'剩余 '+elapsed(deadline-Date.now()):'已到预计时限，等待状态更新'):null,
            active&&!last&&!monitor?.lastSuccess?'等待进展，具体原因未知':null].filter(Boolean).join(' · ')),
          receipt?.checkpoint&&box('at9-subtle','上次中断前 · '+receipt.checkpoint.steps+' 步 · '+receipt.checkpoint.reads+' 次工具调用'),
          advice&&box('at59-warn',advice),
          p.dispatchState==='failed'&&delivery&&h('details',null,h('summary',null,'查看已交付结果'),
            box('at9-plain',delivery.text),h(DeliveryFiles,{sid,data,item:delivery})),
          monitor&&h(WorkerLog,{sid,data,p,locate:()=>locate43(sid,data,p.anchor||'r:'+p.run)}))
      }
      function ExecutionSummary59({sid,data,anchor,projects=[],answer}){
        const record=data.reviewRows?.find(r=>r.key===anchor)
        const [expanded,expand]=useState(false)
        const [,pulse]=useState(0)
        const live=['running','summary'].includes(record?.state)
        useEffect(()=>{
          if(!live||!expanded)return
          const id=setInterval(()=>pulse(n=>n+1),5000)
          return ()=>clearInterval(id)
        },[live,expanded])
        if(!record||!enabled59(data.workspaceId)||answer&&record.answer!==answer)return null
        const r=record
        return h('details',{className:'at59-summary',onToggle:e=>expand(e.currentTarget.open)},
          h('summary',{className:r.alerts||['attention','summaryFailed','approval'].includes(r.state)?'at59-warn':''},
            ['执行摘要',reviewStates[r.state],r.alerts?r.alerts+' 项告警':null,r.elapsedMs!=null?elapsed(r.elapsedMs):null,
            reviewTokens(r.tokens)+(r.partial?'（不完整）':'')].filter(Boolean).join(' · ')),
          expanded&&h(React.Fragment,null,
            box('',reviewTotals(r)),
            r.hints&&box('at9-subtle',repeatHint60(r.hints)),
            box('','首次结果 '+reviewTime(r.firstMs),r.workers>0&&' · 成员交付 '+reviewTime(r.workerMs),
              r.kind==='dispatch'&&' · 交付至汇总 '+reviewTime(r.summaryMs)),
            ...projects.map(p=>h(NextStep59,{sid,data,p,key:p.run}))))
      }
      function Delegation58({sid,data,round,display,rows,trails}){
        const {anchor,projects,answers58:answers,dispatch58:dispatch}=round
        const [copied,note]=useState(null)
        useEffect(()=>{
          if(!copied)return
          const timer=setTimeout(()=>note(null),2200)
          return ()=>clearTimeout(timer)
        },[copied])
        const leader=data.members.find(a=>a.id===dispatch.sender)
        const actor=answers.find(m=>m.agent===dispatch.sender)
        const finals=answers.filter(m=>m.replyTo===anchor)
        const current=projects.filter(p=>!p.receipt?.nextRun&&!p.execution?.leaderReview?.nextRun)
        const latest=current.length?current:projects
        const attention=latest.filter(p=>runIssue86(p)||p.execution?.monitor?.level==='warning'&&deadlineTarget(sid,data,p)||
          !['running','queued','recovering','done'].includes(p.status))
        const pending=latest.filter(p=>p.status!=='done')
        const owners=list=>[...new Set(list.map(p=>p.name||data.members.find(a=>a.id===p.member)?.name).filter(Boolean))].join('、')
        const paused=pending.some(p=>p.receipt?.paused||p.receipt?.state==='paused')||
          data.workControls?.some(w=>w.anchor===anchor&&w.mode==='hold'&&!w.released?.length)
        const stopped=pending.length&&pending.every(p=>p.receipt?.state==='stopped'||['stopped','cancelled'].includes(p.status))
        const waiting=latest.some(p=>['pending','sent'].includes(p.dispatchState))
        const highlight=!!(attention.length||pending.length||waiting)
        const phase=stopped?'paused':attention.length?'attention':paused?'paused':'busy'
        const status=stopped?'已停止':attention.some(p=>p.status==='approval')?'等待你的审批':
          attention.some(p=>p.execution?.leaderReview?.action==='ask')?'需要你确认':
          attention.some(p=>p.dispatchState==='failed')?'负责人汇总未完成':attention.length?'需要处理':
          paused?'后续分工已暂停':pending.length?pending.every(p=>p.status==='queued')?'已排队':
          pending.every(p=>p.status==='recovering')?'正在恢复':'正在处理':waiting?'等待负责人汇总':finals.length?'已完成':'成员已交付'
        const leadNotes=answers.filter(m=>!m.replyTo)
        const detail=latest.length>1?(latest.length-pending.length)+' / '+latest.length+' 项已完成':
          !pending.length?'成员已交付':phase==='busy'?pending[0].receipt?.label||'已委派':''
        const target='已委派给 '+(owners(latest)||'团队成员')
        const prompt=round.prompt.text?.trim()||''
        const prefix='@'+(leader?.name||actor?.name)+' '
        const title=roundExcerpt37((prompt.startsWith(prefix)?prompt.slice(prefix.length):prompt)||'团队分工')
        const raw=key=>locate43(sid,data,key,false,{original:true})
        // Use the real DSH action so its permission checks and exact event
        // cutoff are the same as in the unabridged conversation.
        const tail=(event,key)=>{
          const host=event.currentTarget.closest('[data-conversation-content]')
          return host?.dataset.conversationSession===sid&&[...host.querySelectorAll('[data-chat-flow-kind="turn-tail"]')]
            .find(el=>el.querySelector('.at18-native')?.dataset.groupMessage===key)
        }
        const copy=async(event,m)=>{
          const valid=()=>currentMessage(sid,data,m)
          if(!valid())return
          try{
            const images=messagePictures(sid,data,m,[],tail(event,m.key))
            await copyChatParts(chatCopyParts(messageText(m),images),new AbortController().signal,valid)
            note({key:m.key,text:'已复制'})
          }catch{note({key:m.key,text:'复制失败，请检查剪贴板权限'})}
        }
        const fork=(event,key)=>{
          const row=tail(event,key)
          const action=row&&[...row.querySelectorAll('[data-actions-reveal] button')].find(b=>
            /分支|branch|fork/i.test(b.getAttribute('aria-label')||b.title))
          if(action&&!action.disabled&&action.getAttribute('aria-disabled')!=='true')action.click()
          else raw(key)
        }
        const render=m=>h('div',{key:m.key,className:'at58-result','data-group-message':m.key},
          box('at9-answer',MarkdownText?h(MarkdownText,{text:m.text,labels:markdownLabels}):span('at9-plain',m.text)),
          h(DeliveryFiles,{sid,data,item:m}),
          box('at58-buttons',btn(copied?.key===m.key?copied.text:'复制',e=>copy(e,m),'at9-link'),h(GroupMenu,{sid,data,item:m}),
            h('details',{className:'at86-tools'},h('summary',null,'更多操作'),
              h('button',{type:'button',className:'at9-link',onClick:e=>fork(e,m.key)},'在新对话中分支'),
              btn('查看原消息',()=>raw(m.key),'at9-link')),h('time',{title:format(m.time)},tick(m.time))))
        return h('div',{className:'at9 at9-message at18-feed at58-turn notranslate','data-at58-anchor':anchor,
          'data-at43c-anchor':anchor,'aria-label':'团队委派与回复'},
          box('at9-speech at18-line',face(leader||{name:actor?.name||'负责人'},36),
            box('at9-body',box('at9-byline',h('strong',null,actor?.name||leader?.name||'负责人'),span('at9-role','负责人')),
              box('at78-block',
              h('div',{className:'at78-card at86-card','data-active':highlight},
              highlight?h('div',{className:'at61-progress','data-phase':phase,title},
                h('span',{className:'at61-copy'},
                  h('span',{className:'at61-heading',role:'status','aria-atomic':true},
                    round.ordinal86&&span('at9-role','第 '+round.ordinal86+' 次'),
                    h('span',{className:'at61-target'},target),
                    h('span',{className:'at61-phase'},h('strong',null,status),
                      detail&&detail!==status&&detail!=='已接单'&&detail!=='已委派'&&h('span',{className:'at61-meta'},detail))))):
              h('div',{className:'at58-state',title},
                round.ordinal86&&span('at9-role','第 '+round.ordinal86+' 次'),
                h('strong',null,status),span('at86-owner',owners(latest)||'团队成员'),
                latest.length>1&&span('',(latest.length-pending.length)+' / '+latest.length)),
              h(TaskBody78,{sid,data,round,projects:latest,finals,trails,display})),
              ...leadNotes.map(render)),
              box('at62-actions',
                finals.length>0&&btn('查看最新回复',()=>locate43(sid,data,finals.at(-1).key),'at9-link at62-latest'),
                round.extras62?.length>1&&btn('查看全部 '+round.extras62.length+' 条补充',()=>filter43(sid,data,anchor),'at9-link')),
              data.reviewRows&&h(ExecutionSummary59,{sid,data,anchor,projects}),
              attention.map(p=>h('button',{key:p.run,type:'button',className:'at9-link at86-issue',
                'data-at86-issue':p.run,onClick:()=>openRun(sid,p)},
                (p.name||'成员')+' · '+(runIssue86(p)||p.execution?.monitor?.title||p.receipt?.label||statusName(p.status)))),
              ...rows)))
      }
      function cardSteps78(data,projects,workflow,finals){
        if(workflow){
          const {totals}=planGraphs([...workflow.tasks,...workflow.draft],workflow,
            id=>data.members.find(a=>a.id===id)?.name||'成员',
            (t,run)=>run&&projects.find(p=>p.run===run&&p.workflow===workflow.id&&p.node===t.id))
          return totals.map(t=>({key:t.id,title:t.task||t.id,tone:t.displayState[0],label:t.displayState[1],
            current:!!t.current,focus:{view:'step',workflow:workflow.id,phase:t.id}}))
        }
        // A direct delegation has milestones, not an inferred four-step
        // development plan. Use only the actual receipt and leader reply.
        const ready=projects.every(p=>p.receipt?.accepted||p.status==='done')
        const delivered=projects.every(p=>p.status==='done'&&p.receipt?.state==='done')
        const stopped=projects.some(p=>p.receipt?.paused||['paused','stopped'].includes(p.receipt?.state))
        const approval=projects.some(p=>p.status==='approval')
        const failed=projects.some(p=>['failed','blocked','rejected','cancelled','interrupted'].includes(p.status)||p.quality?.status==='failed')
        const summaryFailed=projects.some(p=>p.dispatchState==='failed')
        const complete=delivered&&finals.length>0&&!summaryFailed&&!failed&&
          !projects.some(p=>['pending','sent'].includes(p.dispatchState))
        const pos=complete?4:failed?2:!ready?1:!delivered?2:3
        return ['已委派','成员接单','执行与交付','负责人汇总'].map((title,i)=>{
          const tone=i<pos?'done':i>pos?'wait':failed||summaryFailed?'error':stopped||approval?'hold':'running'
          return {key:i,title,current:i===pos,tone,label:({done:'已完成',wait:'等待中',error:'需要处理',hold:approval?'待审批':'暂停',running:'进行中'})[tone]}
        })
      }
      function TaskBody78({sid,data,round,projects,workflow,finals=[],trails=new Map(),display}){
        const anchor=round.anchor
        const steps=cardSteps78(data,projects,workflow,finals)
        const byId=id=>data.members.find(a=>a.id===id)
        const index=flowIndex75(data)
        const current=new Set(projects.map(p=>p.run))
        const history=round.projects.filter(p=>!current.has(p.run)&&trails.has(p.run))
        const pending=new Map(pendingResults86(teamRounds37(data),round,projects,finals).map(m=>[m.run,m.key]))
        const counts=new Map()
        for(const p of projects)counts.set(p.member,(counts.get(p.member)||0)+1)
        const note=round.extras62?.at(-1),f=note?.followup
        const receipt=f&&(f.state==='cancelled'?'已撤销':f.state==='held'?'已暂停':noteStatus[f.note]||f.label)
        const prefix='【追加 #'+round.prompt.issueCode+'】'
        const noteText=note?.text?.startsWith(prefix)?note.text.slice(prefix.length).trimStart():note?.text
        const [error,report]=useState('')
        const focus=(target,p)=>{
          const live=activeFlow75(sid,data)
          if(!live||workflow&&!live.workflows?.some(w=>w.id===workflow.id&&w.anchor===anchor)||
              p&&!live.projects.some(v=>v.run===p.run&&v.thread===p.thread&&v.anchor===anchor)){
            report('任务已更新，请重新选择。');return
          }
          report('')
          if(p){
            const w=flowIndex75(live)
            const chain=w.chains.get(p.run),plan=w.tasks.get(p.run)
            if(!chain&&!plan)return openRun(sid,p)
            target={...plan,anchor:chain?.key||anchor,view:'node',run:p.run}
          }
          openPanel(sid,{focusFlow:{...target,team:live.team,bindingId:live.bindingId,nonce:newMessageId()}})
        }
        const inspect=()=>workflow?focus({view:'plan',workflow:workflow.id}):
          focus(null,projects.find(p=>p.status!=='done')||projects.at(-1))
        const show=step=>{
          if(step.focus)return focus(step.focus)
          if(step.key===3&&finals.length)return locate43(sid,data,finals.at(-1).key)
          if(step.key<2){
            const order=step.key===0&&index.byRun.get(round.dispatch58?.run)?.find(m=>m.kind==='user'&&index.owners.get(m.key)===round)
            if(order)return locate43(sid,data,order.key)
            const receipt=projects.find(p=>p.receipt?.accepted)
            if(receipt)return change43(sid,data,{reveal:'accepted:'+receipt.run})
          }
          inspect()
        }
        const person=p=>{
          const actor=byId(p.member),name=p.name||actor?.name||'成员',monitor=p.execution?.monitor
          const done=p.status==='done'
          const latest=index.byRun.get(p.run)?.findLast(m=>m.kind==='progress'&&m.agent===p.member&&m.text?.trim()&&index.owners.get(m.key)===round)
          const progress=p.execution?.task!==null&&!done&&(latest?.text||p.progress?.at(-1)?.text||monitor?.detail)
          const label=p.receipt?.label||p.execution?.label||statusName(p.status)
          const time=p.execution?.elapsedMs??p.receipt?.elapsedMs
          const rows=trails.get(p.run)||[]
          const id=JSON.stringify([anchor,p.run,p.thread])
          const revealed=!!display.reveal&&rows.some(row=>row.props?.['data-group-message']===display.reveal)
          const open=revealed||!!display.openRuns?.has(id)
          const toggle=()=>{
            const opened=display.openRuns??=new Set()
            if(open)opened.delete(id)
            else opened.add(id)
            change43(sid,data,revealed?{reveal:null}:{})
          }
          const task=p.execution?.task===null?'原要求已移除':p.execution?.task||p.title
          const hint=counts.get(p.member)>1&&task?roundExcerpt37(task):''
          const state=p.status==='approval'?'待审批':p.receipt?.paused||p.receipt?.state==='paused'?'已暂停':label
          const meta=[progress&&progress!==state&&state,Number.isFinite(time)&&elapsed(time)].filter(Boolean).join(' · ')
          return h('div',{key:id,className:'at78-member'},
            h('button',{type:'button',className:'at78-person at86-run','data-at78-run':p.run,'data-at86-run':p.run,
              'aria-expanded':open,'aria-label':[name,hint,progress||state,open?'收起分工记录':'展开分工记录'].filter(Boolean).join(' · '),
              onClick:toggle},
              face(actor||{name},23),h('strong',null,name),
              span('at78-label',hint&&span('at78-task',hint),roundExcerpt37(progress||state)),
              !open&&pending.has(p.run)&&h('span',{className:'at86-delivery','data-at86-result':pending.get(p.run)},'查看交付'),
              meta&&h('small',null,meta),glyph(open?'down':'chev')),
            open&&h('div',{className:'at58-events','data-at78-trail':p.run},
              ...rows,!rows.length&&box('at9-subtle',task||'暂无分工记录'),
              (workflow||projects.length+history.length>1)&&h('button',{type:'button',className:'at9-link at78-flow',
                onClick:()=>focus(null,p)},glyph('branch'),'在任务进度中查看')))
        }
        return h(React.Fragment,null,
          steps.length>0&&h('div',{className:'at78-meter','data-direct':!workflow,'aria-label':workflow?'计划步骤':'委派进度',role:'group'},
            ...steps.map((step,i)=>h('button',{key:step.key,type:'button',className:'at78-stage','data-tone':step.tone,
              'data-track':!workflow,'aria-current':step.current?'step':undefined,'aria-label':step.title+' · '+step.label,
              title:step.title+' · '+step.label,onClick:()=>show(step)},
              span('at78-point',step.tone==='done'?glyph('check'):i+1),
              span('at78-long',Array.from(step.title).length>14?Array.from(step.title).slice(0,13).join('')+'…':step.title),
              !workflow&&span('at78-short',['委派','接单','执行','汇总'][i])))),
          (projects.length>0||history.length>0)&&box('at78-workers',...projects.map(person),
            history.length>0&&box('at78-history',span('at9-subtle','历史分工'),...history.map(person))),
          note&&h('button',{type:'button',className:'at9-link at78-note',onClick:()=>locate43(sid,data,note.key)},
            h('strong',null,'第 '+round.extras62.length+' 次补充',receipt&&' · '+receipt),
            span('at78-label',roundExcerpt37(noteText||'')),glyph('chev')),
          ...projects.filter(p=>p.execution?.monitor&&p.execution.task!==null)
            .map(p=>h(RunAlert80,{sid,data,p,key:p.run})),
          box('at78-footer',
            h('button',{type:'button',onClick:inspect,className:'at9-link at78-details'},
              glyph('branch'),workflow?(workflow.draft.length?'查看并确认计划':'查看全部计划'):'查看详情'),
            !workflow&&round.prompt.issueCode&&topics79(sid,data).some(t=>t.key===anchor)&&
              h(Append62,{sid,data,item:round.prompt}),
            h(WorkControls,{sid,data,anchor,inline:true,key:anchor})),
          error&&box('at9-error at78-notice',error),
          !workflow&&h(DeliveryClose80,{sid,data,round}))
      }
      // Planned actions keep their own execution IDs. Never put these turns
      // into mergedRows58, which hides duplicate ordinary acknowledgements.
      function PlanCard78({sid,data,round,display,workflow:w,rows,trails}){
        const {anchor}=round
        const current=new Set(w.tasks.filter(t=>!t.supersededBy).map(t=>t.run).filter(Boolean))
        const projects=round.projects.filter(p=>current.has(p.run)&&p.workflow===w.id)
        const problem=w.tasks.some(t=>!t.supersededBy&&workflowState(t)[0]==='error')
        const status=projects.some(p=>p.status==='approval')?'等待你的审批':w.held||(w.draft.length?'计划待确认':problem?'需要处理':
          w.focus?.ready&&!w.focus.accepted?'待验收':w.state==='done'?'已完成':
          '执行中')
        const index=teamRounds37(data)
        const finals=round.answers58?.filter(m=>m.replyTo===anchor&&!m.deleted&&index.owners.get(m.key)===round)||[]
        return h('div',{className:'at9 at9-message at18-feed at58-turn notranslate','data-at43c-anchor':anchor,
          'aria-label':'本次分步计划'},
          h('div',{className:'at78-card at86-card','data-active':status!=='已完成'},
            box('at78-head',h('strong',null,roundExcerpt37(w.goal||round.prompt.text||'分步计划')),
              span('at9-role',status)),
            h(TaskBody78,{sid,data,round,projects,workflow:w,finals,trails,display})),
          ...projects.filter(runIssue86)
            .map(p=>h('button',{type:'button',key:p.run,className:'at9-link at86-issue','data-at86-issue':p.run,onClick:()=>openRun(sid,p)},
              (p.name||'成员')+' · '+runIssue86(p))),
          ...rows)
      }
      function GroupFeed({sid,data,anchor,direct,question}){
        const display=useDisplay43(sid,data)
        const index=display&&teamRounds37(data),round=index?.rounds.get(anchor)
        const merged=round?.dispatch58
        const folded=!merged&&collapsed43(round,display)
        const feed=index?.feeds.get(anchor)
        const items=index?feed?.items??[]:data.group.filter(m=>m.anchor===anchor)
        const projects=index?feed?.projects??[]:data.projects.filter(p=>p.anchor===anchor||!p.anchor&&p.run===direct)
        const workflow=anchor.startsWith('u:')?
          (index?index.plans.get(anchor):data.workflows?.find(w=>w.anchor===anchor)):undefined
        const planCard=workflow&&round&&!round.prompt.deleted&&data.bindingId&&
          (workflow.tasks?.length||workflow.draft?.length)&&index.owners.get(anchor)===round
        if(round?.prompt.followup&&!round.prompt.deleted&&!items.length&&!workflow)
          return h(Followup62,{sid,data,index,item:round.prompt})
        if(!items.length&&!workflow&&!merged)return null
        // Build each member's transcript from the same ordered rows as the
        // standalone feed. A retry and a concurrent job can have the same actor.
        const rows=[],trails=merged||planCard?new Map():null
        const record=(p,row)=>{
          if(!trails||!p){rows.push(row);return}
          if(index.runs.get(p.run)!==p)return
          if(!trails.has(p.run))trails.set(p.run,[])
          trails.get(p.run).push(row)
        }
        if(!merged&&data.reviewRows&&projects.length)rows.push(h(ExecutionSummary59,{key:'summary59',sid,data,anchor,projects}))
        if(round?.complete&&!round.prompt.deleted&&!merged&&!planCard){
          const toggle=()=>{
            display.folds.set(anchor,!folded)
            change43(sid,data,{reveal:null})
          }
          rows.push(h('div',{key:'round',className:'at43c-round'},
            h('button',{type:'button',className:'at9-link at43c-fold','aria-expanded':!folded,
              onClick:toggle},(folded?'展开':'收起')+'分工记录 · '+round.projects.length+' 项分工')))
        }
        if(workflow&&!planCard)rows.push(h('button',{key:'workflow',type:'button',className:'at9-link',
          onClick:()=>openPanel(sid,{workflow:workflow.id})},(workflow.draft.length?'查看并确认计划':'查看任务依赖')+' · '+workflow.goal.slice(0,56)))
        const inspect=p=>btn(p.status==='approval'?'处理审批':'管理任务',()=>openRun(sid,p),'at9-link at18-execution')
        const original=p=>btn('查看原会话 ↗',()=>viewRun(sid,p),'at9-link at37-original')
        const trace=p=>p.execution?.monitor&&h(WorkerLog,{key:p.run,sid,data,p,chat:true,
          hasAlert:(merged||planCard&&p.workflow===workflow.id&&workflow.tasks.some(t=>t.run===p.run))&&
            !p.receipt?.nextRun&&!p.execution.leaderReview?.nextRun&&!['stopped','replaced'].includes(p.receipt?.state)&&
            !(p.status==='approval'&&p.execution.monitor.level==='warning')})
        const menu=item=>h(GroupMenu,{sid,data,item,key:item.key})
        const files=m=>m.media?.length>0&&box('at26-file',m.media.map(f=>f.name).join(' · '))
        const by=id=>data.members.find(a=>a.id===id)
        const actor=p=>({...by(p.member),name:p.name||by(p.member)?.name||'原成员',isLeader:p.isLeader??by(p.member)?.isLeader})
        const faceButton=a=>h('button',{type:'button',className:'at9-face',disabled:!a?.enabled,title:'@'+a.name,
          onClick:()=>{try{mention(sid,data.team,a)}catch{openPanel(sid)}}},face(a,36))
        const say=(key,who,body,footer,item,time,kind)=>h('div',{key,className:'at9-speech at18-line '+kind,'data-group-message':item?.key},
          faceButton(who),box('at9-body',box('at9-byline',
            h('strong',null,who.name),span('at9-role',dutyOf(who)),h('time',{title:format(time)},tick(time)),
            span('at9-fill'),item&&menu(item)),body,footer))
        // A plan has a single visible question. Index receipts by run, never by
        // speaker or parent, so parallel work, handoffs and retries stay separate.
        const runs=new Map(projects.map(p=>[p.run,p]))
        const replies=new Map(),progress=new Map(),inputs=new Map()
        for(const m of items){
          if(m.kind==='reply')replies.set(m.key,m)
          if(m.kind==='progress'&&!m.deleted)progress.set(m.run,m)
          if(m.kind==='user'&&!inputs.has(m.run))inputs.set(m.run,m)
        }
        const acknowledged=new Set(),completed=new Set()
        const timeline=[...items]
        for(const p of projects){
          const r=p.receipt
          if(!Number.isFinite(r?.acceptedAt)||!r.accepted)continue
          const reply=replies.get('m:'+r.replySeq)
          const done=p.status==='done'&&r.state==='done'&&reply?.run===p.run&&reply.agent===p.member&&!reply.deleted&&
            (!reply.thread||reply.thread===p.thread)&&(reply.text?.trim()||reply.media?.length)
          if(done)completed.add(reply.key)
          const active=p.status==='running'&&r.state==='accepted'
          if((p.isLeader??(p.member===data.leader||by(p.member)?.isLeader))||!trails&&!done&&!active)continue
          const input=inputs.get(p.plan&&!r.previousRun?p.plan.slice(2):p.run)
          if(!input||input.deleted)continue
          if(done||active)acknowledged.add(p.run)
          timeline.push({kind:'accepted',run:p.run,time:r.acceptedAt,key:'accepted:'+p.run})
        }
        // Equal timestamps are common on local branches. Place a receipt after
        // the assignment and before its reply, without changing the host log.
        const rank=m=>m.kind==='user'?0:m.kind==='accepted'?1:2
        timeline.sort((a,b)=>a.time-b.time||rank(a)-rank(b))
        const status=p=>{
          const r=p.receipt,who=actor(p)
          if(completed.has('m:'+r?.replySeq)&&replies.get('m:'+r.replySeq)?.run===p.run)return
          if(acknowledged.has(p.run))return
          const pending=['running','queued','recovering'].includes(p.status)
          const label=p.status==='done'?'待核对':r?.label||(p.status==='running'?'等待接单':statusName(p.status))
          const reason=['blocked','failed','interrupted','cancelled','rejected'].includes(p.status)?r?.detail:null
          record(p,h('div',{key:'state:'+p.run,className:'at18-progress'},
            pending&&span('at18-check',runBars()),span('',(p.stage?'第 '+p.stage+' 步 · ':'')+who.name+' · '+label),
            reason&&reason!==label&&reason!==p.execution?.monitor?.detail&&span('at9-subtle',reason),inspect(p),
            p.sessionId&&p.execution?.monitor?.level==='danger'&&original(p),trace(p)))
        }
        for(const m of timeline){
          const p=runs.get(m.run)
          if(!p||m.thread&&m.thread!==p.thread)continue
          const collapse=!planCard&&folded&&(m.kind==='accepted'||index.owners.get(m.key)===round&&!m.mine&&m.kind!=='intervention')
          if(collapse&&(m.kind==='accepted'||m.kind==='user'||m.kind==='progress'))continue
          if(m.deleted){
            record(p,h('div',{key:m.key,className:'at9-subtle at18-removed','data-group-message':m.key},'此消息已移除'))
            continue
          }
          const who={...by(m.agent),name:m.name,isLeader:m.isLeader??by(m.agent)?.isLeader}
          const dest=actor(p)
          if(m.kind==='accepted'){
            const running=p.status==='running'
            const latest=running&&!progress.has(p.run)&&p.progress?.at(-1)?.text
            // A receipt is synthetic. It can open its run, never edit or
            // delete the original assignment on behalf of the member.
            const receipt=display&&{...m,thread:p.thread,agent:p.member,name:dest.name,anchor}
            record(p,say(m.key,dest,box('at37-receipt',trails&&!running?'已收到委派并接单。':'收到委派，正在执行。',running&&inspect(p)),
              h(React.Fragment,null,latest&&box('at9-subtle at37-progress',latest),running&&trace(p)),receipt,m.time,'at37-accepted'))
          }else if(m.kind==='progress'){
            if(merged||planCard||display?.only===anchor||display?.reveal===m.key||!display&&p.status==='running'&&progress.get(p.run)===m)
              record(p,h('div',{key:m.key,className:'at18-progress at43c-progress','data-group-message':m.key},
                span('at9-subtle',who.name+' · '+tick(m.time)),span('at37-progress',m.text),menu(m)))
          }else if(m.kind==='intervention'){
            const note=m.noteId&&p.receipt?.supplements?.find(n=>n.id===m.noteId)
            rows.push(h('div',{key:m.key,className:'at18-progress','data-group-message':m.key},
              span('','补充给 '+dest.name+' · '+(note?noteStatus[note.status]+' · ':'')+m.text),inspect(p),menu(m)))
          }else if(m.mine){
            const source=index?.messages.get(m.sourceKey)
            rows.push(h('div',{key:m.key,className:'at9-question at18-own','data-group-message':m.key},menu(m),
              span('at9-prompt',!(p.plan&&!p.receipt?.previousRun)&&h('b',null,'@'+dest.name+' '),
                question&&!m.edited&&!p.receipt?.previousRun?question(m.text,true):m.text,files(m),
                source&&!source.deleted&&btn('定位引用消息',()=>locate43(sid,data,source.key),'at9-link at43c-ref'))))
          }else if(m.kind==='user'){
            // Keep the real target and attachments outside the untrusted body.
            // Suppress remote images (including references) only for display;
            // copying, quoting and dispatch continue to use the original text.
            const body=MarkdownText&&MarkdownDelegateProvider&&m.text?
              box('at18-markdown',h(MarkdownDelegateProvider,null,h(MarkdownText,{
                text:m.text.replaceAll('![','!\u200b['),labels:markdownLabels
              }))):m.text
            record(p,say(m.key,who,box('at18-order',btn('@'+dest.name,()=>viewRun(sid,p),'at18-tag'),body,files(m)),
              null,m,m.time,'at18-request'))
          }else if(m.kind==='reply'){
            const answer=box('at9-answer',MarkdownText?h(MarkdownText,{text:m.text,labels:markdownLabels}):span('at9-plain',m.text))
            const done=completed.has(m.key),leader=m.isLeader??(m.agent===data.leader||who.isLeader)
            if(collapse&&round.summary&&!leader&&p.kind==='group'&&m.agent===p.member&&!m.media?.length)continue
            const body=leader?answer:box('at37-delivery',
              box('at37-receipt',done&&'已执行完毕。',original(p),
                round&&!round.prompt.deleted&&btn('定位原问题',()=>locate43(sid,data,round.prompt.key),'at9-link at43c-ref')),
              trails?answer:h('details',{className:'at37-result',key:display?.reveal===m.key?'reveal':'default',
                open:display?.reveal===m.key||undefined},h('summary',null,done?'查看结果':'查看回复'),answer),
              done&&trace(p))
            record(leader?null:p,say(m.key,who,body,h(React.Fragment,null,h(DeliveryFiles,{sid,data,item:m}),
              leader&&box('at9-links',original(p))),m,m.time,'at18-result'))
          }
          if(m.kind==='user'){
            if(p.plan&&!p.receipt?.previousRun){
              for(const peer of projects)if(peer.plan===p.plan&&!peer.receipt?.previousRun)status(peer)
            }else status(p)
          }
        }
        if(planCard)return h(PlanCard78,{sid,data,round,display,workflow,rows,trails})
        if(merged)return h(Delegation58,{sid,data,round,display,rows,trails})
        return h(TeamRound37,{sid,data,anchor,direct},h('div',{className:'at9 at9-message at18-feed notranslate',
          'aria-label':'群内协作','data-at43c-anchor':round?.anchor},...rows))
      }
      // Only render the server's public event labels and summaries. Keep the
      // log attached to its run, even when this member is working in parallel.
      function WorkerLog({sid,data,p,chat=false,locate,actions,initialOpen=false,manageTime=false,hasAlert=false}){
        const [open,toggle]=useState(initialOpen)
        const m=p.execution?.monitor
        if(!m||p.execution.task===null)return null
        const text=v=>typeof v==='string'?v.trim():''
        const level=v=>['warning','danger','recovered'].includes(v)?v:'info'
        const tone=level(m.level),inCard=hasAlert&&(tone==='warning'||tone==='danger')
        const alert=!inCard&&(tone==='warning'||tone==='danger')
        const resuming=tone==='info'&&p.status==='running'&&p.receipt?.resumes>0&&p.receipt.label==='自动续跑中'
        const title=resuming?p.receipt.label:text(m.title),detail=text(m.detail),advice=text(m.advice),last=text(m.lastSuccess)
        const clock=t=>Number.isFinite(t)&&t>0?new Date(t).toLocaleTimeString('zh-CN',{hour12:false}):''
        const events=open&&Array.isArray(m.events)?m.events.filter(x=>text(x?.label)).reverse():[]
        const content=h('div',{className:'at55-log','data-level':tone,'data-log-run':p.run},
          box(actions&&!alert?'at55-head at66-actions':'at55-head',
            !alert&&actions,
            (alert||resuming)&&title&&h('strong',{role:chat&&alert?'status':undefined},title),
            h('button',{type:'button',className:'at9-link at55-toggle','aria-expanded':open,
              'aria-label':(open?'收起':'展开')+'执行日志 · '+(p.name||'成员'),onClick:()=>toggle(!open)},
              open?'收起日志':'执行日志',glyph(open?'down':'chev')),
            locate&&alert&&btn('定位原问题',locate,'at9-link at55-locate')),
          (open||chat&&alert)&&detail&&detail!==title&&box('at55-detail',detail),
          (open||chat&&!inCard&&tone==='danger')&&last&&!m.checkpoint&&box('at55-success','最后成功 · '+last),
          m.checkpoint&&(open||!inCard&&(resuming||chat&&alert))&&workerCheckpoint(m),
          (open||chat&&alert)&&advice&&advice!==detail&&box('at55-advice',advice),
          !inCard&&m.extension&&deadlineAction(sid,data,p,open||alert||manageTime),
          open&&h(React.Fragment,null,
            box('at55-times',
              Number.isInteger(m.attempt)&&m.attempt>0&&span('','第 '+m.attempt+' 次尝试'),
              clock(m.startedAt)&&span('','开始 '+clock(m.startedAt)),
              clock(m.lastProgressAt)&&span('','最近进展 '+clock(m.lastProgressAt)),
              !deadlineTarget(sid,data,p)&&clock(m.deadlineAt)&&span('','本次截止 '+clock(m.deadlineAt))),
            events.length>0?h('div',{className:'at55-history',role:'list','aria-label':'执行事件，最近在前',tabIndex:0},
              ...events.map((event,i)=>h('div',{className:'at55-event',role:'listitem',
                'data-level':level(event.level),key:events.length-i},
                h('time',{title:event.at?format(event.at):undefined},clock(event.at)||'—'),
                box('',h('b',null,Number.isInteger(event.attempt)&&event.attempt>0&&m.attempt>1?'第 '+event.attempt+' 次 · ':'',text(event.label)),
                  text(event.detail)&&box('at55-note',text(event.detail))))),
              m.truncated&&box('at55-note','更早的事件已省略。')):
              box('at55-note','暂无可核对的执行事件。')))
        return actions&&alert?box('at65-warning',box('at66-actions',actions),content):content
      }
      function workerCheckpoint(m){
        const {phase,completedTools,remaining,lastSuccessAt,verified}=m.checkpoint
        const when=t=>Number.isFinite(t)&&t>0?format(t):''
        return h('div',{className:'at84-checkpoint','aria-label':'执行检查点'},
          box('at55-times',h('b',null,'执行检查点'),
            phase&&phase!==m.detail&&span('',phase),
            Number.isSafeInteger(completedTools)&&span('','工具成功 '+completedTools+' 次'),
            Number.isSafeInteger(remaining)&&span('','续跑额度剩余 '+remaining+' 次')),
          m.lastSuccess&&box('','最后成功 · '+m.lastSuccess+(when(lastSuccessAt)?' · '+when(lastSuccessAt):'')),
          verified&&box('','上次核对 · '+when(verified.at)+' · '+verified.reason+' · 该轮 '+verified.steps+' 步，'+verified.reads+' 次只读操作'))
      }
      // A run can serve several requests. Only the current server-issued
      // request may be extended, even if a different request has the same run.
      function deadlineTarget(sid,data,p){
        const target=p?.execution?.monitor?.extension
        if(!target||!data?.canPost||data.sessionId!==sid||data.kind!=='team'||data.active===false||
          data.denied||data.pending||data.archived||!data.bindingId||target.session!==sid||
          target.team!==data.team||target.bindingId!==data.bindingId||target.run!==p.run||
          !target.request||!Number.isSafeInteger(target.revision)||target.revision<0||
          p.receipt?.request&&p.receipt.request!==target.request||p.status!=='running'||p.receipt?.nextRun||p.execution.task===null)return
        return target
      }
      function deadlineAction(sid,data,p,visible=true){
        const target=deadlineTarget(sid,data,p)
        return target&&h(DeadlineControl,{key:target.request,sid,data,p,visible})
      }
      // Logs, the task bar and alerts share the same in-flight action.
      const deadlineUpdates=new Map()
      function DeadlineControl({sid,data,p,visible=true}){
        const target=deadlineTarget(sid,data,p)
        const key=JSON.stringify([sid,data.team,data.bindingId,p.run,target?.request])
        const [,redraw]=useState(0),owner=useRef(null)
        const update=deadlineUpdates.get(key),state=update?.owner===owner?update:null
        useEffect(()=>{
          const receive=e=>{if(e.detail===key)redraw(n=>n+1)}
          changes.addEventListener('deadlineUpdate',receive)
          return ()=>changes.removeEventListener('deadlineUpdate',receive)
        },[key])
        useEffect(()=>{
          if(!visible||!target||state?.deadlineAt)return
          const timer=setInterval(()=>redraw(n=>n+1),1000)
          return ()=>clearInterval(timer)
        },[key,visible,state?.deadlineAt])
        if(!target||!visible&&!state)return null
        const publish=value=>{
          value.owner=owner
          deadlineUpdates.set(key,value)
          fire('deadlineUpdate',key)
          if(!value.pending)setTimeout(()=>{
            if(deadlineUpdates.get(key)!==value)return
            deadlineUpdates.delete(key);fire('deadlineUpdate',key)
          },10000)
        }
        const clock=t=>stamp(t)===stamp(Date.now())?new Date(t).toLocaleTimeString('zh-CN',{hour12:false}):format(t)
        const success=(minutes,at)=>'已延长 '+minutes+' 分钟 · 新截止时间 '+clock(at)
        const locked=s=>!!s?.pending||s?.previous===target.revision
        const extend=async minutes=>{
          if(locked(deadlineUpdates.get(key)))return
          const live=latest(sid),row=live?.projects?.find(item=>item.run===p.run)
          const current=deadlineTarget(sid,live,row)
          if(!current||current.bindingId!==target.bindingId||current.team!==target.team||
            current.request!==target.request||current.revision!==target.revision){
            publish({error:'当前请求已变化，请核对最新截止时间。'})
            return refresh(sid,true)
          }
          publish({pending:minutes})
          try{
            const result=await api('groupExtendDeadline',{...target,minutes})
            if(!Number.isSafeInteger(result?.deadlineAt)||result.deadlineAt<=0||result.minutes!==minutes||
              result.revision!==target.revision+1)throw Error('未能确认延期结果，请刷新后核对截止时间。')
            publish({previous:target.revision,minutes,deadlineAt:result.deadlineAt})
            // The warning card may disappear as soon as the clock is renewed.
            if(right?.mounted.getSnapshot()===sid)try{deliveryMenus?.notify?.(p.name+' · '+success(minutes,result.deadlineAt),true)}catch{}
          }catch(e){publish({error:e.message||'无法延长本次请求，请核对执行状态。'})}
          finally{await refresh(sid,true)}
        }
        const at=update?.deadlineAt||p.execution.monitor.deadlineAt,left=at-Date.now()
        const title='仅延长当前分工的本次请求，适用于单步、无进展和总时限。团队与成员配置保持不变，上游请求和模型服务仍可能独立超时。'
        return h('div',{className:'at-deadline',role:'group',title,'aria-label':'延长本次请求 · '+p.name,'data-extend-run':p.run},
          visible&&h('strong',{className:'at-deadline-time'},glyph('clock'),'延长本次请求'),
          state?.deadlineAt?h('span',{role:'status'},success(state.minutes,at)):
            visible&&Number.isFinite(at)&&span('','本次截止 '+clock(at)+(left>0?' · 剩余 '+elapsed(Math.ceil(left/1000)*1000):'')),
          visible&&box('at-deadline-options',...[15,30,60].map(minutes=>h('button',{key:minutes,type:'button',className:'at9-action',title,
            'data-extend-minutes':minutes,disabled:locked(update),onClick:()=>extend(minutes)},
            update?.pending===minutes?'延长中…':'+'+minutes+' 分钟'))),
          state?.error&&h('div',{className:'at9-error',role:'alert'},state.error))
      }
      // Only the current owner can initiate a replacement. Keep the verification
      // choice tied to the receipt that was inspected, including across refresh.
      function RunAlert80({sid,data,p}){
        const [check,setCheck]=useState(null),[busy,lock]=useState(false),[error,report]=useState('')
        const m=p.execution?.monitor,r=p.receipt
        if(!m||p.execution.task===null||r?.nextRun||p.execution?.leaderReview?.nextRun||['replaced','stopped'].includes(r?.state)||
          !['warning','danger'].includes(m.level)||m.level==='warning'&&p.status==='approval')return null
        const match=check&&check.version===r?.version&&check.run===p.run
        const verify=async()=>{
          if(!match||busy)return
          lock(true);report('')
          try{
            const live=latest(sid),job=live?.projects?.find(x=>x.run===p.run)
            if(!live?.canPost||live.team!==data.team||live.bindingId!==data.bindingId||job?.thread!==p.thread||
              !job?.receipt?.mayVerify||job.receipt.version!==check.version)throw Error('分工已有变化，请重新核对。')
            await api('groupControl',{session:sid,bindingId:data.bindingId,team:data.team,thread:p.thread,run:p.run,member:p.member,
              version:check.version,op:'verify',confirmed:true})
            setCheck(null);await refresh(sid,true)
          }catch(e){report(e.message||'无法启动核对，请刷新分工状态。')}
          finally{lock(false)}
        }
        const recent=Number.isFinite(m.lastProgressAt)&&m.lastProgressAt>0?format(m.lastProgressAt):null
        const warning=m.level==='warning'
        return h('section',{className:'at80-alert','data-check-run':p.run,'aria-label':p.name+' 执行提醒'},
          box('at80-row',glyph('clock'),h('b',null,p.name+' · '+(m.title||'执行提醒')),
            m.autoExtensions>0&&span('','已自动加时 '+m.autoExtensions+' 次'),m.manualMinutes>0&&span('','已手动加时 '+m.manualMinutes+' 分钟')),
          m.detail&&box('',m.detail),
          recent&&box('','最近进展 '+recent+(!m.checkpoint&&m.lastSuccess?' · '+m.lastSuccess:'')),
          m.checkpoint&&workerCheckpoint(m),
          !warning&&m.advice&&box('',m.advice),
          warning&&deadlineAction(sid,data,p),
          box('at80-row',
            btn(match?'收起核对':m.checkResults||r?.mayVerify?'核对修改':'查看执行日志',()=>setCheck(match?null:{run:p.run,version:r?.version}),'at9-link'),
            p.sessionId&&btn('查看成员会话',()=>viewRun(sid,p),'at9-link')),
          match&&box('at80-inspect',
            ...[...(m.events||[])].slice(-6).reverse().map((e,i)=>h('div',{key:i},(e.at?tick(e.at)+' · ':'')+e.label+(e.detail?' · '+e.detail:''))),
            r?.mayVerify&&data.canPost&&box('at80-confirm',
              '原成员只读核对本次交付目录的文件快照（最多 12 MB），不重试写入或执行命令。外部操作请另行核实。',
              btn(busy?'正在提交…':'保留修改，启动只读核对',verify,'at9-link',busy)),
            error&&h('div',{className:'at9-error',role:'alert'},error)))
      }
      function DeliveryClose80({sid,data,round}){
        const [draft,setDraft]=useState(null),[error,report]=useState(''),[busy,lock]=useState(false)
        const ack=round.prompt.delivery80
        if(!ack||!data.canPost||data.active===false||data.denied||data.archived)return null
        const options=round.projects.filter(p=>p.receipt?.actions?.includes('rework')&&!p.receipt.nextRun&&!p.execution?.leaderReview?.nextRun)
        const selected=options.find(p=>p.run===draft?.run)
        const run=async(op)=>{
          if(busy)return
          lock(true);report('')
          try{
            const live=latest(sid)
            const proof=live?.group?.find(m=>m.key===round.anchor&&!m.deleted)?.delivery80
            if(!live?.canPost||live.team!==data.team||live.bindingId!==data.bindingId||!proof||
              proof.revision!==ack.revision||proof.version!==ack.version)throw Error('交付已变化，请重新核对。')
            const scope={session:sid,team:data.team,bindingId:data.bindingId,op,confirmed:true}
            if(op==='rework'){
              if(!selected||ack.closed&&!ack.automatic||draft.version!==selected.receipt.version||draft.proof!==ack.version||!draft.text.trim())
                throw Error('请重新选择最新交付并填写修改意见。')
              await api('groupControl',{...scope,run:selected.run,thread:selected.thread,member:selected.member,version:draft.version,text:draft.text.trim()})
            }else await api('confirmDelivery',{...scope,anchor:round.anchor,version:ack.version,revision:ack.revision})
            setDraft(null);await refresh(sid,true)
          }catch(e){report(e.message||'请核对最新交付后重试。')}
          finally{lock(false)}
        }
        const choose=p=>setDraft({run:p.run,version:p.receipt.version,proof:ack.version,text:draft?.text||''})
        return box('at80-close',box('at80-row',
          ack.automatic?h('strong',null,'已自动结束'):ack.closed?h('strong',null,'已确认归档'):h('strong',null,'待你验收'),
          ack.closed?btn('重新打开',()=>run('reopen'),'at9-link',busy):
            !draft&&btn('确认并归档',()=>run('close'),'at9-link',busy),
          (!ack.closed||ack.automatic)&&!draft&&options.length>0&&btn('提出修改',()=>choose(options[0]),'at9-link',busy)),
          draft&&(!ack.closed||ack.automatic)&&box('at80-feedback',
            h('select',{'aria-label':'选择修改的交付',value:draft.run,disabled:busy,onChange:e=>choose(options.find(p=>p.run===e.target.value))},
              ...options.map((p,i)=>h('option',{key:p.run,value:p.run},(i+1)+' · '+p.name+' · '+(p.execution?.task||p.title||'本次交付').slice(0,48)))),
            h('textarea',{'aria-label':'修改意见',placeholder:'指出需要补充或调整的地方…',rows:3,maxLength:4000,value:draft.text,disabled:busy,onChange:e=>setDraft({...draft,text:e.target.value})}),
            box('at9-subtle','只返工所选分工，保留旧交付。请先核对已执行的操作，避免重复修改。'),
            box('at80-row',btn('确认交原成员修订',()=>run('rework'),'at9-link',busy||!selected||!draft.text.trim()),btn('取消',()=>setDraft(null),'at9-link',busy))),
          error&&h('div',{className:'at9-error',role:'alert'},error))
      }
      function NativeGroupActions({sid,messageId,mine}){
        const [group,enable]=useState(false),[row,setRow]=useState(null),slot=useRef(null)
        const {data}=useRoom(group===sid?sid:null)
        useEffect(()=>{
          let live=true
          read(sid).then(identity=>{if(live&&identity?.kind==='team'&&identity.canPost)enable(sid)}).catch(()=>{})
          return ()=>{live=false}
        },[sid])
        useStyles(group===sid)
        onLayout(()=>{
          if(group!==sid||!slot.current)return
          const container=slot.current.closest('[data-chat-flow-kind]')
          if(!container||container.closest('[data-conversation-content]')?.dataset.conversationSession!==sid)return
          setRow(container)
          // An action slot may mount before the host has committed the turn.
          const st=streamFor(sid)
          if(mine)st.warm=Date.now()+30000
          else if(st.warm>Date.now())st.warm=Math.min(st.warm,Date.now()+5000)
          const timer=setTimeout(()=>refresh(sid,true),125)
          return ()=>clearTimeout(timer)
        },[sid,group,messageId])
        const key=(mine?'u:':'a:')+messageId
        const item=data?.group?.find(m=>m.key===key)
        const ready=group===sid&&row?.isConnected&&row.closest('[data-conversation-content]')?.dataset.conversationSession===sid&&!!item&&data.sessionId===sid
        onLayout(()=>{
          if(!ready||mine||!item.formerLeader||!row.dataset.chatTurn)return
          const sender={id:item.agent,name:item.name,isLeader:true,avatar:data.members.find(a=>a.id===item.agent)?.avatar}
          const steps=[...row.closest('[data-conversation-content]').querySelectorAll('[data-chat-flow-kind="assistant-step"]')]
            .filter(step=>step.dataset.chatTurn===row.dataset.chatTurn&&step.dataset.chatGroupPart!=='reasoning')
          for(const step of steps){
            pastLeaders.set(step,sender)
            step.dispatchEvent(new Event('at-leader',{bubbles:true}))
          }
          return ()=>{for(const step of steps)if(pastLeaders.get(step)===sender){
            pastLeaders.delete(step)
            step.dispatchEvent(new Event('at-leader',{bubbles:true}))
          }}
        },[row,ready,mine,item?.formerLeader,item?.agent,item?.name])
        onLayout(()=>{
          if(!ready||!item.deleted&&!item.edited)return
          let target=row
          if(!mine){
            const turn=row.dataset.chatTurn
            target=[...row.closest('[data-conversation-content]')?.querySelectorAll('[data-chat-flow-kind="assistant-step"]')||[]]
              .filter(e=>e.dataset.chatTurn===turn&&e.dataset.chatGroupPart!=='reasoning').at(-1)
          }
          if(!target)return
          target.setAttribute('data-at18-hidden','')
          return ()=>target.removeAttribute('data-at18-hidden')
        },[row,key,ready,item?.version])
        if(group!==sid)return null
        const origin=ready&&scope43(sid,data)&&teamRounds37(data).owners.get(key)?.prompt
        return h('span',{ref:slot,className:'at9 at18-native','data-group-message':key},
          !mine&&origin&&!origin.deleted&&!item.deleted&&!item.replyTo&&h('button',{type:'button',className:'at9-link at43c-ref',
            title:roundExcerpt37(origin.text),onClick:()=>locate43(sid,data,origin.key)},'定位原问题'),
          ready&&!item.edited&&!item.deleted&&h(GroupMenu,{sid,data,item,native:true}),
          ready&&createPortal(h(React.Fragment,null,
            item.deleted?box('at9 at9-subtle at18-removed','此消息已移除'):
              item.edited&&box('at9 at9-question at18-own',h(GroupMenu,{sid,data,item,native:true}),span('at9-prompt',item.text)),
            mine&&!item.deleted&&data.requirementReviews?.filter(r=>r.anchor===key).map(review=>
              h(RequirementCard,{key:review.id,sid,data,review})),
            mine&&origin===item&&!item.deleted&&!item.edited&&
              (item.intent||item.scheduler||item.leaderPlan||item.leaderTasks||!!teamRounds37(data).rounds.get(key)?.context93)&&
              h(TaskContract93,{key:JSON.stringify([sid,data.team,data.bindingId,key]),sid,data,item}),
            mine?h(GroupFeed,{sid,data,anchor:key}):h(TeamRound37,{sid,data,item,row},
              h(DeliveryFiles,{sid,data,item,row}),
              data.reviewRows&&!item.deleted&&item.originKey&&box('at9',h(ExecutionSummary59,{sid,data,anchor:item.originKey,answer:key})))),row))
      }
      for(const [role,mine] of [['user',true],['assistant',false]]){
        const name='conversation.chat.'+role+'-actions'
        hostSlot(ctx,role,{name,id:'dsh-group-'+role,order:25,inject:sid=>({sid,mine})},NativeGroupActions)
      }
      // A Markdown workspace image is displayed through DSH's file route.
      // Copy the visible pixels only, without re-opening a path from prose.
      function renderedFileImage(img){
        if(!img.complete||!img.naturalWidth||!img.getClientRects().length)return
        const src=img.currentSrc||img.src
        let url
        try{url=new URL(src)}catch{return}
        if(url.protocol!==location.protocol||url.host!==location.host||!url.pathname.endsWith('/api/file')||
          !/\.(png|jpe?g|webp|gif)$/i.test(url.searchParams.get('path')||''))return
        return async signal=>{
          const check=()=>{
            if(signal.aborted||!img.isConnected||(img.currentSrc||img.src)!==src)throw Error('图片已变更')
          }
          check()
          const canvas=document.createElement('canvas')
          if(img.naturalWidth*img.naturalHeight>24000000)throw Error('图片尺寸过大，请单独打开')
          canvas.width=img.naturalWidth;canvas.height=img.naturalHeight
          canvas.getContext('2d').drawImage(img,0,0)
          const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
          check()
          if(!png)throw Error('图片转换失败')
          return png
        }
      }
      function messagePictures(sid,data,item,native=[],button){
        const source=ref=>async signal=>readChatImage(await ctx.uiConversation.imageUrl(sid,ref),signal)
        const images=native.map(source)
        const tail=button?.closest?.('[data-chat-flow-kind="turn-tail"]')
        if(tail&&!images.length&&!item?.deleted&&!item?.edited){
          const host=tail.closest('[data-conversation-content]')
          const nodes=ctx.uiConversation.binding(sid)?.target?.('chat')?.getSnapshot()?.nodes
          const seq=nodes?.get(tail.dataset.chatNodeKey)?.data.closing?.finalNode?.seq
          if(seq!=null&&host?.dataset.conversationSession===sid){
            for(const step of host.querySelectorAll('[data-chat-flow-kind="assistant-step"]:not([data-chat-group-part="reasoning"])')){
              if(step.dataset.chatTurn!==tail.dataset.chatTurn||nodes.get(step.dataset.chatNodeKey)?.data.finalNode?.seq!==seq)continue
              for(const img of step.querySelectorAll('img')){
                const load=renderedFileImage(img)
                if(load)images.push(load)
              }
            }
          }
        }
        if(!item||item.deleted)return images
        const files=[...(!native.length&&item.kind!=='reply'?(item.media||[]).map(f=>edition46(item,f)).filter(Boolean):[]),
          ...(deliveryEntries(item)||[])].filter(raster)
        for(const f of files)images.push(async signal=>{
          const {raw}=await fetchDelivery({sid,team:data.team,bindingId:data.bindingId},f,signal)
          return new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:f.mediaType})
        })
        return images
      }
      function nativeCopy(button){
        const bar=button.closest('[data-clock]'),row=bar?.closest('[data-chat-node-key]')
        const sid=row?.closest('[data-conversation-content]')?.dataset.conversationSession
        if(!sid||bar.querySelector('button')!==button||!ctx.sessions.binding(sid)||
          !/^(?:复制|已复制|copy|copied)$/i.test(button.getAttribute('aria-label')))return
        const chat=ctx.uiConversation.binding(sid)?.target?.('chat')
        const key=row.dataset.chatNodeKey,node=chat?.getSnapshot()?.nodes?.get(key)
        if(!node||node.kind!==row.dataset.chatFlowKind)return
        const mine=node.kind==='user'||node.kind==='steering'
        if(!mine&&node.kind!=='turn-tail')return
        const closing=node.data.closing,id=mine?node.data.messageId:closing?.finalNode?.messageId
        const blocks=mine?node.data.content:closing?.blocks
        if(!Array.isArray(blocks))return
        const data=latest(sid)
        const item=id&&data?.sessionId===sid?data.group?.find(m=>m.key===(mine?'u:':'a:')+id):null
        if(item?.deleted||item?.edited)return
        const refs=[],texts=[]
        for(const block of blocks){
          const type=mine?block?.type:block?.kind
          if(type==='text')texts.push(block.text)
          if(type==='image'&&block.attachment)refs.push(block.attachment)
        }
        const images=messagePictures(sid,data,item,refs,button)
        if(!images.length)return
        const valid=()=>row.isConnected&&row.dataset.chatNodeKey===key&&
          row.closest('[data-conversation-content]')?.dataset.conversationSession===sid&&
          (!item||currentMessage(sid,data,item))
        return {parts:chatCopyParts(texts.join(''),images),valid}
      }
      function currentMessage(sid,data,item){
        const live=latest(sid)
        return !disposed&&live?.sessionId===sid&&live.bindingId===data.bindingId&&live.team===data.team&&
          live.group?.some(m=>m.key===item.key&&!m.deleted&&m.version===item.version)
      }
      function selectedPictures(){
        const selection=document.getSelection()
        if(!selection||selection.isCollapsed||selection.rangeCount!==1)return
        const range=selection.getRangeAt(0),root=range.commonAncestorContainer
        const el=root.nodeType===1?root:root.parentElement
        if(!el?.closest('[data-conversation-content]')||el.isContentEditable)return
        const parts=[],urls=[]
        const textOf=fragment=>{
          const copy=fragment.cloneContents()
          for(const n of copy.querySelectorAll('.ati-fallback,[hidden],script,style'))n.remove()
          for(const br of copy.querySelectorAll('br'))br.replaceWith('\n')
          return copy.textContent
        }
        const cursor=range.cloneRange()
        for(const img of el.querySelectorAll('[data-message-attachments] img,.ati-rendered img,[data-chat-group-part="response"] img')){
          if(!range.intersectsNode(img)||!img.getClientRects().length||img.closest('.at-native-sender,.at9-avatar'))continue
          const url=img.currentSrc||img.src
          const load=/^blob:|^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(url)?
            signal=>readChatImage(url,signal):renderedFileImage(img)
          if(!load)continue
          const before=cursor.cloneRange()
          before.setEndBefore(img)
          parts.push(textOf(before),load)
          urls.push([img,url])
          cursor.setStartAfter(img)
        }
        if(!urls.length)return
        parts.push(textOf(cursor))
        return {parts,valid:()=>urls.every(([img,url])=>img.isConnected&&(img.currentSrc||img.src)===url)}
      }
      ctx.effect(()=>{
        if(typeof document==='undefined'||!document.addEventListener)return
        let active,notice,timer
        const notify=(text,failed)=>{
          if(disposed)return
          if(deliveryMenus?.notify)return deliveryMenus.notify(text,!failed)
          notice?.remove();clearTimeout(timer)
          notice=document.createElement('div')
          notice.setAttribute('role',failed?'alert':'status')
          notice.style.cssText='position:fixed;bottom:88px;left:50%;transform:translateX(-50%);padding:8px 14px;background:#202827;color:white;border-radius:10px;z-index:2147483646;font-size:14px;pointer-events:none'
          notice.textContent=text;document.body.append(notice)
          timer=setTimeout(()=>notice.remove(),2500)
        }
        const handle=event=>{
          if(event.defaultPrevented)return
          const button=event.type==='click'&&event.target?.closest?.('button[aria-label]')
          const msg=event.type==='copy'?selectedPictures():button&&nativeCopy(button)
          if(!msg)return
          event.preventDefault();event.stopImmediatePropagation()
          active?.abort()
          const task=active=new AbortController()
          copyChatParts(msg.parts,task.signal,msg.valid).then(count=>{
            if(!task.signal.aborted)notify('已复制消息，含 '+count+' 张图片')
          },()=>{if(!task.signal.aborted)notify('未能复制图片，请检查图片加载状态和剪贴板权限。',true)})
        }
        document.addEventListener('click',handle,true)
        document.addEventListener('copy',handle,true)
        document.addEventListener('paste',pasteChatImages,true)
        return ()=>{
          active?.abort();notice?.remove();clearTimeout(timer)
          document.removeEventListener('click',handle,true)
          document.removeEventListener('copy',handle,true)
          document.removeEventListener('paste',pasteChatImages,true)
        }
      },'teams.messageClipboard')
      ctx.effect(()=>{
        if(typeof window==='undefined'||!window.location)return
        const locate=async()=>{
          if(!window.location.hash.startsWith('#team-message='))return
          try{
            const [sid,key]=JSON.parse(decodeURIComponent(window.location.hash.slice(14)))
            if(typeof sid!=='string'||typeof key!=='string'||key.length>180||sid.length>128)return
            const data=await api('sessionInfo',{session:sid})
            if(!data.group?.some(m=>m.key===key&&!m.deleted)||data.sessionId!==sid)return
            await navigate(sid,{message:key})
            if(right?.mounted.getSnapshot()===sid)openPanel(sid,{message:key})
          }catch{}
        }
        window.addEventListener('hashchange',locate)
        const timer=setTimeout(locate,600)
        return ()=>{clearTimeout(timer);window.removeEventListener('hashchange',locate)}
      },'teams.groupLinks')
      function MentionCard({sid,node,renderFactorySlot}){
        useStyles()
        const outcome=node.outcome,receipt=parseObject(outcome?.text),args=parseObject(node.args)
        const view=useRoom(outcome?.kind==='success'?sid:null)
        const data=view.data,record=commandRecord(sid,data,receipt)
        const {project:p,member,user,reply,notice}=record||{}
        const question=(text,valid)=>{
          const pics=valid&&outcome?.kind==='success'&&receipt?.pictures
          if(!Array.isArray(pics)||!pics.length||!renderFactorySlot)return text
          const used=new Set(),parts=[]
          const draw=(ref,index)=>{
            used.add(index)
            return h('span',{key:'pic'+index,className:'ati-rendered'},
              renderFactorySlot('conversation.images.content',{
                images:[{attachment:ref}],align:'end',
                loadImage:attachment=>ctx.uiConversation.imageUrl(sid,attachment)
              }))
          }
          let start=0,mark
          while((mark=findPicture(text,start))){
            const i=mark.data.index-1
            parts.push(text.slice(start,mark.start),!used.has(i)&&pics[i]?draw(pics[i],i):text.slice(mark.start,mark.end))
            start=mark.end
          }
          parts.push(text.slice(start))
          pics.forEach((ref,i)=>{if(!used.has(i))parts.push(draw(ref,i))})
          return parts
        }
        const [issue,report]=useState('')
        // The leader's real DSH user turn and answer already render in this chat.
        if(outcome?.kind==='success'&&receipt?.mainSession===sid)return null
        // A tester mention reserves a proposal, not a parallel member job.
        // Keep the command prompt and bind only its own acceptance progress,
        // including after reloading or starting another acceptance later.
        if(outcome?.kind==='success'&&receipt?.qaAnchor&&receipt.qaId){
          if(node.commandId&&receipt.qaAnchor!=='c:'+node.commandId)return null
          const valid=data?.sessionId===sid&&receipt.team===data.team&&(!args?.target||args.target===receipt.target)
          const progress=valid&&qaProgressFor(data,receipt.qaAnchor)
          const pending=valid&&(data.qaDiscovery?.anchor===receipt.qaAnchor||data.qaDiscovery?.id===receipt.qaId)
          const label=receipt.name||'测试工程师'
          const submitted=valid&&!pending&&(progress?.submitted||!progress)
          return h('article',{className:'at9 at9-message at-qa-request notranslate',lang:'zh-CN',translate:'no','aria-label':'验收请求 '+label},
            box('at9-question',span('at9-prompt',args?.text?h(React.Fragment,null,h('b',null,'@'+label+' '),args.text):
              node.args?.trim()||'@'+label)),
            submitted&&h(QaSubmission,{key:JSON.stringify([sid,data.bindingId,receipt.qaAnchor,receipt.target,progress?.id]),
              sid,data,receipt,original:args?.text,progress}),
            progress?h(QaProgressCard,{sid,data,progress}):
            pending?box('at9-row',span('at9-fill','等待确认验收范围与资料'),
              btn('选择验收资料',()=>changes.dispatchEvent(new CustomEvent('qa-open',{detail:sid})),'at9-action')):
            view.error?box('at9-error',view.error):!submitted&&box('at9-subtle',data?'此请求暂无进度记录，可在「测试与验收」查看历史报告。':'正在核对验收进度…'),
            progress&&progress.id===data.qaDraft?.id&&h(QaReviewSlot,{sid,id:progress.id}))
        }
        // The intervention already appears under the selected member's work.
        if(args?.op==='supplement'){
          if(outcome?.kind==='success'&&receipt?.noteId)return null
          return box('at9-subtle',outcome?.kind==='error'?outcome.text:'正在核对补充附件…')
        }
        if(args?.thread||receipt?.task){
          // A supplementary message is an acknowledgement, not a synthetic
          // reply. Only display a personal answer after a separate new run.
          const t=data?.currentTask,valid=!!(data?.kind==='task'&&data.sessionId===sid&&receipt?.team===data.team&&
            receipt.thread===t?.thread&&args?.thread===t.thread&&receipt.run&&receipt.requestId&&receipt.requestId===args.requestId&&
            receipt.target===args.target&&receipt.task?.bindingId===data.bindingId)
          const actor=valid&&data.members.find(a=>a.id===receipt.target)
          const rows=valid?(data.detail?.messages||[]).filter(m=>m.run===receipt.run&&(!m.thread||m.thread===receipt.thread)):[]
          const letter=receipt?.mailId&&rows.find(m=>m.kind==='user'&&m.mailId===receipt.mailId&&(!m.toId||m.toId===receipt.target))
          const result=valid&&args.run!==receipt.run&&rows.findLast(m=>m.kind==='reply'&&m.agentId===receipt.target)
          const label=actor?.name||args?.targetName||'成员'
          return h('article',{className:'at9 at9-message at10-ack notranslate',lang:'zh-CN',translate:'no','aria-label':'任务点名 '+label},
            args?.text&&box('at9-question',span('at9-prompt',h('b',null,'@'+label+' '),question(args.text,valid))),
            outcome?.kind==='error'||view.error?box('at9-error',outcome?.kind==='error'?outcome.text:view.error):
            !outcome||!data?box('at9-subtle','正在核对任务…'):
            !valid?box('at9-subtle','未找到与本次点名对应的任务记录。',btn('刷新',()=>refresh(sid,true),'at9-link')):
            box('at9-speech',actor&&face(actor,32),box('at9-body',
              box('at9-byline',h('strong',null,label),actor&&span('at9-role',dutyOf(actor)),
                span('at9-state',letter?.delivery||receipt.delivery||'已提交'),h('time',null,tick(node.time))),
              letter?.deliveryReason&&box('at9-subtle',letter.deliveryReason),
              result?.text&&box('at9-answer',MarkdownText?h(MarkdownText,{text:result.text,labels:markdownLabels}):span('at9-plain',result.text)),
              btn('查看本任务',()=>openPanel(sid,{thread:t.thread}),'at9-link'))))
        }
        const name=reply?.name||p?.name||receipt?.name||args?.targetName
        const who={...member,name:name||'团队成员',isLeader:reply?.isLeader??member?.isLeader}
        const prompt=user?.text||args?.text||(typeof node.args==='string'&&!args?node.args.trim():'')
        const error=outcome?.kind==='error'?outcome.text||'派发失败。':
          outcome&&!receipt?'无法核对这条点名记录。':view.error
        const pending=!outcome||(!error&&!data)
        const running=p&&currentRun(p.status)&&p.status!=='approval'
        const failure=p&&['interrupted','blocked','rejected','failed'].includes(p.status)
        const pick=()=>{
          try{mention(sid,data.team,member);report('')}catch(e){report(e.message)}
        }
        if(record&&data.group?.some(m=>m.run===p.run)&&!error)
          return h(GroupFeed,{sid,data,anchor:'r:'+p.run,direct:p.run,question})
        return h('article',{className:'at9 at9-message notranslate',lang:'zh-CN',translate:'no','aria-label':name?'点名 '+name:'团队点名'},
          prompt&&box('at9-question',
            span('at9-prompt',name&&h('b',null,'@'+name+' '),question(prompt,!!record),
              user?.attachment&&!receipt?.pictures?.length&&span('at9-file',glyph('image'),user.attachment),
              user?.file&&span('at9-file',glyph('clip'),user.file))),
          box('at9-speech',
            member?.enabled&&data?.canPost?
              h('button',{type:'button',className:'at9-face',title:'继续点名 '+name,onClick:pick},face(who,36)):face(who,36),
            box('at9-body',
              box('at9-byline',h('strong',null,who.name),member&&span('at9-role',dutyOf(who)),
                p&&span('at9-state '+p.status,running&&runBars(),statusName(p.status)),
                h('time',{title:format(node.time)},tick(node.time))),
              error?box('at9-error',error):
              pending?box('at9-subtle',outcome?'正在读取任务…':'正在确认点名…'):
              !record?box('at9-subtle','此会话中没有匹配的任务记录。',btn('刷新',()=>refresh(sid,true),'at9-link')):
              box('at9-content',
                reply?.text&&box('at9-answer',MarkdownText?h(MarkdownText,{text:reply.text,labels:markdownLabels}):span('at9-plain',reply.text)),
                p.waiting&&box('at9-subtle',p.waiting.title||'请核对任务后审批。'),
                failure&&box('at9-error',notice?.text||'任务未完成，请核对执行记录。'),
                !reply&&!p.waiting&&!failure&&box('at9-subtle',running?'正在处理你的要求…':'此任务没有可显示的文字回复。'),
                box('at9-links',
                  btn(p.waiting?'查看审批':'任务详情',()=>openPanel(sid,{thread:p.thread,run:p.run}),'at9-link'),
                  p.sessionId&&btn('原始会话',()=>ctx.uiWorkspace.openSession(p.sessionId),'at9-link'),
                  h('span',null,reply?.model||member?.model))),
              issue&&box('at9-error',issue))))
      }
      hostSlot(ctx,'command',{
        name:'conversation.chat.commandview',key:mentionCommand,inject:sid=>({sid})
      },MentionCard)
      // Keep a single controller per conversation. DSH mounts the header and
      // composer independently and omits the header on a blank conversation.
      const {createPortal}=require('react-dom')
      const onLayout=React.useLayoutEffect||useEffect
      const seats=new Map()
      for(const [place,name] of [['bar','conversation.input.left'],['header','conversation.session.header.utilities']]){
        function Seat({sid}){
          const node=useRef(null)
          onLayout(()=>{
            if(!node.current)return
            const el=node.current
            const set=value=>{
              const next={...seats.get(sid),[place]:value}
              if(next.bar||next.header)seats.set(sid,next)
              else seats.delete(sid)
              fire('teamSeats',{sid})
            }
            set(el)
            return ()=>{if(seats.get(sid)?.[place]===el)set(null)}
          },[sid])
          return h('span',{ref:node,style:{display:'contents'},'data-team-seat':place})
        }
        hostSlot(ctx,place,{
          name,id:'local-agent-teams',order:-10,inject:sid=>({sid})
        },Seat)
      }
      function useSeats(sid){
        const [,redraw]=useState(0)
        onLayout(()=>{
          const sync=e=>{if(e.detail.sid===sid)redraw(n=>n+1)}
          changes.addEventListener('teamSeats',sync)
          if(seats.has(sid))redraw(n=>n+1)
          return ()=>changes.removeEventListener('teamSeats',sync)
        },[sid])
        return seats.get(sid)||{}
      }
      const toolIcon=kind=>h('svg',{width:17,height:17,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
        strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
        h('path',{d:kind==='mention'?'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm0-4v5a3 3 0 0 0 6 0v-1A10 10 0 1 0 18 20':
          kind==='follow'?'M8 4h9a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H9l-6 3V8a4 4 0 0 1 4-4h1m0 7h8m-4-4v8':
          'M16 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-6M8 12l4 4 9-12'}))
      function MemberPicker({anchor,people,selected,pick,close,multi}){
        const list=useRef(null)
        const [mode,change]=useState('parallel')
        onLayout(()=>{
          const node=list.current,trigger=anchor.current
          if(!node||!trigger)return
          const doc=trigger.ownerDocument,win=doc.defaultView
          const card=trigger.closest('[data-composer-card]')||trigger
          const place=()=>{
            const r=trigger.getBoundingClientRect(),bounds=card.getBoundingClientRect()
            // Keep the draft readable while selecting a recipient.
            const up=bounds.top>=Math.min(265,people.length*54+52)||bounds.top>win.innerHeight-bounds.bottom
            const room=up?bounds.top:win.innerHeight-bounds.bottom
            Object.assign(node.style,{
              maxHeight:Math.max(60,Math.min(room-16,350))+'px',
              left:Math.max(10,Math.min(r.left-6,win.innerWidth-node.offsetWidth-10))+'px',
              top:up?'auto':(bounds.bottom+7)+'px',bottom:up?(win.innerHeight-bounds.top+7)+'px':'auto'
            })
          }
          const dismiss=e=>{if(!node.contains(e.target)&&!trigger.contains(e.target))close(false)}
          place()
          const current=node.querySelector('[aria-checked="true"]')||node.querySelector('.at-person')
          current?.focus({preventScroll:true})
          if(current)node.scrollTop=Math.max(0,current.offsetTop-node.clientHeight+current.offsetHeight)
          const observer=new ResizeObserver(place)
          observer.observe(card)
          win.addEventListener('resize',place)
          doc.addEventListener('scroll',place,true)
          doc.addEventListener('pointerdown',dismiss,true)
          doc.addEventListener('focusin',dismiss,true)
          return ()=>{
            observer.disconnect()
            win.removeEventListener('resize',place)
            doc.removeEventListener('scroll',place,true)
            doc.removeEventListener('pointerdown',dismiss,true)
            doc.removeEventListener('focusin',dismiss,true)
          }
        },[people.length])
        const keyboard=e=>{
          if(e.key==='Escape'||e.key==='Tab'){
            e.stopPropagation()
            if(e.key==='Escape')e.preventDefault()
            close(true)
            return
          }
          if(['Enter',' '].includes(e.key)){e.stopPropagation();return}
          if(!['ArrowDown','ArrowUp','End','Home'].includes(e.key))return
          e.preventDefault();e.stopPropagation()
          const items=[...list.current.querySelectorAll('button')]
          const i=items.indexOf(e.target)
          const next=e.key==='Home'?0:e.key==='End'?items.length-1:(i+(e.key==='ArrowUp'?-1:1)+items.length)%items.length
          items[next]?.focus()
        }
        return h('div',{className:'at9 at-people notranslate',ref:list,role:'menu','aria-label':'选择团队成员',onKeyDown:keyboard},
          box('at-people-title',span('at9-fill','团队成员'),span('','共 '+people.length+' 人')),
          multi&&box('at26-guide',
            box('at26-choices',...Object.entries({parallel:'并行',relay:'接力',replace:'更换'}).map(([id,label])=>
              h('button',{type:'button',key:id,'aria-pressed':mode===id,onClick:()=>change(id)},label))),
            {parallel:'两人一起做，或分别填写要求。',relay:'等上一组完成后，再交给下一位。',replace:'只更换首位收件人，保留草稿。'}[mode]),
          ...people.map(a=>h('button',{type:'button',key:a.id,className:'at-person',role:'menuitemradio',
            'aria-checked':a.id===selected,'aria-label':a.name,onClick:()=>pick(a,multi?mode:'replace')},
            face(a,32),
            span('at9-fill',h('b',{className:'at9-ell'},a.name),
              h('small',{className:'at9-ell'},[dutyOf(a),a.model].filter(Boolean).join(' · '))),
            a.id===selected?span('at-selected','已选'):a.state&&span('at9-state '+a.state,statusName(a.state)))))
      }
      function workRow(p,m){
        const removed=m?.deleted||p.execution?.task===null
        const task=removed?'原要求已移除':m?.edited?m.text:p.todo||m?.text||p.execution?.task||'原要求不可用'
        const status=p.execution?.label||p.receipt.label||statusName(p.status)
        const available=!removed&&p.receipt.version&&p.receipt.actions?.includes('supplement')
        return {p,task,status,available}
      }
      function replacementMembers(data,p){
        const assigned=new Set(p.plan?data.projects.filter(x=>x.plan===p.plan&&!x.receipt?.nextRun).map(x=>x.member):[])
        return data.members.filter(a=>a.enabled&&a.id!==p.member&&!a.isLeader&&a.id!==data.leader&&!assigned.has(a.id))
      }
      // The choice lives in the native command chip, not in the changing
      // order of the session feed. Replacing that single editor node keeps
      // typed text, references, undo history and the host's submit controls.
      function MemberWork({sid,data,input,member}){
        const [,run,version]=input.claim.name.split(':')
        const messages=new Map((data.group||[]).filter(m=>m.kind==='user'&&m.run).map(m=>[m.run,m]))
        const rows=data.projects.filter(p=>p.member===member.id&&p.receipt&&p.run&&p.thread)
          .map(p=>workRow(p,messages.get(p.run))).reverse()
        const active=rows.filter(r=>r.available),past=rows.filter(r=>!r.available)
        const selected=rows.find(r=>r.p.run===run),expired=!!run&&(!selected?.available||selected.p.receipt.version!==version)
        const [expanded,show]=useState(null)
        const list=expanded??(!run&&active.length>0)
        const staleHint=run==='expired'?'草稿已恢复，请重新选择要补充的任务。':
          selected&&!selected.available?'所选任务已结束或暂时无法补充，请重新选择。':'任务状态已更新，请核对后重新选择。'
        const [issue,report]=useState('')
        const bind=row=>{
          const field=facade(sid),state=field?.state.getSnapshot()
          if(!field||state!==input||state.phase!=='claimed'||field.editor?.isComposing?.())
            return report('草稿已变更，请再选一次。')
          if(row&&(!validTopicMedia79(state)||state.occurrences?.some(o=>!isPicture(o))||state.quotes?.length||field.draftSnapshot?.quotes?.length))
            return report('请检查附件是否有效，移除其他引用后再补充。')
          const next=row?supplementClaim(sid,data,member,row.p):claim(sid,data.team,member)
          if((row||run)&&!field.beginCommand(next,{start:0,end:1,draftRev:state.draftRev}))
            return report('未能切换任务，请核对输入内容后重试。')
          show(false);report('');field.focus()
        }
        const order=row=>{
          const {p,status,task,available}=row
          const label=[p.node&&'步骤 '+p.node,p.stage&&'第 '+p.stage+' 步',p.created&&format(p.created),'#'+p.run.slice(0,8)].filter(Boolean).join(' · ')
          return h('div',{key:p.run,className:'at42-order','data-work-run':p.run},
            h('button',{type:'button',className:'at9-taskTitle',title:task,disabled:!available,
              'aria-pressed':p.run===run&&!expired,onClick:()=>bind(row)},
              span('at9-row',span('at9-state '+p.status,status),span('at9-subtle at9-ell',label)),
              span('at9-plain',task)),
            btn(p.receipt.actions?.includes('rework')?'查看与返工':'查看任务',()=>openRun(sid,p),'at9-link'))
        }
        return h('div',{className:'at42-work',role:'group','aria-label':member.name+' 的任务选择'},
          box('at9-row',h('strong',{className:'at9-ell'},'@'+member.name),
            h('button',{type:'button',className:'at9-action','aria-pressed':!!run,'aria-expanded':list,disabled:!rows.length,
              onClick:()=>{report('');show(!list)}},'继续原任务',active.length?' · '+active.length:'',list?' ▴':' ▾'),
            h('button',{type:'button',className:'at9-action','aria-pressed':!run,onClick:()=>bind(null)},
              member.isLeader?'直接发给负责人':'另开一单'),
            !run&&span('at9-subtle',list&&active.length?'点选下方任务后再补充。':member.isLeader?'发到当前会话。':'发送会新建分工。')),
          run&&selected&&box('at42-target',h('b',null,'已选'),span('at9-ell at9-fill',selected.task),
            span('at9-state '+selected.p.status,selected.status),btn('查看任务',()=>openRun(sid,selected.p),'at9-link')),
          run&&!expired&&box('at9-subtle','仅补充所选分工。附件交给该成员，文字和文件名保留在团队记录中。最多 8 张图片（合计 6 MB）和 1 个文件（6 MB）。'),
          (issue||expired)&&h('div',{className:'at9-error',role:'alert'},issue||staleHint,' 不会自动改投。'),
          list&&box('at42-list',...active.map(order),
            past.length>0&&h('details',{open:!active.length||undefined},h('summary',null,'已结束或暂不可补充 · '+past.length),...past.map(order)),
            !rows.length&&box('at9-subtle','暂无可补充的任务。')))
      }
      const priorities43b={high:'高',normal:'普通',low:'低'}
      const ongoing43b=p=>p.run&&p.thread&&p.member&&p.receipt?.version&&!p.receipt.nextRun&&
        (currentRun(p.status)||p.status==='queued')
      const same43b=(p,t)=>p.run===t.run&&p.thread===t.thread&&p.member===t.member
      // Use the same room snapshot and receipt as the side pane. The full
      // identity stays on each button even when a priority change moves it.
      function TaskBar({sid,data,input,useAccess}){
        const allowed=useAccess?.('session/prompt')
        const [expanded,expand]=useState(false),[selected,select]=useState(null)
        const [form,edit]=useState(null),[issue,report]=useState(''),[busy,working]=useState(false)
        const lock=useRef(false),mounted=useRef(false)
        onLayout(()=>{mounted.current=!!allowed;return ()=>{mounted.current=false}},[allowed])
        const {team,bindingId}=data,origin=ctx.sessions.binding(sid)?.ctx
        const rank=p=>p.receipt.priority==='high'?0:p.receipt.priority==='low'?2:1
        const items=data.projects.filter(ongoing43b).sort((a,b)=>rank(a)-rank(b))
        // Keep only the explicitly selected branch during a stop and review.
        // A successful delivery, replacement or navigation closes the controls.
        const chosen=selected&&data.projects.find(p=>same43b(p,selected)&&p.receipt?.version&&!p.receipt.nextRun&&
          (ongoing43b(p)||['cancelled','interrupted','blocked'].includes(p.status)))
        useEffect(()=>{
          if(selected&&!chosen){select(null);edit(null);report('')}
          if(!items.length)expand(false)
        },[!!chosen,items.length])
        const valid=d=>allowed&&d?.sessionId===sid&&d.kind==='team'&&d.team===team&&d.bindingId===bindingId&&
          bindingId&&d.active&&!d.pending&&mayPost(d)
        if(!valid(data)||!items.length&&!chosen)return null
        const requests=new Map((data.group||[]).filter(m=>m.kind==='user'&&m.run).map(m=>[m.run,m]))
        const info=p=>workRow(p,requests.get(p.run))
        const bound=items.find(p=>input.claim?.name==='agentteams-'+p.member+':'+p.run+':'+p.receipt.version)
        const ticket=p=>({session:sid,team,bindingId,thread:p.thread,run:p.run,member:p.member,version:p.receipt.version})
        const stale='任务状态或会话已变更，请核对后重新选择。'
        const current=(t,op)=>{
          const live=latest(sid),binding=ctx.sessions.binding(sid),session=binding?.session?.getSnapshot()
          const p=valid(live)&&live.projects.find(p=>same43b(p,t))
          if(!mounted.current||!origin||binding?.ctx!==origin||session?.sessionId!==sid||session.removed||session.subagent||
            !p||p.receipt?.version!==t.version||op&&!p.receipt.actions?.includes(op)){
            report(stale);return
          }
          return p
        }
        const close=()=>{select(null);edit(null);report('')}
        const bind=t=>{
          const p=current(t,'supplement')
          if(!p)return
          const field=facade(sid),draft=field?.state.getSnapshot()
          const a=data.members.find(m=>m.id===p.member&&m.enabled)
          if(!a||!info(p).available)return report(stale)
          if(!field||draft!==input||field.editor?.isComposing?.())return report('草稿已变更，请再选一次。')
          const claimed=draft.phase==='claimed'&&draft.claim?.name==='agentteams-'+a.id
          if(!claimed&&(draft.phase!=='plain'||/^\s*[/@＠]/.test(draft.draft)))
            return report('请先处理当前命令或点名，再补充这项任务。')
          if(!validTopicMedia79(draft)||draft.occurrences?.some(o=>!isPicture(o))||draft.quotes?.length||field.draftSnapshot?.quotes?.length)
            return report('请检查附件是否有效，移除其他引用后再补充。')
          if(!field.beginCommand(supplementClaim(sid,data,a,p),{start:0,end:claimed?1:0,draftRev:draft.draftRev}))
            return report('未能选中任务，请核对草稿后重试。')
          close();expand(false);field.focus()
        }
        const submit=async values=>{
          if(lock.current)return
          const {op,target,priority}=values,p=current(values,op)
          if(!p)return
          if(op==='reassign'&&!replacementMembers(latest(sid),p).some(a=>a.id===target)||
            op==='priority'&&(!Object.hasOwn(priorities43b,priority)||priority===p.receipt.priority))return report(stale)
          lock.current=true;working(true);report('')
          try{
            const result=await api('groupControl',{...ticket(p),op,confirmed:true,
              ...(op==='reassign'?{target}:op==='priority'?{priority}:{})})
            if(op==='reassign'?result?.previousRun!==p.run||result.target!==target||!result.run||result.run===p.run:
              result?.thread!==p.thread||result.run!==p.run||op==='priority'&&(result.member!==p.member||result.priority!==priority))
              throw Error('操作未确认，请先核对任务进度。')
            if(mounted.current){
              edit(null)
              if(op==='reassign')close()
            }
          }catch(e){if(mounted.current)report(e.message||'操作未确认，请核对任务进度。')}
          finally{await refresh(sid,true);lock.current=false;if(mounted.current)working(false)}
        }
        const progress=t=>{const p=current(t);if(p)openRun(sid,p)}
        const original=(t,branch)=>{
          const p=current(t)
          if(!p||!branch||branch===sid||p.sessionId!==branch)return report(stale)
          viewRun(sid,p)
        }
        const row=p=>{
          const {task,status,available}=info(p),t=ticket(p),r=p.receipt
          const person=data.members.find(a=>a.id===p.member),name=p.name||person?.name||'原成员'
          const time=r.started!=null||p.execution?.elapsedMs!=null?elapsed(p.execution?.elapsedMs??r.elapsedMs):
            p.created&&ongoing43b(p)?'等待 '+elapsed(Math.max(0,Date.now()-p.created)):''
          const level=r.priority&&r.priority!=='normal'&&priorities43b[r.priority]
          const label=name+' · '+task+' · #'+p.run.slice(0,8)
          const warn=p!==chosen&&['warning','danger'].includes(p.execution?.monitor?.level)&&deadlineTarget(sid,data,p)
          const command=p===chosen?'收起操作':warn?'延长时间或管理任务':'管理任务'
          return h('div',{key:p.run,className:'at43b-row','data-at43b-run':p.run,'data-open':p===chosen},
            h('button',{type:'button',className:'at9-taskTitle',title:label,'aria-label':'查看进度 · '+label,
              onClick:()=>progress(t)},
              span('at43b-face',face(person||{name},21)),h('b',{className:'at9-ell'},name),
              span('at43b-task at9-ell at9-fill',task),
              level&&span('at43b-level',level,h('span',null,'优先级')),
              h('span',{className:'at9-state '+p.status,'data-state':r.state},status),
              span('at43b-time',time)),
            p===bound?span('at9-subtle','已选'):available&&person?.enabled&&h('button',{type:'button',className:'at9-link at43b-note',disabled:busy,
              title:'补充要求 · '+label,'aria-label':'补充要求 · '+label,onClick:()=>bind(t)},'补充'),
            h('button',{type:'button',className:warn?'at9-link at43b-more at43b-extend':'at9-icon at43b-more',disabled:busy,'aria-expanded':p===chosen,
              'aria-label':command+' · '+label,title:command,
              onClick:()=>{if(p===chosen)return close();if(current(t)){report('');edit(null);select(t)}}},
              warn&&'延时',glyph(p===chosen?'x':'more')))
        }
        const controls=p=>{
          const r=p.receipt,t=ticket(p),can=op=>r.actions?.includes(op),targets=replacementMembers(data,p),branch=p.sessionId
          const action=(op,label,fn)=>btn(label,fn,'at9-link at43b-'+op,busy)
          const ask=(op,extra)=>{report('');edit({...t,op,...extra})}
          const op=form?.op,outdated=op&&(!same43b(p,form)||form.version!==r.version||!can(op))
          const adjust=op==='priority',handoff=op==='reassign'
          const invalid=outdated||adjust&&form.priority===(r.priority||'normal')||handoff&&!targets.some(a=>a.id===form.target)
          const level=r.priority||'normal'
          return box('at43b-controls',
            box('at43b-actions',
              h('span',{className:'at43b-id',title:p.run},'#'+p.run.slice(0,8)),
              action('progress','查看进度',()=>progress(t)),
              branch&&branch!==sid&&action('original','原始会话',()=>original(t,branch)),
              !op&&can('pause')&&action('pause','暂停后续',()=>submit({...t,op:'pause'})),
              !op&&can('continue')&&action('continue','继续执行',()=>submit({...t,op:'continue'})),
              !op&&can('priority')&&action('priority','优先级 · '+priorities43b[level],()=>ask('priority',{priority:level})),
              !op&&targets.length>0&&(can('reassign')||can('stop'))&&action('reassign','改派',()=>
                can('reassign')?ask('reassign'):ask('stop',{handoff:true})),
              !op&&can('stop')&&action('stop','停止',()=>ask('stop'))),
            !op&&p.execution?.monitor&&h(WorkerLog,{key:p.run,sid,data,p,manageTime:true}),
            !op&&box('at9-subtle',p.execution?.progress||p.execution?.reason||r.detail,
              can('pause')&&' 暂停后，本次调用仍可完成。'),
            op&&box('at9-subtle',adjust?'调整待办顺序，优先处理等待中的回执和后续步骤，不会中断已发出的请求。没有待处理回执或后续步骤时，仅调整此列表。':
              handoff?(r.warning||'请先核对原会话和文件。')+' 确认改派会发起新请求并保留原分支。':
              (form.handoff?'改派前须先停止，等待原请求退出并核对结果后再选择接手人。':'停止此分支。')+'已执行的工具操作和文件修改将保留。'),
            outdated&&box('at9-error',stale),
            op&&box('at43b-actions',
              adjust&&opts(Object.entries(priorities43b),form.priority,priority=>edit({...form,priority}),'调整优先级'),
              handoff&&opts([['','选择接手人'],...targets.map(a=>[a.id,a.name+' · '+a.model])],form.target||'',
                target=>edit({...form,target}),'选择接手人'),
              action('cancel','取消',()=>{edit(null);report('')}),
              btn(adjust?'确认调整':handoff?'确认改派':'确认停止',()=>submit(form),'at9-primary at43b-apply',busy||invalid)))
        }
        const all=expanded&&!chosen
        const toggle=()=>{close();expand(!all)}
        return h('section',{className:'at43b','aria-label':'当前会话任务',onKeyDown:e=>{
          if(e.key==='Escape'&&!busy){e.preventDefault();e.stopPropagation();close();expand(false)}
        }},
          box('at43b-head',h('button',{type:'button',className:'at9-link at43b-toggle',disabled:busy,'aria-expanded':all,
            onClick:toggle},glyph(all?'down':'chev'),chosen&&!items.includes(chosen)?'任务核对':items.length+' 项任务'),
            !all&&row(chosen||bound||items[0]),
            all&&span('at9-subtle at9-fill','按优先级排列'),
            btn(all||!items.length?'团队面板':'查看全部',all||!items.length?()=>openPanel(sid):toggle,'at9-link at43b-all at40-manage',busy)),
          all&&box('at43b-list',...items.map(row)),chosen&&controls(chosen),
          issue&&h('div',{className:'at9-error',role:'alert'},issue,btn('关闭',()=>report(''),'at9-link')))
      }
      // A running DSH turn still accepts input. The native primary button
      // shows Stop over an empty draft, then follows the user's Enter setting.
      // Offer an explicit next-step send without changing that setting, taking
      // over the keyboard or keeping a second copy of the draft.
      function BusyTeamInput({sid,data,input,useAccess,running,hasBar}){
        const allowed=useAccess?.('session/prompt')
        if(!allowed)return null
        const plain=input.phase==='plain',draft=input.draft.trim()
        const claimed=input.phase==='claimed'&&input.claim?.name?.startsWith('agentteams-')
        const member=claimed&&data.members.find(a=>input.claim.name.split(':')[0]==='agentteams-'+a.id)
        if(!member&&(!plain||/^[/@＠]/.test(draft)))return null
        if(member&&(input.claim.name.includes(':')||!member.isLeader&&data.bindingId&&input.claim.token||
          data.projects.some(p=>p.member===member.id&&p.receipt?.version)))
          return h(MemberWork,{key:sid+':'+member.id,sid,data,input,member})
        const workers=data.projects.filter(p=>p.status==='running'&&p.receipt?.actions?.includes('supplement'))
        const single=workers.length===1?workers[0]:null
        const manage=!hasBar&&workers.length>0&&btn('管理任务',()=>single?openRun(sid,single):openPanel(sid),'at9-link at40-manage')
        // A background member can still be working after the leader's turn
        // closed. Without a bound task, normal input creates a new message.
        if(!running){
          if(hasBar||!workers.length)return null
          const names=[...new Set(workers.map(p=>p.name||data.members.find(a=>a.id===p.member)?.name).filter(Boolean))]
          const who=names.slice(0,2).join('、')+(names.length>2?' 等':'')
          const target=who?who+' 正在执行'+(single?'':' '+workers.length+' 项分工')+'。':workers.length+' 项分工正在执行。'
          const hint=member&&!member.isLeader?'已点名 '+member.name+'，发送会新建分工。':'直接发送给负责人，@ 成员会新建分工。'
          return h('div',{className:'at40-busy at41-background',role:'group','aria-label':'后台分工'},
            span('at9-subtle',target,hint,'也可点名后选择「继续原任务」。'),manage)
        }
        const empty=!draft&&!input.attachmentIds.length
        const act=()=>{
          const binding=ctx.sessions.binding(sid),live=binding?.session?.getSnapshot()
          if(!live?.running||live.sessionId!==sid||live.removed||live.subagent)return
          const field=facade(sid)
          // Refuse a stale click, including a second click during admission,
          // rather than submitting a replacement draft or clearing a chip.
          if(!plain||field?.state.getSnapshot()!==input||!field.canInsertReferences()||field.editor?.isComposing?.())return
          if(empty)return field.focus()
          if(input.attachmentIds.length){
            const files=ctx.conversation.resolveDraftAttachments(input.attachmentIds)
            const uploads=ctx.conversation.fileUploads.getSnapshot()
            if(files.length!==input.attachmentIds.length||files.some(a=>
              (a.kind==='file'||uploads[a.id]!==undefined)&&uploads[a.id]?.status!=='ready'))
              return field.notify('error','请等待附件上传完成，或重试上传失败的附件。')
          }
          field.submit('steer','click')
        }
        const hint=member&&!member.isLeader?'已点名 '+member.name+'，发送会新建分工。':
          !member&&empty?(input.queue.length?input.queue.length+' 条消息已排队，':'')+'可继续输入或 @ 成员。':
            '负责人会在下一步查看插话，当前工具会先执行完。'
        return h('div',{className:'at40-busy',role:'group','aria-label':'执行中补充'},
          span('at9-subtle',hint,!hasBar&&workers.length?' @ 成员后可选择「继续原任务」。':''),
          manage,
          plain&&h('button',{type:'button',className:'at9-action '+(empty?'at40-focus':'at40-steer'),
            onMouseDown:e=>e.preventDefault(),onClick:act},empty?'继续输入':'插话给负责人'))
      }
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
        if(!anchor)return change43(sid,data,{only:null,jump:null,reveal:null,flowNote:null,flowBack:null,flowPreview:null})
        const round=teamRounds37(data).rounds.get(anchor)
        if(!round||round.prompt.deleted)return
        locate43(sid,data,round.prompt.key,true,{filter:anchor})
      }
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
      function findMessage75(host,key,original=false){
        for(const slot of host.querySelectorAll('[data-group-message]')){
          if(original&&!slot.classList.contains('at18-native'))continue
          if(slot.dataset.groupMessage!==key||slot.closest('[data-conversation-content]')!==host||slot.classList.contains('at75-linked'))continue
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
          if(slot.closest('[data-conversation-content]')!==host||slot.classList.contains('at75-linked'))continue
          const rect=messageBox75(slot).getBoundingClientRect()
          if(rect.height&&rect.bottom>viewport.top&&rect.top<viewport.bottom){
            back.key=slot.dataset.groupMessage;back.top=rect.top-viewport.top
            break
          }
        }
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
      function locate43(sid,data,key,fromFlow=false,{filter,note,original=false}={}){
        const view=display43(sid,data),index=teamRounds37(data)
        const item=index.messages.get(key)||index.rounds.get(key)?.prompt
        if(!view||!item||item.deleted)return
        key=item.key
        const round=index.owners.get(key)
        if(view.flowHost){
          hoverFlowMessage(sid,data,view.hoverRun,false)
          const previous=view.flowPreview?.loading&&view.flowBack
          if(previous)restoreFold97(view,previous)
          const back=rememberFlow75(view,round?.anchor)
          view.flowBack=previous&&back?{...previous,anchor:back.anchor,fold:back.fold}:back
        }
        if(round&&(filter||key!==round.prompt.key&&!item.replyTo))view.folds.set(round.anchor,false)
        // Do not narrow the chat to an unloaded question. Apply the filter once
        // its own prompt has a real, measurable row.
        const only=filter&&!view.flowHost?filter:round?.anchor===view.only?view.only:null
        change43(sid,data,{only,reveal:key,flowNote:note,flowPreview:null,jump:{key,fromFlow,filter,note,original}})
      }
      function jump43(host,sid,data,jump){
        const {key}=jump
        let frame,timer,focus,attempt=0,requested=false,stopped=false
        const current=()=>!stopped&&host.isConnected&&host.dataset.conversationSession===sid&&display43(sid,data)?.jump===jump
        // A host event sequence is never a member's message sequence. Old
        // @commands may have no hostSeq. Read older pages only while advancing.
        let firstSeen,waiting=0,filtered=false
        const deadline=Date.now()+20000
        const loadPage=(live,item)=>{
          const binding=ctx.sessions.binding(sid),session=binding?.session
          if(!session||binding.sessionId!==sid||Date.now()>=deadline)return false
          const state=session.getSnapshot()
          if(state.openState!=='open'||!state.hasMore||state.removed)return false
          const seq=item.hostSeq??teamRounds37(live).messages.get(item.anchor)?.hostSeq
          const first=binding.eventSource?.getSnapshot()?.entries?.[0]?.event?.seq
          const known=Number.isSafeInteger(seq)&&seq>=0
          if(known&&first!=null&&seq>=first)return false
          if(state.loadingOlder&&waiting++<100){
            change43(sid,live,{flowPreview:{key,loading:true}})
            timer=setTimeout(find,120)
            return true
          }
          if(state.loadingOlder)return false
          const through=known&&typeof session.loadThrough==='function'
          if(!through&&(typeof session.loadOlder!=='function'||!Number.isSafeInteger(first)||firstSeen!=null&&first>=firstSeen))return false
          firstSeen=first
          requested=true
          const pending=through?session.loadThrough(seq):session.loadOlder()
          change43(sid,live,{flowPreview:{key,loading:true}})
          let resumed=false
          const resume=success=>{
            if(resumed||!current()||ctx.sessions.binding(sid)?.session!==session||!activeFlow75(sid,data))return
            resumed=true;clearTimeout(timer);attempt=0
            if(success&&!through)requested=false
            frame=requestAnimationFrame(find)
          }
          timer=setTimeout(()=>resume(false),Math.max(1,deadline-Date.now()))
          Promise.resolve(pending).then(()=>resume(true),()=>resume(false))
          return true
        }
        const fail=(live,flowPreview)=>{
          const back=display43(sid,live).flowBack
          if(back)restoreFold97(display43(sid,live),back)
          change43(sid,live,{flowPreview,...(back?{only:back.only,reveal:back.reveal}:{})})
        }
        const find=()=>{
          if(!current())return
          if(jump.back){
            const back=jump.back,port=flowPort75(host),el=back.key&&findMessage75(host,back.key)
            port.scrollTop=el?port.scrollTop+el.getBoundingClientRect().top-port.getBoundingClientRect().top-back.top:back.scroll
            return
          }
          const live=activeFlow75(sid,data)
          if(!live)return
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
            if(!requested&&attempt===1)try{if(loadPage(live,item))return}catch{/* A legacy host can still show the public record. */}
            if(++attempt<10){timer=setTimeout(find,55);return}
            // The host may have paged the message out of the scrollport.
            // Keep the inspected graph in place and show an explicit fallback.
            fail(live,{key})
            return
          }
          if(jump.filter&&!filtered){
            filtered=true
            change43(sid,live,{only:jump.filter})
            frame=requestAnimationFrame(find)
            return
          }
          if(display43(sid,live).flowPreview)change43(sid,live,{flowPreview:null})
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
      function excluded43(rows,index,only){
        const hidden=new Set(),turns=new Map()
        if(!index.rounds.has(only))return hidden
        for(const row of rows){
          const {chatFlowKind:kind,chatTurn:turn}=row.dataset
          const native=row.querySelector('.at18-native[data-group-message]')?.dataset.groupMessage
          const anchor=row.querySelector('[data-at43c-anchor]')?.dataset.at43cAnchor
          const owner=native?index.owners.get(native):index.rounds.get(anchor)
          if(owner&&owner.anchor!==only)hidden.add(row)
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
            if(entry.tail.anchor!==only)hidden.add(row)
          }
          entry.rows.push(row)
        }
        for(const {rows,owners,tail,end,unknown} of turns.values()){
          if(!tail||tail.anchor===only)continue
          const whole=!unknown&&owners.size===1
          for(let i=end-1;i>=0;i--){
            const row=rows[i],kind=row.dataset.chatFlowKind
            if(!whole&&['user','steering','turn-trigger'].includes(kind))break
            if(kind==='assistant-step'||whole&&['turn-process','tool-call','context'].includes(kind))hidden.add(row)
          }
        }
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
        const selector='[data-chat-flow-kind]',index=teamRounds37(data)
        let marked=new Set(),process=new Set(),merged=new Set()
        const mark=(prev,next,attr)=>{
          for(const el of prev)if(!next.has(el))el.removeAttribute(attr)
          for(const el of next)if(!prev.has(el))el.setAttribute(attr,'')
          return next
        }
        const sync=()=>{try{
          const rows=host.dataset.conversationSession!==sid?[]:Array.from(host.querySelectorAll(selector))
            .filter(row=>row.closest('[data-conversation-content]')===host)
          if(only)marked=mark(marked,excluded43(rows,index,only),'data-at43c-skip')
          merged=mark(merged,mergedRows58(rows,index,original),'data-at58-merged')
          process=mark(process,process43(rows,index,chat?.getSnapshot()?.nodes),'data-at43c-process')
        }catch{
          // On a host DOM change prefer a duplicate over a hidden message.
          parts.timeline=false
          reset()
        }}
        const relevant=el=>el.nodeType===1&&(el.matches(selector+', [data-group-message], [data-at43c-anchor]')||
          el.querySelector(selector+', [data-group-message], [data-at43c-anchor]'))
        const observer=new MutationObserver(events=>{
          if(events.some(e=>e.type==='attributes'||[...e.addedNodes,...e.removedNodes].some(relevant)))sync()
        })
        function reset(){
          observer.disconnect()
          mark(marked,new Set(),'data-at43c-skip')
          mark(process,new Set(),'data-at43c-process')
          mark(merged,new Set(),'data-at58-merged')
        }
        observer.observe(host,{subtree:true,childList:true,attributeFilter:['data-chat-flow-kind','data-chat-turn',
          'data-chat-node-key','data-chat-group-part','data-at43c-anchor','data-group-message','data-conversation-session']})
        sync()
        return reset
      }
      function AnswerMode55({sid,data}){
        const [pending,setPending]=useState(false),[issue,report]=useState('')
        const [ask,confirm]=useState(null),[notice,tell]=useState('')
        const metrics=data.mainContext
        async function compact(){
          if(pending||ask==null||ask!==metrics?.seq)return
          setPending(true);report('');tell('')
          try{
            const r=await api('groupCompactMain',{session:sid,team:data.team,bindingId:data.bindingId,
              leader:data.leader,confirmed:true,seq:ask})
            tell(r.count?'已整理 '+r.count+' 项历史。':'暂无需要整理的历史。')
            await refresh(sid,true)
          }catch(e){report(e.message||'未能整理主会话。')}
          finally{confirm(null);setPending(false)}
        }
        const value=data.answerMode
        if(!value)return null
        const choices=[['fast','快速','优先直接回答，减少不必要的检索与委派'],
          ['auto','智能','沿用当前负责人，按任务需要决定是否分工'],
          ['deep','深度','核实依赖、风险和证据后给出结论']]
        async function choose(mode){
          if(pending||mode===value.mode)return
          setPending(true);report('')
          try{
            await api('groupAnswerMode',{session:sid,team:data.team,bindingId:data.bindingId,leader:data.leader,mode})
            await refresh(sid,true)
          }catch(e){report(e.message||'未能切换回答模式。')}
          finally{setPending(false)}
        }
        return box('at55-answers',
          box('at43c-display',span('','回答模式'),
            h('div',{className:'at43c-modes',role:'group','aria-label':'负责人回答模式'},
              ...choices.map(([mode,label,title])=>h('button',{type:'button',key:mode,title,
                className:'at9-link',disabled:pending,'aria-pressed':value.mode===mode,onClick:()=>choose(mode)},label)))),
          box('at9-subtle',pending?(ask==null?'正在切换…':'正在整理历史…'):value.mode==='auto'?'仅影响当前会话。快速和深度会优先使用模型支持的相应推理档位。':
            (choices.find(x=>x[0]===value.mode)?.[2]||'')+'。'+(value.effort?'已选档位 '+value.effort+'，以当前模型菜单为准。':'沿用当前推理档位。')),
          metrics?.tokens>0&&box('at9-subtle','上次输入 '+metrics.tokens.toLocaleString()+' Token'+
            (metrics.capacity?' · 占窗口 '+Math.round(metrics.tokens/metrics.capacity*100)+'%':'')+
            (metrics.cache!=null?' · 缓存读取 '+Math.round(metrics.cache/metrics.tokens*100)+'%':'')),
          ask==null&&metrics?.seq!=null&&btn('整理主会话历史',()=>{confirm(metrics.seq);tell('');report('')},'at9-link',pending),
          ask!=null&&box('at9-subtle',ask!==metrics?.seq&&!pending?'会话已更新，请取消后重新确认。':
            '由 DSH 把部分旧消息整理为摘要，可能消耗模型用量并丢失细节。仅建议在长会话空闲时使用。',
            box('at9-links',btn('确认整理',compact,'at9-link',pending||ask!==metrics?.seq),
              btn('取消',()=>confirm(null),'at9-link',pending))),
          notice&&box('at9-subtle',notice),
          issue&&box('at9-error',issue))
      }
      // Only explicit references to prior work invite a choice. A shared
      // keyword, a similar task title or a new subject never selects a task.
      function ambiguous79(state){
        if(state?.phase!=='plain'||state.occurrences?.length||state.attachmentIds?.length)return false
        const text=state.draft.trim()
        if(!text||text.length>1970||text.includes('\n\n')||/(?:先别|暂不|停下|暂停|停止|取消|撤销|不要修|别修|等我确认)/u.test(text))return false
        return /^(?:请)?(?:你)?(?:刚才那|刚刚那|刚才的|刚才说的|上面那|前面那|前面说的|之前那|上述问题|这个问题|那个问题|这项任务|那项任务|再检查一下[。？?!！]?$|补充要求[：:]|追问[：:]|排查时|查的时候|排查的时候|排查重点|(?:等(?:你|他|她|成员)?|待)?(?:查到|查明|查清|排查完|查完|定位|找到|弄清|分析完).{0,14}(?:后|就)|(?:顺便|同时|再确认|还有).{0,32}(?:吗|是否|有没有|影响范围|受影响))/u.test(text)
      }
      // DSH routes both Enter and the native send button through this
      // per-session shell. Preserve its command, attachment and IME handling.
      // Several panes may share the same shell. Restore its own descriptor
      // only after the final view detaches, never displacing another plugin.
      const gates79=new WeakMap()
      function gate79(sid,field,notify,inspect){
        if(!field||typeof field.submit!=='function')return
        let gate=gates79.get(field)
        if(!gate){
          const original=Object.getOwnPropertyDescriptor(field,'submit'),submit=field.submit,views=new Set(),checks=new Set()
          const guarded=function(...args){
            const state=field.state.getSnapshot()
            if(!disposed&&views.size&&!args[2]&&ambiguous79(state)&&!field.editor?.isComposing?.()&&
              !field.draftSnapshot?.quotes?.length&&topics79(sid,latest(sid)).length>1){
              for(const show of views)show({rev:state.draftRev,args})
              return
            }
            const check=checks.values().next().value
            if(!disposed&&check&&state.phase==='plain'&&!args[2]&&!field.editor?.isComposing?.()&&
              (state.draft.trim()||state.attachmentIds?.length||field.draftSnapshot?.quotes?.length))
              return check(state,()=>submit.apply(this,args))
            return submit.apply(this,args)
          }
          try{Object.defineProperty(field,'submit',{value:guarded,writable:true,configurable:true})}
          catch{return}
          gate={original,guarded,views,checks}
          gates79.set(field,gate)
        }
        if(notify)gate.views.add(notify)
        if(inspect)gate.checks.add(inspect)
        return ()=>{
          gate.views.delete(notify);gate.checks.delete(inspect)
          if(gate.views.size||gate.checks.size)return
          gates79.delete(field)
          if(field.submit!==gate.guarded)return
          if(gate.original)Object.defineProperty(field,'submit',gate.original)
          else delete field.submit
        }
      }
      function TopicDock79({sid,data,input,useAccess,bar}){
        const allowed=useAccess?.('session/prompt')&&parts.topic79&&input.phase==='plain'
        const choices=topics79(sid,data),chip=topicChips79(input)[0]
        const current=chip&&resolve79(sid,data,chip.ref)
        const attached=current?.key&&input.attachmentIds?.length>0
        const [menu,toggle]=useState(false),[error,report]=useState('')
        const pending=menu&&menu.rev!=null&&menu.rev===input.draftRev
        const visible=allowed&&(choices.length||chip||data.workflows?.some(w=>w.focus?.following))
        const gated=allowed&&choices.length>1&&!chip,field=gated?facade(sid):null
        onLayout(()=>field?gate79(sid,field,attempt=>{report('');toggle(attempt)}):undefined,[sid,field])
        useEffect(()=>{if(!visible||menu?.rev!=null&&!pending)toggle(false);report('')},[!!visible,input.draftRev])
        if(!visible)return null
        const select=key=>{
          try{
            const target=facade(sid)
            if(target?.state.getSnapshot().draftRev!==input.draftRev)throw Error('草稿已变化，请重新选择。')
            chooseTarget79(sid,key,data)
            toggle(false);report('')
            // Resume the very same native admission, only if the user had
            // already pressed Send and the original draft was not edited.
            if(pending&&key!=null&&topicChips79(target.state.getSnapshot()).length===1)target.submit(...menu.args)
          }catch(e){report(e.message)}
        }
        const label=chip?'更换关联':'关联任务'
        const actions=h(React.Fragment,null,
          h('button',{type:'button',className:bar?'at-tool at79-toggle'+(chip?' at-targeted':''):'at9-link at79-toggle',
            'aria-expanded':!!menu,title:current?label+' · '+current.label:label,'aria-label':label,onClick:()=>{report('');toggle(!menu)}},
            toolIcon('follow'),span('at-label',label)),
          chip&&h('button',{type:'button',className:(bar?'at-tool':'at9-link')+' at79-clear',
            'aria-label':'取消关联',title:'取消关联，保留已输入内容',onClick:()=>select(null)},glyph('x')))
        const choice=t=>h('button',{type:'button',className:'at79-choice',key:t.key,'aria-pressed':current?.key===t.key,
          onClick:()=>select(t.key)},t.key?toolIcon('follow'):glyph('plus'),
          span('at9-fill',t.label,t.key&&span('at9-subtle',[t.names,t.at].filter(Boolean).join(' · '))),
          t.status&&span('at79-state',t.status),current?.key===t.key&&glyph('check'))
        return h(React.Fragment,null,
          bar&&createPortal(h('div',{className:'at9 at-tools notranslate'},actions),bar),
          (!bar||menu||chip&&!current||attached||error)&&h('div',{className:'at79-scope',onKeyDown:e=>{
            if(e.key==='Escape'&&menu){e.stopPropagation();toggle(false);facade(sid)?.focus()}
          }},
            menu&&h('div',{className:'at79-choices',role:'group','aria-label':'选择关联任务'},
              box('at79-title',pending?'你指的是哪一项？':'补充到哪一项？',
                btn('关闭',()=>toggle(false),'at9-link')),
              pending&&span('at9-subtle','选择后立即发送，关闭可继续编辑。'),
              choices.map(choice),choice({key:'',label:'作为独立问题'})),
            attached&&box('at9-subtle','附件随原问题发给负责人。要直接交给成员，请选择具体分工补充。'),
            (!bar||chip&&!current)&&box('at79-row',!bar&&actions,chip&&!current&&span('at9-error',stale79)),
            error&&h('div',{className:'at9-error',role:'alert'},error)))
      }
      function Append62({sid,data,item}){
        const [error,report]=useState('')
        const append=()=>{
          try{chooseTarget79(sid,item.key,data);report('')}catch(e){report(e.message)}
        }
        return h(React.Fragment,null,btn('补充要求',append,'at9-link at62-append'),error&&span('at9-error',error))
      }
      // Model selection is session-owned. Never update a member profile for an
      // override and never infer provider identity from the display label.
      const scope95=(sid,data)=>({session:sid,bindingId:data.bindingId,team:data.team,leader:data.leader})
      const still95=(sid,data)=>{
        const room=latest(sid)
        return !disposed&&room?.sessionId===sid&&room.kind==='team'&&room.bindingId===data.bindingId&&
          room.team===data.team&&room.leader===data.leader&&room.canPost&&!room.denied&&!room.archived
      }
      const modelName95=m=>m?.model?[m.providerName||m.provider,m.name||m.model].join(' / '):'未选择'
      const route95=m=>JSON.stringify([m.provider,m.model])
      async function modelCall95(sid,data,op,extra={},signal){
        const res=await api('groupModelCheck',{...scope95(sid,data),op,...extra},signal)
        if(!still95(sid,data)||res.team!==data.team||res.bindingId!==data.bindingId||res.leader!==data.leader)
          throw Error('负责人或会话已变更，请核对后重试。')
        return res
      }
      function MainModel95({sid,data,disabled,onSaved}){
        const [model,setModel]=useState(null),[busy,wait]=useState(false),[error,warn]=useState(''),[notice,tell]=useState('')
        const request=useRef(null)
        async function run(target){
          if(request.current)return
          const c=request.current=new AbortController(),timer=setTimeout(()=>c.abort(),10000)
          wait(true);warn('');tell('')
          try{
            const res=await modelCall95(sid,data,target?'select':'status',
              target?{provider:model.provider,model:model.model,target}:undefined,c.signal)
            if(c!==request.current)return
            setModel(res)
            if(target){
              tell(res.override?'已切换，仅用于本会话。':'已恢复跟随负责人。')
              refresh(sid,true);onSaved?.()
            }
          }catch(e){
            if(request.current===c)warn(c.signal.aborted?'请求超时，请重新读取当前模型。':e.message)
          }finally{
            clearTimeout(timer)
            if(request.current===c){request.current=null;wait(false)}
          }
        }
        useEffect(()=>{setModel(null);run();return ()=>{request.current?.abort();request.current=null}},[sid,data.bindingId,data.leader])
        const choices=model?.choices||[]
        const value=model?.override?route95(model):'inherit'
        return box('at95-model',
          box('at9-row',h('strong',{className:'at9-fill'},'主会话模型'),btn('重新读取',()=>run(),'at9-link',busy||disabled)),
          model&&h('select',{'aria-label':'主会话模型',disabled:busy||disabled,value,onChange:e=>{
            const key=e.currentTarget.value
            const choice=choices.find(m=>route95(m)===key)
            if(key==='inherit'||choice)run(choice?{provider:choice.provider,model:choice.model}:'inherit')
          }},
          h('option',{value:'inherit'},'跟随负责人 · '+modelName95(model.leaderModel)),
          model.override&&!choices.some(m=>route95(m)===value)&&h('option',{value,disabled:true},modelName95(model)+' · 不可用'),
          ...choices.filter(m=>!model.leaderModel||route95(m)!==route95(model.leaderModel)).map(m=>
            h('option',{value:route95(m),key:route95(m)},modelName95(m)+(m.image?' · 支持图片':'')))),
          box('at9-subtle',busy?'正在核对模型…':notice||'切换立即生效，与输入框同步。保留负责人档案和成员模型。'),
          (error||model?.reason)&&h('div',{className:'at9-error',role:'alert'},error||model.reason))
      }

      // Admission is deliberately split from dispatch. A slow check must not send
      // replacement text, drop attachments, override an IME or duplicate a click.
      function sameDraft96(a,b){
        return b?.phase==='plain'&&b.draftRev===a.draftRev&&b.draft===a.draft&&
          JSON.stringify(a.attachmentIds||[])===JSON.stringify(b.attachmentIds||[])
      }
      function MainDelivery96({sid,data,input,useAccess}){
        const field=facade(sid),canSend=useAccess?.('session/prompt')
        const request=useRef(null),[checking,setChecking]=useState(false),[error,warn]=useState(''),[failed,setFailed]=useState(null)
        const [rejection,setRejection]=useState(null),[busy,setBusy]=useState(false),[notice,tell]=useState('')
        const history=data.mainDelivery,top=history?.items?.[0]
        const route=ctx.sessions.binding(sid)
        const guard=async(state,send,restore=false)=>{
          if(request.current)return
          const token=request.current=new AbortController()
          const slow=setTimeout(()=>setChecking(true),350),deadline=setTimeout(()=>token.abort(),8000)
          const editable=()=>request.current===token&&ctx.sessions.binding(sid)===route&&still95(sid,data)&&
            facade(sid)===field&&sameDraft96(state,field.state.getSnapshot())&&!field.editor?.isComposing?.()
          let model
          warn('');setFailed(null);tell('')
          try{
            if(!editable())throw Error('草稿或会话已变化，请核对后重新发送。')
            model=await modelCall95(sid,data,restore?'select':'check',
              restore?{provider:restore.provider,model:restore.model,target:'inherit'}:{},token.signal)
            if(model.reason)throw Error(model.reason)
            const ids=state.attachmentIds||[]
            if(ids.length){
              const files=ctx.conversation.resolveDraftAttachments(ids)
              if(files.length!==ids.length)throw Error('附件尚未就绪，请核对附件。')
              if(!model.image&&files.some(a=>a.kind==='image'))throw Error('当前模型不支持图片，请选择支持图片的模型。')
            }
            if(!editable())throw Error('检查期间草稿或会话发生变化，请确认后再发送。')
            send()
          }catch(e){
            if(token===request.current){
              warn(token.signal.aborted?'模型检查超时，未提交消息。':e.message||'模型检查失败，未提交消息。')
              if(editable())setFailed({state,model})
            }
          }finally{
            clearTimeout(slow);clearTimeout(deadline)
            if(token===request.current){request.current=null;setChecking(false)}
          }
        }
        onLayout(()=>{
          if(!canSend||!field)return
          const detach=gate79(sid,field,null,guard)
          if(!detach)warn('当前 DSH 不支持发送前检查，请核对负责人模型。')
          return ()=>{detach?.();request.current?.abort();request.current=null}
        },[field,route,canSend,sid,data.bindingId,data.leader])
        useEffect(()=>{
          const events=route?.eventSource
          let timer
          const off=events?.subscribe?.(()=>{
            const event=events.getSnapshot()?.entries?.at(-1)?.event
            if(event?.type==='turn/end'||event?.type==='model/selection'){
              clearTimeout(timer)
              timer=setTimeout(()=>refresh(sid,true),80)
            }
          })
          return ()=>{clearTimeout(timer);off?.()}
        },[route,sid])
        useEffect(()=>{
          if(!top||top.reason!=='blocked')return
          const c=new AbortController()
          modelCall95(sid,data,'check',{},c.signal).then(r=>{if(!c.signal.aborted)setRejection(r.rejection)}).catch(()=>{})
          return ()=>c.abort()
        },[top?.key,sid])
        const valid=failed&&sameDraft96(failed.state,input)
        const selectLeader=()=>{
          if(!valid||!failed.model?.override||!canSend||!field)return
          // Re-enter the native path, including the issue picker, after switching.
          guard(failed.state,()=>queueMicrotask(()=>{
            if(still95(sid,data)&&ctx.sessions.binding(sid)===route&&field===facade(sid)&&
              sameDraft96(failed.state,field.state.getSnapshot())&&!field.editor?.isComposing?.())
              field.submit(undefined,'click')
          }),failed.model)
        }
        const act=async(row,op)=>{
          if(busy)return
          setBusy(true);warn('');setFailed(null);tell('')
          try{
            const result=await api('groupDelivery',{...scope95(sid,data),op,key:row.key})
            if(op==='dismiss')return refresh(sid,true)
            if(!still95(sid,data)||field!==facade(sid)||result.key!==row.key)throw Error('会话已变化，请在原会话恢复。')
            const state=field.state.getSnapshot()
            if(state.phase!=='plain'||state.draft||state.occurrences?.length||state.attachmentIds?.length||
              field.draftSnapshot?.quotes?.length||field.editor?.isComposing?.())throw Error('请先处理输入框中的草稿，再恢复原文。')
            field.setDraft(result.text)
            if(field.state.getSnapshot().draft!==result.text)throw Error('无法完整恢复草稿，请核对输入框。')
            field.persistCurrentDraft?.();field.focus()
            tell('已恢复文字，尚未发送。'+(result.files?'请重新添加 '+result.files+' 个附件。':'请核对后发送。'))
          }catch(e){warn(e.message||'操作失败，请刷新后重试。')}
          finally{setBusy(false)}
        }
        const summaries=data.summaryAlerts||[]
        const review=async(row,op)=>{
          if(busy||!still95(sid,data))return
          setBusy(true);warn('');setFailed(null);tell('')
          try{
            const result=await api('groupSummaryWake',{...scope95(sid,data),run:row.run,op})
            if(!still95(sid,data))return
            const blocked=result.summaryAlerts?.find(i=>i.run===row.run)
            if(blocked)warn(blocked.reason)
            else if(op==='wake')tell('已重新核对汇总条件。成员任务不会重复执行。')
            refresh(sid,true)
          }catch(e){warn(e.message||'汇总状态核对失败，请刷新后再试。')}
          finally{setBusy(false)}
        }
        if(!history&&!checking&&!error&&!notice&&!summaries.length)return null
        const item=row=>{
          const detail=rejection?.turn===row.turn&&rejection.messageIds?.includes(row.id)?rejection.reason:null
          const target=data.group?.find(m=>m.key==='u:'+row.id&&!m.deleted)
          return h('div',{className:'at96-item',key:row.key},
            box('at9-row',h('strong',{className:'at9-fill'},new Date(row.time).toLocaleString()+' · '+row.label),
              btn('忽略',()=>act(row,'dismiss'),'at9-link',busy)),
            h('div',null,detail||(!row.admitted?'这条消息未进入执行，未自动重发。':'已进入执行，可能已产生更改。请先核对原消息和任务进度。')),
            row.files>0&&!row.admitted&&box('at9-subtle','原消息含 '+row.files+' 个附件，恢复文字后需重新添加。'),
            !row.admitted&&row.hasText&&btn('恢复文字到草稿',()=>act(row,'restore'),'at9-link at96-restore',busy||!canSend),
            row.admitted&&target&&btn('查看原消息',()=>locate43(sid,data,target.key),'at9-link'))
        }
        return box('at96-delivery',
          checking&&h('div',{role:'status'},'正在检查主会话模型…'),
          error&&h('div',{role:'alert',className:'at96-problem'},
            box('at9-row',h('strong',{className:'at9-fill'},valid?'未发送 · 草稿已保留':'需要核对'),
              btn('关闭',()=>{warn('');setFailed(null)},'at9-link')),
            h('div',null,error),
            valid&&failed.model&&box('at9-subtle','当前 '+modelName95(failed.model)+' · 负责人 '+modelName95(failed.model.leaderModel)),
            valid&&box('at9-row',failed.model?.override&&btn('使用负责人模型发送',selectLeader,'at9-link'),
              btn('重新检查并发送',()=>field?.submit(undefined,'click'),'at9-link'))),
          notice&&box('at9-row',span('at9-fill',notice),btn('关闭',()=>tell(''),'at9-link')),
          summaries.length>0&&h('details',{className:'at96-history',open:true},
            h('summary',null,'团队回执 · '+summaries.length+' 组结果等待汇总核对'),
            ...summaries.map(row=>{
              const original=data.group?.find(m=>m.key===row.anchor&&!m.deleted)
              const project=data.projects.find(p=>p.run===row.run)
              return h('div',{className:'at96-item',key:row.run},
                original&&box('at9-ell',roundExcerpt37(original.text||'')),
                h('div',null,row.reason),
                box('at9-row',original&&btn('定位原问题',()=>locate43(sid,data,row.anchor),'at9-link'),
                  project&&btn('查看交付',()=>openRun(sid,project),'at9-link'),
                  row.retryable?btn('重新检查汇总',()=>review(row,'wake'),'at9-link',busy||!canSend):
                    btn('忽略提醒',()=>review(row,'dismiss'),'at9-link',busy)))
            })),
          top&&h('details',{key:top.key,open:!top.older,className:'at96-history'},
            h('summary',null,top.older?'历史发送异常 · '+history.count+' 条待核对':top.label+' · '+history.count+' 条待核对'),
            ...history.items.map(item),history.count>history.items.length&&box('at9-subtle','处理后可查看更早的记录。')))
      }
      function Followup62({sid,data,index,item}){
        const f=item.followup,root=index.rounds.get(f.anchor)
        const [error,report]=useState(''),[busy,lock]=useState(false)
        const act=async(op,anchor)=>{
          if(busy)return
          lock(true);report('')
          try{
            await api('groupFollowup',{session:sid,team:data.team,bindingId:data.bindingId,source:item.key,confirmed:true,op,anchor})
            await refresh(sid,true)
          }catch(e){report(e.message||'未能更新追加要求，请核对原任务。')}
          finally{lock(false)}
        }
        const task=index.runs.get(f.nextRun),test=index.runs.get(f.regressionRun)
        const choosing=f.state==='choose',cancelled=f.state==='cancelled',repair=f.kind==='repair'
        const waiting=root?.projects.some(p=>['pending','sent'].includes(p.dispatchState))
        const asked=root?.projects.some(p=>p.execution?.leaderReview?.action==='ask')
        const missed=repair&&f.state==='pending'&&!waiting
        const answer=root?.summary&&index.messages.get(root.summary)
        const status=choosing?(f.choices?.length?'请选择要追加的问题':'原任务已结束或已变更，未追加，请重新选择任务'):
          f.regressionOnly&&f.kind==='cancel'?'已取消后续回归，保留已派发的修复':
          f.regressionOnly&&f.kind==='hold'?'已暂停后续回归，保留已派发的修复':
          cancelled?'已撤销':f.state==='held'?(repair?'自动修复已暂停':'自动追查已暂停'):
          f.state==='unmet'?'前提不成立，已跳过追查':f.state==='unknown'?'证据不足，已暂停追查':
          f.kind==='cancel'?'已取消后续自动修复':f.kind==='hold'?'自动修复已暂停':
          f.note?'补充要求 · '+(noteStatus[f.note]||'待核实'):
          test?'独立回归 · '+(test.status==='approval'?'待审批':test.receipt?.label||statusName(test.status)):
          task?(f.kind==='investigate'?'只读核查':f.regressionCancelled?'已撤销回归，保留修复':f.regression?'修复后独立回归':'修复与验证')+' · '+(task.status==='approval'?'待审批':task.receipt?.label||statusName(task.status)):
          repair&&f.regressionCancelled&&!missed?'已登记 · 查明后修复，已撤销后续回归':
          repair&&f.regression&&!missed?'已登记 · 查明后修复，再交测试成员回归':
          missed?'修复尚未启动，请查看回复':repair?'已登记 · 查明后修复并验证':
          waiting?f.label+' · 等待汇总':answer?'负责人已回复':'未收到汇总'
        return h('div',{className:'at9 at62-follow',role:'status','data-attention':!!(choosing||missed||asked||f.blockedReason||[test,task].some(p=>p?.status==='approval'))},
          h('strong',null,status),repair&&f.question&&!cancelled&&span('',answer?'追问 · 查看回复':'追问 · 待核实'),
          f.blockedReason&&span('',f.blockedReason),
          choosing&&!!f.choices?.length&&h('select',{'aria-label':'选择原问题',disabled:busy,value:'',onChange:e=>{if(e.target.value)act('select',e.target.value)}},
            h('option',{value:''},'选择原问题…'),...f.choices.map(a=>{
              const m=index.messages.get(a)
              return m&&h('option',{key:a,value:a},roundExcerpt37(m.text)+' · '+tick(m.time)+' · '+m.issueCode)
            })),
          root&&btn('↳ '+roundExcerpt37(root.prompt.text),()=>locate43(sid,data,root.anchor),'at9-link at9-ell'),
          answer&&btn('查看回复',()=>locate43(sid,data,answer.key),'at9-link'),
          task&&btn(task.status==='approval'?'处理审批':'查看进度',()=>openRun(sid,task),'at9-link'),
          test&&btn(test.status==='approval'?'处理回归审批':'查看回归',()=>openRun(sid,test),'at9-link'),
          f.restorable&&btn('恢复接续',()=>act('restore'),'at9-link',busy),
          f.canCancelRegression&&btn('撤销后续回归',()=>act('cancelRegression'),'at9-link',busy),
          (choosing||(repair||f.impact)&&f.state==='pending'&&waiting)&&btn(choosing?'不追加':repair?'撤销自动修复':'撤销自动追查',()=>act('cancel'),'at9-link',busy),
          error&&span('at9-error',error))
      }
      const taskStates97={pending:'待推进',running:'执行中',review:'待负责人核对',waiting:'待你确认',blocked:'受阻',paused:'已暂停'}
      function remaining97(list,index,round,jobs){
        if(!list?.items?.length)return
        const runs=new Map(jobs.map(p=>[p.run,p])),items=[],seen=new Set(),linked=new Set()
        let done=0,stopped=0
        for(const task of list.items){
          if(!task?.id||seen.has(task.id))continue
          const job=task.run&&runs.get(task.run)
          if(task.run&&(!job||job.execution?.leaderReview?.nextRun))continue
          if(task.source&&task.source!==round.anchor){
            const m=index.messages.get(task.source)
            if(!m?.mine||m.deleted||m.edited||m.followup?.anchor!==round.anchor||m.followup.state==='choose')continue
          }
          seen.add(task.id)
          if(task.state==='done'){done++;continue}
          if(task.state==='cancelled'){stopped++;continue}
          if(!Object.hasOwn(taskStates97,task.state))continue
          if(job)linked.add(job.run)
          items.push({...task,job,owner:task.owner||job?.name})
        }
        if(!items.length)return
        const first=items.find(t=>t.state===list.state)||items[0]
        return {items,first,linked,attention:['waiting','blocked','paused'].includes(first.state),
          summary:['剩余 '+items.length+' 项',done&&'已完成 '+done+' 项',stopped&&'已停止 '+stopped+' 项'].filter(Boolean).join(' · ')}
      }

      // The contract is a read-only projection of one native user message. A
      // proposed next step is never evidence that a worker has received it.
      function contract93(data,item){
        if(!item?.mine||item.deleted||item.edited||!item.key.startsWith('u:'))return
        const index=teamRounds37(data),round=index.rounds.get(item.key)
        if(!round||index.owners.get(item.key)!==round||index.messages.get(item.key)!==item||
          item.followup&&item.followup.anchor!==item.key)return
        const {intent:i,scheduler:s,leaderPlan:plan}=item,context=round.context93
        if(i&&(i.source!==item.key||i.anchor!==item.key))return
        const jobs=round.projects.filter(p=>index.runs.get(p.run)===p&&!p.receipt?.nextRun&&
          p.receipt?.state!=='replaced'&&p.execution?.task!==null)
        const tasks=remaining97(item.leaderTasks,index,round,jobs)
        if(!tasks&&!i&&!s&&!plan&&!context)return
        const issue=jobs.find(p=>!p.execution?.leaderReview?.nextRun&&runIssue86(p))
        const review=issue?.execution?.leaderReview
        const ended=['cancelled','held','expired','done'].includes(i?.state)
        const confirm=!ended&&(i?.requiresConfirmation||i?.state==='confirm')
        const blocked=!ended&&s?.state==='blocked'
        const sent=s?.state==='started'||i?.state==='started'||jobs.length>0
        const state=ended?i.state:confirm?'confirm':blocked?'blocked':sent?'started':
          s?.state==='pending'||i?.state==='pending'?'pending':'recorded'
        const reason=ended?i.reason:confirm?i.question||i.reason||'请说明范围和是否需要执行。':
          blocked?s.reason||'请核对派发条件。':issue?runIssue86(issue):
          plan&&plan.stage!=='diagnose'?null:s?.reason||i?.reason
        const label=item.delivery80?(item.delivery80.automatic?'已完成':item.delivery80.closed?'已确认归档':'待你验收'):{cancelled:'已撤销',held:'后续已暂停',expired:'已失效',done:'已完成',
          confirm:'待确认',blocked:'接续受阻',started:'已派发',pending:'已登记 · 待派发',recorded:'已登记 · 未派发'}[state]
        const next=ended?null:confirm?'补充说明后再决定是否执行':blocked?'核对派发条件，再安排分工':
          review?.action==='ask'?'请回复负责人提出的问题':plan?.next||(!sent&&i?.next?.[0])
        const clarify=!ended&&(confirm||blocked||review?.action==='ask')
        const cancel=!sent&&!item.followup&&!i?.plan&&['recorded','confirm'].includes(i?.state)
        return {index,round,context,jobs,tasks,state,reason,label,next,clarify,cancel,
          attention:!!(tasks?.attention||item.delivery80&&!item.delivery80.closed||clarify||issue||state==='expired'||state==='held')}
      }

      function delivery93(index,round,p){
        if(p.receipt?.replySeq==null||p.status!=='done'||!p.receipt.accepted||p.receipt.state!=='done')return
        const m=index.messages.get('m:'+p.receipt.replySeq)
        if(m?.kind==='reply'&&!m.deleted&&!m.edited&&m.run===p.run&&m.agent===p.member&&
          m.thread===p.thread&&index.owners.get(m.key)===round)return m
      }
      function remainingRows97({tasks,index,round},locate,inspect){
        if(!tasks)return
        const row=t=>{
          const {job}=t,reply=job&&delivery93(index,round,job)
          return h('li',{className:'at97-task',key:t.id,'data-state':t.state,'data-run':job?.run},
            h('strong',null,taskStates97[t.state]),
            box('at9-fill',
              t.owner&&h('b',null,t.owner+' · '),t.title||'核对分工',
              t.reason&&t.reason!==taskStates97[t.state]&&t.reason!==t.title&&box('at9-subtle',t.reason)),
            job&&box('at97-links',
              btn('查看分工',()=>inspect(job,t.id),'at9-link at97-inspect'),
              reply&&btn('查看交付',()=>locate(reply),'at9-link at93-delivery')))
        }
        const items=[tasks.first,...tasks.items.filter(t=>t!==tasks.first)]
        return box('at97-remaining',h('strong',null,tasks.summary),
          h('ul',null,...items.slice(0,4).map(row)),
          items.length>4&&h('details',null,h('summary',null,'其余 '+(items.length-4)+' 项'),h('ul',null,...items.slice(4).map(row))))
      }
      function context93(view,locate,inspect){
        const {index,context,round,jobs}=view
        const keys=new Set([round.anchor,...context?.sources||[]])
        const sources=[]
        for(const key of keys){
          const m=index.messages.get(key)
          if(!m?.mine||m.deleted||m.edited||!key.startsWith('u:')||
            m.followup&&m.followup.anchor!==round.anchor)continue
          sources.push(h('button',{key,type:'button',className:'at9-link at93-source',
            'data-source':key,onClick:()=>locate(m)},
            h('strong',null,key===round.anchor?'原问题':'追加'),span('at9-ell',roundExcerpt37(m.text||''))))
        }
        return h('div',{className:'at93-context'},context&&box('at9-subtle',
          context.runs+' 项分工 · '+context.records+' 条记录 · '+context.deliveries+' 条交付 · '+context.checks+' 项验收条件'),
          ...sources,...jobs.filter(p=>!view.tasks?.linked.has(p.run)).map(p=>{
            const reply=delivery93(index,round,p)
            const title=p.execution?.leaderPlan?.title||p.execution?.task||p.title||'查看分工'
            return h('div',{className:'at93-step',key:p.run,'data-run':p.run},
              h('button',{type:'button',className:'at9-link at93-job',onClick:()=>inspect(p)},
                h('strong',null,[p.stage&&'第 '+p.stage+' 步',p.name||'成员'].filter(Boolean).join(' · ')),
                span('at9-ell',roundExcerpt37(title)),span('',p.status==='approval'?'待审批':p.receipt?.label||statusName(p.status))),
              reply&&h('button',{type:'button',className:'at9-link at93-delivery','data-source':reply.key,
                onClick:()=>locate(reply)},'查看交付'))
          }))
      }

      function TaskContract93({sid,data,item}){
        const [open,toggle]=useState(false),[busy,lock]=useState(false),[error,report]=useState('')
        const view=scope43(sid,data)&&contract93(data,item)
        if(!view)return null
        const {state,label,reason,next,attention,clarify,cancel,context,tasks}=view
        const {intent:i,leaderPlan:plan}=item
        const stale='任务已更新，请核对原问题后重试。'
        const act=async fn=>{
          if(busy)return
          lock(true);report('')
          try{
            const live=activeFlow75(sid,data),m=live&&teamRounds37(live).messages.get(item.key)
            const now=m&&contract93(live,m)
            if(!now||m.version!==item.version||m.intent?.updatedAt!==i?.updatedAt)throw Error(stale)
            await fn(live,now)
          }catch(e){report(e.message||stale)}
          finally{lock(false)}
        }
        const revoke=()=>act(async(live,now)=>{
          if(!now.cancel)throw Error(stale)
          await api('groupIntent',{op:'cancel',session:sid,team:live.team,bindingId:live.bindingId,source:item.key,confirmed:true})
          await refresh(sid,true)
        })
        const supplement=()=>act((live,now)=>{
          if(!now.clarify)throw Error(stale)
          const input=facade(sid),draft=input?.state.getSnapshot()
          if(draft?.phase!=='plain'||draft.draft||draft.attachmentIds?.length||draft.occurrences?.length||
            input.draftSnapshot?.quotes?.length||input.editor?.isComposing?.())
            throw Error('输入框已有草稿或正在编辑，请先处理，原内容已保留。')
          if(topics79(sid,live).some(t=>t.key===item.key))return chooseTarget79(sid,item.key,live)
          const prefix='关于'+format(item.time)+'的问题，我想补充，'
          if(!input.insertText(prefix,{start:0,end:0,draftRev:draft.draftRev}))throw Error('草稿已变化，请重试。')
          input.focus()
        })
        const locate=m=>act((live,now)=>{
          const record=now.index.messages.get(m.key)
          if(!record||record.deleted||record.edited||record.version!==m.version||
             m.key!==item.key&&!(m.kind==='reply'?now.jobs.some(p=>p.run===m.run&&p.thread===m.thread&&
               delivery93(now.index,now.round,p)===record):record.mine&&now.context?.sources.includes(m.key)))throw Error(stale)
          locate43(sid,live,m.key,true)
        })
        const inspect=(p,id)=>act((live,now)=>{
          const job=now.jobs.find(v=>v.run===p.run&&v.thread===p.thread)
          if(!job||id&&!now.tasks?.items.some(t=>t.id===id&&t.job===job))throw Error(stale)
          openRun(sid,job)
        })
        const field=(name,value)=>value&&h('div',{className:'at93-field'},h('strong',null,name),span('',value))
        const heading=i||plan||item.scheduler?'任务约定':tasks?'任务进度':'任务记录'
        const first=tasks?.first
        const unassigned=i&&first?.state==='pending'&&['pending','recorded'].includes(state)
        const phase=first&&!unassigned&&!item.delivery80&&!['confirm','expired','cancelled'].includes(state)?taskStates97[first.state]:label
        const hint=first?['剩余 '+tasks.items.length+' 项',first.owner,clarify&&reason||
          (tasks.attention?first.reason||first.title:first.title||first.reason)].filter(Boolean).join(' · '):
          reason||next||i?.goal||(context&&context.runs+' 项分工 · '+context.deliveries+' 条交付')
        const shown=text=>text&&tasks?.items.some(t=>t.title===text||t.reason===text)
        return h('section',{className:'at9 at93-contract notranslate','data-source':item.key,'data-anchor':item.key,
          'data-state':state,'data-attention':attention,'aria-label':heading},
          h('button',{type:'button',className:'at9-link at93-toggle','aria-expanded':open,onClick:()=>toggle(!open)},
            h('strong',null,heading),span('at93-state',phase),hint&&span('at9-ell',hint)),
          open&&box('at93-body',
            remainingRows97(view,locate,inspect),
            reason&&!shown(reason)&&field(attention?'需留意':'进展',reason),
            field('目标',i?.goal),field('范围',i?.scope?.join('、')),
            field('验收条件',i?.acceptance?.join('；')),field('禁止事项',i?.prohibitions?.join('；')),
            field('计划步骤',i?.next?.length===1&&i.next[0]===next||i?.next?.every(shown)?null:i?.next?.join(' → ')),
            !shown(plan?.title)&&field('当前步骤',plan?.title),
            !shown(next)&&field('下一步',next),
            i&&box('at9-subtle at93-origin',i.origin==='leader'?'负责人整理':'系统按原话识别',
              ' · 登记不会授予执行权限。',cancel&&'撤销登记不会停止已派发的分工。'),
            (clarify||cancel)&&box('at93-actions',
              clarify&&btn('补充说明 · 写入草稿',supplement,'at9-link at93-clarify',busy),
              cancel&&btn('撤销登记',revoke,'at9-link at93-cancel',busy)),
            error&&h('div',{className:'at9-error',role:'alert'},error),
            context93(view,locate,inspect)))
      }
      // Keep only event IDs locally. A remount must neither drop an unread
      // result nor replay the entire room as new on the first visit.
      function signals62(index,data){
        const signals=new Map()
        for(const r of index.rounds.values()){
          if(!r.dispatch58||r.prompt.deleted)continue
          const active=r.projects.filter(p=>!p.receipt?.nextRun&&!p.execution?.leaderReview?.nextRun)
          // A concurrent approval and a delivery must be independently readable.
          // Store only durable event keys, never task text or a member name.
          const anchor=r.anchor
          for(const issue of active){
            if(!runIssue86(issue)||index.runs.get(issue.run)!==issue)continue
            const label=issue.status==='approval'?'待审批':issue.execution?.leaderReview?.action==='ask'?'需要你确认':
              ['pending','stale'].includes((issue.quality||issue.execution?.quality)?.status)?'待核验':'执行异常'
            signals.set('issue:'+issue.run,{id:[issue.run,issue.status,label].join('|'),label,anchor,issue,attention:true})
          }
          const finals=r.answers58.filter(m=>m.replyTo===anchor)
          for(const member of pendingResults86(index,r,active,finals)){
            signals.set('result:'+member.key,{id:member.key,anchor,key:member.key,attention:false,
              label:(member.name||'成员')+'已交付'})
          }
          const missed=r.extras62?.some(m=>m.followup.kind==='repair'&&m.followup.state==='pending')&&
            active.every(p=>!['pending','sent'].includes(p.dispatchState))
          const key=finals.at(-1)?.key
          if(!key&&!missed)continue
          const label=missed?'修复尚未启动':'有新结果'
          signals.set(anchor,{id:['',label,key].join('|'),label,key,anchor,attention:!!missed})
        }
        for(const w of data.workflows||[]){
          if(!w.id||index.messages.get(w.anchor)?.deleted||w.focus?.notice==='已归档')continue
          const issue=w.tasks.find(t=>!t.supersededBy&&t.status==='approval')||w.tasks.find(t=>!t.supersededBy&&
            (['failed','blocked','interrupted','rejected'].includes(t.status)||t.quality&&t.quality.status!=='passed'))
          const label=issue?.status==='approval'?'计划待审批':issue||w.basis?.error?'计划需处理':
            w.draft.length?'计划待确认':w.state==='done'&&!w.focus?'计划已完成':''
          if(label)signals.set('plan:'+w.id,{id:[w.id,w.version,issue?.run,label].join('|'),plan:w,label,issue,
            attention:w.state!=='done'||!!w.draft.length||!!issue})
        }
        return signals
      }
      function LateResults58({sid,data,index}){
        const storage='agentteams.updates.62.'+scope43(sid,data)
        const previous=useRef(null),[alerts,set]=useState([])
        const save=(events,unread)=>{
          previous.current={events,unread}
          try{localStorage.setItem(storage,JSON.stringify({events:[...events].slice(-300),unread}))}catch{}
          set(unread)
        }
        const current=signals62(index,data)
        useEffect(()=>{
          if(!previous.current)try{
            const state=JSON.parse(localStorage.getItem(storage))
            if(Array.isArray(state?.events)&&Array.isArray(state.unread))previous.current={events:new Map(state.events),unread:state.unread}
          }catch{}
          const prev=previous.current,events=new Map(),unread=new Set(),saved=new Set(prev?.unread)
          const latest=[...index.rounds.keys()].at(-1)
          if(!latest&&!data.workflows?.length)return
          for(const w of data.workflows||[]){
            const k='plan:'+w.id,signal=current.get(k)
            events.set(k,signal?.id||'')
            if(signal&&(saved.has(k)||(prev?.events.has(k)?prev.events.get(k)!==signal.id:signal.attention)))unread.add(k)
          }
          for(const r of index.rounds.values())if(r.dispatch58)events.set(r.anchor,'')
          for(const [k,signal] of current){
            if(signal.plan)continue
            const r=index.rounds.get(signal.anchor)
            events.set(k,signal.id)
            const known=prev?.events.has(k)||prev?.events.has(signal.anchor)
            const changed=known&&prev.events.get(k)!==signal.id
            if(saved.has(k)||signal.attention&&(!known||changed)||
              changed&&(signal.anchor!==latest||!!r.extras62?.length))unread.add(k)
          }
          const next=[...unread].sort((a,b)=>Number(current.get(b).attention)-Number(current.get(a).attention))
          if(prev&&prev.events.size===events.size&&[...events].every(([k,v])=>prev.events.get(k)===v)&&
            next.length===alerts.length&&next.every((k,i)=>alerts[i]===k))return
          save(events,next)
        },[index,data.workflows])
        const visible=alerts.filter(k=>current.has(k))
        if(!visible.length)return null
        return h('div',{className:'at86-unread',role:'status','aria-label':'未读提醒'},
          ...visible.map((k,i)=>{
            const entry=current.get(k),r=index.rounds.get(entry.anchor)
            const dismiss=()=>save(previous.current.events,previous.current.unread.filter(key=>key!==k))
            const view=()=>{
              dismiss()
              if(entry.issue?.status==='approval')openRun(sid,entry.issue)
              else if(entry.plan)openPanel(sid,{workflow:entry.plan.id})
              else if(entry.issue)openRun(sid,entry.issue)
              else locate43(sid,data,entry.key||entry.anchor)
            }
            return h('div',{key:k,className:'at9 at62-notice','data-attention':entry.attention,'data-at86-unread':k},
              h('strong',null,entry.label+(i===0&&visible.length>1?'（共 '+visible.length+' 条）':'')),
              span('at9-ell',entry.plan?roundExcerpt37(entry.plan.goal||''):roundTitle86(r)),
              btn(entry.issue?.status==='approval'?'处理审批':entry.plan?'查看计划':entry.issue?'查看分工':'查看结果',view,'at9-link'),
              btn('已读',dismiss,'at9-link'))
          }))
      }
      function FlowRecord75({sid,data,record,preview,actions}){
        const [marked,mark]=useState(true)
        useEffect(()=>{
          mark(true)
          const timer=setTimeout(()=>mark(false),1900)
          return ()=>clearTimeout(timer)
        },[preview])
        const message=messageText(record)
        return h('section',{className:'at75-linked',
          'data-group-message':record.key,'data-at43c-focus':marked?'':undefined},
          box('at9-row',h('strong',null,preview.sidebar?'侧栏计划记录':'原消息未加载 · 群聊记录'),
            span('at9-ell',record.name),h(GroupMenu,{sid,data,native:true,item:record}),actions),
          h('details',{style:{maxHeight:'22vh',overflow:'auto'}},
            h('summary',null,roundExcerpt37(message)),
            box('at9-plain',message),h(DeliveryFiles,{sid,data,item:record})))
      }
      function RequirementCard({sid,data,review:r,inbox=false}){
        const [selected,tick]=useState([]),[busy,lock]=useState(false),[error,warn]=useState(''),[note,tell]=useState('')
        const act=async op=>{
          if(busy)return
          lock(true);warn('');tell('')
          try{
            const reply=await api('requirementReview',{...scope72(sid,data),id:r.id,anchor:r.anchor,op,indices:selected})
            if(op==='draft'){
              const input=facade(sid),draft=input?.state.getSnapshot()
              if(draft?.phase!=='plain'||draft.draft||!input.insertText(reply.text,{start:0,end:0,draftRev:draft.draftRev}))
                throw Error('请先处理输入框已有的草稿，再转交意见。')
              input.focus();tell('已填入主会话，核对后发送给负责人。')
            }else await refresh(sid,true)
          }catch(e){warn(e.message)}
          finally{lock(false)}
        }
        const label={running:'审查中',risk:r.risks?.length+' 项风险',seen:'已知悉',error:'审查未完成',clear:'未发现明显偏离'}[r.state]
        return h('details',{className:'at9 at75-guide at-review notranslate',open:inbox||['risk','error'].includes(r.state)},
          h('summary',null,r.leader+' → ',h('strong',null,'@需求审查智能体'),' · 总计划 '+r.count+' 项 · ',
            span(['error','risk'].includes(r.state)?'at-review-risk':'',label)),
          box('at9-subtle',r.subject,' · 仅你可见 · 不阻塞执行'),
          r.error&&box('at9-error',r.error),
          r.risks?.map((risk,i)=>h('label',{key:i},
            r.state==='risk'&&h('input',{type:'checkbox',checked:selected.includes(i),disabled:busy,
              onChange:e=>tick(e.target.checked?[...selected,i]:selected.filter(n=>n!==i))}),
            box('',h('strong',null,(risk.step?risk.step+' · ':'')+risk.issue),box('at9-subtle','依据 · '+risk.basis),box('','建议 · '+risk.suggestion)))),
          r.state==='risk'&&box('at9-row',btn('请负责人调整 · 写入草稿',()=>act('draft'),'at9-action',busy||!selected.length),
            btn('我已知悉',()=>act('dismiss'),'at9-link',busy)),
          r.state==='error'&&btn('重新审查',()=>act('retry'),'at9-link',busy),
          error&&box('at9-error',error),note&&box('at9-subtle',note))
      }
      function ReviewInbox({sid,data}){
        const rows=data.requirementReviews
        const pending=rows.filter(r=>['risk','error'].includes(r.state))
        if(!pending.length&&!rows.some(r=>!r.anchor.startsWith('u:')))return null
        return h('details',{className:'at9 at-review at-review-inbox'},
          h('summary',null,span(pending.length?'at-review-risk':'',pending.length?'需求审查 · '+pending.length+' 份待查看':'需求审查记录')),
          ...rows.map(review=>h(RequirementCard,{key:review.id,sid,data,review,inbox:pending.includes(review)})))
      }
      const followingStep=w=>w.focus?.following&&!w.archived&&w.focus.notice!=='已归档'&&w.held!=='本次工作已停止'
      function advanceHint(w,brief=false){
        const next=w.focus.next||[]
        if(!next.length)return w.state==='done'?'在主会话说「进行归档」。':'暂无可推进的步骤，请核对计划依赖。'
        // A stage name or action kind may identify more than one branch.
        // In that case show the exact commands accepted by the scheduler.
        const commands=next.map(n=>{
          if(next.length===1){
            const kinds=w.tasks.filter(t=>phaseOf(t)===n.id).map(t=>t.kind)
            const action=['开发','测试','归档','修复','验收','需求确认'].find(s=>n.name?.includes(s))||
              ({develop:'开发',verify:'测试',fix:'修复',review:'验收'})[kinds[0]]
            if(action)return (action==='归档'?'进行':'开始')+action
          }
          return '进入步骤 '+n.id
        })
        if(brief&&next.length>1)return '有 '+next.length+' 个可选步骤，请查看步骤并选择下一项。'
        return '在主会话说「'+commands.join('」或「')+'」。'
      }
      const followHint='补充会自动归入本步骤的下一轮。临时另问请用「新问题：」开头。'
      function stepReminder(sid,data){
        const w=data.workflows?.find(followingStep)
        if(!w)return null
        const f=w.focus,states=w.tasks.filter(t=>phaseOf(t)===f.phase).map(t=>workflowState(t))
        const state=['error','hold','running','wait'].map(key=>states.find(s=>s[0]===key)).find(Boolean)
        const label=w.held||(f.accepted?'已验收':f.ready?'待验收':w.draft.length?'草案待确认':state?.[1]||'等待交付')
        const title='正在跟进 · '+f.phase+' · '+f.stage
        const view=()=>openPanel(sid,{focusFlow:{view:'step',workflow:w.id,phase:f.phase,
          team:data.team,bindingId:data.bindingId,nonce:newMessageId()}})
        return h('div',{className:'at9 at-step-focus notranslate',role:'status','data-step-focus':f.phase},
          box('at9-fill',box('at9-row',h('strong',{className:'at9-ell',title},title),span('at9-role',label)),
            f.notice&&box('at9-error',f.notice),
            (f.accepted||!f.notice)&&box('at9-small',f.accepted?advanceHint(w,true):followHint)),
          btn(f.ready&&!f.accepted?'查看验收':'查看步骤',view,'at9-link'))
      }
      function GroupRows({sid,root,data}){
        const [targets,render]=useState([])
        const {header}=useSeats(sid),view=useDisplay43(sid,data)
        const index=view&&teamRounds37(data),round=index?.rounds.get(view.only)
        const only=round&&!round.prompt.deleted?round.anchor:null
        const original=view?.jump?.original?view.jump.key:null
        const preview=view?.flowPreview,record=preview&&index.messages.get(preview.key)
        const navigation=(view?.flowBack||preview)&&h(React.Fragment,null,
          record&&!record.deleted&&!preview.loading&&!preview.sidebar&&btn('重试定位',()=>locate43(sid,data,record.key,true,view.jump),'at9-link'),
          view?.flowBack&&btn(preview?.loading?'取消定位':'返回刚才位置',()=>returnFlow75(sid,data),'at9-link at75-return'),
          h('button',{type:'button',className:'at9-link','aria-label':'关闭定位提示',
            onClick:()=>change43(sid,data,{flowBack:null,flowNote:null,flowPreview:null,jump:null})},'×'))
        onLayout(()=>{
          const host=root.current?.closest('[data-conversation-content]')
          if(!view||host?.dataset.conversationSession!==sid)return
          view.flowHost=host
          return ()=>{
            if(view.flowHost!==host)return
            hoverFlowMessage(sid,data,view.hoverRun,false)
            view.flowHost=null;view.flowBack=null;view.flowPreview=null;view.flowNote=null
          }
        },[sid,root,view])
        onLayout(()=>{
          const host=root.current?.closest('[data-conversation-content]')
          if(view&&parts.user&&parts.assistant&&parts.timeline!==false&&host?.dataset.conversationSession===sid){
            try{return watchFilter43(host,sid,data,only,original,ctx.uiConversation?.binding?.(sid)?.target?.('chat'))}
            catch{parts.timeline=false}
          }
        },[sid,root,data,only,original])
        onLayout(()=>{
          const host=root.current?.closest('[data-conversation-content]')
          if(view?.jump&&host?.dataset.conversationSession===sid)return jump43(host,sid,data,view.jump)
        },[sid,root,view?.jump])
        useEffect(()=>()=>{
          if(view){view.only=null;view.jump=null;view.reveal=null;view.folds.clear();view.openRuns?.clear()}
        },[view])
        useEffect(()=>{
          const host=root.current?.closest('[data-conversation-content]')
          if(!host||host.dataset.conversationSession!==sid||!ctx.sessions.binding(sid))return
          const chat=ctx.uiConversation?.binding?.(sid)?.target?.('chat')
          if(chat)return watchGroupRows(host,sid,chat,render)
        },[sid,root])
        // A new conversation has no header. Never fall back to a separate row above the composer.
        const controls=header&&index?.rounds.size>0&&h('div',{className:'at9 at43c-tools notranslate'},
          h('select',{'aria-label':'筛选问题',title:only?roundTitle86(round):'筛选问题',
            value:only||'',onChange:e=>filter43(sid,data,e.target.value)},
            h('option',{value:''},'全部问题'),...[...index.rounds.values()].reverse().filter(r=>!r.prompt.deleted&&!r.parent62).map(r=>
              h('option',{key:r.anchor,value:r.anchor},roundTitle86(r)+' · '+tick(r.prompt.time)))))
        return h(React.Fragment,null,
          controls&&createPortal(controls,header),
          view&&stepReminder(sid,data),
          !!data.requirementReviews?.length&&h(ReviewInbox,{sid,data}),
          data.qaProgress&&!data.qaProgress.anchor?.startsWith('c:')&&!data.qaDraft&&
            (data.qaProgress.active||data.qaProgress.tone==='hold'&&data.qaProgress.phase!=='cancel')&&
            h(QaProgressCard,{sid,data,progress:data.qaProgress}),
          navigation&&h('div',{className:'at9 at43c-only at75-back',role:'status'},
            record&&!record.deleted&&!preview.loading?h(FlowRecord75,{sid,data,record,preview,key:record.key,actions:navigation}):
              h(React.Fragment,null,span('at9-ell',preview?.loading?'正在查找历史消息…':preview?'原消息已移除或不可用':view.flowNote||'已定位主会话消息'),navigation)),
          view&&h(LateResults58,{key:'late:'+view.scope,sid,data,index}),
          view&&parallel86(sid,data,index,only),
          view&&h(LeaderRows55,{key:view.scope,sid,root,data,only}),
          only&&h('div',{className:'at43c-only',role:'status'},span('at9-ell','只看「'+roundTitle86(round)+'」'),
            btn('显示全部',()=>filter43(sid,data,null),'at9-link at43c-clear')),
          targets.map(([id,{seat,anchor}])=>createPortal(anchor?
            h(GroupReceipt,{sid,data,anchor}):h(NativeGroupActions,{sid,messageId:id,mine:true}),seat,id)))
      }
      // When a user is reading one question, another one may still need input.
      // Jump to its real prompt without implicitly expanding or filtering it.
      function parallel86(sid,data,index,only){
        const active=[]
        for(const r of index.rounds.values()){
          if(r.parent62||r.prompt.deleted||index.owners.get(r.prompt.key)!==r)continue
          const jobs=r.projects.filter(p=>index.runs.get(p.run)===p&&!p.receipt?.nextRun&&!p.execution?.leaderReview?.nextRun&&
            !['replaced','stopped'].includes(p.receipt?.state))
          const plan=index.plans.get(r.anchor)
          const pending=jobs.filter(p=>['queued','running','recovering','approval'].includes(p.status))
          const waiting=jobs.some(p=>['pending','sent'].includes(p.dispatchState))
          const approval=jobs.some(p=>p.status==='approval')
          const held=pending.some(p=>p.receipt?.paused||p.receipt?.state==='paused')
          const issue=jobs.some(runIssue86)
          const planning=plan?.state==='active'||plan?.draft?.length
          if(!(pending.length||waiting||planning||only&&issue&&r.anchor!==only))continue
          const status=approval?'待审批':issue?'需处理':held?'已暂停':plan?.draft?.length?'待确认':
            pending.length&&pending.every(p=>p.status==='queued')?'排队中':pending.length||planning?'进行中':'待汇总'
          active.push({r,issue,status})
        }
        if(active.length<2&&(!only||!active.length||active[0].r.anchor===only))return null
        return h('div',{className:'at86-parallel',role:'navigation','aria-label':'并行问题'},
          h('strong',null,active.length+' 项任务'),
          ...active.map(({r,issue,status})=>h('button',{key:r.anchor,type:'button',className:'at9-link',
            'data-at86-anchor':r.anchor,'data-attention':issue,'aria-current':r.anchor===only?'true':undefined,
            title:'定位原问题 · '+roundTitle86(r),onClick:()=>locate43(sid,data,r.prompt.key)},
            span('',status),span('at9-ell',roundTitle86(r)))))
      }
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
            case 'compaction/end':return stage('已结束历史整理',time)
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
          const timeline=leaderTimeline55(),seats=new Map()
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
              if(only)for(const [key,seat] of seats){
                const item=timeline.finished.get(key)
                if(item)add(item,seat)
              }
              const active=timeline.current
              if(active){
                const seat=seats.get(active.receipt?'receipt:'+active.turn:active.anchor)
                add(active,seat)
              }else if(pending&&Number.isFinite(pending.time)){
                add({pending:true,log:[{time:pending.time,label:'已提交'}],start:pending.time,label:'已提交'})
              }
            }
            show({binding,rows})
          }
          const scan=()=>{
            seats.clear()
            for(const slot of host.querySelectorAll(selector)){
              if(slot.closest('[data-conversation-content]')!==host)continue
              const row=slot.closest('[data-chat-flow-kind]')
              if(!row)continue
              const key=slot.dataset.groupMessage||'receipt:'+row.dataset.chatTurn
              if(!seats.has(key))seats.set(key,row)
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
        },[sid,binding,root,only])
        if(lines?.binding!==binding||!lines)return null
        return lines.rows.map(({item,seat,approval})=>{
          if(only&&only!==item.anchor||item.anchor&&data.group.some(m=>m.key===item.anchor&&m.deleted))return null
          const key=JSON.stringify([sid,item.turn,item.anchor,item.start])
          const line=h(LeaderLine55,{key,item,approval})
          return seat?createPortal(line,seat,key):line
        })
      }
      function Dock({sid,input,session,useAccess}){
        const {header,bar}=useSeats(sid),anchor=useRef(null)
        const root=useRef(null),dialog=useRef(null)
        const [info,update]=useState(null),[opened,show]=useState(null),[inline,setInline]=useState(null)
        const [issue,report]=useState(''),[menu,toggle]=useState(false)
        const active=info?.sid===sid?info:null
        useStyles(!!active?.speaker)
        const team=teamRoot(active)?active.team:null
        const {data,error}=useRoom(team?sid:null)
        useEffect(()=>{
          if(team&&ctx.uiConversation?.binding&&ctx.uiConversation?.views?.register)
            ctx.uiConversation.binding(sid).activate(activity)
        },[team,sid])
        const people=data?.members||active?.members||[]
        const route=isWorkspace(data)?data:isWorkspace(active)?active:null
        const isTask=route?.kind==='task',task=data?.currentTask
        const canPost=mayPost(isWorkspace(data)?data:active)&&(data?.canPost??true)&&(!isTask||canFollow(data))
        const candidates=people.filter(a=>taskMember(data,a))
        useEffect(()=>{
          if(canPost&&route?.kind==='team'&&input.phase==='claimed'&&input.claim?.name?.startsWith('agentteams-')&&
            !input.claim.name.includes(':'))refresh(sid,true)
        },[sid,canPost,route?.kind,input.claim?.name])
        useEffect(()=>{
          const entry=team&&intents.get(sid)
          if(!entry)return
          const ref=entry.options.locateTask97
          if(ref&&!data)return
          intents.delete(sid)
          if(entry.until>Date.now())requestAnimationFrame(()=>{
            if(ref){
              if(!activeFlow75(sid,data))return
              openPanel(sid,{taskList:entry.options.taskList})
              if(!locateTask97(sid,data,ref))change43(sid,data,{flowPreview:{key:null},jump:null})
            }else openPanel(sid,entry.options)
          })
        },[team,sid,!!data])
        const projects=data?.projects||[]
        const ongoing=route?[...(data?.tasks||[]),...(route.kind==='team'?projects:[])]:projects
        const busyCount=ongoing.filter(p=>currentRun(p.status)||p.queued).length
        const awaiting=ongoing.filter(p=>p.status==='approval').length
        useEffect(()=>{
          let dead=false,stamp=0
          const load=async()=>{
            const token=++stamp
            const next=await read(sid).catch(()=>null)
            if(!dead&&token===stamp&&next)update({...next,sid})
          }
          const display=e=>{if(e.detail.session===sid)show(e.detail)}
          const fallback=e=>{if(e.detail.session===sid)setInline(prev=>e.detail.toggle&&prev?null:e.detail)}
          report('');toggle(false);show(null);setInline(null)
          load()
          // Selecting a preset does not remount the composer for a blank tab.
          const summaries=ctx.sessions.list
          const preset=()=>summaries?.getSnapshot?.()?.byId?.[sid]?.projectionValues?.agentPreset
          let selected=preset()
          const off=summaries?.subscribe?.(()=>{
            const next=preset()
            if(selected===next)return
            selected=next
            generation++;cache.delete(sid);pending.delete(sid)
            toggle(false);show(null);setInline(null);update(null)
            refresh(sid,true)
            void load()
          })
          const timer=setTimeout(load,1900)
          changes.addEventListener('profiles',load)
          changes.addEventListener('team-record',display)
          changes.addEventListener('inline',fallback)
          return ()=>{
            dead=true;clearTimeout(timer);off?.()
            changes.removeEventListener('profiles',load)
            changes.removeEventListener('team-record',display)
            changes.removeEventListener('inline',fallback)
          }
        },[sid])
        const pick=(member,mode)=>{
          try{toggle(false);if(isTask&&!taskMember(data,member))throw Error('该成员目前无法接收补充。');mention(sid,team,member,mode);report('')}catch(e){report(e.message)}
        }
        onLayout(()=>{
          if(!active?.speaker)return
          const host=root.current?.closest('[data-conversation-content]')
          if(!host||host.dataset.conversationSession!==sid)return
          const member=active.members?.find(a=>a.id===active.speaker.id)
          return decorate(host,active.speaker,canPost&&member?.enabled?()=>pick(member):null,team)
        },[active,team,canPost,task?.run,task?.projectRevision])
        useEffect(()=>{
          if(opened?.session===sid&&dialog.current&&!dialog.current.open)dialog.current.showModal()
        },[opened,sid,team])
        // Pasted and full-width mentions still use the native command chip.
        useEffect(()=>{
          if(!canPost||input.phase!=='plain'||input.occurrences?.some(o=>!isPicture(o)))return
          const draft=input.draft.trimStart()
          if(supplementTag.test(draft)){
            const recovered=restoreSupplement({members:people},draft)
            const start=input.draft.length-draft.length
            facade(sid)?.beginCommand(recovered,{start,end:start+recovered.token.trimEnd().length,draftRev:input.draftRev})
            return
          }
          const member=addressed(draft,candidates)
          if(!member?.enabled)return
          const end=member.name.length+1
          if(draft.length===end||people.some(a=>a.name!==member.name&&a.name.startsWith(draft.slice(1))))return
          facade(sid)?.beginCommand(claim(sid,team,member),{start:input.draft.length-draft.length,end:input.draft.length-draft.length+end,draftRev:input.draftRev})
        },[active,canPost,input.draftRev,input.phase])
        if(!active?.speaker)return null
        const close=()=>{show(null);if(team)refresh(sid,true)}
        const launch=fn=>id=>{close();return fn(id)}
        const toSide=options=>{
          try{toggle(false);report('');openPanel(sid,options)}catch(e){report(e.message)}
        }
        const isClaim=input.claim?.name?.startsWith('agentteams-')
        const selected=isClaim?input.claim.name.slice('agentteams-'.length).split(':')[0]:null
        const allowed=route&&!route.denied&&!route.pending&&route.active!==false
        const who=route?[...new Set([directoryName(route),active.name,routeLabel(route)])].join(' · '):active.name
        const panelName=isTask?'任务进度':'团队面板'
        const summary=awaiting?awaiting+' 项待审批':data?.unread?data.unread+' 条提醒':busyCount?busyCount+' 项进行中':''
        const actionName=currentRun(task?.status)?'补充要求':'继续任务'
        const panelButton=team&&h('button',{type:'button',className:'at-tool at9-toggle',
          title:[who,panelName,summary].filter(Boolean).join(' · '),'aria-label':panelName,onClick:()=>toSide({toggle:true})},
          h(Icon,{size:17}),header&&span('at-label',panelName),header&&summary&&span('at-busy',summary))
        const controls=team&&h('div',{className:'at9 at-tools notranslate',role:'group','aria-label':'团队操作'},
          !header&&panelButton,
          canPost&&h('button',{type:'button',ref:anchor,className:'at-tool at9-mention'+(isClaim?' at-targeted':''),
            'aria-label':'@ 成员','aria-haspopup':'menu','aria-expanded':!!menu,title:isClaim?(route?.kind==='team'?'并行、接力或更换成员':'更换接收成员'):'@ 成员',
            disabled:!candidates.length||isClaim&&input.claim.name.includes(':')||!(input.phase==='plain'||input.phase==='claimed'&&isClaim),
            onClick:()=>{
              if(!menu)facade(sid)?.dismissPopup?.()
              report('');toggle(!menu)
            }},toolIcon('mention'),span('at-label','成员')),
          isTask&&allowed&&canPost&&h('button',{type:'button',className:'at-tool at9-launch at10-supplement',
            title:actionName,'aria-label':actionName,onClick:()=>toSide({supplement:true})},
            toolIcon('follow'),span('at-label',actionName)))
        const notice=route?.denied||(isTask&&task?.archived?'本任务已归档，可在任务进度中恢复。':
          team&&!route&&!canPost?'此团队会话只供查阅。请从左侧重新打开团队。':'')
        const picker=team&&canPost&&menu&&candidates.length>0&&h(MemberPicker,{
          key:sid,anchor,people:candidates,selected,pick,multi:isClaim&&route?.kind==='team',
          close:focus=>{toggle(false);if(focus)anchor.current?.focus({preventScroll:true})}
        })
        const canInput=session?.sessionId===sid&&!session.removed&&!session.subagent&&canPost&&allowed&&data?.kind==='team'&&data.team===team
        const showBar=canInput&&data.bindingId&&active.bindingId===data.bindingId&&data.sessionId===sid
        return h('div',{ref:root,'data-at37-team':route?.kind==='team'&&canPost?'':undefined,className:'at9 at-native-dock notranslate',lang:'zh-CN',translate:'no','aria-label':who},
          header&&panelButton&&createPortal(h('div',{className:'at9 at-head notranslate'},panelButton),header),
          bar&&controls?createPortal(controls,bar):controls,
          picker&&createPortal(picker,anchor.current?.ownerDocument.body||document.body),
          data?.kind==='team'&&data.team===team&&canPost&&allowed&&h(GroupRows,{key:sid,sid,root,data}),
          showBar&&h(MainDelivery96,{key:'delivery:'+JSON.stringify([sid,team,data.bindingId,data.leader]),sid,data,input,useAccess}),
          showBar&&h(TaskBar,{key:JSON.stringify([sid,team,data.bindingId]),sid,data,input,useAccess}),
          showBar&&h(TopicDock79,{key:'topic:'+JSON.stringify([sid,team,data.bindingId]),sid,data,input,useAccess,bar}),
          showBar&&data.qaDiscovery&&h(QaProject,{key:data.qaDiscovery.id,sid,data,id:data.qaDiscovery.id}),
          showBar&&data.qaDraft&&h(QaApproval,{key:data.qaDraft.id,sid,data,id:data.qaDraft.id}),
          canInput&&h(BusyTeamInput,{sid,data,input,useAccess,running:session.running,hasBar:showBar&&projects.some(ongoing43b)}),
          notice&&box('at9-subtle',notice),
          (issue||error)&&box('at9-error',issue||error,btn('关闭',()=>{report('');if(error)refresh(sid,true)},'at9-link')),
          team&&inline?.session===sid&&box('at9-inline',h(TeamPane,{sid,options:inline,hide:()=>setInline(null)})),
          team&&opened?.session===sid&&h('dialog',{ref:dialog,className:'at-native-room','aria-label':active.name+(opened.settings?'团队设置':'历史任务'),
            onCancel:e=>{e.preventDefault();close()},onClick:e=>{if(e.target===dialog.current)close()}},
            h(Panel,{close,routeSession:opened.routeSession,initialProject:opened.thread,initialTeam:opened.settings?team:undefined,enterNative,
              open:launch(id=>ctx.uiWorkspace.openSession(id)),openWorkspace:launch(id=>ctx.uiWorkspace.openWorkspace(id))})))
      }
      hostSlot(ctx,'dock',{
        name:'conversation.input.dock',id:'local-agent-teams',order:-20,inject:sid=>({sid})
      },Dock)
      const groupOps={supplement:'补充要求',pause:'暂停后续',continue:'继续执行',stop:'停止执行',
        retry:'单独重试',reassign:'改派',takeover:'负责人接管',rework:'局部返工'}
      function WorkControls({sid,data,anchor,inline=false}){
        const [form,edit]=useState(null),[error,report]=useState(''),[busy,lock]=useState(false)
        const work=data.workControls?.find(w=>w.anchor===anchor)
        if(!work||!data.canPost)return null
        const held=work.mode==='hold',stopped=work.mode==='halt'
        const actions={hold:'暂停本次分工',release:stopped?'解除停止':'全部继续',wake:'单独继续',halt:'停止本次分工'}
        const show=op=>{edit({op,version:work.version});report('')}
        const control=(op,icon)=>h('button',{type:'button',className:'at9-link at31-'+op,
          disabled:busy,onClick:()=>show(op),title:actions[op]},glyph(icon),
          inline?(op==='release'?'继续':'暂停'):actions[op])
        const submit=async()=>{
          if(busy)return
          lock(true)
          try{
            await api('groupWork',{session:sid,bindingId:data.bindingId,team:data.team,anchor,confirmed:true,...form})
            edit(null);report('')
          }catch(e){report(e.message||'操作未确认，请刷新后核对。')}
          finally{lock(false);refresh(sid,true)}
        }
        const stale=form&&form.version!==work.version
        const open=work.runs.filter(run=>!work.released.includes(run))
        const choice=open.map(run=>data.projects.find(p=>p.run===run)).filter(Boolean)
        if(inline&&stopped)return null
        return h('div',{className:inline?'at78-control':'at26-controls at26-fields','data-confirm':!!form},
          !inline&&held&&box('at9-small',work.released.length?'部分继续 · 其余分支已暂停':'本次分工已暂停，执行中的模型请求会先结束'),
          !inline&&stopped&&box('at9-small','本次分工已停止。解除后已取消的分支仍需手动重试。'),
          !form&&(inline?(held?control('release','play'):control('hold','pause')):box('at9-links',
            (!held&&!stopped||held&&work.released.length>0)&&control('hold','pause'),
            held&&choice.length>0&&control('wake','step'),
            (held||stopped)&&control('release','play'),
            !stopped&&control('halt','stop'))),
          form&&box('at26-fields',
            h('strong',null,actions[form.op]),
            form.op==='wake'&&opts([['','选择分支'],...choice.map(p=>[p.run,p.name+' · '+(p.todo||p.title||p.run).slice(0,28)])],
              form.run||'',run=>edit({...form,run}),'选择单独继续的分支'),
            box('at9-subtle',form.op==='halt'?'中止本次成员分支，未启动的工作将停止调度。已写文件和外部操作会保留。':
              form.op==='wake'?'仅放行所选分支，仍需满足前置条件和独立审批。':
              form.op==='hold'?'当前模型请求可先结束，暂停后续分工。同群其他请求不受影响。':'只解除当前分工的限制，单独暂停的步骤仍需手动继续。'),
            stale&&box('at9-error','分工有变化，请取消后重新核对。'),
            box('at9-links',btn('取消',()=>edit(null),'at9-link',busy),
              btn('确认'+actions[form.op],submit,'at9-primary at31-confirm',busy||stale||form.op==='wake'&&!form.run))),
          error&&box('at9-error',error))
      }
      function QualityReview({sid,data,p}){
        const q=p.quality
        const [draft,set]=useState(null),[busy,lock]=useState(false),[error,report]=useState('')
        const missing=q.criteria.filter(r=>r.passed===null)
        const submit=async()=>{
          if(busy||!draft)return
          lock(true)
          try{
            await api('groupQuality',{session:sid,bindingId:data.bindingId,team:data.team,run:p.run,
              version:draft.version,evidence:draft.evidence,confirmed:true})
            set(null);report('')
          }catch(e){report(e.message||'提交失败，请核对后重试。')}
          finally{lock(false);refresh(sid,true)}
        }
        return box('at26-fields at26-controls',
          h('strong',null,'验收 · '+q.label),
          box('at9-small',q.author+' · 通过 '+q.criteria.filter(r=>r.passed).length+' / '+q.criteria.length),
          ...q.criteria.map((r,i)=>h('div',{key:i},
            box('at9-small',(r.passed===null?'待核验':r.passed?'通过':'未通过')+' · '+r.item),
            r.evidence&&box('at9-subtle',r.evidence),
            draft&&r.passed===null&&h('textarea',{rows:2,maxLength:600,'aria-label':'核验依据 '+(i+1),placeholder:'实际核对了什么，结果如何？',
              value:draft.evidence[i]||'',disabled:busy,onChange:e=>{
                const evidence=draft.evidence.slice();evidence[i]=e.target.value;set({...draft,evidence})
              }}))),
          q.status==='stale'&&box('at9-error',q.issues[0]),
          error&&box('at9-error',error),
          data.canPost&&q.status==='pending'&&missing.length>0&&(!draft?
            btn('补充验收依据',()=>set({version:q.version,evidence:q.criteria.map(r=>r.evidence)}),'at9-link'):
            box('at26-fields',box('at9-subtle','确认后将记录为用户核验通过，并放行满足条件的后续任务。'),
              box('at9-links',btn('取消',()=>set(null),'at9-link',busy),
              btn('确认逐项通过',submit,'at9-primary',busy||draft.version!==q.version||draft.evidence.some(v=>!v.trim()))))))
      }
      function GroupControls({sid,data,p,command}){
        const r=p.receipt
        const [form,edit]=useState(null),[busy,working]=useState(false),[error,report]=useState('')
        const op=form?.op,lock=useRef(false)
        const candidates=replacementMembers(data,p)
        useEffect(()=>{
          if(!command||command.run!==p.run||!data.canPost||lock.current)return
          if(command.version!==r.version||!r.actions?.includes(command.op)||!Object.hasOwn(groupOps,command.op)){
            report('执行状态已变化，请重新选择操作。')
            return
          }
          // A menu opens a review form only. Never issue a mutation on mount.
          if(form?.text||form?.target){report('请先处理未提交的分工修改。');return}
          report('')
          edit({op:command.op,version:command.version})
        },[command])
        const run=async values=>{
          if(lock.current)return
          lock.current=true;working(true);report('')
          try{
            const result=await api('groupControl',{session:sid,team:data.team,bindingId:data.bindingId,thread:p.thread,run:p.run,
              ...values,confirmed:true})
            edit(null)
            await refresh(sid,true)
            if(result?.run&&result.run!==p.run)openRun(sid,result)
          }catch(e){report(e.message||'操作未确认，请核对任务进度。');refresh(sid,true)}
          finally{lock.current=false;working(false)}
        }
        const begin=op=>{
          report('')
          if(['continue','pause'].includes(op))return run({op,version:r.version})
          edit({op,version:r.version})
        }
        const stale=form&&form.version!==r.version
        return box('at26-fields at26-controls',
          box('at9-subtle',[r.detail,r.advice].filter(Boolean).join(' ')),
          r.resumes>0&&box('at9-subtle','原会话自动续跑 '+r.resumes+' 次'+(r.resumeReason?' · '+r.resumeReason:'')),
          ...(r.supplements||[]).map((n,i)=>h('div',{key:n.id||i,className:'at9-small'},'补充 · '+noteStatus[n.status]+'　'+n.text)),
          error&&box('at9-error',error),
          !op&&deadlineAction(sid,data,p),
          data.canPost&&!op&&box('at9-links',...(r.actions||[]).filter(a=>Object.hasOwn(groupOps,a)&&(a!=='reassign'||candidates.length)).map(a=>
            h('button',{key:a,type:'button',className:'at9-action at26-'+a,disabled:busy,onClick:()=>begin(a)},groupOps[a]))),
          op&&box('at26-fields',
            h('strong',null,groupOps[op]+' · '+p.name),
            op==='reassign'&&opts([['','选择接手人'],...candidates.map(a=>[a.id,a.name+' · '+a.model])],form.target||'',
              target=>edit({...form,target}),'选择接手人'),
            !['stop','pause','continue'].includes(op)&&h('textarea',{rows:3,maxLength:4000,value:form.text||'',disabled:busy,
              'aria-label':groupOps[op],placeholder:op==='supplement'?'补充本次执行要求':op==='rework'?'需要修订哪些内容？':'补充说明（可选）',
              onChange:e=>edit({...form,text:e.target.value})}),
            op==='stop'?box('at9-subtle','停止此分支。已执行的工具操作和文件修改将保留。'):
              op==='pause'?box('at9-subtle','暂停本分工的后续执行。'):
              op==='continue'?box('at9-subtle','恢复本分工的后续执行。'):
              op==='supplement'?box('at9-subtle','在当前分支的下一步送达。如果本轮已结束，成员会在原分支继续处理。'):
              box('at9-subtle',r.warning||'请先核对原会话。确认后会发起新的模型请求，并保留原分支。'),
            stale&&box('at9-error','执行状态已变化，请取消并重新选择。'),
            box('at9-links',btn('取消',()=>edit(null),'at9-link',busy),
              btn('确认'+groupOps[op],()=>run(form),'at9-primary at26-apply',busy||stale||
                op==='reassign'&&!form.target||['supplement','rework'].includes(op)&&!form.text?.trim()))))
      }
      function ExecutionDetails({sid,data,p}){
        const [ask,confirm]=useState(null),[notice,report]=useState(''),[working,wait]=useState(false)
        const lock=useRef(false)
        const stale=ask&&(p.receipt.version!==ask.version||ask.seq!==p.compact?.seq||!p.compact.allowed)
        const submit=async()=>{
          if(!ask||stale||lock.current)return
          lock.current=true;wait(true);report('')
          try{
            const result=await api('groupCompact',{...ask,confirmed:true})
            report(result.count?'已压缩 '+result.count+' 项分支历史。群消息保持完整。':'当前没有可压缩的历史。')
          }catch(e){report(e.message||'请核对原始会话。')}
          finally{lock.current=false;wait(false);confirm(null);refresh(sid,true)}
        }
        const begin=()=>confirm({session:sid,bindingId:data.bindingId,team:data.team,run:p.run,thread:p.thread,
          branch:p.sessionId,version:p.receipt.version,seq:p.compact.seq})
        return h('section',{'aria-label':'上下文管理',className:'at26-fields at35-execution'},
          data.canPost&&p.compact&&!currentRun(p.status)&&p.status!=='queued'&&
            (ask?box('at26-fields',
              box('at9-subtle','仅汇总该分支的旧上下文，保留群消息和原始记录。DSH 可能发起计费的摘要请求。'),
              stale&&box('at9-error','分支已变化，请刷新后再试。'),
              box('at9-links',btn('取消',()=>confirm(null),'at9-link',working),
                btn(working?'正在压缩…':'确认压缩',submit,'at9-primary at35-confirm',working||stale))):
              p.compact.allowed?box('at9-links',btn('压缩分支上下文',begin,'at9-action at35-compact',working)):
                box('at9-subtle',p.compact.reason)),
          notice&&h('div',{className:'at9-subtle',role:'status'},notice))
      }
      function GroupOverview({sid,data,select,close,active=true,initial,scroll}){
        const [history,showHistory]=useState(!!initial?.history),[offset,page]=useState(initial?.offset||0)
        const [picked,mark]=useState(initial?.run),restore=useRef(initial?.top)
        const [rows,setRows]=useState(null),[version,reload]=useState(0),[issue,report]=useState('')
        const [busy,wait]=useState(false),generation=useRef(0)
        onLayout(()=>{
          if(rows&&active&&restore.current!=null&&scroll?.current){
            scroll.current.scrollTop=restore.current
            restore.current=null
          }
        },[rows,active])
        useEffect(()=>{wait(false);return ()=>{generation.current++}},[active,sid,data.team,data.bindingId,history,offset,version])
        useEffect(()=>{
          if(!active)return
          let disposed=false,timer
          const read=async()=>{
            try{
              if(document.hidden)return
              const value=await api('groupOverview',{session:sid,bindingId:data.bindingId,team:data.team,offset,history})
              if(!disposed){setRows(value);report('')}
            }catch(e){if(!disposed){setRows(null);report(e.message)}}
            finally{if(!disposed&&!history)timer=setTimeout(read,7000)}
          }
          read()
          return ()=>{disposed=true;clearTimeout(timer)}
        },[sid,data.bindingId,data.team,offset,history,version,active])
        const change=(i,old=history)=>{page(i);showHistory(old);setRows(null);report('');reload(v=>v+1)}
        const jump=async (row,progress=false)=>{
          const id=++generation.current
          wait(true);report('')
          try{
            const {session,team,bindingId,run,thread}=row
            const value=await api('groupLocate',{session,team,bindingId,run,thread})
            if(id!==generation.current)return
            if(value.sessionId!==session||value.thread!==thread||value.run!==run)throw Error('原任务已变化，请刷新。')
            mark(run)
            const ref={session,team,bindingId,run,thread}
            if(session!==sid){
              const taskList={history,offset,run,top:scroll?.current?.scrollTop||0}
              await navigate(session,progress?{run,thread,fromList:taskList}:{locateTask97:ref,taskList})
            }else if(progress){select(run);close(run)}
            else{
              if(!latest(sid)?.projects?.some(p=>p.run===run))await refresh(sid,true)
              if(id===generation.current&&!locateTask97(sid,data,ref))throw Error('该任务在当前会话中已不可用，请刷新后重试。')
            }
          }catch(e){if(id===generation.current)report(e.message)}
          finally{if(id===generation.current)wait(false)}
        }
        return h('section',{className:'at18-board at26-fields','aria-label':'全部团队任务'},
          toolHeading('grid','全部团队任务',true,()=>close(),'at35-close'),
          box('at26-fields',
            box('at9-subtle','仅所有者可见。点击任务定位主会话原问题，查看进度可打开协作图。'),
            box('at9-links',btn('进行中',()=>change(0,false),history?'at9-link':'at9-action',busy),
              btn('历史回看',()=>change(0,true),'at35-history '+(history?'at9-action':'at9-link'),busy),
              btn('刷新',()=>change(offset),'at9-link',busy)),
            issue&&box('at9-error',issue),
            !rows&&!issue&&box('at9-subtle','正在读取…'),
            rows&&!rows.items.length&&box('at9-subtle',history?'本页没有可回看的记录。':'本页没有进行中的分支。'),
            ...(rows?.items||[]).map(row=>h('div',{key:row.run,className:'at97-task-row','data-picked':picked===row.run},
              h('button',{type:'button',className:'at35-entry',onClick:()=>jump(row)},
                span('at9-subtle',[row.workspace,row.teamName,format(row.updated)].filter(Boolean).join(' · ')),
                h('strong',null,(row.name||'原成员')+' · '+row.label),
                span('at9-ell',row.title),row.reason&&span('at9-subtle',row.reason),
                span('at9-link',row.title==='此消息已移除'?'查找关联记录 ↖':'定位原问题 ↖')),
              btn('查看进度 ›',()=>jump(row,true),'at9-link at97-view-progress'))),
            rows&&box('at9-links',offset>0&&btn('上一页',()=>change(Math.max(0,offset-20)),'at9-link',busy),
              rows.nextOffset!=null&&btn('下一页',()=>change(rows.nextOffset),'at9-link',busy))))
      }
      function TaskView({sid,data,project:p,approvalOnly=false}){
        const [value,setValue]=useState(null),[issue,setIssue]=useState(''),[version,reload]=useState(0)
        const [busy,setBusy]=useState(false),[memo,setMemo]=useState('')
        const [extra,updateExtra]=useState(''),[stopping,confirmStop]=useState(false)
        useEffect(()=>{
          let disposed=false,timer
          const load=async()=>{
            try{
              const d=await api('detail',{id:p.thread,...(isWorkspace(data)?{session:sid}:{})})
              if(disposed)return
              if(d.run!==p.run||d.id!==p.thread||d.owner!==data.team){
                setIssue('本项目已进入后续轮次。当前仅展示该次任务的原始记录。');setValue(null);return
              }
              setValue(d);setIssue('')
              if(currentRun(d.status))timer=setTimeout(load,2100)
              else if(d.status!==p.status)refresh(sid,true)
            }catch(e){if(!disposed)setIssue(e.message)}
          }
          if(!busy)load()
          return ()=>{disposed=true;clearTimeout(timer)}
        },[sid,p.thread,p.run,p.status,version,busy])
        useEffect(()=>{setMemo('')},[value?.waiting?.slot])
        const d=value?.run===p.run?value:null
        const all=d?.stages||[],assignments=all.filter(n=>n.phase==='执行任务'||n.native)
        const stages=assignments.length?assignments:all
        const done=stages.filter(n=>n.state==='done').length
        const waiting=d?.waiting
        const post=async yes=>{
          if(!waiting||busy||!data.canPost)return
          setBusy(true);setIssue('')
          try{
            await api('approve',{...(isWorkspace(data)?{session:sid}:{}),id:d.id,run:p.run,slot:waiting.slot,revision:d.collab?.revision,round:d.collab?.round,yes,note:memo})
            setMemo('');setValue(null);refresh(sid,true)
          }catch(e){setIssue(e.message)}
          finally{setBusy(false)}
        }
        const manage=async action=>{
          if(busy||!data.group||!data.canPost)return
          setBusy(true);setIssue('')
          try{
            await api(action,{session:sid,id:p.thread,run:p.run,text:extra.trim()})
            updateExtra('');confirmStop(false);reload(v=>v+1);refresh(sid,true)
          }catch(e){setIssue(e.message)}finally{setBusy(false)}
        }
        const reply=!approvalOnly&&data.messages.findLast(m=>m.run===p.run&&m.thread===p.thread&&m.kind==='reply')
        return box('at9-taskBody',
          issue&&box('at9-error',issue,btn('重新读取',()=>reload(v=>v+1),'at9-link')),
          !d&&!issue&&box('at9-subtle','正在读取任务…'),
          d&&!approvalOnly&&box('at9-progress',
            stages.length>0&&box('at9-row',span('at9-fill',d.collab?.paused?'已请求暂停':assignments.length?'成员分工':'执行步骤'),
              h('strong',null,done+' / '+stages.length)),
            stages.length>0&&h('progress',{value:done,max:stages.length,'aria-label':'已完成分工'}),
            ...stages.map(n=>h('div',{key:n.slot,className:'at9-step'},
              box('at9-row',span('at9-dot '+n.state),h('b',{className:'at9-fill'},n.claimed===false?'待认领':n.name),span('at9-subtle',stepState(n))),
              n.todo&&box('at9-small',n.todo),
              metrics(n)&&box('at9-subtle',metrics(n)),failureOf(n)&&box('at9-error',failureOf(n)))),
            !stages.length&&box('at9-subtle',statusName(d.status))),
          waiting&&box('at9-approval',
            h('strong',null,waiting.title),box('at9-plain',waiting.details),
            data.canPost&&box('',h('input',{type:'text',value:memo,disabled:busy,maxLength:3000,'aria-label':'审批备注',placeholder:'审批备注（可选）',onChange:e=>setMemo(e.target.value)}),
              box('at9-row',btn('批准',()=>post(true),'at9-primary',busy),btn('拒绝',()=>post(false),'at9-action',busy)))),
          data.group&&!p.receipt&&d?.status==='running'&&data.canPost&&box('at9-approval',
            h('input',{type:'text',value:extra,onChange:e=>updateExtra(e.target.value),maxLength:4000,disabled:busy,
              placeholder:'补充给 '+p.name+' 的要求','aria-label':'补充要求'}),
            box('at9-links',btn('补充要求',()=>manage('intervene'),'at9-primary',busy||!extra.trim()),
              btn(stopping?'确认停止':'停止执行',()=>stopping?manage('stop'):confirmStop(true),'at9-link',busy),
              stopping&&btn('取消',()=>confirmStop(false),'at9-link',busy))),
          reply?.text&&p.kind!=='mention'&&h('details',{className:'at9-result'},
            h('summary',null,reply.name+' · '+(reply.phase||'回复')),box('at9-plain',reply.text)),
          box('at9-links',
            !approvalOnly&&p.sessionId&&btn('原始会话',()=>ctx.uiWorkspace.openSession(p.sessionId),'at9-link')))
      }
      const codeHint='Git 从 HEAD 创建副本，不含未提交的更改。非 Git 目录使用受限副本。成员仅能用授权的文件工具和队内通信。请先授权 edit 或 write。可自行运行测试，检查差异后手动合入。'
      const trustHint='只对可信项目启用。本机会在临时目录运行含成员改动的 Node 代码，可能访问网络。不会安装依赖。启用后仅验证通过的版本可合入。'
      const repairHint='失败时自动返工并复测一次'
      const option17=(label,on,change,busy,cls,aria=label)=>h('label',null,h('input',{type:'checkbox',className:cls,'aria-label':aria,
        checked:!!on,disabled:busy,onChange:e=>change(e.target.checked)}),label)
      const changeNames={added:'新增',modified:'修改',deleted:'删除'}
      const sourceStates={ready:'待合入',applied:'已合入',rolledback:'已撤销'}
      // A preview is valid in this task and run only. Rendering a diff must
      // never invoke the host markdown renderer, link handlers or HTML.
      function SourceReview({sid,data,busy,act}){
        const t=data.currentTask,d=data.detail
        const [preview,setPreview]=useState(null),[intent,ask]=useState(''),[issue,report]=useState('')
        const [note,write]=useState(''),[loading,wait]=useState(''),[reviewed,mark]=useState(false)
        const files=preview?.files||[],checks=preview?.checks||[],conflicts=preview?.conflicts||[]
        const conflict=conflicts.length>0||files.some(f=>f.conflict)
        const failed=checks.some(c=>c.ok!==true)
        const rollback=preview?.state==='applied'
        const ready=preview?.state==='ready'||preview?.state==='rolledback'
        const action=rollback?'sourceRollback':'sourceApply'
        const label=rollback?'撤销合入':'合入工作区'
        const canRead=!data.denied&&!t.archived&&!data.pending&&data.active!==false&&!t.queued&&
          !['running','recovering'].includes(t.status)
        const allowed=!!(canRead&&mayPost(data)&&t.status==='done'&&
          d.status==='done'&&!t.queued&&!t.paused&&!d.waiting)
        const validation=t.validation||preview?.validation
        const checking=validation?.state==='running'
        const accepted=!validation||validation.current&&validation.state==='passed'&&validation.revision===preview?.revision
        const [repair,allowRepair]=useState(false)
        const [used,consume]=useState(null)
        const canVerify=allowed&&!rollback&&ready&&reviewed&&!conflict&&!preview.truncated&&!!preview.verify?.ticket&&used!==preview.verify.ticket
        const validate=cancel=>act(async()=>{
          if(cancel?!checking:!canVerify||intent!=='verify')return
          ask('');report('')
          try{
            const scope={session:sid,thread:t.thread,run:t.run,windowRevision:archiveVersion(t),confirmed:true}
            if(cancel)await api('sourceCancel',{...scope,checkId:validation.id})
            else{
              consume(preview.verify.ticket)
              await api('sourceVerify',{...scope,mode:repair?'repair':'once',ticket:preview.verify.ticket,revision:preview.revision})
            }
          }catch(e){report((e.message||'验证未启动')+' 请刷新差异。')}
        })
        const reports=d.verifications||[]
        const tone=v=>v.state==='passed'?'at17-ok':v.state==='running'||v.state==='pending'?'at9-subtle':'at9-error'
        const reportBlock=(v,i)=>h('details',{key:v.id,className:'at17-record',open:i===0},
          h('summary',null,'第 '+v.round+' 轮 · 记录 #'+v.id+(i?' · '+v.summary:'')+(v.ended?' · '+format(v.ended):'')),
          ...v.steps.map((s,k)=>h('div',{key:k,className:'at17-step'},
            box('at9-row',h('strong',null,s.name),span(s.ok?'at17-ok':'at9-error',s.ok?'通过':s.issue),
              span('at9-subtle',s.elapsed!=null?s.elapsed+' ms':'',s.total!=null?' · '+s.passed+' / '+s.total+' 通过':'')),
            h('code',null,s.command),
            s.log&&h('details',null,h('summary',null,'查看输出'),h('pre',{className:'at12-diff'},s.log)))))
        const validationBox=(validation||reports.length>0||preview?.verify&&!rollback)&&box('at17-results',
          box('at9-row',h('strong',null,'构建与测试'),
            validation&&span(tone(validation),validation.current?validation.summary:'旧版本记录'),
            checking&&btn('取消验证',()=>validate(true),'at9-link at17-cancel',busy)),
          ...reports.map(reportBlock),
          validation&&preview&&ready&&!checking&&!accepted&&box('at9-subtle','当前版本还没有通过验证，合入已锁定。'),
          ready&&!checking&&preview.verify?.issue&&box('at9-subtle',preview.verify.issue),
          canVerify&&!checking&&preview.verify?.commands&&box('at9-subtle',...preview.verify.commands.map((cmd,k)=>h('code',{key:k},cmd))),
          canVerify&&!checking&&(intent==='verify'?
            box('at9-approval',trustHint,
              d.collab?.canRework&&option17(repairHint,repair,allowRepair,busy,'at17-again'),
              repair&&box('at9-subtle','将提交一次局部返工，产生额外模型调用。'),
              box('at9-links',btn('确认运行',()=>validate(false),'at9-primary at17-confirm',busy),btn('取消',()=>ask(''),'at9-link',busy))):
            btn('构建与测试',()=>{allowRepair(false);ask('verify')},'at9-action at17-verify',busy)),
          ready&&!checking&&used&&used===preview.verify?.ticket&&box('at9-subtle','再次运行前请刷新差异。'))
        const canCommit=allowed&&reviewed&&!!preview?.revision&&files.length>0&&!conflict&&!preview.truncated&&
          (rollback||ready&&!failed&&accepted&&!checking&&!usedPending())
        function usedPending(){return used&&used===preview?.verify?.ticket&&(!validation||validation.id===preview.validation?.id)}
        const request=name=>act(async()=>{
          const read=name==='sourcePreview'
          if(!canRead||!read&&(!canCommit||intent!==name||name!==action))return
          ask('');wait(name);report('');mark(false)
          try{
            const result=await api(name,{session:sid,thread:t.thread,run:t.run,
              ...read?{}:{revision:preview.revision,confirmed:true}})
            if(!['git','copy'].includes(result?.kind)||!Object.hasOwn(sourceStates,result.state)||
              !Array.isArray(result.files)||!Array.isArray(result.conflicts)||!Array.isArray(result.checks)||
              !result.revision||!read&&result.state!==(rollback?'rolledback':'applied'))
              throw Error('无法核对此次操作的状态。')
            setPreview(result);mark(read)
          }catch(e){setPreview(null);report((e.message||'操作未完成。')+' 请重新预览差异，核对工作区状态。')}
          finally{wait('')}
        })
        const tests=(d.stages||[]).filter(s=>typeof s.result==='string'&&s.result.trim()&&(!s.run||s.run===t.run))
        const fileRow=(f,i)=>h('details',{key:f.path,className:'at12-file',open:!!f.conflict||i===0&&files.length===1},
          h('summary',null,span('at9-role',changeNames[f.status]||'变更'),f.path,f.conflict&&span('at9-error',' · 冲突')),
          f.conflict&&box('at9-error',f.conflict),
          f.diff?h('pre',{className:'at12-diff',tabIndex:0,'aria-label':f.path+' 的差异'},f.diff):box('at9-subtle','此文件没有可显示的文本差异。'))
        return h('section',{className:'at12-source','aria-label':'代码任务'},
          box('at9-row',h('strong',null,'代码副本',preview&&' · '+sourceStates[preview.state]),
            btn(loading==='sourcePreview'?'读取中…':preview?'刷新差异':'预览差异',()=>request('sourcePreview'),'at9-action at12-preview',busy||!!loading||!canRead||checking)),
          !preview&&validationBox,
          !canRead&&box('at9-subtle',t.archived?'请先恢复归档任务。':t.queued||currentRun(t.status)?'执行结束后可预览差异。':'请回到当前工作区查看。'),
          !preview&&box('at9-subtle',codeHint),
          issue&&h('div',{className:'at9-error',role:'alert'},issue),
          preview&&h(React.Fragment,null,
            box('at9-subtle',(preview.kind==='git'?'Git · HEAD':'受限副本')+(preview.base?' · '+preview.base.slice(0,12):'')+' · '+files.length+' 个文件'),
            preview.source&&h('details',{className:'at9-subtle'},h('summary',null,'查看副本目录与基线'),box('at9-plain',preview.source),preview.base&&h('code',null,preview.base)),
            conflict&&box('at9-error','存在冲突，请先核对工作区中的更改。',...conflicts.map((v,i)=>h('div',{key:i},v))),
            preview.truncated&&box('at9-error','差异未完整显示，请缩小改动范围后重新预览。'),
            files.length?box('at12-files',...files.map(fileRow)):box('at9-subtle','当前没有文件变更。'),
            box('at12-checks',
              h('strong',null,'JS / JSON 静态语法检查'),
              !checks.length&&box('at9-subtle','没有可用的语法检查结果。'),
              ...checks.map((c,i)=>h('div',{key:i,className:c.ok===true?'at9-subtle':'at9-error'},
                c.ok===true?'通过 · ':'未通过 · ',c.path,c.message&&' · '+c.message)),
              failed&&!rollback&&box('at9-error','修复语法错误并重新预览后才能合入。')),
            validationBox||box('at9-subtle','语法检查不包含项目测试。可自行在副本中运行测试。'),
            tests.length>0&&h('details',{className:'at9-result'},h('summary',null,'成员报告 · '+tests.length+' 条'),
              ...tests.map((s,i)=>h('details',{key:s.slot||i,className:'at9-result'},
                h('summary',null,[s.name,s.phase].filter(Boolean).join(' · ')||'步骤 '+(i+1)),box('at9-plain',s.result)))),
            box('at9-form at12-note',h('label',null,'测试记录（仅本窗口）',
              h('textarea',{rows:2,maxLength:4000,'aria-label':'测试记录',placeholder:'尚未记录。可填写测试命令及实际结果。',value:note,onChange:e=>write(e.target.value)}))),
            !allowed&&box('at9-subtle',t.archived?'此任务已归档。恢复任务后才可操作。':
              t.status==='done'?'当前任务只可查看。':'任务完成后才能合入工作区。'),
            rollback&&box('at9-subtle','继续开发前，请先撤销合入，或另建代码任务。'),
            !reviewed&&box('at9-subtle','再次操作前，请刷新差异。'),
            allowed&&(ready||rollback)&&files.length>0&&(intent===action&&canCommit?
              box('at9-approval',
                h('strong',null,rollback?'确认撤销这次合入？':'确认将这些更改写入工作区？'),
                box('at9-small',directoryName(data)+' · '+files.length+' 个文件'),
                box('at9-subtle',rollback?'将恢复合入前的文件。':'将按预览新增、修改或删除原目录中的文件。'),
                box('at9-links',btn(rollback?'确认撤销':'确认合入',()=>request(action),'at9-primary at12-confirm',busy||!!loading),
                  btn('取消',()=>ask(''),'at9-action at12-cancel',busy||!!loading))):
              btn(loading?'处理中…':label,()=>ask(action),'at9-action at9-wide '+(rollback?'at12-rollback':'at12-apply'),busy||!!loading||!canCommit))))
      }
      const taskRecord=(t,item)=>(!item.thread||item.thread===t.thread)&&(!item.run||item.run===t.run)
      const stageKey=s=>s.stageSlot||s.slot
      const stageName=s=>s.claimed===false?'待认领':s.name||s.phase||'成员'
      const stageStatus=(s,paused=false)=>{
        const hold=(paused&&s.state==='pending'||s.held)&&!['stopping','stopped'].includes(s.state)
        const label=s.archived?'已归档':s.state==='stopping'?'停止中':s.state==='stopped'?'已停止':s.state==='cancelled'?'已取消':
          paused&&s.state==='pending'&&s.claimed!==false?'已暂停':stepState(s)
        return span('at14-status '+(hold?'hold':s.state),label)
      }
      // Dependencies use stable assignment slots, never a mutable assignee or
      // an attempt id. Old plans only have labels, so reject ambiguous matches.
      function taskLayers(rows){
        const entries=rows.map(s=>({s,parents:[],children:[]}))
        const slots=new Map(entries.map(e=>[e.s.slot,e]))
        const labels=new Map(),levels=[],pending=new Set(entries)
        let missing=0
        for(const e of entries){
          const name=e.s.claimed===false?'待认领（原 '+e.s.name+'）':e.s.name
          if(name)labels.set(name,labels.has(name)?null:e)
        }
        for(const e of entries){
          const stable=Array.isArray(e.s.depends)
          for(const id of new Set(stable?e.s.depends:e.s.after||[])){
            const parent=(stable?slots:labels).get(id)
            if(!parent||parent===e){missing++;continue}
            e.parents.push(parent)
          }
        }
        while(pending.size){
          const next=[...pending].filter(e=>e.parents.every(p=>!pending.has(p)))
          // Keep broken legacy plans readable without inventing an order.
          if(!next.length)for(const e of pending){
            missing+=e.parents.filter(p=>pending.has(p)).length
            e.parents=e.parents.filter(p=>!pending.has(p))
            next.push(e)
          }
          for(const e of next){
            pending.delete(e);e.level=levels.length+1
            for(const p of e.parents)p.children.push(e)
          }
          levels.push(next)
        }
        return {levels,slots,missing}
      }
      function taskLayout(rows,width){
        const {levels,slots,missing}=taskLayers(rows)
        const nodes=levels.flat(),cols=Math.max(1,Math.floor((width-14)/119)),height=52
        let y=10,row=0
        for(const layer of levels){
          // Balance rows of wide parallel levels. Overflow stays vertical even
          // inside a narrow DSH split, with a rail reserved on each side.
          const size=Math.ceil(layer.length/Math.ceil(layer.length/cols))
          for(let pos=0;pos<layer.length;pos+=size){
            const group=layer.slice(pos,pos+size),cell=(width-18)/group.length
            for(const [i,e] of group.entries())Object.assign(e,{row,x:9+(i+.5)*cell,y,w:Math.min(308,cell-8),h:height})
            row++;y+=height+(pos+size<layer.length?14:26)
          }
        }
        const edges=[]
        for(const to of nodes)for(const from of to.parents){
          const x=from.x,top=from.y+height,tx=to.x,end=to.y-2
          let path='M'+x+' '+top
          if(to.row===from.row+1)path+=' C'+x+' '+(top+15)+' '+tx+' '+(end-15)+' '+tx+' '+end
          else{
            // Route long edges outside the boxes in intervening rows.
            const rail=x+tx<=width?6:width-6,dir=rail<x?1:-1
            path+=' v2 q0 5 '+(-5*dir)+' 5 H'+(rail+5*dir)+' q'+(-5*dir)+' 0 '+(-5*dir)+' 5 V'+(end-13)+
              ' q0 5 '+(5*dir)+' 5 H'+(tx-5*dir)+' q'+(5*dir)+' 0 '+(5*dir)+' 5 V'+end
          }
          edges.push({from,to,d:path+' m-3 -4 3 4 3 -4'})
        }
        return {nodes,slots,edges,missing,width,height:y-16,depth:levels.length}
      }
      const clockTime=v=>v?new Date(v).toLocaleTimeString('zh-CN',{hour12:false}):''
      const recordDate=v=>v?stamp(v)+' '+clockTime(v):''
      const stageFields=items=>h('dl',{className:'at14-stats'},...items.filter(([,v])=>!!v).map(([name,v])=>
        h(React.Fragment,{key:name},h('dt',null,name),h('dd',null,v))))
      const fold=(key,title,count,...children)=>h('details',{className:'at14-fold at14-'+key},
        h('summary',null,title,count!=null&&span('at9-count',count)),...children)
      const reportOf=s=>h(React.Fragment,null,
        s.result&&box('at14-record',s.result),s.resultTruncated&&box('at9-subtle','正文仅显示部分内容，可到成员会话查看完整结果。'))
      const toolLabels={running:'调用中',done:'已完成',failed:'调用失败',denied:'已拒绝',interrupted:'已中断'}
      const readTools=['read','read_image','glob','grep'],writeTools=['write','edit']
      const safeLocalPath=path=>typeof path==='string'&&!!path&&!/^(?:[\\/]|~)|[:\u0000-\u001f]|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(path)
      function stageCalls(t,d,s){
        const calls=(d.tools||[]).filter(e=>taskRecord(t,e)&&e.agent===s.agent&&e.slot===stageKey(s))
        if(calls.length)return calls
        // Unversioned audits can span multiple runs in the same task. Only
        // attribute a tool inside this exact, recorded execution interval.
        const {started,ended,elapsedMs}=s.stats||{},end=ended??(started+elapsedMs)
        if(!started||!Number.isFinite(end))return []
        const actions={'调用工具':'已调用','工具完成':'已完成','拒绝工具':'已拒绝','工具未成功':'调用失败'}
        return (d.audit||[]).flatMap(e=>{
          if(!taskRecord(t,e)||e.ts<started||e.ts>end||!e.ts||!Object.hasOwn(actions,e.action)||
            ![s.agent,s.name].includes(e.actor)||!e.actor)return []
          const name=String(e.detail||'').match(/^[a-zA-Z_][\w.-]{0,119}(?=\s|$)/)?.[0]
          return name?[{name,started:e.ts,audit:actions[e.action]}]:[]
        })
      }
      function callLog(calls){
        if(!calls.length)return box('at9-subtle','这个步骤暂无工具记录。')
        return h('ol',{className:'at14-calls'},...calls.map((e,i)=>h('li',{key:i},
          box('at9-row',h('time',null,clockTime(e.started)),h('code',{className:'at9-fill'},e.name),
            span(['failed','denied','interrupted'].includes(e.state)?'at9-error':'at9-subtle',e.audit||toolLabels[e.state]||'待核对')),
          e.started&&e.ended&&span('at9-subtle',elapsed(e.ended-e.started)),
          e.state!=='denied'&&(readTools.includes(e.name)||writeTools.includes(e.name))&&safeLocalPath(e.path)&&box('at9-subtle',e.path))))
      }
      function stageRecord(t,d,s){
        const calls=stageCalls(t,d,s)
        return h('details',{className:'at14-fold',key:s.slot,'data-stage':s.slot},
          h('summary',null,[s.round&&'第 '+s.round+' 轮',s.version&&'第 '+s.version+' 版',s.name,s.phase].filter(Boolean).join(' · '),' ',stageStatus(s)),
          box('at9-subtle',[recordDate(s.stats?.started||s.ts),metrics(s),s.attempt&&'尝试 '+s.attempt+' 次'].filter(Boolean).join(' · ')),
          s.todo&&box('at9-plain',s.todo),failureOf(s)&&box('at9-error',failureOf(s)),reportOf(s),
          calls.length>0&&fold('tools','工具记录',calls.length,callLog(calls)))
      }
      const mailKinds={support:'求助',question:'提问',followup:'追问',answer:'答复'}
      function taskDialogues(letters){
        const groups=new Map()
        for(const m of letters){
          const key=JSON.stringify([m.round,m.dialogId||m.replyTo||m.mailId||m.seq||m.time])
          if(!groups.has(key))groups.set(key,[])
          groups.get(key).push(m)
        }
        return [...groups.entries()].reverse().map(([key,items])=>{
          const first=items[0],last=items.at(-1)
          const turns=Math.max(0,...items.map(m=>m.turn||0))
          return h('details',{key,className:'at14-thread','data-dialog':first.dialogId},
            h('summary',null,[first.round&&'第 '+first.round+' 轮',
              (first.name||'成员')+' → '+(first.to||'成员'),first.intent==='support'?'求助':'讨论',turns>1&&turns+' 轮问答',
              last.delivery].filter(Boolean).join(' · ')),
            h('ol',{className:'at14-letters'},...items.map((m,i)=>{
              const type=m.intent||(m.replyTo?'answer':'question')
              return h('li',{className:type,key:m.seq||m.mailId||i},
                box('at14-by',span('at9-role',(m.turn?'第 '+m.turn+' 问 · ':'')+(mailKinds[type]||'消息')),
                  h('strong',null,m.name||'成员',m.to&&' → '+m.to),h('time',null,tick(m.time))),
                box('at9-plain',m.text),m.delivery&&box('at9-subtle',m.delivery,m.deliveryReason&&' · '+m.deliveryReason))
            })))
        })
      }
      function stageDetails({data:tdata,files,letters,download},entry,select,controls,heading){
        const t=tdata.currentTask,d=tdata.detail,s=entry.s,stats=s.stats||{}
        const calls=stageCalls(t,d,s)
        const observed=names=>[...new Set(calls.filter(e=>e.state==='done'&&names.includes(e.name)&&safeLocalPath(e.path))
          .map(e=>e.path))].join('\n')
        const directory=safeLocalPath(s.outputPath)&&s.outputPath.replace(/\/+$/,'')
        const artifacts=directory?files.filter(f=>f.path.startsWith(directory+'/')):[]
        // A stable assignment may pass through several people. A replacement
        // only inherits the earlier evidence, never the previous worker's mail.
        const history=(d.stageHistory||[]).filter(r=>taskRecord(t,r)&&r.slot!==stageKey(s)&&
          r.phase==='执行任务'&&(r.assignmentSlot?r.assignmentSlot===s.slot:
            r.slot===s.slot||r.version&&r.slot===s.slot.replace(/-\d+$/,'-'+r.version))).reverse()
        const matches=(id,slot,version)=>!!id&&s.agent===id&&(!slot||s.slot===slot)&&(!version||s.version===version)
        const mail=letters.filter(m=>matches(m.agentId,m.fromSlot,m.fromVersion)||matches(m.toId,m.toSlot,m.toVersion))
        const peers=mail.filter(m=>m.kind==='peer'),other=mail.filter(m=>m.kind!=='peer'&&m.text!==s.result)
        const route=(title,items)=>items.length>0&&box('at14-route',span('at9-subtle',title),
          ...items.map(e=>h('button',{type:'button',className:'at9-link',key:e.s.slot,title:e.s.todo||e.s.phase,
            onClick:()=>select(e)},stageName(e.s))))
        return h('section',{className:'at14-inspector','aria-label':'步骤详情',key:stageKey(s)},
          h('div',{className:'at14-title',ref:heading},
            h('strong',null,s.claimed===false?'待认领 · 原 '+s.name:stageName(s)),stageStatus(s,d.collab?.paused),
            h('button',{type:'button',className:'at9-icon at14-close',title:'收起步骤','aria-label':'收起步骤',onClick:()=>select(null)},glyph('x'))),
          box('at9-plain',s.todo||s.phase),
          failureOf(s)&&box('at9-error',failureOf(s)),
          s.archived&&box('at9-subtle','前一轮的交付，仅供查阅。'),
          s.state==='stopping'&&box('at9-subtle','正在等待原请求退出。其他独立步骤继续执行。'),
          s.state==='stopped'&&box('at9-subtle','此步骤已停止，依赖它的步骤将等待重试或改派。'),
          s.held&&box('at9-subtle','当前请求会正常结束，恢复后再安排后续工作。'),
          controls,
          route('依赖',entry.parents),route('下游',entry.children),
          stageFields([['执行记录',[s.round&&'第 '+s.round+' 轮',s.version&&'第 '+s.version+' 版',s.attempt&&'尝试 '+s.attempt+' 次'].filter(Boolean).join(' · ')],
            ['模型',[s.provider,s.model].filter(Boolean).join(' / ')],['开始',recordDate(stats.started)],['结束',recordDate(stats.ended)],
            ['耗时',elapsed(stats.elapsedMs)],['用量',tokensLabel(stats.tokens)]]),
          (s.result||s.resultTruncated)&&fold('result','执行结果',null,reportOf(s)),
          fold('tools','工具记录',calls.length,callLog(calls),
            calls.some(e=>e.audit)&&box('at9-subtle','旧记录来自执行时段内的审计事件。'),
            d.tools?.length>=100&&box('at9-subtle','仅包含本次运行最近 100 条工具记录。')),
          fold('scopes','读写范围',null,
            stageFields([['计划写入',s.writeScopes?.join('\n')||'未声明'],['读取记录',observed(readTools)||'暂无记录'],
              ['写入记录',observed(writeTools)||'暂无记录'],['交付目录',directory]]),
            s.conflicts?.length>0&&box('at9-error','写入范围重叠，将错开执行。',...s.conflicts.map((v,i)=>h('div',{key:i},v))),
            box('at9-subtle','计划范围仅用于排期。读写记录只列出已成功调用的本地文件工具路径。')),
          fold('files','交付文件',artifacts.length,artifacts.length?box('at10-files',...artifacts.map(download)):
            box('at9-subtle',directory?'本版交付目录内尚无文件。':'未记录专属目录，请查看下方的任务文件。')),
          fold('history','历史版本',history.length,history.length?history.map(r=>stageRecord(t,d,r)):box('at9-subtle','暂无更早版本。')),
          fold('dialogs','成员消息',peers.length+other.length,...taskDialogues(peers),
            ...other.map((m,i)=>h('details',{key:m.seq||i,className:'at14-thread'},h('summary',null,
              [m.kind==='user'?'我':m.name||'成员',m.to&&'→ '+m.to,m.delivery||m.phase,tick(m.time)].filter(Boolean).join(' ')),
              box('at9-plain',m.text),m.deliveryReason&&box('at9-subtle',m.deliveryReason))),
            !peers.length&&!other.length&&box('at9-subtle','暂无成员往来。')))
      }
      const stageOps={stop:'停止此步骤',retry:'重试此步骤',assign:'改派',claim:'认领',scopes:'修改写入范围',rework:'局部返工'}
      function useStageControls({data,base,busy,act,allow},entry,layout){
        const [form,edit]=useState(null),[feedback,report]=useState(null),live=useRef(null)
        const s=entry?.s,t=data.currentTask,d=data.detail,c=d.collab||{}
        const editable=!!(s&&!s.archived&&s.phase==='执行任务'&&s.agent&&allow&&!t.queued&&c.enabled&&
          c.round!=null&&c.revision!=null&&base.windowRevision!=null&&t.status!=='recovering')
        const stopped=s?.state==='stopped',pending=s?.state==='pending'&&s.canAssign&&!s.attempt
        const ids=stopped&&s.canReassign?s.workerCandidates:pending?s.candidates:null
        const candidates=data.members.filter(a=>a.enabled&&!a.isLeader&&a.id!==data.leader&&ids?.includes(a.id))
        const identity=JSON.stringify([base.session,base.thread,base.run,s?.slot])
        const signature=JSON.stringify([identity,base.windowRevision,c.round,c.revision,s?.agent,s?.stageSlot,s?.revision,
          s?.version,s?.held,s?.claimed,s?.state,editable,s?.canAssign,s?.canStop,s?.canRetry,s?.canReassign,c.canPause,c.canRework,
          t.status,s?.attempt,candidates.map(a=>[a.id,a.name])])
        onLayout(()=>{
          live.current={signature,form}
          return ()=>{live.current=null}
        },[signature,form])
        useEffect(()=>{edit(null);report(null)},[identity,editable])
        if(!s)return null
        const active=s.state==='running',held=s.held
        const claim=s.claimed===false,assign=claim?'claim':'assign'
        const canHold=c.canPause&&!claim&&(active||s.state==='pending'||held&&s.state==='done')
        const canRework=c.canRework&&!claim&&s.state==='done'&&t.status==='done'&&!layout.missing
        const possible={hold:canHold,stop:active&&s.canStop,retry:stopped&&s.canRetry,assign:!claim&&candidates.length>0,
          claim:claim&&pending&&candidates.length>0,scopes:pending,rework:canRework}
        const opened=form?.identity===identity&&editable?form:null
        const op=opened?.op,target=opened?.target,reason=opened?.text.trim()
        const stale=opened&&(opened.signature!==signature||!possible[op])
        const assigning=op==='assign'||op==='claim'
        const valid=!!opened&&!stale&&(!assigning||candidates.some(a=>a.id===target))&&(op!=='rework'||!!reason)
        const submit=action=>act(async()=>{
          if(!editable||!possible[action]||busy||live.current?.signature!==signature||live.current.form!==form||
            action!=='hold'&&(!valid||action!==op))return
          const params={...base,slot:s.slot,agent:s.agent}
          let name='worker'
          if(action==='hold'){name='hold';params.paused=!held}
          else if(action==='rework'){name='rework';params.text=reason}
          else{
            if(pending)name='control'
            params.op=action
            if(assigning)params.target=target
            if(action==='scopes')params.writeScopes=cleanRows(reason)
          }
          try{
            await api(name,params)
            edit(null);report({identity,text:action==='hold'?(held?'已解除此步骤的暂停。':'已请求暂停，当前调用会先完成。'):
              action==='stop'?'已请求停止，正在核对执行状态。':stageOps[action]+'已提交。'})
          }catch(e){report({identity,error:true,text:e.message||'操作未完成，请刷新后重试。'})}
        })
        const open=key=>{
          report(null)
          edit({identity,signature,op:key,target:'',text:key==='scopes'?(s.writeScopes||[]).join('\n'):''})
        }
        const action=(key,icon,title=stageOps[key])=>possible[key]&&btn(span('at9-row',glyph(icon),title),
          key==='hold'?()=>submit('hold'):()=>open(key),'at9-action at14-'+(key==='hold'?'pause':key==='scopes'?'edit-scope':key),busy)
        const downstream=new Set([entry])
        for(const e of downstream)for(const child of e.children)if(!child.s.archived)downstream.add(child)
        const exchange=op==='assign'&&pending&&layout.nodes.find(e=>!e.s.archived&&e.s.claimed!==false&&e.s.agent===target)
        return h(React.Fragment,null,
          editable&&Object.values(possible).some(Boolean)&&!opened&&box('at14-actions',
            action('hold',held?'play':'pause',held?'继续此步骤':'暂停此步骤'),
            action('stop','stop'),action('retry','reset'),action(assign,'team'),action('rework','reset'),action('scopes','folder')),
          opened&&box('at9-form at10-compose at14-form',
            h('strong',null,stageOps[op],' · ',stageName(s)),
            stale?box('at9-error','任务状态或分工已变化，请取消后重新核对。'):h(React.Fragment,null,
              op==='stop'&&box('at9-small','将中止当前请求，取消尚未处理的成员往来。已写入的文件保留，其他独立步骤继续。原请求退出后可重试或改派。'),
              (op==='retry'||op==='assign'&&stopped)&&box('at9-small','此步骤会重新执行，保留已写入的文件。请先核对是否存在重复写入风险。'),
              assigning&&h('label',null,'接手成员',opts([['','请选择成员'],...candidates.map(a=>[a.id,a.name])],target,
                id=>edit({...opened,target:id}),'接手成员')),
              exchange&&box('at9-small','两位成员将互换尚未开始的任务。'),
              op==='rework'&&box('at9-small','将重新执行 '+[...downstream].map(e=>stageName(e.s)).join('、')+' 的分工并重新验收，产生新的模型调用。'),
              op==='rework'&&t.code&&box('at9-subtle','如已合入工作区，请先撤销合入或新建代码任务。'),
              (op==='rework'||op==='scopes')&&h('label',null,op==='rework'?'返工要求':'计划写入的相对路径',
                h('textarea',{rows:3,maxLength:op==='rework'?4000:4816,'aria-label':op==='rework'?'返工要求':'写入范围',disabled:busy,
                  value:opened.text,onChange:e=>edit({...opened,text:e.target.value}),
                  placeholder:op==='rework'?'说明需要修改的内容和验收要求…':'每行一个文件或目录，最多 16 项'}))),
            box('at9-links',!stale&&btn('确认'+stageOps[op],()=>submit(op),'at9-primary at14-confirm',busy||!valid),
              btn('取消',()=>{edit(null);report(null)},'at9-action at14-cancel',busy))),
          feedback?.identity===identity&&h('div',{className:feedback.error?'at9-error':'at9-subtle',
            role:feedback.error?'alert':'status'},feedback.text))
      }
      function useTaskBoard(props){
        const {data,stages,plan,letters}=props,t=data.currentTask,d=data.detail,c=d.collab||{}
        const [width,size]=useState(320),[selected,pick]=useState(null),[full,expand]=useState(false)
        const surface=useRef(null),heading=useRef(null),focus=useRef(null)
        const [clipped,clip]=useState(true)
        const rows=plan.length?plan:stages,visible=rows.length>0
        const context=JSON.stringify([props.sid,t.thread,t.run])
        const layout=taskLayout(rows,width),entry=selected?.context===context?layout.slots.get(selected.slot):null
        const controls=useStageControls(props,entry,layout)
        onLayout(()=>{
          const el=surface.current
          if(!el)return
          const resize=()=>{
            if(el.clientWidth>0)size(el.clientWidth)
            if(!full&&el.clientHeight>0)clip(el.scrollHeight>el.clientHeight+1)
          }
          resize()
          if(typeof ResizeObserver==='undefined')return
          const observer=new ResizeObserver(resize)
          observer.observe(el)
          return ()=>observer.disconnect()
        },[visible,layout.height,full])
        onLayout(()=>{
          if(!entry)return
          focus.current?.scrollIntoView?.({block:'nearest',inline:'nearest'})
          heading.current?.scrollIntoView?.({block:'nearest',inline:'nearest'})
        },[selected?.slot,context])
        if(!visible)return null
        const select=e=>pick(e&&{context,slot:e.s.slot})
        const done=rows.filter(s=>s.state==='done').length,running=rows.filter(s=>s.state==='running').length
        const extra=(d.stageHistory||stages).filter(s=>taskRecord(t,s)&&plan.length&&s.phase!=='执行任务').reverse()
        const peers=letters.filter(m=>m.kind==='peer')
        const nodes=layout.nodes.map(e=>{
          const {s}=e,chosen=e===entry,related=entry&&(e.parents.includes(entry)||e.children.includes(entry))
          const title=[stageName(s),s.todo||s.phase,metrics(s),failureOf(s)].filter(Boolean).join(' · ')
          return h('button',{key:s.slot,type:'button',className:'at14-node'+(related?' related':''),title,
            'aria-expanded':chosen,'data-level':e.level,'data-slot':s.slot,'data-state':s.state,
            style:{left:100*(e.x-e.w/2)/width+'%',top:e.y,width:100*e.w/width+'%',height:e.h},
            ref:chosen?focus:null,onClick:()=>select(chosen?null:e)},
            span('at9-row',h('b',{className:'at9-fill at9-ell'},stageName(s)),stageStatus(s,c.paused)),
            span('at9-ell at14-todo',s.todo||s.phase))
        })
        const lines=layout.edges.map(({from,to,d})=>{
          const selected=entry&&(entry===from||entry===to)
          return h('path',{className:'at14-edge'+(selected?' active':''),key:JSON.stringify([from.s.slot,to.s.slot]),
            'data-from':from.s.slot,'data-to':to.s.slot,d})
        })
        const problems=rows.filter(s=>!s.archived&&['stopped','stopping','failed','invalid','blocked'].includes(s.state))
        return h('section',{className:'at9-progress at14-board','aria-label':'任务进度与依赖'},
          h('h3',null,glyph('branch'),plan.length?'任务拓扑':'执行步骤',c.round&&span('at9-subtle','第 '+c.round+' 轮'),
            span('at9-count','完成 '+done+' / '+rows.length)),
          h('progress',{value:done,max:rows.length,'aria-label':'已完成分工'}),
          box('at14-caption at9-subtle',
            span('',[layout.depth>1?layout.depth+' 层依赖':layout.missing?'依赖待核对':rows.length>1?'无前置依赖':'',
              running?running+' 项执行中':'',c.limit&&'并行上限 '+c.limit].filter(Boolean).join(' · ')),
            layout.height>205&&(full||clipped)&&btn(full?'收起全图':'展开全图',()=>expand(!full),'at9-link at14-expand')),
          h('div',{className:'at14-graph',ref:surface,tabIndex:0,role:'group','aria-label':'选择步骤查看详情，箭头指向下游',
            style:full?{maxHeight:'none'}:undefined},
            h('div',{className:'at14-map',style:{height:layout.height}},
              h('svg',{className:'at14-lines','aria-hidden':true,viewBox:'0 0 '+width+' '+layout.height,preserveAspectRatio:'none'},...lines),
              ...nodes)),
          layout.missing>0&&box('at9-error','有 '+layout.missing+' 条依赖无法核对，已隐藏相关连线。'),
          problems.length>0&&box('at14-route',span('at9-subtle','需关注'),
            ...problems.map(s=>h('button',{type:'button',className:'at9-link',key:s.slot,onClick:()=>select(layout.slots.get(s.slot))},
              stageName(s),stageStatus(s)))),
          entry?stageDetails(props,entry,select,controls,heading):box('at14-caption at9-subtle',
            layout.edges.length?'箭头指向下游，点击节点查看执行记录。':'点击节点查看执行记录。'),
          peers.length>0&&fold('dialogs','成员沟通',peers.length,...taskDialogues(peers)),
          extra.length>0&&fold('timeline','规划、答疑与验收',extra.length,...extra.map(s=>stageRecord(t,d,s))))
      }
      function WindowContent({sid,data,options,nav,busy,act,archive}){
        const t=data.currentTask,d=data.detail,c=d.collab||{},waiting=d.waiting
        const [adding,show]=useState(!!options?.supplement),[draft,write]=useState(''),[target,pick]=useState('')
        const [note,memo]=useState(''),[confirm,ask]=useState(''),[feedback,tell]=useState('')
        const input=useRef(null),pending=useRef(null),locked=useRef(null)
        const stamp=windowStamp(data),running=currentRun(t.status)
        const allow=!!stamp&&!t.archived&&mayPost(data)&&!data.pending&&data.active!==false&&
          d.id===t.thread&&d.run===t.run&&d.owner===data.team&&t.bindingId===data.bindingId&&(!t.session||t.session===sid)
        const base={session:sid,id:t.thread,...stamp}
        const toggle=value=>{
          show(value);tell('')
          if(value)requestAnimationFrame(()=>input.current?.focus())
        }
        useEffect(()=>{if(options?.supplement)toggle(true)},[nav,options?.supplement])
        useEffect(()=>{memo('');ask('')},[t.run,waiting?.slot,archiveVersion(t)])
        const post=(name,params)=>act(async()=>{
          await api(name,{...base,...params})
          ask('');memo('');tell(name==='hold'&&params.paused?'已请求暂停，执行中的调用会先完成。':'')
        })
        const follow=()=>act(async()=>{
          const text=draft.trim()
          if(!canFollow(data)||!text)return
          if(locked.current&&locked.current!==JSON.stringify(stamp))
            throw Error('任务或分工已变化。请核对要求后点击「沿用草稿」。')
          const body={...base,text,target:target||undefined}
          const signature=JSON.stringify(body)
          if(pending.current?.signature!==signature)pending.current={signature,id:newMessageId()}
          const res=await api('followTask',{...body,requestId:pending.current.id})
          if(res.thread!==t.thread)throw Error('未能核对本次补充，请刷新查看进度。')
          pending.current=null;locked.current=null;show(false);write('');pick('')
          tell(res.run!==t.run?'已提交新一轮任务。':'补充要求'+(res.delivery||'已提交')+'。')
        })
        const stages=(d.stages||[]).filter(s=>taskRecord(t,s)),plan=stages.filter(n=>n.phase==='执行任务')
        const targets=data.members.filter(a=>taskMember(data,a))
        const stale=locked.current&&locked.current!==JSON.stringify(stamp)
        const records=(d.messages||[]).filter(m=>taskRecord(t,m)&&m.run===t.run&&['reply','peer','notice','user','intervention'].includes(m.kind))
        const files=(d.files||[]).filter(f=>taskRecord(t,f)&&safeLocalPath(f.path))
        const download=f=>h('button',{className:'at9-link at9-row',key:f.path,type:'button',title:f.path+' · '+bytes(f.size),
          disabled:busy||f.size>16777216,onClick:()=>act(async()=>{
            const file=await api('download',{id:t.thread,path:f.path,session:sid})
            const el=document.createElement('a')
            const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(file.data),c=>c.charCodeAt(0))],{type:'application/octet-stream'}))
            el.href=url;el.download=file.name;el.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
          })},glyph('clip'),span('at9-ell',f.path),f.size>16777216?'超过 16 MB':'下载')
        const board=useTaskBoard({sid,data,base,allow,busy,act,stages,plan,files,letters:records,download})
        const letters=records.filter(m=>!stages.length||m.kind!=='peer').reverse()
        const latestReply=letters.find(m=>m.kind==='reply')
        const delivery=m=>h('details',{key:m.seq||m.time,className:'at9-result at10-letter'},
          h('summary',null,(m.kind==='notice'?'进度':m.kind==='user'||m.kind==='intervention'?'我':m.name||'成员')+
            (m.to?' → '+m.to:'')+' · '+(m.delivery||m.phase||tick(m.time))),
          box('at9-plain',m.text),m.deliveryReason&&box('at9-subtle',m.deliveryReason))
        return h('section',{className:'at10-window'},
          box('at9-row at10-summaryRow',span('at9-state '+t.status,taskState(t)),span('at9-subtle at9-ell',t.updated&&format(t.updated))),
          h('h2',null,t.title),
          t.queued&&box('at9-empty','等待前面的任务释放名额。当前并行上限 '+t.limit+' 项。'),
          t.archived?btn('恢复此任务',()=>archive(t),'at9-action at9-wide at10-archive',busy):
          allow&&box('at10-actions',
            canFollow(data)&&btn(adding?'收起补充':running?'补充要求':'继续任务',()=>toggle(!adding),'at9-primary at10-supplement',busy),
            c.canPause&&btn(c.paused?'解除暂停':'暂停任务',()=>post('hold',{paused:!c.paused}),'at9-action at10-hold',busy),
            running&&t.status!=='recovering'&&btn('停止',()=>ask('stop'),'at9-link at10-stop',busy),
            !running&&d.resumable&&btn('恢复执行',()=>ask('resume'),'at9-action at10-resume',busy),
            !running&&!t.queued&&btn('归档',()=>archive(t),'at9-link at10-archive',busy)),
          confirm&&allow&&box('at9-approval',
            confirm==='stop'?'确认停止这一项任务？已经写入的内容会保留。':'请先确认上一步没有重复写入的风险，再恢复未完成的步骤。',
            box('at9-links',btn(confirm==='stop'?'确认停止':'确认恢复',()=>post(confirm,{}),'at9-primary at10-execute',busy),
              btn('取消',()=>ask(''),'at9-action',busy))),
          feedback&&box('at9-subtle',feedback),
          adding&&canFollow(data)&&box('at9-form at10-compose',
            h('label',null,'交给谁',opts([['','本任务负责人'],...targets.filter(a=>a.id!==data.leader).map(a=>[a.id,'@'+a.name])],target,id=>{
              if(!locked.current)locked.current=JSON.stringify(stamp)
              pick(id)
            },'接收成员')),
            h('label',null,running?'补充要求':'继续本任务',h('textarea',{rows:4,ref:input,maxLength:running?4000:16000,
              value:draft,disabled:busy,'aria-label':'补充要求',placeholder:running?'补充本次执行的具体要求…':'输入下一轮的具体要求…',
              onChange:e=>{if(!locked.current)locked.current=JSON.stringify(stamp);write(e.target.value)}})),
            stale&&box('at9-error','分工或轮次已变，请重新核对。',
              btn('沿用草稿',()=>{locked.current=JSON.stringify(stamp);pick('');tell('已按当前轮次更新，请核对收件人。')},'at9-link')),
            btn(running?'发送补充':'开始下一轮',follow,'at9-primary at10-follow',busy||stale||!draft.trim()||!!target&&!targets.some(a=>a.id===target))),
          waiting&&box('at9-approval',h('strong',null,waiting.title),box('at9-plain',waiting.details),
            allow&&box('',h('input',{type:'text',value:note,disabled:busy,maxLength:3000,'aria-label':'审批备注',placeholder:'审批备注（可选）',
              onChange:e=>memo(e.target.value)}),
              box('at9-row',btn('批准',()=>post('approve',{slot:waiting.slot,yes:true,note}),'at9-primary at10-approve',busy),
                btn('拒绝',()=>post('approve',{slot:waiting.slot,yes:false,note}),'at9-action at10-reject',busy)))),
          t.code===true&&h(SourceReview,{key:[sid,t.thread,t.run,t.status,archiveVersion(t)].join('/'),sid,data,busy,act}),
          board,
          latestReply?.text&&box('at10-output',h('h3',null,t.status==='done'?'任务交付':'最新回复'),
            box('at9-subtle',latestReply.name,' · ',latestReply.phase||tick(latestReply.time)),
            box('at9-plain',latestReply.text)),
          files.length>0&&box('at10-files',h('h3',null,'任务文件',span('at9-count',files.length)),...files.map(download)),
          letters.some(m=>m!==latestReply)&&h('h3',null,'本轮消息'),
          ...letters.filter(m=>m!==latestReply).map(delivery))
      }
      function Knowledge({sid,data,remember,summarize,nav}){
        const [open,toggle]=useState(false),[list,update]=useState([]),[draft,edit]=useState(null)
        const [issue,report]=useState(''),[pending,wait]=useState(false),[query,search]=useState('')
        const [chosen,pick]=useState(null),[batch,preview]=useState(null),[matches,found]=useState(null)
        const messages=(data.group||[]).filter(m=>/^[ua]:/.test(m.key)&&!m.deleted&&m.text)
        const [suggestions,suggest]=useState(null),[notice,tell]=useState('')
        const root=useRef(null),lock=useRef(false)
        const identity={session:sid,team:data.team,bindingId:data.bindingId}
        const people=data.members.filter(a=>a.enabled)
        const audience=n=>n.public?'🌐 全部工作区可见':n.scope==='team'?'本工作区':n.scope==='member'?'仅本群 · '+(people.find(a=>a.id===n.member)?.name||'原成员'):'仅本群'
        const original=source=>source&&data.group?.find(m=>m.key===source.key&&m.run===source.run&&!m.deleted&&!m.edited)
        const reference=source=>{
          const m=original(source)
          if(!m)return null
          return h('details',{className:'at45-source'},
            h('summary',null,source.author+' · '+stamp(source.time)+' '+tick(source.time)+' · 查看原回复'),
            box('at9-plain',m.text))
        }
        const start=value=>{edit(value);report('');tell('')}
        const load=async payload=>{
          if(lock.current)return
          lock.current=true;wait(true);report('');tell('')
          try{
            if(payload?.op==='downloadFile'){
              const file=await api('groupMemory',{...payload,...identity})
              if(root.current)tell(await saveDelivery(root.current.ownerDocument,file,atob(file.data),'download',()=>!!root.current,new AbortController().signal))
              return
            }
            if(payload?.op==='previewFiles'){
              preview(null)
              const files=payload.files
              if(!files.length)return
              if(files.length>12||files.some(f=>f.size>2097152)||files.reduce((n,f)=>n+f.size,0)>8388608)
                throw Error('最多 12 份，每份不超过 2 MB，合计不超过 8 MB。')
              const inputs=await Promise.all(files.map(async f=>({name:f.name,data:await readAttachment(f)})))
              const {items}=await api('groupMemory',{op:'previewFiles',files:inputs,...identity})
              preview({inputs,items})
              return
            }
            if(payload?.op==='summary'||payload?.op==='excerpt'){
              const summary=await api('groupMemory',{op:payload.op,keys:chosen,...identity})
              pick(null);start({...fresh(),...summary,category:'conversation'})
              return
            }
            if(payload?.op==='suggest'){
              const result=await api('groupMemory',{op:'suggest',...identity})
              suggest(result.items)
              return
            }
            suggest(null)
            if(payload){
              await api('groupMemory',{...payload,...identity,confirmed:true})
              edit(null);search('');preview(null)
              tell({importFiles:'已导入 '+(payload.files?.length||0)+' 份文档，仅当前工作区可见。',share:'已更新共享范围。',save:'已保存到知识库。',pause:'已停用，后续不再提供此条。',resume:'已启用。',delete:'已删除。'}[payload.op])
            }
            const result=await api('groupNotes',identity)
            update(result.items)
          }catch(e){report(e.message||'请刷新后再试。')}
          finally{lock.current=false;wait(false)}
        }
        const fresh=(text='')=>({op:'save',scope:'team',title:'',text})
        useEffect(()=>{
          if(!remember)return
          const m=data.group.find(x=>x.key===remember&&!x.deleted)
          if(!m)return
          toggle(true);preview(null)
          if(summarize){
            const origin=teamRounds37(data).owners.get(m.key)?.prompt?.key
            pick(messages.filter(x=>x.key===m.key||x.key===origin).map(x=>x.key))
            start(null)
          }else{pick(null);start(fresh(messageText(m)))}
          const timer=requestAnimationFrame(()=>root.current?.scrollIntoView?.({block:'nearest'}))
          return ()=>cancelAnimationFrame(timer)
        },[remember,summarize,nav])
        useEffect(()=>{if(open)load()},[open])
        const needle=query.trim().normalize('NFKC').toLowerCase()
        useEffect(()=>{
          found(null)
          if(!open||!needle||!list.some(n=>n.category==='uploads'))return
          let current=true
          const timer=setTimeout(async()=>{
            try{
              const result=await api('groupNotes',{...identity,query:query.trim()})
              if(current)found({needle,items:result.items})
            }catch(e){if(current)report(e.message)}
          },260)
          return ()=>{current=false;clearTimeout(timer)}
        },[open,query,list])
        const change=fields=>edit({...draft,...fields})
        const saving=draft?.op==='save'
        const action={share:draft?.public?'共享至全部工作区':'取消共享',delete:'删除',pause:'停用',resume:'启用',save:'保存'}[draft?.op]
        const submit=()=>{
          const {op,id,version,title,text,scope,member,source}=draft
          return load({op,...(op==='share'||!id&&draft.public)&&{public:!!draft.public},...!id&&{category:draft.category},
            ...id&&{id,version},...saving&&{title,text,scope,...member&&{member},...!id&&source&&{source}}})
        }
        const missing=draft?.source&&draft.op!=='delete'&&!original(draft.source)
        const folders={notes:'工作区笔记',uploads:'上传文档',conversation:'主会话总结',sessions:'会话笔记',members:'成员经验','browser/controls':'浏览器验收 / 控件映射','browser/reviews':'浏览器验收 / 问题复盘',shared:'🌐 公共知识'}
        const folder=n=>n.public?'shared':n.category||'notes'
        const filtered=(matches?.needle===needle?matches.items:list).filter(n=>(n.title+' '+n.text).normalize('NFKC').toLowerCase().includes(needle))
        const choices=suggestions?.filter(n=>original(n.source))
        return h('section',{ref:root,className:'at18-board at26-fields','aria-label':'知识库'},
          toolHeading('book','知识库',open,()=>toggle(!open),'at26-knowledge',open&&span('at9-count',list.length)),
          open&&box('at26-fields',issue&&box('at9-error',issue),notice&&h('div',{role:'status',className:'at9-subtle'},notice),
            draft?box('at26-fields',
              missing?box('at9-error','来源已变化，请取消并刷新。'):null,
              !saving?h('strong',null,action+'「'+draft.title+'」？'):h(React.Fragment,null,
                draft.source&&reference(draft.source),
                draft.truncated&&box('at9-subtle','内容较长，已截取可保存的部分，请核对后再保存。'),
                h('input',{'aria-label':'知识标题',placeholder:'标题',maxLength:80,value:draft.title,onChange:e=>change({title:e.target.value})}),
                h('textarea',{'aria-label':'知识内容',placeholder:'记录规范、结论或成员经验…',rows:5,maxLength:2000,value:draft.text,onChange:e=>change({text:e.target.value})}),
                draft.text.length>2000&&box('at9-error','引用超过 2000 字，请精简后保存。'),
                !draft.id&&opts([['group','仅本群'],['member','本群指定成员'],...draft.source?[]:[['team','当前工作区']]],draft.scope,
                  scope=>change({scope,member:'',public:false}),'知识可见范围'),
                !draft.id&&draft.scope==='team'&&h('label',null,h('input',{type:'checkbox',checked:!!draft.public,onChange:e=>change({public:e.target.checked})}),' 🌐 全部工作区可见'),
                !draft.id&&draft.scope==='member'&&opts([['','选择成员'],...people.map(a=>[a.id,a.name])],draft.member||'',
                  member=>change({member}),'接收知识的成员')),
              box('at9-subtle',audience(draft)+' · '+(draft.op==='delete'?'将从知识库移除。已发送的会话记录会保留。':
                draft.op==='pause'?'停用后不再检索或自动提供。已发送的会话记录会保留。':draft.op==='resume'?'后续相关请求可以再次引用。':
                draft.paused?'保存后仍为停用状态。':draft.source?'请核对内容并移除敏感信息。来源撤回或被替换后，此条将失效。':
                draft.public?'请确认其他工作区可读取此内容，移除敏感信息后保存。':draft.scope==='team'?'仅在当前工作区内共享。':'保存后，所选范围的成员会在后续回复中参考这条知识。')),
              box('at9-links',btn('取消',()=>start(null),'at9-link',pending),
                btn('确认'+action,submit,'at9-primary at26-save',pending||missing||saving&&
                  (!draft.title.trim()||!draft.text.trim()||draft.text.length>2000||draft.scope==='member'&&!draft.member)))):
              batch?box('at26-fields',
                h('strong',null,'导入至「'+data.workspaceName+'」'),
                box('at9-subtle','确认后保存原文件和可检索正文，默认仅当前工作区可见。匹配时向成员提示文件名，正文按需查询。'),
                ...batch.items.map((f,i)=>h('details',{key:i,className:'at45-note',open:i===0},
                  h('summary',null,f.name+' · '+bytes(f.bytes)),box('at9-plain',f.text+(f.length>320?'…':'')))),
                box('at9-links',btn('取消',()=>{preview(null);report('')},'at9-link',pending),
                  btn('确认导入 · '+batch.items.length,()=>load({op:'importFiles',files:batch.inputs}),'at9-primary',pending))):
              h(React.Fragment,null,
                box('at9-subtle',data.workspaceName+' · 新笔记默认仅在本工作区共享'),
                box('at9-links',!chosen&&h('label',{className:'at9-action at53-upload'},'上传文件',
                  h('input',{type:'file',multiple:true,disabled:pending,'aria-label':'上传知识文件',accept:documentFormats,
                    onChange:e=>{load({op:'previewFiles',files:Array.from(e.target.files)});e.target.value=''}})),
                  btn(chosen?'取消选择':'从主会话总结',()=>pick(chosen?null:messages.slice(-6).map(m=>m.key)),'at9-action',pending)),
                !chosen&&box('at9-subtle','支持文本、Markdown、CSV、JSON、HTML、DOCX、XLSX 等。单份 ≤ 2 MB，每批 ≤ 12 份、合计 ≤ 8 MB。'),
                chosen&&box('at26-fields',box('at9-subtle',messages.length?'仅总结勾选的消息，最多 20 条。如需保留结论，请勾选最终回复。':'还没有可总结的主会话消息。'),
                  h('div',{style:{maxHeight:230,overflow:'auto'}},...messages.map(m=>h('label',{key:m.key,style:{display:'block',marginBlock:5}},
                    h('input',{type:'checkbox',checked:chosen.includes(m.key),disabled:pending||chosen.length>=20&&!chosen.includes(m.key),
                      onChange:e=>pick(e.target.checked?[...chosen,m.key]:chosen.filter(k=>k!==m.key))}),m.name+' · '+m.text.slice(0,85)))),
                  btn(pending?'正在总结…':'生成知识草稿 · '+chosen.length,()=>load({op:'summary'}),'at9-primary',pending||!chosen.length),
                  btn('用选中原文编辑',()=>load({op:'excerpt'}),'at9-link',pending||!chosen.length)),
                box('at9-row at45-actions',btn('新增',()=>start(fresh()),'at9-action at26-add',pending),
                  btn(choices?'收起建议':'从交付中找结论',()=>choices?suggest(null):load({op:'suggest'}),'at9-action at45-suggest',pending),
                  btn('刷新',()=>load(),'at9-link',pending)),
                choices&&box('at26-fields',box('at9-subtle',choices.length?
                  '以下建议尚未保存。请核对来源后再确认。':'近期没有可提取的新结论。也可手动新增。'),
                  ...choices.map(n=>h('div',{key:n.source.run,className:'at45-choice'},
                    h('strong',null,n.source.accepted?'负责人已验收':'点名任务已交付'),box('at9-plain',n.text),reference(n.source),
                    btn('核对并编辑',()=>start({...fresh(),...n,scope:'group'}),'at9-action at45-use',pending)))),
                box('at9-subtle','负责人和成员接单时自动匹配相关笔记和文档。文档按需查阅，验收记录仅本工作区使用。'),
                list.length>0&&h('input',{'aria-label':'筛选知识',placeholder:'搜索标题或内容',maxLength:100,value:query,onChange:e=>search(e.target.value)}),
                list.length>0&&!filtered.length&&box('at9-subtle','没有匹配的知识。'),
                ...Object.keys(folders).flatMap(k=>{
                  const notes=filtered.filter(n=>folder(n)===k)
                  if(!notes.length)return []
                  return [h('h4',{key:k,style:{margin:'6px 0 0'}},folders[k]+' · '+notes.length),...notes.map(n=>{
                  const expired=n.unavailable||n.source&&!original(n.source)
                  return h('details',{key:n.id+':'+n.version,className:'at45-note'},
                    h('summary',null,(expired?'来源已失效':(n.paused?'已停用 · ':n.category==='uploads'?'按需查阅 · ':n.manualOnly?'仅供检索 · ':'')+n.title)+(n.category?.startsWith('browser/')?'':' · '+audience(n))),
                    n.path&&box('at9-subtle',n.path),
                    !expired&&n.category==='uploads'&&btn('下载原文件',()=>load({op:'downloadFile',id:n.id,version:n.version}),'at9-link',pending),
                    !expired&&n.category!=='uploads'&&n.manualOnly&&box('at9-subtle','可能包含敏感信息或操作要求，未自动带入回复。请核对后编辑或停用。'),
                    !expired&&box('at9-plain',n.text),!expired&&reference(n.source),
                    !n.readonly&&box('at9-links',!expired&&n.scope==='team'&&btn(n.public?'取消共享':'共享至全部工作区',()=>start({...n,op:'share',public:!n.public}),'at9-link',pending),
                      !expired&&n.category!=='uploads'&&btn('编辑',()=>start({...n,op:'save'}),'at9-link at45-edit',pending),
                      !expired&&btn(n.paused?'启用':'停用',()=>start({...n,op:n.paused?'resume':'pause'}),'at9-link at45-toggle',pending),
                      btn('删除',()=>start({...n,op:'delete'}),'at9-link at45-delete',pending)))
                })]}))))
      }
      // Traverse the declared DAG in both directions separately. A sibling
      // sharing a parent or a co-input of a later join is not on this path.
      function workflowRelations(tasks,selected){
        const nodes=new Map(tasks.map(t=>[t.id,{upstream:t.after,downstream:[]}]))
        const relations=new Map()
        if(!nodes.has(selected))return relations
        for(const t of tasks)for(const id of t.after)nodes.get(id)?.downstream.push(t.id)
        relations.set(selected,{side:'selected',depth:0,label:'已选'})
        for(const side of ['upstream','downstream']){
          const queue=[selected]
          for(const id of queue)for(const next of nodes.get(id)[side]){
            if(!nodes.has(next)||relations.has(next))continue
            const depth=relations.get(id).depth+1
            relations.set(next,{side,depth,label:(depth>1?'间接':'')+(side==='upstream'?'上游':'下游')})
            queue.push(next)
          }
        }
        for(const id of nodes.keys())if(!relations.has(id))relations.set(id,{side:'other',label:'无关'})
        return relations
      }
      // One lane per source for edges spanning intermediate columns. Route through
      // those lanes instead of drawing across an unrelated step or adding fake jobs.
      function workflowLayout(tasks,width,wide){
        const {levels,missing}=taskLayers(tasks.map(t=>({...t,slot:t.id,depends:t.after})))
        const nodes=levels.flat(),edges=[],lanes=levels.map(()=>new Map())
        for(const to of nodes)for(const from of to.parents){
          const path=[from]
          for(let i=from.level;i<to.level-1;i++){
            if(!lanes[i].has(from)){
              const lane={level:i+1,parents:[path.at(-1)]}
              lanes[i].set(from,lane);levels[i].push(lane)
            }
            path.push(lanes[i].get(from))
          }
          edges.push({from,to,path:[...path,to]})
        }
        const depth=levels.length,compact=wide&&depth>=6
        const pad=compact?22:wide?32:10,gap=compact?38:wide?60:26
        const parallel=Math.max(1,...levels.map(l=>l.length))
        // In narrow panels turn the entire layout, including the join lanes,
        // so that task, status and assignee never collapse to an ID-only dot.
        const vertical=!wide&&depth>1&&width<depth*151+2*pad+(depth-1)*gap&&parallel<=depth
        const across=vertical?parallel:depth
        const w=compact?194:wide?226:Math.min(226,Math.max(148,Math.floor((width-2*pad-(vertical?14:gap)*(across-1))/across)))
        const h=wide?140:112,along=vertical?h:w,cross=vertical?w:h,pitch=cross+(wide?34:14)
        const height=(parallel-1)*pitch+cross+2*pad
        const total=depth*(along+gap)-gap+2*pad
        for(const [i,layer] of levels.entries()){
          // Keep the order of parallel branches stable across status updates.
          const center=e=>e.parents.reduce((v,p)=>v+p.y,0)/(e.parents.length||1)
          if(i)layer.sort((a,b)=>center(a)-center(b))
          const spacing=Math.min(1.5*pitch,(height-2*pad+pitch-cross)/layer.length)
          for(const [j,e] of layer.entries()){
            e.x=pad+i*(along+gap)
            e.y=Math.round((height-cross)/2+(j-(layer.length-1)/2)*spacing)
          }
        }
        // Separate the incoming arrowheads at joins, including the last leg
        // of a long edge that has been routed through a free lane.
        for(const node of nodes){
          const input=edges.filter(e=>e.to===node).sort((a,b)=>a.path.at(-2).y-b.path.at(-2).y)
          const step=Math.min(wide?30:12,(cross-12)/Math.max(1,input.length-1))
          input.forEach((edge,i)=>{edge.end=node.y+cross/2+step*(i-(input.length-1)/2)})
        }
        const point=(x,y)=>vertical?y+' '+x:x+' '+y
        for(const edge of edges){
          let x=edge.from.x+along,y=edge.from.y+cross/2,d='M'+point(x,y)
          for(const p of edge.path.slice(1)){
            const end=p.x-(p===edge.to?3:0),mid=(x+end)/2
            d+=' C'+point(mid,y)
            y=p===edge.to?edge.end:p.y+cross/2
            d+=' '+point(mid,y)+' '+point(end,y)
            x=p.x+along
            if(p!==edge.to)d+=(vertical?' V':' H')+x
          }
          edge.d=d
          edge.arrow='M'+point(edge.to.x-2,edge.end)+(vertical?' l-3.5 -6 h7Z':' l-6 -3.5 v7Z')
        }
        if(vertical)for(const e of nodes)[e.x,e.y]=[e.y,e.x]
        return {nodes,edges,missing,width:vertical?height:total,height:vertical?total:height,w,h}
      }
      function workflowState(t,p,draft){
        if(t.displayState)return t.displayState
        if(draft)return ['draft','待确认']
        if(t.supersededBy)return ['review','已转复审']
        if(t.status==='done'){
          if(t.reason)return ['error','待核对']
          if(t.quality&&t.quality.status!=='passed')return ['error',t.quality.status==='failed'?'验收失败':'待复验']
          return ['done','已完成']
        }
        const r=p?.receipt
        if(t.status==='approval'||['paused','stopping'].includes(r?.state))return ['hold',r?.label||statusName(t.status)]
        if(['running','recovering'].includes(t.status))return ['running',r?.label||statusName(t.status)]
        if(['queued','pending'].includes(t.status))return ['wait',r?.label||'等待中']
        return ['error',r?.label||statusName(t.status)]
      }
      // Replay only the recorded boundaries of the current runs. Missing receipts
      // don't imply an execution, and a scrub never sends a scheduler command.
      function workflowTimes(rows){
        const times=new Set()
        for(const row of rows){
          const r=row.project?.receipt
          if(!(Number.isFinite(r?.started)&&r.started>0))continue
          row.start=r.started;times.add(row.start)
          if(Number.isFinite(r.ended)&&r.ended>=row.start&&['done','blocked','cancelled','rejected','interrupted','failed'].includes(row.t.status)){
            row.end=r.ended;times.add(row.end)
          }
        }
        return [...times].sort((a,b)=>a-b)
      }
      // One menu for both the inline canvas and the fullscreen dialog. Resolve
      // the row by identity on every render so a refreshed graph cannot redirect a click.
      function FlowMenu({menu,row,flow,mode,dismiss,details,openSource,leaveWide}){
        const {sid,data,workflow,anchor,manage,past}=flow
        const {t,project:p}=row
        const history=mode==='plan'&&!(t.phaseRound>1)?null:flow.history
        const root=useRef(null),sub=useRef(null),trigger=useRef(null),detach=useRef(null),closed=useRef(false)
        const [nested,nest]=useState(false),[record,view]=useState(null)
        const doc=menu.target.ownerDocument,win=doc.defaultView
        // Switching sessions can suspend the old sidebar before React commits
        // pop(null). Detach our own portal host synchronously, never React's children.
        const [layer]=useState(()=>doc.createElement('div'))
        const mounted=right?.mounted
        const current=()=>!closed.current&&menu.target.isConnected&&!doc.hidden&&
          (!mounted||mounted.getSnapshot()===sid)
        const targets=t.boundary?sourceTargets97(sid,data,t.sources,anchor):
          flowMessageTargets(sid,data,{run:t.run,anchor,workflow,node:t.sourceNode||t.id})
        const files=t.run?(data.group||[]).filter(m=>m.run===t.run&&!m.deleted&&deliveryEntries(m)?.length):[]
        const ops=(!past&&manage&&data.canPost&&t.run&&p?.run===t.run&&p.receipt?.version===menu.version&&p.receipt?.actions||[])
          .filter(op=>Object.hasOwn(groupOps,op)&&(op!=='reassign'||replacementMembers(data,p).length))
        const hide=()=>{
          if(closed.current)return
          closed.current=true
          detach.current?.()
          dismiss()
        }
        const exit=()=>{
          const restore=current()
          hide()
          if(restore)menu.target.focus({preventScroll:true})
        }
        onLayout(()=>{
          if(!current()){hide();return}
          const modal=menu.target.closest('dialog[open]')
          layer.dataset.at75Layer=''
          layer.style.display='contents'
          ;(modal||doc.body).append(layer)
          const validate=()=>{if(!current())hide()}
          const off=mounted?.subscribe?.(validate)
          const away=e=>{if(!layer.contains(e.target))hide()}
          const escape=e=>{
            if(e.key!=='Escape')return
            e.preventDefault();e.stopPropagation()
            if(sub.current){nest(false);trigger.current?.focus({preventScroll:true})}else exit()
          }
          doc.addEventListener('pointerdown',away,true)
          doc.addEventListener('keydown',escape,true)
          doc.addEventListener('visibilitychange',validate)
          modal?.addEventListener('close',hide)
          win.addEventListener('resize',hide)
          win.addEventListener('pagehide',hide)
          win.addEventListener('blur',hide)
          const cleanup=()=>{
            if(detach.current!==cleanup)return
            detach.current=null
            layer.remove()
            off?.()
            doc.removeEventListener('pointerdown',away,true)
            doc.removeEventListener('keydown',escape,true)
            doc.removeEventListener('visibilitychange',validate)
            modal?.removeEventListener('close',hide)
            win.removeEventListener('resize',hide)
            win.removeEventListener('pagehide',hide)
            win.removeEventListener('blur',hide)
          }
          detach.current=cleanup
          return cleanup
        },[layer,mounted,sid])
        onLayout(()=>{
          if(!current()){hide();return}
          const el=root.current
          const clamp=(n,b)=>Math.max(8,Math.min(n,b-8))
          el.style.left=clamp(menu.x,win.innerWidth-el.offsetWidth)+'px'
          el.style.top=clamp(menu.y,win.innerHeight-el.offsetHeight)+'px'
          if(sub.current&&trigger.current){
            const b=el.getBoundingClientRect(),v=sub.current
            const left=b.right+v.offsetWidth+6>win.innerWidth?b.left-v.offsetWidth+2:b.right-2
            v.style.left=clamp(left,win.innerWidth-v.offsetWidth)+'px'
            v.style.top=clamp(trigger.current.getBoundingClientRect().top-6,win.innerHeight-v.offsetHeight)+'px'
          }
        })
        onLayout(()=>{if(current())root.current?.querySelector('button')?.focus({preventScroll:true})},[record])
        const keys=e=>{
          if(e.key==='ArrowLeft'&&nested){e.preventDefault();nest(false);trigger.current?.focus();return}
          if(e.key==='ArrowRight'&&e.target===trigger.current){
            e.preventDefault();nest(true);win.requestAnimationFrame(()=>{if(current())sub.current?.querySelector('button')?.focus()});return
          }
          if(e.key==='Tab'){hide();return}
          if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
          e.preventDefault();e.stopPropagation()
          const items=Array.from(e.currentTarget.querySelectorAll('[role=menuitem]'))
          const i=e.key==='Home'?0:e.key==='End'?items.length-1:items.indexOf(e.target)+(e.key==='ArrowUp'?-1:1)
          items[(i+items.length)%items.length]?.focus()
        }
        const run=(fn,leave=true)=>()=>{
          if(!current()||!detach.current){hide();return}
          hide()
          if(leave)leaveWide()
          return fn()
        }
        const show=type=>()=>{nest(false);view(type)}
        const choice=(label,icon,onClick,extra={})=>h('button',{type:'button',key:label,className:'at75-choice',role:'menuitem',
          onMouseEnter:()=>nest(false),onClick,...extra},glyph(icon),label,extra.ref&&glyph('chev','at75-next'))
        const sep=()=>h('div',{role:'separator',className:'at75-sep'})
        const attrs={className:'at9 at18-menu at75-popup notranslate',role:'menu',onKeyDown:keys,onContextMenu:e=>e.preventDefault()}
        const popup=h('div',{...attrs,ref:root,'aria-label':'节点操作',onScroll:()=>nest(false)},
          choice(mode==='plan'?'查看步骤与轮次':'查看任务详情','info',run(details,false)),
          h('button',{type:'button',role:'menuitem',className:'at9-icon at75-close','aria-label':'关闭节点操作',
            title:'关闭菜单（Esc）',onClick:exit},glyph('x')),
          p?.execution?.monitor&&p.execution.task!==null&&choice('查看执行日志','pulse',show('log')),
          p?.sessionId&&openSource&&choice('打开成员会话','chat',run(()=>openSource(p))),
          (targets.length>0||files.length>0||history&&mode!=='plan')&&sep(),
          targets.length>0&&choice('定位主会话','search',()=>nest(true),{ref:trigger,'aria-haspopup':'menu','aria-expanded':nested,onMouseEnter:()=>nest(true)}),
          files.length>0&&choice('查看交付文件','folder',show('files')),
          history&&mode!=='plan'&&choice('查看历史轮次','history',run(()=>history(t))),
          ops.length>0&&sep(),
          ...ops.map(op=>choice(({supplement:'追加指令',retry:'重新执行'})[op]||groupOps[op],
            ({stop:'stop',pause:'pause',continue:'play',retry:'reset',supplement:'plus'})[op]||'branch',
            run(()=>manage(t.run,op,menu.version)),{'data-danger':op==='stop'||undefined})))
        const extra=nested&&targets.length>0&&h('div',{...attrs,ref:sub,'aria-label':'定位主会话'},
          ...targets.map(({label,action})=>choice(label,'chat',run(action),{onMouseEnter:undefined})))
        const panel=record&&h('section',{ref:root,className:attrs.className+' at75-record',role:'region','aria-label':'分工记录'},
          box('at9-row',h('strong',{className:'at9-fill at9-ell'},(p?.name||t.caption||t.id)+' · '+(record==='log'?'执行日志':'交付文件')),
            btn('关闭',exit,'at9-link')),
          record==='log'?p?.execution?.monitor&&h(WorkerLog,{sid,data,p,initialOpen:true}):
            files.map(item=>h(DeliveryFiles,{key:item.key,item,sid,data})))
        return createPortal(panel||h(React.Fragment,null,popup,extra),layer)
      }
      function WorkflowGraph({tasks,relations,pick,who,plan,projectOf,members,label='计划总图',mode='plan',openSource,dispatchTools,openStep,flowContext}){
        const [width,size]=useState(320),surface=useRef(null),dialog=useRef(null),viewport=useRef(null)
        const [wide,expand]=useState(false),[space,measure]=useState([1100,530]),[zoom,magnify]=useState(null)
        const [at,seek]=useState(null),[playing,play]=useState(false)
        const [popup,pop]=useState(null),[hover,over]=useState(null)
        const drag=useRef(null),pinch=useRef(null),menuSerial=useRef(0)
        const rows=tasks.map(t=>{
          const project=t.aggregate||(t.run?projectOf(t.sourceNode?{...t,id:t.sourceNode}:t,t.run):null)
          const state=workflowState(t,project,plan.draft.includes(t))
          const live=state[0]==='running'
          const activity=t.activity||live&&(project?.progress?.at(-1)?.text||project?.execution?.monitor?.detail)
          return {t,project,state,activity:activity||t.reason||''}
        })
        const times=mode==='step'?[]:workflowTimes(rows)
        const frame=wide?times.indexOf(at):-1,replaying=frame>=0
        const rewind=()=>{play(false);seek(null)}
        const close=()=>{pinch.current=null;pop(null);dialog.current?.close();expand(false);rewind();magnify(null)}
        const slide=i=>{play(false);seek(times[i]??null)}
        useEffect(()=>{rewind()},[plan.version])
        useEffect(()=>{
          if(!playing)return
          if(frame<0||frame>=times.length-1){play(false);return}
          const timer=setTimeout(()=>seek(times[frame+1]),1100)
          return ()=>clearTimeout(timer)
        },[playing,frame,times[frame+1]])
        if(replaying)for(const row of rows){
          if(!row.start)row.state=row.t.run?['wait','无时间记录']:['wait','未开始']
          else if(at<row.start)row.state=['wait','未开始']
          else if(!row.end||at<row.end)row.state=row.end?['running','执行中']:['running','已启动']
          else if(row.t.status==='done')row.state=['done','已结束']
        }
        const byId=new Map(rows.map(r=>[r.t.id,r]))
        const selected=rows.find(r=>relations.get(r.t.id)?.side==='selected')
        const hovering=hover&&byId.get(hover)
        const lines=hovering?workflowRelations(tasks,hover):relations
        const liveMenu=popup&&byId.get(popup.id)
        const menu=liveMenu&&liveMenu.t.run===popup.run&&!liveMenu.t.hidden&&!replaying&&flowContext&&
          popup.sid===flowContext.sid&&popup.binding===flowContext.data.bindingId&&popup.team===flowContext.data.team&&
          popup.wide===wide&&popup.thread===liveMenu.project?.thread&&popup.target.isConnected&&
          h(FlowMenu,{key:popup.serial,menu:popup,row:liveMenu,flow:flowContext,mode,openSource,
            dismiss:()=>pop(null),details:()=>{if(selected?.t.id!==popup.id)pick(popup.id,wide)},leaveWide:()=>{if(wide)close()}})
        useEffect(()=>{
          if(popup&&!menu)pop(null)
        },[!!menu,!!popup])
        useEffect(()=>{
          const run=hovering?.t.run
          if(!run||hovering?.t.hidden||!flowContext||replaying)return
          const {sid,data}=flowContext
          hoverFlowMessage(sid,data,run,true)
          return ()=>hoverFlowMessage(sid,data,run,false)
        },[hovering?.t.run,hovering?.t.hidden,flowContext?.data,replaying])
        const dispatch=mode==='dispatch'
        // Only repeat text in the inspector when the actual node clipped it.
        const [clipped,setClipped]=useState('')
        onLayout(()=>{
          if(!dispatch||!selected||replaying)return
          const node=(wide?viewport:surface).current?.querySelector('.at50-node[aria-pressed=true]')
          if(!node)return
          const measure=()=>setClipped(['at50-title','at65-action','at65-metrics'].filter(cls=>{
            const el=node.querySelector('.'+cls)
            return el&&(el.scrollHeight>el.clientHeight+1||el.scrollWidth>el.clientWidth+1)
          }).join(' '))
          measure()
          if(typeof ResizeObserver==='undefined')return
          const observer=new ResizeObserver(measure)
          observer.observe(node)
          return ()=>observer.disconnect()
        },[dispatch,selected?.t.id,selected?.t.task,selected?.activity,selected?.t.metrics,wide,replaying,width])
        const count=side=>rows.filter(r=>!r.t.boundary&&relations.get(r.t.id)?.side===side).length
        const jobs=rows.filter(r=>!r.t.boundary)
        const stat=s=>jobs.filter(r=>r.state[0]===s).length
        const layout=workflowLayout(tasks,width,wide)
        // On narrow screens start at a readable size. Only fit the entire
        // plan at a smaller scale when requested explicitly.
        const fit=Math.max(.05,Math.min(1.2,(space[0]-12)/layout.width,(space[1]-12)/layout.height))
        const scale=wide?(zoom===null?Math.max(.85,fit):zoom||fit):1
        const minZoom=Math.min(.4,fit)
        // Inline graphs always use the native node size. Leave the wheel to
        // the panel and anchor zoom under the cursor only in the open dialog.
        onLayout(()=>{
          if(!wide)return
          const el=viewport.current
          if(!el)return
          const wheel=e=>{
            if(e.ctrlKey||e.metaKey||!e.deltaY||popup)return
            const next=Math.min(2,Math.max(minZoom,scale*Math.exp(-Math.sign(e.deltaY)*.13)))
            if(next===scale)return
            const area=el.querySelector('.at50-area')?.getBoundingClientRect()
            if(!area)return
            e.preventDefault()
            pinch.current={x:e.clientX,y:e.clientY,dx:(e.clientX-area.left)/scale,dy:(e.clientY-area.top)/scale}
            magnify(next)
          }
          el.addEventListener('wheel',wheel,{passive:false})
          return ()=>el.removeEventListener('wheel',wheel)
        },[wide,scale,minZoom,popup])
        const release=e=>{
          if(drag.current?.id!==e.pointerId)return
          drag.current=null
          const el=e.currentTarget
          delete el.dataset.panning
          if(el.hasPointerCapture(e.pointerId))el.releasePointerCapture(e.pointerId)
        }
        const canvas={
          onPointerDown:e=>{
            if(e.button!==0||e.pointerType==='touch'||e.target.closest('button'))return
            const el=e.currentTarget
            drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,left:el.scrollLeft,top:el.scrollTop}
            el.setPointerCapture(e.pointerId)
          },
          onPointerMove:e=>{
            const d=drag.current,el=e.currentTarget
            if(!d||d.id!==e.pointerId)return
            const dx=e.clientX-d.x,dy=e.clientY-d.y
            if(!d.moved&&Math.hypot(dx,dy)<4)return
            d.moved=true;el.dataset.panning=''
            el.scrollLeft=d.left-dx;el.scrollTop=d.top-dy
          },
          onPointerUp:e=>{
            if(drag.current?.id===e.pointerId&&!drag.current.moved&&selected)pick(null,wide)
            release(e)
          },
          onPointerCancel:release,onLostPointerCapture:release
        }
        onLayout(()=>{
          const el=surface.current
          if(!el)return
          const resize=()=>{if(el.clientWidth>0)size(el.clientWidth)}
          resize()
          if(typeof ResizeObserver==='undefined')return
          const observer=new ResizeObserver(resize)
          observer.observe(el)
          return ()=>observer.disconnect()
        },[])
        onLayout(()=>{
          if(!wide)return
          const el=viewport.current,modal=dialog.current
          if(!el||!modal)return
          if(!modal.open)modal.showModal()
          const resize=()=>measure([el.clientWidth,el.clientHeight])
          resize()
          if(typeof ResizeObserver==='undefined')return
          const observer=new ResizeObserver(resize)
          observer.observe(el)
          return ()=>observer.disconnect()
        },[wide])
        onLayout(()=>{
          const el=(wide?viewport:surface).current
          if(!el)return
          if(pinch.current){
            const {x,y,dx,dy}=pinch.current
            pinch.current=null
            const area=el.querySelector('.at50-area')?.getBoundingClientRect()
            if(area){el.scrollLeft+=area.left+dx*scale-x;el.scrollTop+=area.top+dy*scale-y}
            return
          }
          if(!selected)return
          const entry=layout.nodes.find(e=>e.s.id===selected.t.id)
          if(!el||!entry)return
          if(el.scrollWidth>el.clientWidth)el.scrollLeft=(entry.x+layout.w/2)*scale-el.clientWidth/2
          if(el.scrollHeight>el.clientHeight)el.scrollTop=(entry.y+layout.h/2)*scale-el.clientHeight/2
        },[wide,scale,selected?.t.id,space[0],space[1]])
        const control=(icon,label,fn,disabled=false,text='')=>h('button',{type:'button',className:'at50-control',
          title:label,'aria-label':label,onClick:fn,disabled},glyph(icon),text)
        const status=([tone,label])=>span('at50-label',glyph(({done:'check',running:'pulse',error:'info',draft:'panel',hold:'pause'})[tone]||'clock'),span('at9-ell',label))
        const edge=({from,to,d,arrow})=>{
          const a=lines.get(from.s.id)?.side,b=lines.get(to.s.id)?.side
          const side=!selected&&!hovering?undefined:a==='upstream'&&['upstream','selected'].includes(b)?'upstream':
            b==='downstream'&&['downstream','selected'].includes(a)?'downstream':'other'
          const done=byId.get(from.s.id).state[0]==='done',active=byId.get(to.s.id).state[0]==='running'
          return h('g',{key:JSON.stringify([from.s.id,to.s.id]),className:'at50-trace',
            'data-tone':active?'running':done?'done':'wait','data-relation':side,'data-from':from.s.id,'data-to':to.s.id},
            h('path',{d}),active&&h('path',{d,className:'at50-stream'}),
            h('path',{className:'at50-arrow',d:arrow}))
        }
        const member=row=>row.t.name||row.project?.name||who(row.t.member)
        const card=e=>{
          const t=e.s,r=lines.get(t.id),row=byId.get(t.id),name=member(row),agent=members.find(m=>m.id===t.member)
          const code=t.caption||t.stageId||t.id
          const activity=!replaying&&row.activity
          const job=dispatch&&!t.boundary,expanded=selected?.t.id===t.id
          const source=dispatch&&t.boundary&&!!t.sources
          const interactive=flowContext&&(!t.boundary||source)&&!t.hidden&&!replaying
          const display=event=>{
            event.preventDefault();event.stopPropagation()
            const target=event.currentTarget,b=target.getBoundingClientRect()
            const pointer=event.type==='contextmenu'&&(event.clientX||event.clientY)
            pop({target,x:pointer?event.clientX:b.right-16,y:pointer?event.clientY:b.bottom,id:t.id,run:t.run,version:row.project?.receipt?.version,
              serial:++menuSerial.current,sid:flowContext.sid,team:flowContext.data.team,binding:flowContext.data.bindingId,wide,thread:row.project?.thread})
          }
          const metrics=job&&!replaying&&!activity&&t.metrics
          const title=[code,name,row.state[1],t.task,t.duty,activity,metrics,job&&(expanded?'收起详情':'查看详情')].filter(Boolean).join(' · ')
          return h('div',{key:t.id,className:'at75-anchor',style:{left:e.x,top:e.y,width:layout.w,height:layout.h},
            onMouseEnter:()=>{if(!t.boundary&&!popup)over(t.id)},onMouseLeave:()=>over(null)},
            h(t.boundary&&!source?'div':'button',{type:t.boundary&&!source?undefined:'button',className:'at50-node',title,'aria-label':title,'data-tone':row.state[0],
            'data-workflow-pick':t.boundary?undefined:t.id,'data-relation':r?.side,'data-distance':r?.depth,
            'data-current':mode==='plan'&&!replaying&&(t.current||row.state[0]==='running')||undefined,
            ...job?{'data-call-run':t.run,'data-call-state':t.status,'aria-expanded':expanded}:{},
            ...t.boundary?{'data-boundary':t.id}:{},
            ...!t.boundary||source?{'aria-pressed':expanded,onClick:()=>pick(t.id,wide)}:{},
            ...interactive?{onContextMenu:display,onKeyDown:e=>{if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')display(e)}}:{}},
            span('at50-id',span('at9-ell',code),status(row.state)),
            span('at50-title',t.duty||t.task),
            activity&&span('at65-action at9-ell',activity),
            metrics&&span('at65-metrics at9-ell',metrics),
            span('at50-person',t.self?h(SelfAvatar,{size:18}):agent?face(agent,18):glyph('team'),span('at9-ell',name),
              job?span('at50-tag at65-peek',expanded?'收起':r&&r.side!=='other'?r.label:'详情',glyph('down')):
                r&&r.side!=='other'&&span('at50-tag',r.side==='selected'&&!expanded?'':r.label))),
            interactive&&h('button',{type:'button',className:'at75-more',title:'更多操作','aria-label':code+' · 更多操作',
              'aria-haspopup':'menu','aria-expanded':popup?.id===t.id,onClick:display,onContextMenu:display},glyph('more')))
        }
        const map=()=>h('div',{className:'at50-area',style:{width:Math.ceil(layout.width*scale),height:Math.ceil(layout.height*scale)}},
          h('div',{style:{width:layout.width,height:layout.height,transform:'scale('+scale+')',transformOrigin:'0 0'}},
            h('svg',{className:'at50-wires',style:{width:layout.width,height:layout.height},'aria-hidden':true},...layout.edges.map(edge)),
            ...layout.nodes.map(card)))
        const inspector=()=>{
          if(!selected)return wide?box('at50-hint',glyph('info'),mode==='plan'?'选择步骤查看协作流程':'选择节点查看详情'):null
          if(!wide&&!dispatch)return null
          const {t,project:p,state}=selected,r=p?.receipt
          const jump=(id,side)=>{
            const row=byId.get(id)
            return h('button',{type:'button',key:id,title:row.t.task,
              className:'at50-control at50-jump at50-'+side,onClick:()=>pick(id)},
              row.t.caption||row.t.stageId?(row.t.caption||row.t.stageId)+' · '+member(row):id)
          }
          const parents=t.after.filter(id=>byId.has(id)&&!byId.get(id).t.boundary),children=tasks.filter(s=>!s.boundary&&s.after.includes(t.id))
          const adjacent=wide&&(parents.length>0||children.length>0)&&box('at50-row',
            parents.length>0&&span('at50-up','直接上游'),...parents.map(id=>jump(id,'up')),
            children.length>0&&span('at50-down','直接下游'),...children.map(s=>jump(s.id,'down')))
          if(dispatch&&!replaying){
            if(t.boundary)return h('div',{className:'at50-info at65-detail at97-source',key:t.id},
              h('strong',null,t.caption+' · '+t.name),box('at50-text',t.description||t.task),adjacent)
            const closeDialog=wide?close:null
            const stats=[jobs.length>1&&member(selected),t.model?'模型 '+t.model:'未知模型',
              (selected.activity||clipped.includes('at65-metrics'))&&t.metrics].filter(Boolean)
            return h('div',{key:t.id,className:'at50-info at65-detail','data-tone':state[0]},
              clipped.includes('at50-title')&&box('at50-text',t.task),
              clipped.includes('at65-action')&&box('at50-reason',selected.activity),
              adjacent,
              t.hidden?box('at50-muted','此消息已移除'):box('at65-summary',
                span('at50-muted',stats.join(' · ')),
                dispatchTools(t,closeDialog,p?.sessionId&&btn('成员会话 ↗',()=>{closeDialog?.();openSource(p)},'at9-link at37-original'))))
          }
          const stats=[member(selected),!replaying&&(p?.execution?.actualModel||p?.model||t.model),
            !replaying&&elapsed(p?.execution?.elapsedMs??r?.elapsedMs),!replaying&&memberTokens(p?.execution?.tokens??r?.tokens)].filter(Boolean)
          return h('div',{className:'at50-info','data-tone':state[0]},
            box('at50-row',h('strong',{className:'at9-ell'},t.caption||t.stageId||t.id),status(state),
              mode==='step'?span('at50-muted','本步共 '+jobs.length+' 项分工'):span('at50-up','上游 '+count('upstream')),
              mode!=='step'&&span('at50-down','下游 '+count('downstream')),control('x','清除高亮',()=>pick(null))),
            box('at50-text',t.task),
            t.duty&&box('at50-text','个人分工 · '+t.duty),
            adjacent,
            !replaying&&selected.activity&&box('at50-reason',selected.activity),
            box('at50-row',span('at9-fill',stats.join(' · ')),
              !replaying&&openStep&&control('expand','展开本步协作图',()=>{close();openStep()},false,'展开本步协作图'),
              !replaying&&!openStep&&openSource&&p?.sessionId&&btn('成员会话 ↗',()=>{if(wide)close();openSource(p)},'at9-link at37-original')))
        }
        const done=stat('done'),running=stat('running')
        const meter=()=>box('at50-meter',...jobs.map(row=>h('i',{key:row.t.id,'data-tone':row.state[0],title:row.t.id+' · '+row.state[1]})))
        const transport=()=>times.length>1&&box('at50-player',
          control('backStep','上一个时间点',()=>slide(replaying?frame-1:times.length-1),frame===0),
          control(playing?'pause':'play',playing?'暂停回放':'播放回执',()=>{
            if(!replaying||frame===times.length-1)seek(times[0])
            play(!playing)
          }),
          control('step','下一个时间点',()=>slide(frame+1),!replaying||frame===times.length-1),
          h('input',{type:'range',min:0,max:times.length-1,value:replaying?frame:times.length-1,
            'aria-label':'回放进度',onChange:e=>slide(Number(e.target.value))}),
          replaying&&h('time',{title:recordDate(at)},clockTime(at)),
          replaying?control('reset','返回当前状态',rewind,false,'返回当前'):span('at50-muted','回放执行记录'))
        return h('div',{className:'at50-wrap','data-diagram':mode},
          box('at50-row at50-summary',glyph('branch'),h('strong',{className:'at9-ell'},label),
            span('at9-fill',done+' / '+jobs.length+(mode==='plan'?' 步':' 项')),
            h('button',{type:'button',className:'at50-control at50-open',
              'aria-haspopup':'dialog',onClick:()=>expand(true)},glyph('expand'),'展开')),
          menu,
          h('div',{className:'at50-surface',ref:surface,tabIndex:0,role:'group','aria-label':label,...canvas},
            wide?h('div',{style:{height:144}}):map()),
          !wide&&inspector(),
          layout.missing>0&&box('at9-error','部分依赖未能核对，请刷新计划。'),
          wide&&h('dialog',{className:'at50-dialog',ref:dialog,'aria-label':label,
            onCancel:e=>{e.preventDefault();close()},onClick:e=>{if(e.target===dialog.current)close()}},
            box('at50-shell',
              box('at50-head',span('at50-mark',glyph('branch')),
                box('at9-fill',box('at50-eyebrow',label,span('at50-mode',replaying?'执行回放':plan.draft.length?'含草案':'当前进度')),
                  h('strong',{className:'at9-ell',title:plan.goal},plan.goal)),
                control('x','关闭调用链',close)),
              box('at50-ribbon',box('at50-progress',span('at50-done',done+' / '+jobs.length+' 完成'),meter()),
                running>0&&span('at50-running',glyph('pulse'),running+' 项执行中'),
                stat('error')>0&&span('at50-reason',stat('error')+' 项需处理'),
                span('at50-muted',layout.edges.length+' 条依赖'),
                box('at50-zoom',control('minus','缩小',()=>magnify(Math.max(minZoom,scale-.15)),scale<=minZoom),
                  h('button',{className:'at50-control',type:'button',title:'适应画布','aria-label':'适应画布',onClick:()=>magnify(0)},Math.round(scale*100)+'%'),
                  control('plus','放大',()=>magnify(Math.min(2,scale+.15)),scale>=2))),
              h('div',{className:'at50-surface',ref:viewport,tabIndex:0,role:'group','aria-label':'计划依赖画布',...canvas},map()),
              transport(),box('at50-inspect',inspector()))))
      }
      function runMenu(p,expanded,toggle){
        if(!p||!(p.receipt?.actions?.length||p.quality||p.status==='approval'||p.compact?.allowed||p.execution?.leaderReview||p.execution?.followupOf))return null
        const label=expanded?'收起管理':'管理分工'
        return h('button',{type:'button',className:'at9-link at37-actions','aria-label':label+' · '+(p.name||'成员'),
          'aria-expanded':expanded,onClick:toggle},label)
      }
      const phaseOf=t=>t.phase||t.stageId||t.id
      // A plan version also changes when editing a draft. Only executions can
      // start a round, and an action reused by a later round keeps its own run.
      const phaseRound=list=>list.some(t=>t.run||t.versions?.length)?
        list.reduce((n,t)=>Math.max(n,t.phaseRound||0,t.round||(t.run?1:0)),0):0
      function runTarget(tasks,run){
        if(!run)return null
        const t=tasks.find(t=>t.run===run||t.versions?.some(v=>v.run===run))
        if(!t)return null
        const round=t.versions?.find(v=>v.run===run)?.round||(t.run===run?t.round:0)
        return {phase:phaseOf(t),node:t.id,round,run}
      }
      function planGraphs(tasks,plan,who,projectOf){
        const stages=new Map(),ids=new Map(tasks.map(t=>[t.id,t]))
        const inputs=new Map((plan?.inputs||[]).map(i=>[i.id,i]))
        const phase=id=>ids.has(id)?phaseOf(ids.get(id)):inputs.get(id)?.phase||id
        const state=t=>workflowState(t,projectOf(t,t.run),plan.draft.includes(t))
        for(const t of tasks){
          const key=phaseOf(t)
          if(!stages.has(key))stages.set(key,[])
          stages.get(key).push(t)
        }
        const totals=Array.from(stages,([id,list])=>{
          const states=list.map(state),has=key=>states.some(s=>s[0]===key)
          const done=states.filter(s=>s[0]==='done'||s[0]==='review').length
          const key=['error','running','hold','draft','wait'].find(has)||'done'
          const displayState=list.length===1?states[0]:[key,({error:'需处理',running:'执行中',hold:'待处理',draft:'待确认',wait:'等待中',done:'已完成'})[key]]
          const after=[...new Set(list.flatMap(t=>t.after.map(phase)).filter(k=>k!==id))]
          const title=list.find(t=>t.phaseTitle)?.phaseTitle||list[0].task
          const current=list.find(t=>state(t)[0]==='running')
          const round=phaseRound(list),totalRounds=round+(plan.turns||[]).filter(t=>t.phase===id).length
          const count=totalRounds?'共 '+totalRounds+' 轮':plan.archived?'未执行':'尚未开始'
          const base={id,after,task:title,displayState,current:!!current,phaseRound:round,totalRounds}
          if(list.length===1)return {...list[0],...base,sourceNode:list[0].id,name:count+' · '+who(list[0].member),duty:'',activity:current&&current.task!==title?'当前 · '+current.task:''}
          const receipts=list.map(t=>projectOf(t,t.run)?.receipt)
          const starts=receipts.map(r=>r?.started).filter(x=>x>0)
          const receipt={started:starts.length?Math.min(...starts):null,
            ended:receipts.every(r=>r?.ended>0)?Math.max(...receipts.map(r=>r.ended)):null}
          return {...base,name:count+' · '+done+' / '+list.length+' 项 · '+[...new Set(list.map(t=>who(t.member)))].join('、'),
            activity:current?'当前 · '+list.filter(t=>state(t)[0]==='running').map(t=>t.duty||t.task).join('、'):'',
            aggregate:{receipt},status:key}
        })
        function diagram(id){
          const group=stages.get(id)||[],local=[],edges=new Set(),gates=new Map()
          for(const t of group)if(t.acceptance?.length)gates.set(t.id,':check:'+t.id)
          const output=[]
          for(const t of group){
            const after=t.after.map(parent=>{
              if(phase(parent)===id&&ids.has(parent))return gates.get(parent)||parent
              const k=':from:'+phase(parent)
              const src=totals.find(n=>n.id===phase(parent))
              if(!edges.has(k))local.push({id:k,boundary:true,caption:'前置 · '+phase(parent),after:[],name:'依赖步骤',
                task:src?.task||inputs.get(parent)?.title||parent,displayState:src?.displayState||['wait','历史依赖']})
              edges.add(k)
              return k
            })
            const reused=t.round>0&&t.round<t.phaseRound
            local.push({...t,after,displayState:state(t),...reused?{activity:'沿用第 '+t.round+' 轮的执行结果'}:{}})
            if(gates.has(t.id)){
              const tone=state(t)[0]
              local.push({id:gates.get(t.id),after:[t.id],boundary:true,caption:'验收 · '+t.id,
                task:t.acceptance.join('、'),name:t.acceptance.length+' 项标准',displayState:
                  tone==='done'?['done','已通过']:tone==='review'?['review','转复审']:tone==='error'?['error','需核对']:['wait','待验收']})
            }
            if(!group.some(n=>n.after.includes(t.id)))output.push(gates.get(t.id)||t.id)
          }
          const total=totals.find(t=>t.id===id)
          const next=totals.filter(t=>t.after.includes(id)).map(t=>t.id)
          local.push({id:':out',boundary:true,caption:'步骤 '+id,after:output,task:total.task,
            name:next.length?'交付至 '+next.join('、'):'分工汇合',displayState:total.displayState[0]==='done'?['done','已完成']:
              total.displayState[0]==='error'?['error','需处理']:['wait','待汇合']})
          return local
        }
        // Pick an active branch deterministically. For completed plans the last
        // sink is the handoff, even when steps aren't stored in topological order.
        const active=totals.find(t=>t.id===plan.focus?.phase)||totals.find(t=>t.current)||totals.find(t=>['hold','error'].includes(t.displayState[0]))||
          totals.find(t=>t.displayState[0]==='wait'&&t.after.every(id=>totals.some(p=>p.id===id&&['done','review'].includes(p.displayState[0]))))
        if(active&&plan?.tasks?.length)active.current=true
        const live=active||totals.findLast(t=>t.phaseRound&&!totals.some(next=>next.after.includes(t.id)&&next.phaseRound))||totals.at(-1)
        return {stages,totals,diagram,live}
      }
      // Keep the host message key stable when a user adds an earlier turn.
      // Execution round IDs are intentionally unchanged for replay and deep links.
      function phaseTimeline(data,w,phase,current,prior){
        const links=w?.turns?.filter(link=>link.phase===phase)||[]
        const native=[current,...prior]
        if(!links.length)return native.map(f=>({...f,number:f.round}))
        const starts=new Map(w.phaseTimes?.filter(t=>t.phase===phase).map(t=>[t.round,t.created]))
        const messages=new Map(data.group.map(m=>[m.key,m]))
        const projects=new Map(data.projects.map(p=>[p.run,p]))
        const records=Array.from({length:current.round},(_,i)=>{
          const f=native.find(r=>r.round===i+1)
          return {...f,round:i+1,created:starts.get(i+1)||f?.created||0}
        })
        for(const link of links){
          const source=link.source,question=messages.get(source)
          if(!question||question.deleted)continue
          const child=data.workflows?.find(plan=>plan.anchor===source)
          const steps=child?[...child.tasks,...child.draft]:[]
          const calls=data.callChains?.find(c=>c.key===source)?.nodes||[]
          const runs=new Set(calls.map(n=>n.run).filter(run=>projects.has(run)))
          const requests=new Map(data.group.filter(m=>m.kind==='user'&&runs.has(m.run)).map(m=>[m.run,m]))
          const tasks=steps.length?steps:calls.filter(n=>runs.has(n.run)).map(n=>{
            const p=projects.get(n.run),m=requests.get(n.run)
            const hidden=m?.deleted||p.execution?.task===null
            return {id:n.run,run:n.run,member:p.member,name:p.name,status:p.status,quality:p.quality,hidden,
              task:hidden?'此消息已移除':p.execution?.task||p.todo||m?.text||p.title||'成员分工',
              after:(n.parents?.length?n.parents:[n.parent]).filter(id=>runs.has(id))}
          })
          const replies=data.group.filter(m=>!m.deleted&&!m.mine&&(m.originKey===source||m.replyTo===source)&&!m.run)
          const title=question.text
          const stopped=child?.held==='本次工作已停止'||data.workControls?.some(c=>c.anchor===source&&c.mode==='halt')
          records.push({...link,child,tasks,question,title,replies,stopped,created:question.time||link.created})
        }
        const sorted=records.sort((a,b)=>a.created-b.created)
        const timeline=sorted.map((f,i)=>({...f,number:i+1})).reverse().filter(f=>f.tasks)
        if(!current.round)timeline.push({...current,number:0})
        return timeline
      }
      function stepReviewText(w,items,who){
        const {phase,stage}=w.focus
        const quote=text=>'> '+String(text).replace(/\r?\n/g,'\n> ')
        const lines=['# 步骤验收单 · '+phase+' · '+stage,'计划版本 '+w.version,quote(w.goal),'## 分工与验收条件']
        for(const t of w.tasks.filter(t=>phaseOf(t)===phase)){
          lines.push('### '+t.id+' · '+who(t.member)+' · '+workflowState(t)[1],quote(t.task))
          if(t.duty)lines.push(quote(t.duty))
          if(t.acceptance?.length)lines.push(t.acceptance.map(a=>'- '+a).join('\n'))
          else lines.push('按任务要求核对交付。')
        }
        lines.push('## 补充与公开回复')
        if(!items.length)lines.push('暂无公开记录。')
        for(const m of items){
          lines.push('### '+(m.mine?'我的补充':m.name||'成员')+(m.time?' · '+format(m.time):''),quote(messageText(m)))
          if(m.media?.length)lines.push('附件 · '+m.media.map(f=>f.name).join('、'))
        }
        return lines.join('\n\n')+'\n'
      }
      function WorkflowPanel({sid,data,chain,sources=[],nav,focus,focusFlow,onSaved,manage,openSource,selectedRun,inactive=false}){
        const plans=data.workflows||[],templates=data.workflowTemplates||[]
        const [open,expand]=useState(false),[basis,choose]=useState(null)
        const [form,edit]=useState(null),[pending,wait]=useState(false)
        const [issue,report]=useState(''),[ask,confirm]=useState(null),[name,rename]=useState('')
        const root=useRef(null),lock=useRef(false)
        const [node,highlight]=useState(null),[replay,review]=useState(null),[started,tell]=useState(null)
        const [view,inspect]=useState(null),[showHistory,expandHistory]=useState(false)
        const [peek,peekExecution]=useState(false)
        const [archive,loadArchive]=useState(null)
        const [linkKey,setLinkKey]=useState('')
        const [reviewed,markReviewed]=useState(null),[stepOption,chooseStepwise]=useState(null)
        const [feedback,advise]=useState(''),[proposal,propose]=useState(null),[sample,chooseSample]=useState(null)
        const [previewNode,selectPreview]=useState(null)
        const previewBox=useRef(null)
        const kinds=[['general','一般'],['develop','开发'],['fix','修复'],['verify','验证'],['review','评审']]
        const w=chain?.workflow
        const overall=data.dispatchPolicy?.progress==='plan'
        const [backToken,askBack]=useState(null)
        const stepwise=!!w&&!w.tasks.length&&(overall||(stepOption&&stepOption.version===w.version?stepOption.checked:!!w.stepwiseDefault))
        const otherFocus=plans.find(plan=>plan.id!==w?.id&&followingStep(plan))
        const conflict=otherFocus&&'请先暂停其他计划的归入，再跟进本计划。'
        const people=data.members.filter(a=>a.enabled)
        const who=id=>id?data.members.find(a=>a.id===id)?.name||'原成员':'空闲成员领取'
        const claim=(label,fn,secondary=false,disabled=false)=>btn(label,fn,secondary?'at9-link':'at9-action',pending||disabled)
        const input=(label,value,change,maxLength=100)=>h('input',{'aria-label':label,placeholder:label,maxLength,value,
          disabled:pending,onChange:e=>change(e.target.value)})
        const area=(label,value,change,maxLength,rows=3)=>h('textarea',{'aria-label':label,placeholder:label,maxLength,rows,
          value,disabled:pending,onChange:e=>change(e.target.value)})
        const tick=(label,on,change)=>h('label',null,h('input',{type:'checkbox',checked:on,disabled:pending,onChange:e=>change(e.target.checked)}),label)
        const clear=()=>{edit(null);confirm(null);report('');highlight(null);review(null);tell(null);choose(null);expand(false);peekExecution(false)}
        useEffect(()=>{
          if(!focus||!w||focus!==w.id)return
          const timer=requestAnimationFrame(()=>root.current?.scrollIntoView?.({block:'nearest'}))
          return ()=>cancelAnimationFrame(timer)
        },[focus,nav,w?.id])
        const act=async body=>{
          if(lock.current)return
          const stepCommand=['followStep','pauseStep','acceptStep','backStep','advanceStep','finishStep'].includes(body.op)
          lock.current=true;wait(true);report('')
          try{
            const result=await api('groupWorkflow',{...body,session:sid,team:data.team,bindingId:data.bindingId,confirmed:true})
            if(body.op==='rerun'&&(result.id!==body.id||!(result.version>body.version)))
              throw Error('未能确认重跑结果，请刷新计划查看当前进度。')
            if(stepCommand){
              changeView(null)
              if(body.op!=='finishStep')requestAnimationFrame(()=>root.current?.querySelector?.('.at97-stage')?.scrollIntoView?.({block:'nearest'}))
            }
            else clear()
            if(['applyRevision','confirm','rerun','discard'].includes(body.op)){inspect(null);expandHistory(false)}
            if(['linkTurn','unlinkTurn'].includes(body.op))changeView({phase:body.phase})
            if(body.op==='applyRevision'){propose(null);advise('')}
            if(['draft','use'].includes(body.op))onSaved(result.id)
            if(body.op==='rerun'){
              tell('已提交重跑 · '+replay.preview.affected.map(t=>t.id).join('、')+'。历史交付已保留。')
            }
            await refresh(sid,true)
          }catch(e){
            const error=e.message||'操作未完成，请刷新原计划。'
            if(body.op==='rerun'){
              review({...replay,preview:null,error})
              refresh(sid,true)
            }else{
              report(error)
              if(stepCommand)refresh(sid,true)
            }
          }
          finally{lock.current=false;wait(false)}
        }
        const action=(op,plan=w)=>({op,id:plan?.id,version:plan?.version})
        const executors=people.filter(m=>m.id!==data.leader)
        const canSkip=w&&!w.tasks.length&&!w.basis&&w.anchor.startsWith('u:')&&executors.length>0
        const skipPreview=()=>{
          const member=executors.find(m=>m.id===w.draft[0].member)||executors[0]
          const text=[w.goal,...(w.editTasks||w.draft).map(t=>[t.id+' · '+t.task,...(t.duties||[]),t.after.length?'前置步骤 '+t.after.join('、'):'',
            ...t.acceptance.map(a=>'验收要求 · '+a)].filter(Boolean).join('\n'))].join('\n\n')
          confirm({...action('skip'),member:member.id,memberRevision:member.revision,text})
        }
        const skipping=ask?.op==='skip'
        const skipForm=()=>{
          const current=executors.find(m=>m.id===ask.member)
          const stale=w.version!==ask.version||!current||current.revision!==ask.memberRevision||!data.groupDelegate
          return box('at26-fields at9-approval',h('strong',null,'本次跳过计划'),
            box('at9-subtle','整项交给一位成员。确认后移除这份草案，会话设置保持不变。'),
            h('select',{'aria-label':'本次执行成员',value:ask.member,disabled:pending,onChange:e=>{
              const m=executors.find(a=>a.id===e.target.value)
              if(m)confirm({...ask,member:m.id,memberRevision:m.revision})
            }},...executors.map(m=>h('option',{key:m.id,value:m.id},m.name))),
            area('本次完整要求',ask.text,text=>confirm({...ask,text}),16000,5),
            stale&&box('at9-error','计划或成员已变化，请返回后重新选择。'),
            ask.text.length>16000&&box('at9-error','合并后的要求超过 16000 字，请精简后再委派。'),
            data.approval&&box('at9-subtle','仍需团队审批。'),
            box('at9-links',btn('确认委派',()=>act(ask),'at9-primary',pending||stale||!ask.text.trim()||ask.text.length>16000),
              claim('返回计划',()=>confirm(null),true)))
        }
        const tasks=w?[...w.tasks,...w.draft]:[]
        const relations=workflowRelations(tasks,node)
        const projectOf=(t,run)=>run&&data.projects.find(p=>p.run===run&&(!p.workflow||p.workflow===w.id)&&
          (!p.node||p.node===t.id)&&(run!==t.run||!t.thread||t.thread===p.thread))
        const record=(t,run,beforeOpen)=>{
          const p=projectOf(t,run)
          return p?.sessionId?btn('成员会话 ↗',()=>{beforeOpen?.();openSource(p)},'at9-link at37-original'):null
        }
        const preview=async(t,v,includeSource=false,note='')=>{
          if(lock.current||!v.available)return
          const body={...action('previewRerun'),session:sid,team:data.team,bindingId:data.bindingId,run:v.run,includeSource}
          const frame={...body,node:t.id,note}
          lock.current=true;wait(true);highlight(t.id);review(frame);tell(null);report('');confirm(null)
          try{
            const p=await api('groupWorkflow',body)
            const scope=workflowRelations(w.tasks,t.id)
            const affected=w.tasks.filter(s=>s.run&&(scope.get(s.id)?.side==='downstream'||includeSource&&s.id===t.id))
            const preserved=w.tasks.filter(s=>!affected.includes(s))
            if(p.id!==w.id||p.version!==w.version||p.run!==v.run||p.source?.run!==v.run||p.source.id!==t.id||
              p.source.ordinal!==v.ordinal||p.includeSource!==includeSource||!Array.isArray(p.affected)||!Array.isArray(p.preserved)||
              !p.blocked&&(!p.token||!p.affected.length||p.affected.length!==affected.length||p.preserved.length!==preserved.length||
                !affected.every(s=>p.affected.some(x=>x.id===s.id&&x.run===s.run))||!preserved.every(s=>p.preserved.includes(s.id))))
              throw Error('重跑范围与所选版本不一致，请刷新计划。')
            review(current=>current===frame?{...frame,preview:p}:current)
          }catch(e){review(current=>current===frame?{...frame,error:e.message||'未能读取重跑范围。'}:current)}
          finally{lock.current=false;wait(false)}
        }
        useEffect(()=>{
          if(replay)previewBox.current?.scrollIntoView?.({block:'nearest'})
        },[replay?.run,replay?.includeSource,replay?.preview,replay?.error])
        const files=v=>(v.files||[]).map((f,i)=>h('div',{key:i,className:'at42-file'},f.name,' · ',bytes(f.bytes),' · ',
          h('code',{title:f.digest},f.digest.slice(0,12))))
        const referenceOf=v=>{
          const ref=v.reference
          if(!ref)return null
          const source=w.tasks.find(s=>s.versions?.some(x=>x.run===ref.run&&x.ordinal===ref.ordinal))
          if(!source)return null
          const p=projectOf(source,ref.run),label='基于 '+source.id+' · 第 '+ref.ordinal+' 版'
          return p?btn(label+' ↗',()=>openRun(sid,p),'at9-link at42-source'):box('at9-subtle',label)
        }
        const versionStamp=v=>JSON.stringify([v?.run,v?.ordinal,v?.status,v?.excerpt,v?.files])
        const rerunBox=(t,v)=>{
          const {preview:p,includeSource,note,error}=replay
          const stale=w.version!==replay.version||!v.available||p&&(versionStamp(p.source)!==versionStamp(v)||
            p.affected.some(x=>{
              const step=w.tasks.find(s=>s.id===x.id)
              return step?.run!==x.run||versionStamp(step.versions.find(r=>r.run===x.run))!==versionStamp(x)
            }))
          const ready=p?.token&&!stale&&!p.blocked&&data.groupDelegate
          const submit=()=>ready&&act({...action('rerun'),run:v.run,includeSource,token:p.token,note:note.trim()})
          return h('div',{className:'at42-preview at26-fields',ref:previewBox,'aria-label':'确认重跑范围'},
            h('strong',null,'重跑范围 · '+t.id+' 第 '+v.ordinal+' 版'),
            tick('连本步一起重做',includeSource,on=>preview(t,v,on,note)),
            box('at9-subtle',includeSource?'把选中交付作为修订参考，重新执行本步及已执行的下游。':
              '直接沿用所选版本，只重跑已执行的下游。'),
            stale?box('at9-error','计划或交付已变化，请重新预览。'):error?box('at9-error',error):!p?
              box('at9-subtle','正在核对交付和文件…'):
              h(React.Fragment,null,
                box('at42-affected',h('strong',null,'所选交付 · '+p.source.id+' 第 '+p.source.ordinal+' 版'),
                  p.source.excerpt&&box('at9-small',p.source.excerpt),...files(p.source)),
                p.affected.length>0&&h('strong',null,'将重跑 '+p.affected.length+' 步'),
                ...p.affected.map(x=>h('div',{key:x.id,className:'at42-affected','data-rerun-step':x.id},
                  box('at9-row',h('strong',{className:'at9-fill'},x.id+' · 第 '+x.ordinal+' 版 · '+statusName(x.status)),record(x,x.run)),
                  box('at9-small',x.task),...files(x))),
                p.preserved.length>0&&box('at9-subtle','保留不动 · '+p.preserved.join('、')),
                box('at42-consequence',p.approval?'仍须按原要求审批。':'沿用原有工具权限和审批规则。',
                  '将产生新的模型调用。保留历史交付，不撤销已执行的操作。'),
                p.blocked&&box('at9-error',p.blocked)),
            area('重跑说明（可选）',note,value=>review({...replay,note:value}),2000,2),
            box('at9-links',btn('取消',()=>review(null),'at9-link',pending),
              btn('重新预览',()=>preview(t,v,includeSource,note),'at9-action',pending||!v.available),
              btn('确认重跑'+(ready?' '+p.affected.length+' 步':''),submit,'at9-primary at42-confirm',pending||!ready)))
        }
        const blank=used=>{
          let n=1
          while(used.some(t=>t.id==='T'+n))n++
          return {id:'T'+n,member:'',task:'',after:[],kind:'general',acceptance:'',model:'',tools:''}
        }
        const start=(op,source)=>{
          review(null);tell(null)
          const existing=op==='edit'||op==='append'?w:null
          const draft=source?.tasks||(op==='edit'?w.editTasks||w.draft:null)
          edit({op,id:existing?.id,version:existing?.version,goal:existing?.goal||basis?.task||'',autoRepair:existing?.autoRepair||false,
            prior:existing?.tasks||[],tasks:draft?draft.map(t=>({...t,acceptance:t.acceptance.join('\n'),tools:t.tools.join(' ')})):
              [blank(existing?.tasks||[])]})
          confirm(null);report('')
        }
        const change=patch=>edit({...form,...patch})
        const update=(row,patch)=>change({tasks:form.tasks.map(t=>t===row?{...t,...patch}:t)})
        const assignments=t=>{
          const ids=t.members
          const options=[['','待办池 · 空闲成员领取'],['$group','多人协作 · 并行交付'],...people.map(a=>[a.id,a.name+' · '+a.model])]
          const toggle=(id,on)=>{
            const next=on?[...ids,id]:ids.filter(x=>x!==id)
            update(t,{members:next,duties:next.map(x=>t.duties?.[ids.indexOf(x)]||'')})
          }
          return box('at26-fields',opts(options,ids?'$group':t.member,member=>{
            if(member==='$group')update(t,{member:'',members:t.member?[t.member]:[],duties:t.member?['']:[]})
            else update(t,{member,members:undefined,duties:undefined})
          },t.id+' 执行成员'),ids&&box('at26-fields at65-assign',
            box('at9-subtle','选择至少两人。每人独立交付，全部通过验收后再进入下游。'),
            ...people.map(m=>{
              const i=ids.indexOf(m.id)
              return h('div',{key:m.id,className:'at65-person'},
                tick(m.name,i>=0,on=>toggle(m.id,on)),
                i>=0&&area(t.id+' · '+m.name+' 的个人分工（可选）',t.duties?.[i]||'',value=>
                  update(t,{duties:ids.map((_,j)=>j===i?value:t.duties?.[j]||'')}),2000,2))
            }),
            ids.some(id=>!people.some(m=>m.id===id))&&box('at9-error','原协作成员不可用，请重新选择。',
              claim('清除成员',()=>update(t,{members:[],duties:[]}),true)),
            ids.length>1&&box('at9-subtle','已选 '+ids.length+' 人。建议分别说明负责的文件和范围，避免重复写入。')))
        }
        const save=()=>act({op:form.op,id:form.id,version:form.version,goal:form.goal,autoRepair:form.autoRepair,
          ...basis?{fromRun:basis.run,stamp:basis.stamp}:{},
          tasks:form.tasks.map(t=>({...t,acceptance:t.acceptance.split('\n').map(s=>s.trim()).filter(Boolean),tools:t.tools.split(/[\s,，]+/).filter(Boolean)}))})
        const editor=()=>{
          const all=[...form.prior.filter(t=>!t.stageId||t.id===t.stageId),...form.tasks]
          const used=form.prior.length+form.tasks.reduce((count,t)=>count+(t.members?.length||1),0)
          const invalid=used>16||form.tasks.some(t=>t.members&&(t.members.length<2||t.members.some(id=>!people.some(m=>m.id===id))))
          const stale=form.id&&!plans.some(x=>x.id===form.id&&x.version===form.version)
          return box('at26-fields',h('strong',null,form.prior.length?'追加待确认步骤':'编辑计划草案'),
            form.prior.length?box('at9-plain',form.goal):area('本次总目标',form.goal,goal=>change({goal}),2000,2),
            ...form.tasks.map(t=>h('div',{key:t.id,className:'at35-node at26-fields'},
              box('at9-row',h('strong',{className:'at9-fill'},t.id),
                claim('移除',()=>change({tasks:form.tasks.filter(x=>x!==t).map(x=>({...x,after:x.after.filter(id=>id!==t.id)}))}),true,form.tasks.length===1)),
              h('details',null,h('summary',null,'所属计划步骤 · '+(t.phase||t.id)),
                box('at9-subtle','多个动作填写同一个步骤编号，在下方选择前置动作。留空时单独成步。'),
                input('步骤编号',t.phase||'',phase=>update(t,{phase}),32),
                input('步骤目标',t.phaseTitle||'',phaseTitle=>update(t,{phaseTitle}),120)),
              assignments(t),
              area(t.id+(t.members?' 共同要求':' 要求'),t.task,task=>update(t,{task}),4000),
              opts(kinds,t.kind,kind=>update(t,{kind}),t.id+' 任务类型'),
              area('验收条件，每行一项'+(t.kind==='general'?'（可选）':''),t.acceptance,acceptance=>update(t,{acceptance}),6000,2),
              all.length>1&&h('details',{open:t.after.length>0||undefined},
                h('summary',null,'等待前置步骤 · '+(t.after.join('、')||'无')),
                ...all.filter(x=>x!==t).map(x=>h('div',{key:x.id},tick(x.id+' · '+x.task.slice(0,45),t.after.includes(x.id),
                  on=>update(t,{after:on?[...t.after,x.id]:t.after.filter(id=>id!==x.id)}))))),
              h('details',null,h('summary',null,'模型与授权筛选'+(t.model||t.tools?' · 已设置':'')),
                input('指定模型名（可选）',t.model,model=>update(t,{model}),240),
                input('必要工具名，空格分隔（可选）',t.tools,tools=>update(t,{tools}),1600)))),
            used<16&&claim('＋ 添加步骤',()=>change({tasks:[...form.tasks,blank(all)]}),true),
            box(used>16?'at9-error':'at9-subtle',new Set(all.map(phaseOf)).size+' 步 · '+used+' / 16 项分工 · 同时最多执行 3 项'),
            !form.prior.length&&tick('验证或评审明确失败时，允许自动追加一次修复与复审，最多共 16 项。',form.autoRepair,autoRepair=>change({autoRepair})),
            box('at9-subtle','保存后可以继续修改。只有确认后才会派发，原有工具授权和团队审批仍生效。'),
            stale&&box('at9-error','原计划已有更新。请取消后查看最新版本。'),
            box('at9-links',btn('保存草案',save,'at9-primary',pending||invalid||stale||!form.goal.trim()||form.tasks.some(t=>!t.task.trim()||t.kind!=='general'&&!t.acceptance.trim())),
              claim('取消',()=>edit(null),true)))
        }
        const step=(t,draft=false)=>{
          const project=projectOf(t,t.run),r=relations.get(t.id)
          const status=draft?'待确认':t.supersededBy?'已转复审':t.reason||project?.receipt?.label||statusName(t.status)
          const q=t.quality
          const passed=t.acceptance.filter(item=>q?.status!=='stale'&&q?.criteria?.some(c=>c.item===item&&c.passed)).length
          const versions=t.versions?.slice().reverse()||[]
          const links=project&&h(React.Fragment,null,record(t,t.run),data.canPost&&runMenu(project,selectedRun===t.run,()=>manage(t.run)))
          return h('div',{key:t.id,className:'at35-node at26-fields','data-workflow-node':t.id,
            'data-relation':r?.side,'data-distance':r?.depth},
            h('button',{type:'button',className:'at9-taskTitle at42-step','aria-pressed':r?.side==='selected',
              title:'收起任务详情',onClick:()=>pick(null)},
              span('at9-row',h('strong',{className:'at9-fill'},(t.stageId||t.id)+' · '+who(t.member)),
                r&&span('at42-badge',r.label),span('at9-role',kinds.find(k=>k[0]===t.kind)?.[1])),
              span('at9-subtle',t.after.length?'前置 '+[...new Set(t.after.map(id=>tasks.find(s=>s.id===id)?.stageId||id))].join(' + ')+' → '+(t.stageId||t.id):'无前置依赖',t.pool&&t.member?' · 已领取':''),
              span('at9-plain',t.task)),
            t.duty&&box('at9-plain','个人分工 · '+t.duty),
            (t.model||t.tools.length>0)&&box('at9-subtle',[t.model,t.tools.join('、')].filter(Boolean).join(' · ')),
            t.acceptance.length>0&&box('at9-subtle','验收 '+passed+' / '+t.acceptance.length+' 项通过 · '+
              (passed<t.acceptance.length?(t.acceptance.length-passed)+' 项待验收 · ':'')+t.acceptance.join('、')),
            q&&h('details',{open:q.status!=='passed'},h('summary',null,q.label||'验收结果'),
              ...(q.criteria||[]).map((c,i)=>h('div',{key:i,className:'at9-plain'},(c.passed?'✓ ':'○ ')+c.item+(c.evidence?' · '+c.evidence:''))),
              ...(q.issues||[]).map((issue,i)=>h('div',{key:'i'+i,className:'at9-error'},issue))),
            project?.progress?.length>0&&box('at9-subtle',project.progress.at(-1).text),
            box('at9-subtle',[status,project?.execution?.actualModel||project?.model,
              elapsed(project?.execution?.elapsedMs||project?.receipt?.elapsedMs),memberTokens(project?.execution?.tokens||project?.receipt?.tokens)].filter(Boolean).join(' · ')),
            project?.execution?.monitor&&project.execution.task!==null?h(WorkerLog,{key:project.run,sid,data,p:project,actions:links}):links&&box('at66-actions',links),
            t.run&&h(ProjectReferences,{key:t.run,sid,data,run:t.run}),
            versions.length>0&&h('details',{className:'at42-history'},
              h('summary',null,'交付版本与重跑 · '+versions.length),
              ...versions.map(v=>h('div',{key:v.run,className:'at26-fields at42-version','data-workflow-version':v.run},
                box('at9-row',h('strong',{className:'at9-fill'},'第 '+v.ordinal+' 版'+(v.current?' · 当前':'')),span('at9-subtle',statusName(v.status))),
                referenceOf(v),
                v.available?box('at9-small',v.excerpt):box('at9-subtle','此版本没有可用的交付。'),
                ...v.available?files(v):[],
                box('at9-links',record(t,v.run),
                  v.available&&data.canPost&&h('button',{type:'button',className:'at9-action at42-preview-button',
                    disabled:pending||!data.groupDelegate,onClick:()=>preview(t,v)},'从此版重跑')),
                replay?.id===w.id&&replay.node===t.id&&replay.run===v.run&&rerunBox(t,v)))))
        }
        const prior=w?.basis||basis
        const readBasis=async run=>{
          if(lock.current)return
          lock.current=true;wait(true);report('');choose(null)
          try{
            const ref=await api('groupWorkflow',{session:sid,team:data.team,bindingId:data.bindingId,op:'basis',run})
            if(ref.run!==run||!ref.stamp)throw Error('交付已变化，请刷新后重试。')
            choose(ref);expand(true)
          }catch(e){report(e.message||'原交付不可用，请刷新。')}
          finally{lock.current=false;wait(false)}
        }
        const quick=fix=>{
          const member=people.find(a=>a.id===basis.member)?.id||''
          const second=people.find(a=>a.id!==member&&a.id!==data.leader)?.id||''
          const title=fix?'修复并验证':'复核交付'
          const tasks=fix?[
            {id:'Fix',kind:'fix',member,task:'沿用已交付的排查结论，在授权范围内修复已确认的问题。证据不足时停止并说明缺口。',
              acceptance:['说明根因和修改位置，提供修复前后的验证结果']},
            {id:'Verify',kind:'verify',member:second,after:['Fix'],task:'根据修复交付执行回归验证，检查原问题和相关场景。',
              acceptance:['列出验证步骤、实际结果和仍存在的风险']}
          ]:[{id:'Review',kind:'review',member:second,task:'复核原交付的结论、依据和遗漏，给出明确的复核结论。',
            acceptance:['逐项列出核对依据与未解决问题']}]
          act({op:'draft',fromRun:basis.run,stamp:basis.stamp,goal:title+' · '+basis.task,tasks})
        }
        const draftCount=new Set(w?.draft.map(phaseOf)).size
        const graphs=planGraphs(tasks,w,who,projectOf)
        const {stages,totals,live}=graphs
        const overview=view?!!view.plan:!w?.tasks.length
        const pinned=view?.plan?view.phase:view?.phase||live?.id
        const group=stages.get(pinned)||[]
        const total=totals.find(t=>t.id===pinned)
        const latest=total?.phaseRound||0
        const changeView=(next,selected=null)=>{
          inspect(next);highlight(selected);review(null);expandHistory(false);setLinkKey('')
        }
        const planView=id=>changeView({plan:true,phase:id})
        const selectStage=(id,wide)=>{
          if(!id)return planView(null)
          changeView({phase:id})
          if(wide)requestAnimationFrame(()=>root.current?.querySelector('.at65-stage .at50-open')?.click())
        }
        const showRound=(phase,round,id=null)=>changeView({phase,round},id)
        const pick=id=>{
          if(id!==replay?.node)review(null)
          highlight(id)
          if(!view&&id)inspect({phase:pinned,round:latest})
        }
        // Navigation commands are consumed once. Refreshes may append work, but
        // must never move someone reading a historical round to a newer graph.
        const consumed=useRef(null)
        useEffect(()=>{
          if(!w)return
          const link=focusFlow?.workflow===w.id&&consumed.current!==focusFlow.nonce?focusFlow:null
          if(link)consumed.current=link.nonce
          const run=link?link.run:selectedRun
          const target=runTarget(tasks,run)
          if((link||target)&&(form||proposal))peekExecution(true)
          if(link?.view==='plan'){planView(link.phase||live?.id);return}
          if(link?.view==='step'||link?.view==='node'||target){
            const phase=target?.phase||link?.phase
            const id=target?.node||link?.node
            const round=target?.round||link?.round
            if(!stages.has(phase)||target&&(link?.phase&&link.phase!==phase||link?.node&&link.node!==id||
                target.round&&link?.round&&link.round!==target.round)){
              changeView({missing:true});return
            }
            changeView({phase,round,run},link?.view==='step'?null:id)
          }
        },[w?.id,selectedRun,nav,focusFlow?.nonce])
        const context={sid,data,anchor:w?.anchor,workflow:w?.id,manage}
        const diagramProps={who,projectOf,members:data.members,openSource}
        const requestHistory=!inactive&&(latest>1||!!view?.run&&!group.some(t=>t.run===view.run))
        useEffect(()=>{
          if(!pinned||!w||!requestHistory)return
          let closed=false
          const query={...action('history'),phase:pinned,session:sid,team:data.team,bindingId:data.bindingId}
          const fetchHistory=async()=>{
            try{
              const result=await api('groupWorkflow',query)
              if(closed)return
              if(result.id!==query.id||result.phase!==query.phase||result.version!==query.version||!Array.isArray(result.rounds))
                throw Error('计划记录已变化，请刷新后重试。')
              loadArchive({...query,rounds:result.rounds})
            }catch(e){if(!closed)loadArchive({...query,error:e.message||'请刷新计划后重试。'})}
          }
          fetchHistory()
          return ()=>{closed=true}
        },[sid,w?.id,w?.version,pinned,data.team,data.bindingId,requestHistory])
        const valid=archive?.id===w?.id&&archive?.version===w?.version&&archive?.phase===pinned&&
          archive?.session===sid&&archive?.team===data.team&&archive?.bindingId===data.bindingId
        const priorRounds=valid&&archive.rounds?archive.rounds.filter(f=>f.round>0&&f.round<latest):[]
        const current={round:latest,tasks:group}
        const rounds=phaseTimeline(data,w,pinned,current,priorRounds)
        // Move with an explicit advance only when reading the former live
        // round. A history selection or an overview stays where it was.
        const previousPhase=useRef(w?.focus?.phase)
        useEffect(()=>{
          const previous=previousPhase.current,phase=w?.focus?.phase
          previousPhase.current=phase
          if(!previous||!phase||phase===previous||view?.plan||view?.missing||view&&view.phase!==previous)return
          const top=rounds[0]
          if(view?.source?view.source!==top?.source:view?.round!=null&&(top?.source||view.round!==top?.round))return
          if(view?.run&&!top?.tasks.some(t=>t.run===view.run))return
          changeView(null)
        },[w?.focus?.phase])
        const count=total?.totalRounds||0
        const openFrame=f=>f.source?changeView({phase:pinned,source:f.source}):showRound(pinned,f.round)
        const historyNote=requestHistory&&(!valid?box('at9-subtle','正在读取历史轮次…'):
          archive.error&&box('at9-error','历史轮次读取失败 · '+archive.error))
        const roundLine=f=>{
          if(f.source){
            const states=f.tasks.map(t=>workflowState(t,data.projects.find(p=>p.run===t.run),f.child?.draft.includes(t)))
            const state=f.stopped?['hold','已停止']:['error','running','hold','draft','wait','done','review'].map(k=>states.find(s=>s[0]===k)).find(Boolean)||
              (f.replies.length?['done','已回复']:['wait','会话记录'])
            return h('button',{key:f.source,type:'button',className:'at9-taskTitle at76-round',
              'data-round-open':f.number,onClick:()=>openFrame(f)},
              span('at76-ordinal','第 '+f.number+' 轮'),span('at76-about',span('at76-brief',f.title),
                span('at76-brief at9-subtle',f.child?.goal||f.replies.at(-1)?.text||f.tasks[0]?.task||''),
                h('time',{className:'at9-subtle'},format(f.created))),
              h('span',{className:'at76-tone','data-tone':state[0]},state[1]),glyph('chev'))
          }
          const own=f.tasks.filter(t=>!t.round||t.round===f.round)
          const work=own.length?own:f.tasks
          const stamp=f.created||work.map(t=>projectOf(t,t.run)?.receipt?.started).filter(Boolean).sort((a,b)=>a-b)[0]
          const about=work.map(t=>who(t.member)+' · '+(t.duty||t.task)).join('，')
          const result=work.flatMap(t=>{
            const v=t.run&&group.find(s=>s.id===t.id)?.versions?.find(x=>x.run===t.run)
            return v?.available&&v.excerpt?[v.excerpt]:[]
          }).join(' · ')
          const states=work.map(t=>workflowState(t,projectOf(t,t.run),t.pending||w.draft.includes(t)))
          const state=['error','running','hold','draft','wait','done','review'].map(key=>states.find(a=>a[0]===key)).find(Boolean)
          const label=f.round?'第 '+f.number+' 轮':w.archived?'未执行':'预览分工'
          return h('button',{key:f.round,type:'button',className:'at9-taskTitle at76-round',title:[about,result].filter(Boolean).join('\n'),
            'data-round-open':f.number,onClick:()=>openFrame(f)},
            span('at76-ordinal',label),span('at76-about',span('at76-brief',about),
              result&&span('at76-brief at9-subtle',result),
              stamp&&h('time',{className:'at9-subtle'},format(stamp))),
            state&&h('span',{className:'at76-tone','data-tone':state[0]},state[1]),glyph('chev'))
        }
        const liveButton=()=>h('button',{type:'button','data-flow-live':'',className:'at9-link at76-nav',
          onClick:()=>changeView(null)},glyph('reset'),'返回当前轮次')
        const fullPlan=()=>h('button',{type:'button','data-flow-plan':'',className:'at9-action at76-nav',
          onClick:()=>planView(pinned)},glyph('branch'),'查看全部计划')
        const openWide=()=>{
          changeView({phase:pinned})
          requestAnimationFrame(()=>root.current?.querySelector('.at65-stage .at50-open')?.click())
        }
        const planGraph=()=>box('at26-fields at76-flow',
          box('at9-row at76-heading',h('strong',{className:'at9-fill'},'全部计划'),
            w.tasks.length>0&&liveButton()),
          h(WorkflowGraph,{...diagramProps,key:w.id,tasks:totals,
            relations:workflowRelations(totals,pinned),plan:w,pick:selectStage,openStep:total?openWide:undefined,
            flowContext:{...context,history:t=>planView(t.id)}}),
          total&&box('at76-rounds',box('at9-row',h('strong',{className:'at9-fill'},pinned+' · '+total.task),
            span('at9-role',count?'共 '+count+' 轮':w.archived?'未执行':'尚未开始')),
            ...rounds.map(roundLine),historyNote))
        const stepAction=op=>act({...action(op),phase:pinned,revision:w.focus?.revision||0,stamp:w.focus?.stamp})
        const stageControl=()=>{
          const f=w.focus
          if(!data.canPost||!f?.following||w.held==='本次工作已停止')return null
          const token=JSON.stringify([w.id,w.version,f.phase,f.revision,f.stamp])
          const move=(op,target)=>act({...action(op),phase:f.phase,revision:f.revision,stamp:f.stamp,...(target?{target}:{})})
          const ids=[...new Set(w.tasks.map(t=>t.phase||t.stageId||t.id))]
          const last=w.state==='done'&&!f.returning&&!f.next.length
          const status=f.accepted?(last?'待归档':'待推进'):f.ready?'待验收':w.held?'已暂停':'等待交付'
          return box('at97-stage',
            box('at9-row',h('strong',{className:'at9-fill'},'第 '+(ids.indexOf(f.phase)+1)+' / '+ids.length+' 步 · '+f.stage),
              span('at9-role',status)),
            box('at9-links',
              (overview||pinned!==f.phase)&&claim('返回当前步骤',()=>changeView(null),true),
              f.previous&&claim('回退至'+f.previous.name,()=>askBack(token),true,!f.canBack),
              !f.accepted?claim(last?'完成并归档':'推进下一步',()=>{},false,true):
                last?claim('完成并归档',()=>move('finishStep')):
                f.next.map(n=>h('button',{key:n.id,type:'button',className:'at9-action',disabled:pending,
                  'data-step-next':n.id,onClick:()=>move('advanceStep',n.id)},'推进至'+n.name))),
            !f.accepted&&box('at9-subtle',f.ready?'请先展开步骤验收单，确认最新交付。':'当前步骤交付并验收后可推进。'),
            f.previous&&!f.canBack&&box('at9-subtle','请先处理执行中的任务、审批或计划调整，再回退。'),
            backToken===token&&f.canBack&&box('at26-fields',
              box('at9-plain','回退到「'+f.previous.name+'」后需重新验收。保留文件和历史轮次，不自动重跑。'),
              box('at9-links',claim('取消',()=>askBack(null),true),claim('确认回退',()=>move('backStep',f.previous.id)))))
        }
        const reviewStep=()=>{
          const f=w.focus
          const keys=new Set(f.keys)
          const items=data.group.filter(m=>!m.deleted&&keys.has(m.key))
          // Only original publications in this snapshot count. A leader's
          // summary can refer to an attachment from a different step.
          const files=items.filter(m=>m.media?.length).map(m=>m.kind==='reply'?m:
            {...m,deliveries:m.media.map(file=>edition46(m,file)).filter(Boolean)})
          const token=JSON.stringify([w.id,w.version,f.phase,f.revision,f.stamp,f.ready])
          const seen=reviewed===token
          const name='步骤验收单.md',text=()=>stepReviewText(w,items,who)
          const canAccept=seen&&f.ready&&!!f.stamp&&!pending
          const status=!f.following?'已暂停归入':f.accepted?'已验收':f.ready?'待验收':'等待交付'
          const hint=!f.following?'新消息暂不归入，已启动的任务继续执行。后续步骤仍需验收并明确推进。':
            f.accepted?followHint:!f.ready?'暂停归入只影响新消息，不会启动后续步骤。':
            seen?'确认交付后，可在本页推进或通过主会话发出指令。':'请展开验收单，核对后再确认最新交付。'
          return box('at26-fields at-step-review',
            box('at9-row',h('strong',{className:'at9-fill'},'验收文件 · '+status),
              f.following?claim('暂停归入',()=>stepAction('pauseStep'),true):
                claim('继续归入',()=>stepAction('followStep'),true,!!conflict||!!w.held)),
            !f.following&&conflict&&box('at9-error',conflict),
            f.notice&&box('at9-error',f.notice),
            f.following&&f.accepted&&box('at75-guide','可在上方操作，也可'+advanceHint(w)),
            box('at9-subtle',hint),
            ...files.map(item=>h(DeliveryFiles,{key:item.key,sid,data,item})),
            h('details',{key:token,'data-step-review':'',onToggle:e=>{if(e.currentTarget.open)markReviewed(token)}},
              h('summary',null,name),
              seen&&h('div',{className:'at-step-preview',tabIndex:0,'aria-label':'步骤验收单预览'},
                deliveryBody({f:{name},mode:'markdown',text:text()}))),
            box('at9-row',btn('下载验收单',()=>downloadQa(name,text()),'at9-link'),span('at9-fill'),
              f.following&&!f.accepted&&h('button',{type:'button',className:'at9-primary','data-step-accept':'',
                disabled:!canAccept,onClick:()=>canAccept&&stepAction('acceptStep')},'确认最新交付')))
        }
        const turnActions=(frame,past)=>{
          if(!data.canPost||!w.canLinkTurns||!group.some(t=>w.tasks.includes(t))||w.focus?.notice==='已归档')return null
          const occupied=new Set(plans.flatMap(plan=>(plan.turns||[]).map(t=>t.source)))
          const eligible=data.group.filter(m=>m.mine&&!m.deleted&&m.key.startsWith('u:')&&m.key!==w.anchor&&!occupied.has(m.key)).reverse()
          const available=!past&&!w.focus&&!w.held
          return box('at26-fields',
            !past&&w.focus?.phase===pinned&&w.held!=='本次工作已停止'&&reviewStep(),
            (available||frame.source)&&box('at9-links',
              available&&claim('持续跟进本步骤',()=>stepAction('followStep'),false,!!conflict),
              frame.source&&claim('定位到主会话',()=>locate43(sid,data,frame.source,true),true)),
            available&&conflict&&box('at9-subtle',conflict),
            h('details',{key:pinned,className:'at63-graph'},h('summary',null,'归入历史会话'),
              box('at9-subtle','仅关联这次提问和对应回复，不会重新执行。'),
              eligible.length?box('at26-fields',h('select',{'aria-label':'选择历史提问',value:linkKey,style:{width:'100%',minWidth:0},
                onChange:e=>setLinkKey(e.target.value)},h('option',{value:''},'选择本会话中的历史提问'),
                ...eligible.map(m=>h('option',{key:m.key,value:m.key},format(m.time)+' · '+m.text.slice(0,90)))),
                claim('归入本步骤',()=>act({...action('linkTurn'),phase:pinned,source:linkKey}),false,!linkKey)):
                box('at9-subtle','没有其他可归入的提问。'),
              frame.source&&claim('移出本步骤（保留原消息）',()=>act({...action('unlinkTurn'),phase:pinned,source:frame.source}),true)))
        }
        const turnDetail=(frame,past)=>{
          const projectOf=(t,run)=>data.projects.find(p=>p.run===run&&!t.hidden)
          const focus=frame.tasks.find(t=>t.id===node),job=focus&&projectOf(focus,focus.run)
          return box('at26-fields',
            box('at9-row',h('strong',{className:'at9-fill'},'第 '+frame.number+' 轮 · '+(frame.child?'分步计划':frame.tasks.length?'成员委派':'沟通记录')),
              span('at9-subtle',frame.stopped?'已停止':format(frame.created))),
            box('at9-plain',frame.title),
            frame.tasks.length>0&&h(WorkflowGraph,{...diagramProps,key:frame.source,projectOf,mode:'step',
              plan:frame.child||{draft:[],version:1,goal:frame.title},tasks:frame.tasks,label:past?'历史协作图':'协作图',
              relations:workflowRelations(frame.tasks,node),pick:id=>{inspect({phase:pinned,source:frame.source});highlight(id)}}),
            focus&&box('at63-prior',h('strong',null,who(focus.member)),box('at9-plain',focus.duty||focus.task),
              job?.sessionId&&claim('成员会话 ↗',()=>openSource(job),true),
              job?.execution?.monitor&&h(WorkerLog,{key:job.run,sid,data,p:job})),
            ...frame.replies.map(m=>h('details',{key:m.key,className:'at63-graph'},
              h('summary',null,'负责人回复 · '+(m.text||'').slice(0,38)),box('at9-plain',m.text))))
        }
        const detailGraph=()=>{
          const missing=()=>box('at26-fields',historyNote||box('at9-subtle','未能核对这次执行，已保留原定位。'),
            box('at9-links',liveButton(),fullPlan()))
          if(view?.missing||!total)return missing()
          // An older message can point to a run whose node is reused in more
          // than one round. Verify the exact run and never guess by actor/time.
          const frame=view?.source?rounds.find(f=>f.source===view.source):view?.round!=null?rounds.find(f=>f.round===view.round):view?.run?
            rounds.find(f=>f.tasks.some(t=>t.run===view.run&&(!t.round||t.round===f.round))):rounds[0]
          if(!frame||view?.run&&!frame.tasks.some(t=>t.run===view.run))return missing()
          const past=frame!==rounds[0]
          const editing=frame.tasks.filter(t=>t.pending||w.draft.includes(t))
          const layout=past&&!frame.source&&frame.round!==latest?planGraphs(frame.tasks,{draft:editing,inputs:frame.inputs},who,projectOf):graphs
          if(!layout.stages.has(pinned))return missing()
          const local=layout.diagram(pinned)
          const focused=layout.stages.get(pinned).find(t=>t.id===node)
          const project=focused&&projectOf(focused,focused.run)
          const title=layout.totals.find(t=>t.id===pinned).task
          const following=!past&&live.id===pinned
          const phaseNum=String(totals.indexOf(total)+1).padStart(2,'0')
          return h('section',{className:'at26-fields at65-stage at76-flow','aria-label':'分步流程图',
            'data-stage':pinned,'data-round':frame.number,'data-archived':past||w.archived||undefined},
            box('at9-row at76-heading',box('at9-fill',
              box('at76-progress',(w.archived?'未执行':!frame.number?'分工预览':past?'历史轮次':following?'当前步骤':'执行记录')+' · '+phaseNum+' / '+String(totals.length).padStart(2,'0')),
              h('strong',{className:'at76-brief',title},title)),fullPlan()),
            !following&&!w.archived&&w.tasks.length>0&&box('at9-row at76-track',span('at9-fill at9-ell','当前 · '+live.id+(live.totalRounds?' 第 '+live.totalRounds+' 轮':'')),liveButton()),
            past&&claim('返回本步骤最新一轮',()=>changeView({phase:pinned}),true),
            (count>1||rounds.length>1)&&box('at76-rounds',
              h('button',{type:'button',className:'at9-taskTitle at76-expand','aria-expanded':showHistory,'data-flow-history':'',
                onClick:()=>expandHistory(v=>!v)},glyph('clock'),past?'其他轮次':'历史轮次',span('at9-count',Math.max(count-1,rounds.length-1)),
                span('at9-fill'),span('at9-subtle',showHistory?'收起':'展开'),glyph(showHistory?'down':'chev')),
              showHistory&&rounds.filter(f=>f!==frame).map(roundLine),showHistory&&historyNote),
            frame.source?turnDetail(frame,past):h(WorkflowGraph,{...diagramProps,key:pinned+'-'+frame.round,mode:'step',
              label:(frame.number?'第 '+frame.number+' 轮 · ':'')+(past?'历史协作图':'协作图'),
              flowContext:w.archived?undefined:{...context,past,history:count>1?()=>expandHistory(true):undefined},
              plan:{...w,goal:title,draft:editing},tasks:local,relations:workflowRelations(local,node),pick}),
            turnActions(frame,past),
            past&&box('at9-subtle','历史轮次仅供查看，状态随原分工更新。'),
            !frame.source&&focused&&(past||w.archived?box('at63-prior',h('strong',null,who(focused.member)),box('at9-plain',focused.duty||focused.task),
              focused.acceptance?.length>0&&box('at9-subtle','验收 · '+focused.acceptance.join('、')),
              focused.run&&h(ProjectReferences,{key:focused.run,sid,data,run:focused.run}),
              project?.execution?.monitor?h(WorkerLog,{key:project.run,sid,data,p:project,actions:record(focused,focused.run)}):record(focused,focused.run)):
              step(focused,w.draft.includes(focused))))
        }
        const suggest=async()=>{
          if(lock.current||!feedback.trim())return
          lock.current=true;wait(true);report('');propose(null);confirm(null)
          try{
            const result=await api('groupWorkflow',{...action('suggest'),session:sid,team:data.team,bindingId:data.bindingId,feedback})
            if(!result?.draft?.length||result.id!==w.id||result.version!==w.version)throw Error('计划已变化，请重新生成。')
            propose(result);chooseSample(null);selectPreview(null)
          }catch(e){report(e.message||'无法生成，请重试。')}
          finally{lock.current=false;wait(false)}
        }
        const revision=()=>{
          const stale=proposal&&(proposal.version!==w.version||proposal.id!==w.id)
          const retained=proposal&&!stale?w.tasks.filter(t=>proposal.locked.includes(t.id)):[]
          const revised=proposal&&!stale&&planGraphs([...retained,...proposal.draft],proposal,who,projectOf)
          const draftOnly=!w.tasks.length
          return box('at26-fields at66-proposal',
            h('strong',null,'调整计划'),
            area('输入调整建议，例如先分别检查前后端，再汇合复核',feedback,v=>{advise(v);propose(null)},3000,2),
            !proposal&&box('at9-subtle','负责人将根据建议重排步骤与分工。预览期间原计划继续执行。'),
            box('at9-links',claim(pending&&!proposal?'处理中…':proposal?'重新生成':'根据建议生成预览',suggest,true,!feedback.trim()),
              proposal&&claim('放弃预览',()=>propose(null),true)),
            stale&&box('at9-error','原计划已变化，请重新生成。'),
            revised&&box('at26-fields',
              h('strong',null,proposal.goal),proposal.summary&&box('at9-plain',proposal.summary),
              box('at9-subtle','保留 '+retained.length+' 项已启动或受保护的分工，待执行部分调整为 '+proposal.draft.length+' 项。点选步骤查看分工。'),
              revised.stages.has(sample)?box('at26-fields',
                claim('返回调整后总图',()=>{chooseSample(null);selectPreview(null)},true),
                h(WorkflowGraph,{...diagramProps,key:'preview-'+sample,mode:'step',label:'步骤 '+sample+' · 协作预览',
                  tasks:revised.diagram(sample),plan:proposal,relations:workflowRelations(revised.diagram(sample),previewNode),pick:selectPreview})):
                h(WorkflowGraph,{...diagramProps,key:proposal.token,label:'调整后总图',tasks:revised.totals,plan:proposal,
                  relations:workflowRelations(revised.totals,sample),pick:id=>{chooseSample(id);selectPreview(null)}}),
              h('details',{open:!!previewNode},h('summary',null,'核对全部新分工与验收条件'),
                ...proposal.draft.map(t=>h('div',{className:'at63-prior',key:t.id},
                  h('strong',null,t.id+' · '+who(t.member)),box('at9-plain',t.task),t.duty&&box('at9-plain',t.duty),
                  t.acceptance.length>0&&box('at9-subtle',t.acceptance.join('、'))))),
              !draftOnly&&box('at9-subtle','确认后替换尚未启动的分工并按依赖执行，原审批要求保持有效。'),
              btn(draftOnly?'应用到草案':'确认调整并执行',()=>act({...action('applyRevision'),draftOnly,
                token:proposal.token,goal:proposal.goal,tasks:proposal.tasks}),'at9-primary',pending)))
        }
        const outcomes=w?.state==='done'?w.tasks.filter(t=>t.run&&!t.supersededBy&&!w.tasks.some(x=>x.after.includes(t.id))):[]
        const canRevise=!skipping&&data.canPost&&data.groupDelegate&&!w?.held
        const previewing=canRevise&&proposal&&proposal.id===w?.id&&proposal.version===w?.version
        const execution=()=>tasks.length>0&&(overview?planGraph():detailGraph())
        if(w?.archived)return h('section',{className:'at63-plan at26-fields',ref:root,'data-plan-id':w.id},
          box('at9-subtle',tasks.length?'未执行的历史草案，仅供查阅。':'未执行的历史草案，旧记录没有保存步骤快照。'),execution())
        const selectedPlan=w&&box('at26-fields at42-flow',
          box('at9-row',h('strong',{className:'at9-fill'},w.goal),span('at9-role','版本 '+w.version)),
          !previewing&&stageControl(),
          w.autoRepair&&box('at9-subtle','已允许一次自动修复与复审，最多 16 项。'),
          started&&h('div',{className:'at9-subtle',role:'status'},started),
          !previewing&&execution(),
          w.tasks.length>0&&typeof WorkControls==='function'&&data.canPost&&h(WorkControls,{sid,data,anchor:w.anchor}),
          canRevise&&revision(),
          skipping?skipForm():w.draft.length>0&&box('at26-fields',h('strong',null,(w.tasks.length?'待确认的追加步骤':'待确认的分工')+' · '+draftCount+' 步 / '+w.draft.length+' 项'),
            h('details',{className:'at63-graph'},h('summary',null,'核对完整要求和验收条件'),
              ...w.draft.map(t=>h('div',{key:t.id,className:'at63-prior'},
                h('strong',null,(t.stageId||t.id)+' · '+who(t.member)),box('at9-plain',t.task),
                t.duty&&box('at9-plain',t.duty),t.acceptance.length>0&&box('at9-subtle','验收 · '+t.acceptance.join('、'))))),
            data.canPost&&!proposal&&!w.tasks.length&&box('',
              overall?h('strong',null,'整体计划 · 逐步验收'):tick('逐步验收',stepwise,checked=>chooseStepwise({version:w.version,checked})),
              box('at9-subtle',stepwise?'补充自动归入当前步骤，确认交付并明确推进后才执行下一步。':'按计划依赖自动执行后续步骤。'),
              stepwise&&conflict&&box('at9-error',conflict)),
            data.canPost&&!proposal&&box('at9-links',btn(w.tasks.length?'确认追加':w.basis?'确认后续 '+draftCount+' 步':'确认并启动',
              ()=>act({...action('confirm'),stepwise:stepwise||w.stepwiseDefault?stepwise:undefined}),
              'at9-primary',pending||!data.groupDelegate||!!w.basis?.error||stepwise&&!!conflict),
              claim('调整分工',()=>start('edit')),canSkip&&claim('本次跳过计划',skipPreview,true,!data.groupDelegate),
              claim('丢弃草案',()=>confirm(action('discard')),true))),
          outcomes.length>0&&h('details',{className:'at63-graph'},h('summary',null,'查看最终交付 · '+outcomes.length+' 项'),
            ...outcomes.map(t=>h('div',{key:t.id,className:'at63-prior'},
              box('at9-row',h('strong',{className:'at9-fill'},who(t.member)),record(t,t.run)),
              box('at9-small',t.versions?.find(v=>v.run===t.run)?.excerpt||t.task)))),
          data.canPost&&!proposal&&box('at9-links',!w.draft.length&&w.tasks.length<16&&claim('追加步骤',()=>start('append')),
            !w.held&&w.tasks.some(t=>!t.run)&&claim('重新检查待办',()=>act(action('resumePending')),true),
            claim('存为模板',()=>{rename('');confirm(action('saveTemplate'))},true)),
          w.tasks.length>0&&w.anchor.startsWith('w:')&&h('details',null,h('summary',null,'本计划的群聊记录'),h(GroupFeed,{sid,data,anchor:w.anchor})))
        const candidates=sources
        const planning=!w&&!chain
        if(inactive||!w&&!planning)return null
        return h('section',{ref:root,className:'at63-plan at26-fields','aria-label':w?'执行计划':'新建计划', 'data-plan-id':w?.id},
          planning&&box('at9-links',claim(open?'收起新建':'＋ 新建计划',()=>{
            if(!open&&!candidates.length&&!templates.length&&!form)start('draft')
            expand(!open)
          },true,!data.groupDelegate)),
          issue&&box('at9-error',issue),
          (w||open)&&box('at26-fields',
            prior&&(prior.error?box('at9-error',prior.error):box('at63-prior',
              h('strong',null,'沿用 '+who(prior.member)+' 的交付 · 无需重跑'),box('at9-small',prior.excerpt))),
            peek&&w&&(form||proposal)?box('at26-fields',
              box('at9-links',claim(form?'返回草案编辑':'返回调整预览',()=>peekExecution(false),true)),execution()):
            form?editor():h(React.Fragment,null,
              planning&&candidates.length>0&&!basis&&h('details',{className:'at26-fields'},h('summary',null,'沿用已有交付'),
                ...candidates.map(p=>claim(who(p.member)+' · '+(p.todo||p.title||p.run).slice(0,65),()=>readBasis(p.run),true))),
              !w&&basis&&box('at26-fields',box('at9-subtle','选择后生成草案，确认前不会派发。'),
                box('at9-links',claim('修复并验证',()=>quick(true)),claim('复核交付',()=>quick(false)),
                  claim('重选交付',()=>choose(null),true))),
              planning&&claim(basis?'自定义步骤':'手动编排',()=>start('draft'),true),
              planning&&templates.length>0&&h('details',null,h('summary',null,'团队模板 · '+templates.length),
                ...templates.map(t=>h('div',{key:t.id,className:'at9-links'},claim(t.name,()=>start('draft',t),true),
                  claim('移除',()=>confirm({op:'removeTemplate',template:t.id}),true)))),
              selectedPlan,
              ask&&!skipping&&box('at9-approval',ask.op==='saveTemplate'?box('at26-fields',
                input('模板名称',name,rename,60),box('at9-subtle','分工、成员、验收和依赖将在该团队各会话共享。请移除敏感内容。不会共享目标、回执或执行记录。')):
                ask.op==='removeTemplate'?'确认移除这份团队模板？':'确认丢弃待确认的草案？已启动的工作会保留。',
                box('at9-links',btn('确认',()=>act({...ask,name}),'at9-primary',pending||ask.op==='saveTemplate'&&!name.trim()),
                  claim('取消',()=>confirm(null),true))))))
      }
      function toolHeading(icon,title,expanded,onClick,cls='',meta=null){
        return h('button',{type:'button',className:'at9-link at9-row at26-tool '+cls,'aria-expanded':expanded,onClick},
          glyph(icon),h('strong',{className:'at9-fill'},title),meta,glyph(expanded?'down':'chev','at26-caret'))
      }
      function usePanelSection(sid,data,section,focus=false){
        // WorkspacePane is keyed by the same session, team and binding.
        const key='agentteams.panel.fold.'+JSON.stringify([sid,data.team,data.bindingId,section])
        const [open,setOpen]=useState(()=>{
          if(focus)return true
          try{return localStorage.getItem(key)!=='closed'}catch{return true}
        })
        const toggle=()=>{
          setOpen(!open)
          try{
            if(open)localStorage.setItem(key,'closed')
            else localStorage.removeItem(key)
          }catch{}
        }
        return [open,toggle,()=>setOpen(true)]
      }
      function sectionHeading(icon,title,count,open,toggle,action,notice=null){
        return box('at26-sectionHead',
          h('button',{type:'button',className:'at9-link at26-fold','aria-expanded':open,
            title:(open?'收起':'展开')+title,onClick:toggle},
            icon,h('strong',null,title),span('at9-count',count),!open&&notice),
          open&&action,glyph(open?'down':'chev','at26-caret'))
      }
      function GroupMailbox({sid,data,letters}){
        const find=run=>data.projects.find(p=>p.run===run)
        const member=(name,run)=>find(run)?btn(name,()=>viewRun(sid,find(run)),'at9-link'):name
        return h('details',{className:'at18-board at28-mail'},
          h('summary',{className:'at26-tool'},glyph('chat'),h('strong',{className:'at9-fill'},'本次协作记录'),
            span('at9-count',letters.length),glyph('chev','at26-caret')),
          box('at9-subtle','成员在本次任务中传递的资料、求助和答复。'),
          ...letters.map(m=>h('div',{key:m.mailId,className:'at26-fields',style:{overflowWrap:'anywhere'}},
            box('at9-row',member(m.from,m.srcRun),'→',member(m.to,m.dstRun),span('at9-small',m.label)),
            box('at9-plain',(m.intent==='support'?'求助 · ':'消息 · ')+m.text),
            m.answer&&box('at9-plain','答复 · '+m.answer))))
      }
      // Scheduled nodes may not have a run yet. Join only by the server-issued
      // request anchor; never infer a relationship from text, member or timing.
      function planChains(data,projects){
        const chains=(data.callChains||[]).map(c=>({...c}))
        const byKey=new Map(chains.map(c=>[c.key,c]))
        for(const w of [...data.workflows||[],...data.archivedPlans||[]]){
          let c=byKey.get(w.anchor)
          if(!c){
            c={key:w.anchor,source:w.anchor,created:w.updated||Date.now(),nodes:[]}
            chains.push(c)
            byKey.set(w.anchor,c)
          }
          c.workflow=w
        }
        for(const c of chains){
          if(c.workflow||!data.groupDelegate)continue
          c.sources=c.nodes.map(n=>projects.get(n.run)).filter(p=>p&&p.status==='done'&&!p.workflow&&!p.plan&&
            !p.receipt?.nextRun&&!p.receipt?.previousRun&&!p.execution?.leaderReview?.nextRun&&
            (!p.quality||p.quality.status==='passed')&&
            (p.kind==='group'&&p.dispatchState==='done'&&!p.parent&&p.anchor===c.key||
              p.kind==='mention'&&c.key==='r:'+p.run))
        }
        if(data.dispatchPolicy?.progress==='qa'){
          const index=teamRounds37(data)
          let number=0
          for(const r of index.rounds.values()){
            if(r.prompt.deleted||index.messages.get(r.prompt.key)!==r.prompt||r.prompt.automation)continue
            const existing=byKey.get(r.anchor)
            if(existing?.workflow)continue
            const chain=existing||{key:r.anchor,source:r.prompt.key,nodes:[]}
            if(!existing)chains.push(chain)
            chain.turn=++number
            chain.created=r.prompt.time
            const valid=m=>!m.deleted&&index.owners.get(m.key)===r&&m.text?.trim()
            chain.answer=r.answers58?.findLast(valid)||index.feeds.get(r.anchor)?.items.findLast(m=>m.kind==='reply'&&valid(m))
          }
          return chains.sort((a,b)=>(b.turn||0)-(a.turn||0)||b.created-a.created)
        }
        if(data.dispatchPolicy?.progress==='plan'){
          const rank=c=>c.workflow?.focus?.following?3:c.workflow?.draft?.length?2:c.workflow&&!c.workflow.archived?1:0
          return chains.sort((a,b)=>rank(b)-rank(a)||b.created-a.created)
        }
        // Keep the server's recent activity order for ordinary branches.
        const priority=c=>c.workflow?.archived?-1:c.workflow?.draft?.length?2:c.workflow&&!c.nodes.length?1:0
        return data.workflows?.length?chains.sort((a,b)=>priority(b)-priority(a)||
          (priority(a)?b.workflow.updated-a.workflow.updated:0)):chains
      }
      function SessionProgress97({sid,data}){
        const policy=data.dispatchPolicy
        const [busy,setBusy]=useState(false),[issue,warn]=useState('')
        const lock=useRef(false)
        const change=async progress=>{
          if(lock.current||progress===policy.progress)return
          lock.current=true;setBusy(true);warn('')
          try{
            await api('groupWorkflow',{op:'progressMode',session:sid,bindingId:data.bindingId,team:data.team,
              progress,confirmed:true,version:policy.version})
            await refresh(sid,true)
          }catch(e){warn(e.message||'切换失败，请刷新后重试。')}
          finally{lock.current=false;setBusy(false)}
        }
        return box('at97-progress',
          box('at9-row',h('strong',{className:'at9-fill'},'本会话'),
            h('div',{className:'at64-options',role:'group','aria-label':'会话推进方式'},
              ...[['qa','问答轮次'],['plan','整体计划']].map(([key,text])=>h('button',{type:'button',key,
                'data-progress-mode':key,className:'at9-link',disabled:busy,'aria-pressed':policy.progress===key,onClick:()=>change(key)},text)))),
          box('at9-subtle',busy?'正在保存…':policy.progress==='qa'?'按提问顺序收纳回复和分工。新问题不自动建计划。':
            policy.progress==='plan'?'按当前步骤执行，验收后手动推进。可以让负责人拟定整体计划，也可手动创建。':
            '当前沿用委派设置。选择后只影响本会话的后续工作。'),
          issue&&h('div',{className:'at9-error',role:'alert'},issue))
      }
      function DispatchOptions({sid,data}){
        const policy=data.dispatchPolicy
        const [pending,wait]=useState(false),[issue,report]=useState('')
        const lock=useRef(false)
        const change=async(mode,autoPlan)=>{
          if(lock.current)return
          lock.current=true;wait(true);report('')
          try{
            await api('groupWorkflow',{op:'settings',session:sid,team:data.team,bindingId:data.bindingId,
              version:policy.version,mode,autoPlan})
          }catch(e){report(e.message||'委派设置保存失败，请重试。')}
          finally{
            try{await refresh(sid,true)}catch{report('无法核对委派设置，请刷新。')}
            lock.current=false;wait(false)
          }
        }
        const option=(value,label)=>h('button',{type:'button',className:'at9-link',disabled:pending,
          'aria-pressed':policy.mode===value,onClick:()=>{if(policy.mode!==value)change(value,policy.autoPlan)}},label)
        if(policy.progress==='plan')return h('details',{className:'at64-policy'},
          h('summary',null,h('strong',null,'计划启动方式'),policy.mode==='direct'?'直接启动第一步':'启动前确认',glyph('chev')),
          box('at9-subtle','启动方式沿用会话委派设置。后续步骤由你验收并推进。'),
          btn('恢复默认委派设置',()=>change('inherit'),'at9-link',pending),
          issue&&box('at9-error',issue))
        return h('details',{className:'at64-policy'},
          h('summary',{'aria-label':'委派设置'},h('strong',null,'自动多步计划'),
            span('',!policy.autoPlan?'已关闭':policy.mode==='confirm'?'委派前确认':'直接委派'),span('at9-subtle',pending?'保存中…':policy.local?'本会话':policy.workspaceOverride?'跟随工作区':'跟随团队'),
            data.approval&&span('at9-role','需团队审批'),glyph('chev')),
          box('at26-fields',
            h('label',{className:'at9-row'},span('at9-fill','自动多步计划'),
              h('input',{type:'checkbox',role:'switch','aria-label':'自动多步计划',checked:policy.autoPlan,disabled:pending,
                onChange:e=>change(policy.mode,e.target.checked)})),
            policy.autoPlan&&box('at9-row',span('at9-fill','计划委派方式'),h('div',{className:'at64-options',role:'group','aria-label':'计划委派方式'},
              option('direct','直接委派'),option('confirm','委派前确认'))),
            box('at9-subtle',policy.autoPlan?policy.mode==='confirm'?'多步计划等你确认后启动，普通分工直接委派。':
              '有依赖的任务可自动按计划执行。简单任务直接委派。':'负责人按普通任务委派。仍可手动新建计划。',
              '仅影响本会话后续委派。',data.approval?'团队的分工与交付审批始终生效。':''),
            policy.local&&btn(policy.workspaceOverride?'恢复工作区默认':'恢复团队默认',()=>change('inherit'),'at9-link',pending),
            issue&&h('div',{className:'at9-error',role:'alert'},issue)))
      }
      // The composer owns the one live approval editor. Place it on the
      // originating message while mounted, keeping unsent feedback if DSH
      // virtualizes the message or opens the conversation at a later turn.
      const qaReviewSlots=new Map()
      function QaReviewSlot({sid,id}){
        const ref=useRef(null)
        onLayout(()=>{
          const key=JSON.stringify([sid,id]),el=ref.current
          qaReviewSlots.set(key,el)
          changes.dispatchEvent(new Event('qa-slot'))
          return ()=>{
            if(qaReviewSlots.get(key)===el)qaReviewSlots.delete(key)
            changes.dispatchEvent(new Event('qa-slot'))
          }
        },[sid,id])
        return h('div',{ref})
      }
      function QaSubmission({sid,data,receipt,original,progress}){
        const [result,set]=useState(null),[rev,retry]=useState(0)
        useEffect(()=>{
          let dead=false
          api('browserCheck',{...scope72(sid,data),op:'submission',anchor:receipt.qaAnchor,tester:receipt.target})
            .then(v=>{if(!dead)set(v)},e=>{if(!dead)set({error:e.message})})
          return ()=>{dead=true}
        },[sid,data.bindingId,data.team,receipt.qaAnchor,receipt.target,rev])
        if(!result)return box('at9-subtle','正在核对本次资料…')
        if(result.error)return box('at9-error',result.error,btn('重新读取',()=>retry(x=>x+1),'at9-link'))
        const s=result.submission,p=result.progress
        if(!s||!p||progress&&progress.id!==p.id)return box('at9-subtle','此请求没有已确认的资料记录。')
        const action=p.reuse?'复跑已批准用例':p.casesOnly?'仅生成用例':'完整验收'
        return h(React.Fragment,null,
          h('section',{className:'at-qa-submission','aria-label':'本次验收资料'},
            h('header',null,h('strong',null,action),s.repo&&span('at9-subtle','代码仓库 · '+s.repo),
              span('at9-subtle',s.files.length+' 份资料')),
            s.requirement&&s.requirement!==original&&box('at9-plain','确认范围 · '+s.requirement),
            s.files.length>0&&h('ul',null,...s.files.map((f,i)=>h('li',{key:i},
              glyph(f.kind==='tests'?'sheet':'file'),box('at9-fill',h('b',null,h('bdi',null,f.name)),
                span('at9-subtle',(f.kind==='tests'?'原用例':'设计资料')+' · '+f.source))))),
            s.automaticDesign&&box('at9-subtle','由负责人根据本轮需求和项目资料整理设计文档。')),
          !progress&&h(QaProgressCard,{sid,data,progress:p,archived:true}))
      }
      function qaProgressFor(data,anchor){
        const p=data?.qaProgress
        return p&&anchor&&(p.anchor===anchor?p:p.history?.find(v=>v.anchor===anchor))
      }
      function qaStages(p){
        const rows=[['prepare','确认范围与资料']]
        if(!p.reuse)rows.push(['generate','生成测试用例'],['review',p.casesOnly?'核对用例文档':'确认测试用例'])
        if(!p.casesOnly)rows.push(['execute','执行接口与页面测试'])
        rows.push(['deliver',p.casesOnly?'交付测试用例':'汇总结果与证据'])
        const index=rows.findIndex(([key])=>key===p.stage)
        return rows.map(([id,task],i)=>{
          const current=i===index,finished=i<index
          const outcome=id==='execute'&&finished&&p.trace&&!p.trace.open&&p.trace.status!=='通过'
          const report=id==='deliver'&&p.trace?.design&&!p.trace.open
          const state=report?['done','已生成报告']:outcome?['error',p.trace.status]:
            current?[p.tone,p.label]:finished?['done','已完成']:['wait','未开始']
          const counted=id==='generate'&&p.editions>0&&'第 '+p.editions+' 稿 · '+p.automatic+' 条自动 · '+p.manual+' 条人工'
          const checked=id==='execute'&&p.trace?.rounds&&'第 '+p.trace.rounds+' 轮 · '+p.trace.completed+' 条回执'
          const detail=id==='prepare'?(p.reuse?'沿用上次已批准的资料与用例':'已选择 '+p.materials+' 份资料'):
            counted||checked||(id==='review'&&finished&&(p.automaticRun?p.casesOnly?'自动交付':'已授权自动执行':'已确认'))||''
          const self=id==='prepare'||id==='review'&&!p.automaticRun
          return {id,after:i?[rows[i-1][0]]:[],caption:'步骤 '+(i+1),task,displayState:state,current,
            self,member:self?null:p.tester,name:self?'我':p.name||'测试工程师',activity:current&&p.detail||detail}
        })
      }
      function QaProgressCard({sid,data,progress:p,panel=false,archived=false}){
        if(!p)return null
        const steps=qaStages(p),index=steps.findIndex(s=>s.current)
        const trace=p.trace
        const count=trace?.total?trace.completed+' / '+trace.total+' 条回执':
          p.percent!=null?p.percent+'%':p.automatic!=null?p.automatic+' 条自动 · '+p.manual+' 条人工':''
        const meter=p.percent!=null?[p.percent,100]:trace?.open&&trace.total?[trace.completed,trace.total]:null
        // A deliberate look at an earlier request stays put during polling,
        // but a new submission should not inherit the previous selection.
        const open=()=>openPanel(sid,{qaPlan:p.id,qaCurrent:data.qaProgress?.id})
        return h('section',{className:'at-qa-progress','data-state':p.tone,'aria-label':'验收任务进度'},
          box('at9-row',h('strong',{role:'status'},glyph(p.tone==='done'?'check':p.tone==='hold'?'pause':p.tone==='error'?'info':'pulse'),
            (p.plan&&index!==-1?(index+1)+' / '+steps.length+' · ':'')+p.label),
            panel?span('at9-subtle at9-fill',count):!archived&&btn(p.plan?'查看验收计划':'查看验收进度',open,'at9-link')),
          panel&&p.requirement&&box('at9-plain',p.requirement),
          !panel&&count&&box('at9-subtle',count),
          p.detail&&box('at9-subtle',p.detail),
          meter&&h('progress',{'aria-label':p.label,max:meter[1],value:meter[0]}),
          !panel&&trace?.design&&!trace.open&&h(QaFile,{sid,data,doc:'report.md',id:trace.id}),
          !panel&&p.phase==='complete'&&box('at76-files',...['cases.md','design.md'].map(doc=>h(QaFile,{key:doc,sid,data,doc,id:p.id}))))
      }
      function QaProgressPlan({sid,data,progress:p,focus,nav}){
        const [selected,pick]=useState(null),anchor=useRef(null)
        const rows=qaStages(p),stage=rows.find(t=>t.id===(selected||p.stage))||rows[0]
        const trace=p.trace
        useEffect(()=>{
          if(!focus)return
          pick(null)
          const frame=requestAnimationFrame(()=>anchor.current?.scrollIntoView({block:'nearest'}))
          return ()=>cancelAnimationFrame(frame)
        },[focus,nav])
        const versions=p.versions||[]
        return h('section',{className:'at-qa-plan',ref:anchor,'aria-label':'测试与验收进度'},
          h(QaProgressCard,{sid,data,progress:p,panel:true}),
          p.plan&&h(React.Fragment,null,
            h(WorkflowGraph,{tasks:rows,members:data.members,mode:'plan',label:'验收计划',
              plan:{draft:[],goal:p.requirement||'测试与验收',version:p.id},projectOf:()=>null,
              relations:workflowRelations(rows,stage.id),pick,who:()=>p.name}),
            box('at75-guide',h('b',null,stage.caption+' · '+stage.task+' · '+stage.displayState[1]),
              stage.activity&&box('at9-plain',stage.activity),
              ['generate','review'].includes(stage.id)&&versions.length>1&&
                h('details',null,h('summary',null,'用例版本 · '+p.editions+' 稿'),
                  ...versions.map((v,i)=>h('div',{key:i},'第 '+(p.editions-versions.length+i+1)+' 稿 · '+v.automatic+' 条自动 · '+v.manual+' 条人工'))))),
          trace&&h(QaTrace,{key:trace.id,sid,data,row:trace}),
          trace?.design&&!trace.open&&box('at76-files',...['cases.md','report.md','report.html','evidence.json'].map(doc=>
            h(QaFile,{key:doc,sid,data,doc,id:trace.id}))),
          p.phase==='complete'&&h(QaFile,{sid,data,doc:'cases.md',id:p.id}))
      }
      // A plan can stay "active" in SQLite so that a retry can resume it.
      // Derive visibility on every refresh, including pre-upgrade workflows.
      function chainOutcome(chain,projects,controls){
        const w=chain.workflow,mode=controls.get(chain.key)
        if(w?.archived)return '未执行'
        if(w?.focus?.notice==='已归档')return '已归档'
        if(mode==='halt'||w?.held==='本次工作已停止')return '已停止'
        if(mode==='hold'||w?.held||w?.draft.length)return ''
        const branches=chain.nodes.map(n=>projects.get(n.run)).filter(p=>p&&!p.receipt?.nextRun&&(!w||p.workflow!==w.id))
        const tasks=w?.tasks||[]
        const work=[...branches,...tasks.filter(t=>!t.supersededBy)]
        if(work.some(t=>currentRun(t.status)||t.receipt?.state==='paused'))return ''
        const failed=t=>['failed','cancelled','rejected','interrupted','stopped','blocked'].includes(t.status)||
          t.receipt?.state==='stopped'||t.quality?.status==='failed'
        const failures=work.filter(failed)
        if(!failures.length)return ''
        // Do not hide a queued independent branch or an available repair.
        const blocked=new Set(tasks.filter(t=>!t.supersededBy&&failed(t)).map(t=>t.id))
        for(let n=0;n<tasks.length;n++){
          const size=blocked.size
          for(const t of tasks)if(!t.run&&t.after?.some(id=>blocked.has(id)))blocked.add(t.id)
          if(size===blocked.size)break
        }
        if(tasks.some(t=>['queued','pending'].includes(t.status)&&!blocked.has(t.id)))return ''
        if(failures.some(t=>t.quality?.status==='failed'))return '验收未通过'
        return failures.every(t=>['stopped','cancelled'].includes(t.status)||t.receipt?.state==='stopped')?'已停止':
          failures.some(t=>t.status==='rejected')?'审批未通过':'执行未通过'
      }
      function CallTree({sid,data,selected,select,nav,open,toggleSection,focus,qa,qaPlan,focusFlow}){
        const [history,showHistory]=useState(false),[fold,setFold]=useState(()=>new Map())
        const [saved,onSaved]=useState(null)
        const [originals,setOriginals]=useState(()=>new Set()),[command,setCommand]=useState(null)
        const destination=useRef(null)
        const showOriginal=(key,value)=>setOriginals(before=>{
          const next=new Set(before)
          if(value)next.add(key);else next.delete(key)
          return next
        })
        const manage=(run,op,version)=>{
          setCommand(op?{run,op,version}:null)
          select(op||selected!==run?run:null)
        }
        // Inspecting a graph node must not open the intervention form or scroll the sidebar.
        const [inspected,inspect]=useState(null),[pinned,pin]=useState(null)
        const [boundary,showBoundary]=useState(null)
        useEffect(()=>{if(selected)inspect(selected)},[selected,nav])
        const target=useRef(null)
        const projects=new Map(data.projects.map(p=>[p.run,p]))
        const people=new Map(data.members.map(a=>[a.id,a]))
        const messages=new Map(),requests=new Map()
        for(const m of data.group){
          messages.set(m.key,m)
          if(m.kind==='user')requests.set(m.run,m)
        }
        const chains=planChains(data,projects)
        const byQuestion=data.dispatchPolicy?.progress==='qa'
        const byPlan=data.dispatchPolicy?.progress==='plan'
        const progress=data.qaProgress?.history?.find(p=>p.id===qaPlan)||data.qaProgress
        const qaChain=progress&&chains.find(c=>!c.workflow&&c.nodes.length===1&&c.nodes[0].run===(progress.run||progress.preparation))
        const inFocus=qaPlan&&progress?.id===qaPlan
        const progressPlan=open&&progress&&data.canPost&&h(QaProgressPlan,{sid,data,key:progress.id,progress,focus:inFocus,nav})
        const controls=new Map((data.workControls||[]).map(row=>[row.anchor,row.mode]))
        const outcome=new Map(chains.map(c=>[c,!c.workflow&&messages.get(c.source)?.delivery80?.closed?(messages.get(c.source).delivery80.automatic?'已完成':'已归档'):chainOutcome(c,projects,controls)]))
        const active=chains.filter(c=>!outcome.get(c)&&(c.workflow?.focus?.following||c.workflow?.draft.length||c.workflow?.state==='active'||c.nodes.some(n=>currentRun(projects.get(n.run)?.status))))
        const match=selected&&chains.find(c=>c.nodes.some(n=>n.run===selected))
        const retained=chains.find(c=>c.key===pinned)
        useEffect(()=>{
          if(match){pin(match.key);showBoundary(null)}
        },[match?.key,selected])
        const focused=chains.find(c=>c.workflow&&!c.workflow.archived&&c.workflow.id===(saved||focus)&&(!outcome.get(c)||c.workflow.id===focus))
        const linked=focusFlow&&chains.find(c=>focusFlow.workflow?c.workflow?.id===focusFlow.workflow:
          c.key===focusFlow.anchor&&c.nodes.some(n=>n.run===focusFlow.run))
        const visible=new Set([...active,...(byQuestion?chains.filter(c=>c.turn):[]),!outcome.get(chains[0])&&chains[0],match,retained,focused,linked,
          (inFocus||!outcome.get(qaChain))&&qaChain].filter(Boolean))
        useEffect(()=>{
          if(!inFocus||!qaChain)return
          setFold(prev=>{const next=new Map(prev);next.delete(qaChain.key);return next})
          showOriginal(qaChain.key,false)
        },[inFocus,qaChain?.key,nav])
        useEffect(()=>{
          if(!linked)return
          onSaved(null)
          showBoundary(null)
          pin(null)
          inspect(focusFlow.run||null)
          setFold(prev=>{const next=new Map(prev);next.delete(linked.key);return next})
          showOriginal(linked.key,!focusFlow.workflow&&!!linked.workflow)
        },[focusFlow?.nonce,linked?.key])
        useEffect(()=>{
          if(!linked||!open)return
          let frame,tries=0
          const reveal=()=>{
            const root=destination.current
            if(!root?.isConnected)return
            const node=root.querySelector('.at50-node[aria-pressed=true]')
            const diagram=root.querySelector('.at50-wrap')
            const review=focusFlow.view==='step'&&root.querySelector('.at-step-review')
            if(!review&&(!diagram||focusFlow.view==='node'&&!node)&&++tries<70){frame=requestAnimationFrame(reveal);return}
            const item=review||diagram||root
            item.scrollIntoView({block:'nearest',behavior:'instant'})
          }
          frame=requestAnimationFrame(reveal)
          return ()=>cancelAnimationFrame(frame)
        },[focusFlow?.nonce,linked?.key,open])
        useEffect(()=>{if(!selected||selected!==command?.run)setCommand(null)},[selected])
        useEffect(()=>{if(focus){onSaved(null);setFold(prev=>{
          const next=new Map(prev)
          for(const c of chains)if(c.workflow?.id===focus)next.delete(c.key)
          return next
        })}},[focus,nav])
        useEffect(()=>{
          if(!open||!match)return
          const id=requestAnimationFrame(()=>target.current?.scrollIntoView?.({block:'nearest',inline:'nearest'}))
          return ()=>cancelAnimationFrame(id)
        },[selected,match?.key,nav,open,command])
        const leader=people.get(data.leader)
        const action={hand:'我交接',forward:'我转发',reply:'我回复',relay:'我接力',parallel:'并行',retry:'重试',verify:'只读核对',reassign:'改派',takeover:'接管',rework:'返工',detached:'上级未记录'}
        const state=p=>p.status==='running'?
          (p.stats?.attempt>1?'重试中':p.accepted||p.stats?.state==='running'?'执行中':'等待接单'):
          ({blocked:'受阻',interrupted:'已中断',failed:'失败',history:'历史记录'}[p.status]||statusName(p.status))
        const brief=text=>{
          const summary=String(text||'').trim().split(/\r?\n|(?<=[。！？!?])\s*/u,1)[0].replace(/\s+/g,' ')
          return summary.length>88?summary.slice(0,87)+'…':summary
        }
        const [openIssue,report]=useState('')
        const original=async p=>{
          report('')
          try{await ctx.uiWorkspace.openSession(p.sessionId)}
          catch{report('无法打开 '+p.name+' 的原始会话，请刷新团队后重试。')}
        }
        const renderChain=c=>{
          const origin=messages.get(c.source)
          const plan=c.workflow
          const children=new Map()
          let done=0,busy=0,problem=0,approval=0,queued=0
          for(const n of c.nodes){
            const p=projects.get(n.run)
            if(!p)continue
            if(plan&&p.workflow===plan.id)continue
            const parent=n.parent||(n.via==='dispatch'?'captain':'root')
            if(!children.has(parent))children.set(parent,[])
            children.get(parent).push(n)
            if(p.receipt?.nextRun)continue
            if(p.status==='queued')queued++
            else if(p.status==='done')done++
            else if(p.status==='approval')approval++
            else if(currentRun(p.status))busy++
            else if(p.status!=='history')problem++
          }
          const waitingForReply=run=>projects.get(run)?.status==='running'&&children.get(run)?.some(child=>
            child.via==='delegate'&&projects.get(child.run)?.status==='running')
          const waitingCount=c.nodes.filter(n=>waitingForReply(n.run)).length
          const callState=p=>p.execution?.label||(waitingForReply(p.run)?'等待回复':p.receipt?.label||state(p))
          const chosen=c===match&&projects.get(selected)
          const review=chosen?.execution?.leaderReview,prior=chosen?.execution?.followupOf
          const reviewLabels={accept:'验收通过',ask:'等待你确认',review:'交叉复核',relay:'接力处理',rework:'退回修订',retry:'重新尝试',reassign:'改派成员'}
          const reviewLink=(run,label)=>{
            const other=run&&run!==chosen?.run&&projects.get(run)
            if(!other||!c.nodes.some(n=>n.run===run))return null
            return h('button',{type:'button',className:'at9-link at44-review-link',onClick:()=>select(run)},
              label+' · '+(people.get(other.member)?.name||other.name||'原成员')+' ↗')
          }
          const folded=fold.get(c.key)
          const revision=[c.nodes.length,plan?.id,plan?.version].join('/')
          const expanded=!!chosen||(folded?.size===revision?!folded.closed:visible.has(c)&&(!c.turn||c===chains[0]||active.includes(c)||linked===c||retained===c))
          const toggle=()=>{
            if(chosen)select(null)
            if(c.nodes.some(n=>n.run===inspected))inspect(null)
            setFold(prev=>new Map(prev).set(c.key,{size:revision,closed:expanded}))
          }
          const states=plan?planGraphs(plan.tasks,plan,id=>people.get(id)?.name,(_,run)=>projects.get(run)).totals.map(t=>t.displayState[0]):[]
          const passed=states.filter(s=>s==='done'||s==='review').length
          const stepsDone=passed+' / '+states.length
          const planStatus=!plan?null:plan.held?[plan.held,'approval']:plan.basis?.error?['交付待核对','blocked']:
            plan.focus?.following&&plan.focus.ready?[!plan.focus.accepted?'待验收':plan.state==='done'&&!plan.focus.returning&&!plan.focus.next?.length?'待归档':'待推进','approval']:
            plan.tasks.some(t=>t.status==='approval')?['待审批','approval']:
            plan.draft.length?[new Set(plan.draft.map(phaseOf)).size+' 步待确认','approval']:
            plan.focus&&!plan.focus.following?['已暂停归入','waiting']:
            states.includes('error')?['需处理 · '+stepsDone,'blocked']:
            states.includes('hold')?['已暂停 · '+stepsDone,'waiting']:
            states.includes('running')?['执行中 · '+stepsDone,'running']:
            plan.state==='done'?['已完成 · '+stepsDone,'done']:['等待中 · '+stepsDone,'waiting']
          const qaOwner=c===qaChain
          const summary=qaOwner?progress.label:c.turn&&!c.nodes.length?(c.answer?'已回复':'暂无回复'):planStatus?planStatus[0]:approval?approval+' 项待审批':waitingCount?(busy-waitingCount)+' 执行 · '+waitingCount+' 等待':
            busy?busy+' 项执行中'+(queued?' · '+queued+' 等待':''):problem?problem+' 项需处理':queued?queued+' 等待接力':done+' / '+done+' 完成'
          const tone=c.turn&&c.answer&&!c.nodes.length?'done':qaOwner?({error:'blocked',hold:'approval'}[progress.tone]||progress.tone):planStatus?planStatus[1]:approval?'approval':busy||queued?'running':problem?'blocked':done?'done':'history'
          const label=origin?.deleted?'此消息已移除':brief(qaOwner&&progress.requirement||(!plan?.anchor?.startsWith('w:')&&origin?.text)||plan?.goal||projects.get(c.nodes[0]?.run)?.title||'群内协作')
          const visibleRuns=c.nodes.filter(n=>{
            const p=projects.get(n.run)
            return p&&(!plan||p.workflow!==plan.id)
          })
          const ordinary=()=>{
            if(!visibleRuns.length)return null
            const admitted=new Set(visibleRuns.map(n=>n.run))
            const rootId=':request',leadId=':leader'
            const branches=visibleRuns.map((n,i)=>{
              const p=projects.get(n.run),req=requests.get(n.run)
              const hidden=!!(req?.deleted||origin?.deleted||p.execution?.task===null)
              const after=(n.parents?.length?n.parents:n.parent?[n.parent]:[]).filter(id=>admitted.has(id))
              if(!after.length)after.push(n.via==='dispatch'&&leader?leadId:rootId)
              const name=p.name||people.get(p.member)?.name||'原成员'
              const task=hidden?'此消息已移除':p.execution?.task||p.todo||req?.text||p.title||'等待分工'
              const tone=workflowState({status:p.status,quality:p.quality},p,false)[0]
              const stats=p.execution||{},fallback=p.receipt||p.stats||{}
              return {id:n.run,run:n.run,after,member:p.member,name,task,hidden,status:p.status,
                model:hidden?'':stats.actualModel||p.model||people.get(p.member)?.model,
                metrics:hidden?'':[elapsed(stats.elapsedMs??fallback.elapsedMs),memberTokens(stats.tokens??fallback.tokens)].filter(Boolean).join(' · '),
                displayState:[tone,callState(p)],caption:n.stage?'第 '+n.stage+' 步':action[n.via]||'分工 '+(i+1)}
            })
            const fromLead=branches.filter(t=>t.after.includes(leadId))
            const roots=[]
            if(branches.some(t=>t.after.includes(rootId)))roots.push({id:rootId,caption:'来源',boundary:true,after:[],
              self:!origin?.automation&&!source,name:origin?.automation?'团队自动化':origin?.name||'我',task:label,displayState:['done','已发送']})
            if(fromLead.length)roots.push({id:leadId,caption:'负责人',boundary:true,member:leader.id,name:leader.name,
              after:[],task:label,displayState:['done','已派发']})
            const tasks=[...roots,...branches]
            for(const root of roots){
              root.sources=branches.filter(t=>!t.hidden&&t.after.includes(root.id)).map(t=>t.run)
              root.description=origin&&!origin.deleted&&origin.text||label
            }
            const activeRun=chosen?.run||(boundary?.key===c.key?boundary.id:inspected)
            const pick=run=>{
              if(chosen){pin(c.key);select(null)}
              const next=run===activeRun?null:run
              const isSource=roots.some(t=>t.id===next)
              showBoundary(isSource?{key:c.key,id:next}:null)
              inspect(isSource?null:next)
            }
            const log=(t,close,actions)=>{
              const job=projects.get(t.run)
              return !t.hidden&&job.execution?.monitor&&h(WorkerLog,{key:t.run,sid,data,p:job,actions,
                locate:origin&&scope43(sid,data)?()=>{close?.();locate43(sid,data,origin.key)}:null})
            }
            const alert=t=>['warning','danger'].includes(projects.get(t.run).execution?.monitor?.level)
            const dispatchTools=(t,close,links)=>{
              const managing=chosen?.run===t.run
              const actions=h(React.Fragment,null,links,
                data.canPost&&runMenu(projects.get(t.run),managing,()=>{close?.();manage(t.run)}))
              return h(React.Fragment,null,log(t,close,actions)||box('at66-actions',actions),
                !t.hidden&&h(ProjectReferences,{key:t.run,sid,data,run:t.run}))
            }
            return box('at65-ordinary',
              h(WorkflowGraph,{tasks,mode:'dispatch',label:plan?'原始委派':'委派流程图',members:data.members,
                flowContext:{sid,data,anchor:c.key,manage},
                plan:{goal:label,version:revision,draft:[]},relations:workflowRelations(tasks,activeRun),
                pick,dispatchTools,who:id=>people.get(id)?.name||'原成员',
                projectOf:(t,run)=>t.hidden?null:projects.get(run),openSource:original}),
              ...branches.filter(t=>!t.hidden&&t.run!==activeRun&&alert(t))
                .map(t=>h('div',{key:t.run,className:'at65-alert'},h('strong',null,t.name+' · '+t.caption),log(t))))
          }
          const source=origin&&!origin.mine&&origin.agent?people.get(origin.agent):null
          const runs=new Set(c.nodes.map(n=>n.run))
          const letters=expanded&&(data.groupMail||[]).filter(m=>runs.has(m.srcRun)||runs.has(m.dstRun)||
            (!m.srcRun&&!m.dstRun&&m.anchor===c.key))
          const showBasis=!!((plan||qaOwner)&&visibleRuns.length&&(originals.has(c.key)||qaOwner&&(chosen||linked===c)))
          const ended=outcome.get(c)
          return h('section',{className:'at19-chain'+(!ended&&(busy||approval||plan&&plan.state!=='done')?' live':''),key:c.key,
            ref:linked===c?destination:undefined},
            box(!origin?.automation&&!source?'at19-personal':'',
              !origin?.automation&&!source&&h(SelfAvatar,{place:'chain'}),
              h('button',{type:'button',className:'at19-root','aria-expanded':expanded,onClick:toggle,title:label},
              origin?.automation?h(Icon,{size:26}):source?face(source,26):null,
              span('at19-body',span('at19-line',h('strong',{className:'at9-ell'},origin?.automation?'团队自动化':source?.name||'我'),
                c.turn?span('at9-role','第 '+c.turn+' 轮'):plan?span('at9-role','计划'):h('time',{className:'at19-stamp',title:format(c.created)},stamp(c.created)===stamp(Date.now())?tick(c.created):format(c.created)),
                span('at19-status '+(ended?'blocked':tone),ended||summary),glyph(expanded?'down':'chev')),
              span('at19-message',label)))),
            plan&&h('div',{hidden:!expanded},
              h(WorkflowPanel,{key:plan.id,sid,data,chain:c,nav,focus:saved||focus,onSaved,openSource:original,selectedRun:chosen?.run,
                manage,inactive:showBasis,focusFlow:linked===c?focusFlow:null})),
            expanded&&c.turn>0&&box('at97-round',
              c.answer&&box('at9-plain',roundExcerpt37(c.answer.text)),
              box('at9-links',btn('定位提问',()=>locate43(sid,data,c.source),'at9-link'),
                c.answer&&btn('查看回复',()=>locate43(sid,data,c.answer.key),'at9-link'))),
            expanded&&qaOwner&&!showBasis&&progressPlan,
            expanded&&(!plan&&!qaOwner||showBasis)&&ordinary(),
            expanded&&(plan||qaOwner)&&visibleRuns.length>0&&btn(showBasis?(qaOwner?'返回验收进度':'返回分步计划'):'查看原始委派',()=>{
              if(chosen)select(null)
              showOriginal(c.key,!showBasis)
            },'at9-link at75-origin'),
            expanded&&c.key&&h(ProjectReferences,{key:c.key,sid,data,anchor:c.key}),
            expanded&&letters.length>0&&box('at26-toolbox',h(GroupMailbox,{sid,data,letters})),
            expanded&&!plan&&data.canPost&&data.workControls?.filter(w=>!w.workflow&&c.nodes.some(n=>w.allRuns.includes(n.run))).map(w=>
              h(WorkControls,{key:w.anchor,sid,data,anchor:w.anchor})),
            chosen&&data.canPost&&h('div',{className:'at19-info',ref:target},
              box('at9-row at19-detailHead',h('strong',{className:'at9-fill'},chosen.name+' · 分工操作'),
                h('button',{type:'button',className:'at9-icon','aria-label':'关闭分工操作',onClick:()=>select(null)},glyph('x'))),
              (review||prior)&&box('at26-fields at44-review',
                reviewLink(prior,'上一次交付'),
                review&&h('strong',null,'负责人 · '+(reviewLabels[review.action]||'已核对')),
                review?.reason&&box('at9-plain',review.reason),
                reviewLink(review?.nextRun,'后续分工')),
              chosen.status==='approval'&&h(TaskView,{key:selected,sid,data,project:chosen,approvalOnly:true}),
              chosen.quality&&h(QualityReview,{key:'quality-'+chosen.run,sid,data,p:chosen}),
              chosen.receipt&&h(GroupControls,{key:chosen.run,sid,data,p:chosen,command}),
              chosen.compact?.allowed&&h(ExecutionDetails,{key:'compact-'+chosen.run,sid,data,p:chosen})))
        }
        const earlier=chains.length-visible.size
        const awaiting=!open&&active.filter(c=>c.nodes.some(n=>projects.get(n.run)?.status==='approval')).length
        const drafts=active.filter(c=>c.workflow?.draft.length).length
        const notice=progress?.active?span('at19-status running',progress.label):
          progress?.tone==='hold'&&progress.phase!=='cancel'?span('at19-status approval',progress.label):
          drafts?span('at19-status approval',drafts+' 份计划待确认'):awaiting?span('at19-status approval',awaiting+' 条待审批'):
          active.length?span('at19-status running',active.length+' 条进行中'):null
        return h('section',{className:'at18-board at19-tree','aria-label':'任务进度'},
          sectionHeading(h('svg',{viewBox:'0 0 24 24','aria-hidden':true},h('path',{d:'M6 8v8c0 1.1.9 2 2 2h6M6 8v1c0 1.1.9 2 2 2h6'}),
            h('circle',{cx:6,cy:5,r:3}),h('rect',{x:14,y:8,width:7,height:5,rx:1.4}),h('rect',{x:14,y:16,width:7,height:5,rx:1.4})),
            '任务进度',chains.length+(progress&&!qaChain?1:0),open,toggleSection,
            earlier>0&&btn(history?'仅看当前':'全部会话 · '+chains.length,()=>{if(history)pin(null);showHistory(!history)},'at9-link at19-history'),notice),
          // Keep in-progress intervention drafts mounted when the whole tree folds.
          h('div',{className:'at19-chains',hidden:!open},
            data.canPost&&data.dispatchPolicy&&h(SessionProgress97,{sid,data}),
            !byQuestion&&data.canPost&&data.dispatchPolicy&&h(DispatchOptions,{key:'policy',sid,data}),
            !qaChain&&progressPlan,
            open&&qa&&qa.id!==progress?.trace?.id&&data.canPost&&h(QaTrace,{key:qa.id,sid,data,row:qa}),
            !byQuestion&&!(byPlan&&chains.some(c=>c.workflow?.focus?.following||c.workflow?.draft.length))&&data.canPost&&data.groupDelegate&&h(WorkflowPanel,{key:'creator',sid,data,onSaved,sources:chains.flatMap(c=>c.sources||[])}),
            !history&&earlier>0&&!visible.size&&box('at9-empty','暂无进行中的分工，点击「全部会话」查看历史计划和已停止的任务。'),
            !chains.length&&!qa&&!progress&&box('at9-empty',byQuestion?'每次提问和对应回复会在这里显示。':byPlan?'还没有整体计划。请说明目标，或点击「新建计划」。':data.dispatchPolicy?.autoPlan===false?'委派后可在这里跟进成员进度。':'可以直接说「先排查，再修复并验证」。在这里查看分工和进度。'),
            openIssue&&box('at9-error',openIssue),...chains.filter(c=>history||visible.has(c)).map(renderChain)))
      }
      const shortcuts60={calls:'任务进度',members:'固定成员',repo:'代码仓库与项目资源',browser:'测试与验收',files:'交付中心',notes:'知识库',usage:'成员用量',attention:'待处理中心'}
      function useOverviewPins60(id){
        const key='agentteams.panel60.'+id
        function read(){
          try{
            // Reuse existing pins, ignoring the retired workspace layout preference.
            const x=JSON.parse(localStorage.getItem(key))
            const pins=Array.isArray(x?.pins)?x.pins:['members']
            return {key,pins:[...new Set(pins.map(k=>k==='plans'?'calls':k).filter(k=>typeof k==='string'&&Object.hasOwn(shortcuts60,k)))]}
          }catch{}
          return {key,pins:['members']}
        }
        const [pref,update]=useState(read)
        const value=pref.key===key?pref:read()
        const change=pins=>{
          const next={key,pins}
          try{localStorage.setItem(key,JSON.stringify({pins}))}catch{next.temporary=true}
          update(next)
        }
        return {...value,change}
      }
      function ContextMode60({sid,data}){
        const [pending,busy]=useState(false),[error,note]=useState('')
        async function change(e){
          if(pending)return
          busy(true);note('')
          try{
            await api('contextMode',{session:sid,team:data.team,bindingId:data.bindingId,workspaceId:data.workspaceId,lean:e.target.checked})
            for(const [id,st] of streams)if(st.view.data?.workspaceId===data.workspaceId)refresh(id,true)
          }catch(err){note(err.message)}finally{busy(false)}
        }
        return box('at59-switch',
          h('label',{className:'at59-option'},h('input',{className:'at60-lean',type:'checkbox',checked:!!data.leanContext,disabled:pending,onChange:change}),'精简成员上下文 · 本工作区'),
          box('at9-subtle','后续普通分工缩短知识摘录，保留原任务、必要复核和按需查阅。'),
          error&&box('at9-error',error))
      }
      // Hints affect visibility only. Never use message text to select a run,
      // approve an operation or attach a delivery to a different question.
      function overviewContext88(data,qa){
        const index=teamRounds37(data)
        const prompt=data.group.findLast(m=>m.mine&&!m.deleted&&(m.kind==='user'||m.key?.startsWith('u:')))
        const owner=index.owners.get(prompt?.key)
        const text=owner?.prompt.delivery80?.closed?'':prompt?.text||''
        const {pending,tracking}=leaderInbox80(data,index,currentRun)
        const calls=[...pending,...tracking].some(card=>card.rows.length||card.plans.length)
        const acceptance=!!(qa?.open||data.qaDiscovery||data.qaDraft||data.qaProgress?.active||
          ['hold','error'].includes(data.qaProgress?.tone)&&data.qaProgress.phase!=='cancel')
        let last
        for(const item of data.group){
          if(item.deleted||last&&item.time<=last.time)continue
          const round=index.owners.get(item.key)
          if(round?.prompt.delivery80?.closed||prompt&&(round?round!==owner:item.time<prompt.time))continue
          if(deliveryEntries(item)?.length)last=item
        }
        return {last,calls:calls||acceptance||/调用链|任务进度|分步计划|分配任务|并行分工/.test(text),
          browser:acceptance||/测试与验收|浏览器验收|自动化验收|页面验收|端到端测试|测试用例|回归测试|完整测试|\be2e\b/i.test(text),
          repo:/代码仓库|项目索引|项目资源|源码|源代码|代码库|\b(?:git|repo)\b/i.test(text),
          files:!!last||/交付文件|交付中心|附件|文件版本|下载文件/.test(text),
          notes:/知识库|记入知识|沉淀经验|保存经验/.test(text),
          usage:/成员用量|用量统计|令牌消耗|\btokens?\b/i.test(text),
          attention:data.unread>0||/待处理中心|自动化规则|团队自动化|巡检|日报/.test(text)}
      }
      function OverviewInbox60({sid,data,last,hidden=false}){
        return h('div',{className:'at26-toolbox at60-today',hidden},
          h(LeaderInbox80,{key:'inbox-'+scope43(sid,data),sid,data}),
          last&&box('at60-section',h('strong',null,'最新交付'),h(DeliveryFiles,{sid,data,item:last})))
      }
      // Derive the inbox from the current room only. A prompt owns one card even
      // when its branches need different actions or a follow-up starts another run.
      const inboxCache80=new WeakMap()
      function inboxRun81(p,currentRun){
        const e=p.execution,r=p.receipt,review=e?.leaderReview,quality=p.quality||e?.quality
        const alert=['warning','danger'].includes(e?.monitor?.level)&&
          (p.status!=='approval'||e.monitor.level==='danger')
        const entry=(label,reason,action='查看分工',attention=true)=>({p,label,reason,action,attention,alert})
        if(p.status==='approval')return entry('等待你的审批',p.waiting?.title||e?.approval||r?.label,'处理审批')
        if(review?.action==='ask')return entry('等待你补充',review.reason||'负责人有待确认的问题','查看追问')
        if(p.summaryGap)return entry('汇总待核对',p.summaryGap,'查看交付')
        if(p.dispatchState==='failed')return entry('负责人汇总失败','请核对成员交付和负责人回复。','查看交付')
        if(quality&&['failed','stale','pending'].includes(quality.status))return entry(
          quality.status==='failed'?'验收未通过':'等待你核验',quality.issues?.[0]||quality.issue||quality.label,'查看验收')
        if(r?.paused||r?.state==='paused')return entry('后续已暂停',e?.reason||r?.detail,'查看暂停原因')
        if(alert)return entry(e.label||r?.label||'执行需核对',null,'查看分工')
        if(['blocked','interrupted','failed','rejected'].includes(p.status)||r?.state==='unconfirmed')
          return entry(r?.label||({blocked:'执行受阻',interrupted:'执行中断',failed:'执行失败',rejected:'审批已拒绝'})[p.status]||'交付待核对',
            e?.reason||r?.detail||r?.advice,'核对分工')
        if(p.status==='queued'||currentRun(p.status))
          return entry(e?.label||r?.label,null,'查看进度',false)
        if(['pending','sent'].includes(p.dispatchState))return entry('等待负责人汇总',null,'查看交付',false)
      }
      function inboxPlan81(plan){
        const tasks=(plan.tasks||[]).filter(t=>!t.supersededBy)
        // Ordinary dependency and capacity waits have no user action. Keep
        // them visible without claiming the plan needs confirmation.
        const waiting=tasks.find(t=>!t.run&&t.reason)?.reason
        const issue=tasks.find(t=>t.reason&&(t.status==='done'||!t.run&&!t.reason.startsWith('等待')))
        const focus=plan.focus
        const reason=plan.held||plan.basis?.error||(plan.draft?.length?'等待你确认计划':
          focus?.following&&focus.ready?(!focus.accepted?'等待你验收当前步骤':plan.state==='done'&&!focus.returning&&!focus.next?.length?'等待你归档计划':'等待你推进下一步'):
          issue?.reason)
        if(!reason&&plan.state!=='active')return
        return {plan,reason,waiting,done:tasks.filter(t=>t.status==='done'&&!t.reason&&(!t.quality||t.quality.status==='passed')).length,
          count:tasks.length}
      }
      function leaderInbox80(data,index,currentRun){
        const cached=inboxCache80.get(data)
        if(cached&&cached.index===index&&cached.currentRun===currentRun)return cached.result
        const cards=new Map(),follow=[],ready=[],issues=[]
        const hidden=new Set((data.workControls||[]).filter(w=>w.mode==='halt').map(w=>w.anchor))
        const planRuns=new Map(),visibleRuns=new Set(),inactivePlans=new Set()
        for(const w of data.workflows||[]){
          if(!w.id||!w.anchor)continue
          if(w.archived||w.focus?.notice==='已归档'||w.held==='本次工作已停止')inactivePlans.add(w.id)
          planRuns.set(w.id,new Set((w.tasks||[]).filter(t=>!t.supersededBy&&t.run).map(t=>t.run)))
        }
        const get=anchor=>{
          if(!anchor||hidden.has(anchor))return
          if(cards.has(anchor))return cards.get(anchor)
          const round=index.rounds.get(anchor),prompt=round?.prompt
          // Direct mentions use r:<run> for grouping, but navigation needs m:<seq>.
          if(prompt&&(prompt.deleted||prompt.delivery80?.closed||index.messages.get(prompt.key)!==prompt))return
          const card={anchor,round,rows:[],plans:[],follow:[],done:0,count:0,attention:false}
          cards.set(anchor,card)
          return card
        }
        for(const w of data.workflows||[]){
          if(!w.id||inactivePlans.has(w.id))continue
          const info=inboxPlan81(w),card=info&&get(w.anchor)
          if(!card)continue
          card.plans.push(info)
          if(info.reason)card.attention=true
        }
        for(const p of data.projects){
          const r=p.receipt,e=p.execution
          if(!p.run||index.runs.get(p.run)!==p||e?.run&&e.run!==p.run||r?.nextRun||e?.leaderReview?.nextRun||e?.task===null||
            ['replaced','stopped'].includes(r?.state)||['stopped','cancelled','history'].includes(p.status)||
            inactivePlans.has(p.workflow)||planRuns.has(p.workflow)&&!planRuns.get(p.workflow).has(p.run))continue
          const card=get(p.anchor||'r:'+p.run)
          if(!card||card.anchor.startsWith('r:')&&card.round&&card.round.prompt.run===p.run&&
            card.round.prompt.thread!==p.thread)continue
          visibleRuns.add(p.run)
          if(['pending','sent'].includes(p.dispatchState))card.awaiting=true
          card.count++
          if(p.status==='done'&&r?.state!=='unconfirmed'&&(!p.quality||p.quality.status==='passed'))card.done++
          const row=inboxRun81(p,currentRun)
          if(!row)continue
          if(row.alert||p.status==='approval')issues.push(p)
          if(row.attention)card.attention=true
          card.rows.push(row)
        }
        for(const item of data.group){
          if(item.deleted||index.messages.get(item.key)!==item)continue
          if(item.delivery80&&!item.delivery80.closed){
            const card=get(item.key)
            if(card?.round?.prompt===item){
              ready.push(card.round)
              card.ready=card.attention=true
            }
          }
          const f=item.followup
          if(!f)continue
          const run=index.runs.get(f.regressionRun||f.nextRun)
          const decision=f.state==='choose'||f.restorable||f.blockedReason
          if(!decision&&!f.canCancelRegression&&!(f.kind==='repair'&&(f.state==='pending'||currentRun(run?.status))))continue
          const card=get(f.anchor||item.key)
          if(!card)continue
          // A stale receipt must not bring back a superseded or unrelated branch.
          if([f.nextRun,f.regressionRun].some(id=>{
            const p=index.runs.get(id)
            return id&&p&&(p.anchor||'r:'+p.run)!==card.anchor
          }))continue
          if(run&&!visibleRuns.has(run.run)&&!decision&&!f.canCancelRegression)continue
          if(decision||f.state==='pending'&&!card.awaiting)card.attention=true
          follow.push(item)
          card.follow.push(item)
        }
        const pending=[],tracking=[],archived=[]
        for(const card of cards.values()){
          if(!card.attention&&!card.rows.length&&!card.follow.length&&!card.plans.length)continue
          if(data.inboxArchive?.[card.anchor]?.archived)archived.push(card)
          else if(card.attention)pending.push(card)
          else tracking.push(card)
        }
        // Preserve the v80 event counts for consumers. The panel counts questions.
        const visible=a=>!data.inboxArchive?.[a]?.archived
        const result={follow:follow.filter(m=>visible(m.followup.anchor||m.key)),ready:ready.filter(r=>visible(r.anchor)),
          issues:issues.filter(p=>visible(p.anchor||'r:'+p.run)),pending,tracking,archived}
        result.total=result.follow.length+result.ready.length+result.issues.length
        inboxCache80.set(data,{index,currentRun,result})
        return result
      }
      function InboxQuestion81({sid,data,index,card,canAppend}){
        const {anchor,round,rows,plans,follow,ready}=card
        const prompt=round?.prompt
        const [saving,save]=useState(false),[error,warn]=useState('')
        const version=data.inboxArchive?.[anchor]
        const archive=async()=>{
          if(saving||!version)return
          save(true);warn('')
          try{
            await api('archiveInbox',{session:sid,team:data.team,bindingId:data.bindingId,anchor,
              op:version.archived?'restore':'archive',version:version.version,revision:version.revision})
            await refresh(sid,true)
          }catch(e){warn(e.message||'待办操作失败，请刷新后重试。')}
          finally{save(false)}
        }
        const title=roundExcerpt37(prompt?.text||plans[0]?.plan.goal||rows[0]?.p.execution?.task||'团队分工')
        const jump=item=>scope43(sid,data)?locate43(sid,data,item.key):openPanel(sid,{message:item.key,run:item.run})
        const control=version&&h('button',{type:'button',className:'at9-link at97-archive',disabled:saving,onClick:archive,
          title:version.archived?'恢复到当前待办':'只收起本条待办，保留原会话，不会验收或停止任务'},version.archived?'恢复':'归档')
        const heading=box('at97-inbox-head',h('strong',{title},title),
          (prompt||control)&&box('at97-inbox-actions',
            prompt&&btn(prompt.followup?'定位追加要求':'定位原问题',()=>jump(prompt),'at9-link'),control))
        if(version?.archived)return h('div',{className:'at80-item at97-archived','data-at81-anchor':anchor},
          heading,
          error&&h('div',{className:'at9-error',role:'alert'},error))
        // Followup62 already links to its repair and regression runs, including
        // their own approval cards. Keep exactly one launch point per run.
        const linked=new Set(follow.flatMap(m=>[m.followup.nextRun,m.followup.regressionRun]))
        const answer=ready&&index.messages.get(round.summary)
        const renderRun=({p,label,reason,action,attention,alert})=>{
          const e=p.execution,name=p.name||'成员'
          const status=label||statusName(p.status)
          const duration=elapsed(e?.elapsedMs??p.receipt?.elapsedMs)
          const progress=!attention&&p.status!=='done'&&(e?.progress||p.progress?.at(-1)?.text)
          const detail=reason||(!attention&&p.status!=='done'&&(e?.reason||p.receipt?.detail))
          return h('div',{key:p.run,className:'at81-run','data-attention':attention,'data-at81-run':p.run},
            box('at80-row',h('strong',null,name+' · '+status),
              duration&&span('at9-subtle',duration),
              !linked.has(p.run)&&btn(action,()=>openRun(sid,p),'at9-link')),
            e?.task&&e.task!==prompt?.text&&box('at81-task',roundExcerpt37(e.task)),
            detail&&detail!==status&&box('at81-reason',detail),
            progress&&progress!==detail&&box('at9-subtle','最近进展 · '+roundExcerpt37(progress)),
            alert&&h(RunAlert80,{sid,data,p}))
        }
        return h('section',{className:'at80-item at81-question','data-at81-anchor':anchor,'aria-label':title},
          heading,
          error&&h('div',{className:'at9-error',role:'alert'},error),
          !plans.length&&card.count>0&&box('at80-row at9-subtle',
            span('','已完成 '+card.done+' / '+card.count+' 项分工'),
            answer&&!answer.deleted&&btn('查看汇总',()=>jump(answer),'at9-link'),
            canAppend&&prompt&&h(Append62,{sid,data,item:prompt})),
          ...plans.map(({plan,reason,waiting,done,count})=>h('div',{key:plan.id,className:'at81-plan'},
            box('at80-row',h('strong',null,reason||waiting||'分步计划进行中'),
              btn(plan.draft?.length?'查看并确认计划':'查看计划',()=>openPanel(sid,{workflow:plan.id}),'at9-link')),
            count>0&&box('at9-subtle','计划已完成 '+done+' / '+count+' 项分工'))),
          ...rows.map(renderRun),
          ...follow.map(item=>h(Followup62,{key:item.key,sid,data,index,item})),
          ready&&h(DeliveryClose80,{sid,data,round}))
      }
      function LeaderInbox80({sid,data}){
        const [open,toggle]=useState(true)
        const index=teamRounds37(data)
        const {pending,tracking,archived}=leaderInbox80(data,index,currentRun)
        const count=pending.length+tracking.length
        const topics=open&&new Set(topics79(sid,data).map(t=>t.key))
        const [folds,setFolds]=useState({pending:true,tracking:true,archived:false})
        const section=(id,title,cards)=>cards.length>0&&h('details',{key:id,className:'at81-section at97-inbox-group'+(id==='archived'?' at97-archive-list':''),
          'data-at81-list':id,open:folds[id],
          onToggle:e=>{
            if(e.target!==e.currentTarget)return
            const next=e.currentTarget.open
            setFolds(old=>old[id]===next?old:{...old,[id]:next})
          }},
          h('summary',null,title,span('at9-count',cards.length)),
          id==='archived'&&box('at9-subtle at97-archive-hint','归档仅收起待办。新交付、审批或告警会重新提醒。'),
          ...cards.map(card=>h(InboxQuestion81,{key:card.anchor,sid,data,index,card,canAppend:id!=='archived'&&topics.has(card.anchor)})))
        return h('div',{className:'at18-board at80-inbox',hidden:!count&&!archived.length},
          toolHeading('clock','负责人待办',open,()=>toggle(!open),'',
            span('at9-count'+(pending.length?' at81-pending':''),pending.length?'待处理 '+pending.length:count?'跟踪 '+count:archived.length?'无待办':'0')),
          open&&section('pending','待我处理',pending),
          open&&section('tracking','任务跟踪',tracking),
          open&&section('archived','已归档',archived))
      }
      const presetNames90={simple:'轻量分工',auto:'自动推进',confirm:'计划先确认',inherit:'跟随上级'}
      const scopeNames90={team:'团队默认',workspace:'工作区默认',session:'本会话'}
      const scopeHints95={session:'回答与模型',workspace:'验收与上下文',team:'审批与执行'}
      const scopeInfo95={
        session:'只影响本会话。已有计划保持不变。',
        workspace:'验收与上下文由本工作区内的团队共享。委派预设仅适用于当前团队。',
        team:'适用于本团队的所有工作区。委派预设可在工作区和会话中单独设置。'
      }
      const limits95={timeout:'单步超时',idleTimeout:'无进展超时',totalTimeout:'分工总时限',retries:'重试与安全续跑次数'}
      const field95=(v,key,scope)=>key==='preset'?v[scope]:key.startsWith('qa.')?v.qa[key.slice(3)]:v[key]
      function proposal95(draft){
        const patch={}
        for(const [key,value] of Object.entries(draft)){
          if(key.startsWith('qa.'))(patch.qa??={})[key.slice(3)]=value
          else if(key!=='preset')patch[key]=value
        }
        return {...draft.preset&&{preset:draft.preset},...Object.keys(patch).length&&{patch}}
      }

      function SettingsCenter90({sid,data,close}){
        const dialog=useRef(null),request=useRef(null),body=useRef(null),dirty=useRef(false)
        const [scope,setScope]=useState('session'),[current,setCurrent]=useState(null),[preview,setPreview]=useState(null)
        const [draft,setDraft]=useState({}),[ask,confirm]=useState('')
        const [pending,wait]=useState('status'),[error,report]=useState(''),[notice,tell]=useState('')
        const {bindingId,team,workspaceId}=data
        const shown=preview||current,count=Object.keys(draft).length,saving=pending==='save'
        dirty.current=!!count
        const matches=()=>{
          const live=streams.get(sid)?.view.data
          return live?.workspaceId===workspaceId&&scope43(sid,live)===scope43(sid,data)
        }
        function reset(){
          setDraft({});setPreview(null);confirm('');report('');tell('')
        }
        // Server previews are bound to one layer, one profile version and the exact
        // edits being saved. Never infer the winning dispatch policy in the browser.
        async function run(op,edits=draft,layer=scope){
          if(request.current||!dialog.current?.open)return
          if(op==='save'&&(!preview||preview.confirmation&&ask!=='grant'))return
          const controller=new AbortController()
          request.current=controller
          const timeout=setTimeout(()=>controller.abort(),20000)
          wait(op);report('');tell('')
          try{
            const stale='团队会话已变化，请刷新后核对。'
            if(!matches())throw Error(stale)
            const params={session:sid,team,bindingId,workspaceId,op}
            if(op!=='status')Object.assign(params,{scope:layer,version:current.version,...proposal95(edits)})
            if(op==='save')Object.assign(params,{confirmed:true,...preview.confirmation&&{confirmation:preview.confirmation}})
            const result=await api('teamSettings',params,controller.signal)
            if(request.current!==controller)return
            if(!matches())throw Error(stale)
            if(!result?.version||!result.qa||!presetNames90[result.effective]||
              op!=='status'&&Object.entries(edits).some(([key,value])=>field95(result,key,layer)!==value)||
              op==='preview'&&result.version!==current.version)throw Error('无法核对配置，请刷新后重试。')
            if(op==='preview')setPreview(result)
            else{
              setCurrent(result);reset()
              if(op==='save'){
                tell('已保存'+scopeNames90[layer]+'设置')
                for(const [id,st] of streams){
                  const room=st.view.data
                  if(id===sid||layer==='team'&&room?.team===team||
                    layer==='workspace'&&room?.workspaceId===workspaceId&&(room.team===team||params.patch))
                    refresh(id,true)
                }
              }
            }
          }catch(e){
            if(request.current!==controller)return
            confirm('')
            const message=controller.signal.aborted?'请求超时，请刷新核对生效状态。':e.message||'读取配置失败，请刷新后重试。'
            if(op==='status'||/刷新|已变化|已变更|已失效/.test(message)){setCurrent(null);reset()}
            report(message)
          }finally{
            clearTimeout(timeout)
            if(request.current===controller){request.current=null;wait('')}
          }
        }
        onLayout(()=>{
          const el=dialog.current
          if(!el.open)el.showModal()
          run('status')
          return ()=>{
            request.current?.abort()
            request.current=null
            el.close()
          }
        },[])
        function edit(key,value,layer=scope,base=draft){
          if(ask&&layer===scope&&base===draft)return
          // A numeric field must stay writable while the prior digit is being checked.
          if(request.current){
            if(pending!=='preview'||!Object.hasOwn(limits95,key))return
            request.current.abort();request.current=null;wait('')
          }
          const next={...base,[key]:value}
          if(value===field95(current,key,layer))delete next[key]
          setDraft(next);setPreview(null);confirm('');report('');tell('')
          for(const [name,v] of Object.entries(next)){
            if(name==='retries'&&(!Number.isInteger(v)||v<0||v>3))return report('重试与安全续跑次数应为 0 至 3 的整数。')
            if(Object.hasOwn(limits95,name)&&name!=='retries'&&!(v===0&&name!=='timeout')&&
              (!Number.isInteger(v)||v<15||v>86400))return report(limits95[name]+'应为 15 至 86400 的整数秒。'+(name==='timeout'?'':'填 0 可取消时限。'))
          }
          if(Object.keys(next).length)return run('preview',next,layer)
        }
        function move(target,discard=false){
          if(saving||target===scope)return
          if(count&&!discard){confirm(target);return}
          if(target==='close'){dialog.current.close();close();return}
          if(request.current)return
          reset()
          if(target==='refresh')return run('status')
          if(body.current)body.current.scrollTop=0
          setScope(target==='enable'?'team':target)
          if(target==='enable')return edit('tester',true,'team',scope==='team'&&!discard?draft:{})
        }
        const directory=directoryName(data)
        const name=directory&&directory!==data.name?directory+' · '+data.name:data.name
        const disabled=!!pending||!!ask
        const stop=()=>ask?confirm(''):move('close')
        const save=()=>preview?.confirmation&&ask!=='grant'?confirm('grant'):run('save')
        return h('dialog',{className:'at90-center',ref:dialog,'aria-label':'配置中心',
          onCancel:e=>{e.preventDefault();stop()},onKeyDown:e=>{if(e.key==='Escape')e.stopPropagation()},
          onClick:e=>{if(e.target===dialog.current)stop()}},
          box('at90-head',box('at9-fill',h('h2',null,'配置中心'),h('div',{className:'at9-ell at9-subtle',title:name},name)),
            h('button',{type:'button',className:'at9-link at90-refresh',disabled,onClick:()=>move('refresh')},glyph('reset'),'刷新'),
            h('button',{type:'button',className:'at9-icon','aria-label':'关闭配置中心',disabled:saving,onClick:stop},glyph('x'))),
          shown&&h('div',{role:'group','aria-label':'应用范围',className:'at90-tabs'},...Object.entries(scopeHints95).map(([key,label])=>
            h('button',{type:'button',key,'data-scope':key,'aria-pressed':scope===key,disabled,
              onClick:()=>move(key)},h('strong',null,scopeNames90[key]),span('',label)))),
          !shown?box('at90-body',error?h('div',{className:'at9-error',role:'alert'},error):
            h('div',{role:'status'},'正在读取配置…')):
          h('div',{className:'at90-body',ref:body},
            box('at9-subtle',scopeInfo95[scope]),
            scope==='session'&&box('at95-fields',
              h('strong',null,'回答模式'),
              h('div',{className:'at95-answers',role:'group','aria-label':'回答模式'},...
                [['fast','快速'],['auto','智能'],['deep','深度']].map(([mode,label])=>
                  h('button',{type:'button',key:mode,'data-answer':mode,'aria-pressed':(draft.answer||shown.answer)===mode,
                    disabled,onClick:()=>edit('answer',mode)},label))),
              box('at9-subtle','快速和深度会优先使用模型支持的相应推理档位。请在负责人空闲时切换。'),
              h(MainModel95,{sid,data,disabled:disabled||!!count,onSaved:()=>{if(!dirty.current)run('status')}})),
            scope==='team'&&h(TeamControls95,{shown,draft,edit,disabled,numericDisabled:saving||!!ask}),
            scope==='workspace'&&h(WorkspaceControls95,{shown,draft,edit,disabled}),
            h(DispatchControls95,{shown,current,scope,disabled,edit,preview}),
            shown.warnings?.length>0&&h('div',{className:'at90-warnings',role:'status'},
              box('at9-row',glyph('info'),h('strong',null,'冲突与提醒')),
              h('ul',null,...shown.warnings.map(message=>h('li',{key:message},message))),
              !shown.tester&&btn('启用测试角色',()=>scope==='team'?edit('tester',true):move('enable'),'at9-link at95-test',disabled))),
          shown&&error&&h('div',{className:'at9-error at95-error',role:'alert'},error),
          shown&&(ask?box('at95-confirm',
            h('div',{role:'alert'},h('strong',null,ask==='grant'?'请确认'+scopeNames90[scope]+'的权限与自动执行变更':
              scopeNames90[scope]+'有 '+count+' 项更改尚未保存。'),
              ask==='grant'&&h('ul',null,...preview.risks.map(message=>h('li',{key:message},message)))),
            box('at9-row',btn('继续编辑',()=>confirm(''),'at9-link at95-back',saving),
              ask==='grant'?btn(saving?'保存中…':'确认并保存',save,'at9-primary at95-grant',saving):
                btn('放弃更改并'+({close:'关闭',refresh:'刷新',enable:'设置测试角色'}[ask]||'切换范围'),()=>move(ask,true),'at9-primary at95-discard',!!pending))):
          box('at90-foot',h('div',{className:'at9-fill',role:'status'},pending==='preview'?'正在预览…':
            pending==='status'?'正在刷新…':notice||(count?'尚未保存 · '+count+' 项更改':scopeNames90[scope]+' · 已同步')),
            count>0&&btn('撤销更改',reset,'at9-link at95-undo',!!pending),
            btn(saving?'保存中…':scope==='session'?'应用到本会话':'保存'+scopeNames90[scope],save,
              'at9-primary at90-save',!!pending||!preview))))
      }

      function DispatchControls95({shown,current,scope,disabled,edit,preview}){
        const options=[
          ['simple','按普通任务分工，可手动建计划。'],
          ['auto','有依赖的任务按计划自动执行。'],
          ['confirm','多步计划等你确认后再启动。']
        ]
        if(scope!=='team')options.push(['inherit',scope==='workspace'?'使用团队默认设置。':'优先使用工作区默认，再跟随团队。'])
        const effective=v=>presetNames90[v.effective]+' · 来自'+scopeNames90[v.source]
        const changed=preview&&current[scope]!==preview[scope]
        return box('at95-fields',
          h('strong',null,'委派预设'),
          h('div',{className:'at90-presets',role:'group','aria-label':'委派预设'},...options.map(([key,hint])=>
            h('button',{type:'button',key,'data-preset':key,'aria-pressed':shown[scope]===key,disabled,
              onClick:()=>shown[scope]!==key&&edit('preset',key)},box('at9-row',h('strong',{className:'at9-fill'},presetNames90[key]),
              shown[scope]===key&&glyph('check')),span('at9-subtle',hint)))),
          h('div',{className:'at90-effective','aria-live':'polite'},
            box('at9-row',span('',changed?'保存后生效':'当前生效'),h('strong',null,effective(shown))),
            changed&&box('at9-subtle','当前生效　'+effective(current)),
            box('at90-layers',...Object.entries(scopeNames90).map(([key,label])=>
              h('div',{key,'data-active':shown.source===key},span('at9-subtle',label),h('b',null,presetNames90[shown[key]]))))))
      }

      function settingsFields95({shown,draft,edit,disabled}){
        const read=key=>draft[key]??field95(shown,key)
        const toggle=(key,label)=>h('label',{className:'at95-field'},span('at9-fill',label),
          h('input',{type:'checkbox',role:'switch','aria-label':label,'data-setting':key,checked:read(key),disabled,
            onChange:e=>edit(key,e.target.checked)}))
        const select=(key,label,options)=>h('label',{className:'at95-field'},span('at9-fill',label),
          h('select',{'aria-label':label,'data-setting':key,value:read(key),disabled,
            onChange:e=>edit(key,key==='qa.maxRetests'?Number(e.target.value):e.target.value)},
            ...options.map(([value,text])=>h('option',{key:value,value},text))))
        return {read,toggle,select}
      }

      function TeamControls95(props){
        const {read,toggle}=settingsFields95(props)
        return box('at95-fields',
          h('strong',null,'团队审批与角色'),
          toggle('approval','团队审批'),
          box('at9-subtle','分工执行前和最终交付前由你审批。'),
          toggle('review','需求审查智能体'),
          box('at9-subtle','独立使用负责人模型提示需求风险，不会暂停执行或改动计划。'),
          toggle('tester','测试角色'),
          box('at9-subtle','优先复用已获授权的独立测试成员。没有合适成员时，保存后加入专职测试工程师。关闭后保留成员与历史报告。'),
          h('strong',{className:'at95-subhead'},'执行与恢复'),
          box('at95-grid',...Object.entries(limits95).map(([key,title])=>{
            const retry=key==='retries',label=title+(retry?'':'（秒）')
            return h('label',{className:'at95-limit',key},label,
              h('input',{type:'number','aria-label':label,'data-setting':key,min:key==='timeout'?15:0,max:retry?3:86400,
                step:1,value:read(key),disabled:props.numericDisabled,
                onChange:e=>props.edit(key,e.target.value===''?'':Number(e.target.value))}))
          })),
          box('at9-subtle','单步超时为 15 至 86400 秒。无进展超时和总时限可填 0 表示不限。团队与成员均设置时取较小值。'),
          box('at9-subtle','近期有进展且未设总时限时，默认 900 秒的单步可自动续时两次。设有总时限时自动续时不超过该时限。可在告警中手动加时。'),
          box('at9-subtle','重试与安全续跑共用 0 至 3 次的设置。填 0 关闭。仅在没有写入、外发或未完成工具时尝试原会话续跑。'))
      }

      function WorkspaceControls95(props){
        const {read,toggle,select}=settingsFields95(props)
        return box('at95-fields',
          toggle('lean','精简上下文'),
          box('at9-subtle','精简后续分工带入的上下文，保留原始会话记录。'),
          h('strong',{className:'at95-subhead'},'测试与验收'),
          select('qa.mode','浏览器与登录态',[['isolated','隔离浏览器'],['paired','配对 Chrome']]),
          box('at9-subtle',read('qa.mode')==='paired'?'使用配对 Chrome 的测试账号，还需在扩展内授权目标站点。':'隔离浏览器不会读取日常 Chrome 的登录信息。'),
          box('at95-grid',
            toggle('qa.reviewDocuments','前置文档人工审核'),toggle('qa.reviewCases','测试用例人工审核'),
            toggle('qa.autoPlan','自动生成多步计划'),toggle('qa.autoLearn','自动沉淀测试经验'),
            toggle('qa.autoRepair','失败自动委派修复'),
            select('qa.maxRetests','最多自动复测',[[1,'1 次'],[2,'2 次']])),
          box('at9-subtle','自动复测仅在自动修复开启且已确认原开发分工时生效。'),
          box('at9-row',h('strong',{className:'at9-fill at95-subhead'},'验收权限'),
            span('at9-subtle',read('qa.allowCreate')&&read('qa.allowDelete')?'仅本轮数据':'只读')),
          box('at95-grid',
            toggle('qa.allowCreate','新增本轮测试数据'),toggle('qa.allowEdit','修改本轮测试数据'),
            toggle('qa.allowDelete','删除并清理本轮数据'),toggle('qa.allowServices','启动已确认的本地服务'),
            toggle('qa.allowReports','写入报告和用例文件'),toggle('qa.allowScreenshots','关键步骤和失败时截图'),
            toggle('qa.allowEvidence','保存脱敏接口证据')),
          box('at9-subtle','关闭新增或删除时仅做只读检查。关闭报告写入时不截图。调整权限后旧授权可能失效，恢复开关也需重新确认。保存设置不会启动验收。'))
      }
      function WorkspacePane({sid,data,options,nav,hide}){
        const [latestQa,setQa]=useState(null)
        const qa=latestQa?.sid===sid&&latestQa.binding===data.bindingId?latestQa.row:null
        const window=data.kind==='task'
        const pref=useOverviewPins60(data.workspaceId)
        const available=!!data.workspaceId&&!!scope43(sid,data)
        const context=available?overviewContext88(data,qa):{}
        const [view,setView]=useState('home'),[manual,keep]=useState({})
        const hasUsage=data.mainUsage?.missing||Number.isFinite(data.mainUsage?.tokens)&&data.mainUsage.tokens>=0||data.projects.some(p=>p.run&&p.receipt)
        const active=!available?'home':view==='usage'&&!hasUsage?'tools':view
        const home=active==='home'
        const inTools=!['home','overview','calls','files'].includes(active)
        const show=k=>!available||pref.pins.includes(k)||!!context[k]||!!manual[k]
        // Keep filters, unsaved editors and disclosure state mounted. Only the
        // overview uses pins and suggestions. An explicit tab always wins.
        const tool=(k,node,required=false)=>h('div',{key:k,className:'at60-part','data-at88-tool':k,
          hidden:!home&&active!==k,'data-hidden':home&&!show(k==='resources'?'repo':k)&&!required},node)
        const t=data.currentTask,allowed=!data.denied&&!data.pending&&data.active!==false
        const canManage=data.kind==='team'&&allowed&&data.canPost
        const {tasks=[],receipts=[]}=data
        const [probe,setProbe]=useState(false),[probing,checking]=useState(false)
        const scroll=useRef(null),taskScroll=useRef(0)
        const [returnList,enableReturn]=useState(false)
        const [busy,setBusy]=useState(false),[issue,report]=useState(''),[selected,setSelected]=useState(options?.run)
        const [listLink,showLink]=useState(null)
        const link=listLink||options?.focusFlow
        const focusFlow=link?.team===data.team&&link?.bindingId===data.bindingId?link:null
        const qaPlan=options?.qaCurrent&&options.qaCurrent!==data.qaProgress?.id?null:options?.qaPlan
        const [callsOpen,toggleCalls,revealCalls]=usePanelSection(sid,data,'calls',options?.run||options?.workflow||qaPlan||focusFlow)
        const [membersOpen,toggleMembers,revealMembers]=usePanelSection(sid,data,'members')
        const select=run=>{
          setSelected(run)
          if(run&&data.group)revealCalls()
        }
        const [showArchive,expand]=useState(false),[all,more]=useState(false)
        const [fallbackTools,showFallbackTools]=useState(false)
        const [fullTeam,showTeam]=useState(false),[completed,showDone]=useState(false)
        const [overview,showOverview]=useState(false)
        const overviewVisible=available?active==='overview':overview
        const [center,showCenter]=useState(null)
        const centerKey=available&&JSON.stringify([sid,data.team,data.bindingId,data.workspaceId])
        const quickButton=useRef(null),listTitle=useRef(null)
        const lock=useRef(false),mounted=useRef(true)
        useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
        useEffect(()=>{showCenter(null);showFallbackTools(false)},[centerKey])
        useEffect(()=>{
          showFallbackTools(false)
          setView(options?.remember||options?.summarize?'notes':
            options?.run||options?.workflow||qaPlan||focusFlow?'calls':'home')
          showOverview(!!options?.taskList)
          enableReturn(!!options?.fromList)
          if(options?.fromList)showOverview(true)
          taskScroll.current=options?.taskList?.top||options?.fromList?.top||0
          if(options?.taskList)setView('overview')
          showLink(null)
          if(options?.run&&!options?.fromList)select(options.run)
          if(options?.fromList&&options.run)inspectProgress(options.run)
          if(options?.workflow)revealCalls()
          if(focusFlow||qaPlan){setSelected(null);revealCalls()}
        },[nav,options?.run,options?.workflow,options?.remember,options?.summarize,qaPlan,options?.focusFlow?.nonce,sid,data.bindingId])
        onLayout(()=>{
          if(scroll.current)scroll.current.scrollTop=active==='overview'?taskScroll.current:0
        },[active])
        useEffect(()=>{if(scroll.current&&(!data.group||options?.message))scroll.current.scrollTop=0},[data.group?null:selected,options?.message])
        useEffect(()=>{
          if(!options?.list)return
          listTitle.current?.focus({preventScroll:true})
          listTitle.current?.scrollIntoView({block:'start'})
        },[nav,options?.list])
        const act=async fn=>{
          if(lock.current)return
          lock.current=true;setBusy(true);report('')
          try{await fn()}
          catch(e){if(mounted.current)report(e.message||'操作未完成，请刷新后重试。')}
          finally{lock.current=false;if(mounted.current)setBusy(false);refresh(sid,true)}
        }
        const go=kind=>act(()=>swap(data,kind))
        const open=t=>act(async()=>{
          const res=await api('openTask',{session:sid,thread:t.thread})
          if(mounted.current)await openResult(sid,data,res)
        })
        const archive=t=>act(async()=>{
          await api('archiveTask',{session:sid,thread:t.thread,run:t.run,archived:!t.archived,windowRevision:archiveVersion(t)})
          invalidate()
        })
        const card=rec=>{
          const receipt=receipts.find(r=>r.thread===rec.thread&&r.run===rec.run)
          return h('section',{className:'at9-task at10-task',key:rec.thread},
            h('button',{className:'at9-taskTitle at10-open',type:'button',disabled:busy,onClick:()=>open(rec),title:'打开任务 · '+rec.title},
              span('at9-row',span('at9-state '+rec.status,!rec.archived&&rec.status==='running'&&!rec.queued&&!rec.paused&&runBars(),taskState(rec)),
                span('at9-fill at9-ell at9-subtle',rec.updated&&format(rec.updated)),glyph('right')),
              span('at9-title',rec.code&&span('at9-role','代码'),rec.title)),
            box('at10-taskFoot',
              receipt?.text&&h('details',{className:'at10-receipt'},h('summary',null,'查看回执'),box('at9-plain',receipt.text)),
              !currentRun(rec.status)&&!rec.queued&&btn(rec.archived?'恢复':'归档',()=>archive(rec),'at9-link at10-archive',busy)))
        }
        const items=tasks.filter(p=>!p.archived),history=tasks.filter(p=>p.archived)
        // Validation, recovery and paused work must remain visible, even if
        // the original model run completed successfully.
        const finished=p=>data.group&&p.status==='done'&&!p.paused&&!p.queued&&!p.resumable&&
          (!p.validation?.current||p.validation.state==='passed')
        const liveItems=items.filter(p=>!finished(p)),doneItems=items.filter(finished)
        const checkInfo=(a,state)=>{
          if(!state)return ''
          const reply=state.leader&&data.group?.findLast(m=>m.agent===a.id&&m.key?.startsWith('a:')&&!m.deleted)
          if(reply?.time&&(!state.checked||reply.time>state.checked))return '本群已回复 · '+format(reply.time)
          return (state.result||'未检测')+(state.checked?' · '+format(state.checked)+' · '+state.elapsed+' ms':'')
        }
        const checkTeam=()=>act(async()=>{
          if(!probe||data.kind!=='team'||!canManage)return
          setProbe(false);checking(true)
          try{await api('checkMembers',{session:sid,bindingId:data.bindingId,confirmed:true})}
          finally{checking(false)}
        })
        const person=a=>{
          const health=data.health?.find(m=>m.id===a.id)
          const state=health?.state||(!a.enabled&&!data.denied?'已停用':'')
          const details=[a.model,checkInfo(a,health)].filter(Boolean).join(' · ')
          return h('div',{key:a.id,className:'at9-person','data-leader':a.id===data.leader,'data-disabled':!a.enabled},face(a,32),
            box('at9-fill',box('at9-row',h('strong',{className:'at9-ell',title:a.name},a.name),span('at9-role at9-ell',dutyOf(a))),
              h('div',{className:'at9-ell at9-subtle at17-member',title:details},details)),
            state&&h('span',{className:'at26-presence','data-state':state},state),
            mayPost(data)&&taskMember(data,a)&&h('button',{type:'button',className:'at9-at','aria-label':'点名 '+a.name,title:'点名 '+a.name,
              onClick:()=>act(()=>{mention(sid,data.team,a);if(right?.isFullscreen())hide?.()})},glyph('at')))
        }
        const priority=a=>a.id===data.leader?0:currentRun(a.state)?1:a.enabled?2:3
        const members=data.group?data.members.slice().sort((a,b)=>priority(a)-priority(b)):data.members
        const previewCount=data.group?Math.max(4,members.filter(a=>priority(a)<2).length):members.length
        const roster=h('section',{className:'at26-members','aria-label':'团队成员','data-at88-tool':'members'},
          sectionHeading(glyph('team'),data.group?'固定成员':'团队成员',members.length,membersOpen,
            ()=>{setProbe(false);toggleMembers();if(membersOpen)keep(v=>({...v,members:false}))},
            canManage&&data.health&&h('button',{type:'button',className:'at9-link at17-probe',disabled:busy,'aria-expanded':probe,
              onClick:()=>setProbe(!probe)},glyph('pulse'),probing?'检测中…':'测试响应')),
          membersOpen&&probe&&canManage&&box('at9-approval','用固定短消息测试已启用成员的模型，可能产生费用。1 分钟内复用结果，不会发送群消息或联系 QQ。',
            box('at9-links',btn('确认检测',checkTeam,'at9-primary at17-test',busy),btn('取消',()=>setProbe(false),'at9-link',busy))),
          membersOpen&&(fullTeam?members:members.slice(0,previewCount)).map(person),
          membersOpen&&members.length>previewCount&&h('button',{type:'button',className:'at9-link at26-secondary at26-allMembers',
            'aria-expanded':fullTeam,onClick:()=>showTeam(!fullTeam)},glyph('down'),fullTeam?'仅显示前 '+previewCount+' 名':'另有 '+(members.length-previewCount)+' 名成员'))
        const quick=window?[]:data.projects.filter(p=>!tasks.some(t=>t.thread===p.thread)).slice().reverse()
        const quickRows=all?quick:quick.slice(0,5)
        const chosen=quick.find(p=>p.run===selected)
        if(chosen&&!quickRows.includes(chosen))quickRows.unshift(chosen)
        const pinned=data.group?.filter(m=>m.pin&&!m.deleted)||[]
        const linked=options?.message&&data.group?.find(m=>m.key===options.message&&!m.deleted)
        const board=data.group&&h(React.Fragment,null,
          home&&linked&&box('at18-board',h('b',null,linked.name+' · 引用的消息'),box('at18-anchor',messageText(linked)),h(GroupMenu,{sid,data,item:linked})),
          home&&pinned.length>0&&box('at18-board',h('strong',null,'置顶消息'),
            ...pinned.map(m=>h('div',{key:m.key,className:'at9-row'},h('button',{type:'button',className:'at9-link at9-fill at9-ell',
              onClick:()=>openPanel(sid,{message:m.key})},m.name+' · '+messageText(m).slice(0,80)),h(GroupMenu,{sid,data,item:m})))),
          home&&!data.groupDelegate&&box('at9-subtle','负责人委派未开启。可在智能体设置中启用「担任负责人时允许委派成员」。'),
          h('div',{'data-at88-tool':'calls',className:'at88-calls',
            hidden:!home&&active!=='calls','data-hidden':home&&!show('calls')&&!selected&&!options?.workflow&&!focusFlow&&!qaPlan,
            onClickCapture:e=>{if(home&&!e.target.closest('.at26-fold'))keep(v=>v.calls?v:{...v,calls:true})}},
            h(CallTree,{key:sid,sid,data,selected,select,nav,qa,qaPlan,focusFlow,focus:options?.workflow,open:callsOpen,
              toggleSection:()=>{toggleCalls();if(home)keep(v=>({...v,calls:!callsOpen}))}})))
        const groupTools=data.group&&data.canPost
        const workerAlerts=canManage&&data.group?data.projects.filter(p=>p.execution?.task!==null&&
          ['warning','danger'].includes(p.execution?.monitor?.level)&&!p.receipt?.nextRun&&
          !['stopped','replaced'].includes(p.receipt?.state)):[]
        const directory=directoryName(data)
        const subtitle=directory===data.name?routeLabel(data):directory+' · '+routeLabel(data)
        const extra=(icon,label,fn,cls='',disabled=false)=>h('button',{type:'button',className:'at9-link '+cls,
          onClick:()=>{if(!available)showFallbackTools(false);return fn()},disabled},glyph(icon),label)
        const inspectProgress=run=>{
          const index=flowIndex75(data),node=index.tasks.get(run),chain=index.chains.get(run)
          if(!chain&&!node){select(run);return}
          setSelected(null)
          showLink({...node,run,view:'node',anchor:chain?.key||index.runs.get(run)?.anchor,
            team:data.team,bindingId:data.bindingId,nonce:newMessageId()})
          revealCalls()
        }
        const openView=key=>{
          if(active==='overview'&&scroll.current)taskScroll.current=scroll.current.scrollTop
          if(key!=='calls')enableReturn(false)
          if(available)setView(key)
          if(available&&key==='tools')refresh(sid,true)
          if(key==='overview'){
            showOverview(true)
            if(!available&&scroll.current)scroll.current.scrollTop=0
          }else if(key==='calls')revealCalls()
          else if(key==='members')revealMembers()
          else if(key!=='home'&&key!=='tools'){
            // Each existing tool owns its editor, data loading and disclosure.
            const section=scroll.current?.querySelector('[data-at88-tool="'+key+'"]')
            const heading=section?.querySelector(':scope > section > button.at26-tool, :scope > section > button.at16-head')
            if(heading?.getAttribute('aria-expanded')==='false')heading.click()
            if(!available)heading?.scrollIntoView({block:'start'})
          }
        }
        const quickAction=(key,icon,label)=>h('button',{type:'button',className:key==='tools'?'at9-link at97-open-tools':'at9-link','data-action':key,
          'aria-pressed':key==='tools'?inTools:active===key,ref:key==='tools'?quickButton:null,
          onClick:()=>openView(key)},glyph(icon),label)
        const leaveCenter=target=>{
          showCenter(null)
          if(target==='team')return openRecord(sid,{settings:true})
          if(target==='browser')return openView('browser')
          const selector=target==='context'?'.at60-lean':target==='answer'?'.at55-answers button[aria-pressed=true]':'.at90-open'
          const control=scroll.current?.querySelector(selector)
          if(control&&!control.disabled)control.focus()
          else quickButton.current?.focus()
        }
        const quickTools=available&&h('nav',{className:'at88-quick','aria-label':'团队视图'},
          quickAction('home','panel','概览'),quickAction('overview','grid','全部任务'),
          quickAction('calls','branch','任务进度'),quickAction('files','folder','交付'),quickAction('tools','settings','工具'))
        // Legacy and standalone task panes have no tab bar. Expose only the
        // management actions and preferences already available for that pane.
        const toolsOpen=available?active==='tools':fallbackTools
        const section=(label,cls,...children)=>h('section',{'aria-label':label},
          h('h3',null,label),box(cls,...children))
        const directoryTools=toolsOpen&&h('div',{className:'at26-tools'},
          available&&section('常用工具','at88-tools',
            quickAction('members','team','固定成员'),quickAction('notes','book','知识库'),
            quickAction('repo','folder','代码仓库'),quickAction('resources','file','项目资源'),
            quickAction('browser','panel','测试与验收'),
            canManage&&quickAction('attention','clock','提醒与自动化'),
            hasUsage?quickAction('usage','chart','成员用量'):null,
            extra('branch','配置中心',()=>showCenter(centerKey),'at90-open')),
          !available&&groupTools&&extra('grid','全部团队任务',()=>openView('overview'),'at35-open'),
          window&&allowed&&extra('team','团队会话',()=>go('team'),'at10-team',busy),
          (groupTools||available)&&section('会话偏好','at97-preferences',
            groupTools&&data.workspaceId&&h(ReviewOption59,{key:data.workspaceId,data}),
            groupTools&&data.workspaceId&&h(ContextMode60,{key:'context-'+data.workspaceId,sid,data}),
            available&&h('details',{className:'at60-options'},h('summary',null,'固定到概览'),
              box('at60-pins',...Object.entries(shortcuts60).map(([k,label])=>h('label',{key:k},
                h('input',{type:'checkbox',checked:pref.pins.includes(k),onChange:e=>pref.change(e.target.checked?[...pref.pins,k]:pref.pins.filter(x=>x!==k))}),label)))),
            groupTools&&h(AnswerMode55,{key:sid,sid,data})))
        return h('aside',{className:'at9 at9-side at10-space notranslate',lang:'zh-CN',translate:'no','aria-label':'团队工作区',
          onKeyDown:e=>{
            if(toolsOpen&&e.key==='Escape'&&!e.defaultPrevented){
              e.preventDefault();e.stopPropagation()
              if(available)setView('home')
              else showFallbackTools(false)
              quickButton.current?.focus()
            }
          }},
          box('at9-sideTop',
            box('at9-row at26-headline',span('at26-emblem',h(Icon,{size:20})),
              box('at9-fill',h('h2',{className:'at9-ell',title:data.name},data.name),
                h('div',{className:'at9-subtle at9-ell',title:data.workspace},subtitle)),
              !available&&h('button',{type:'button',className:'at9-link at97-open-tools',ref:quickButton,
                'data-action':'tools','aria-expanded':fallbackTools,onClick:()=>showFallbackTools(!fallbackTools)},glyph('settings'),'工具'),
              hide&&h('button',{type:'button',title:'收起团队面板','aria-label':'收起团队面板',className:'at9-icon',onClick:hide},glyph('right'))),
            quickTools,
            window&&!data.sourceRetired&&t?.sourceSession&&extra('history','返回任务列表',()=>act(()=>navigate(t.sourceSession,{list:true})),'at10-back',busy),
            !available&&directoryTools),
          center&&center===centerKey&&h(SettingsCenter90,{key:center,sid,data,close:leaveCenter}),
          h('div',{className:'at9-scroll',ref:scroll,'data-at97-view':active},
            available&&directoryTools,
            inTools&&active!=='tools'&&h('button',{type:'button',className:'at9-link at97-back-tools',
              onClick:()=>openView('tools')},glyph('chev'),'全部工具'),
            active==='calls'&&returnList&&btn('‹ 返回任务列表',()=>openView('overview'),'at9-link at97-back-list'),
            overview&&groupTools&&h('div',{className:'at26-toolbox at97-overview',hidden:!overviewVisible},
              h(GroupOverview,{key:sid+data.bindingId,sid,data,active:overviewVisible,select:available?inspectProgress:select,initial:options?.taskList||options?.fromList,scroll,
                close:run=>{
                  if(!available||!run)showOverview(false)
                  if(available){
                    if(run)enableReturn(true)
                    openView(run?'calls':'home')
                    if(!run)taskScroll.current=0
                  }
                }})),
            home&&pref.temporary&&box('at9-subtle','概览固定项仅在本次打开面板期间有效。'),
            groupTools&&h(OverviewInbox60,{sid,data,last:context.last,hidden:!home}),
            canManage&&box('at26-toolbox at88-attention',
              tool('attention',h(AttentionCenter,{key:sid,native:true,
                workerAction:p=>deadlineAction(sid,data,p),workerAlerts,
                automation:data.group&&{session:sid,bindingId:data.bindingId,team:data.team,group:data.group,inspect:p=>openRun(sid,p)},
                sources:[{session:sid,bindingId:data.bindingId,unread:data.unread}],changed:()=>refresh(sid,true),open:res=>openResult(sid,data,res)}),workerAlerts.length>0)),
            board,
            data.group&&(active==='members'||home&&(show('members')||probe||probing||fullTeam))&&roster,
            groupTools&&box('at26-toolbox at88-modules',
              data.workspaceId&&tool('repo',h(RepositoryPanel,{key:sid+data.bindingId+'-repo',sid,data})),
              data.workspaceId&&tool('resources',h(WorkspaceResources,{key:sid+data.bindingId+'-resources',sid,data,onSaved:()=>changes.dispatchEvent(new CustomEvent('resources68',{detail:{workspaceId:data.workspaceId}}))})),
              data.workspaceId&&tool('browser',h(BrowserPanel,{key:sid+data.bindingId+'-browser',sid,data,setQa})),
              tool('files',h(DeliveryCenter,{key:'files-'+scope43(sid,data),sid,data,dedicated:active==='files'})),
              tool('notes',h(Knowledge,{key:sid+data.bindingId,sid,data,remember:options?.remember,summarize:options?.summarize,nav}),options?.remember||options?.summarize),
              tool('usage',h(Usage49,{key:'usage-'+sid+data.bindingId,data}))),
            issue&&box('at9-error',issue),
            data.denied&&box('at9-error',data.denied),
            window&&t&&h(WindowContent,{key:t.thread,sid,data,options,nav,busy,act,archive}),
            home&&!window&&(!data.group||tasks.length>0||options?.list)&&h('section',{className:'at26-tasks'},
              h('h3',{tabIndex:-1,ref:listTitle},glyph('panel'),data.group?'独立任务':'本会话的任务',span('at9-count',items.length)),
              !items.length&&box('at9-empty','暂无历史任务。需要分开处理时，请在 DSH 新建会话并选择团队。'),
              ...liveItems.map(card),
              doneItems.length>0&&h('button',{type:'button',className:'at9-link at26-secondary at26-completed',
                'aria-expanded':completed,onClick:()=>showDone(!completed)},glyph('down'),(completed?'收起已完成':'已完成')+' · '+doneItems.length),
              completed&&doneItems.map(card),
              history.length>0&&btn((showArchive?'收起':'已归档')+' · '+history.length,()=>expand(!showArchive),'at9-link at10-history'),
              showArchive&&history.map(card)),
            !data.group&&roster,
            !data.group&&quick.length>0&&h('h3',null,'本会话的点名与委派',span('at9-count',quick.length)),
            ...(data.group?[]:quickRows).map(p=>h('div',{key:p.run,className:'at9-task'+(selected===p.run?' selected':'')},
              h('button',{type:'button',className:'at9-taskTitle','aria-expanded':selected===p.run,onClick:()=>select(selected===p.run?null:p.run)},
                span('at9-row',span('at9-state '+p.status,statusName(p.status)),span('at9-subtle at9-ell at9-fill',threadKind(p)+' · '+p.name),glyph('chev')),
                span('at9-title',p.title)),
              selected===p.run&&h(TaskView,{key:p.run,sid,data,project:p}))),
            !data.group&&quick.length>5&&btn(all?'收起历史':'全部 '+quick.length+' 项',()=>more(!all),'at9-link')))
      }
      const moduleTypes67={frontend:'前端',backend:'后端',miniapp:'小程序',mobile:'移动端',database:'数据库',docs:'文档',test:'测试',mixed:'混合项目',library:'共享库',unknown:'其他'}
      const layerName67={...moduleTypes67,business:'业务逻辑',config:'配置',doc:'文档',code:'源码'}
      function ProjectIndex({project,invoke,busy,changed,lock,qa=false,onDirty}){
        const {modules,stats,changes,paths,directories,overrides,diagnostics,revision}=project
        const [draft,choose]=useState(paths),[folder,enter]=useState(''),[type,mark]=useState('frontend')
        const [query,edit]=useState(''),[match,locate]=useState(null),[graph,analyze]=useState(null)
        const [issue,warn]=useState(''),[pending,wait]=useState(''),[notice,tell]=useState('')
        const [filter,search]=useState(''),[limit,more]=useState(60)
        const disabled=busy||!!pending,dirty=JSON.stringify(draft)!==JSON.stringify(paths)
        useEffect(()=>{onDirty?.(dirty);return ()=>onDirty?.(false)},[dirty,onDirty])
        const run=async(op,params,receive)=>{
          if(disabled)return
          wait(op);lock(true);warn('');tell('')
          try{receive(await invoke(op,{...params,revision,confirmed:true}))}
          catch(e){warn(e.message)}
          finally{wait('');lock(false)}
        }
        const change=(path,type)=>run('classifyModule',{path,type},v=>{enter('');changed(v);tell('目录类型已更新')})
        const actions=()=>run('saveModules',{paths:draft},v=>{choose(v.paths);changed(v);tell('验收范围已保存')})
        const all=modules.filter(m=>!qa||m.kinds.code).map(m=>m.path),chosen=new Set(draft??all)
        const hits=modules.filter(m=>m.path.toLowerCase().includes(filter.toLowerCase()))
        const missing=(paths||[]).filter(p=>!all.includes(p))
        const info=(label,rows)=>rows?.length?h('details',null,h('summary',null,label+' · '+rows.length),
          box('at52-pick',...rows.map((x,i)=>h('div',{key:i},typeof x==='string'?x:x.name||x.from+' → '+x.to)))):null
        const inspect=file=>run('impact',{file,query},v=>analyze({...v,file}))
        const summary=(path)=>path==='.'?'项目根目录':path
        return h('article',{className:'at67-index','aria-label':'项目索引'},
          box('at9-row',h('strong',{className:'at9-fill'},'项目索引'),span(project.complete?'at-qa-good':'at9-error',project.complete?'已识别':'部分可用')),
          box('at67-metrics',...Object.entries({模块:modules.length,源码:stats.kinds.code,文档:stats.kinds.doc,测试:stats.kinds.test,数据库:stats.kinds.database,配置:stats.kinds.config})
            .map(([label,n])=>h('span',{key:label},label+' '+(n||0)))),
          box('at9-subtle','已索引 '+stats.files+' 份文件 · 复用 '+stats.reused+' 份 · 新增 '+changes.added+' / 修改 '+changes.modified+' / 删除 '+changes.deleted),
          stats.ignored>0&&h('details',null,h('summary',null,'已跳过 '+stats.ignored+' 个条目'),
            box('at9-subtle','依赖、构建产物等 '+stats.skipped.excluded+' 项 · 链接 '+stats.skipped.links+' 项 · 其他格式 '+stats.skipped.unsupported+' 项。跳过目录按一项计。')),
          project.issues>0&&h('details',null,h('summary',null,'扫描提示 · '+project.issues),
            box('at52-pick',...diagnostics.map((x,i)=>h('div',{key:i},(x.path||'根目录')+' · '+x.code))),
            project.issues>diagnostics.length&&box('at9-subtle','仅列出前 '+diagnostics.length+' 条提示')),
          !!missing.length&&box('at9-error','已保存的模块不存在，请重新保存范围或恢复全部模块。'),
          h('details',null,h('summary',null,qa?'验收源码 · '+(paths===null?'全部 '+all.length+' 个模块':paths.length+' / '+all.length+' 个模块'):'模块与目录 · '+all.length),
            box('at26-fields',qa&&box('at9-subtle','勾选要分析的代码模块。可在「项目资源」指定设计文档和原用例。'),
              modules.length>12&&h('input',{placeholder:'搜索模块',value:filter,onChange:e=>{search(e.target.value);more(60)}}),
              box('at52-list',...hits.slice(0,limit).map(m=>h('label',{className:'at67-module',key:m.path},
                qa&&m.kinds.code?h('input',{type:'checkbox',disabled,checked:chosen.has(m.path),onChange:e=>{
                  if(e.target.checked)chosen.add(m.path);else chosen.delete(m.path)
                  choose(all.filter(p=>chosen.has(p)));tell('')
                }}):span('at-qa-good','·'),
                h('span',null,summary(m.path),h('small',{className:'at9-subtle'},m.files+' 份文件'+(qa&&!m.kinds.code&&(m.kinds.doc||m.kinds.test)?' · 在项目资源中指定':'')+(m.git?' · Git':'')+(overrides.some(o=>o.path===m.path)?' · 手动标注':''))),
                span('at-qa-good',moduleTypes67[m.type]||m.type))),
                hits.length>limit&&btn('显示更多模块',()=>more(n=>n+60),'at9-link')),
              qa&&box('at9-links',btn('全部模块',()=>choose(null),'at9-link',disabled),btn('不选源码',()=>choose([]),'at9-link',disabled),
                btn('保存范围',actions,'at9-action',disabled||!dirty)),
              qa&&dirty&&box('at9-subtle','修改仅在保存范围后生效。'))),
          h('details',null,h('summary',null,'手动标注目录'),
            box('at26-fields',box('at9-subtle','按项目相对路径指定类型，保存后同一工作区复用。'),
              ...overrides.map(x=>h('div',{className:'at9-row',key:x.path},span('at9-fill',summary(x.path)+' · '+moduleTypes67[x.type]),btn('还原识别',()=>change(x.path,'auto'),'at9-link',disabled))),
              h('input',{value:folder,disabled,placeholder:'输入相对路径，如 服务端/src',onChange:e=>enter(e.target.value),'aria-label':'搜索项目目录'}),
              h('select',{value:folder,disabled,'aria-label':'选择模块目录',onChange:e=>enter(e.target.value)},
                h('option',{value:''},'选择目录或输入路径筛选'),
                ...[...new Set(['.',...directories])].filter(p=>p.toLowerCase().includes(folder.toLowerCase())).slice(0,100).map(p=>h('option',{key:p,value:p},summary(p)))),
              h('select',{value:type,disabled,'aria-label':'模块类型',onChange:e=>mark(e.target.value)},
                ...Object.entries(moduleTypes67).map(([id,label])=>h('option',{key:id,value:id},label))),
              btn('保存目录类型',()=>change(folder,type),'at9-action',disabled||!folder))),
          h('details',null,h('summary',null,'定位文件与分析影响'),
            box('at26-fields',box('at9-subtle','在本地搜索整个仓库。点文件后读取源码，分析引用关系与相关测试。'),
              box('at9-row',h('input',{value:query,placeholder:'业务词或文件名',disabled,onChange:e=>{edit(e.target.value);locate(null);analyze(null)}}),
                btn('定位文件',()=>run('locate',{query},v=>{locate(v);analyze(null)}),'at9-action',disabled||!query.trim())),
              match&&box('at9-subtle',match.total?'匹配 '+match.total+' 项 · 显示 '+match.matches.length+' 项':'没有匹配文件，请更换关键词'),
              match&&box('at52-pick',...match.matches.map(x=>h('div',{key:x.name,className:'at9-row'},
                span('at9-subtle',layerName67[x.layer]||x.layer),['code','database','test'].includes(x.kind)||/\.xml$/i.test(x.name)?
                  btn(x.name,()=>inspect(x.name),'at9-link',disabled):span('at9-fill',x.name)))),
              graph&&box('at26-fields',h('strong',null,graph.file),box('at9-subtle','静态分析 · '+graph.coverage.analyzed+' 份文件'+(graph.coverage.partial?' · 部分可用':'')),
                info('直接依赖',graph.dependencies),info('直接引用方',graph.dependents),info('影响范围',graph.affected),info('相关测试',graph.tests),
                !graph.affected.length&&!graph.dependencies.length&&!graph.tests.length&&box('at9-subtle','未发现可确认的引用或相关测试。')))),
          pending&&box('at9-subtle',pending==='impact'?'正在分析文件引用…':'正在更新索引…'),
          issue&&h('div',{role:'alert',className:'at9-error'},issue),notice&&box('at-qa-good',notice))
      }
      function RepositoryIndex({sid,data}){
        const [project,set]=useState(null),[issue,warn]=useState(''),[busy,lock]=useState(false)
        const call=(op,p)=>api('browserCheck',{session:sid,bindingId:data.bindingId,team:data.team,op,...p})
        const seq=useRef(0)
        useEffect(()=>{
          const reset=()=>{seq.current++;set(null);warn('');lock(false)}
          changes.addEventListener('repository56',reset)
          return ()=>{changes.removeEventListener('repository56',reset);seq.current++}
        },[])
        const scan=async refresh=>{
          const n=++seq.current
          lock(true);warn('')
          try{const v=await call('projectIndex',{refresh});if(seq.current===n)set(v)}
          catch(e){if(seq.current===n)warn(e.message)}
          finally{if(seq.current===n)lock(false)}
        }
        return box('at-qa at26-fields',box('at9-links',btn(project?'更新索引':'查看项目索引',()=>scan(false),'at9-link',busy),
          project&&btn('重建索引',()=>scan(true),'at9-link',busy)),
          !project&&busy&&box('at9-subtle','正在识别项目结构…'),issue&&box('at9-error',issue),
          project&&h(ProjectIndex,{key:project.revision,project,invoke:call,busy,lock,changed:set,qa:true}))
      }
      function RepositoryPanel({sid,data}){
        const [open,toggle]=useState(false),[source,show]=useState('')
        return h('section',{className:'at18-board','aria-label':'代码仓库'},
          toolHeading('folder','代码仓库',open,()=>toggle(v=>!v),'',span('at9-subtle',sourceTitle56[source]||'会话与工作区')),
          open&&h(RepositoryEditor,{target:{session:sid,bindingId:data.bindingId,team:data.team},onSource:show}),
          open&&h(RepositoryIndex,{key:sid+data.bindingId,sid,data}))
      }
      function WorkspaceResources({sid,data,onSaved}){
        const [open,toggle]=useState(false),[form,edit]=useState(null),[busy,wait]=useState(false)
        const [error,warn]=useState(''),[notice,tell]=useState(''),[dirty,mark]=useState(false)
        const [path,typePath]=useState(''),[folder,choose]=useState(''),[role,setRole]=useState('frontend')
        const [listing,display]=useState(null)
        const [files,list]=useState(null),[query,filter]=useState(''),[count,show]=useState(40)
        const sequence=useRef(0)
        const roles={frontend:'前端',backend:'后端',fullstack:'全栈',test:'测试用例'},environments={local:'本地',test:'测试',staging:'预发布'}
        const call=(op,params={})=>api('workspaceResources',{session:sid,bindingId:data.bindingId,team:data.team,op,...params})
        const run=async(op,params,receive)=>{
          const ticket=++sequence.current
          warn('');tell('');wait(true)
          try{
            const result=await call(op,params)
            if(ticket===sequence.current)receive(result)
          }catch(e){if(ticket===sequence.current)warn(e.message)}
          finally{if(ticket===sequence.current)wait(false)}
        }
        const apply=next=>{edit(next);list(null);choose('');typePath('');display(null);mark(false)}
        const reload=()=>run('catalog',{},apply)
        useEffect(()=>{
          apply(null);warn('');tell('');wait(false)
          if(open)reload()
          return ()=>{sequence.current++}
        },[sid,data.bindingId,data.team])
        const change=patch=>{edit({...form,...patch});mark(true);tell('')}
        const add=(id,extra={})=>{
          if(!id)return
          change({...extra,repos:form.repos.some(x=>x.id===id)?form.repos:[...form.repos,{id,role}]})
          choose('');list(null)
        }
        const browse=async directory=>{
          const ticket=++sequence.current
          warn('');wait(true)
          try{
            if(!directory&&ctx.uiWorkspace?.pickDirectory){
              try{
                const picked=await ctx.uiWorkspace.pickDirectory()
                if(picked&&ticket===sequence.current){typePath(picked);display(null)}
                return
              }catch{} // Web clients can still use the DSH directory listing.
            }
            const item=await ctx.uiWorkspace.listDirectory(directory||path.trim()||undefined)
            if(ticket===sequence.current){typePath(item.path);display(item)}
          }catch{if(ticket===sequence.current)warn('无法打开目录选择器，请粘贴完整路径。')}
          finally{if(ticket===sequence.current)wait(false)}
        }
        const register=()=>run('register',{path:path.trim(),locationVersion:form.locationVersion,confirmed:true},result=>{
          add(result.repo,{folders:result.folders,locationVersion:result.locationVersion})
          typePath('');display(null);tell('目录已登记。保存项目资源后按所选类型使用。')
        })
        const remove=id=>{
          const retain=x=>x.kind!=='file'||x.repo!==id
          change({repos:form.repos.filter(x=>x.id!==id),include:form.include.filter(retain),exclude:form.exclude.filter(retain)})
          list(null)
        }
        const save=()=>run('save',{confirmed:true,version:form.version,locationVersion:form.locationVersion,
          environments:form.environments.filter(x=>x.url.trim()),repos:form.repos,include:form.include,exclude:form.exclude},state=>{
          apply(state);tell('已保存到当前工作区。请重新生成测试用例。');onSaved?.(state)
        })
        const entries=[...(form?.deliveries||[]),...(form?.knowledge||[]),...(files?.files||[])]
        const key=x=>x.kind+':'+x.id
        const byKey=new Map(entries.map(x=>[key(x),x]))
        const pinned=new Map(['include','exclude'].flatMap(k=>(form?.[k]||[]).map(x=>[key(x),{k,item:x}])))
        const pick=(item,k)=>{
          const retain=x=>key(x)!==key(item)
          const next={include:form.include.filter(retain),exclude:form.exclude.filter(retain)}
          if(k)next[k].push(item)
          change(next)
        }
        const matching=rows=>rows.filter(x=>(x.name+' '+(x.category||'')+' '+(x.group||'')).toLowerCase().includes(query.trim().toLowerCase()))
        const renderList=(title,rows)=>{
          const found=matching(rows)
          return h('details',{},h('summary',{},title+' · '+found.length),
            !found.length&&span('at9-subtle',query?'没有匹配项':'暂无资料'),
            ...found.slice(0,count).map(row=>{
              const value=pinned.get(key(row)),changed=value&&value.item.version!==row.version
              const label=row.group==='交付中心'?row.category+' · 第 '+row.ordinal+' 版':row.group?row.group+' · 第 '+row.version+' 版':
                row.test?'用例':row.type==='code'?'源码':'文档'
              return h('label',{key:key(row),style:{display:'flex',alignItems:'center',gap:8,marginBlock:6}},
                h('span',{style:{flex:1,minWidth:0,overflowWrap:'anywhere'}},row.name,h('br'),span('at9-subtle',label+(changed?' · 已更新':''))),
                row.supported===false?span('at9-subtle','仅展示'):h('select',{'aria-label':'使用方式 · '+row.name,disabled:busy,
                  style:{width:'auto',maxWidth:'44%'},value:changed?'changed':value?.k||'',onChange:e=>pick(row,e.target.value)},
                  changed&&h('option',{value:'changed',disabled:true},'版本变化'),
                  h('option',{value:''},row.kind==='knowledge'?'不引用':'默认'),
                  row.type!=='code'&&h('option',{value:'include'},'指定引用'),h('option',{value:'exclude'},'排除')))
            }),
            found.length>count&&btn('显示更多',()=>show(n=>n+40),'at9-link',busy))
        }
        const folderRow=(id,type)=>{
          const item=form.folders.find(x=>x.id===id),primary=id===form.repo
          // Keep pins and exclusions when correcting a code role. A tests-only
          // folder still requires an explicit removal before it can supply code.
          const editable=item&&type&&type!=='test'
          return h('div',{key:id,style:{marginBlock:8}},
            h('div',{style:{overflowWrap:'anywhere'}},(primary?'主仓 · ':'')+(editable?'':(roles[type]||'默认')+' · ')+(item?.path||'目录已失效')),
            editable&&h('select',{'aria-label':'修改目录用途 · '+item.name,value:type,disabled:busy,
              style:{width:'auto',marginRight:8},onChange:e=>{
                change({repos:form.repos.map(x=>x.id===id?{...x,role:e.target.value}:x)})
                list(null)
              }},...Object.entries(roles).filter(([role])=>role!=='test').map(([role,label])=>h('option',{key:role,value:role},label))),
            item&&btn('选择文件',()=>run('files',{repo:id,role:type||''},result=>{list({...result,repo:id,name:item.name});show(40)}),'at9-link',busy),
            type&&btn('取消绑定',()=>remove(id),'at9-link',busy))
        }
        return h('section',{className:'at18-board','aria-label':'项目资源'},
          toolHeading('folder','项目资源',open,()=>{if(!open&&!form)reload();toggle(!open)},'',
            span('at9-subtle',dirty?'未保存':form?form.repos.length+' 个绑定 · '+form.include.length+' 份指定资料':'仓库、资料与环境')),
          open&&box('at-qa at26-fields',
            box('at9-actions',btn(dirty?'放弃更改并刷新':'刷新',reload,'at9-link',busy)),
            error&&box('at9-error',error),busy&&span('at9-subtle','正在处理…'),
            form&&box('at-qa at26-fields',
              span('at9-subtle','主仓沿用当前会话设置。额外仓库按工作区共享。前后端在同一目录时选「全栈」，按模块识别。测试用例仓只读分析，不运行仓内脚本。'),
              h('article',{className:'at53-location'},
                h('strong',{},'代码与用例仓库'),
                !form.repos.some(x=>x.id===form.repo)&&folderRow(form.repo),
                ...form.repos.map(x=>folderRow(x.id,x.role)),
                h('label',{className:'at-qa-field'},'目录用途',h('select',{value:role,disabled:busy,onChange:e=>setRole(e.target.value)},
                  ...Object.entries(roles).map(([id,name])=>h('option',{key:id,value:id},name)))),
                h('label',{className:'at-qa-field'},'已有目录',h('select',{value:folder,disabled:busy,onChange:e=>choose(e.target.value)},
                  h('option',{value:''},'选择已登记目录'),...form.folders.filter(x=>!form.repos.some(y=>x.id===y.id)).map(x=>
                    h('option',{key:x.id,value:x.id},x.name+' · '+x.path)))),
                btn('加入仓库',()=>add(folder),'at9-link',busy||!folder),
                h('label',{className:'at-qa-field'},'其他本地目录',h('input',{value:path,disabled:busy,placeholder:'粘贴 DSH 所在电脑的完整目录路径',onChange:e=>{typePath(e.target.value);display(null)}})),
                listing&&box('at52-pick',
                  listing.crumbs.length>1&&btn('上一级',()=>browse(listing.crumbs.at(-2).path),'at9-link',busy),
                  ...listing.entries.map(w=>h('button',{key:w.path,type:'button',className:'at9-link at9-row',disabled:busy,onClick:()=>browse(w.path)},glyph('folder'),w.name)),
                  listing.truncated&&box('at9-subtle','更多目录可直接输入完整路径。')),
                box('at9-links',(ctx.uiWorkspace?.pickDirectory||ctx.uiWorkspace?.listDirectory)&&btn('选择目录',()=>browse(),'at9-link',busy),
                  btn('登记并加入',register,'at9-action',busy||!path.trim()))),
              h('details',{},h('summary',{},'环境网址 · '+form.environments.filter(x=>x.url).length),
                span('at9-subtle','保存网址供验收选择。执行前仍需确认测试环境。'),
                ...Object.entries(environments).map(([id,name])=>h('label',{className:'at-qa-field',key:id},name,
                  h('input',{type:'url',value:form.environments.find(x=>x.id===id)?.url||'',disabled:busy,
                    placeholder:'例如 http://localhost:4179/',onChange:e=>change({environments:[...form.environments.filter(x=>x.id!==id),{id,url:e.target.value}]})})))),
              h('article',{className:'at53-location'},
                h('strong',{},'资料范围'),
                span('at9-subtle','生成用例时会向所选模型发送已启用的源码节选、指定资料和用例仓节选。用例仓未指定文件时自动纳入全部可读用例。知识仅按指定引用，交付文件沿用会话权限。排除项不参与分析。'),
                h('input',{type:'search',value:query,'aria-label':'查找项目资料',placeholder:'查找文件、分类或知识',onChange:e=>{filter(e.target.value);show(40)}}),
                form.warning&&span('at9-subtle',form.warning),
                files&&!files.complete&&span('at9-subtle','该目录部分文件不可读，请检查项目索引。'),
                files&&renderList('仓库文件 · '+files.name,files.files),
                renderList('交付中心',form.deliveries),renderList('知识库',form.knowledge),
                h('details',{},h('summary',{},'指定 '+form.include.length+' · 排除 '+form.exclude.length),
                  ...Array.from(pinned.values()).map(({k,item})=>{
                    const current=byKey.get(key(item))
                    return h('div',{key:key(item),style:{overflowWrap:'anywhere'}},k==='include'?'指定 · ':'排除 · ',
                      current?.name||item.name||'当前不可用',item.ordinal?' · 第 '+item.ordinal+' 版':'',
                      current&&current.version!==item.version?' · 版本已变化':'',btn('移除',()=>pick(item,''),'at9-link',busy))
                  }))),
              notice&&span('at9-subtle',notice),btn('保存项目资源',save,'at9-primary',busy||!dirty))))
      }
      // Measured input size is separate from usage reported by the model provider.
      function referenceSummary85(info){
        if(!info)return
        const {beforeChars,afterChars,savedChars,duplicates,cacheHits,cacheMisses,lean}=info
        if(![beforeChars,afterChars,savedChars,duplicates,cacheHits,cacheMisses].every(n=>Number.isSafeInteger(n)&&n>=0)||
          !beforeChars||beforeChars-afterChars!==savedChars)return
        const label=savedChars?'本次资料减少 '+savedChars+' 字符':'本次资料 '+afterChars+' 字符'
        const detail=[
          lean?'精简模式':'',
          savedChars?beforeChars+' → '+afterChars+' 字符':'',
          duplicates?'合并 '+duplicates+' 处重复摘录':'',
          cacheHits+cacheMisses?'检索缓存命中 '+cacheHits+' / '+(cacheHits+cacheMisses):''
        ].filter(Boolean).join(' · ')
        if(detail)return {label,detail}
      }
      QaHandbookControl=QaFile
      const scope72=(sid,data)=>({session:sid,bindingId:data.bindingId,team:data.team})
      function ProjectReferences({sid,data,run,anchor}){
        const [state,set]=useState(null),[detail,read]=useState(null),[error,warn]=useState('')
        const [refresh,reload]=useState(0),seq=useRef(0),rows=useRef(new Map())
        const [loading,wait]=useState(false)
        const query={...scope72(sid,data),run,anchor}
        const access=!!(data.workspaceId&&data.canPost&&!data.denied&&!data.pending&&data.active!==false&&!data.archived)
        const scope=JSON.stringify([sid,data.workspaceId,data.team,data.bindingId,run,anchor])
        const status=run?data.projects?.find(p=>p.run===run)?.status:data.group?.length
        useEffect(()=>{
          const request=++seq.current
          warn('');read(null)
          if(!access){set(null);return}
          wait(true)
          Promise.allSettled([api('projectReferences',query),api('acceptanceLibrary',query)])
            .then(([v,reports])=>{
              if(request!==seq.current)return
              const items=v.value?.items||[]
              set({scope,items,graph:referenceGraph94(v.value?.graph,items),optimization:v.value?.optimization,reports:reports.value?.items||[]})
              wait(false)
              if(refresh&&(v.reason||reports.reason))warn((v.reason||reports.reason).message)
            })
          return ()=>{seq.current++}
        },[scope,access,status,refresh])
        const preview=async item=>{
          const request=++seq.current
          warn('');read(null)
          try{
            const {detail}=await api('projectReferences',{...query,id:item.id})
            if(seq.current!==request)return
            if(detail?.id!==item.id||detail.status!=='current'||detail.version!==item.version||!detail.read||detail.preview===false){
              reload(i=>i+1)
              return
            }
            read(detail)
          }catch(e){
            if(seq.current!==request)return
            set(s=>({...s,graph:null}))
            warn(e.message)
          }
        }
        const jump=id=>{
          const row=rows.current.get(id)
          row?.focus({preventScroll:true})
          row?.scrollIntoView({block:'center'})
        }
        if(!access||state&&state.scope!==scope)return null
        const items=state?.items||[],reports=state?.reports||[]
        const metrics=items.some(v=>v.status==='current')&&referenceSummary85(state?.optimization)
        const kinds={code:'代码',test:'用例',document:'文档',knowledge:'知识',delivery:'交付'}
        const label=v=>v.status==='unavailable'?'已失效':v.status==='changed'?'版本变化':v.read?'已读取':'已定位'
        if(!items.length&&!reports.length&&!error)return null
        return h('details',{className:'at72-references',onToggle:e=>{if(e.target===e.currentTarget&&e.currentTarget.open)reload(i=>i+1)}},
          h('summary',null,(run?'分工':'负责人')+'资料 · 已读 '+items.filter(v=>v.read).length+' / '+items.length+
            (reports.length?' · 验收 '+reports.length+' 次':'')),
          error&&box('at9-error',error),
          metrics&&h('div',{className:'at85-stats'},h('strong',null,metrics.label),
            box('at9-subtle',metrics.detail)),
          state?.graph&&h(ProjectGraph94,{key:scope,model:state.graph,loading,jump,refresh:()=>reload(i=>i+1)}),
          ...items.map(v=>h('div',{key:v.id,className:'at72-reference','data-id':v.id,tabIndex:-1,
            ref:node=>{if(node)rows.current.set(v.id,node);else rows.current.delete(v.id)}},
            box('at9-row',span('at9-fill',kinds[v.kind]||v.kind,' · ',v.name),span(v.status==='current'?'at9-subtle':'at9-error',label(v))),
            box('at9-subtle',[v.actor,v.source,v.version,v.reason].filter(Boolean).join(' · ')),
            v.read&&v.status==='current'&&(v.preview===false?span('at9-subtle','仅记录来源，未保存摘录'):
              btn(detail?.id===v.id?'收起摘录':'查看摘录',()=>detail?.id===v.id?read(null):preview(v),'at9-link',loading)),
            detail?.id===v.id&&v.status==='current'&&v.read&&h('pre',null,detail.text||'资料状态已变化，请刷新并核对原件。'))),
          ...reports.map(v=>h(QaTrace,{key:v.id,sid,data,row:v})),
          btn('刷新引用',()=>reload(i=>i+1),'at9-link'))
      }
      // Both endpoints must still belong to the current, visible reference list.
      // A title match is a clue only, never an incoming or outgoing dependency.
      function referenceGraph94(graph,items){
        if(!Array.isArray(graph?.nodes)||!Array.isArray(graph.edges))return null
        const layers={frontend:'前端',backend:'后端',business:'业务',database:'数据库',test:'测试',doc:'文档',
          config:'配置',code:'代码',knowledge:'知识',delivery:'交付'}
        const kinds={import:'导入',package:'包引用',type:'类型引用',mapper:'映射',implementation:'实现类',http:'HTTP 接口',sql:'SQL 表',topic:'名称相似'}
        const current=new Map(items.filter(v=>v.status==='current').map(v=>[v.id,v]))
        const nodes=new Map()
        for(const {id,layer,version} of graph.nodes){
          const item=current.get(id)
          if(!item||item.version!==version)continue
          nodes.set(id,{item,layer:Object.hasOwn(layers,layer)?layers[layer]:'资料',up:[],down:[],topics:[]})
        }
        let count=0,topics=0
        for(const edge of graph.edges){
          const {from,to,kind}=edge,a=nodes.get(from),b=nodes.get(to)
          if(!a||!b||a===b||!Object.hasOwn(kinds,kind))continue
          if(kind==='topic'){
            a.topics.push({id:to,edge})
            b.topics.push({id:from,edge})
            topics++
          }else{
            a.down.push({id:to,edge})
            b.up.push({id:from,edge})
            count++
          }
        }
        // Start with a connected node, preferring static links over title clues.
        let first,degree=-1
        for(const node of nodes.values()){
          const links=node.up.length+node.down.length
          const score=links||Number(node.topics.length>0)*0.5
          if(score>degree){first=node;degree=score}
        }
        const omitted=nodes.size!==graph.nodes.length||items.length!==current.size||count+topics!==graph.edges.length
        const gaps=Array.isArray(graph.gaps)?graph.gaps.filter(s=>typeof s==='string'):[]
        if(omitted)gaps.push('已隐藏版本变化、不可用或无法核对的资料及关联。')
        return {nodes,kinds,first,count,topics,gaps,partial:graph.partial||omitted}
      }
      function ProjectGraph94({model,loading,jump,refresh}){
        const [open,expand]=useState(false),[chosen,choose]=useState(''),[page,go]=useState(0)
        const focus=useRef(null)
        const {nodes,kinds,first,count,topics,gaps,partial}=model
        const selected=nodes.get(chosen)||first
        const select=id=>{choose(id);go(0)}
        const heading='项目依赖关系图 · '+nodes.size+' 个节点 · '+count+' 条依赖'+
          (topics?' · '+topics+' 条名称线索':'')+(partial?' · 部分可见':'')
        const view=()=>{
          if(loading)return box('at9-subtle','正在核对资料版本…')
          const note=box('at9-subtle at94-gaps',gaps.join(' '),btn('刷新关系图',refresh,'at9-link'))
          if(!selected)return box('at94-body','暂无可用节点。',note)
          const {item,layer,up,down,topics:related}=selected
          const links=[...up,...down,...related],size=5,pages=Math.ceil(links.length/size)
          const index=Math.max(0,Math.min(page,pages-1))
          const show=({id,edge},i)=>{
            const neighbor=nodes.get(id),topic=edge.kind==='topic',incoming=edge.to===item.id
            const direction=topic?'名称线索':incoming?'上游':'下游'
            const level=topic?'low':edge.confidence
            const confidence=level==='high'?'高':level==='medium'?'中':level==='low'?'低':'未知'
            return h('div',{key:i,className:'at94-edge','data-kind':edge.kind,'data-confidence':level},
              h('svg',{className:'at94-wire',viewBox:'0 0 30 16','aria-hidden':true},
                h('path',{d:'M0 8 H29',strokeDasharray:topic?'3 3':undefined}),
                !topic&&h('path',{d:incoming?'M7 3 L1 8 L7 13':'M23 3 L29 8 L23 13'})),
              h('button',{type:'button',className:'at94-node','data-id':id,title:'查看此节点的关联',
                onClick:()=>{select(id);focus.current?.focus()}},
                span('at94-name',h('b',null,direction+' · '+neighbor.layer),neighbor.item.name),
                span('at94-proof',span('',kinds[edge.kind]+' · 置信度'+confidence+(level!=='high'?' · 待核实':'')),
                  span('at94-evidence',edge.evidence||'缺少证据，请核对原件'))))
          }
          return box('at94-body',
            h('select',{className:'at94-picker','aria-label':'选择资料节点',value:item.id,onChange:e=>select(e.target.value)},
              ...Array.from(nodes,([id,n])=>h('option',{key:id,value:id},[n.layer,n.item.name,n.item.source,n.item.version].filter(Boolean).join(' · ')))),
            box('at9-subtle','箭头指向静态推断的依赖，点击相邻节点继续查看。'+(topics?' 虚线仅表示名称相似。':'')),
            h('div',{className:'at94-focus','data-id':item.id,tabIndex:-1,ref:focus,'aria-live':'polite'},
              box('at9-row',h('strong',{className:'at9-fill'},layer+' · '+item.name),
                btn('跳转资料',()=>jump(item.id),'at9-link at94-jump')),
              box('at9-subtle',[item.source,item.version,item.read?'已读取':'已定位'].filter(Boolean).join(' · ')),
              span('at94-count','上游 '+up.length+' · 下游 '+down.length+(related.length?' · 名称线索 '+related.length:''))),
            links.length?box('at94-branches',...links.slice(index*size,index*size+size).map(show)):
              box('at9-subtle','当前资料暂无可见关联。'),
            pages>1&&box('at9-row at94-pages',btn('上一页',()=>go(index-1),'at9-link',!index),
              (index+1)+' / '+pages,btn('下一页',()=>go(index+1),'at9-link',index===pages-1)),
            note)
        }
        return h('details',{className:'at94-graph',onToggle:e=>expand(e.currentTarget.open)},
          h('summary',null,loading?'项目依赖关系图 · 核对中':heading),open&&view())
      }
      function QaTrace({sid,data,row,resume}){
        const [open,expand]=useState(false),[trace,show]=useState(null),[error,warn]=useState('')
        const [chosen,select]=useState(''),[picture,display]=useState(''),[root,choose]=useState(null)
        const seq=useRef(0)
        const call=(op,p)=>api('browserCheck',{...scope72(sid,data),id:row.id,op,...p})
        useEffect(()=>{
          if(!open)return
          let dead=false,timer
          const refresh=async()=>{
            try{
              const next=await call('trace')
              if(dead)return
              show(next);warn('')
              if(next.open&&next.status!=='已中断')timer=setTimeout(refresh,2300)
            }catch(e){if(!dead)warn(e.message)}
          }
          refresh()
          return ()=>{dead=true;clearTimeout(timer);seq.current++}
        },[row.id,open,row.open])
        const key=s=>s.round+'-'+s.index
        const steps=trace?.steps||[]
        const step=steps.find(s=>key(s)===chosen)||steps.findLast(s=>!s.ok)||steps.at(-1)
        useEffect(()=>{seq.current++;display('')},[step?.round,step?.index,open])
        const view=async()=>{
          const request=++seq.current
          try{
            const result=await call('evidence',{round:step.round,index:step.index})
            if(seq.current===request)display('data:image/jpeg;base64,'+result.image)
          }catch(e){if(seq.current===request)warn(e.message)}
        }
        const summary=open&&trace||row
        const reason=summary.diagnosis
        const amount=summary.total?' · '+summary.completed+' / '+summary.total+' 步':''
        const stamp=summary.started?new Date(summary.started).toLocaleString():''
        const rounds=[...new Set(steps.map(s=>s.round))]
        return h('div',{className:'at72-trace'},
          h('button',{type:'button',className:'at72-heading','aria-expanded':open,onClick:()=>{expand(!open);choose(null)}},
            glyph('panel'),span('at9-fill','验收流程 · '+(summary.open&&summary.status!=='已中断'?summary.stage:summary.status)+amount),glyph(open?'down':'chev')),
          open&&box('at26-fields at72-content',
            box('at9-subtle',[stamp,summary.reason,summary.sourceId?'续跑自 '+summary.sourceId.slice(0,8):'',summary.id.slice(0,8)].filter(Boolean).join(' · ')),
            summary.total>0&&h('progress',{value:summary.completed||0,max:summary.total,'aria-label':'验收执行进度'}),
            reason?.label&&box(reason.repairable?'at9-error':'at9-plain',reason.label,reason.hint&&box('at9-subtle',reason.hint)),
            error&&box('at9-error',error),
            !trace&&!error&&box('at9-subtle','正在加载执行记录…'),
            trace&&h('details',null,h('summary',null,'执行阶段 · '+trace.stages.length),
              ...trace.stages.map((s,i)=>h('div',{key:i,className:'at72-timeline'},
                new Date(s.time).toLocaleTimeString()+' · '+s.stage,s.note&&box('at9-subtle',s.note)))),
            ...rounds.map(round=>h('section',{key:round},
              h('strong',null,'第 '+round+' 轮'),
              h('div',{className:'at72-flow','aria-label':'验收步骤'},
                ...steps.filter(s=>s.round===round).map(s=>h('button',{type:'button',key:key(s),
                  'aria-pressed':step===s,'data-ok':!!s.ok,onClick:()=>select(key(s)),title:s.root||s.label},
                  span('',(s.ok?'✓ ':'× ')+(s.index+1)+' · '+(s.layer||'环境')),s.label||s.key))))),
            step&&box('at72-step',h('strong',null,'第 '+step.round+' 轮 · '+(step.index+1)+' · '+(step.label||step.key)),
              step.error&&box('at9-error',step.error),
              ...[['接口请求与响应',step.requests],['控件操作',step.actions],['页面状态',step.state]].map(([name,v])=>
                v&&(!Array.isArray(v)||v.length>0)&&h('details',{key:key(step)+name},h('summary',null,name),h('pre',null,JSON.stringify(v,null,2)))),
              step.screenshot&&btn(picture?'收起截图':'查看截图',()=>picture?display(''):view(),'at9-link'),
              picture&&h('img',{alt:'当前步骤截图',src:picture})),
            resume&&trace?.resumable&&box('at26-fields',
              h('strong',null,'续跑未完成的模块'),
              h('select',{'aria-label':'续跑范围',value:root||'',onChange:e=>choose(e.target.value)},
                h('option',{value:''},'全部未完成模块'),...trace.retryRoots.map(v=>h('option',{key:v,value:v},v))),
              box('at9-subtle','将按原授权重新执行所选模块及必要前置步骤，使用新测试数据。保留原报告。'),
              root===null?btn('核对续跑范围',()=>choose(''),'at9-link'):
                btn('确认续跑 '+(root||trace.retryRoots.join('、')),async()=>{
                  choose(null)
                  try{await resume({confirmed:true,id:row.id,root})}catch(e){warn(e.message)}
                },'at9-primary'))))
      }
      function QaDeliveries({sid,data,hidden,sidebar=false,formal=false}){
        const display=display43(sid,data)
        const view=sidebar&&display?(display.qaHistory??={}):display
        const [state,set]=useState(null),[error,warn]=useState(''),[page,go]=useState(view?.qaPage||0),[revision,reload]=useState(0)
        const [expanded,expand]=useState(!!view?.qaReports)
        onLayout(()=>{if(view){view.qaPage=page;view.qaReports=expanded}},[view,page,expanded])
        useEffect(()=>{
          const refresh=e=>{if(e.detail?.sid===sid)reload(n=>n+1)}
          changes.addEventListener('delivery72',refresh)
          return ()=>changes.removeEventListener('delivery72',refresh)
        },[sid])
        const active=!sidebar||expanded
        useEffect(()=>{
          if(!active)return
          let dead=false
          api('acceptanceLibrary',{...scope72(sid,data),page}).then(v=>{if(!dead){set(v);warn('')}}).catch(e=>{if(!dead)warn(e.message)})
          return ()=>{dead=true}
        },[sid,data.bindingId,page,revision,active,data.qaProgress?.phase,data.qaProgress?.trace?.open])
        if(!sidebar&&!state?.items?.length&&!page)return null
        return h('details',{className:'at72-library',hidden,open:expanded,onToggle:e=>expand(e.currentTarget.open)},
          sidebar?h('summary',null,span('at9-fill','历史报告 · 当前会话'),glyph('chev','at26-caret')):h('summary',null,'验收报告 · 当前会话'),
          sidebar&&!error&&!state?.items?.length&&box('at9-subtle',state?'本页暂无验收记录。':'正在加载历史报告…'),
          error&&box('at9-error',error),
          ...(active&&state?.items||[]).map(row=>h('div',{className:'at72-reference',key:row.id},
            box('at9-subtle',new Date(row.started).toLocaleString()+' · '+(row.documentOnly?row.name+' · '+row.count+' 条用例 · 未执行':row.rounds+' 轮 · '+(row.mode==='paired'?'已配对':'隔离'))),
            !row.documentOnly&&h(QaTrace,{sid,data,row,resume:sidebar?null:async params=>{
              const state=await api('browserCheck',{...scope72(sid,data),op:'status'})
              await api('browserCheck',{...scope72(sid,data),...params,op:'resume',version:state.version})
              refresh(sid,true)
            }}),
            box('at76-files',...(row.documentOnly?['cases.md','design.md']:Object.keys(qaDocuments).filter(doc=>qaReport(doc)&&(!formal||doc!=='evidence.json'))).map(doc=>
              h(QaFile,{key:doc,sid,data,doc,id:row.id}))))),
          box('at9-links',!!page&&btn('上一页',()=>go(page-1),'at9-link'),state?.more&&btn('下一页',()=>go(page+1),'at9-link')))
      }
      function QaKnowledge({sid,data}){
        const [open,toggle]=useState(false),[items,set]=useState(null),[error,warn]=useState('')
        useEffect(()=>{
          if(!open)return
          let dead=false
          set(null);warn('')
          api('acceptanceSettings',{...scope72(sid,data),op:'notes'}).then(v=>{
            if(!dead)set(v.items)
          }).catch(e=>{if(!dead)warn(e.message)})
          return ()=>{dead=true}
        },[sid,data.bindingId,open])
        return h('details',{className:'at72-library',open,onToggle:e=>toggle(e.currentTarget.open)},
          h('summary',null,span('at9-fill','测试经验与控件映射'),glyph('chev','at26-caret')),
          open&&box('at26-fields',error?box('at9-error',error):box('at9-subtle',!items?'正在读取工作区知识库…':
            items.length?'工作区知识库 · '+items.length+' 条近期记录':'工作区知识库暂无验收记录。'),
            ...(items||[]).map(x=>h('details',{key:x.id,className:'at72-step'},
              h('summary',null,x.title||'验收复盘'),h('pre',null,x.text)))))
      }
      function QaPreferences({value,disabled,save}){
        const flip=(key,title)=>h('label',null,title,h('input',{type:'checkbox',role:'switch','aria-label':title,checked:value[key],disabled,
          onChange:e=>save({[key]:e.target.checked})}))
        const choose=(key,title,options)=>h('label',null,title,h('select',{value:value[key],disabled,'aria-label':title,
          onChange:e=>save({[key]:key==='maxRetests'?Number(e.target.value):e.target.value})},
          ...options.map(([id,label])=>h('option',{key:id,value:id},label))))
        return box('at75-route at77-prefs',
          box('at9-row',h('strong',{className:'at9-fill'},'验收设置'),span('at9-subtle','本工作区 · 自动保存')),
          flip('reviewDocuments','前置文档人工审核'),flip('reviewCases','测试用例人工审核'),
          flip('autoPlan','自动生成多步计划'),flip('autoRepair','测试失败自动委派修复'),
          value.autoRepair&&box('at9-subtle','仅限启动时明确指定并确认的原开发分工。'),
          value.autoRepair&&choose('maxRetests','最多自动复测',[[1,'1 次'],[2,'2 次']]),
          flip('autoLearn','自动沉淀测试经验'),
          h('details',null,h('summary',null,'测试权限 · ',value.allowCreate&&value.allowDelete?'仅本轮数据':'只读'),
            choose('mode','浏览器与登录态',[['isolated','隔离 Chrome / Edge'],['paired','允许复用配对 Chrome 登录态']]),
            box('at9-subtle',value.mode==='paired'?'请先在已配对 Chrome 登录测试账号，并在扩展内授权目标站点。无需向智能体提供密码。':'隔离浏览器不读取日常 Chrome 的登录信息。'),
            flip('allowServices','允许启动已确认的本地服务'),
            flip('allowCreate','新增本轮测试数据'),flip('allowEdit','修改本轮测试数据'),flip('allowDelete','删除并清理本轮测试数据'),
            box('at9-subtle','仅处理本轮创建并核实归属的记录。关闭新增或删除时只读，避免留下测试数据。'),
            flip('allowReports','写入报告和用例文件'),value.allowReports&&flip('allowScreenshots','关键步骤和失败时截图'),
            flip('allowEvidence','保存脱敏的接口入参与出参'),
            box('at9-subtle',value.allowReports?'文件写入插件验收目录，不授予任意路径写入。':'只在插件数据库保留文本报告和用例，不截图。'),
            box('at9-subtle','验收按用例、模块及复测轮数动态延时，保留团队与成员的无进展和总时限。收紧权限后，旧授权需重新确认。')),
          box('at9-subtle',value.reviewCases?'下次发起时生效，当前任务不受影响。':'下次确认授权后将直接执行，无需再次审核用例。'))
      }
      function BrowserPanel({sid,data,setQa}){
        const view=display43(sid,data)
        const [open,toggle]=useState(!!view?.qaOpen),[info,set]=useState(null),[busy,lock]=useState(false)
        const [details,expand]=useState(false),[checkIssue,failCheck]=useState('')
        onLayout(()=>{if(view)view.qaOpen=open},[view,open])
        const [error,warn]=useState(''),[note,tell]=useState(''),[rev,reload]=useState(0)
        const seq=useRef(0),sending=useRef(false)
        const call=(op,params)=>api('browserCheck',{...scope72(sid,data),op,...params})
        const refreshChecks=()=>reload(v=>v+1)
        useEffect(()=>{
          const update=e=>{if(e.detail?.workspaceId===data.workspaceId)refreshChecks()}
          changes.addEventListener('repository56',update)
          changes.addEventListener('resources68',update)
          return ()=>{changes.removeEventListener('repository56',update);changes.removeEventListener('resources68',update)}
        },[data.workspaceId])
        useEffect(()=>{
          let dead=false,timer
          const load=async()=>{
            const n=++seq.current
            let active=false
            try{
              const value=await call(open?'readiness':'status')
              if(dead||seq.current!==n)return
              active=!!value.running
              if(open){set(value);failCheck('')}
              const row=value.progress||value.history?.[0]
              setQa({sid,binding:data.bindingId,row})
              if(row&&!row.open&&row.id!==last.current){
                last.current=row.id
                changes.dispatchEvent(new CustomEvent('delivery72',{detail:{sid,id:row.id}}))
              }
            }catch(e){if(!dead&&n===seq.current&&open){failCheck(e.message);set(null)}}
            finally{if(!dead)timer=setTimeout(load,active?2600:open?5500:16000)}
          }
          if(!busy)load()
          return ()=>{dead=true;clearTimeout(timer)}
        },[open,rev,busy,data.qaDraft?.id,data.qaDiscovery?.id,data.qaProgress?.phase])
        const last=useRef(null)
        const act=async(op,params={})=>{
          if(sending.current||!info)return
          sending.current=true;lock(true);warn('');tell('');seq.current++
          try{
            if(op==='settings'){
              const settings=await api('acceptanceSettings',{...scope72(sid,data),op:'save',version:info.settings.version,patch:params})
              set(v=>v&&{...v,settings})
              tell('已保存至当前工作区')
            }else{
              await call(op,{version:info.version,...params})
              refresh(sid,true)
            }
          }catch(e){warn(e.message)}
          finally{sending.current=false;lock(false);refreshChecks()}
        }
        const reviewing=!!data.qaDraft&&!data.qaDraft.failed&&!info?.running,choosing=!!(data.qaDiscovery||info?.choosing)
        const current=data.qaProgress
        const task=choosing?'主会话待确认':info?.running?(info.progress?.stage||'验收执行中'):
          reviewing?(current?.label||'用例待审核'):current?.active||current?.label==='分工待审批'?current.label:''
        const rows=(info?.items||[]).filter(i=>!task||i.name!=='任务冲突').sort((a,b)=>Number(b.level==='block')-Number(a.level==='block'))
        const block=rows.filter(i=>i.level==='block').length
        const label=task||(!open?'配置与报告':block?block+' 项需处理':info?'检测完成':checkIssue?'检测失败':'正在检测')
        return h('section',{className:'at18-board at26-fields','aria-label':'测试与验收'},
          toolHeading('panel','测试与验收',open,()=>{if(!open){set(null);warn('');tell('');failCheck('')}toggle(!open)},'',span('at9-subtle',label)),
          open&&box('at26-fields at-qa',
            task?box('at75-guide',box('at9-row',h('strong',{className:'at9-fill'},'当前验收任务'),task),
              reviewing&&data.qaDraft.percent<100&&h('progress',{'aria-label':'用例进度',max:100,value:data.qaDraft.percent}),
              choosing?'请在主会话确认范围和项目资料。':current?.detail&&box('at9-subtle',current.detail),
              info?.progress&&h(QaTrace,{key:info.progress.id,sid,data,row:info.progress}),
              info?.running&&!info.foreign&&btn('停止验收',()=>act('stop'),'at9-action',busy)):
              info?.target&&box('at9-subtle','在主会话 @'+info.target.name+'，说明想要测试的功能或需要生成的用例。'),
            box('at9-row',h('strong',{className:'at9-fill'},'环境检测'),
              info&&h('button',{type:'button',className:'at9-link','aria-expanded':details,onClick:()=>expand(!details)},details?'收起详情':'查看全部 · '+rows.length),
              btn('重新检查',()=>{warn('');tell('');failCheck('');set(null);refreshChecks()},'at9-link',busy)),
            (checkIssue||error)&&h('div',{role:'alert',className:'at9-error'},checkIssue||error),
            info&&box('at73-checks',...rows.map(i=>h('div',{className:'at73-check '+i.level,key:i.name,
              hidden:!details&&i.level!=='block'&&!['测试成员','浏览器助手','执行浏览器','代码仓库','目标环境'].includes(i.name)},
              h('span',{'aria-label':({ok:'通过',note:'提示',block:'未就绪'})[i.level]},i.level==='ok'?'✓':i.level==='note'?'·':'!'),
              h('b',null,i.name),h('span',null,i.detail)))),
            info?.services?.length>0&&!info.running&&btn('停止本次启动的服务 · '+info.services.length,()=>act('stopServices'),'at9-link',busy),
            info?.barrier&&btn('已人工核实无遗留，解除阻塞',()=>{
              if(window.confirm('确认已核对 '+info.barrier.tag+' 的所有测试记录并清理干净？'))act('acknowledge',{tag:info.barrier.tag,confirmed:true})
            },'at9-link',busy),
            info?.settings&&h(QaPreferences,{value:info.settings,save:patch=>act('settings',patch),disabled:busy||choosing||reviewing||!!info.running}),
            (choosing||reviewing)&&box('at9-subtle','本次验收准备结束后可修改工作区默认设置。'),
            note&&h('div',{role:'status',className:'at-qa-good'},note),
            box('at77-links',h(QaDeliveries,{sid,data,sidebar:true}),h(QaKnowledge,{sid,data})),
            info?.version&&!info.foreign&&!info.running&&!info.barrier&&btn('撤销当前验收授权',()=>{
              if(window.confirm('撤销本会话验收授权并停止自动重跑？已交付的报告将保留。'))act('disable')
            },'at9-link',busy)))
      }
      function qaSiteIssue89(value,casesOnly){
        if(!value.trim())return casesOnly?'':'请填写测试首页，或从候选地址中选择。'
        try{
          const u=new URL(value)
          if(!u.username&&!u.password&&!u.search&&!u.hash&&/^\/[a-zA-Z0-9_/-]*$/.test(u.pathname)&&
            (u.protocol==='https:'||u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)))return ''
        }catch{}
        return '请使用本机或 HTTPS 测试地址，路径仅含字母、数字、斜杠、下划线或短横线，不带凭据、参数或片段。'
      }

      function QaProject({sid,data,id}){
        const [v,set]=useState(null),[url,site]=useState(''),[error,warn]=useState(''),[busy,lock]=useState(false)
        const [visible,show]=useState(!data.qaDiscovery.requested),[reviewDocuments,reviewDocs]=useState(true),[reviewCases,reviewSuite]=useState(true)
        const [manual,step]=useState(false),[questions,scope]=useState([]),[query,search]=useState(''),[filter,group]=useState('')
        const [materials,pick]=useState(new Map()),[services,start]=useState([]),[goal,write]=useState('')
        const [uploads,attach]=useState([]),[brief,design]=useState(''),[authoring,author]=useState(false),[requestDesign,request]=useState(false)
        const [repairRun,repair]=useState('')
        const [section,expand]=useState('')
        const casesOnly=v?.intent==='cases'
        const [count,more]=useState(40),[edit,editor]=useState(null),[changed,mark]=useState(false),[find,locate]=useState('')
        const dialog=useRef(null),content=useRef(null),uploadDesign=useRef(null),uploadTests=useRef(null)
        const call=(op,params)=>api('browserCheck',{...scope72(sid,data),id,op,...params})
        const words=value=>{
          const parts=value.toLowerCase().match(/[\p{Script=Han}]{2,}|[a-z][a-z0-9]{2,}/gu)||[]
          return [...new Set(parts.flatMap(s=>/^[a-z]/.test(s)?s:Array.from(s.slice(1),(_,i)=>s.slice(i,i+2)))
            .filter(s=>!['验收','测试','设计','文档','用例','项目','功能','需求','一下','问题','处理','修复','检查'].includes(s)))].slice(0,64)
        }
        const suggest=(info,ids,requirement)=>{
          const selected=new Map(),seen=new Set()
          const terms=words([requirement,...info.questions.filter(x=>ids.includes(x.id)).map(x=>x.title)].join(' '))
          for(const row of info.options){
            const related=row.question&&ids.includes(row.question)
            if(row.question&&!related)continue
            const relevant=terms.some(t=>row.name.toLowerCase().includes(t))
            const repo=row.group==='代码仓库'||/^(前端|后端|全栈|测试用例)仓 · /.test(row.group)
            if(!row.pinned&&!related&&(!repo||!row.suggested||info.questions.length>1&&!relevant))continue
            const key=row.group+'/'+row.name
            if(row.ordinal&&seen.has(key)&&!row.pinned)continue
            seen.add(key);selected.set(row.id,row.test?'tests':'design')
          }
          return selected
        }
        useEffect(()=>{
          let dead=false
          if(!data.qaDiscovery.requested){show(true);set(null);warn('')}
          call('discovery').then(next=>{
            if(dead)return
            const ids=next.recommended?[next.recommended]:[]
            const target=next.sites[0]?.url||''
            set(next);site(target);scope(ids);pick(suggest(next,ids,next.requirement))
            expand(!next.repo?'repo':qaSiteIssue89(target,next.intent==='cases')?'site':!ids.length&&!next.requirement?.trim()?'scope':'')
            write(next.requirement||'')
            reviewDocs(next.settings?.reviewDocuments!==false)
            reviewSuite(next.settings?.reviewCases!==false)
            if(next.design?.busy)author(true)
            if(next.design?.text)design(next.design.text)
          }).catch(e=>{if(!dead)warn(e.message)})
          const open=e=>{if(e.detail===sid)show(true)}
          const stale=e=>{if(e.detail?.workspaceId===data.workspaceId)mark(true)}
          changes.addEventListener('qa-open',open)
          changes.addEventListener('repository56',stale)
          changes.addEventListener('resources68',stale)
          return ()=>{dead=true;changes.removeEventListener('qa-open',open);changes.removeEventListener('repository56',stale);changes.removeEventListener('resources68',stale)}
        },[id,data.qaDiscovery.requested])
        useEffect(()=>{
          const el=dialog.current
          if(visible&&!el.open)el.showModal()
          else if(!visible&&el.open)el.close()
          return ()=>{if(el.open)el.close()}
        },[visible])
        useEffect(()=>{if(content.current)content.current.scrollTop=0},[manual,!!edit])
        useEffect(()=>{
          if(!visible||!section||manual||edit)return
          const part=content.current?.querySelector('[data-qa-section="'+section+'"]')
          if(part){
            part.scrollIntoView({block:'nearest'})
            part.querySelector('textarea,input[type=url],summary')?.focus({preventScroll:true})
          }
        },[visible,section,manual,!!edit])
        useEffect(()=>{
          if(!authoring)return
          let dead=false,timer
          const poll=async()=>{
            try{
              const result=await call('designState')
              if(dead)return
              if(result.busy){timer=setTimeout(poll,950);return}
              author(false)
              if(result.text)design(result.text)
              else warn(result.error||'没有取得设计文档，请重试')
            }catch(e){if(!dead){author(false);warn(e.message)}}
          }
          poll()
          return ()=>{dead=true;clearTimeout(timer)}
        },[authoring,id])
        const selection=Array.from(materials.keys()),disabled=busy||authoring
        const upload=async(kind,files)=>{
          if(!files.length)return
          warn('');lock(true)
          try{
            if(uploads.filter(x=>x.kind===kind).length+files.length>12)throw Error('每类最多上传 12 份')
            const added=[]
            for(const f of files){
              if(!f.size||f.size>2097152||!documentFormats.split(',').some(ext=>f.name.toLowerCase().endsWith(ext)))throw Error(f.name+' 格式不支持、为空或超过 2 MB')
              added.push({kind,name:f.name,data:await readAttachment(f)})
            }
            attach([...uploads,...added])
          }catch(e){warn(e.message)}
          finally{lock(false)}
        }
        const customMaterials=()=>{
          const recommended=suggest(v,questions,goal)
          return materials.size!==recommended.size||selection.some(id=>materials.get(id)!==recommended.get(id))
        }
        const modified=()=>v&&(brief||uploads.length||goal!==(v.requirement||'')||url!==(v.sites[0]?.url||'')||
          questions.join('\n')!==(v.recommended||'')||services.length||requestDesign||repairRun||
          reviewDocuments!==(v.settings?.reviewDocuments!==false)||reviewCases!==(v.settings?.reviewCases!==false)||customMaterials())
        const submit=async(op,entry)=>{
          if(busy)return
          if(op==='refreshProject'&&modified()&&!window.confirm('重新识别会重置本次的选择、上传和草稿，继续吗？'))return
          if(op==='chooseProject'&&services.length&&!window.confirm('仅对可信项目操作。DSH 将用本机账户运行以下仓库代码，代码可读写文件和访问网络。确认启动？\n\n'+v.services.filter(s=>services.includes(s.id)).map(s=>s.cwd+'\n'+s.command).join('\n\n')))return
          if(op==='reuse'&&!window.confirm((entry?'仅复测未通过模块及必要步骤。':'复跑上次批准的全部用例。')+'本次新填的范围和资料不会用于复跑。\n'+v.prior.url))return
          lock(true);warn('')
          try{
            const base={url,requirement:goal,questions,materials:selection,testIds:selection.filter(id=>materials.get(id)==='tests'),uploads,confirmed:true}
            if(op==='materialText'){
              const doc=await call(op,{url,materials:[entry.id],confirmed:true})
              editor({id:entry.id,name:entry.name,text:doc.text})
              return
            }
            if(op==='designDraft'){
              if(brief&&!window.confirm('重新生成将替换当前设计草稿，继续吗？'))return
              await call(op,base);author(true);return
            }
            if(op==='reuse')await call('chooseProject',{reuse:true,confirmed:true,hash:v.prior.hash,retryId:entry?.id})
            else await call(op,op==='chooseProject'?{...base,services,brief,repairRun,trusted:!!services.length,reviewDocuments,requestDesign,reviewCases,authorizeExecution:!casesOnly&&!reviewCases}:{})
            refresh(sid,true)
          }catch(e){
            warn(e.message)
            if(/首页|服务|端口|地址/.test(e.message)){step(false);expand('site')}
            else if(/跨会话.*人工审核/.test(e.message)){step(false);reviewSuite(true)}
          }
          finally{lock(false)}
        }
        const update=(id,kind)=>{
          const next=new Map(materials)
          if(kind)next.set(id,kind);else next.delete(id)
          pick(next)
        }
        const saveEdit=async()=>{
          const file=new File([edit.text],edit.name.split(/[\\/]/).at(-1).replace(/\.[^./]*$/,'').slice(0,140)+'-修订.md',{type:'text/markdown'})
          const kind=materials.get(edit.id)||'design'
          if(!file.size||file.size>2097152||uploads.filter(x=>x.kind===kind).length>=12){warn('请核对修订稿长度和上传份数');return}
          attach([...uploads,{kind,name:file.name,data:await readAttachment(file)}])
          update(edit.id);editor(null)
        }
        const chooseIssue=(id,on)=>{
          const list=on?[...questions,id]:questions.filter(q=>q!==id)
          if((brief||customMaterials()||uploads.length)&&!window.confirm('更换关联问题后会重新推荐资料并清除设计草稿，保留本次上传。继续吗？'))return
          scope(list);pick(suggest(v,list,goal));design('')
        }
        const flip=(label,value,fn)=>h('label',null,label,h('input',{type:'checkbox',role:'switch',checked:value,disabled,onChange:e=>fn(e.target.checked)}))
        const fileButton=(kind,ref,label)=>h(React.Fragment,null,
          h('input',{hidden:true,ref,type:'file',multiple:true,accept:documentFormats,'aria-label':label,onChange:e=>{upload(kind,Array.from(e.target.files));e.target.value=''}}),
          btn('＋ '+label,()=>ref.current.click(),'at9-action',disabled))
        const all=v?.options||[],d=v?.summary
        const match=(s,key)=>s.toLowerCase().includes(key.trim().toLowerCase())
        const candidate=manual?all.filter(x=>(!filter||(filter==='selected'?materials.has(x.id):x.group===filter))&&match(x.name+' '+x.group,query)):[]
        const keys=words(goal)
        const topics=(v?.questions||[]).filter(q=>match(q.title,find))
          .map(q=>({...q,score:keys.filter(k=>q.title.toLowerCase().includes(k)).length}))
          .sort((a,b)=>b.score-a.score||Number(b.id===v.recommended)-Number(a.id===v.recommended))
        const matching=topics[0]?.score>=2&&topics[0].score>(topics[1]?.score||0)+1?topics[0].id:''
        const tests=selection.filter(k=>materials.get(k)==='tests').length+uploads.filter(x=>x.kind==='tests').length
        const docs=materials.size+uploads.length-tests
        const summary='设计资料 '+docs+' 份 · 原用例 '+tests+' 份'+(brief?' · 已附设计稿':'')
        const siteIssue=qaSiteIssue89(url,casesOnly)
        const ambiguous=!questions.length&&!goal.trim()
        const canContinue=v?.repo&&!siteIssue&&!ambiguous&&!changed
        const reason=v?.sites.find(s=>s.url===url)?.reason
        const linked=(v?.questions||[]).filter(x=>questions.includes(x.id)).map(x=>x.title).join('、')
        const selected=all.filter(x=>materials.has(x.id)).map(x=>x.group+' · '+x.name+(x.ordinal?' · 第 '+x.ordinal+' 版':''))
          .concat(uploads.map(x=>'本次上传 · '+x.name))
        const autoDesign=!reviewDocuments&&!brief&&(requestDesign||!docs)
        const advanced=section==='all'
        const showPart=key=>advanced||section===key
        const row=(key,label,title,hint,issue)=>h('div',{className:'at89-row','data-missing':!!issue},
          h('b',null,label),box('at89-value',issue||title,!issue&&hint&&box('at9-subtle',hint)),
          h('button',{type:'button',className:'at9-link','data-qa-fix':key,'aria-label':(section===key?'收起':issue?'补充':'调整')+label,
            'aria-expanded':showPart(key),disabled,onClick:()=>expand(section===key?'':key)},section===key?'收起':issue?'补充':'调整'))
        const detail=(key,...children)=>h('div',{className:'at75-section at89-detail','data-qa-section':key,hidden:!showPart(key)},...children)
        const review=()=>{warn('');step(true)}
        const route=reviewCases?(casesOnly?'审核后交付用例':'审核用例后执行'):casesOnly?'生成后自动交付':'本次授权后自动执行'
        const target=casesOnly?'仅生成用例，不启动服务或浏览器':(v?.mode==='paired'?'已配对 Chrome':'隔离浏览器')+' · '+
          (v?.access==='read'?'仅读取':'仅操作本轮创建的数据，结束时清理')+(services.length?' · 将启动 '+services.length+' 项服务':'')
        const scopeView=v&&!manual&&h('section',{className:'at75-section','aria-label':'验收启动摘要'},
          v.quickReason?h('div',{className:'at75-guide','data-qa-quick-reason':'',role:'status'},v.quickReason):
            v.intent==='rerun'&&!v.prior&&box('at75-guide','当前没有可复用的授权，请核对范围后重新生成用例。'),
          row('scope','验收范围',goal||linked,goal&&linked&&linked!==goal?'关联问题 · '+linked:'',ambiguous?'请填写需求或选择关联问题。':''),
          detail('scope',
            box('at9-row',h('b',{className:'at9-fill'},'这次要验收什么？'),v.ask&&btn('带入最近一条需求',()=>write(v.ask),'at9-link',disabled)),
            h('textarea',{className:'at75-control','aria-label':'验收需求',rows:2,value:goal,disabled,placeholder:'例如  验收订单导出，重点核对跨页、筛选条件和数据总量',maxLength:1200,onChange:e=>write(e.target.value)}),
            showPart('scope')&&v.questions.length>0&&box('at9-row',h('b',{className:'at9-fill'},'关联主会话问题 · 已选 '+questions.length+' 项'),
              span('at9-subtle',v.recommended?'已推荐，可改选或多选':'未能唯一定位，请选择或填写本次范围')),
            showPart('scope')&&v.questions.length>5&&h('input',{type:'search',value:find,'aria-label':'搜索关联问题',placeholder:'搜索本会话的问题',onChange:e=>locate(e.target.value)}),
            showPart('scope')&&v.questions.length>0&&box('at75-list',...topics.slice(0,count).map(q=>h('label',{className:'at75-option',key:q.id},
              h('input',{type:'checkbox',disabled,checked:questions.includes(q.id),onChange:e=>chooseIssue(q.id,e.target.checked)}),
              box('at9-fill',q.title,box('at9-subtle',q.id===matching?'与需求匹配 · ':q.id===v.recommended?'推荐 · ':'',q.time?new Date(q.time).toLocaleString()+' · ':'',q.count+' 条关联消息')))),
              topics.length>count&&btn('查看更多问题',()=>more(count+40),'at9-link'),!topics.length&&box('at75-option','没有匹配的问题'))),
          row('site','测试首页',url||'无需提供',[reason,target].filter(Boolean).join(' · '),siteIssue),
          detail('site',
            box('at9-row',h('b',{className:'at9-fill'},casesOnly?'测试首页（可选）':'测试首页'),d&&span('at9-subtle',d.sources+' 份源码 · '+d.changed+' 个变更文件')),
            h('input',{'aria-label':'测试首页','aria-invalid':!!siteIssue,type:'url',value:url,disabled,placeholder:'本机地址或 HTTPS',maxLength:500,onChange:e=>{site(e.target.value);start([])}}),
            v.sites.length>0&&box('at74-offers',...v.sites.map(s=>h('button',{type:'button',key:s.url,'aria-pressed':url===s.url,disabled,
              onClick:()=>{site(s.url);start([])}},s.reason+(s.url===url?'':' · '+s.url)))),
            !casesOnly&&v.settings.allowServices!==false&&v.services.length>0&&h('details',{open:v.services.some(s=>s.canStart&&s.url===url)||undefined},
              h('summary',null,'本机服务 · '+(services.length?'已选 '+services.length+' 项':'默认复用已启动的服务')),
              ...v.services.map(s=>s.canStart?h('label',{key:s.id},h('input',{type:'checkbox',checked:services.includes(s.id),disabled,
                onChange:e=>start(e.target.checked?[...services,s.id]:services.filter(id=>id!==s.id))}),s.command+' · '+s.url+' · '+s.cwd):
                h('div',{className:'at9-subtle',key:s.id},s.source+' · '+s.command+' '+s.url)))),
          row('repo','代码仓库',v.repo?.name||v.repo?.path,v.repo?.path,!v.repo?'请选择可读取的本地仓库，保存后重新识别。':''),
          showPart('repo')&&detail('repo',
            h('details',{open:!v.repo||section==='repo'||undefined},h('summary',null,'仓库与项目资源 · '+(v.repo?.path||'请选择代码仓库')),
              ...v.repos.map(x=>box('at9-subtle',({frontend:'前端',backend:'后端',fullstack:'全栈',test:'用例仓'})[x.role]+' · '+x.name)),
              h(RepositoryEditor,{target:{session:sid,bindingId:data.bindingId,team:data.team}}),
              h(WorkspaceResources,{sid,data,onSaved:()=>{mark(true);changes.dispatchEvent(new CustomEvent('resources68',{detail:{workspaceId:data.workspaceId}}))}}))),
          box('at89-row',h('b',null,'验收资料'),box('at89-value',summary,
            selected.length>0&&h('details',null,h('summary',null,'查看清单'),...selected.map(name=>box('at9-subtle',name))),
            autoDesign&&box('at9-subtle','由负责人整理本轮设计文档'),
            !selected.length&&!brief&&reviewDocuments&&box('at9-subtle','下一步可上传资料或请负责人生成设计稿')),
            btn('选择与修订',review,'at9-link',disabled||!canContinue)),
          box('at9-row',h('b',{className:'at9-fill'},'本次人工审核'),span('at9-subtle',(reviewDocuments?'先审核资料':'使用当前资料')+' · '+route)),
          box('at75-route',flip('前置文档',reviewDocuments,reviewDocs),flip('测试用例',reviewCases,reviewSuite)),
          advanced&&box('at75-section',
            !casesOnly&&v.settings?.autoRepair&&box('at26-fields',
              h('b',null,'若验收失败，交给哪项原分工修复？'),
              h('select',{'aria-label':'原开发分工',value:repairRun,disabled,onChange:e=>repair(e.target.value)},
                h('option',{value:''},v.repairChoices.length?'只报告，不安排返工':'没有可返工的开发分工，仅报告'),
                ...v.repairChoices.map(x=>h('option',{key:x.run,value:x.run},x.name+' · '+x.title+' · '+x.run.slice(-6))))),
            !reviewDocuments&&h('label',null,h('input',{type:'checkbox',checked:requestDesign,disabled,onChange:e=>request(e.target.checked)}),'已有资料时也请负责人整理最新设计文档')),
          v.prior&&h('details',{open:v.intent==='rerun'||undefined},h('summary',null,'或复跑上次批准的 '+v.prior.count+' 条用例 · '+v.prior.hash.slice(0,8)),
              box('at9-subtle',v.prior.url+' · '+(v.prior.mode==='paired'?'已配对 Chrome':'隔离浏览器')+' · '+
                (v.prior.access==='read'?'仅读取':'仅操作本轮数据')+' · '+(v.prior.requirement||'原验收范围')),
              ...v.prior.materials.map(x=>box('at9-subtle',x.source+' · '+x.name)),
              v.prior.retry&&box('at9-row',span('at9-fill',v.prior.retry.roots.join('、')),
                btn('只复测未通过模块',()=>submit('reuse',v.prior.retry),'at9-primary',disabled||changed)),
              btn('复跑上次用例',()=>submit('reuse'),'at9-action',disabled||changed)))
        const documentView=v&&manual&&h(React.Fragment,null,
          box('at75-guide',v.repo?.name,' · ',url||'无需首页',' · ',target,' · ',route),
          box('at75-section',box('at9-row',h('b',{className:'at9-fill'},'以哪些资料为准？'),span('at9-subtle',summary)),
            box('at9-row',
              h('input',{type:'search',style:{flex:'1 1 160px'},value:query,'aria-label':'搜索验收资料',placeholder:'搜索文件或知识库标题',onChange:e=>{search(e.target.value);more(40)}}),
              h('select',{'aria-label':'资料来源',value:filter,onChange:e=>{group(e.target.value);more(40)}},
                h('option',{value:''},'全部来源 · '+all.length),h('option',{value:'selected'},'只看已选 · '+materials.size),
                ...[...new Set(all.map(x=>x.group))].map(k=>h('option',{key:k,value:k},k))),
              btn('清空勾选',()=>pick(new Map()),'at9-link',disabled||!selection.length)),
            box('at75-list',...candidate.slice(0,count).map(x=>h('div',{key:x.id,className:'at75-option'},
              h('label',null,h('input',{type:'checkbox',disabled,checked:materials.has(x.id),
                onChange:e=>update(x.id,e.target.checked?(x.test?'tests':'design'):null)}),
                box('at9-fill',x.name,box('at9-subtle',[x.group,x.ordinal?'第 '+x.ordinal+' 版':'',x.pinned?'已指定':questions.includes(x.question)?'本题交付':x.suggested?'推荐':''].filter(Boolean).join(' · ')))),
              materials.has(x.id)&&h('select',{'aria-label':x.name+' 的用途',value:materials.get(x.id),disabled,onChange:e=>update(x.id,e.target.value)},
                h('option',{value:'design'},'设计资料'),h('option',{value:'tests'},'原用例')),
              materials.has(x.id)&&btn('修订',()=>submit('materialText',x),'at9-link',disabled))),
              !candidate.length&&box('at75-option at9-subtle',all.length?'没有匹配项，请更换搜索条件。':'没有识别到可选资料，可以上传或请负责人生成。'),
              candidate.length>count&&btn('显示更多 · 剩余 '+(candidate.length-count)+' 份',()=>more(count+40),'at9-link')),
            box('at9-row',fileButton('design',uploadDesign,'上传设计文档'),fileButton('tests',uploadTests,'上传原用例')),
            ...uploads.map((f,i)=>box('at9-row',span('at9-fill',(f.kind==='tests'?'原用例':'设计资料')+' · '+f.name),btn('移除',()=>attach(uploads.filter((_,j)=>i!==j)),'at9-link',disabled))),
            box('at9-subtle','支持 Markdown、Word (.docx)、Excel (.xlsx)、CSV、JSON、YAML 和文本等。每类最多 12 份上传，单份 2 MB。修订只生成本次副本。')),
          box('at75-section',box('at9-row',h('b',{className:'at9-fill'},'本轮设计文档'),
            btn(authoring?'负责人正在整理…':'请负责人生成设计文档',()=>submit('designDraft'),'at9-action',disabled||ambiguous),
            brief&&h(QaFile,{doc:'brief',text:brief,disabled})),
            authoring&&h('progress',{'aria-label':'正在生成设计稿'}),
            h('textarea',{className:'at75-control',rows:brief?8:3,disabled,'aria-label':'本轮设计文档',placeholder:'补充设计要求，或根据所选问题、相关交付和源码生成可编辑的设计稿。',value:brief,maxLength:100000,onChange:e=>design(e.target.value)}),
            box('at9-subtle','生成设计稿时仅向负责人模型提供本次选定的问题、明确关联的消息、资料和代码节选。')))
        return h(React.Fragment,null,
          !visible&&box('at75-alert',span('at9-fill',(v?.name||data.qaDiscovery.name||'测试工程师')+' 想确认本次验收范围、设计文档和原用例。'),
            btn('选择验收资料',()=>show(true),'at9-primary'),btn('取消本次准备',()=>submit('dismissProject'),'at9-link',busy),error&&box('at9-error',error)),
          h('dialog',{className:'at9 at75-window',ref:dialog,'aria-label':'确认验收项目',onCancel:e=>{e.preventDefault();show(false)}},
            h('section',{className:'at74-project','aria-label':'确认验收项目'},
              box('at75-top',h('strong',{className:'at9-fill'},edit?'修订资料':manual?'审核前置文档':casesOnly?'选择用例资料':v?.intent==='rerun'?'确认复测范围':'确认验收范围'),
                span('at9-subtle',v?.name?'测试成员 · '+v.name:'浏览器验收'),
                v&&!manual&&h('button',{type:'button',className:'at9-link','data-qa-config':'','aria-expanded':advanced,disabled,
                  onClick:()=>expand(advanced?'':'all')},advanced?'收起完整配置':'展开完整配置'),
                btn('稍后处理',()=>show(false),'at9-link')),
              h('div',{className:'at75-content',ref:content},
                !v&&!error&&box('at9-subtle','正在识别本次问题和项目资料…'),
                ...(v?.warnings||[]).map(w=>box('at9-error',w)),
                edit?box('at75-section',h('b',null,edit.name),h('textarea',{className:'at75-control','aria-label':'修订内容',rows:16,value:edit.text,onChange:e=>editor({...edit,text:e.target.value})}),
                  box('at9-subtle','使用修订稿后，原件会取消勾选。原文件保持不变。')):manual?documentView:scopeView,
                v&&!edit&&box('at75-section',box('at9-subtle','所选资料和代码节选将发送给 @'+v.name+' 的模型。'+(casesOnly?'':'仅限获准的测试环境，提交用例时保存工作区首页。')),
                  repairRun&&box('at75-guide','已允许失败后由 '+v.repairChoices.find(x=>x.run===repairRun)?.name+' 返工，最多复测 '+v.settings.maxRetests+' 次。'),
                  !reviewCases&&!casesOnly&&canContinue&&box('at75-guide','本轮自动执行 · '+target+' · '+url))),
              box('at75-bottom',
                error&&h('div',{role:'alert',className:'at9-error',style:{width:'100%'}},error),
                changed&&box('at9-error','仓库或工作区资料已修改，请重新识别。'),
                edit?h(React.Fragment,null,btn('返回',()=>editor(null),'at9-link'),span('at9-fill',''),btn('使用修订稿',saveEdit,'at9-primary',!edit.text.trim())):
                h(React.Fragment,null,btn('取消本次准备',()=>submit('dismissProject'),'at9-link',busy),
                  btn('重新识别',()=>submit('refreshProject'),'at9-link',disabled),span('at9-fill',''),
                  manual&&btn('上一步',()=>step(false),'at9-action',disabled),
                  reviewDocuments&&!manual?btn('下一步 · 审核前置文档',review,'at9-primary',disabled||!canContinue):
                    btn(busy?'提交中…':!casesOnly&&!reviewCases?'发送并授权本次自动执行':(services.length?'启动服务并发送给 @':'发送给 @')+(v?.name||'测试工程师'),
                      ()=>submit('chooseProject'),'at9-primary',disabled||!canContinue))))))
      }
      function QaApproval({sid,data,id}){
        const [slot,place]=useState(null)
        onLayout(()=>{
          const key=JSON.stringify([sid,id])
          const update=()=>place(qaReviewSlots.get(key)||null)
          update()
          changes.addEventListener('qa-slot',update)
          return ()=>changes.removeEventListener('qa-slot',update)
        },[sid,id])
        const [state,set]=useState(null),[busy,lock]=useState(false),[error,warn]=useState(''),[rev,reload]=useState(0)
        const [advice,write]=useState(''),[focus,target]=useState(null),editor=useRef(null)
        const edit=key=>{
          target(key)
          requestAnimationFrame(()=>{editor.current?.focus({preventScroll:true});editor.current?.scrollIntoView({block:slot?'center':'nearest'})})
        }
        const call=(op,params)=>api('browserCheck',{...scope72(sid,data),id,op,...params})
        useEffect(()=>{
          let dead=false,timer
          const poll=async()=>{
            try{
              const next=await call('generation')
              if(dead)return
              set(next)
              if(next.revisionError){
                target(next.revisionError.focus||'')
                write(next.revisionError.feedback)
              }
              if(!next.error&&(!next.plan||next.proposal?.automatic))timer=setTimeout(poll,1200)
            }catch(e){if(!dead){warn(e.message);refresh(sid,true)}}
          }
          poll()
          return ()=>{dead=true;clearTimeout(timer)}
        },[id,rev])
        const submit=async op=>{
          if(busy)return
          lock(true);warn('')
          try{
            const revising=op==='reviseDraft'
            await call(op,{confirmed:op==='acceptDraft'||op==='finishCases',hash:state?.plan?.hash,...revising&&{feedback:advice.trim(),focus}})
            if(op==='finishCases')changes.dispatchEvent(new CustomEvent('delivery72',{detail:{sid}}))
            if(revising||op==='restoreDraft'){
              target(null);write('')
              set({revising,proposal:state.proposal,message:revising?'正在按意见修订用例…':'正在恢复上一稿…'})
              reload(x=>x+1)
            }else refresh(sid,true)
          }catch(e){warn(e.message)}
          finally{lock(false)}
        }
        const p=state?.proposal,plan=state?.plan,d=plan?.design
        const readOnly=p?.access==='read'
        const review=state?.review,diff=review?.diff
        const rows=d?[...d.cases,...(d.manual||[]).map((c,i)=>({...c,id:'M-'+(i+1),manual:true}))]:[]
        const byId=new Map(rows.map(c=>[c.id,c])),prior=new Map((review?.previous||[]).map(c=>[c.id,c]))
        const title=c=>[c.id,c.manual||!c.key?'人工核对':c.layer,c.label||c.title,c.root||c.target].filter(Boolean).join(' · ')
        const display=(c,kind,allowEdit=false)=>h('div',{key:c.id,className:kind},
          box('at9-row',h('b',{className:'at9-fill'},title(c)),allowEdit&&btn('提意见',()=>edit(c.id),'at9-link',busy)),
          ...(c.steps||[]).map((step,j)=>h('div',{key:j},(j+1)+'. '+step)),
          c.goal&&c.goal!==c.expected&&box('at9-subtle','场景目标 · '+c.goal),
          box('at9-subtle',(c.key?'自动断言 · ':'预期 · ')+(c.expected||c.reason)))
        if(slot&&!d&&!state?.error&&!error)return createPortal(
          box('at9-row',span('at9-fill',''),btn('取消本次准备',()=>submit('dismissDraft'),'at9-link',busy)),slot)
        const reviewCard=h('section',{className:'at73-draft','aria-label':'主会话验收确认'},
          box('at9-row',h('strong',{className:'at9-fill'},(state?.revising?'正在修订用例 · ':'验收用例 · ')+(p?.name||'测试工程师')),
            !d&&!state?.error&&span('at9-subtle',(state?.percent||0)+'%'),
            btn('取消本次准备',()=>submit('dismissDraft'),'at9-link',busy)),
          error&&box('at9-error',error,btn('刷新',()=>{warn('');reload(x=>x+1)},'at9-link',busy)),
          state?.error?h('div',{role:'alert',className:'at9-error'},state.error):
            !d?box('at26-fields',h('progress',{max:100,value:state?.percent||0}),span('at9-subtle',state?.message||'正在读取资料…')):
            h(React.Fragment,null,
              box('at9-subtle',(p.casesOnly?'仅生成文档，不执行测试':p.url+' · '+(p.mode==='paired'?'配对 Chrome':'隔离 Chrome'))+' · '+plan.hash.slice(0,8)),
              p.replace&&box('at9-error','确认后将替换另一主会话的验收授权。历史记录仍在原会话。'),
              !p.casesOnly&&p.mode==='paired'&&box('at9-subtle','启动后请在扩展内核对并允许本次连接。'),
              state.autoError&&box('at9-error',state.autoError),
              box('at76-files',h(QaFile,{sid,data,id,doc:'cases',hash:plan.hash,text:state.cases}),
                h(QaFile,{sid,data,id,doc:'design',hash:plan.hash,text:state.design})),
              d.questions?.length>0&&box('at9-subtle','关联问题 · '+d.questions.join('、')),
              review&&box('at75-advice',
                box('at9-row',h('strong',{className:'at9-fill'},'修订完成 · 等你确认'),
                  btn('恢复上一稿',()=>submit('restoreDraft'),'at9-link',busy||focus!==null)),
                h(QaFile,{sid,data,id,doc:'previous',hash:plan.hash,text:review.markdown}),
                box('at9-subtle',(review.focus||'整套用例')+' · '+review.feedback),
                h('details',null,h('summary',null,'对比上一稿 · 新增 '+diff.added.length+' · 修改 '+diff.changed.length+' · 移除 '+diff.removed.length),
                  ...diff.changed.map(({from,to})=>box('at52-case','修改前',display(prior.get(from),'at75-prior'),'修改后',display(byId.get(to),'at75-new'))),
                  ...diff.added.map(key=>box('at52-case','新增',display(byId.get(key),'at75-new'))),
                  ...diff.removed.map(key=>box('at52-case','移除',display(prior.get(key),'at75-prior'))))),
              h('details',null,h('summary',null,'预览用例 · 接口 '+d.cases.filter(c=>c.layer==='API').length+' · 页面 '+d.cases.filter(c=>c.layer==='UI').length+' · 人工 '+(d.manual?.length||0)),
                box('at9-subtle','资料 · '+[...d.docs,...d.tests].map(x=>x.path).join('、')),
                ...d.notes.map((s,i)=>h('p',{key:i},s)),
                ...rows.map(c=>display(c,'at52-case',!p.automatic))),
              !p.automatic&&focus!==null&&box('at75-advice',
                box('at9-row',h('strong',{className:'at9-fill'},focus&&byId.has(focus)?'重点修改 · '+title(byId.get(focus)):'给整套用例提意见'),
                  focus&&btn('改为整套反馈',()=>edit(''),'at9-link',busy)),
                state.revisionError&&h('div',{role:'alert',className:'at9-error'},'已保留原稿。'+state.revisionError.message),
                h('textarea',{ref:editor,'aria-label':'用例修改意见',maxLength:2000,disabled:busy,value:advice,rows:3,
                  placeholder:'例如，补上空结果和跨页导出的检查，分别写清接口返回值和页面预期。',onChange:e=>write(e.target.value),
                  onKeyDown:e=>e.stopPropagation()}),
                box('at9-subtle','测试成员将结合原资料和意见重新生成整套用例。修订后等你确认，暂不执行。'),
                box('at9-row',span('at9-subtle at9-fill',advice.length+' / 2000'),
                  btn('取消修改',()=>{write('');target(null)},'at9-link',busy),
                  btn('按意见修订',()=>submit('reviseDraft'),'at9-primary',busy||!advice.trim()))),
              p.automatic?box('at9-subtle',p.casesOnly?'正在交付用例文档…':'已获本次执行授权，正在核对版本并交给测试成员…'):focus===null&&h(React.Fragment,null,
                box('at9-subtle',p.casesOnly?'确认后可在交付中心预览用例和设计依据。':d.cases.length?(readOnly?'仅读取，跳过写入用例':'仅创建、修改和清理本轮测试数据')+'，保留脱敏记录与关键截图。':'本次只有人工项，未发起浏览器操作。'),
                box('at9-row at75-buttons',btn('提修改意见',()=>edit(''),'at9-action',busy),
                  p.casesOnly?btn('确认并交付用例',()=>submit('finishCases'),'at9-primary',busy):
                  d.cases.length>0&&btn('确认并交给测试成员执行',()=>submit('acceptDraft'),'at9-primary',busy)))))
        return slot?createPortal(reviewCard,slot):reviewCard
      }
      function memberTokens(n){
        if(!Number.isFinite(n))return ''
        return (n>0&&n<100?'<0.01':Number((n/10000).toFixed(2)))+' 万 Token'
      }
      function Usage49({data}){
        const [open,toggle]=useState(false)
        const totals=new Map(),runs=new Set()
        let tokens=0,missing=0
        for(const p of data.projects){
          if(!p.run||!p.receipt||runs.has(p.run))continue
          runs.add(p.run)
          if(!totals.has(p.member))totals.set(p.member,{name:p.name||'原成员',count:0,tokens:0,unknown:0})
          const t=totals.get(p.member)
          t.count++
          const n=p.receipt.tokens
          if(Number.isFinite(n)&&n>=0){t.tokens+=n;tokens+=n}
          else{t.unknown++;missing++}
        }
        const main=data.mainUsage
        const known=Number.isFinite(main?.tokens)&&main.tokens>=0
        if(!runs.size&&!known&&!main?.missing)return null
        if(known)tokens+=main.tokens
        const count=memberTokens
        return h('section',{className:'at18-board at26-fields','aria-label':'本群成员用量'},
          toolHeading('chart','成员用量',open,()=>toggle(!open),'',span('at9-subtle',!known&&missing===runs.size?'待上报':count(tokens))),
          open&&h(React.Fragment,null,
            box('at9-row',span('at9-fill at9-ell','负责人 · 主会话'),span('at9-subtle',known?count(main.tokens):'待上报')),
            ...[...totals].sort((a,b)=>b[1].tokens-a[1].tokens).map(([id,t])=>
              h('div',{key:id,className:'at9-row'},span('at9-fill at9-ell',t.name+' · '+t.count+' 项'),
                span('at9-subtle',t.unknown===t.count?'待上报':count(t.tokens)))),
            box('at9-subtle','合计包含本群主会话和成员分工已上报的用量。',main?.missing?'主会话有 '+main.missing+' 次未上报。':'',
              missing?'另有 '+missing+' 项分工未上报。':'')))
      }
      function TeamPane({sid,options,nav,hide}){
        useStyles()
        const {data,error}=useRoom(sid)
        const [issue,report]=useState(''),[selected,select]=useState(options?.run||null),[more,expand]=useState(false)
        useEffect(()=>{if(options?.run)select(options.run)},[nav,options?.run])
        const act=fn=>{try{report('');fn()}catch(e){report(e.message)}}
        if(!data)return h('aside',{className:'at9 at9-side'},
          error?box('at9-error',error,btn('重试',()=>refresh(sid,true),'at9-link')):box('at9-subtle','正在读取团队…'))
        if(isWorkspace(data))return h(WorkspacePane,{key:JSON.stringify([sid,data.team,data.bindingId]),sid,data,options,nav,hide})
        const memberCount=data.members.length
        const list=data.projects.slice().sort((a,b)=>Number(currentRun(b.status))-Number(currentRun(a.status))||b.updated-a.updated)
        const active=list.filter(p=>currentRun(p.status)).length
        const show=selected?list.find(p=>p.run===selected):null
        const rows=more?list:list.slice(0,6)
        if(show&&!rows.includes(show))rows.unshift(show)
        const toInput=member=>act(()=>{
          mention(sid,data.team,member)
          if(right?.isFullscreen())hide?.()
        })
        const person=a=>h('div',{key:a.id,className:'at9-person'},
          face(a,33),box('at9-fill',box('at9-row',h('strong',{className:'at9-ell'},a.name),
            span('at9-role at9-ell',dutyOf(a))),
            box('at9-subtle at9-ell',(a.enabled?statusName(a.state):data.canPost?'已停用':'仅查看')+' · '+a.model)),
          a.enabled&&data.canPost&&h('button',{type:'button',className:'at9-at',title:'点名 '+a.name,'aria-label':'点名 '+a.name,onClick:()=>toInput(a)},'@'))
        return h('aside',{className:'at9 at9-side notranslate',lang:'zh-CN',translate:'no','aria-label':'团队面板'},
          box('at9-sideTop',box('at9-row',h(Icon,{size:21}),h('h2',{className:'at9-ell at9-fill'},data.name),
            h('button',{type:'button',title:'刷新团队','aria-label':'刷新团队',className:'at9-icon',onClick:()=>refresh(sid,true)},glyph('reset')),
            hide&&h('button',{type:'button',title:'收起团队面板','aria-label':'收起团队面板',className:'at9-icon',onClick:hide},glyph('right'))),
            box('at9-subtle',memberCount+' 名成员 · '+active+' 项进行中')),
          box('at9-scroll',
            !data.canPost&&box('at9-subtle','此会话只供查阅。请从左侧团队入口重新打开。'),
            issue&&box('at9-error',issue),
            h('h3',null,'成员与分工',span('at9-count',memberCount)),
            ...data.members.map(person),
            h('h3',null,'本会话任务',span('at9-count',list.length)),
            !list.length&&box('at9-empty','在会话中 @ 成员或让负责人分工。'),
            ...rows.map(p=>h('div',{key:p.run,className:'at9-task'+(selected===p.run?' selected':'')},
              h('button',{type:'button',className:'at9-taskTitle','aria-expanded':selected===p.run,onClick:()=>select(selected===p.run?null:p.run)},
                span('at9-row',span('at9-state '+p.status,statusName(p.status)),span('at9-subtle at9-ell at9-fill',threadKind(p)+' · '+p.name),glyph('chev')),
                span('at9-title',p.title)),
              selected===p.run&&h(TaskView,{key:p.run,sid,data,project:p}))),
            list.length>6&&btn(more?'收起历史':'全部 '+list.length+' 项',()=>expand(!more),'at9-link')),
          data.canPost&&box('at9-sideFoot',btn('团队设置',()=>openRecord(sid,{settings:true}),'at9-link')))
      }
      ctx.inject(['uiSession'],child=>child.effect(()=>{
        pendingActions55=child.uiSession?.pendingInteractions
        return ()=>{pendingActions55=undefined}
      },'teams.leaderApproval'))
      ctx.inject(['fileActions'],child=>child.effect(()=>{
        fileActions=child.fileActions
        return ()=>{fileActions=undefined}
      },'teams.fileActions'))
      ctx.inject(['remote.desktopFiles'],child=>child.effect(()=>{
        desktopFiles=child.remote.desktopFiles
        return ()=>{desktopFiles=undefined}
      },'teams.desktopFiles'))
      ctx.inject(['contextMenus'],child=>child.effect(()=>{
        const menus=child.contextMenus
        if(!menus?.register||!menus.open)return
        const off=menus.register({id:deliveryId,target:deliveryKind,order:10,
          observe:value=>deliveryTargets.has(value)?[deliveryTargets.get(value)]:[],
          resolve:value=>deliveryTargets.get(value)?.getSnapshot()||[]})
        deliveryMenus=menus
        return ()=>{deliveryMenus=undefined;off()}
      },'teams.deliveryMenu'))
      ctx.inject(['sidebarRightTabs','sidebarRight'],child=>{
        const service=child.sidebarRight
        if(!service?.mounted?.getSnapshot||typeof service.openTab!=='function'||typeof child.sidebarRightTabs?.register!=='function'){
          parts.tab=false
          return
        }
        child.effect(()=>{
          try{
            const off=child.sidebarRightTabs.register({id:sideId,kind:sideKind,title:()=>'团队面板'})
            right=service;parts.tab=true
            return ()=>{if(right===service)right=null;delete parts.tab;off?.()}
          }catch{parts.tab=false}
        },'teams.rightTab')
        child.effect(()=>{
          try{
            const off=child.sidebarRightTabs.register({id:deliveryId,kind:deliveryKind,title:()=>'交付文件'})
            parts.delivery=true
            return ()=>{delete parts.delivery;off?.()}
          }
          catch{parts.delivery=false}
        },'teams.deliveryTab')
        hostSlot(child,'filePane',{
          name:'sidebar.right.pane.tab',key:deliveryId,inject:sid=>({sid})
        },DeliveryTab)
        hostSlot(child,'fileTitle',{
          name:'sidebar.right.pane.tab.title',key:deliveryId
        },()=>h(React.Fragment,null,h(Icon,{size:15}),' 交付文件'))
        function TeamTab({sid,useTabInfo}){
          const {tab}=useTabInfo()
          return h(TeamPane,{sid,key:sid,options:tab.navigation?.params,nav:tab.navigation?.revision,
            hide:()=>{if(service.mounted.getSnapshot()===sid)service.hide(tab.id)}})
        }
        hostSlot(child,'pane',{
          name:'sidebar.right.pane.tab',key:sideId,inject:sid=>({sid})
        },TeamTab)
        hostSlot(child,'paneTitle',{
          name:'sidebar.right.pane.tab.title',key:sideId
        },()=>h(React.Fragment,null,h(Icon,{size:15}),' 团队面板'))
      })
    }
    return {
      inject:['slots','locale'],
      apply(ctx){
        // The manager must stay available even while DSH is composing the
        // workspace, or if an optional conversation integration fails.
        const key=Symbol.for('dsh.agent-teams-local.ui')
        if(window[key])return
        const state={version:'0.99.1',sidebar:false,settings:false,workspace:false,native:'waiting',pictures:'waiting',manager:false,parts:{}}
        ctx.effect(()=>{
          window[key]=state
          return ()=>{if(window[key]===state)delete window[key]}
        },'teams.ui-owner')
        const warn=(area,error)=>console.warn('[AgentTeams] '+area+' 加载失败',error)
        ctx.effect(()=>{
          let channel
          try{
            if(!window.BroadcastChannel)return
            channel=new window.BroadcastChannel('dsh-agent-teams-local:ui-check')
            channel.onmessage=({data})=>{if(data==='check')channel.postMessage({...state})}
          }catch{channel?.close();return}
          return ()=>channel.close()
        },'teams.ui-check')
        ctx.effect(()=>{
          try{return ctx.locale.register(ns,{zh:{title:'智能体与团队'},en:{title:'Agents and teams'}})}
          catch(error){warn('locale',error)}
        },'teams.locale')
        let t
        try{t=ctx.locale.bind(ns)}catch(error){warn('locale',error)}
        let navigation
        const workspace=()=>{
          if(!navigation)throw Error('DSH 工作区尚未就绪，请检查版本和工作区组件。')
          return navigation
        }
        const inflight=new Map()
        const enterNative=async(id,guard=()=>true)=>{
          const ui=workspace()
          let request=inflight.get(id)
          if(!request){
            request=api('openTeam',{id}).finally(()=>inflight.delete(id))
            inflight.set(id,request)
          }
          const {sessionId}=await request
          if(!sessionId)throw Error('没有找到这个团队的原生会话。')
          if(guard()){
            changes.dispatchEvent(new CustomEvent('entered',{detail:{session:sessionId}}))
            return ui.openSession(sessionId)
          }
        }
        // A slot may be injected later. Contain both synchronous and deferred failures.
        const register=(key,options,component)=>{
          if(state[key])return
          try{
            ctx.slots.inject(options.name,()=>{
              if(state[key])return
              try{
                const off=ctx.slots.register(options,component)
                state[key]=true
                return ()=>{state[key]=false;off?.()}
              }catch(error){warn(key,error)}
            })
          }catch(error){warn(key,error)}
        }
        installTeamRoutes(register,enterNative,workspace)
        register('rowStatus',{name:'sidebar.session.row.trailing',id:'local-team-status',order:10},TeamStatusBadge)
        register('rowDetails',{name:'sidebar.session.row.hover',id:'local-team-details',order:10},TeamStatusHover)
        try{ctx.effect(blankRows56,'teams.blank-rows')}catch(error){warn('blankRows',error)}
        register('sidebar',{name:'sidebar.panellist',id:panel,order:4,locale:ns,label:()=>t?.('title')||'智能体与团队'},Icon)
        register('settings',{name:'settings.section',id:'message-channels',order:7.1,label:'消息渠道'},ChannelSessions)
        register('settingsIcon',{name:'settings.section.icon',id:'message-channels'},ChannelIcon)
        try{
          ctx.inject(['uiWorkspace'],child=>{
            child.effect(()=>{
              navigation=child.uiWorkspace
              repositoryUi=navigation
              state.workspace=true
              return ()=>{if(repositoryUi===navigation)repositoryUi=undefined;navigation=undefined;state.workspace=false}
            },'teams.navigation')
          })
        }catch(error){warn('workspace',error)}
        const attach=(part,needs,install)=>{
          try{
            ctx.inject(needs,child=>{
              try{
                install(child)
                child.effect(()=>{
                  state[part]='ready'
                  return ()=>{state[part]='waiting'}
                },'teams.'+part+'.ready')
              }catch(error){
                // Let the child scope dispose any partial registrations.
                state[part]='error'
                throw error
              }
            })
          }catch(error){
            state[part]='error'
            warn(part,error)
          }
        }
        attach('native',['uiWorkspace','layout','inputTriggers','sessions','conversation','remote','remote.commands','uiConversation'],child=>installNative(child,enterNative,state))
        attach('pictures',['uiConversation','conversation','sessions','inputTriggers','remote','remote.commands'],installPictures)
        attach('picker',['uiWorkspace','workspaces','sessions','conversation','remote','remote.agentPresets'],
          child=>child.effect(()=>linkTeamPicker(child),'teams.picker'))
      }
    }
  }
})
}catch(error){
  if(!String(error?.message).includes('duplicate factory registration for "dsh-agent-teams-local"'))throw error
  console.warn('[AgentTeams] 已跳过重复的前端模块，请检查 Web 插件配置。')
}
