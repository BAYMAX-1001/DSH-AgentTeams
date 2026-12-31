const presetNames90={simple:'轻量分工',auto:'自动推进',confirm:'计划先确认',inherit:'跟随上级'}
const scopeNames90={team:'团队默认',workspace:'工作区默认',session:'本会话'}
const scopeHints95={session:'委派与回答',workspace:'验收与上下文',team:'审批与执行'}
const scopeInfo95={
  session:'只影响本会话。已有计划保持不变。',
  workspace:'验收与上下文由本工作区内的团队共享。计划规则仅适用于当前团队。',
  team:'适用于本团队的所有工作区。计划规则可在工作区和会话中单独设置。'
}
const limits95={timeout:'单步超时',idleTimeout:'无进展超时',totalTimeout:'分工总时限',retries:'重试与安全续跑次数'}
const planningFields144={autoPlan:'复杂任务自动拟计划',confirmStart:'启动前需要我确认',stepwise:'每步都要我验收'}
function field95(v,key,scope){
  if(key==='preset')return v[scope]
  if(!Object.hasOwn(planningFields144,key))return v[key]
  const plans=v.planning,rule=plans[scope]||(scope==='session'&&plans.workspace)||plans.team
  return key==='confirmStart'?rule.mode==='confirm':rule[key]
}
function proposal95(draft){
  const patch={}
  for(const [key,value] of Object.entries(draft)){
    if(key!=='preset')patch[key]=value
  }
  return {...draft.preset&&{preset:draft.preset},...Object.keys(patch).length&&{patch}}
}

function UnsavedSettings95({scope,target,count,pending,back,discard}){
  const modal=useRef(null)
  const action=target==='close'?'关闭配置中心':target==='refresh'?'刷新配置':'切换到「'+scopeNames90[target]+'」'
  const title='要'+action+'吗？'
  onLayout(()=>{
    const el=modal.current
    el.showModal()
    return ()=>el.close()
  },[])
  return h('dialog',{ref:modal,className:'at95-unsaved',role:'alertdialog','aria-label':title,
    onCancel:e=>{e.preventDefault();e.stopPropagation();back()}},
    h('strong',null,title),
    h('div',{role:'alert'},scopeNames90[scope]+'有 '+count+' 项更改尚未保存。'),
    box('at9-row',btn('继续编辑',back,'at9-link at95-back'),
      btn('放弃更改并'+({close:'关闭',refresh:'刷新'}[target]||'切换范围'),discard,'at9-primary at95-discard',pending)))
}

