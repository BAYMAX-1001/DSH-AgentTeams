const scope72=(sid,data)=>({session:sid,bindingId:data.bindingId,team:data.team})
const referenceLabel110=v=>v.status==='unavailable'?'已失效':v.status==='changed'?'版本变化':
  v.cited?'已引用':v.read?v.partial?'已读节选':'已读取':v.provided?'已提供摘录':v.legacy?'旧版记录，读取方式不明':'已匹配'
function ProjectReferences({sid,data,run,anchor}){
  const [state,set]=useState(null),[detail,read]=useState(null),[error,warn]=useState('')
  const [refresh,reload]=useState(0),seq=useRef(0),rows=useRef(new Map())
  const [loading,wait]=useState(false)
  const query={...scope72(sid,data),run,anchor}
  const access=!!(data.workspaceId&&data.canPost&&!data.denied&&!data.pending&&data.active!==false&&!data.archived)
  const scope=JSON.stringify([sid,data.workspaceId,data.team,data.bindingId,run,anchor])
  const job=run&&data.projects?.find(p=>p.run===run)
  const status=run?JSON.stringify([job?.status,job?.required,job?.receipt?.replySeq]):data.group?.length
  useEffect(()=>{
    const request=++seq.current
    warn('');read(null)
    if(!access){set(null);return}
    wait(true)
    // Opening a member in the native dock briefly mounts the team panel
    // between tabs. Skip background reads for such transient mounts.
    const ctrl=typeof AbortController==='function'?new AbortController():null
    const load=()=>Promise.allSettled([api('projectReferences',query,ctrl?.signal),api('acceptanceLibrary',query,ctrl?.signal)])
      .then(([v,reports])=>{
        if(request!==seq.current)return
        const items=v.value?.items||[]
        set({scope,items,required:v.value?.required||[],graph:referenceGraph94(v.value?.graph,items),optimization:v.value?.optimization,reports:reports.value?.items||[]})
        wait(false)
        if(refresh&&(v.reason||reports.reason))warn((v.reason||reports.reason).message)
      })
    let timer
    if(refresh||typeof setTimeout!=='function')load()
    else timer=setTimeout(load,160)
    return ()=>{seq.current++;if(timer!=null)clearTimeout(timer);ctrl?.abort()}
  },[scope,access,status,refresh])
  const preview=async item=>{
    const request=++seq.current
    warn('');read(null)
    try{
      const {detail}=await api('projectReferences',{...query,id:item.id})
      if(seq.current!==request)return
      if(detail?.id!==item.id||detail.status!=='current'||detail.version!==item.version||!detail.preview){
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
  const items=state?.items||[],reports=state?.reports||[],required=state?.required||[]
  const metrics=items.some(v=>v.status==='current')&&referenceSummary85(state?.optimization)
  const kinds={code:'代码',test:'用例',document:'文档',knowledge:'知识',delivery:'交付'}
  const current=items.filter(v=>v.status==='current')
  const count=key=>current.filter(v=>v[key]).length
  if(!items.length&&!required.length&&!reports.length&&!error)return null
  return h('details',{className:'at72-references',onToggle:e=>{if(e.target===e.currentTarget&&e.currentTarget.open)reload(i=>i+1)}},
    h('summary',null,(run?'分工':'负责人')+'资料 · 匹配 '+current.length+' · 已提供 '+count('provided')+' · 已读 '+count('read')+' · 已引用 '+count('cited')+
      (items.length>current.length?' · 变化或失效 '+(items.length-current.length):'')+
      (count('conflict')?' · 同名差异 '+count('conflict'):'')+
      (required.length?' · 必读 '+required.length+' 份':'')+(reports.length?' · 验收 '+reports.length+' 次':'')),
    error&&box('at9-error',error),
    !loading&&required.length>0&&requiredEvidence129(sid,data,required,current,jump,()=>job),
    !!items.length&&box('at9-subtle','已提供指自动附带摘录。已读指工具返回正文，已引用指答复标明该版本的来源。各项可重叠。'),
    metrics&&h('div',{className:'at85-stats'},h('strong',null,metrics.label),
      box('at9-subtle',metrics.detail)),
    state?.graph&&h(ProjectGraph94,{key:scope,model:state.graph,loading,jump,refresh:()=>reload(i=>i+1)}),
    ...items.map(v=>h('div',{key:v.id,className:'at72-reference','data-id':v.id,tabIndex:-1,
      ref:node=>{if(node)rows.current.set(v.id,node);else rows.current.delete(v.id)}},
      box('at9-row',span('at9-fill',kinds[v.kind]||v.kind,' · ',v.name),span(v.status==='current'?'at9-subtle':'at9-error',referenceLabel110(v))),
      box('at9-subtle',[v.actor,v.source,v.version,v.reason].filter(Boolean).join(' · ')),
      v.conflict&&box('at9-error',v.conflict),
      v.status==='current'&&v.read&&v.chars&&box('at9-subtle',[v.partial?'最近读取节选':'最近读取正文',
        Number.isInteger(v.offset)?'偏移 '+v.offset:'',v.chars+' 字符',
        v.repeats?'相同范围连续重读 '+v.repeats+' 次':''].filter(Boolean).join(' · ')),
      v.status==='current'&&(v.preview?
        btn(detail?.id===v.id?'收起摘录':'查看摘录',()=>detail?.id===v.id?read(null):preview(v),'at9-link',loading):
        v.read&&span('at9-subtle','仅记录来源，未保存摘录')),
      detail?.id===v.id&&v.status==='current'&&v.preview&&h('pre',null,detail.text||'资料状态已变化，请刷新并核对原件。'))),
    ...reports.map(v=>box('at9-subtle','历史交付 · '+[v.status,v.note,v.diagnosis].filter(Boolean).join(' · '))),
    btn('刷新引用',()=>reload(i=>i+1),'at9-link'))
}
function requiredEvidence129(sid,data,items,current=[],jump,assignment){
  const reader=item=>{
    const task=assignment?.(item)
    const member=data.members?.find(a=>a.id===task?.member)
    if(!member||item.status==='unavailable'||item.status==='ambiguous')return null
    const step=task.phaseTitle||task.phase||task.stageId
    return box('at9-subtle',[step&&'步骤 '+step,'要求 '+member.name+' 阅读',item.status==='read'&&'已核实 '+member.name+' 完整读取',
      task.duty||task.task].filter(Boolean).join(' · '))
  }
  const status={unread:'未读取',partial:'仅部分读取',read:'已完整读取',changed:'版本已变化',ambiguous:'同名待确认',unavailable:'已失效',unverified:'来源未核实'}
  const labels={matched:'已匹配表头',missing:'未找到该列',linked:'有对应记录',unknown:'待核实'}
  const basis=item=>{
    if(item.status==='changed')return box('at9-subtle','需按新版重新核对。')
    if(item.files?.length)return box('at9-subtle','交付中引用此版本的文件 · '+item.files.map(f=>f.name+' 第 '+f.ordinal+' 版').join('、'))
    if(item.cited)return box('at9-subtle','交付答复已引用此版本。')
    if(!item.points?.some(p=>p.status==='matched'||p.status==='linked'))return box('at9-subtle','成果依据未核实。')
  }
  return h('div',{className:'at26-fields','data-required-evidence':''},
    h('strong',null,'必读资料 · 已分配 '+items.length+' 份 · 完整读取 '+items.filter(x=>x.status==='read').length+' 份'),
    box('at9-subtle','按交付答复中的引用标记关联资料版本。文件名、表头、条款与工具回执可供核对，无法证明测试通过或要求已全部落实。'),
    ...items.map((item,i)=>h('div',{key:i,className:'at63-prior'},
      box('at9-row',h('strong',{className:'at9-fill'},[item.node,item.name,item.version,item.current&&'→ '+item.current].filter(Boolean).join(' · ')),
        span('at9-subtle',status[item.status]),
        item.reference&&current.some(x=>x.id===item.reference)&&btn('定位资料',()=>jump(item.reference),'at9-link'),
        item.source&&btn('查看交付',()=>locate43(sid,data,item.source,true),'at9-link')),
      reader(item),
      basis(item),
      item.points?.map((p,j)=>h('div',{key:j,className:['missing','unknown'].includes(p.status)?'at9-error':'at9-plain'},
        [p.kind==='column'?'列「'+p.label+'」':p.label,labels[p.status],p.file&&p.file+' 第 '+p.ordinal+' 版',
          p.testAt&&'测试回执 '+format(p.testAt),p.changeAt&&'变更回执 '+format(p.changeAt)].filter(Boolean).join(' · '))))))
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
        box('at9-subtle',[item.source,item.version,referenceLabel110(item)].filter(Boolean).join(' · ')),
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
  },[sid,data.bindingId,page,revision,active])
  if(!sidebar&&!state?.items?.length&&!page)return null
  return h('details',{className:'at72-library',hidden,open:expanded,onToggle:e=>expand(e.currentTarget.open)},
    sidebar?h('summary',null,span('at9-fill','历史报告 · 当前会话'),glyph('chev','at26-caret')):h('summary',null,'历史报告 · 当前会话'),
    sidebar&&!error&&!state?.items?.length&&box('at9-subtle',state?'本页暂无验收记录。':'正在加载历史报告…'),
    error&&box('at9-error',error),
    ...(active&&state?.items||[]).map(row=>h('div',{className:'at72-reference',key:row.id},
      box('at9-subtle',new Date(row.started).toLocaleString()+' · '+(row.documentOnly?row.name+' · '+row.count+' 条用例 · 未执行':row.rounds+' 轮 · '+(row.mode==='paired'?'已配对':'隔离'))),
      !row.documentOnly&&box('at9-subtle',[row.status,row.diagnosis,row.note,row.cleanup].filter(Boolean).join(' · ')),
      box('at76-files',...(row.documentOnly?['cases.md','design.md']:Object.keys(qaDocuments).filter(doc=>qaReport(doc)&&(!formal||doc!=='evidence.json'))).map(doc=>
        h(QaFile,{key:doc,sid,data,doc,id:row.id}))))),
    box('at9-links',!!page&&btn('上一页',()=>go(page-1),'at9-link'),state?.more&&btn('下一页',()=>go(page+1),'at9-link')))
}
