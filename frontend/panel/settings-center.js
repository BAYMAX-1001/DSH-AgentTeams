const presetNames90={simple:'轻量分工',auto:'自动推进',confirm:'计划先确认',inherit:'跟随上级'}
const scopeNames90={team:'团队默认',workspace:'工作区默认',session:'本会话'}

function SettingsCenter90({sid,data,close}){
  const dialog=useRef(null),request=useRef(null)
  const [scope,setScope]=useState('session'),[current,setCurrent]=useState(null),[preview,setPreview]=useState(null)
  const [pending,wait]=useState('status'),[error,report]=useState(''),[notice,tell]=useState('')
  const {bindingId,team,workspaceId}=data
  const workspace=scope==='workspace',shown=preview||current
  const matches=()=>{
    const live=streams.get(sid)?.view.data
    return live?.workspaceId===workspaceId&&scope43(sid,live)===scope43(sid,data)
  }
  // A preview is a proposal for one scope and one server version only.
  // Never infer the winner locally, even when the selected preset is inherited.
  async function run(op,preset){
    if(request.current||!dialog.current?.open)return
    if(op==='save'&&(!preview||preview[scope]!==preset))return
    const controller=new AbortController()
    request.current=controller
    const timeout=setTimeout(()=>controller.abort(),20000)
    wait(op);report('');tell('')
    try{
      const stale='团队会话已变化，请刷新后核对。'
      if(!matches())throw Error(stale)
      const params={session:sid,team,bindingId,workspaceId,op}
      if(op!=='status')Object.assign(params,{scope,preset,version:current.version})
      if(op==='save')params.confirmed=true
      const result=await api('teamSettings',params,controller.signal)
      if(request.current!==controller)return
      if(!matches())throw Error(stale)
      if(!result?.version||!result.qa||!presetNames90[result.effective]||
        op!=='status'&&result[scope]!==preset||op==='preview'&&result.version!==current.version)
        throw Error('无法核对配置，请刷新后重试。')
      if(op==='preview')setPreview(result)
      else{
        setCurrent(result);setPreview(null)
        if(op==='save'){
          tell('已保存'+scopeNames90[scope]+'设置')
          for(const [id,st] of streams){
            const room=st.view.data
            if(id===sid||workspace&&room?.workspaceId===workspaceId&&room.team===team)refresh(id,true)
          }
        }
      }
    }catch(e){
      if(request.current!==controller)return
      setPreview(null);setCurrent(null)
      report(controller.signal.aborted?'请求超时，请刷新核对生效状态。':e.message||'读取配置失败，请刷新后重试。')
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
  const saving=pending==='save'
  function leave(target){
    if(saving)return
    dialog.current.close()
    close(target)
  }
  function select(key){
    if(request.current||shown[scope]===key)return
    if(current[scope]===key){setPreview(null);tell('');return}
    return run('preview',key)
  }
  const changeScope=key=>{
    if(request.current||key===scope)return
    setScope(key);setPreview(null);tell('')
  }
  const options=[
    ['simple','按普通任务分工，可手动建计划。'],
    ['auto','有依赖的任务按计划自动执行。'],
    ['confirm','多步计划等你确认后再启动。'],
    ['inherit',workspace?'使用团队默认设置。':'优先使用工作区默认，再跟随团队。']
  ]
  const name=directoryName(data)+' · '+data.name
  const effective=v=>presetNames90[v.effective]+' · 来自'+scopeNames90[v.source]
  return h('dialog',{className:'at90-center',ref:dialog,'aria-label':'配置中心',
    onCancel:e=>{e.preventDefault();leave()},onKeyDown:e=>{if(e.key==='Escape')e.stopPropagation()},
    onClick:e=>{if(e.target===dialog.current)leave()}},
    box('at90-head',box('at9-fill',h('h2',null,'配置中心'),h('div',{className:'at9-ell at9-subtle',title:name},name)),
      h('button',{type:'button',className:'at9-link at90-refresh',disabled:!!pending,onClick:()=>run('status')},glyph('reset'),'刷新'),
      h('button',{type:'button',className:'at9-icon','aria-label':'关闭配置中心',disabled:saving,onClick:()=>leave()},glyph('x'))),
    !shown?box('at90-body',error?h('div',{className:'at9-error',role:'alert'},error):
      h('div',{role:'status'},'正在读取配置…')):
    box('at90-body',
      box('at90-target',h('strong',null,'委派预设'),
        h('div',{role:'group','aria-label':'应用范围',className:'at90-tabs'},...['session','workspace'].map(key=>
          h('button',{type:'button',key,'data-scope':key,'aria-pressed':scope===key,disabled:!!pending,
            onClick:()=>changeScope(key)},scopeNames90[key])))),
      box('at9-subtle',workspace?'影响此工作区内本团队所有跟随默认值的会话。':'仅影响本会话的后续委派，已有计划保持不变。'),
      h('div',{className:'at90-presets',role:'group','aria-label':'委派预设'},...options.map(([key,hint])=>
        h('button',{type:'button',key,'data-preset':key,'aria-pressed':shown[scope]===key,disabled:!!pending,
          onClick:()=>select(key)},box('at9-row',h('strong',{className:'at9-fill'},presetNames90[key]),
          shown[scope]===key&&glyph('check')),span('at9-subtle',hint)))),
      h('div',{className:'at90-effective','aria-live':'polite'},
        box('at9-row',span('',preview?'保存后生效':'当前生效'),h('strong',null,effective(shown))),
        preview&&box('at9-subtle','当前生效　'+effective(current)),
        box('at90-layers',...Object.entries(scopeNames90).map(([key,label])=>
          h('div',{key,'data-active':shown.source===key},span('at9-subtle',label),h('b',null,presetNames90[shown[key]]))))),
      shown.warnings?.length>0&&h('div',{className:'at90-warnings',role:'status'},
        box('at9-row',glyph('info'),h('strong',null,'冲突与提醒')),
        h('ul',null,...shown.warnings.map(message=>h('li',{key:message},message)))),
      h(SettingsStatus90,{value:shown,answer:data.answerMode?.mode,leave,disabled:saving})),
    shown&&box('at90-foot',h('div',{className:'at9-fill',role:'status'},pending==='preview'?'正在预览…':
      pending==='status'?'正在刷新…':notice||(preview?'尚未保存 · '+presetNames90[preview[scope]]:'修改仅适用于后续委派')),
      preview&&btn('撤销更改',()=>select(current[scope]),'at9-link',!!pending),
      btn(saving?'保存中…':workspace?'保存工作区默认':'应用到本会话',()=>run('save',preview?.[scope]),
        'at9-primary at90-save',!!pending||!preview)))
}

function SettingsStatus90({value,answer,leave,disabled}){
  const {qa}=value
  const mode={auto:'智能',fast:'快速',deep:'深度'}[answer]||'未设置'
  const enabled=v=>v?'开启':'关闭'
  const item=(label,detail,target)=>h('button',{type:'button',disabled,onClick:()=>leave(target)},
    span('at9-fill',label),span('',detail),glyph('chev'))
  return box('at90-status',
    box('at9-row',h('strong',null,'其他生效设置'),span('at9-fill at9-subtle','不随预设修改'),
      btn('团队设置',()=>leave('team'),'at9-link',disabled)),
    box('at90-links',
      item('团队审批',enabled(value.approval),'team'),
      item('测试与验收',(qa.mode==='paired'?'配对 Chrome':'隔离浏览器')+(qa.readOnly?' · 只读':''),'browser'),
      item('精简上下文',enabled(value.lean),'context'),
      item('回答模式',mode,'answer')),
    h('details',null,h('summary',null,'查看授权与验收细节'),
      box('at9-subtle','负责人委派'+(value.delegated?'已授权':'未授权')+' · 需求审查'+enabled(value.review)+' · 独立验收'+(value.tester?'可用':'不可用')),
      box('at9-subtle','前置文档审核'+enabled(qa.reviewDocuments)+' · 用例审核'+enabled(qa.reviewCases)),
      box('at9-subtle','验收自动计划'+enabled(qa.autoPlan)+' · 自动修复'+enabled(qa.autoRepair)+
        (qa.autoRepair?' · 最多复测 '+qa.maxRetests+' 次':''))))
}
