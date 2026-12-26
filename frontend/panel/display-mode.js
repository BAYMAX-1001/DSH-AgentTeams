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
function Daily60({sid,data}){
  // Use the same question and attention rules in both panel modes.
  // Only the latest delivery is an extra shortcut in the daily view.
  let last
  for(const item of data.group){
    if(!item.deleted&&(!last||item.time>last.time)&&deliveryEntries(item)?.length)last=item
  }
  return box('at60-today',
    h(LeaderInbox80,{key:'inbox-'+scope43(sid,data),sid,data,daily:true}),
    last&&box('at60-section',h('strong',null,'最新交付'),h(DeliveryFiles,{sid,data,item:last})))
}