function SettingsCenter90({sid,data,close,initialScope='session'}){
  const dialog=useRef(null),request=useRef(null),body=useRef(null),dirty=useRef(false)
  const [scope,setScope]=useState(initialScope),[current,setCurrent]=useState(null),[preview,setPreview]=useState(null)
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
      if(!result?.version||!presetNames90[result.effective]||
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
              layer==='workspace'&&room?.workspaceId===workspaceId&&(room.team===team||Object.keys(params.patch||{}).some(key=>!Object.hasOwn(planningFields144,key))))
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
    if(key==='preset')for(const name of Object.keys(planningFields144))delete next[name]
    // Editing after reset starts with inherited values, including the two
    // fields the user did not click. Preserve edits to unrelated settings.
    if(Object.hasOwn(planningFields144,key)&&next.preset){
      delete next.preset
      for(const name of Object.keys(planningFields144))if(name!==key)next[name]=field95(shown,name,layer)
    }
    for(const name of Object.keys(next))if(next[name]===field95(current,name,layer))delete next[name]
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
    setScope(target)
  }
  async function revokeTool(entry,operation=false){
    const key=operation?'operationDefaults':'toolDefaults'
    if(!matches()||request.current||!shown?.[key])return
    const controller=new AbortController()
    request.current=controller
    const timeout=setTimeout(()=>controller.abort(),15000)
    wait('revoke');report('');tell('')
    try{
      const defaults=await api(operation?'operationDefault':'groupToolDefault',{session:sid,team,bindingId,op:'revoke',confirmed:true,
        version:shown[key].version,id:entry.id},controller.signal)
      if(request.current!==controller||!matches())return
      if(!defaults?.version||defaults.entries.some(x=>x.id===entry.id))throw Error('请刷新核对撤销结果。')
      const update=v=>v&&({...v,[key]:defaults})
      setCurrent(update);setPreview(update)
      tell('已撤销'+(operation?entry.label:entry.name+'的 '+entry.tool)+' 默认授权')
    }catch(e){if(request.current===controller)report(e.message||'请刷新核对撤销结果。')}
    finally{clearTimeout(timeout);if(request.current===controller){request.current=null;wait('')}}
  }
  const directory=directoryName(data)
  const name=directory&&directory!==data.name?directory+' · '+data.name:data.name
  const disabled=!!pending||ask==='grant'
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
      shown.operationDefaults?.entries.some(e=>e.scope===scope)&&box('at16-grants',
        h('strong',null,'操作默认授权'),
        ...shown.operationDefaults.entries.filter(e=>e.scope===scope).map(entry=>h('div',{key:entry.id,className:'at9-row'},
          box('at9-fill',entry.label),
          h('button',{type:'button',className:'at9-link',disabled:disabled||!!ask,
            'aria-label':'撤销'+entry.label+'默认授权',onClick:()=>revokeTool(entry,true)},'撤销')))),
      scope==='session'&&box('at95-fields',
        shown.canGrant&&typeof shown.sessionGrant==='boolean'&&settingsFields95({shown,draft,edit,disabled}).toggle('sessionGrant','本会话默认允许负责人委派'),
        shown.canGrant&&typeof shown.sessionGrant==='boolean'&&box('at9-subtle','只影响本会话后续委派。保留交付审批和单独要求的确认，其他会话不变。'),
        shown.toolDefaults&&box('at16-grants',
          h('strong',null,'子智能体工具授权'),
          box('at9-subtle',shown.toolDefaults.entries.length?'仅限本主会话。撤销立即生效，已执行的操作不会撤回。':
            '暂无默认授权。成员申请提权时可在主会话选择授权范围。'),
          ...shown.toolDefaults.entries.map(entry=>h('div',{key:entry.id,className:'at9-row'},
            box('at9-fill',h('strong',null,entry.name),span('',' · '+entry.tool+' · '+
              (entry.mode==='danger-full-access'?'完全访问':'工作区内修改')),
              box('at9-subtle',entry.inactive?'授权已失效':entry.member?'仅此成员的后续分工':'含后续新委派的成员')),
            h('button',{type:'button',className:'at9-link',disabled:disabled||!!ask,
              'aria-label':'撤销'+entry.name+'的 '+entry.tool+' 默认授权',onClick:()=>revokeTool(entry)},'撤销')))),
        h('strong',null,'回答模式'),
        h('div',{className:'at95-answers',role:'group','aria-label':'回答模式'},...
          [['fast','快速'],['auto','智能'],['deep','深度']].map(([mode,label])=>
            h('button',{type:'button',key:mode,'data-answer':mode,'aria-pressed':(draft.answer||shown.answer)===mode,
              disabled,onClick:()=>edit('answer',mode)},label))),
        box('at9-subtle','快速和深度会优先使用模型支持的相应推理档位。请在负责人空闲时切换。'),
        h(MainModel95,{sid,data,disabled:disabled||!!count,onSaved:()=>{if(!dirty.current)run('status')}})),
      scope==='team'&&h(TeamControls95,{shown,draft,edit,disabled,numericDisabled:saving||!!ask}),
      scope==='workspace'&&h(WorkspaceControls95,{shown,draft,edit,disabled}),
      h(DispatchControls95,{shown,current,scope,disabled,edit,preview,draft}),
      shown.warnings?.length>0&&h('div',{className:'at90-warnings',role:'status'},
        box('at9-row',glyph('info'),h('strong',null,'冲突与提醒')),
        h('ul',null,...shown.warnings.map(message=>h('li',{key:message},message))))),
    shown&&error&&h('div',{className:'at9-error at95-error',role:'alert'},error),
    shown&&ask&&ask!=='grant'&&h(UnsavedSettings95,{scope,target:ask,count,pending:!!pending,
      back:()=>confirm(''),discard:()=>move(ask,true)}),
    shown&&(ask==='grant'?box('at95-confirm',
      h('div',{role:'alert'},h('strong',null,'请确认'+scopeNames90[scope]+'的权限与自动执行变更'),
        h('ul',null,...preview.risks.map(message=>h('li',{key:message},message)))),
      box('at9-row',btn('继续编辑',()=>confirm(''),'at9-link at95-back',saving),
        btn(saving?'保存中…':'确认并保存',save,'at9-primary at95-grant',saving))):
    box('at90-foot',h('div',{className:'at9-fill',role:'status'},pending==='preview'?'正在预览…':
      pending==='status'?'正在刷新…':notice||(count?'尚未保存 · '+count+' 项更改':scopeNames90[scope]+' · 已同步')),
      count>0&&btn('撤销更改',reset,'at9-link at95-undo',!!pending),
      btn(saving?'保存中…':scope==='session'?'应用到本会话':'保存'+scopeNames90[scope],save,
        'at9-primary at90-save',!!pending||!preview))))
}

