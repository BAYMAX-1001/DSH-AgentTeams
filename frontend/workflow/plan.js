function WorkflowPanel({sid,data,chain,sources=[],origin,configure,adjust=false,nav,focus,focusFlow,onSaved,manage,openSource,selectedRun,inactive=false,graphOnly=false,dialog=false,continuation,answerRef,done,offer=node=>node}){
  const planCapacity=128
  const plans=data.workflows||[],templates=data.workflowTemplates||[]
  const [expandedSteps,setExpandedSteps]=useState(()=>new Set())
  const [basis,choose]=useState(null),[additional,more]=useState(adjust)
  const [pending,wait]=useState(false)
  const [issue,report]=useState(''),[ask,confirm]=useState(null),[name,rename]=useState('')
  const root=useRef(null),lock=useRef(false)
  const [node,highlight]=useState(null),[replay,review]=useState(null),[started,tell]=useState(null)
  const [view,inspect]=useState(null),[showHistory,expandHistory]=useState(false)
  const [peek,peekExecution]=useState(false)
  const [archive,loadArchive]=useState(null)
  const [linkKey,setLinkKey]=useState('')
  const [historyPage,pageHistory]=useState(null),[linking,showLinker]=useState(null)
  const [reviewed,markReviewed]=useState(null),[stepOption,chooseStepwise]=useState(null)
  const [feedback,advise]=useState(''),[proposal,propose]=useState(null),[sample,chooseSample]=useState(null)
  const [materials,showMaterials]=useState(null),[draftChange,changeStage]=useState(null)
  const [assessment,assess]=useState(null)
  const stageRequest=useRef(0)
  const [previewNode,selectPreview]=useState(null)
  const previewBox=useRef(null)
  const kinds=[['general','一般'],['develop','开发'],['fix','修复'],['verify','验证'],['review','评审']]
  const w=chain?.workflow
  const [backToken,askBack]=useState(null),[destination,selectTarget]=useState(null)
  // A new selection, edit or cancellation invalidates handlers from the
  // previous local form, even when the server's plan version is unchanged.
  const request=ask||replay||draftChange||assessment||backToken
  const displayed=useRef(request)
  const commit=typeof onLayout==='function'?onLayout:useEffect
  commit(()=>{
    displayed.current=request
    return ()=>{displayed.current=null}
  },[request])
  const stepwise=!!w&&!w.tasks.length&&(stepOption&&stepOption.version===w.version?stepOption.checked:w.policy?.stepwise??!!w.stepwiseDefault)
  const people=data.members.filter(a=>a.enabled)
  const memberLimit=16
  const who=id=>id?data.members.find(a=>a.id===id)?.name||'原成员':'空闲成员领取'
  const DecisionButton=dialog&&typeof TeamButton146!=='undefined'?TeamButton146:'button'
  const decision=dialog&&typeof decisionButton146==='function'?decisionButton146:btn
  const claim=(label,fn,secondary=false,disabled=false)=>decision(label,fn,secondary?'at9-link':'at9-action',pending||disabled)
  const input=(label,value,change,maxLength=100)=>h('input',{'aria-label':label,placeholder:label,maxLength,value,
    disabled:pending,onChange:e=>change(e.target.value)})
  const area=(label,value,change,maxLength,rows=3)=>h('textarea',{'aria-label':label,placeholder:label,maxLength,rows,
    value,disabled:pending,onChange:e=>change(e.target.value)})
  const tick=(label,on,change,disabled=false)=>dialog&&typeof teamUi146!=='undefined'&&teamUi146.Checkbox?
    h(teamUi146.Checkbox,{label,checked:on,disabled:pending||disabled,onChange:change}):
    h('label',null,h('input',{type:'checkbox',checked:on,disabled:pending||disabled,onChange:e=>change(e.target.checked)}),label)
  const clear=()=>{edit(null);confirm(null);report('');highlight(null);review(null);tell(null);choose(null);peekExecution(false)}
  useEffect(()=>{
    if(!adjust||!w||graphOnly)return
    more(true)
    const frame=requestAnimationFrame(()=>{
      const section=root.current?.querySelector?.('.at143-edit')
      if(section){section.open=true;section.scrollIntoView?.({block:'nearest'})}
    })
    return ()=>cancelAnimationFrame(frame)
  },[w?.id,adjust,graphOnly])
  useEffect(()=>{
    if(!focus||!w||focus!==w.id)return
    const timer=requestAnimationFrame(()=>root.current?.scrollIntoView?.({block:'nearest'}))
    return ()=>cancelAnimationFrame(timer)
  },[focus,nav,w?.id])
  const act=async body=>{
    if(lock.current)return false
    const stepCommand=['stageChange','stageCheck','notifyStage','followStep','pauseStep','acceptStep','backStep','advanceStep','finishStep'].includes(body.op)
    lock.current=true;wait(true);report('')
    try{
      const creating=['draft','use'].includes(body.op)
      const result=await api('groupWorkflow',{...body,...(body.fileTicket||body.fileWaits)&&{fileRecovery:true},...creating&&origin&&{anchor:origin.key,anchorVersion:origin.version??0},
        session:sid,team:data.team,bindingId:data.bindingId,confirmed:true})
      if(result?.fileReview||result?.fileBlock){
        await refresh(sid,true)
        openFileReview(sid,activeFlow75(sid,data),result)
        return
      }
      if(stepCommand&&body.op!=='backStep')askBack(null)
      if(body.op==='stageChange')changeStage(null)
      if(['stageCheck','notifyStage','stageChange'].includes(body.op))assess(null)
      if(body.op==='rerun'&&(result.id!==body.id||!(result.version>body.version)))
        throw Error('未能确认重跑结果，请刷新计划查看当前进度。')
      if(stepCommand){
        changeView(null)
        if(body.op!=='finishStep')requestAnimationFrame(()=>root.current?.querySelector?.('.at97-stage')?.scrollIntoView?.({block:'nearest'}))
      }
      else if(body.op==='removeTemplate')confirm(null)
      else clear()
      if(['applyRevision','confirm','rerun','discard'].includes(body.op)){inspect(null);expandHistory(false)}
      if(['linkTurn','unlinkTurn'].includes(body.op))changeView({phase:body.phase})
      if(body.op==='applyRevision'){propose(null);advise('')}
      if(body.op==='rerun'){
        tell('已提交重跑 · '+replay.preview.affected.map(t=>t.id).join('、')+'。历史交付已保留。')
      }
      await refresh(sid,true)
      if((body.afterAccept||['confirm','advanceStep','finishStep','resumePending'].includes(body.op))&&
         typeof activeFlow75==='function'&&typeof deliveryMenus!=='undefined'){
        const live=activeFlow75(sid,data)
        const current=live?.bindingId===data.bindingId&&live.workflows?.find(p=>p.id===body.id)
        const snapshot=current?.snapshot
        // The composer already shows the current step. A timed toast can
        // still ask for review after the user has accepted that step.
        const stepPrompt=dialog&&snapshot?.todos?.length===1&&['review','advance','archive'].includes(snapshot.todos[0].kind)
        if(snapshot&&!stepPrompt&&typeof right!=='undefined'&&right?.mounted.getSnapshot()===sid){
          const title=current.focus?.stage||snapshot.step||current.goal
          try{deliveryMenus?.notify?.(title+' · '+snapshot.reason,snapshot.state!=='stopped'&&!snapshot.todos?.some(t=>t.kind==='failed'))}catch{}
        }
      }
      if(body.op==='backStep')askBack(null)
      if(creating)onSaved(result.id)
      else if(body.afterAccept||['confirm','discard','finishStep','advanceStep','skip','resumePending'].includes(body.op))done?.()
    }catch(e){
      const error=e.message||'操作未完成，请刷新原计划。'
      if(body.op==='rerun'){
        review({...replay,preview:null,error})
        refresh(sid,true)
      }else{
        report(error)
        if(stepCommand)refresh(sid,true)
      }
      return false
    }
    finally{lock.current=false;wait(false)}
  }
  const action=(op,plan=w)=>({op,id:plan?.id,version:plan?.version})
  const ticket=plan=>JSON.stringify([plan.id,plan.version,plan.focus?.phase,plan.focus?.revision,plan.focus?.stamp])
  // The sticky composer can cover the middle of a narrow conversation
  // when its approval card opens. Reveal the explanation above the card.
  const showInChat=selector=>{
    if(dialog)requestAnimationFrame(()=>root.current?.querySelector?.(selector)?.scrollIntoView?.({block:'start',behavior:'instant'}))
  }
  const askPlan=request=>{confirm(request);showInChat('.at143-plan-request')}
  // ApprovalCard has a fixed reject action. Only use it for an explicit
  // confirmation whose negative result cancels this local request. Keep
  // independent choices (edit, skip, review only, advance) as buttons.
  const consent=({key,title,allowLabel,allow,reject,description,disabled=false,cancel='取消',back=false,valid,buttonClass=''})=>{
    const fallback=box('at9-links at143-confirm-row',claim(cancel,reject,true),
      decision(back&&pending?'回退中…':allowLabel,allow,'at9-primary'+(back?' at143-confirm-back':'')+buttonClass,pending||disabled))
    if(!offer.approval||!dialog||!w||!data.canPost||disabled||w.held)
      return offer(fallback)
    const token=ticket(w)
    const ready=()=>{
      if(pending||lock.current||displayed.current!==request)return false
      const room=activeFlow75(sid,data),plan=room?.workflows?.find(row=>row.id===w.id)
      return !!room?.canPost&&room.leader===data.leader&&!!plan&&!plan.archived&&!plan.held&&
        plan.anchor===w.anchor&&ticket(plan)===token&&(!valid||valid(plan,room))
    }
    return offer(offer.approval({key:[token,...key],title,description,allowLabel,ready,
      allow:()=>ready()&&allow(),reject:()=>ready()&&reject()},fallback))
  }
  const executors=people.filter(m=>m.id!==data.leader)
  const skippable=plan=>plan.state==='draft'&&plan.draft.length>0&&!plan.tasks.length&&!plan.basis&&
    !plan.policy?.fromQuestion&&plan.anchor.startsWith('u:')&&!plan.held
  const canSkip=w&&skippable(w)&&executors.length>0
  const skipPreview=()=>{
    const member=executors.find(m=>m.id===w.draft[0].member)||executors[0]
    const text=[w.goal,...(w.editTasks||w.draft).map(t=>[t.id+' · '+t.task,...(t.duties||[]),t.after.length?'前置步骤 '+t.after.join('、'):'',
      ...t.acceptance.map(a=>'验收要求 · '+a)].filter(Boolean).join('\n'))].join('\n\n')
    askPlan({...action('skip'),member:member.id,memberRevision:member.revision,text})
  }
  const skipping=ask?.op==='skip'
  const skipForm=()=>{
    const current=executors.find(m=>m.id===ask.member)
    const valid=(plan,room)=>skippable(plan)&&room.canPost&&room.groupDelegate&&room.members.some(m=>
      m.id===ask.member&&m.id!==room.leader&&m.enabled&&m.revision===ask.memberRevision)
    const stale=w.id!==ask.id||w.version!==ask.version||!valid(w,data)
    const cancel=()=>confirm(null)
    return box('at26-fields at9-approval at143-plan-request',h('strong',null,'本次跳过计划'),
      box('at9-subtle','整项交给一位成员。确认后移除这份草案，会话设置保持不变。'),
      h('select',{'aria-label':'本次执行成员',value:ask.member,disabled:pending,onChange:e=>{
        const m=executors.find(a=>a.id===e.target.value)
        if(m)confirm({...ask,member:m.id,memberRevision:m.revision})
      }},...executors.map(m=>h('option',{key:m.id,value:m.id},m.name))),
      area('本次完整要求',ask.text,text=>confirm({...ask,text}),16000,5),
      stale&&box('at9-error','计划或成员已变化，请返回后重新选择。'),
      ask.text.length>16000&&box('at9-error','合并后的要求超过 16000 字，请精简后再委派。'),
      data.approval&&box('at9-subtle','仍需团队审批。'),
      offer.approval&&claim('返回计划',cancel,true),
      consent({key:['skip',ask.member,ask.memberRevision],title:'跳过本次计划，委派给「'+current?.name+'」？',
        description:'确认后移除草案。拒绝后保留草案，不会委派。',allowLabel:'确认委派',
        disabled:stale||!ask.text.trim()||ask.text.length>16000,valid,allow:()=>act(ask),reject:cancel,
        cancel:offer.approval?'取消委派':'返回计划'}))
  }
  const tasks=w?[...w.tasks,...w.draft]:[]
  const relations=workflowRelations(tasks,node)
  // Build this only if a graph actually uses the snapshot. Keep duplicate
  // run rows in order so the original workflow, node and thread checks apply.
  let rowsByRun
  const projectRows=run=>{
    if(!rowsByRun){
      rowsByRun=new Map()
      for(const p of data.projects){
        if(!rowsByRun.has(p.run))rowsByRun.set(p.run,[])
        rowsByRun.get(p.run).push(p)
      }
    }
    return rowsByRun.get(run)
  }
  const projectOf=(t,run)=>run&&projectRows(run)?.find(p=>(!p.workflow||p.workflow===w.id)&&
    (!p.node||p.node===t.id)&&(run!==t.run||!t.thread||t.thread===p.thread))
  const record=(t,run,beforeOpen)=>{
    const p=projectOf(t,run)
    return p?.sessionId?btn('成员会话 ↗',()=>{beforeOpen?.();openSource(p)},'at9-link at37-original'):null
  }
  const preview=async(t,v,includeSource=false,note='',recheck=false)=>{
    if(lock.current||!v.available)return
    const body={...action('previewRerun'),session:sid,team:data.team,bindingId:data.bindingId,run:v.run,includeSource}
    const frame={...body,node:t.id,head:t.run,ordinal:v.ordinal,quality:t.quality?.version,note,recheck}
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
    if(replay)previewBox.current?.scrollIntoView?.({block:dialog?'start':'nearest'})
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
  const versionStamp=v=>JSON.stringify([v?.run,v?.ordinal,v?.status,v?.current,v?.available,v?.excerpt,v?.files])
  const rerunBox=()=>{
    const {preview:p,includeSource,note,error,node,ordinal,run,recheck}=replay
    const t=w.tasks.find(row=>row.id===node),v=t?.versions?.find(row=>row.run===run)
    const matches=plan=>{
      const task=plan.tasks.find(row=>row.id===node),source=task?.versions?.find(row=>row.run===run)
      if(plan.id!==replay.id||plan.version!==replay.version||task?.run!==replay.head||!source?.available||
         source.ordinal!==ordinal||recheck&&(!includeSource||!source.current||!recoverableQuality(task)||
           task.quality.version!==replay.quality))return false
      if(!p)return true
      if(versionStamp(source)!==versionStamp(p.source))return false
      return p.affected.every(x=>{
        const step=plan.tasks.find(row=>row.id===x.id)
        return step?.run===x.run&&versionStamp(step.versions?.find(row=>row.run===x.run))===versionStamp(x)
      })
    }
    const stale=!matches(w)
    const valid=(plan,room)=>room.canPost&&room.groupDelegate&&!plan.draft.length&&!plan.held&&matches(plan)
    const ready=!!p?.token&&!p.blocked&&valid(w,data)
    const submit=()=>ready&&act({...action('rerun'),run,includeSource,token:p.token,note:note.trim()})
    return h('div',{className:'at42-preview at26-fields',ref:previewBox,'aria-label':'确认重跑范围'},
      box('at9-row',h('strong',{className:'at9-fill'},'重跑范围 · '+node+' 第 '+ordinal+' 版'),
        claim('重新预览',()=>preview(t,v,includeSource,note,recheck),true,!v?.available||recheck&&(!v.current||!recoverableQuality(t)))),
      recheck?h('strong',null,'重新执行可能重复已完成的操作，请先核对范围。'):
        tick('连本步一起重做',includeSource,on=>preview(t,v,on,note),!v?.available),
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
      area(recheck?'补充信息或核验方法':'重跑说明（可选）',note,value=>review({...replay,note:value}),2000,2),
      consent({key:['rerun',node,run,ordinal,includeSource,recheck],title:'按 '+node+' 第 '+ordinal+' 版重跑'+(includeSource?'本步及相关下游':'已执行的下游')+'？',
        description:'将产生新的模型调用。拒绝后取消本次重跑。',buttonClass:' at42-confirm',
        allowLabel:'确认重跑'+(ready?' '+p.affected.length+' 步':''),disabled:!ready,valid,allow:submit,reject:()=>review(null)}))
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
    edit({op,id:existing?.id,version:existing?.version,goal:existing?.goal||form?.goal||basis?.task||'',autoRepair:existing?.autoRepair??form?.autoRepair??false,
      stepwise:existing?stepwise:form?.stepwise,prior:existing?.tasks||[],
      tasks:draft?draft.map(t=>({...t,after:t.after||[],acceptance:(t.acceptance||[]).join('\n'),tools:(t.tools||[]).join(' ')})):
        [blank(existing?.tasks||[])]})
    confirm(null);report('')
  }
  const change=patch=>edit({...form,...patch})
  const update=(row,patch)=>change({tasks:form.tasks.map(t=>t===row?{...t,...patch}:t)})
  const assignments=t=>{
    const ids=t.members
    const options=[['','待办池 · 空闲成员领取'],['$group','多人协作 · 并行交付'],...people.map(a=>[a.id,a.name+' · '+a.model])]
    const toggle=(id,on)=>{
      if(on&&(ids.length>=memberLimit||ids.includes(id)))return
      const next=on?[...ids,id]:ids.filter(x=>x!==id)
      update(t,{members:next,duties:next.map(x=>t.duties?.[ids.indexOf(x)]||'')})
    }
    return box('at26-fields',opts(options,ids?'$group':t.member,member=>{
      if(member==='$group')update(t,{member:'',members:t.member?[t.member]:[],duties:t.member?['']:[]})
      else update(t,{member,members:undefined,duties:undefined})
    },t.id+' 执行成员'),ids&&box('at26-fields at65-assign',
      box('at9-subtle','每步可选 2 至 '+memberLimit+' 人。每人独立交付，全部通过验收后再进入下游。'),
      ...people.map(m=>{
        const i=ids.indexOf(m.id)
        return h('div',{key:m.id,className:'at65-person'},
          tick(m.name,i>=0,on=>toggle(m.id,on),i<0&&ids.length>=memberLimit),
          i>=0&&area(t.id+' · '+m.name+' 的个人分工（可选）',t.duties?.[i]||'',value=>
            update(t,{duties:ids.map((_,j)=>j===i?value:t.duties?.[j]||'')}),2000,2))
      }),
      ids.length>=memberLimit&&box(ids.length>memberLimit?'at9-error':'at9-subtle',
        ids.length>memberLimit?'超出单步人数上限，请取消部分勾选。':'已达到单步人数上限，可取消勾选后换人。'),
      ids.some(id=>!people.some(m=>m.id===id))&&box('at9-error','原协作成员不可用，请重新选择。',
        claim('清除成员',()=>update(t,{members:[],duties:[]}),true)),
      ids.length>1&&box('at9-subtle','已选 '+ids.length+' 人。建议分别说明负责的文件和范围，避免重复写入。')))
  }
  const save=()=>act({op:form.op,id:form.id,version:form.version,goal:form.goal,autoRepair:form.autoRepair,
    ...basis?{fromRun:basis.run,stamp:basis.stamp}:{},
    ...!form.prior.length&&form.stepwise!==undefined&&{stepwise:form.stepwise},
    tasks:form.tasks.map(t=>({...t,acceptance:t.acceptance.split('\n').map(s=>s.trim()).filter(Boolean),tools:t.tools.split(/[\s,，]+/).filter(Boolean)}))})
  const editor=()=>{
    const all=[...form.prior.filter(t=>!t.stageId||t.id===t.stageId),...form.tasks]
    const used=form.prior.length+form.tasks.reduce((count,t)=>count+(t.members?.length||1),0)
    const invalid=used>planCapacity||form.tasks.some(t=>t.members&&(t.members.length<2||t.members.length>memberLimit||t.members.some(id=>!people.some(m=>m.id===id))))
    const stale=form.id&&!plans.some(x=>x.id===form.id&&x.version===form.version)
    const valid=form.goal.trim()&&form.tasks.every(t=>t.task.trim()&&(t.kind==='general'||t.acceptance.trim()))
    const saveButton=!form.id&&data.groupDelegate===false&&data.workspaceId&&configure?
      h(DecisionButton,{type:'button',className:'at9-primary at144-grant',title:'保存草案需要负责人委派权限',onClick:configure},'设置委派权限'):
      decision('保存草案',save,'at9-primary',pending||data.groupDelegate===false||invalid||stale||!valid)
    const goal=(title,placeholder,value,write,maxLength)=>h('textarea',{'aria-label':title,placeholder,rows:1,value,maxLength,
      disabled:pending,onChange:e=>write(e.target.value)})
    return box('at26-fields at144-editor',
      form.id&&h('strong',null,form.prior.length?'追加待确认步骤':'编辑计划草案'),
      form.prior.length?box('at9-plain',form.goal):goal('本次总目标','希望完成什么？',form.goal,goal=>change({goal}),2000),
      ...form.tasks.map((t,i)=>h('div',{key:t.id,className:'at144-step at26-fields'},
        box('at9-row at144-assignment',
          h('strong',null,'步骤 '+(i+1+form.prior.length)),
          assignments(t),
          h('button',{type:'button',className:'at9-link at144-options','aria-expanded':expandedSteps.has(t.id),
            onClick:()=>setExpandedSteps(last=>{
              const next=new Set(last)
              if(next.has(t.id))next.delete(t.id)
              else next.add(t.id)
              return next
            })},'步骤设置',glyph(expandedSteps.has(t.id)?'down':'chev')),
          form.tasks.length>1&&claim('移除',()=>change({tasks:form.tasks.filter(x=>x!==t).map(x=>({...x,after:x.after.filter(id=>id!==t.id)}))}),true)),
        goal(t.id+(t.members?' 共同要求':' 要求'),'这一步需要做什么？',t.task,task=>update(t,{task}),4000),
        (t.after.length>0||t.kind!=='general'||t.phase)&&box('at9-subtle',
          [t.phase&&'阶段 '+t.phase,t.after.length>0&&'等待 '+t.after.join('、'),
            t.kind!=='general'&&(t.acceptance.trim()?'已填验收条件':'请在步骤设置中填写验收条件')].filter(Boolean).join(' · ')),
        expandedSteps.has(t.id)&&box('at26-fields at144-advanced',
        h('details',null,h('summary',null,'所属计划步骤 · '+(t.phase||t.id)),
          box('at9-subtle','多个动作填写同一个步骤编号，在下方选择前置动作。留空时单独成步。'),
          input('步骤编号',t.phase||'',phase=>update(t,{phase}),32),
          input('步骤目标',t.phaseTitle||'',phaseTitle=>update(t,{phaseTitle}),120)),
        opts(kinds,t.kind,kind=>update(t,{kind}),t.id+' 任务类型'),
        area('验收条件，每行一项'+(t.kind==='general'?'（可选）':''),t.acceptance,acceptance=>update(t,{acceptance}),6000,2),
        all.length>1&&h('details',{open:t.after.length>0||undefined},
          h('summary',null,'等待前置步骤 · '+(t.after.join('、')||'无')),
          ...all.filter(x=>x!==t).map(x=>h('div',{key:x.id},tick(x.id+' · '+x.task.slice(0,45),t.after.includes(x.id),
            on=>update(t,{after:on?[...t.after,x.id]:t.after.filter(id=>id!==x.id)}))))),
        h('details',null,h('summary',null,'模型与授权筛选'+(t.model||t.tools?' · 已设置':'')),
          input('指定模型名（可选）',t.model,model=>update(t,{model}),240),
          input('必要工具名，空格分隔（可选）',t.tools,tools=>update(t,{tools}),1600))))),
      used>=planCapacity&&box(used>planCapacity?'at9-error':'at9-subtle','已安排 '+used+' 项分工，最多 '+planCapacity+' 项。'),
      data.groupDelegate===false&&(!data.workspaceId||!configure||form.id)&&box('at9-error','请先设置委派权限，再保存草案。'),
      stale&&box('at9-error','原计划已有更新。请取消后查看最新版本。'),
      box('at9-row at144-foot',
        used<planCapacity&&claim('＋ 添加步骤',()=>change({tasks:[...form.tasks,blank(all)]}),true),
        !form.prior.length&&tick('逐步验收',form.stepwise??!!data.dispatchPolicy?.stepwise,stepwise=>change({stepwise})),
        !form.prior.length&&h('span',{title:'验证或评审未通过时，允许自动追加一次修复与复审'},
          tick('自动修复一次',!!form.autoRepair,autoRepair=>change({autoRepair}))),
        !form.id&&saveButton),
      form.tasks.length>1&&box('at9-subtle',new Set(all.map(phaseOf)).size+' 步 · '+used+' 项分工 · 同时最多执行 3 项'),
      form.id&&offer(box('at9-links',saveButton,claim('取消',()=>edit(null),true))))
  }
  const step=(t,draft=false)=>{
    const project=projectOf(t,t.run),r=relations.get(t.id)
    const status=draft?t.reason||'待确认':t.supersededBy?'已转复审':t.reason||project?.receipt?.label||statusName(t.status)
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
      q?.previous&&h('details',null,h('summary',null,'原验收记录 · '+(q.previous.status==='failed'?'未通过':'待补充证据')),
        ...q.previous.criteria.map((c,i)=>h('div',{key:i,className:'at9-plain'},c.item+' · '+(c.evidence||'未提供依据')))),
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
              disabled:pending||!data.groupDelegate||!!ask||!!stepEditing||backing,onClick:()=>preview(t,v)},'从此版重跑'))))))
  }
  const [form,edit]=useState(()=>!chain&&!graphOnly?{op:'draft',goal:(origin?.text||'').trim().slice(0,2000),
    autoRepair:false,prior:[],tasks:[blank([])]}:null)
  const prior=w?.basis||basis
  const readBasis=async run=>{
    if(lock.current)return
    lock.current=true;wait(true);report('');choose(null)
    try{
      const ref=await api('groupWorkflow',{session:sid,team:data.team,bindingId:data.bindingId,op:'basis',run})
      if(ref.run!==run||!ref.stamp)throw Error('交付已变化，请刷新后重试。')
      choose(ref)
      edit(old=>old&&!old.goal.trim()?{...old,goal:ref.task}:old)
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
    act({op:'draft',fromRun:basis.run,stamp:basis.stamp,goal:title+' · '+basis.task,tasks,
      ...form.stepwise!==undefined&&{stepwise:form.stepwise}})
  }
  const draftCount=new Set(w?.draft.map(phaseOf)).size
  const legacy=w?.policy?.unknown&&w.state==='active'
  function draftActions(){
    const disabled=pending||!data.groupDelegate||!!w.basis?.error||!!legacy
    const hint=w.recommendation
    const advice=dialog&&!pending&&!w.held&&hint?.reason&&hint.version===w.version&&
      (hint.action==='edit'||hint.action==='confirm'&&!disabled&&!w.draft.some(t=>t.reason))&&hint
    const title=w.tasks.length?'确认追加':w.basis?'确认后续 '+draftCount+' 步':'确认并启动'
    const submit=()=>act({...action('confirm'),stepwise:w.tasks.length?undefined:stepwise})
    const edit=()=>start('edit')
    const other=[canSkip&&claim('本次跳过计划',skipPreview,true,!data.groupDelegate),
      claim('丢弃草案',()=>askPlan(action('discard')),true)]
    if(!advice)return box('at9-links',btn(title,submit,'at9-primary',disabled),claim('调整分工',edit),...other)
    const option=(name,label,fn,off=false)=>btn(advice.action===name?recommendedOption144(label,advice.reason):label,
      fn,'at143-option at144-answer',off)
    return box('at144-plan-options',
      box('at143-choices',option('confirm',title,submit,disabled),option('edit','调整分工',edit)),
      box('at9-links',...other))
  }
  const graphs=planGraphs(tasks,w,who,projectOf)
  const {stages,totals,live}=graphs
  const overview=view?!!view.plan:!w?.tasks.length
  const pinned=view?.plan?view.phase:view?.phase||(dialog&&w?.focus?.following?w.focus.phase:live?.id)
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
  const context={sid,data,anchor:w?.anchor,workflow:w?.id,brief:graphOnly,manage:graphOnly?undefined:manage}
  const diagramProps={who,projectOf,members:data.members,openSource}
  const briefText=text=>graphOnly&&text?roundExcerpt37(text):text
  const older=!!view?.run&&!group.some(t=>t.run===view.run)||view?.round>0&&view.round<latest
  const requestHistory=!inactive&&(older||latest>1&&(!graphOnly||showHistory))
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
  const inspectingHistory=!!(view?.missing||view?.source&&view.source!==rounds[0]?.source||
    view?.round!=null&&view.round!==rounds[0]?.round||view?.run&&!rounds[0]?.tasks.some(t=>t.run===view.run))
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
      const states=f.tasks.map(t=>workflowState(t,projectRows(t.run)?.[0],f.child?.draft.includes(t)))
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
    const states=work.map(t=>t.pending?['draft','待确认']:executionState140(w,t,projectOf(t,t.run)))
    const state=['error','running','hold','draft','wait','done','review'].map(key=>states.find(a=>a[0]===key)).find(Boolean)
    const label=f.round?'第 '+f.number+' 轮':w.archived?'未执行':'预览分工'
    return h('button',{key:f.round,type:'button',className:'at9-taskTitle at76-round',title:[briefText(about),briefText(result)].filter(Boolean).join('\n'),
      'data-round-open':f.number,onClick:()=>openFrame(f)},
      span('at76-ordinal',label),span('at76-about',...work.map(t=>h('span',{key:t.id,className:'at76-assignment'},
        h('strong',{title:who(t.member)},who(t.member)),span('at76-brief',briefText(t.duty||t.task)))),
        result&&span('at76-brief at9-subtle',briefText(result)),
        stamp&&h('time',{className:'at9-subtle'},format(stamp))),
      state&&h('span',{className:'at76-tone','data-tone':state[0]},state[1]),glyph('chev'))
  }
  // Only the list is paged. Navigation, round numbers and a pinned frame
  // still use the entire timeline, including records outside this page.
  const roundList=items=>{
    const size=20,pages=Math.ceil(items.length/size)
    if(pages<=1)return items.map(roundLine)
    const key=JSON.stringify([w.id,pinned,!!view?.plan])
    const page=historyPage?.key===key?Math.min(pages-1,historyPage.page):0
    const go=delta=>()=>pageHistory({key,page:page+delta})
    return [h('div',{key:'pages',className:'at9-row at19-pages'},
      btn('上一页',go(-1),'at9-link at76-prev',!page),
      span('at9-subtle',(page+1)+' / '+pages),
      btn('下一页',go(1),'at9-link at76-next',page+1===pages)),
      ...items.slice(page*size,(page+1)*size).map(roundLine)]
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
      flowContext:{...context,history:t=>{planView(t.id);expandHistory(true)}}}),
    total&&box('at76-rounds',box('at9-row',h('strong',{className:'at9-fill'},pinned+' · '+briefText(total.task)),
      span('at9-role',count?'共 '+count+' 轮':w.archived?'未执行':'尚未开始')),
      ...roundList(rounds),graphOnly&&latest>1&&!showHistory&&claim('展开历史轮次',()=>expandHistory(true),true),historyNote))
  const stepAction=(op,extra={})=>act({...action(op),phase:pinned,revision:w.focus?.revision||0,stamp:w.focus?.stamp,...extra})
  const requirements=()=>{
    const phaseLabel=id=>stages.get(id)?.find(t=>t.phaseTitle)?.phaseTitle||id
    const history=w.requirements
    if(!history)return null
    const current=(history.current||[]).flatMap(c=>(c.items||[]).map(x=>({part:x,c})))
    const labels={replaced:'已更新',revoked:'已撤销',revoke:'撤销记录',duplicate:'已合并'}
    const priorItem=(x,i)=>h('li',{key:i},x.text,labels[x.state]&&span('at139-tag',labels[x.state]))
    const source=history.original&&data.group.find(m=>m.key===history.original&&m.mine&&!m.deleted&&!m.edited)
    return h('details',{className:'at63-graph','data-requirement-history':''},
      h('summary',null,'需求记录 · 用户变更 '+history.changes.length+' · 负责人建议 '+history.advice.length),
      box('at26-fields',
        Array.isArray(history.current)&&history.changes.length>0&&h('section',{className:'at139-current','data-current-conditions':current.length},
          h('strong',null,current.length?'当前有效的补充要求 · '+current.length:'当前没有生效的补充要求'),
          ...current.map(({part,c})=>h('div',{className:'at139-item',key:part.id||c.seq+'.'+part.index},
            h('span',{className:'at139-code'},part.id||'#'+c.seq),
            h('div',null,box('at9-plain',part.text),
              box('at9-subtle',[phaseLabel(c.from||c.phase),'变更 #'+c.seq,c.receivedBy?.length?'已签收 '+c.receivedBy.length+' 项分工':''].filter(Boolean).join(' · '))),
            c.sourceKey&&btn('原话',()=>locate43(sid,data,c.sourceKey),'at9-link')))),
        h('strong',null,'原要求 · 计划版本 '+history.version),
        source?box('at9-plain',source.text):box('at9-plain',w.goal),
        ...history.tasks.map(t=>h('div',{className:'at9-subtle',key:t.id},t.id+' · '+t.task,
          t.acceptance?.length?' · 验收条件 '+t.acceptance.join('、'):'')),
        !!history.acceptances?.length&&h('details',null,
          h('summary',null,'历史验收 · '+history.acceptances.length),
          ...history.acceptances.map(a=>h('div',{className:'at63-prior',key:a.revision},
            h('strong',null,phaseLabel(a.phase)+' · 验收修订 #'+a.revision+' · 计划版本 '+a.planVersion),
            box('at9-subtle',format(a.at)+' · 第 '+a.round+' 轮 · '+a.runs.length+' 项分工'),
            stages.has(a.phase)&&a.round>0&&btn('查看该轮',()=>showRound(a.phase,a.round),'at9-link'),
            ...(a.sources||[]).map((key,i)=>btn('定位依据 '+(i+1),()=>locate43(sid,data,key),'at9-link'))))),
        ...history.changes.map(c=>h('div',{className:'at63-prior',key:c.seq},
          h('strong',null,'用户变更 #'+c.seq+' · '+phaseLabel(c.phase)+(c.planVersion?' · 计划版本 '+c.planVersion:'')),
          c.baseRevision&&box('at9-subtle','基于验收 #'+c.baseRevision+' 修改，保留原验收记录'),
          c.sourceKey&&btn(c.sourceKind==='request'?'定位修改原话':'定位已采纳建议',()=>locate43(sid,data,c.sourceKey),'at9-link'),
          box('at9-subtle',format(c.at)+' · 登记时涉及 '+c.impact.map(phaseLabel).join('、')),
          c.items?.length&&(c.items.length>1||c.items.some(x=>labels[x.state]))?h('ol',{className:'at135-clauses'},...c.items.map(priorItem)):box('at9-plain',c.note),
          c.deliverable&&box('at9-plain','交付物 '+c.deliverable),
          c.condition&&box('at9-plain','补充验收条件 '+c.condition),
          h(ChangeRecipients,{sid,data,w,seq:c.seq,key:JSON.stringify([sid,w.id,w.version,c.seq])}))),
        !w.focus?.following&&impactView(history),
        history.advice.length>0&&box('at9-subtle','最多保留最近 8 条负责人建议。仅预览不会改变分工。'),
        ...history.advice.map((a,n)=>h('div',{className:'at63-prior',key:n},
          h('strong',null,'负责人建议 · 版本 '+a.version+' · '+(a.applied?'已应用到版本 '+a.applied:'未应用')),
          box('at9-subtle',format(a.at)+' · 调整意见 '+a.feedback),box('at9-plain',a.summary||'已生成分工预览。')))))
  }
  const impactKey=(f,it,version)=>JSON.stringify([w.id,w.version,f.phase,f.revision,f.stamp,it.id,it.run,it.seq,version])
  const editing=w&&draftChange?.id===w.id&&draftChange.phase===w.focus?.phase?draftChange:null
  const checking=assessment&&w?.focus?.changeImpact?.some(it=>{
    const t=w.tasks.find(row=>row.id===it.id)
    return t&&impactKey(w.focus,it,projectOf(t,it.run)?.receipt?.version)===assessment.key
  })
  const stepEditing=!!(w?.focus?.following&&w.focus.stageReview&&(checking||editing))
  const backing=!!(backToken&&w?.focus?.following&&w.focus.canBack&&backToken===ticket(w))
  const deciding=!!(ask||replay||backing||stepEditing)
  const impactView=f=>{
    if(!f.changeImpact?.length)return null
    const labels={recheck:'已交付，需重新核对',notify:'执行中，等待签收',kept:'核对后沿用',adjust:'需要调整',
      pending:'未派发，按新要求核对',included:'变更后已派发',unaffected:'不受影响',blocked:'请先核对分工状态'}
    const notice={queued:'提醒已排队',sent:'提醒已提交',delivered:'提醒已送达',done:'补充已处理',cancelled:'提醒已取消'}
    const row=it=>{
      const t=w.tasks.find(t=>t.id===it.id),p=t&&projectOf(t,it.run)
      if(!t)return null
      const version=p?.receipt?.version
      const change=f.changes.find(c=>c.seq===it.seq)
      const key=impactKey(f,it,version)
      const chosen=key===assessment?.key&&assessment
      const choose=choice=>{assess({key,choice,evidence:''});showInChat('.at143-assess-form')}
      const send=()=>stepAction('notifyStage',{seq:it.seq,node:it.id,run:it.run,member:t.member,thread:t.thread,receiptVersion:version})
      const check=()=>stepAction('stageCheck',{seq:it.seq,node:it.id,run:it.run,choice:chosen.choice,evidence:chosen.evidence})
      const canEdit=f.following&&!w.held&&!w.draft.length&&f.notice!=='已归档'
      const available=canEdit&&['recheck','adjust'].includes(it.state)
      const remind=canEdit&&it.state==='notify'&&!it.notice&&change&&version&&p.member===t.member&&p.receipt.actions?.includes('supplement')
      const notifying=chosen?.choice==='notify'
      const label=notifying?'确认提醒':chosen?.choice==='kept'?'确认沿用':'确认需调整'
      return h('div',{key:JSON.stringify([it.seq,it.id,it.run]),className:'at63-prior','data-change-phase':it.phase,'data-change-state':it.state},
        h('strong',null,it.id+' · '+(t.phaseTitle||t.task)),
        box('at9-subtle',[it.seq&&'变更 #'+it.seq,who(t.member),it.notice&&it.state==='notify'?'执行中':labels[it.state],
          it.notice&&(notice[it.notice]||'提醒状态待核对')].filter(Boolean).join(' · ')),
        it.staleProof&&box('at9-error','交付依据有变化，请核对最新版本。'),
        it.evidence&&box('at9-plain',it.evidence),
        box('at9-links',p&&claim('查看分工',()=>openRun(sid,p),true),
          !deciding&&available&&h(DecisionButton,{type:'button','data-change-keep':'',className:'at9-link',disabled:pending,onClick:()=>choose('kept')},'核对后沿用'),
          !deciding&&available&&it.state==='recheck'&&claim('标记需调整',()=>choose('adjust'),true),
          !deciding&&remind&&claim('提醒成员',()=>choose('notify'),true),
          !deciding&&canRevise&&it.state==='adjust'&&claim('带入调整意见',()=>{
            advise([change.note,change.deliverable,change.condition,it.id+' · '+it.evidence].filter(Boolean).join('\n'))
            propose(null)
            requestAnimationFrame(()=>root.current?.querySelector('.at66-proposal textarea')?.focus())
          },true)),
        chosen&&!editing&&!ask&&!replay&&!backing&&box('at26-fields at143-assess-form',
          notifying?box('at9-plain','将以下变更补充到 '+who(t.member)+' 的原分工，可能产生后续调用。无需重派。\n',
            [change?.note,change?.deliverable,change?.condition].filter(Boolean).join('\n')):
            area('核对依据',chosen.evidence,evidence=>assess({...chosen,evidence}),300,2),
          consent({key:['impact',it.seq,it.id,it.run,version,chosen.choice],title:'变更 #'+it.seq+' · '+it.id+' · '+label,
            description:notifying?'拒绝后不会向原成员发送提醒。':'拒绝后取消本次核对，原交付不变。',
            allowLabel:label,allow:notifying?send:check,reject:()=>assess(null),
            disabled:notifying?!remind:!available||chosen.choice==='adjust'&&it.state!=='recheck'||!chosen.evidence.trim(),
            valid:(plan,room)=>plan.focus.following&&plan.focus.changeImpact?.some(row=>
              row.seq===it.seq&&row.id===it.id&&row.run===it.run&&row.state===it.state&&
              (!notifying||!row.notice&&room.projects.some(job=>job.run===it.run&&job.member===t.member&&
                job.thread===t.thread&&job.receipt?.version===version&&job.receipt.actions?.includes('supplement'))))})))
    }
    return h('div',{className:'at26-fields','data-change-impact':''},
      h('strong',null,'变更影响'),box('at9-subtle',f.following?'按步骤依赖核对。沿用记录不代替验收，标记需调整后须核对解决才能确认本步骤。':'按步骤依赖展示新要求的影响。旧版交付需重新核对，成员收到的版本可在签收记录中查看。'),
      ...f.changeImpact.map(row))
  }
  const pendingCheck=f=>f.changeImpact?.some(it=>it.state==='adjust'||it.staleProof)
  const stageControl=()=>{
    const f=w.focus
    if(!data.canPost||!f?.following||w.held==='本次工作已停止')return null
    const token=ticket(w)
    const move=(op,target)=>act({...action(op),phase:f.phase,revision:f.revision,stamp:f.stamp,...(target?{target}:{})})
    const ids=[...new Set(w.tasks.map(t=>t.phase||t.stageId||t.id))]
    const last=w.state==='done'&&!f.returning&&!f.next.length
    const choice=!w.held&&!w.draft?.length&&stepDecision(w)
    const pendingOwner=w.snapshot?.todos?.some(todo=>todo.choice)
    const status=backing?'待确认回退':choice?'变更待确认':f.accepted?(last?'待归档':'待推进'):f.ready?'待验收':w.held?'已暂停':pendingCheck(f)?'需核对变更':'等待交付'
    return box('at97-stage',
      box('at9-row',h('strong',{className:'at9-fill'},'第 '+(ids.indexOf(f.phase)+1)+' / '+ids.length+' 步 · '+f.stage),
        span('at9-role',status)),
      offer(box('at9-links at143-stage-actions',
        (overview||pinned!==f.phase||inspectingHistory)&&claim('返回当前步骤',()=>changeView(null),true),
        f.previous&&!dialog&&!deciding&&claim('回退至'+f.previous.name,()=>askBack(token),true,!f.canBack),
        dialog&&f.previous&&f.canBack&&!deciding&&!choice&&!pendingOwner&&
          h('button',{type:'button',className:'at9-action at143-step-back',disabled:pending,
            onClick:()=>{askBack(token);showInChat('.at143-back-note')}},glyph('backStep'),'回退上一步'),
        choice||pendingOwner||!f.accepted||deciding||w.draft.length||w.held?null:
          last?btn('完成并归档',()=>move('finishStep'),'at9-primary at143-finish',pending):
          continuation||f.next.map(n=>h('button',{key:n.id,type:'button',className:'at9-primary',disabled:pending,
            'data-step-next':n.id,onClick:()=>move('advanceStep',n.id)},dialog?(f.next.length===1?'推进下一步':'推进至 '+n.id):'推进至'+n.name)))),
      choice&&!deciding&&h(IncludeStepQuestion,{sid,data,w,offer,source:choice.source,decision:true,key:token+choice.source}),
      pendingOwner&&box('at9-subtle','请先在原消息下确认补充要求的归属。'),
      dialog&&!choice&&!pendingOwner&&f.next.length>0&&(f.accepted||f.ready)&&box('at9-plain','下一步 · '+f.next.map(n=>n.id+' '+n.name).join('、')),
      !choice&&!backing&&!f.ready&&!f.accepted&&box('at9-subtle','当前步骤交付并验收后可推进。'),
      f.previous&&!f.canBack&&box('at9-subtle','请先处理执行中的任务、审批或计划调整，再回退。'),
      backing&&box('at26-fields at143-back-note',
        box('at9-plain','回退到「'+f.previous.name+'」后需重新验收。保留文件和历史轮次，不自动重跑。'),
        consent({key:['backStep',f.previous.id],title:'回退到「'+f.previous.name+'」？',allowLabel:'确认回退',back:true,
          description:'回退后需重新验收。拒绝后留在当前步骤。',allow:()=>move('backStep',f.previous.id),reject:()=>askBack(null),
          valid:plan=>plan.focus.following&&plan.focus.canBack&&plan.focus.previous?.id===f.previous.id})))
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
    const sheet=materials?.token===token?materials:null
    const inspectSources=async()=>{
      const n=++stageRequest.current
      showMaterials({token,loading:true})
      try{
        const result=await api('groupWorkflow',{...action('stageReport'),phase:f.phase,revision:f.revision,stamp:f.stamp,
          session:sid,team:data.team,bindingId:data.bindingId,confirmed:true})
        if(n===stageRequest.current)showMaterials({token,result})
      }catch(e){if(n===stageRequest.current)showMaterials({token,error:e.message||'未能读取阶段资料，请刷新重试。'})}
    }
    const summary=sheet?.result
    const name='步骤验收单.md',text=()=>stepReviewText(w,items,who,summary)
    const choice=f.following&&stepDecision(w)
    const openSheet=()=>{
      const sheet=root.current?.querySelector('[data-step-review]')
      if(!sheet)return
      if(sheet.open&&f.stageReview&&!summary&&!pending)inspectSources()
      sheet.open=true
      requestAnimationFrame(()=>sheet.scrollIntoView({block:'start'}))
    }
    const canAccept=!choice&&seen&&f.ready&&!!f.stamp&&!pending&&(!f.stageReview||!!summary)
    // A choice is specific to this evidence and this list of destinations.
    // Never carry a previous selection into a new revision or another plan.
    const targets=f.next||[],targetKey=JSON.stringify([token,targets])
    const target=targets.length===1?targets[0]:destination?.key===targetKey&&targets.find(n=>n.id===destination.id)
    const last=!targets.length&&!f.returning&&(w.state==='done'||w.tasks.every(t=>
      t.status==='done'&&!t.reason&&(t.supersededBy||!t.quality||t.quality.status==='passed')||!t.run&&t.status==='cancelled'))
    const combined=last||targets.length>0
    const accept=only=>{
      if(!canAccept||!only&&!last&&!target)return
      return stepAction('acceptStep',{...summary?.stamp&&{materialStamp:summary.stamp},
        ...!only&&(last?{afterAccept:'finish'}:{afterAccept:'advance',target:target.id})})
    }
    const decisions=()=>box('at144-accept',
      targets.length>1&&h('select',{'data-step-target':'','aria-label':'选择下一步',value:target?.id||'',disabled:!canAccept,
        onChange:e=>selectTarget({key:targetKey,id:e.target.value})},
        h('option',{value:''},'请选择下一步'),
        ...targets.map(n=>h('option',{key:n.id,value:n.id},n.id+' · '+n.name))),
      box('at144-accept-buttons',
        combined&&h('button',{type:'button',className:'at9-primary','data-step-accept':'',
          disabled:!canAccept||!last&&!target,onClick:()=>accept(false)},
          !sheet?.loading&&glyph('check'),sheet?.loading?'正在核对资料…':last?'验收并完成':'验收并继续'),
        h('button',{type:'button',className:combined?'at9-link':'at9-primary','data-step-only':'',
          disabled:!canAccept,onClick:()=>accept(true)},'仅验收')))
    const staleChange=editing&&editing.token!==ticket(w)
    const set=(key,value)=>changeStage({...editing,[key]:value})
    const impact=f.impact?.slice(1)||[]
    const status=!f.following?'已暂停归入':f.accepted?'已验收':f.ready?'待验收':pendingCheck(f)?'需核对变更':'等待交付'
    const hint=!f.following?'新消息暂不归入，已启动的任务继续执行。后续步骤仍需验收并明确推进。':
      f.accepted?followHint:pendingCheck(f)?'请在下方变更影响中逐项核对需调整或已变化的交付。':!f.ready?'暂停归入只影响新消息，不会启动后续步骤。':
      !seen?'请展开验收单，核对最新交付。':!combined?'暂时没有可推进的步骤，可以先验收本步。':
      last?'全部交付核对无误后可完成计划。':targets.length>1?'请选择要继续的步骤，或仅验收本步。':'选择仅验收时，计划会等待你推进。'
    if(backing)return null
    const canReview=data.canPost&&!w.held&&!w.draft.length&&!choice&&!w.snapshot?.todos?.some(todo=>todo.choice)&&
      !deciding&&f.following&&!f.accepted&&f.ready
    return box('at26-fields at-step-review',
      box('at9-row',h('strong',{className:'at9-fill'},'验收文件 · '+status),
        !deciding&&(f.following?claim('暂停归入',()=>stepAction('pauseStep'),true):
          claim('继续归入',()=>stepAction('followStep'),true,!!w.held))),
      f.notice&&box('at9-error',f.notice),
      !choice&&!deciding&&f.following&&f.accepted&&box('at75-guide','可在上方操作，也可'+advanceHint(w)),
      !choice&&!deciding&&box('at9-subtle',hint),
      f.stageReview&&box('at26-fields at100-stage',
        box('at9-row',h('strong',{className:'at9-fill'},'阶段资料和影响'),
          claim(sheet?.loading?'核对中…':summary?'重新核对':'核对资料',inspectSources,true,sheet?.loading),
          f.following&&!deciding&&!choice&&claim('登记变更',()=>{changeStage({id:w.id,phase:f.phase,token:ticket(w),note:'',condition:'',deliverable:''});showInChat('.at143-change-form')},true)),
        box('at9-subtle',impact.length?'涉及后续步骤 · '+impact.map(i=>i.id+' '+i.name+(i.started?'（已有执行）':'')).join('、'):'无依赖本阶段的后续步骤'),
        sheet?.error&&box('at9-error',sheet.error),
        summary&&h('details',{key:summary.stamp,open:summary.drift||summary.partial||summary.items.some(x=>x.status!=='current')||undefined},
          h('summary',null,'引用 '+summary.items.length+' 条 · 版本变化 '+summary.items.filter(x=>x.status==='changed').length+
            ' · 不可用 '+summary.items.filter(x=>x.status==='unavailable').length),
          summary.drift&&box('at9-error','与上次验收时的资料不一致，请核对受影响的步骤。'),
          summary.partial&&box('at9-error','仅列出最近 200 条引用，其余请在分工资料中核对。'),
          ...summary.items.map(x=>h('div',{key:x.id,className:'at9-plain'},x.node?x.node+' · ':'',x.name,x.version?' · '+x.version:'',
            x.status==='changed'?' → '+x.current:x.status==='current'?x.read?' · 已读':x.provided?' · 已提供':' · 仅定位':'',
            x.downstream?.length?' · 核对下游分工 '+x.downstream.join('、'):'')),
          ...summary.edges.map((e,i)=>h('div',{key:i,className:'at9-subtle'},e.from,' → ',e.to,' · ',e.kind,' · ',e.confidence))),
        f.changes?.length>0&&h('details',null,h('summary',null,'需求变更 · '+f.changes.length),
          ...f.changes.map(c=>h('div',{className:'at9-plain',key:c.seq},'#'+c.seq+' · '+c.from+' · '+format(c.at)+'\n'+
            [c.note,c.deliverable&&'交付 '+c.deliverable,c.condition&&'核对 '+c.condition].filter(Boolean).join('\n')))),
        impactView(f),
        editing&&box('at26-fields at143-change-form',area('变更内容与原因',editing.note,v=>set('note',v),16000),
          input('预期交付物（可选）',editing.deliverable,v=>set('deliverable',v),180),
          area('补充验收条件（可选）',editing.condition,v=>set('condition',v),300,2),
          box('at9-subtle','保存后需重新验收，后续相关分工按权限获取变更。已派任务不会重跑，可单独提醒执行中的成员。'),
          staleChange&&box('at9-error','步骤已更新，请核对最新交付后重新登记。'),
          consent({key:['stageChange'],title:'保存「'+f.stage+'」的变更？',allowLabel:'保存变更',
            description:'拒绝后丢弃本次未保存的变更，原计划不变。',cancel:'取消变更',reject:()=>changeStage(null),
            disabled:staleChange||!editing.note.trim(),valid:plan=>plan.focus.following&&plan.focus.stageReview,
            allow:()=>stepAction('stageChange',{note:editing.note,condition:editing.condition,deliverable:editing.deliverable})}))),
      ...files.map(item=>h(DeliveryFiles,{key:item.key,sid,data,item})),
      h('details',{key:token,'data-step-review':'',onToggle:e=>{if(e.currentTarget.open){markReviewed(token);if(f.stageReview)inspectSources()}}},
        h('summary',null,name),
        seen&&h('div',{className:'at-step-preview',tabIndex:0,'aria-label':'步骤验收单预览'},
          deliveryBody({f:{name},mode:'markdown',text:stepReviewText(w,items,who,summary,reviewText)}))),
      box('at9-row',btn('下载验收单',()=>downloadQa(name,text()),'at9-link',f.stageReview&&!summary),span('at9-fill'),
        canReview&&offer(dialog&&(!seen||sheet?.error)?
          btn(sheet?.error?'重新核对验收单':'查看验收单',openSheet,'at9-primary at143-open-review',pending||!f.ready||sheet?.loading):
          decisions())))
  }
  const turnActions=(frame,past)=>{
    if(!data.canPost||!w.canLinkTurns||!group.some(t=>w.tasks.includes(t))||w.focus?.notice==='已归档')return null
    const linkingHere=linking===pinned
    const occupied=linkingHere&&new Set(plans.flatMap(plan=>(plan.turns||[]).map(t=>t.source)))
    const eligible=linkingHere?data.group.filter(m=>m.mine&&!m.deleted&&m.key.startsWith('u:')&&m.key!==w.anchor&&!occupied.has(m.key)).reverse():[]
    const available=!past&&!w.focus&&!w.held
    return box('at26-fields',
      !dialog&&!past&&w.focus?.phase===pinned&&w.held!=='本次工作已停止'&&reviewStep(),
      frame.discussion&&box('at9-subtle','步骤追问 · 仅供回看，不改变验收依据。需要更改要求时，请登记变更。'),
      (available||frame.source)&&box('at9-links',
        available&&claim('持续跟进本步骤',()=>stepAction('followStep')),
        frame.source&&claim('定位到主会话',()=>locate43(sid,data,frame.source,true),true)),
      h('details',{key:pinned,className:'at63-graph',open:linkingHere,
        onToggle:e=>showLinker(e.currentTarget.open?pinned:null)},h('summary',null,'归入历史会话'),
        box('at9-subtle','仅关联这次提问和对应回复，不会重新执行。'),
        linkingHere&&(eligible.length?box('at26-fields',h('select',{'aria-label':'选择历史提问',value:linkKey,style:{width:'100%',minWidth:0},
          onChange:e=>setLinkKey(e.target.value)},h('option',{value:''},'选择本会话中的历史提问'),
          ...eligible.map(m=>h('option',{key:m.key,value:m.key},format(m.time)+' · '+m.text.slice(0,90)))),
          claim('归入本步骤',()=>act({...action('linkTurn'),phase:pinned,source:linkKey}),false,!linkKey)):
          box('at9-subtle','没有其他可归入的提问。')),
        frame.source&&claim('移出本步骤（保留原消息）',()=>act({...action('unlinkTurn'),phase:pinned,source:frame.source,
          ...(w.focus?.phase===pinned?{revision:w.focus.revision,stamp:w.focus.stamp}:{})}),true)))
  }
  const turnDetail=(frame,past)=>{
    const projectOf=(t,run)=>t.hidden?undefined:projectRows(run)?.[0]
    const focus=frame.tasks.find(t=>t.id===node),job=focus&&projectOf(focus,focus.run)
    return box('at26-fields',
      box('at9-row',h('strong',{className:'at9-fill'},'第 '+frame.number+' 轮 · '+(frame.child?'分步计划':frame.tasks.length?'成员委派':'沟通记录')),
        span('at9-subtle',frame.stopped?'已停止':format(frame.created))),
      graphOnly?claim('定位本轮消息',()=>locate43(sid,data,frame.source,true),true):box('at9-plain',frame.title),
      frame.tasks.length>0&&h(WorkflowGraph,{...diagramProps,key:frame.source,projectOf,mode:'step',
        flowContext:graphOnly?{sid,data,anchor:frame.source,workflow:frame.child?.id,source:frame.source,brief:true,past}:undefined,
        plan:frame.child||{draft:[],version:1,goal:frame.title},tasks:frame.tasks,label:past?'历史协作图':'协作图',
        relations:workflowRelations(frame.tasks,node),pick:id=>{inspect({phase:pinned,source:frame.source});highlight(id)}}),
      !graphOnly&&focus&&box('at63-prior',h('strong',null,who(focus.member)),box('at9-plain',focus.duty||focus.task),
        job?.sessionId&&claim('成员会话 ↗',()=>openSource(job),true),
        job?.execution?.monitor&&h(WorkerLog,{key:job.run,sid,data,p:job})),
      ...(graphOnly?[]:frame.replies).map(m=>h('details',{key:m.key,className:'at63-graph'},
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
        h('strong',{className:'at76-brief',title:briefText(title)},briefText(title))),fullPlan()),
      !following&&!w.archived&&w.tasks.length>0&&box('at9-row at76-track',span('at9-fill at9-ell','当前 · '+live.id+(live.totalRounds?' 第 '+live.totalRounds+' 轮':'')),liveButton()),
      past&&claim('返回本步骤最新一轮',()=>changeView({phase:pinned}),true),
      (count>1||rounds.length>1)&&box('at76-rounds',
        h('button',{type:'button',className:'at9-taskTitle at76-expand','aria-expanded':showHistory,'data-flow-history':'',
          onClick:()=>expandHistory(v=>!v)},glyph('clock'),past?'其他轮次':'历史轮次',span('at9-count',Math.max(count-1,rounds.length-1)),
          span('at9-fill'),span('at9-subtle',showHistory?'收起':'展开'),glyph(showHistory?'down':'chev')),
        showHistory&&roundList(rounds.filter(f=>f!==frame)),showHistory&&historyNote),
      frame.source?turnDetail(frame,past):h(WorkflowGraph,{...diagramProps,key:pinned+'-'+frame.round,mode:'step',
        label:(frame.number?'第 '+frame.number+' 轮 · ':'')+(past?'历史协作图':'协作图'),
        flowContext:w.archived?undefined:{...context,past,history:count>1?()=>expandHistory(true):undefined},
        plan:{...w,goal:title,draft:editing},tasks:local,relations:workflowRelations(local,node),pick}),
      !graphOnly&&turnActions(frame,past),
      past&&box('at9-subtle','历史轮次仅供查看，状态随原分工更新。'),
      !graphOnly&&!frame.source&&focused&&(past||w.archived?box('at63-prior',h('strong',null,who(focused.member)),box('at9-plain',focused.duty||focused.task),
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
      !proposal&&box('at9-subtle','可指定步骤和预计写入的具体文件。负责人将根据建议重排步骤与分工。预览期间原计划继续执行。'),
      box('at9-links',claim(pending&&!proposal?'处理中…':proposal?'重新生成':'根据建议生成预览',suggest,true,!feedback.trim()),
        proposal&&claim('放弃预览',()=>propose(null),true)),
      stale&&box('at9-error','原计划已变化，请重新生成。'),
      revised&&box('at26-fields',
        h('strong',null,'负责人建议 · 尚未应用'),box('at9-plain',proposal.goal),proposal.summary&&box('at9-plain',proposal.summary),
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
            !!t.writeScopes?.length&&box('at9-subtle','预计写入范围 · '+t.writeScopes.map(path=>path==='.'?'整个工作区':path).join('、')),
            t.acceptance.length>0&&box('at9-subtle',t.acceptance.join('、'))))),
        !draftOnly&&box('at9-subtle','确认后替换尚未启动的分工并按依赖执行，原审批要求保持有效。'),
        decision(draftOnly?'应用到草案':'确认调整并执行',()=>act({...action('applyRevision'),draftOnly,
          token:proposal.token,goal:proposal.goal,tasks:proposal.tasks}),'at9-primary',pending)))
  }
  const outcomes=w?.state==='done'?w.tasks.filter(t=>t.run&&!t.supersededBy&&!w.tasks.some(x=>x.after.includes(t.id))):[]
  const canRevise=!skipping&&data.canPost&&data.groupDelegate&&!w?.held&&!legacy
  const previewing=canRevise&&proposal&&proposal.id===w?.id&&proposal.version===w?.version
  const execution=()=>tasks.length>0&&(overview?planGraph():detailGraph())
  if(w?.archived)return h('section',{className:'at63-plan at26-fields',ref:root,'data-plan-id':w.id},
    box('at9-subtle',tasks.length?'未执行的历史草案，仅供查阅。':'未执行的历史草案，旧记录没有保存步骤快照。'),execution())
  // The sidebar owns graph state only. Never mount decision forms or
  // long report components here, even in a hidden tab.
  if(graphOnly){
    if(inactive)return null
    if(!w)return null
    return h('section',{className:'at63-plan at26-fields',ref:root,'data-plan-id':w.id,'aria-label':'计划流程图'},
      execution())
  }
  const checks=w?.state==='active'&&!w.archived?w.tasks.filter(recoverableQuality):[]
  const failures=w?.state==='active'&&!w.archived?w.tasks.filter(failedExecution):[]
  const recovery=checks.length>0||failures.length>0
  const compact=dialog&&!additional&&!previewing&&!ask&&!skipping
  // Keep recovery forms mounted so their text and evidence survive. Only
  // the selected confirmation may publish actions to the composer.
  const recoveryOptions=t=>deciding?()=>null:checks.length+failures.length===1?offer:node=>offer(
    box('at143-step-options',h('b',null,'步骤 '+(t.stageId||t.id)+' · '+who(t.member)),node))
  const controls=w?.tasks.length>0&&typeof WorkControls==='function'&&data.canPost&&h(WorkControls,{sid,data,offer:deciding?()=>null:w.held?offer:undefined,anchor:w.anchor})
  const unclaimed=w?.state==='active'&&w.snapshot?.todos?.find(t=>t.node&&!t.run&&t.actions?.includes('resumePending'))
  // The multi-plan switcher can have another plan selected. A button on
  // this plan must only submit the file tickets belonging to this revision.
  const checkPending=()=>{
    if(!w.tasks.some(t=>!t.run&&t.fileTicket))return act(action('resumePending'))
    const target=planContinuations144(data).find(t=>t.w.id===w.id&&t.w.version===w.version)
    if(!target?.fileWaits?.length)return report(target?.reason||'计划已变化，请核对当前待办。')
    return act(continueAction144(target).body)
  }
  const selectedPlan=w&&box('at26-fields at42-flow',
    box('at9-row',h('strong',{className:'at9-fill'},w.goal),span('at9-role','版本 '+w.version)),
    w.tasks.some(t=>t.approvalError)&&box('at9-error',w.tasks.find(t=>t.approvalError).approvalError),
    !deciding&&!w.held&&w.state==='active'&&!w.draft.length&&data.canPost&&w.tasks.some(t=>t.operationApproval)&&
      offer(btn('确认操作授权',async()=>{
        if(lock.current)return
        lock.current=true
        wait(true)
        if(dialog)done?.()
        try{
          const result=await api('operationApproval',{session:sid,team:data.team,bindingId:data.bindingId,id:w.id,version:w.version})
          if(!result?.answered)report('尚未授权，请在当前主会话中核对操作与目标。')
        }catch(e){report(e.message)}
        finally{lock.current=false;wait(false);refresh(sid,true)}
      },'at9-primary',pending)),
    replay&&rerunBox(),
    !deciding&&unclaimed&&dialog&&!legacy&&!w.draft.length&&!w.held&&data.canPost&&box('at9-error',
      unclaimed.reason,offer(continuation||btn(unclaimed.reason?.includes('文件')?'继续计划':'重新检查并继续',checkPending,'at9-primary',pending))),
    !deciding&&legacy&&h('section',{className:'at26-fields at63-prior','data-plan-recovery':''},
      h('strong',null,'请确认旧计划的推进方式'),
      box('at9-plain',w.policy.reason||'缺少旧计划的推进记录。确认前不会派发后续步骤。'),
      box('at9-subtle','逐步验收需要你确认每步交付。自动推进会按依赖继续，仍需原有审批。'),
      w.held?box('at9-error','请先恢复已暂停的工作。'):!data.canPost||!data.groupDelegate?box('at9-error','请先核对团队委派权限。'):
        offer(box('at9-links',claim('逐步验收并继续',()=>act({...action('resumePending'),stepwise:true})),
          claim('按依赖自动继续',()=>act({...action('resumePending'),stepwise:false}))))),
    adjust&&!canRevise&&!legacy&&box('at9-subtle',w.held?'计划已暂停，恢复后可以调整后续步骤。':'请先核对团队委派权限。'),
    !deciding&&!compact&&canRevise&&(dialog?h('details',{className:'at143-edit',open:adjust||proposal?true:undefined},
      h('summary',null,w.tasks.length?'调整后续步骤':'调整计划草案'),revision()):revision()),
    !previewing&&failures.length>0&&h('section',{className:'at143-checks','aria-label':'处理执行失败'},
      h('strong',null,'执行未完成 · '+failures.length),
      box('at9-subtle','下游等待此步骤。重试或改派前请先核对已完成的操作。'),
      ...failures.map(t=>{
        const p=projectOf(t,t.run)
        return h('div',{key:t.run,className:'at143-check'},
          h('strong',null,'步骤 '+(t.stageId||t.id)+' · '+who(t.member)),
          h(ExecutionRecovery143,{sid,data,p,t,plan:w,answerRef,offer:recoveryOptions(t)}))
      })),
    !previewing&&checks.length>0&&h('section',{className:'at143-checks','aria-label':'处理计划验收'},
      (!compact||checks.length>1)&&h('strong',null,'验收待处理 · '+checks.length),
      (!compact||w.held||w.draft.length>0)&&box('at9-subtle',w.held?'请先恢复已暂停的计划。':w.draft.length?'请先处理待确认的草案。':
        w.focus?'通过后按原设置逐步验收。':'通过后按依赖自动继续，其他审批仍然有效。'),
      ...checks.map(t=>{
        const v=t.versions?.find(a=>a.run===t.run&&a.current)
        const canAct=data.canPost&&!w.held&&!w.draft.length
        return h('div',{key:t.run,className:'at143-check'},
          h('strong',null,'步骤 '+(t.stageId||t.id)+' · '+who(t.member)),
          !compact&&box('at9-plain',t.duty||t.task),
          h(RecoveryDetails143,{sid,data,p:projectOf(t,t.run),t}),
          h(QualityReview,{sid,data,p:t,plan:w,offer:recoveryOptions(t),compact:false,disabled:deciding||!canAct||pending,recovery:true}),
          !deciding&&!compact&&canAct&&v?.available&&decision('重新执行本步',()=>preview(t,v,true,'',true),'at9-action',pending||!data.groupDelegate),
          (!v?.available||!data.groupDelegate)&&box('at9-subtle',!v?.available?'当前版本已无法读取，请先核对原交付。':'请先为负责人开启成员委派权限。'))
      })),
    (!compact||w.held)&&recovery&&controls,
    !w.held&&w.progress?.blocked&&h('section',{className:'at140-progress','data-progress-owner':w.progress.owner,role:'status'},
      h('strong',null,w.progress.message||'交付待核对'),
      !!w.progress.issues?.length&&h('details',null,
        h('summary',null,'查看未满足的要求 · '+w.progress.issues.length),
        ...w.progress.issues.map((it,i)=>h('div',{className:'at139-item',key:i},
          h('span',{className:'at139-code'},it.state),
          h('div',null,box('at9-plain',it.text),it.proof&&box('at9-subtle',it.proof)),
          it.run&&projectRows(it.run)?.[0]&&btn('分工',()=>openRun(sid,projectRows(it.run)[0]),'at9-link'))))),
    requirements(),
    !compact&&!previewing&&!inactive&&w.tasks.some(t=>t.run&&!t.supersededBy)&&h(PlanMaterialVersions,{
      key:JSON.stringify([sid,data.bindingId,data.team,w.id,w.version,w.tasks.map(t=>[t.run,t.status])]),
      sid,data,w,who}),
    (!compact||!recovery||deciding)&&!previewing&&!ask&&!replay&&!w.draft.length&&stageControl(),
    dialog&&data.canPost&&!legacy&&!previewing&&!deciding&&!w.draft.length&&!w.held&&w.focus&&!w.focus.following&&w.focus.notice!=='已归档'&&
      box('at26-fields',box('at9-subtle','新消息暂不归入「'+w.focus.stage+'」。'+
        (w.focus.accepted?'已保留验收结果，继续归入后可手动推进或归档。':
          w.focus.ready?'请先继续归入，再核对并验收本步。':'本步仍按原设置执行，继续归入不会自动验收或推进。')),
        offer(claim('继续归入',()=>act({...action('followStep'),phase:w.focus.phase,revision:w.focus.revision})))),
    (!compact||!recovery||stepEditing)&&dialog&&!previewing&&!ask&&!replay&&!w.draft.length&&!inspectingHistory&&w.focus?.following&&
      (!compact||!w.focus.accepted||stepEditing)&&pinned===w.focus.phase&&w.held!=='本次工作已停止'&&reviewStep(),
    w.autoRepair&&box('at9-subtle','已允许一次自动修复与复审，最多 '+planCapacity+' 项。'),
    started&&h('div',{className:'at9-subtle',role:'status'},started),
    !compact&&!previewing&&(dialog&&!w.draft.length?h('details',{className:'at143-flow'},h('summary',null,'查看流程图与历史版本'),execution()):execution()),
    (!compact||w.held)&&!recovery&&controls,
    skipping?skipForm():w.draft.length>0&&box('at26-fields',h('strong',null,(w.tasks.length?'待确认的追加步骤':'待确认的分工')+' · '+draftCount+' 步 / '+w.draft.length+' 项'),
      h('details',{className:'at63-graph',open:dialog||undefined},h('summary',null,'核对完整要求和验收条件'),
        ...w.draft.map(t=>h('div',{key:t.id,className:'at63-prior'},
          h('strong',null,(t.stageId||t.id)+' · '+who(t.member)),box('at9-plain',t.task),
          t.after?.length>0&&box('at9-subtle','等待前置步骤 · '+t.after.join('、')),
          t.reason&&box('at9-subtle',t.reason),
          t.duty&&box('at9-plain',t.duty),t.acceptance.length>0&&box('at9-subtle','验收 · '+t.acceptance.join('、'))))),
      data.canPost&&!proposal&&!w.tasks.length&&box('',
        tick('逐步验收',stepwise,checked=>chooseStepwise({version:w.version,checked})),
        box('at9-subtle',stepwise?'本计划每步等你验收，核对后可直接继续或仅验收。':'本计划按依赖自动推进。团队审批和工具权限仍然生效。')),
      !data.groupDelegate&&box('at9-error','请先在团队设置中允许负责人委派，再确认分工。'),
      w.basis?.error&&box('at9-error',w.basis.error),
      data.canPost&&!proposal&&!ask&&!replay&&offer(draftActions())),
    !compact&&outcomes.length>0&&h('details',{className:'at63-graph'},h('summary',null,'查看最终交付 · '+outcomes.length+' 项'),
      ...outcomes.map(t=>h('div',{key:t.id,className:'at63-prior'},
        box('at9-row',h('strong',{className:'at9-fill'},who(t.member)),record(t,t.run)),
        box('at9-small',t.versions?.find(v=>v.run===t.run)?.excerpt||t.task)))),
    dialog&&btn(additional?'收起其他操作':'其他操作与计划详情',()=>more(!additional),'at9-link at143-more',pending),
    !deciding&&!compact&&data.canPost&&!proposal&&!legacy&&box('at9-links',!w.draft.length&&w.tasks.length<planCapacity&&claim('追加步骤',()=>start('append')),
      !w.held&&w.tasks.some(t=>!t.run)&&claim('重新检查待办',checkPending,true),
      claim('存为模板',()=>{rename('');askPlan(action('saveTemplate'))},true)),
    !compact&&w.tasks.length>0&&w.anchor.startsWith('w:')&&h('details',null,h('summary',null,'本计划的群聊记录'),h(GroupFeed,{sid,data,anchor:w.anchor})))
  const planning=!w&&!chain
  if(inactive||!w&&!planning)return null
  const staleAsk=ask?.id&&(ask.id!==w?.id||ask.version!==w.version)
  return h('section',{ref:root,className:'at63-plan at26-fields'+(additional?' at143-body-expanded':''),'aria-label':w?'执行计划':'制定计划', 'data-plan-id':w?.id},
    issue&&box('at9-error',issue),
    box('at26-fields',
      planning&&origin&&box('at26-fields at63-prior',
        box('at9-subtle',sources.length?'沿用原问题的 '+sources.length+' 项交付，只需安排剩余工作。':'保留原问题和已有回答，只需安排剩余工作。'),
        ...sources.map(p=>h('div',{key:p.run},who(p.member)+' · '+(p.todo||p.title||p.run).slice(0,100)))),
      prior&&(prior.error?box('at9-error',prior.error):box('at26-fields',
        ...[prior,...(prior.others||[])].map(ref=>h('div',{key:ref.run,className:'at63-prior'},
          h('strong',null,'沿用 '+who(ref.member)+' 的交付 · 无需重跑'),box('at9-small',ref.excerpt))))),
      planning&&!origin&&sources.length>0&&!basis&&h('details',{className:'at26-fields'},h('summary',null,'沿用已有交付'),
        ...sources.map(p=>claim(who(p.member)+' · '+(p.todo||p.title||p.run).slice(0,65),()=>readBasis(p.run),true))),
      planning&&basis&&box('at26-fields',box('at9-subtle','选择快捷步骤生成草案，或在下方自定义。确认前不会派发。'),
        box('at9-links',claim('修复并验证',()=>quick(true)),claim('复核交付',()=>quick(false)),
          claim('重选交付',()=>{choose(null);if(form.goal===basis.task)change({goal:''})},true))),
      planning&&templates.length>0&&h('details',null,h('summary',null,'团队模板 · '+templates.length),
        box('at9-subtle','选择模板会替换下方步骤，保留已填目标。'),
        ...templates.map(t=>h('div',{key:t.id,className:'at9-links'},claim(t.name,()=>start('draft',t),true),
          claim('移除',()=>askPlan({op:'removeTemplate',template:t.id}),true)))),
      peek&&w&&(form||proposal)?box('at26-fields',
        box('at9-links',claim(form?'返回草案编辑':'返回调整预览',()=>peekExecution(false),true)),execution()):
      form?editor():selectedPlan,
      ask&&!skipping&&box('at9-approval at143-plan-request',ask.op==='saveTemplate'?box('at26-fields',
        input('模板名称',name,rename,60),box('at9-subtle','分工、成员、验收和依赖将在该团队各会话共享。请移除敏感内容。不会共享目标、回执或执行记录。')):
        ask.op==='removeTemplate'?'确认移除这份团队模板？':'确认丢弃待确认的草案？已启动的工作会保留。',
        staleAsk&&box('at9-error','计划已更新，请取消后重新核对。'),
        consent({key:[ask.op,ask.template],title:ask.op==='discard'?'丢弃待确认的草案？':ask.op==='removeTemplate'?'移除团队模板？':'保存为团队模板？',
          description:ask.op==='discard'?'已启动的工作会保留。拒绝后保留草案。':'拒绝后团队模板保持不变。',
          allowLabel:ask.op==='discard'?'确认丢弃':ask.op==='removeTemplate'?'确认移除':'确认保存',
          disabled:staleAsk||ask.op==='saveTemplate'&&!name.trim(),valid:plan=>ask.op!=='discard'||plan.draft.length>0,
          allow:()=>act({...ask,name}),reject:()=>confirm(null)}))))
}

