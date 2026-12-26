const shortcuts60={calls:'任务进度',members:'固定成员',repo:'代码仓库与项目资源',browser:'测试与验收',files:'交付中心',notes:'知识库',usage:'成员用量',attention:'待处理中心'}
function useOverviewPins60(id){
  const key='agentteams.panel60.'+id
  function read(){
    try{
      // Reuse existing pins, ignoring the retired workspace layout preference.
      const x=JSON.parse(localStorage.getItem(key))
      const pins=Array.isArray(x?.pins)?x.pins:['members']
      return {key,pins:[...new Set(pins.map(k=>k==='plans'?'calls':k).filter(k=>typeof k==='string'&&Object.hasOwn(shortcuts60,k)))]}
    }catch{}
    return {key,pins:['members']}
  }
  const [pref,update]=useState(read)
  const value=pref.key===key?pref:read()
  const change=pins=>{
    const next={key,pins}
    try{localStorage.setItem(key,JSON.stringify({pins}))}catch{next.temporary=true}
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
// Hints affect visibility only. Never use message text to select a run,
// approve an operation or attach a delivery to a different question.
function overviewContext88(data,qa){
  const index=teamRounds37(data)
  const prompt=data.group.findLast(m=>m.mine&&!m.deleted&&(m.kind==='user'||m.key?.startsWith('u:')))
  const owner=index.owners.get(prompt?.key)
  const text=owner?.prompt.delivery80?.closed?'':prompt?.text||''
  const {pending,tracking}=leaderInbox80(data,index,currentRun)
  const calls=[...pending,...tracking].some(card=>card.rows.length||card.plans.length)
  const acceptance=!!(qa?.open||data.qaDiscovery||data.qaDraft||data.qaProgress?.active||
    ['hold','error'].includes(data.qaProgress?.tone)&&data.qaProgress.phase!=='cancel')
  let last
  for(const item of data.group){
    if(item.deleted||last&&item.time<=last.time)continue
    const round=index.owners.get(item.key)
    if(round?.prompt.delivery80?.closed||prompt&&(round?round!==owner:item.time<prompt.time))continue
    if(deliveryEntries(item)?.length)last=item
  }
  return {last,calls:calls||acceptance||/调用链|任务进度|分步计划|分配任务|并行分工/.test(text),
    browser:acceptance||/测试与验收|浏览器验收|自动化验收|页面验收|端到端测试|测试用例|回归测试|完整测试|\be2e\b/i.test(text),
    repo:/代码仓库|项目索引|项目资源|源码|源代码|代码库|\b(?:git|repo)\b/i.test(text),
    files:!!last||/交付文件|交付中心|附件|文件版本|下载文件/.test(text),
    notes:/知识库|记入知识|沉淀经验|保存经验/.test(text),
    usage:/成员用量|用量统计|令牌消耗|\btokens?\b/i.test(text),
    attention:data.unread>0||/待处理中心|自动化规则|团队自动化|巡检|日报/.test(text)}
}
function OverviewInbox60({sid,data,last,hidden=false}){
  return h('div',{className:'at26-toolbox at60-today',hidden},
    h(LeaderInbox80,{key:'inbox-'+scope43(sid,data),sid,data}),
    last&&box('at60-section',h('strong',null,'最新交付'),h(DeliveryFiles,{sid,data,item:last})))
}