function DispatchControls95({shown,current,scope,disabled,edit,preview,draft}){
  const label=rule=>!rule?'跟随上级':[
    rule.autoPlan?'按需拟定':'手动拟定',rule.mode==='confirm'?'确认启动':'直接启动',rule.stepwise?'逐步验收':'自动推进'].join(' · ')
  const effective=v=>label(v.planning.effective)+' · 来自'+scopeNames90[v.source]
  const changed=preview&&JSON.stringify(current.planning[scope])!==JSON.stringify(preview.planning[scope])
  const inherit=scope!=='team'&&!shown.planning[scope]
  return box('at95-fields',
    box('at9-row',h('strong',{className:'at9-fill'},'新任务的计划规则'),
      scope!=='team'&&h('button',{type:'button',className:'at9-link','data-preset':'inherit',
        disabled:disabled||inherit,onClick:()=>edit('preset','inherit')},inherit?'已跟随上级':'恢复跟随上级')),
    ...Object.entries(planningFields144).map(([key,title])=>h('label',{key,className:'at95-field'},
      span('at9-fill',title),h('input',{type:'checkbox',role:'switch','aria-label':title,'data-setting':key,
        checked:draft[key]??field95(shown,key,scope),disabled,onChange:e=>edit(key,e.target.checked)}))),
    box('at9-subtle','只影响新任务。手动制定的计划先保存为草案。团队审批和工具授权仍然有效。'),
    h('div',{className:'at90-effective','aria-live':'polite'},
      box('at9-row',span('',changed?'保存后生效':'当前生效'),h('strong',null,effective(shown))),
      changed&&box('at9-subtle','当前生效　'+effective(current)),
      box('at90-layers',...Object.entries(scopeNames90).map(([key,name])=>
        h('div',{key,'data-active':shown.source===key},span('at9-subtle',name),h('b',null,label(shown.planning[key])))))))
}

function settingsFields95({shown,draft,edit,disabled}){
  const read=key=>draft[key]??field95(shown,key)
  const toggle=(key,label)=>h('label',{className:'at95-field'},span('at9-fill',label),
    h('input',{type:'checkbox',role:'switch','aria-label':label,'data-setting':key,checked:read(key),disabled,
      onChange:e=>edit(key,e.target.checked)}))
  return {read,toggle}
}

function TeamControls95(props){
  const {read,toggle}=settingsFields95(props)
  return box('at95-fields',
    h('strong',null,'负责人默认授权 · '+(props.shown.leaderName||'当前负责人')),
    props.shown.canGrant===false?box('at9-error','请先在「智能体与团队」编辑负责人，退出仅对话模式。'):
      props.shown.profileDelegates?box('at9-subtle','负责人档案已允许委派本团队成员。'):
      toggle('leaderGrant','允许负责人委派本团队成员'),
    toggle('approval','团队审批'),
    props.shown.canGrant&&(read('approval')||!props.shown.profileDelegates&&!read('leaderGrant'))&&
      btn('默认授权并直接委派',()=>props.edit('approval',false,'team',
        {...props.draft,...!props.shown.profileDelegates&&{leaderGrant:true}}),'at9-action at143-grant',props.disabled),
    box('at9-subtle',!props.shown.delegated?'负责人尚未获得委派权限。':read('approval')?
      '分工执行前和最终交付前在主会话询问。本会话授权只免除委派询问。':'负责人可直接委派，普通分工与交付无需逐次审批。'),
    box('at9-subtle','仅影响本团队后续分工。已在审批的任务仍需处理。保留计划确认、明确要求的卡点和 DSH 工具权限。'),
    props.shown.leaderGrant&&box('at9-subtle','团队授权仅适用于当前负责人，负责人档案变更后需要重新授权。'),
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
  const {toggle}=settingsFields95(props)
  return box('at95-fields',
    toggle('lean','精简上下文'),
    box('at9-subtle','精简后续分工带入的上下文，保留原始会话记录。'))
}