function PlanMaterialVersions({sid,data,w,who}){
  const [view,show]=useState(null),request=useRef(0)
  const inspect=async()=>{
    const n=++request.current
    show({loading:true})
    try{
      const result=await api('groupWorkflow',{session:sid,bindingId:data.bindingId,team:data.team,
        id:w.id,version:w.version,op:'materialImpact'})
      if(request.current===n)show({result})
    }catch(e){if(request.current===n)show({error:e.message||'核对失败，请重试。'})}
  }
  const report=view?.result
  return h('details',{className:'at63-graph','data-material-versions':'',onToggle:e=>{
    if(e.currentTarget.open)inspect()
    else{request.current++;show(null)}
  }},h('summary',null,'资料版本与下游影响',w.tasks.some(t=>t.reason?.includes('资料版本与下游影响'))?' · 待核对':''),
  view?.loading&&h('div',{className:'at9-subtle',role:'status'},'正在核对资料版本…'),
  view?.error&&box('at9-error',view.error),
  view&&!view.loading&&box('at9-row',
    span('at9-fill',report?.affected.length?'建议核对分工 · '+report.affected.join('、'):'仅核对当前分工，不改变进度或验收结果。'),
    btn('重新核对',inspect,'at9-link')),
  report&&box('at26-fields',
    report.required?.length>0&&requiredEvidence129(sid,data,report.required,[],null,item=>w.tasks.find(t=>t.id===item.node)),
    ...(report.reviews||[]).map(review=>h(MaterialReview,{key:review.run+review.stamp,sid,data,w,review,inspect})),
    report.partial&&box('at9-error','仅列出最近 200 条使用记录，其他资料请在分工中核对。'),
    !report.sources.length?box('at9-subtle','当前分工还没有资料使用记录。'):
      box('at9-subtle','仅提供表示系统附带了资料。已读表示成员调用工具读取过内容。版本一致仍需按验收条件核对。'),
    ...report.sources.map((x,i)=>h('div',{key:i,className:'at63-prior'},
      h('strong',null,x.name,x.ordinal?' · 第 '+x.ordinal+' 版':''),
      box('at9-subtle',x.producer?'交付分工 '+x.producer+' · ':null,x.source,
        x.status==='changed'?' · 当前版本 '+x.current:''),
      ...x.uses.map((u,j)=>h('div',{className:'at9-plain',key:j},u.phase===u.node?'':u.phase+' / ',
        u.node,' · ',who(w.tasks.find(t=>t.id===u.node)?.member),' · ',
        u.status==='unavailable'?'不可核对':(u.read?'已读 ':'仅提供 ')+u.version+(u.partial?'（部分）':'')+
        (u.status==='changed'?' · 已变化':''))),
      x.downstream.length>0&&box('at9-error','需核对的下游分工 · '+x.downstream.join('、')),
      x.aligned?.length>0&&box('at9-subtle','独立验证读取了相同版本 · '+x.aligned.join('、'))))))
}
function MaterialReview({sid,data,w,review,inspect}){
  const [state,show]=useState(null)
  const decision=typeof decisionButton146==='function'?decisionButton146:btn
  const query={session:sid,bindingId:data.bindingId,team:data.team,id:w.id,version:w.version,run:review.run,
    materialStamp:review.stamp}
  const run=async op=>{
    if(state?.busy)return
    show({busy:true})
    try{
      const preview=op==='previewRerun',rerun=op==='rerun'
      const result=await api('groupWorkflow',{...query,op,...(preview||rerun)&&{includeSource:true},
        ...!preview&&{confirmed:true},...rerun&&{token:state.preview.token}})
      if(preview){
        if(result.id!==w.id||result.version!==w.version||result.run!==review.run||!result.includeSource||
          result.materialStamp!==review.stamp||!result.blocked&&(!result.token||!result.affected?.some(t=>t.run===review.run)))
          throw Error('无法核对重跑范围，请重新核对资料。')
        show({preview:result})
      }else{
        await refresh(sid,true)
        show(null)
        if(!rerun)inspect()
      }
    }catch(e){show({error:e.message||'操作未完成，请重新核对资料。'})}
  }
  const preview=state?.preview,keep=state?.keep
  const change=data.canPost&&data.groupDelegate&&!w.held&&!w.draft.length&&review.stamp&&!review.kept
  return box('at63-prior at26-fields',
    h('strong',null,review.node+' · '+(review.kept?'已沿用本次版本':review.unavailable?'资料已不可用':
      review.unread?'新版资料尚未读取':'已读资料版本有变化')),
    ...review.items.map((x,i)=>h('div',{className:'at9-plain',key:i},x.name,
      x.status==='unavailable'?'':x.status==='unread'?' · 待读取 '+x.current:' · '+x.version+' → '+x.current)),
    box('at9-subtle','相关下游 · '+review.targets.join('、')),
    review.unavailable&&box('at9-error','请先核对资料、仓库绑定和读取权限，再重新检查待办。'),
    state?.error&&box('at9-error',state.error),
    change&&!keep&&!preview&&box('at9-links',
      decision('按新版调整',()=>run('previewRerun'),'at9-action',state?.busy),
      !review.unread&&decision('沿用本次版本',()=>show({keep:true}),'at9-link',state?.busy)),
    change&&(preview||keep)&&box('at26-fields',
      keep?box('at9-plain','确认原交付仍适用？相关分工将按原依赖和审批继续。资料再次变化时需重新核对。'):
        box('at26-fields',box('at9-plain','重新读取新版并调整 · '+preview.affected.map(t=>t.id).join('、')),
          box('at9-subtle','将产生新的模型调用，保留原有审批和历史交付。重跑不会撤销已经发生的操作。'),
          preview.blocked&&box('at9-error',preview.blocked)),
      box('at9-links',decision('取消',()=>show(null),'at9-link'),
        decision(keep?'确认沿用':'确认按新版重跑',()=>run(keep?'keepMaterial':'rerun'),'at9-primary',!!preview?.blocked))))
}

