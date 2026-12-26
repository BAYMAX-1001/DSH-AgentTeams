const reviewKinds={leader:'负责人直答',mention:'点名成员',dispatch:'负责人委派',plan:'多步计划',unknown:'其他'}
const reviewStates={approval:'待审批',paused:'等待继续',running:'执行中',attention:'需核对',summaryFailed:'汇总失败',
  summary:'等待汇总',done:'已完成',stopped:'已停止',unknown:'未确认'}
const reviewTime=n=>Number.isFinite(n)?elapsed(n):'未知'
const reviewTokens=n=>Number.isFinite(n)?(n>0&&n<100?'<0.01':Number((n/10000).toFixed(2)))+' 万 Token':'未上报'
const reviewFee=n=>Number.isFinite(n)?'¥'+n.toFixed(5):'未知'
const repeatHint60=h=>h&&[h.reads?'同一请求重复读取相同版本及范围 '+h.reads+' 次':'',
  h.dispatches?'同一成员收到相同任务文本 '+h.dispatches+' 次重复委派':'',
  '建议核对是否需要再次读取或独立复核。'].filter(Boolean).join(' · ')
const reviewTotals=r=>[r.mainTokens!=null?'负责人 '+reviewTokens(r.mainTokens):null,
  r.workers?'成员 '+reviewTokens(r.workerTokens):null,r.summaryTokens!=null?'汇总 '+reviewTokens(r.summaryTokens):null,
  r.usage&&'输入 '+reviewTokens(r.usage.input)+'（含缓存读取 '+reviewTokens(r.usage.cacheRead)+'）',
  r.usage&&'输出 '+reviewTokens(r.usage.output),
  '重试 '+r.retries+' 次','续跑 '+r.resumes+' 次','估算费用 '+reviewFee(r.fee)].filter(Boolean).join(' · ')
function ProjectReview59({profiles}){
  const [open,toggle]=useState(false),[sessions,list]=useState([]),[selected,select]=useState('')
  const [result,show]=useState(null),[loading,load]=useState(false),[error,report]=useState('')
  const [preview,inspect]=useState(false),[details,detail]=useState(false),[rev,update]=useState(0)
  const current=sessions.find(s=>s.session===selected)
  useEffect(()=>{
    if(!open)return
    let active=true
    const ctrl=typeof AbortController==='undefined'?null:new AbortController()
    load(true);report('');show(null);inspect(false)
    const op=current?'read':'list'
    api('projectReview',{op,...current&&{session:current.session,workspaceId:current.workspaceId,
      team:current.team,bindingId:current.bindingId,details}},ctrl?.signal).then(r=>{
      if(!active)return
      if(current){
        const ua=globalThis.navigator?.userAgent||''
        const browser=['Edg','Chrome','Firefox','Version'].map(k=>ua.match(new RegExp(k+'/([0-9.]{1,40})'))).find(Boolean)
        show({...r,preview:{...r.preview,browser:browser?.[0]||'未知'}})
      }
      else list(r.sessions)
    }).catch(e=>{if(active)report(e.message||'复盘暂时不可用')}).finally(()=>{if(active)load(false)})
    return ()=>{active=false;ctrl?.abort()}
  },[open,current,details,rev])
  const reset=()=>{show(null);inspect(false);report('');detail(false)}
  const json=preview&&result?JSON.stringify(result.preview,null,2):''
  function save(){
    if(!json)return
    const url=URL.createObjectURL(new Blob([json],{type:'application/json'}))
    const a=document.createElement('a')
    a.href=url;a.download='AgentTeams-review-'+Date.now()+'.json';a.click()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
  }
  const label=s=>[s.workspace,profiles.find(p=>p.id===s.team)?.name,format(s.created),s.session.slice(-6)].filter(Boolean).join(' · ')
  return h('section',{className:'at-box at-stack at59-review','aria-label':'项目复盘'},
    line(h('h2',null,'项目复盘'),h('button',{type:'button',className:'border at59-open','aria-expanded':open,
      onClick:()=>{reset();select('');list([]);toggle(!open)}},open?'收起':'选择团队会话')),
    !open&&hint('按原始需求查看交付耗时、重试和用量。仅在本机读取，导出前可预览。'),
    open&&h(React.Fragment,null,
      field('工作区 · 团队会话',opts([['','选择要复盘的会话'],...sessions.map(s=>[s.session,label(s)])],selected,
        id=>{reset();select(id)},'选择要复盘的会话')),
      line(hint('按实际委派和回执关联。历史分支只统计新请求，重试用量已包含在各项中。'),
        btn('刷新',()=>{show(null);inspect(false);update(n=>n+1)},'border',loading)),
      loading&&h('div',{role:'status'},'正在核对本机会话记录…'),
      error&&h('div',{className:'at-error',role:'alert'},error),
      !loading&&!error&&!sessions.length&&hint('暂无可复盘的团队会话。'),
      result&&box('at-stack',
        line(h('strong',null,result.rows.length+' 项需求'),hint('未归属 · '+result.preview.orphanCalls+' 次模型请求，'+result.preview.orphanRuns+' 项分工')),
        ...result.preview.groups.map(g=>h('div',{className:'at-item',key:g.kind},
          line(h('strong',null,reviewKinds[g.kind]+' · '+g.count+' 项'),tag(reviewTokens(g.tokens)+(g.incomplete?' · 不完整':''))),
          hint('已完成 '+g.states.done+' 项 · 中位耗时 '+reviewTime(g.medianMs)+'（'+g.finishedSamples+' 项可计时） · 验收通过 '+g.passed+' 项 · 未通过 '+g.failed+' 项'),
          hint('重试 '+g.retries+' 次 · 续跑 '+g.resumes+' 次 · 已恢复 '+g.recovered+' 项分工 · 当前告警 '+g.alerts+' 项'),
          (g.repeatReads>0||g.repeatDispatches>0)&&hint('可核对 · 重复读取 '+g.repeatReads+' 次 · 同文委派 '+g.repeatDispatches+' 次'),
          hint('每项合格交付成本 '+reviewFee(g.costPerPass)+' · '+g.unpriced+' 项费用未知'))),
        hint('只统计明确的验收结论。缺少价格、漏报或无法归属时不推算单价。未关联的外部验收和人工耗时不计。'),
        ...result.rows.map(r=>h('details',{key:r.key,className:'at-item'},
          h('summary',null,reviewStates[r.state]+' · '+r.title),
          hint([reviewKinds[r.kind],format(r.start),reviewTokens(r.tokens)+(r.partial?'（不完整）':'')].join(' · ')),
          hint('首次结果 '+reviewTime(r.firstMs)+' · 总耗时 '+reviewTime(r.elapsedMs)),
          r.workers>0&&hint('成员交付 '+reviewTime(r.workerMs)+' · 交付至汇总 '+reviewTime(r.summaryMs)),
          hint(reviewTotals(r)),r.hints&&hint(repeatHint60(r.hints)),hint('验收 · '+({passed:'已通过',failed:'未通过',unknown:'无明确结论'}[r.verdict])))),
        result.rows.length>0&&line(check('附带匿名逐项数据',details,v=>{inspect(false);show(null);detail(v)}),
          btn(preview?'关闭预览':'预览脱敏报告',()=>inspect(!preview),'border at59-preview')),
        preview&&box('at-stack',hint('下方是将要保存的完整 JSON。仅下载到本机，不会上传。'),
          h('pre',{className:'at59-json',tabIndex:0},json),btn('下载脱敏报告',save,'primary at59-save')))))
}
