const reviewKinds={leader:'负责人直答',mention:'点名成员',dispatch:'负责人委派',plan:'多步计划',unknown:'其他'}
const reviewStates={approval:'待审批',paused:'等待继续',running:'执行中',attention:'需核对',summaryFailed:'汇总失败',
  summary:'等待汇总',done:'已完成',stopped:'已停止',unknown:'未确认'}
const reviewTime=n=>Number.isFinite(n)?elapsed(n):'未知'
const reviewTokens=n=>Number.isFinite(n)?(n>0&&n<100?'<0.01':Number((n/10000).toFixed(2)))+' 万 Token':'未上报'
const reviewFee=n=>Number.isFinite(n)?'¥'+n.toFixed(5):'未知'
const closure110={automatic:'已自动收尾',accepted:'用户已验收',review:'等待用户验收',reopened:'已重新打开'}
const costGap110={usage:'用量不完整',price:'缺少计价记录',unmatched:'用量与账单无法逐笔核对'}
const repeatHint60=h=>h&&[h.reads?'同一请求重复读取相同版本及范围 '+h.reads+' 次':'',
  h.dispatches?'同一成员收到相同任务文本 '+h.dispatches+' 次重复委派':'',
  '建议核对是否需要再次读取或独立复核。'].filter(Boolean).join(' · ')
const reviewTotals=r=>[r.mainTokens!=null?'负责人 '+reviewTokens(r.mainTokens):null,
  r.workers?'成员 '+reviewTokens(r.workerTokens):null,r.summaryTokens!=null?'汇总 '+reviewTokens(r.summaryTokens):null,
  r.usage&&'输入 '+reviewTokens(r.usage.input)+'（含缓存读取 '+reviewTokens(r.usage.cacheRead)+'）',
  r.usage&&'输出 '+reviewTokens(r.usage.output),
  '重试 '+r.retries+' 次','续跑 '+r.resumes+' 次',(r.estimated?'含现价补估 ':'计价费用 ')+reviewFee(r.fee)+(costGap110[r.costGap]?'（'+costGap110[r.costGap]+'）':'')].filter(Boolean).join(' · ')