// The request can be expensive for a large repository. Resolve versions
// only when the user opens this specific change, never on panel refresh.
function ChangeRecipients({sid,data,w,seq}){
  const [result,show]=useState(null)
  const active=useRef(0)
  const read=async event=>{
    const ticket=++active.current
    show(null)
    if(!event.currentTarget.open)return
    try{
      const rows=await api('groupWorkflow',{session:sid,team:data.team,bindingId:data.bindingId,id:w.id,
        version:w.version,op:'materialImpact',changeSeq:seq})
      if(ticket===active.current)show(rows)
    }catch(e){if(ticket===active.current)show({error:e.message||'无法读取签收记录，请刷新重试。'})}
  }
  return h('details',{onToggle:read},
    h('summary',null,'查看下游签收与资料版本'),
    !result?box('at9-subtle','正在核对分工回执…'):result.error?box('at9-error',result.error):
      box('at26-fields',
        !result.items.length&&box('at9-subtle','尚无包含此变更的分工签收记录。'),
        ...result.items.map((r,i)=>h('div',{key:i},
          h('strong',null,r.node+' · 计划版本 '+r.version+' · '+format(r.accepted)+' 已签收'),
          !r.files.length&&box('at9-subtle','没有可核实的资料版本记录。'),
          ...r.files.map((x,j)=>h('div',{key:j,className:'at9-plain'},
            x.name+' · '+x.version+(x.read?' · 已读':' · 已提供')+(x.status==='changed'?' → 当前 '+x.current:''))))),
        result.partial&&box('at9-subtle','仅展示最近 200 条资料引用。')))
}
