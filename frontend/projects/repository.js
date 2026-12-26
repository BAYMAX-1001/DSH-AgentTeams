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
  const call=(op,p)=>api('projectLookup',{session:sid,bindingId:data.bindingId,team:data.team,op,...p})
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
