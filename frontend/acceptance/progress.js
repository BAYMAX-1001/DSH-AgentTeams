// The composer owns the one live approval editor. Place it on the
// originating message while mounted, keeping unsent feedback if DSH
// virtualizes the message or opens the conversation at a later turn.
const qaReviewSlots=new Map()
function QaReviewSlot({sid,id}){
  const ref=useRef(null)
  onLayout(()=>{
    const key=JSON.stringify([sid,id]),el=ref.current
    qaReviewSlots.set(key,el)
    changes.dispatchEvent(new Event('qa-slot'))
    return ()=>{
      if(qaReviewSlots.get(key)===el)qaReviewSlots.delete(key)
      changes.dispatchEvent(new Event('qa-slot'))
    }
  },[sid,id])
  return h('div',{ref})
}
function QaSubmission({sid,data,receipt,original,progress}){
  const [result,set]=useState(null),[rev,retry]=useState(0)
  useEffect(()=>{
    let dead=false
    api('browserCheck',{...scope72(sid,data),op:'submission',anchor:receipt.qaAnchor,tester:receipt.target})
      .then(v=>{if(!dead)set(v)},e=>{if(!dead)set({error:e.message})})
    return ()=>{dead=true}
  },[sid,data.bindingId,data.team,receipt.qaAnchor,receipt.target,rev])
  if(!result)return box('at9-subtle','正在核对本次资料…')
  if(result.error)return box('at9-error',result.error,btn('重新读取',()=>retry(x=>x+1),'at9-link'))
  const s=result.submission,p=result.progress
  if(!s||!p||progress&&progress.id!==p.id)return box('at9-subtle','此请求没有已确认的资料记录。')
  const action=p.reuse?'复跑已批准用例':p.casesOnly?'仅生成用例':'完整验收'
  return h(React.Fragment,null,
    h('section',{className:'at-qa-submission','aria-label':'本次验收资料'},
      h('header',null,h('strong',null,action),s.repo&&span('at9-subtle','代码仓库 · '+s.repo),
        span('at9-subtle',s.files.length+' 份资料')),
      s.requirement&&s.requirement!==original&&box('at9-plain','确认范围 · '+s.requirement),
      s.files.length>0&&h('ul',null,...s.files.map((f,i)=>h('li',{key:i},
        glyph(f.kind==='tests'?'sheet':'file'),box('at9-fill',h('b',null,h('bdi',null,f.name)),
          span('at9-subtle',(f.kind==='tests'?'原用例':'设计资料')+' · '+f.source))))),
      s.automaticDesign&&box('at9-subtle','由负责人根据本轮需求和项目资料整理设计文档。')),
    !progress&&h(QaProgressCard,{sid,data,progress:p,archived:true}))
}
function qaProgressFor(data,anchor){
  const p=data?.qaProgress
  return p&&anchor&&(p.anchor===anchor?p:p.history?.find(v=>v.anchor===anchor))
}
function qaStages(p){
  const rows=[['prepare','确认范围与资料']]
  if(!p.reuse)rows.push(['generate','生成测试用例'],['review',p.casesOnly?'核对用例文档':'确认测试用例'])
  if(!p.casesOnly)rows.push(['execute','执行接口与页面测试'])
  rows.push(['deliver',p.casesOnly?'交付测试用例':'汇总结果与证据'])
  const index=rows.findIndex(([key])=>key===p.stage)
  return rows.map(([id,task],i)=>{
    const current=i===index,finished=i<index
    const outcome=id==='execute'&&finished&&p.trace&&!p.trace.open&&p.trace.status!=='通过'
    const report=id==='deliver'&&p.trace?.design&&!p.trace.open
    const state=report?['done','已生成报告']:outcome?['error',p.trace.status]:
      current?[p.tone,p.label]:finished?['done','已完成']:['wait','未开始']
    const counted=id==='generate'&&p.editions>0&&'第 '+p.editions+' 稿 · '+p.automatic+' 条自动 · '+p.manual+' 条人工'
    const checked=id==='execute'&&p.trace?.rounds&&'第 '+p.trace.rounds+' 轮 · '+p.trace.completed+' 条回执'
    const detail=id==='prepare'?(p.reuse?'沿用上次已批准的资料与用例':'已选择 '+p.materials+' 份资料'):
      counted||checked||(id==='review'&&finished&&(p.automaticRun?p.casesOnly?'自动交付':'已授权自动执行':'已确认'))||''
    const self=id==='prepare'||id==='review'&&!p.automaticRun
    return {id,after:i?[rows[i-1][0]]:[],caption:'步骤 '+(i+1),task,displayState:state,current,
      self,member:self?null:p.tester,name:self?'我':p.name||'测试工程师',activity:current&&p.detail||detail}
  })
}
function QaProgressCard({sid,data,progress:p,panel=false,archived=false}){
  if(!p)return null
  const steps=qaStages(p),index=steps.findIndex(s=>s.current)
  const trace=p.trace
  const count=trace?.total?trace.completed+' / '+trace.total+' 条回执':
    p.percent!=null?p.percent+'%':p.automatic!=null?p.automatic+' 条自动 · '+p.manual+' 条人工':''
  const meter=p.percent!=null?[p.percent,100]:trace?.open&&trace.total?[trace.completed,trace.total]:null
  // A deliberate look at an earlier request stays put during polling,
  // but a new submission should not inherit the previous selection.
  const open=()=>openPanel(sid,{qaPlan:p.id,qaCurrent:data.qaProgress?.id})
  return h('section',{className:'at-qa-progress','data-state':p.tone,'aria-label':'验收任务进度'},
    box('at9-row',h('strong',{role:'status'},glyph(p.tone==='done'?'check':p.tone==='hold'?'pause':p.tone==='error'?'info':'pulse'),
      (p.plan&&index!==-1?(index+1)+' / '+steps.length+' · ':'')+p.label),
      panel?span('at9-subtle at9-fill',count):!archived&&btn(p.plan?'查看验收计划':'查看验收进度',open,'at9-link')),
    panel&&p.requirement&&box('at9-plain',p.requirement),
    !panel&&count&&box('at9-subtle',count),
    p.detail&&box('at9-subtle',p.detail),
    meter&&h('progress',{'aria-label':p.label,max:meter[1],value:meter[0]}),
    !panel&&trace?.design&&!trace.open&&h(QaFile,{sid,data,doc:'report.md',id:trace.id}),
    !panel&&p.phase==='complete'&&box('at76-files',...['cases.md','design.md'].map(doc=>h(QaFile,{key:doc,sid,data,doc,id:p.id}))))
}
function QaProgressPlan({sid,data,progress:p,focus,nav}){
  const [selected,pick]=useState(null),anchor=useRef(null)
  const rows=qaStages(p),stage=rows.find(t=>t.id===(selected||p.stage))||rows[0]
  const trace=p.trace
  useEffect(()=>{
    if(!focus)return
    pick(null)
    const frame=requestAnimationFrame(()=>anchor.current?.scrollIntoView({block:'nearest'}))
    return ()=>cancelAnimationFrame(frame)
  },[focus,nav])
  const versions=p.versions||[]
  return h('section',{className:'at-qa-plan',ref:anchor,'aria-label':'测试与验收进度'},
    h(QaProgressCard,{sid,data,progress:p,panel:true}),
    p.plan&&h(React.Fragment,null,
      h(WorkflowGraph,{tasks:rows,members:data.members,mode:'plan',label:'验收计划',
        plan:{draft:[],goal:p.requirement||'测试与验收',version:p.id},projectOf:()=>null,
        relations:workflowRelations(rows,stage.id),pick,who:()=>p.name}),
      box('at75-guide',h('b',null,stage.caption+' · '+stage.task+' · '+stage.displayState[1]),
        stage.activity&&box('at9-plain',stage.activity),
        ['generate','review'].includes(stage.id)&&versions.length>1&&
          h('details',null,h('summary',null,'用例版本 · '+p.editions+' 稿'),
            ...versions.map((v,i)=>h('div',{key:i},'第 '+(p.editions-versions.length+i+1)+' 稿 · '+v.automatic+' 条自动 · '+v.manual+' 条人工'))))),
    trace&&h(QaTrace,{key:trace.id,sid,data,row:trace}),
    trace?.design&&!trace.open&&box('at76-files',...['cases.md','report.md','report.html','evidence.json'].map(doc=>
      h(QaFile,{key:doc,sid,data,doc,id:trace.id}))),
    p.phase==='complete'&&h(QaFile,{sid,data,doc:'cases.md',id:p.id}))
}
