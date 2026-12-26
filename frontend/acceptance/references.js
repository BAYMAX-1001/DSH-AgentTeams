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
