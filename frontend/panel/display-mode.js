const shortcuts60={calls:'调用链',members:'固定成员',repo:'代码仓库',browser:'测试与验收',files:'交付中心',notes:'知识库',usage:'成员用量'}
function useDaily60(id){
  const key='agentteams.panel60.'+id
  function read(){
    try{
      const x=JSON.parse(localStorage.getItem(key))
    if(x&&Array.isArray(x.pins))return {key,daily:x.daily===true,pins:[...new Set(x.pins.map(k=>k==='plans'?'calls':k).filter(k=>Object.hasOwn(shortcuts60,k)))]}
    }catch{}
    return {key,daily:false,pins:['members']}
  }
  const [pref,update]=useState(read)
  const value=pref.key===key?pref:read()
  const change=patch=>{
    const next={...value,...patch}
    try{localStorage.setItem(key,JSON.stringify(next));next.temporary=false}catch{next.temporary=true}
    update(next)
  }
  return {...value,change}
}
function ContextMode60({sid,data}){
  const [pending,busy]=useState(false),[error,note]=useState('')
  async function change(e){
    if(pending)return
    busy(true);note('')
    try{
      await api('contextMode',{session:sid,team:data.team,bindingId:data.bindingId,workspaceId:data.workspaceId,lean:e.target.checked})
      for(const [id,st] of streams)if(st.view.data?.workspaceId===data.workspaceId)refresh(id,true)
    }catch(err){note(err.message)}finally{busy(false)}
  }
  return box('at59-switch',
    h('label',{className:'at59-option'},h('input',{className:'at60-lean',type:'checkbox',checked:!!data.leanContext,disabled:pending,onChange:change}),'精简成员上下文 · 本工作区'),
    box('at9-subtle','后续普通分工缩短知识摘录，保留原任务、必要复核和按需查阅。'),
    error&&box('at9-error',error))
}
function Daily60({sid,data,focus}){
  const tasks=data.projects.filter(p=>!p.receipt?.nextRun&&!p.execution?.leaderReview?.nextRun&&p.execution?.task!==null)
  const attention=tasks.filter(p=>p.status==='approval'||p.dispatchState==='failed'||p.receipt?.paused||
    p.execution?.leaderReview?.action==='ask'||['warning','danger'].includes(p.execution?.monitor?.level)||
    ['blocked','interrupted','failed'].includes(p.status)&&p.receipt?.state!=='stopped')
  const running=tasks.filter(p=>!attention.includes(p)&&(currentRun(p.status)||['pending','sent'].includes(p.dispatchState)))
  const last=data.group.filter(m=>!m.deleted&&deliveryEntries(m)?.length).sort((a,b)=>b.time-a.time)[0]
  const list=(label,items)=>items.length>0&&box('at60-section',
    h('strong',null,label+' · '+items.length),
    ...items.map(p=>h('button',{type:'button',key:p.run,className:'at60-job',onClick:()=>focus(p)},
      span('at9-ell',p.name+' · '+(p.execution?.task||p.title||'查看分工')),
      span('at9-state',p.dispatchState==='failed'?'汇总失败':p.status==='approval'?'待审批':
        p.execution?.leaderReview?.action==='ask'?'待补充':p.receipt?.paused?'已暂停':
        p.status==='done'?'等待汇总':p.execution?.monitor?.level==='danger'?'需核对':p.execution?.label||statusName(p.status)),glyph('chev'))))
  return box('at60-today',list('待我处理',attention),list('执行中',running),
    last&&box('at60-section',h('strong',null,'最新交付'),h(DeliveryFiles,{sid,data,item:last})),
    !attention.length&&!running.length&&!last&&box('at9-subtle','暂无待处理分工。直接在主会话发送需求即可。'))
}
