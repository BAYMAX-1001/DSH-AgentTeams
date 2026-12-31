const scriptStatus33={planning:'准备中',running:'运行中',waiting:'待处理',done:'已完成',failed:'运行失败',stopped:'已停止'}
const scriptBytes33=64*1024

async function importScript33(file){
  if(!/\.workflow\.js$/i.test(file.name))throw Error('请选择 .workflow.js 文件。')
  if(file.size>scriptBytes33)throw Error('脚本不能超过 64 KiB。')
  const bytes=await file.arrayBuffer()
  let source
  try{source=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
  catch{throw Error('请将脚本另存为 UTF-8 编码后重试。')}
  if(!source.trim())throw Error('脚本内容为空。')
  return {name:file.name.replace(/\.workflow\.js$/i,''),source}
}

function ExternalWorkflows33({sid,data,close}){
  const {team,bindingId,workspaceId}=data
  const dialog=useRef(null),file=useRef(null),request=useRef(null),retry=useRef(null)
  const [catalog,setCatalog]=useState(null),[page,show]=useState('library')
  const [draft,edit]=useState(null),[input,type]=useState(''),[ask,confirm]=useState(null)
  const [pending,wait]=useState('list'),[error,report]=useState(''),[notice,tell]=useState('')
  const [full,expandResult]=useState(null)
  const {items=[],runs=[],names=[]}=catalog||{}
  const editing=page==='edit',review=page==='review',launch=page==='launch',record=page==='records'
  const listing=page==='library'||record
  const busy=!!pending,locked=busy||!!ask
  const stale='团队会话已变化，请重新打开工作流。'
  const matches=()=>{
    const live=streams.get(sid)?.view.data
    return live?.workspaceId===workspaceId&&scope43(sid,live)===JSON.stringify([sid,team,bindingId])
  }
  const version=item=>({id:item.id,version:item.version})
  function go(target,item,message=''){
    retry.current=null
    show(target);edit(item);type('');confirm(null);report('');tell(message)
  }
  async function send(op,params={},success,background=false){
    if(request.current?.background&&!background)request.current.abort()
    else if(request.current)return
    const controller=new AbortController()
    controller.background=background
    request.current=controller
    if(!background){wait(op);report('');tell('')}
    const timer=setTimeout(()=>controller.abort(),30000)
    try{
      if(!matches())throw Error(stale)
      const result=await api('externalWorkflow',{session:sid,team,bindingId,op,...params},controller.signal)
      if(request.current!==controller)return
      if(!matches())throw Error(stale)
      if(!Array.isArray(result?.items)||!Array.isArray(result?.runs))throw Error('工作流数据不完整，请刷新核对。')
      if(op==='read'&&(!result.item||result.item.id!==params.id||typeof result.item.source!=='string'))
        throw Error('工作流已变化，请刷新后重试。')
      setCatalog(result)
      // A poll started before a stop prompt must not dismiss that prompt.
      if(!background)confirm(null)
      success?.(result)
      if(['run','resume','stop'].includes(op))refresh(sid,true)
    }catch(e){
      if(request.current!==controller)return
      if(!background)confirm(null)
      report(controller.signal.aborted?'请求超时，请先刷新核对运行记录。':e.message||'操作未完成，请重试。')
    }finally{
      clearTimeout(timer)
      if(request.current===controller){request.current=null;wait('')}
    }
  }
  onLayout(()=>{
    const el=dialog.current
    if(!el.open)el.showModal()
    send('list')
    return ()=>{request.current?.abort();request.current=null;el.close()}
  },[])
  useEffect(()=>{
    if(!record||locked||error||!runs.some(r=>['planning','running','waiting'].includes(r.status)))return
    const timer=setInterval(()=>{
      if(!document.hidden&&dialog.current?.open&&!request.current)send('list',{},null,true)
    },3000)
    return ()=>clearInterval(timer)
  },[record,locked,error,catalog])

  function leave(target){
    if(ask){confirm(null);return}
    if(busy&&!['list','read','import'].includes(pending))return
    if((editing&&draft.dirty)||(launch&&input))return confirm({kind:'discard',target})
    target==='close'?close():go('library')
  }
  async function load(e){
    const el=e.currentTarget,selected=el.files?.[0]
    el.value=''
    if(!selected||request.current||locked)return
    const controller=request.current=new AbortController()
    wait('import');report('');tell('')
    try{
      const item=await importScript33(selected)
      if(request.current!==controller)return
      if(!matches())throw Error(stale)
      go('edit',{...item,dirty:true})
    }catch(e){if(request.current===controller)report(e.message||'读取文件失败。')}
    finally{if(request.current===controller){request.current=null;wait('')}}
  }
  function create(){
    const member=names[0]?JSON.stringify(names[0]):'args.members[0]'
    go('edit',{name:'',source:"phase('核对任务')\nconst result = await agent({\n  id: 'A',\n  member: "+member+",\n  task: args.input.trim() || '请核对当前任务并给出结论。'\n})\nreturn result\n"})
  }
  function download(){
    const a=document.createElement('a')
    const url=URL.createObjectURL(new Blob([draft.source],{type:'text/javascript;charset=utf-8'}))
    a.href=url;a.download=(draft.name.trim().replace(/[\\/:*?"<>|]/g,'_')||'工作流')+'.workflow.js'
    a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
  }
  function save(){
    if(!editing||locked||!draft.name.trim()||!draft.source.trim())return
    if(new TextEncoder().encode(draft.source).length>scriptBytes33)return report('脚本不能超过 64 KiB。')
    send('save',{...draft.id&&version(draft),name:draft.name.trim(),source:draft.source},
      ()=>go('library',null,'已保存。核对脚本后即可启用。'))
  }
  function toggle(item,enabled){
    send('toggle',{...version(item),enabled},()=>go('library',null,enabled?'已启用「'+item.name+'」。':'已停用「'+item.name+'」。'))
  }
  function run(){
    try{
      // Keep the original UUID if the server accepted the launch but the reply was lost.
      if(!retry.current)retry.current=newMessageId()
      send('run',{...version(draft),input,requestId:retry.current},()=>go('records'))
    }catch(e){report(e.message)}
  }
  function accept(){
    if(ask.kind==='discard')return ask.target==='close'?close():go('library')
    if(ask.kind==='remove')return send('remove',version(draft),()=>go('library',null,'已删除工作流。'))
    send('stop',{run:ask.item.id},()=>go('records'))
  }
  const read=(item,target)=>send('read',{id:item.id},res=>go(target,res.item))
  const command=name=>'使用「'+name+'」工作流，处理今天的订单文件。'
  const title=listing?'工作流':review?'核对脚本':launch?'运行工作流':draft.id?'编辑工作流':'新建工作流'
  const subtitle=review||launch?draft.name:data.name
  const row=item=>h('div',{key:item.id,className:'at33-row'},
    box('at33-info',h('strong',null,item.name),
      box('at9-row',h('span',{className:'at33-state','data-status':item.enabled?'on':'off'},item.enabled?'已启用':'已停用'),
        span('at9-subtle',item.updated&&format(item.updated)))),
    box('at33-actions',
      btn('编辑',()=>read(item,'edit'),'at9-link',locked),
      item.enabled?btn('停用',()=>toggle(item,false),'at9-link',locked):
        btn('查看并启用',()=>read(item,'review'),'at9-action',locked),
      item.enabled&&btn('运行',()=>go('launch',item),'at9-primary',locked)))
  const history=r=>h('div',{key:r.id,className:'at33-history'},
    box('at33-row',
      box('at33-info',h('strong',null,r.name),box('at9-row',
        h('span',{className:'at33-state','data-status':r.status},scriptStatus33[r.status]||r.status),
        span('at9-subtle',r.updated&&format(r.updated)))),
      box('at33-actions',
        r.planId&&btn('查看计划',()=>{close();openPanel(sid,{workflow:r.planId})},'at9-link',locked),
        !['done','stopped'].includes(r.status)&&btn('停止',()=>confirm({kind:'stop',item:r}),'at9-link at33-danger',locked),
        ['waiting','failed'].includes(r.status)&&btn('继续',()=>send('resume',{run:r.id},()=>go('records')),'at9-action',locked))),
    r.input&&h('div',{className:'at9-subtle at9-ell',title:r.input},r.input),
    !!r.longer&&btn(full?.id===r.id?'收起完整结果':'读取完整结果',()=>full?.id===r.id?expandResult(null):
      send('result',{run:r.id},res=>expandResult(res.item)),'at9-link',locked),
    full?.id===r.id?box('at9-plain',full.message):r.message&&(r.message.length>180||r.message.split('\n').length>3?
      h('details',null,h('summary',null,'查看完整记录'),box('at9-plain',r.message)):box('at9-plain',r.message)))
  return h('dialog',{ref:dialog,className:'at90-center at33-workflows','aria-label':'工作流',
    onCancel:e=>{e.preventDefault();leave('close')},onKeyDown:e=>{
      if(e.key==='Escape')e.stopPropagation()
      if(editing&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();e.stopPropagation();save()}
    }},
    box('at90-head',box('at9-fill',h('h2',null,title),h('div',{className:'at9-ell at9-subtle',title:subtitle},subtitle)),
      listing&&btn('刷新',()=>send('list'),'at9-link',locked),
      h('button',{type:'button',className:'at9-icon','aria-label':'关闭工作流',onClick:()=>leave('close')},glyph('x'))),
    listing&&h('div',{className:'at90-tabs',role:'group','aria-label':'工作流视图'},
      ...['library','records'].map((key,i)=>h('button',{key,type:'button','aria-pressed':page===key,disabled:locked,
        onClick:()=>{go(key);send('list')}},i?'运行记录':'工作流'))),
    h('div',{key:page,className:'at90-body'},
      listing&&!catalog&&busy&&box('at9-subtle','正在加载…'),
      page==='library'&&catalog&&h(React.Fragment,null,
        box('at33-bar',
          box('at9-subtle','仅启用你已审核且信任的脚本。'),
          box('at33-actions',
            h('input',{type:'file',accept:'.workflow.js',hidden:true,ref:file,onChange:load}),
            btn('导入文件',()=>file.current?.click(),'at9-action',locked),
            btn('新建工作流',create,'at9-primary',locked))),
        items.length?items.map(row):box('at33-empty','暂无工作流，可新建或导入 .workflow.js 文件。'),
        items.length>0&&box('at33-command',box('at9-subtle','启用后，可在主会话中发送'),command((items.find(a=>a.enabled)||items[0]).name))),
      record&&catalog&&(runs.length?runs.map(history):box('at33-empty','本会话暂无运行记录。')),
      (editing||review)&&box('at33-fields',
        editing&&h('label',null,'工作流名称',h('input',{type:'text',value:draft.name,placeholder:'例如，订单审核',disabled:locked,
          onChange:e=>edit({...draft,name:e.target.value,dirty:true})})),
        h('label',null,'脚本正文',h('textarea',{className:'at33-source',spellCheck:false,readOnly:review,value:draft.source,disabled:locked,
          onChange:e=>edit({...draft,source:e.target.value,dirty:true})})),
        box('at9-subtle',names.length?'可用成员 · '+names.join('、'):'当前团队没有可用成员。'),
        review?box('at33-command','启用后，团队可在主会话调用此脚本。请先核对成员和任务，仅启用你信任的脚本。'):
          h(React.Fragment,null,
            box('at9-subtle',draft.enabled?'保存将停用当前版本，正在执行的工作流将无法派发后续步骤。':'脚本使用 JavaScript 函数正文，最多 64 KiB。保存后需手动启用。'),
            h('details',null,h('summary',null,'脚本写法'),
              box('at9-subtle','args.input 是任务原文，args.params 是解析后的 JSON 对象或数组，args.members 是成员名称列表。'),
              box('at9-plain',"await agent({id: 'A', member: args.members[0], task: '复核订单'})"),
              box('at9-subtle','支持 parallel、pipeline、phase 和 log。每阶段会重新计算脚本，步骤编号须唯一，已完成步骤的成员和任务应保持不变。')))),
      launch&&box('at33-fields',
        h('label',null,'任务或 JSON 参数',h('textarea',{value:input,disabled:locked,rows:5,maxLength:4000,
          placeholder:'输入任务说明或粘贴 JSON，最多 4,000 字符',
          onChange:e=>{retry.current=null;type(e.target.value)}})),
        box('at33-command',box('at9-subtle','也可以在主会话中发送'),command(draft.name)))),
    error&&h('div',{role:'alert',className:'at9-error at95-error'},error),
    ask?h('div',{role:'alert',className:'at95-confirm'},
      ask.kind==='discard'?'放弃未保存的内容吗？':ask.kind==='remove'?'删除「'+draft.name+'」？已启动的工作流将无法派发后续步骤。删除后无法恢复。':
        '停止「'+ask.item.name+'」的后续步骤吗？已派发的分工仍需在计划中处理。',
      box('at9-row',btn('取消',()=>confirm(null),'at9-link',busy),
        btn(({discard:'放弃更改',remove:'确认删除',stop:'确认停止'})[ask.kind],accept,'at9-primary',busy))):
    (!listing||notice)&&box('at90-foot',
      listing?h('div',{role:'status'},notice):box('at33-actions',
        editing&&draft.id&&btn('删除',()=>confirm({kind:'remove'}),'at9-link at33-danger',busy),
        !launch&&btn('下载脚本',download,'at9-link',busy||!draft.source.trim())),
      !listing&&box('at33-actions',btn('返回',()=>leave('back'),'at9-link',busy),
        editing&&btn('保存',save,'at9-primary',busy||!draft.dirty||!draft.name.trim()||!draft.source.trim()),
        review&&btn('确认启用',()=>toggle(draft,true),'at9-primary',busy||draft.enabled),
        launch&&btn('开始运行',run,'at9-primary',busy))))
}
