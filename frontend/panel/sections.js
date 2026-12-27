function toolHeading(icon,title,expanded,onClick,cls='',meta=null){
  return h('button',{type:'button',className:'at9-link at9-row at26-tool '+cls,'aria-expanded':expanded,onClick},
    glyph(icon),h('strong',{className:'at9-fill'},title),meta,glyph(expanded?'down':'chev','at26-caret'))
}
function usePanelSection(sid,data,section,focus=false){
  // WorkspacePane is keyed by the same session, team and binding.
  const key='agentteams.panel.fold.'+JSON.stringify([sid,data.team,data.bindingId,section])
  const [open,setOpen]=useState(()=>{
    if(focus)return true
    try{return localStorage.getItem(key)!=='closed'}catch{return true}
  })
  const toggle=()=>{
    setOpen(!open)
    try{
      if(open)localStorage.setItem(key,'closed')
      else localStorage.removeItem(key)
    }catch{}
  }
  return [open,toggle,()=>setOpen(true)]
}
function sectionHeading(icon,title,count,open,toggle,action,notice=null){
  return box('at26-sectionHead',
    h('button',{type:'button',className:'at9-link at26-fold','aria-expanded':open,
      title:(open?'收起':'展开')+title,onClick:toggle},
      icon,h('strong',null,title),span('at9-count',count),!open&&notice),
    open&&action,glyph(open?'down':'chev','at26-caret'))
}
function GroupMailbox({sid,data,letters}){
  const find=run=>data.projects.find(p=>p.run===run)
  const member=(name,run)=>find(run)?btn(name,()=>viewRun(sid,find(run)),'at9-link'):name
  return h('details',{className:'at18-board at28-mail'},
    h('summary',{className:'at26-tool'},glyph('chat'),h('strong',{className:'at9-fill'},'本次协作记录'),
      span('at9-count',letters.length),glyph('chev','at26-caret')),
    box('at9-subtle','成员在本次任务中传递的资料、求助和答复。'),
    ...letters.map(m=>h('div',{key:m.mailId,className:'at26-fields',style:{overflowWrap:'anywhere'}},
      box('at9-row',member(m.from,m.srcRun),'→',member(m.to,m.dstRun),span('at9-small',m.label)),
      box('at9-plain',(m.intent==='support'?(m.pending?'求助待答 · ':'求助 · '):'告知 · ')+m.text),
      m.answer&&box('at9-plain',(m.answerSource?.name||'')+'答复 · '+m.answer),
      m.issue&&m.issue!==m.label&&box('at9-small',m.issue))))
}
// Scheduled nodes may not have a run yet. Join only by the server-issued
// request anchor; never infer a relationship from text, member or timing.
