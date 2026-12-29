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
        glyph(raster(f)?'image':/\.[ct]sv$/i.test(f.name)?'sheet':'file'),h('span',null,h('strong',{title:f.name},f.name),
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
