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
