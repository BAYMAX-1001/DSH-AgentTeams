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
