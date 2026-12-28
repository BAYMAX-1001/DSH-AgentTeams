function GroupMenu({sid,data,item,native=false,relayOnly=false,edition,initialMenu=false}){
  const [files,include]=useState([])
  const [view,set]=useState(initialMenu?'menu':''),[error,report]=useState(''),[value,edit]=useState(''),[busy,wait]=useState(false)
  const [recipient,choose]=useState('')
  const button=useRef(null),popup=useRef(null),lock=useRef(false),req=useRef(null)
  const [showFlow,pinFlow]=useState(false),submenu=useRef(null)
  const close=()=>{if(!lock.current){pinFlow(false);set('');report('')}}
  const people=data.members.filter(a=>a.enabled)
  const member=people.find(a=>a.id===item.agent)
  const leader=people.find(a=>a.id===data.leader)
  const p=item.run&&data.projects.find(p=>p.run===item.run&&(!item.thread||p.thread===item.thread))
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
  const initial=useRef(initialMenu)
  useEffect(()=>{
    if(initial.current){initial.current=false;focus();return}
    close()
  },[sid,scope,item.key,item.version])
  if(item.deleted)return null
  const line=(op,label,click,danger)=>h('button',{key:op,type:'button',className:'at18-choice at18-'+op+(danger?' danger':''),
    role:'menuitem',disabled:busy,onClick:click},label)
  const clip=text=>act(()=>navigator.clipboard.writeText(text))
  const quote=view?messageText(item):null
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
  const originPlan=view&&parent?.prompt?.key===item.key&&item.mine&&!item.deleted&&/^u:/.test(item.key)&&
    data.workflows?.find(w=>w.anchor===item.key)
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
      parent?.prompt.key===item.key&&item.mine&&!item.deleted&&!item.automation&&(originPlan||!item.edited)&&/^u:/.test(item.key)&&
        line('plan',originPlan?'查看计划':'转为计划',()=>{
          const live=planRoom144(sid)
          if(!live||scope43(sid,live)!==scope||teamRounds37(live).messages.get(item.key)?.version!==item.version){
            report('原问题已变化，请重新打开。');return
          }
          close()
          requestAction143(sid,live,{create:true,anchor:item.key,version:item.version})
        }),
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