function reviewCompare105(data){
  if(!data||!data.single.total&&!data.team.total)return null
  const ratio=(n,d)=>d?Math.round(n/d*1000)/10+'%（'+n+'/'+d+'）':'暂无样本'
  const fields=[
    ['需求总数',g=>g.total+' 项'],['执行完成率',g=>ratio(g.done,g.resolved)],
    ['有返工的需求',g=>ratio(g.reworked,g.resolved)],['验收通过率',g=>ratio(g.accepted,g.reviewed)],
    ['完成耗时中位数',g=>g.measured?reviewTime(g.medianMs)+'（'+g.measured+' 项）':'暂无样本'],
    ['平均用量',g=>Number.isFinite(g.averageTokens)?Math.round(g.averageTokens).toLocaleString()+' Token':'未知'],
    ['平均估算费用',g=>reviewFee(g.averageFee)]
  ]
  return h('details',{className:'at-item at105-compare'},
    h('summary',null,'对比单人直答与团队协作'),
    h('table',null,
      h('thead',null,h('tr',null,...['同一会话','负责人直答','团队协作'].map(t=>h('th',{key:t,scope:'col'},t)))),
      h('tbody',null,...fields.map(([label,format])=>h('tr',{key:label},h('th',{scope:'row'},label),
        h('td',null,format(data.single)),h('td',null,format(data.team)))))),
    hint('按原问题计。直答仅含负责人独立回复，协作包含点名、委派和多步计划。完成率与返工率只统计已完成、需核对或汇总失败的需求。模型重试不算返工，验收只统计明确结论。'),
    hint('用量和费用按完成项平均，缺少记录或存在无法归属的调用时显示未知。两组需求难度可能不同，请结合实际任务判断。'))
}
const route127={answer:'直接回答',lookup:'单次调查',single:'单成员',collaborate:'多人协作',plan:'整体计划'}
function reviewRoutes127(s){
  if(!s)return null
  return box('at-stack',
    ...s.pairs.map(p=>hint('建议'+route127[p.suggested]+' → 实际'+route127[p.actual]+' · '+p.count+' 项')),
    !!s.followups&&hint('追加后补写汇总 '+s.corrections+' 次（有追加的原需求 '+s.followups+' 项）'),
    !!s.holds&&hint('标记为误暂停 '+s.marked+' 次（聊天暂停 '+s.holds+' 次）'),
    s.meanPassedTokens!=null&&hint('合格交付平均用量 '+reviewTokens(s.meanPassedTokens)))
}
function HoldFeedback127({current,anchor,hold,onSaved}){
  const [busy,lock]=useState(false),[error,report]=useState('')
  const mark=async()=>{
    if(busy)return
    lock(true);report('')
    try{
      await api('projectReview',{op:'markHold',session:current.session,team:current.team,workspaceId:current.workspaceId,
        bindingId:current.bindingId,anchor,source:hold.source,revision:hold.revision,marked:!hold.marked,confirmed:true})
      onSaved()
    }catch(e){report(e.message||'保存未成功，请刷新复盘。')}
    finally{lock(false)}
  }
  return box('at-stack',line(hint('暂停指令 · '+hold.title),
    btn(hold.marked?'撤销误暂停标记':'标记误暂停',mark,'border',busy)),
    hint('仅用于复盘，不会暂停或恢复任务。'),error&&h('div',{role:'alert',className:'at-error'},error))
}
const area115={question:'问答',document:'文档',investigate:'排查与调研',change:'开发与操作',other:'其他'}
const size115={single:'简短',multiple:'多项或较长',complex:'多项长请求',unknown:'范围未知'}
function ReviewSegments115({data}){
  const [open,expand]=useState(false),[limit,more]=useState(10)
  const rows=data.segments||[],ui=Object.entries(data.interfaceMs||{})
  if(!rows.length&&!ui.length)return null
  const latency=s=>s.n?s.median+' / '+s.p95+' 毫秒（'+s.n+' 项）':'未知'
  const rate=s=>s.n?Math.round(s.rate*1000)/10+'%（'+s.count+'/'+s.n+'）':'暂无样本'
  const quality=q=>!q?.tracked?hint('未记录本组的交付质量样本。'):box('at-stack',
    hint('已跟踪 '+q.tracked+' 项原始需求 · 人工催办率 '+rate(q.reminders)+' · 返工率 '+rate(q.rework)),
    hint('首次交付合格率 '+rate(q.firstPass)+' · 暂停或撤销后误派 '+
      (q.stops==null?'未知':q.stops?q.misdispatches+' 次（'+q.stops+' 次暂停或撤销）':'暂无样本')),
    hint('合格交付 '+q.passed+' 项 · 耗时 '+latency(q.elapsed)+' · 平均费用 '+(q.estimated?'含补估 ':'')+
      reviewFee(q.meanFee)+'（可计价 '+q.priced+'/'+q.passed+' 项）'),
    q.clauses&&hint('变更分项（'+q.clauses.n+' 项需求） · 当前有效 '+q.clauses.current+' 条 · 合并重复 '+q.clauses.duplicate+
      ' 条 · 已替换 '+q.clauses.replaced+' 条 · 已撤销 '+q.clauses.revoked+' 条'),
    reviewRoutes127(q.routing),hint('原账单未计价率 '+rate(q.unpriced)))
  return h('details',{className:'at-item at115-insights',onToggle:e=>expand(e.currentTarget.open)},
    h('summary',null,'响应速度与人工操作 · 按版本和任务分组'),
    open&&box('at-stack',
      hint('耗时按中位数 / P95 展示。首次结果取直答或成员首份交付。界面耗时取本标签页各类最近 128 次操作中的成功样本。仅展示备用记录计为未定位，取消不计入。'),
      ...ui.map(([k,s])=>hint(({plan:'切到整体计划',qa:'切到问答轮次',jump:'定位主会话消息'})[k]+
        (s.attempts?' · 成功 '+s.n+'/'+s.attempts:'')+' · '+latency(s)+
        (s.request&&s.after?' · 请求等待 '+latency(s.request)+' · 收到后至下一帧 '+latency(s.after):''))),
      data.interfaceMs?.jump?.history&&hint('其中需加载历史消息 · 成功 '+data.interfaceMs.jump.history.n+'/'+
        data.interfaceMs.jump.history.attempts+' · '+latency(data.interfaceMs.jump.history)),
      data.interfaceMs?.jump?.history?.loading&&hint('成功定位中的历史加载等待 '+latency(data.interfaceMs.jump.history.loading)+
        ' · 其余定位耗时 '+latency(data.interfaceMs.jump.history.other)),
      ...['history','warm'].map(key=>{
        const jump=data.interfaceMs?.jump?.[key]
        return jump?.lookup&&jump.restore&&hint((key==='history'?'需加载历史':'已加载消息')+' · '+jump.lookup.n+
          ' 次 · 查找和等待渲染 '+latency(jump.lookup)+' · 筛选和滚动 '+latency(jump.restore))
      }),
      !ui.length&&hint('本页还没有切换或定位样本。完成操作后刷新复盘即可查看。'),
      ...rows.slice(0,limit).map(s=>h('div',{className:'at-item',key:[s.release,s.category,s.size,s.kind].join('/')},
        h('strong',null,[s.release?'v'+s.release:'历史版本未知',area115[s.category],size115[s.size],reviewKinds[s.kind]].join(' · ')),
        hint('完成 '+s.done+'/'+s.total+' 项 · 返工 '+s.reworked+' 项 · 人工操作 '+(s.actions==null?'未知':s.actions+' 次（记录 '+s.actionSamples+' 项）')),
        hint('首次结果 '+latency(s.first)+' · 完成 '+latency(s.elapsed)),
        hint('完成项平均 '+reviewTokens(s.meanTokens)+' · '+(s.estimated?'含补估 ':'')+reviewFee(s.meanFee)),
        quality(s.quality))),
      limit<rows.length&&btn('查看后续分组',()=>more(n=>n+10),'border'),
      hint('类型和规模按原始要求估算。人工操作只统计任务控制、加时、验收等界面操作。人工催办仅统计明确关联的催交或加急消息，同一需求计一次，普通追问除外。'),
      hint('比率按已完成、需核对或汇总失败的可核对样本计算，括号内为命中项和样本数。误派按同一修复指令暂停或撤销后、恢复前新增的分工计数。'),
      hint('分工建议与实际方式分开统计。按不同执行成员计人数，重试不增加人数。单次调查可由负责人独立完成。误暂停只计你在需求明细中主动标记的操作。'),
      hint('首次合格需有明确通过记录。自动收尾不算验收。合格项费用缺失或存在未归属调用时，平均费用显示未知。原账单未计价率包含后来补估的需求。')))
}
const efficiencyModes130={answer:'简单问答',investigate:'单人调查',parallel:'并行协作',plan:'整体计划',other:'其他或执行记录不足'}
function reviewRoutes138(data){
  if(!data)return null
  const {routes,comparable,excluded}=data
  const time=v=>v.median+' / '+v.p95
  const share=v=>Math.round(v.count/v.n*1000)/10+'%（'+v.count+'/'+v.n+'）'
  const metrics=[
    ['tokens','合格交付平均 Token',v=>v.mean==null?'未知':Math.round(v.mean).toLocaleString()],
    ['first','首个有效结果（毫秒）',time],['elapsed','完成耗时（毫秒）',time],
    ['repeats','重复派发',v=>share(v)+' · '+v.total+' 次'],['rework','返工',share],['intervention','用户介入',share]
  ]
  if(comparable.followups)metrics.push(['followups','关联补充与追问',v=>share(v)+' · '+v.total+' 次'])
  const cell=(r,key,format)=>{
    const v=r[key]
    const value=v.n?format(v):v.missing?'未知':'暂无样本'
    return h('td',{key:r.actual},value,
      !!(v.n||v.missing)&&hint([comparable[key].includes(r.actual)&&'可比',v.n+' 项',v.missing&&'缺 '+v.missing+' 项'].filter(Boolean).join(' · ')))
  }
  return h('div',{className:'at105-compare'},
    h('table',{'aria-label':'同类任务按实际参与成员对比'},
      h('thead',null,h('tr',null,...['实际执行','负责人直答','单人','多人'].map(t=>h('th',{key:t,scope:'col'},t)))),
      h('tbody',null,
        h('tr',null,h('th',{scope:'row'},'合格 / 完成 / 总数'),...routes.map(r=>h('td',{key:r.actual},[r.passed,r.done,r.total].join(' / '),
          !!r.unverified&&hint('无验收结论 '+r.unverified+' 项')))),
        ...metrics.map(([key,label,format])=>h('tr',{key},h('th',{scope:'row'},label),...routes.map(r=>cell(r,key,format)))))),
    !Object.values(comparable).some(v=>v.length)&&hint('直答、单人、多人可比样本不足，仅展示记录。'),
    !!excluded&&hint('整体计划或执行人数不明 '+excluded+' 项，仅列入下方路径明细。'))
}
function ReviewBaseline134({data}){
  const [open,expand]=useState(false),[limit,more]=useState(6)
  if(!data)return null
  if(!data.groups.length)return hint('还没有可核对的原始需求。采样后刷新复盘即可查看同类任务基线。')
  const pathName=path=>{
    const [kind,actual]=path.split('/')
    return [reviewKinds[kind],actual==='parallel'?'并行协作':route127[actual]].filter(Boolean).join(' · ')
  }
  const time=v=>v.n?v.median+' / '+v.p95+' 毫秒（'+v.n+' 项）':'暂无计时'
  const freq=v=>v.n?v.total+' 次（'+v.count+'/'+v.n+' 项）':'暂无记录'
  const labels={elapsed:'完成耗时中位数',tokens:'合格交付平均 Token',fee:'合格交付平均费用'}
  const path=p=>h('div',{key:p.path,className:'at-stack'},
    h('strong',null,pathName(p.path)+' · 完成 '+p.done+'/'+p.total+' 项'),
    !!p.highest.length&&hint('可比路径中最高 · '+p.highest.map(k=>labels[k]).join('、')),
    hint('完成 '+time(p.elapsed)+' · 首个有效结果 '+time(p.first)),
    !!p.summary.n&&hint('成员交付至负责人汇总 '+time(p.summary)),
    hint('人工操作 '+freq(p.actions)+' · 用户纠错 '+freq(p.corrections)),
    hint('同文重复委派 '+freq(p.repeats)+' · 汇总补写 '+freq(p.rewrites)+' · 返工 '+(p.resolved?p.reworked+'/'+p.resolved+' 项':'暂无样本')),
    hint('合格交付 '+p.passed+' 项 · 平均用量 '+(p.meanTokens==null?'未知':Math.round(p.meanTokens).toLocaleString()+' Token')+
      '（完整计量 '+p.metered+'/'+p.passed+'） · 平均费用 '+reviewFee(p.meanFee)+'（可计价 '+p.priced+'/'+p.passed+'）'),
    !!p.passed&&(p.passed<data.minimum||p.priced<p.passed||p.estimated>0)&&hint([
      p.passed<data.minimum&&'合格样本不足 '+data.minimum+' 项',
      p.metered<p.passed&&'用量不完整 '+(p.passed-p.metered)+' 项',
      p.missingPrice&&'缺少模型价格 '+p.missingPrice+' 项',
      p.priced+p.missingPrice<p.metered&&'账单未核实 '+(p.metered-p.priced-p.missingPrice)+' 项',
      p.estimated&&'含现价补估 '+p.estimated+' 项'
    ].filter(Boolean).join(' · ')))
  return h('details',{className:'at-item',onToggle:e=>expand(e.currentTarget.open)},
    h('summary',null,'同类任务基线 · '+data.groups.length+' 组'),
    open&&box('at-stack',
      hint('仅比较本会话内版本、类型和规模相同的需求。每项指标至少需要两条路径，各有 '+data.minimum+' 项完整样本。类别或路径未知、费用含补估时不参与相应比较。'),
      hint('单人和多人按实际执行成员去重，合并点名与委派。标有「可比」的单元格可在同行对照。无明确通过记录的直答不计入合格交付。'),
      hint('耗时为完成项的中位数 / P95。重复派发、返工、用户介入按涉及的需求占比计算，限已完成、需核对或汇总失败的需求。用户介入统计已记录的界面操作、关联纠错或催办，每项需求计一次。'),
      data.unassigned&&hint('有调用或分工无法归属，合格交付平均用量和费用暂不计算。'),
      ...data.groups.slice(0,limit).map(g=>h('div',{key:[g.release,g.category,g.size].join('/'),className:'at-item'},
        h('strong',null,['v'+g.release,area115[g.category],size115[g.size],g.total+' 项'].join(' · ')),
        reviewRoutes138(g.comparison),
        hint(Math.max(...Object.values(g.eligible))<2?'路径明细 · 可比样本不足，仅展示记录。':
          '满足比较条件的路径数 · 耗时 '+g.eligible.elapsed+' · Token '+g.eligible.tokens+' · 费用 '+g.eligible.fee),
        ...g.paths.map(path))),
      limit<data.groups.length&&btn('查看更多基线',()=>more(n=>n+6),'border'),
      hint('自动收尾不算验收。重复派发指同一成员收到相同任务文本，可能是必要的复核。观察差异无法推算节省比例，不会自动切换团队。')))
}
function reviewEfficiency130(data){
  if(!data)return null
  const tokens=n=>Number.isFinite(n)?Math.round(n).toLocaleString()+' Token':'未知'
  const freq=v=>v.n?v.total+' 次（'+v.count+'/'+v.n+' 项）':'暂无记录'
  const ratio=v=>v.n?v.count+'/'+v.n+' 项':'暂无样本'
  const first=v=>v.n?v.median+' / '+v.p95+' 毫秒（'+v.n+' 项）':'暂无样本'
  return h('details',{className:'at-item at130-efficiency'},
    h('summary',null,'按实际执行方式复盘 · '+data.tracked+' 项原始需求'),
    box('at-stack',
      hint('按版本分别统计。另有 '+data.excluded+' 条记录未纳入，含追加、控制消息和缺少采样依据的历史记录。'),
      h(ReviewBaseline134,{data:data.baseline}),
      ...data.groups.map(g=>h('div',{className:'at-item',key:g.release+'/'+g.mode},
        h('strong',null,efficiencyModes130[g.mode]+' · v'+g.release+' · 完成 '+g.done+'/'+g.total+' 项'),
        hint('首个有效结果（中位数 / P95） '+first(g.firstResult)),
        hint('人工操作 '+freq(g.actions)+' · 用户纠错 '+freq(g.corrections)+' · 汇总补写 '+freq(g.rewrites)),
        hint('返工 '+ratio(g.rework)+' · 暂停或撤销后误派 '+(g.stops?g.misdispatches+' 次（'+g.stops+' 次暂停或撤销）':'暂无样本')),
        hint('终止前未接单 '+(g.endedAssignments?g.unreceived+'/'+g.endedAssignments+' 项分工':'暂无样本')+' · 同文重复委派 '+g.repeatDispatches+' 次'),
        hint('合格交付 '+g.passed+' 项 · 平均用量 '+tokens(g.meanPassedTokens)+'（完整计量 '+g.metered+'/'+g.passed+' 项）'),
        hint('其中缓存平均读取 '+tokens(g.meanCacheRead)+' · 写入 '+tokens(g.meanCacheWrite)+'（记录 '+g.cached+'/'+g.passed+' 项）'),
        hint('合格交付平均费用 '+(g.estimated?'含补估 ':'')+reviewFee(g.meanPassedFee)+'（可计价 '+g.priced+'/'+g.passed+' 项） · 原账单未计价 '+ratio(g.unpriced)))),
      hint('整体计划单列。并行要求不同成员同一时段已接单并在执行。简单问答取简短问题的负责人直答，单人调查取负责人独查或单成员调查。串行多人归入其他。'),
      hint('首次计时取有效直答或已核对来源的成员交付，剔除纯回执、已替换或核验未通过的结果。自动收尾不计为合格交付。'),
      hint('操作、纠错、补写的括号内为涉及需求数和可统计需求数。纠错只计明确关联的用户纠错消息，补写只计实际发出的只读修正。同文委派和未接单终止仅供排查。'),
      hint('缓存已计入输入。合格样本中相应数据缺失或存在未归属调用时，该项平均值显示未知。')))
}
function ProjectReview59({profiles}){
  const [estimate,estimateAtCurrent]=useState(false)
  const [page,turnPage]=useState(0),size=20
  const [open,toggle]=useState(false),[sessions,list]=useState([]),[selected,select]=useState('')
  const [result,show]=useState(null),[loading,load]=useState(false),[error,report]=useState('')
  const [preview,inspect]=useState(false),[details,detail]=useState(false),[rev,update]=useState(0)
  const current=sessions.find(s=>s.session===selected)
  useEffect(()=>{
    if(!open)return
    let active=true
    const ctrl=typeof AbortController==='undefined'?null:new AbortController()
    load(true);report('');show(null);inspect(false);turnPage(0)
    const op=current?'read':'list'
    api('projectReview',{op,...current&&{session:current.session,workspaceId:current.workspaceId,
      team:current.team,bindingId:current.bindingId,details,estimate}},ctrl?.signal).then(r=>{
      if(!active)return
      if(current){
        const ua=globalThis.navigator?.userAgent||''
        const browser=['Edg','Chrome','Firefox','Version'].map(k=>ua.match(new RegExp(k+'/([0-9.]{1,40})'))).find(Boolean)
        show({...r,preview:{...r.preview,browser:browser?.[0]||'未知',
          interfaceMs:typeof timings115==='function'?timings115(current):{}}})
      }
      else list(r.sessions)
    }).catch(e=>{if(active)report(e.message||'复盘暂时不可用')}).finally(()=>{if(active)load(false)})
    return ()=>{active=false;ctrl?.abort()}
  },[open,current,details,rev,estimate])
  const reset=()=>{show(null);inspect(false);report('');detail(false);estimateAtCurrent(false)}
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
      current&&h('div',{className:'at-stack at110-pricing'},
        check('用当前模型单价补估历史未计价请求',estimate,v=>{show(null);inspect(false);estimateAtCurrent(v)}),
        estimate&&hint('只补估可逐笔核对的请求，缓存按输入计。保留已有费用，不改历史账本和预算。')),
      result&&box('at-stack',
        result.rows.some(r=>r.costGap==='price')&&hint(estimate?'仍缺少单价，请在下方「模型计价与累计预算」补全后刷新。':'存在未计价请求。可在下方「模型计价与累计预算」填写单价后开启补估。'),
        result.rows.some(r=>r.estimated)&&hint('本次复盘及导出费用含现价补估，共 '+result.rows.filter(r=>r.estimated).length+' 项需求。'),
        line(h('strong',null,result.rows.length+' 项需求'),hint('未归属 · '+result.preview.orphanCalls+' 次模型请求，'+result.preview.orphanRuns+' 项分工')),
        reviewCompare105(result.preview.comparison),
        reviewEfficiency130(result.preview.efficiency),
        h(ReviewSegments115,{data:result.preview}),
        ...result.preview.groups.map(g=>h('div',{className:'at-item',key:g.kind},
          line(h('strong',null,reviewKinds[g.kind]+' · '+g.count+' 项'),tag(reviewTokens(g.tokens)+(g.incomplete?' · 不完整':''))),
          hint('已完成 '+g.states.done+' 项 · 中位耗时 '+reviewTime(g.medianMs)+'（'+g.finishedSamples+' 项可计时） · 验收通过 '+g.passed+' 项 · 未通过 '+g.failed+' 项'),
          g.closures&&Object.values(g.closures).some(Boolean)&&hint(Object.entries(g.closures).filter(([,n])=>n).map(([k,n])=>closure110[k]+' '+n+' 项').join(' · ')),
          hint('重试 '+g.retries+' 次 · 续跑 '+g.resumes+' 次 · 已恢复 '+g.recovered+' 项分工 · 当前告警 '+g.alerts+' 项'),
          (g.repeatReads>0||g.repeatDispatches>0)&&hint('可核对 · 重复读取 '+g.repeatReads+' 次 · 同文委派 '+g.repeatDispatches+' 次'),
          hint('每项合格交付成本 '+reviewFee(g.costPerPass)+' · '+g.unpriced+' 项费用未知'))),
        hint('自动收尾不计为人工验收。缺少价格、漏报或无法归属时费用显示未知。未关联的外部验收和人工耗时不计。'),
        result.rows.length>size&&line(btn('上一页',()=>turnPage(n=>n-1),'border',page===0),
          hint('需求明细 · 第 '+(page+1)+' / '+Math.ceil(result.rows.length/size)+' 页'),
          btn('下一页',()=>turnPage(n=>n+1),'border',(page+1)*size>=result.rows.length)),
        ...result.rows.slice(page*size,(page+1)*size).map(r=>h('details',{key:r.key,className:'at-item'},
          h('summary',null,(closure110[r.closure]||reviewStates[r.state])+(r.reworked?' · 有返工':'')+' · '+r.title),
          hint([reviewKinds[r.kind],format(r.start),reviewTokens(r.tokens)+(r.partial?'（不完整）':'')].join(' · ')),
          r.mode&&hint(efficiencyModes130[r.mode]+' · 首个有效结果 '+reviewTime(r.firstResultMs)+
            ' · 用户纠错 '+r.userCorrections+' 次 · 汇总补写 '+r.summaryCorrections+' 次'),
          r.suggested&&hint('建议'+route127[r.suggested]+' · 实际'+(route127[r.actual]||'待确认')),
          r.afterFollowup!=null&&hint('追加后补写汇总 '+r.afterFollowup+' 次'),
          ...(r.holds||[]).map(hold=>h(HoldFeedback127,{key:hold.source,current,hold,anchor:r.key,onSaved:()=>update(n=>n+1)})),
          hint('首次结果 '+reviewTime(r.firstMs)+' · 总耗时 '+reviewTime(r.elapsedMs)),
          r.workers>0&&hint('成员交付 '+reviewTime(r.workerMs)+' · 交付至汇总 '+reviewTime(r.summaryMs)),
          hint(reviewTotals(r)),r.hints&&hint(repeatHint60(r.hints)),hint(closure110[r.closure]||'验收 · '+({passed:'已通过',failed:'未通过',unknown:'无明确结论'}[r.verdict])))),
        result.rows.length>0&&line(check('附带匿名逐项数据',details,v=>{inspect(false);show(null);detail(v)}),
          btn(preview?'关闭预览':'预览脱敏报告',()=>inspect(!preview),'border at59-preview')),
        preview&&box('at-stack',hint('下方是将要保存的完整 JSON。仅下载到本机，不会上传。'),
          h('pre',{className:'at59-json',tabIndex:0},json),btn('下载脱敏报告',save,'primary at59-save')))))
}
