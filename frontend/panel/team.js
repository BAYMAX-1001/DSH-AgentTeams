function TeamPane({sid,options,nav,hide}){
  useStyles()
  const {data,error}=useRoom(sid)
  const [issue,report]=useState(''),[selected,select]=useState(options?.run||null),[more,expand]=useState(false)
  useEffect(()=>{if(options?.run)select(options.run)},[nav,options?.run])
  const act=fn=>{try{report('');fn()}catch(e){report(e.message)}}
  if(!data)return h('aside',{className:'at9 at9-side'},
    error?box('at9-error',error,btn('重试',()=>refresh(sid,true),'at9-link')):box('at9-subtle','正在读取团队…'))
  if(isWorkspace(data))return h(WorkspacePane,{key:JSON.stringify([sid,data.team,data.bindingId]),sid,data,options,nav,hide})
  const memberCount=data.members.length
  const list=data.projects.slice().sort((a,b)=>Number(currentRun(b.status))-Number(currentRun(a.status))||b.updated-a.updated)
  const active=list.filter(p=>currentRun(p.status)).length
  const show=selected?list.find(p=>p.run===selected):null
  const rows=more?list:list.slice(0,6)
  if(show&&!rows.includes(show))rows.unshift(show)
  const toInput=member=>act(()=>{
    mention(sid,data.team,member)
    if(right?.isFullscreen())hide?.()
  })
  const person=a=>h('div',{key:a.id,className:'at9-person'},
    face(a,33),box('at9-fill',box('at9-row',h('strong',{className:'at9-ell'},a.name),
      span('at9-role at9-ell',dutyOf(a))),
      box('at9-subtle at9-ell',(a.enabled?statusName(a.state):data.canPost?'已停用':'仅查看')+' · '+a.model)),
    a.enabled&&data.canPost&&h('button',{type:'button',className:'at9-at',title:'点名 '+a.name,'aria-label':'点名 '+a.name,onClick:()=>toInput(a)},'@'))
  return h('aside',{className:'at9 at9-side notranslate',lang:'zh-CN',translate:'no','aria-label':'团队面板'},
    box('at9-sideTop',box('at9-row',h(Icon,{size:21}),h('h2',{className:'at9-ell at9-fill'},data.name),
      h('button',{type:'button',title:'刷新团队','aria-label':'刷新团队',className:'at9-icon',onClick:()=>refresh(sid,true)},glyph('reset')),
      hide&&h('button',{type:'button',title:'收起团队面板','aria-label':'收起团队面板',className:'at9-icon',onClick:hide},glyph('right'))),
      box('at9-subtle',memberCount+' 名成员 · '+active+' 项进行中')),
    box('at9-scroll',
      !data.canPost&&box('at9-subtle','此会话只供查阅。请从左侧团队入口重新打开。'),
      issue&&box('at9-error',issue),
      h('h3',null,'成员与分工',span('at9-count',memberCount)),
      ...data.members.map(person),
      h('h3',null,'本会话任务',span('at9-count',list.length)),
      !list.length&&box('at9-empty','在会话中 @ 成员或让负责人分工。'),
      ...rows.map(p=>h('div',{key:p.run,className:'at9-task'+(selected===p.run?' selected':'')},
        h('button',{type:'button',className:'at9-taskTitle','aria-expanded':selected===p.run,onClick:()=>select(selected===p.run?null:p.run)},
          span('at9-row',span('at9-state '+p.status,statusName(p.status)),span('at9-subtle at9-ell at9-fill',threadKind(p)+' · '+p.name),glyph('chev')),
          span('at9-title',p.title)),
        selected===p.run&&h(TaskView,{key:p.run,sid,data,project:p}))),
      list.length>6&&btn(more?'收起历史':'全部 '+list.length+' 项',()=>expand(!more),'at9-link')),
    data.canPost&&box('at9-sideFoot',btn('团队设置',()=>openRecord(sid,{settings:true}),'at9-link')))
}
