// Only render the server's public event labels and summaries. Keep the
// log attached to its run, even when this member is working in parallel.
function WorkerLog({sid,data,p,chat=false,locate,actions,initialOpen=false,manageTime=false,hasAlert=false,brief=false}){
  const [open,toggle]=useState(initialOpen)
  const m=p.execution?.monitor
  if(!m||p.execution.task===null)return null
  const text=v=>typeof v==='string'?v.trim():''
  const level=v=>['warning','danger','recovered'].includes(v)?v:'info'
  const tone=level(m.level),inCard=hasAlert&&(tone==='warning'||tone==='danger')
  const alert=!inCard&&(tone==='warning'||tone==='danger')
  const resuming=tone==='info'&&p.status==='running'&&p.receipt?.resumes>0&&p.receipt.label==='自动续跑中'
  const writer=writerReview154(p)
  const title=resuming?p.receipt.label:text(m.title),detail=text(m.detail),advice=text(writer?.advice||m.advice),last=text(m.lastSuccess)
  const clock=t=>Number.isFinite(t)&&t>0?new Date(t).toLocaleTimeString('zh-CN',{hour12:false}):''
  const events=open&&Array.isArray(m.events)?m.events.filter(x=>text(x?.label)).reverse():[]
  if(brief)return h('div',{className:'at55-log','data-level':tone,'data-log-run':p.run},
    box('at55-head at66-actions',actions,alert&&title&&h('strong',null,roundExcerpt37(title)),
      h('button',{type:'button',className:'at9-link at55-toggle','aria-expanded':open,
        'aria-label':(open?'收起':'展开')+'执行日志 · '+(p.name||'成员'),
        onClick:()=>toggle(!open)},open?'收起日志':'执行日志',glyph(open?'down':'chev')),
      locate&&alert&&btn('定位原问题',locate,'at9-link at55-locate')),
    open&&box('at9-subtle',roundExcerpt37(detail||last||title||'暂无进展'),
      ...events.slice(0,2).map((e,i)=>h('div',{key:i},clock(e.at)+' · '+roundExcerpt37(text(e.label))))))
  const compact=open&&tone==='info'&&!resuming&&events.length>0&&
    !!(m.activity?.recent?.length||p.progress?.length)&&!m.checkpoint?.blocked
  const content=h('div',{className:'at55-log','data-level':tone,'data-log-run':p.run},
    box(actions&&!alert?'at55-head at66-actions':'at55-head',
      !alert&&actions,
      (alert||resuming)&&title&&h('strong',{role:chat&&alert?'status':undefined},title),
      h('button',{type:'button',className:'at9-link at55-toggle','aria-expanded':open,
        'aria-label':(open?'收起':'展开')+'执行日志 · '+(p.name||'成员'),onClick:()=>toggle(!open)},
        open?'收起日志':'执行日志',glyph(open?'down':'chev')),
      chat&&!inCard&&writer&&writerAction154(sid,data,p),
      locate&&alert&&btn('定位原问题',locate,'at9-link at55-locate')),
    (open||chat&&!hasAlert)&&workerActivity(p,m,open,clock,chat&&hasAlert),
    (open||chat&&alert)&&(!m.activity?.action||alert||resuming)&&detail&&detail!==title&&box('at55-detail',detail),
    (open||chat&&!inCard&&tone==='danger')&&last&&!m.checkpoint&&box('at55-success','最后成功 · '+last),
    !compact&&m.checkpoint&&(open||!inCard&&(resuming||chat&&alert))&&workerCheckpoint(m),
    open&&data?.canPost&&p.receipt?.mayRecheckWrites&&p.receipt.request&&
      h(RecheckWrites113,{sid,data,p,key:p.run+':'+p.receipt.request}),
    (open||chat&&alert)&&advice&&advice!==detail&&advice!==m.checkpoint?.next&&box('at55-advice',advice),
    !inCard&&m.extension&&deadlineAction(sid,data,p,open||alert||manageTime),
    open&&h(compact?'details':React.Fragment,compact?{className:'at55-technical'}:null,
      compact&&h('summary',null,'执行细节 · '+events.length+' 条事件'),
      compact&&m.checkpoint&&workerCheckpoint(m),
      box('at55-times',
        Number.isInteger(m.attempt)&&m.attempt>0&&span('','第 '+m.attempt+' 次尝试'),
        m.activity?.steps>0&&h('span',{title:'DSH 记录的执行步数，与整体计划分开计数'},'模型执行 '+m.activity.steps+' 步'),
        clock(m.startedAt)&&span('','开始 '+clock(m.startedAt)),
        clock(m.lastProgressAt)&&span('','最近进展 · 操作成功 '+clock(m.lastProgressAt)),
        !deadlineTarget(sid,data,p)&&clock(m.deadlineAt)&&span('','本次截止 '+clock(m.deadlineAt))),
      events.length>0?h('div',{className:'at55-history',role:'list','aria-label':'执行事件，最近在前',tabIndex:0},
        ...events.map((event,i)=>h('div',{className:'at55-event',role:'listitem',
          'data-level':level(event.level),key:events.length-i},
          h('time',{title:event.at?format(event.at):undefined},clock(event.at)||'—'),
          box('',h('b',null,Number.isInteger(event.attempt)&&event.attempt>0&&m.attempt>1?'第 '+event.attempt+' 次 · ':'',text(event.label)),
            text(event.detail)&&box('at55-note',text(event.detail),
              Number.isFinite(event.elapsedMs)?' · '+elapsed(event.elapsedMs):'')))),
        m.truncated&&(chat&&sid&&data?.bindingId&&p.thread&&typeof FullHistoryToggle143==='function'?
          h(FullHistoryToggle143,{sid,data,p,key:p.run}):box('at55-note','更早的事件已省略。'))):
        box('at55-note','暂无可核对的执行事件。')))
  return actions&&alert?box('at65-warning',box('at66-actions',actions),content):content
}
// Open the existing run-scoped decision in the composer. No retry, file
// verification or acceptance is issued by this navigation action.
function writerAction154(sid,data,p){
  if(!data.canPost||!p.run||!p.thread)return null
  const check=p.receipt.operationOutcome?.state==='unknown'&&p.receipt.mayRecheckWrites
  return btn(p.receipt.code==='writer_required'?'核对必改文件':'核对合并结果',
    ()=>requestAction143(sid,data,{run:p.run,...check&&{check:true}}),'at9-link at154-writer')
}
function RecheckWrites113({sid,data,p,offer}){
  const lock=useRef(false),[busy,setBusy]=useState(false),[result,report]=useState('')
  const run=async()=>{
    if(lock.current)return
    lock.current=true;setBusy(true);report('')
    try{
      const {version,request}=p.receipt
      const answer=await api('groupControl',{session:sid,bindingId:data.bindingId,team:data.team,thread:p.thread,
        run:p.run,member:p.member,request,version,op:'recheckWrites',confirmed:true})
      const writer=writerReview154(p)
      const verified=writer?'已记录的写入与当前文件一致。'+(writer.code==='writer_required'?
        '仍需逐个核对必改文件，补齐漏项。':'仍需核对合并结果是否满足验收条件。')+'未重发任务。':
        '文件与原写入记录一致。分工仍中断，未重发任务。'
      report(answer?.verified===true?verified:answer?.reason||'未确认核验结果，请刷新后查看。')
    }catch(e){report(e.message||'无法核验，请先查看原会话。')}
    finally{lock.current=false;setBusy(false);await refresh(sid,true)}
  }
  const button=h('button',{type:'button',className:offer?'at9-action at143-option':'at9-link',disabled:busy,onClick:run},
    busy?'正在核验…':'重新核验文件')
  return box('at55-times',
    offer?offer(button):button,
    h('span',{role:'status'},result||'只读比对原分工文件，不重发任务。'))
}
function writerReview154(p){
  const r=p.receipt
  if(r?.state==='failed'&&!r.nextRun&&!p.execution?.leaderReview?.nextRun&&p.execution?.task!==null&&
    ['writer_required','merge_business'].includes(r.code))return r
}
// Use the same public reports as the conversation. Never copy their text to
// the persisted diagnostics, so removing a message removes its log preview.
function workerActivity(p,m,open,clock,inMember=false){
  const a=m.activity
  const reports=open&&Array.isArray(p.progress)?p.progress.filter(r=>r?.text?.trim()):[]
  if(!a&&!reports.length)return null
  const now=Date.now()
  const live=a?.action&&['running','recovering'].includes(p.status)&&!p.receipt?.paused&&
    !['paused','stopping','stopped','replaced'].includes(p.receipt?.state)
  const last=a?.recent?.at(-1)
  const since=live&&a.since&&now-a.since
  const silent=live&&!a.operations&&a.lastSignalAt&&now-a.lastSignalAt
  const receipts=a?.operations&&workerReceipts107(a)
  const status={done:'完成',failed:'未成功',denied:'未获授权',unconfirmed:'待核对'}
  if(!open&&!live)return null
  return h('div',{className:'at55-activity','aria-label':'分工进展'},
    a?.stage&&box('at55-stage',a.stage),
    live&&box('at55-current',h('strong',null,a.headline||a.action),since>=1000&&span('',' · '+elapsed(since))),
    open&&live&&!a.notice&&a.next&&box('at55-note','下一步 · '+a.next),
    receipts&&box('at107-receipts',h('b',null,'工具回执'),span('',receipts),
      clock(a.lastReceiptAt)&&h('time',{title:format(a.lastReceiptAt)},'更新于 '+clock(a.lastReceiptAt))),
    live&&a.notice&&box('at55-quiet',workerAdvice107(a,now)),
    live&&silent>=30000&&silent<now&&box('at55-quiet','已有 '+elapsed(silent)+' 未收到新进展，尚不能确认是否卡住。'),
    !open&&last&&box('at55-note','上次操作 · '+last.label+' · '+status[last.state]),
    open&&reports.length>0&&box('at55-reports',h('strong',null,'成员汇报 · '+reports.length+' 次'),
      ...reports.reverse().map((r,i)=>h('div',{key:reports.length-i},
        box('at55-report',h('time',{title:format(r.time)},clock(r.time)),span('',r.text)),
        (r.steps?.length||r.blocker)?i===0&&!inMember?workerSteps101(r,live):
          i>0&&h('details',{className:'at101-previous'},h('summary',null,'本次汇报的步骤'),workerSteps101(r,false)):null))),
    open&&a?.recent?.length>0&&box('at55-steps',h('strong',null,'最近的工具回执'),
      ...a.recent.slice().reverse().map((step,i)=>h('div',{key:i,className:'at55-report','data-state':step.state},
        h('time',null,clock(step.at)),span('',step.label+(step.count>1?' × '+step.count:'')+' · '+(status[step.state]||'待核对'))))),
    open&&live&&!reports.length&&box('at55-note','成员尚未汇报阶段成果，当前显示系统记录的动作。'))
}
// A member supplies a complete snapshot. Never mix a step or a blocker from
// an earlier revision with the latest report, nor infer acceptance from it.
function progressFocus101(r){
  if(r.blocker)return '遇到阻塞 · '+r.blocker
  const active=r.steps.filter(s=>s.state==='active')
  if(active.length)return '正在做 · '+active[0].title+(active.length>1?' 等 '+active.length+' 项':'')
  const next=r.steps.find(s=>s.state==='next')
  if(next)return '下一步 · '+next.title
  return '已汇报 '+r.steps.length+' 项步骤完成'
}
function workerSteps101(r,working){
  const steps=r.steps||[],next=steps.findIndex(s=>s.state==='next')
  const done=steps.filter(s=>s.state==='done').length
  const labels=working?{done:'已完成',active:'进行中',next:'待执行',blocked:'受阻'}:
    {done:'已完成',active:'当时进行中',next:'当时待执行',blocked:'当时受阻'}
  return h('section',{className:'at101-progress','aria-label':'成员步骤汇报'},
    box('at101-progress-title',h('b',null,working?'成员汇报的步骤':'汇报时的步骤'),
      steps.length>0&&span('','已完成 '+done+' / '+steps.length),
      r.time>0&&h('time',{title:format(r.time)},'更新于 '+new Date(r.time).toLocaleTimeString('zh-CN',{hour12:false}))),
    r.blocker&&box('at101-blocker','阻塞原因 · '+r.blocker),
    steps.length>0&&h('ol',null,...steps.map((s,i)=>h('li',{className:'at101-step','data-state':s.state,key:i},
      span('at101-state',working&&i===next?'下一步':labels[s.state]),
      span('at101-title',s.title,s.note&&s.note!==r.blocker&&h('small',null,s.note))))))
}
// A tool receipt counts executions only. Neither a shell exit nor the
// member's description of a milestone is an acceptance decision.
function workerReceipts107(a){
  const parts=[]
  for(const item of a.operations){
    const counts=[]
    for(const [key,state] of [['done','成功'],['failed','失败'],['denied','未获授权']]){
      if(Number.isSafeInteger(item[key])&&item[key]>0)counts.push(state+' '+item[key]+' 次')
    }
    if(counts.length)parts.push(item.label+counts.join('，'))
  }
  return parts.join(' · ')
}
function workerAdvice107(a,now){
  const wait=a.stalledSince&&now>a.stalledSince?'已有 '+elapsed(now-a.stalledSince)+' 未收到新的成功回执。':''
  return (wait&&!a.failureStreak&&!a.blocked?wait:a.notice+'。'+wait)+(a.advice||'')
}
function workerCheckpoint(m){
  const {phase,completedTools,remaining,lastSuccessAt,verified,writes,reason,completed,next,at}=m.checkpoint
  const when=t=>Number.isFinite(t)&&t>0?format(t):''
  return h('div',{className:'at84-checkpoint','aria-label':'执行检查点'},
    box('at55-times',h('b',null,'执行检查点'),
      phase&&phase!==m.detail&&span('',phase),
      Number.isSafeInteger(completedTools)&&span('','工具成功 '+completedTools+' 次'),
      Number.isSafeInteger(remaining)&&span('','续跑额度剩余 '+remaining+' 次')),
    typeof reason==='string'&&reason&&![m.title,m.detail].includes(reason)&&box('at104-reason','中断原因 · '+reason),
    typeof completed==='string'&&completed?box('','最近确认 · '+completed+(when(at)?' · '+when(at):'')):
      m.lastSuccess&&box('','最后成功 · '+m.lastSuccess+(when(lastSuccessAt)?' · '+when(lastSuccessAt):'')),
    workerWrites104(writes),
    writes&&!writes.verified&&!writes.drifted&&m.checkpoint.writeIssue&&box('at104-reason','核验提示 · '+m.checkpoint.writeIssue),
    when(m.checkpoint.recheckedAt)&&box('at55-note','只读复核 · '+when(m.checkpoint.recheckedAt)+' · 未重发任务'),
    typeof next==='string'&&next&&next!==m.detail&&box('at104-next','下一步 · '+next),
    verified&&box('','上次核对 · '+when(verified.at)+' · '+verified.reason+' · 该轮 '+verified.steps+' 步，'+verified.reads+' 次只读操作'+
      (verified.reports>0?' · '+verified.reports+' 次进度上报':'')))
}
function workerWrites104(w){
  if(!w)return null
  const n=v=>Number.isSafeInteger(v)&&v>0?v:0
  const changes=[[w.changed,'内容已变'],[w.unchanged,'内容未变'],[w.unconfirmed,'未确认']]
    .filter(([value])=>n(value)).map(([value,label])=>label+' '+value+' 次')
  if(!changes.length)return null
  const checked=n(w.checked),drifted=n(w.drifted)
  const status=drifted?'有 '+drifted+' 个文件与上次写入结果不同，请先核对。':
    checked&&w.verified===true?'已复核 '+checked+' 个文件，内容与上次写入一致。':
    '尚未完整复核当前文件，请先核对已有改动。'
  return box('at104-writes',h('b',null,'文件写入记录'),box('',changes.join(' · ')),box('',status))
}
// A run can serve several requests. Only the current server-issued
// request may be extended, even if a different request has the same run.
function deadlineTarget(sid,data,p){
  const target=p?.execution?.monitor?.extension
  if(!target||!data?.canPost||data.sessionId!==sid||data.kind!=='team'||data.active===false||
    data.denied||data.pending||data.archived||!data.bindingId||target.session!==sid||
    target.team!==data.team||target.bindingId!==data.bindingId||target.run!==p.run||
    !target.request||!Number.isSafeInteger(target.revision)||target.revision<0||
    p.receipt?.request&&p.receipt.request!==target.request||p.status!=='running'||p.receipt?.nextRun||p.execution.task===null)return
  return target
}
function deadlineAction(sid,data,p,visible=true,offer){
  const target=deadlineTarget(sid,data,p)
  return target&&h(DeadlineControl,{key:target.request,sid,data,p,visible,offer})
}
// Logs, the task bar and alerts share the same in-flight action.
const deadlineUpdates=new Map()
function DeadlineControl({sid,data,p,visible=true,offer=node=>node}){
  const target=deadlineTarget(sid,data,p)
  const key=JSON.stringify([sid,data.team,data.bindingId,p.run,target?.request])
  const [,redraw]=useState(0),owner=useRef(null)
  const update=deadlineUpdates.get(key),state=update?.owner===owner?update:null
  useEffect(()=>{
    const receive=e=>{if(e.detail===key)redraw(n=>n+1)}
    changes.addEventListener('deadlineUpdate',receive)
    return ()=>changes.removeEventListener('deadlineUpdate',receive)
  },[key])
  useEffect(()=>{
    if(!visible||!target||state?.deadlineAt)return
    const timer=setInterval(()=>redraw(n=>n+1),1000)
    return ()=>clearInterval(timer)
  },[key,visible,state?.deadlineAt])
  if(!target||!visible&&!state)return null
  const publish=value=>{
    value.owner=owner
    deadlineUpdates.set(key,value)
    fire('deadlineUpdate',key)
    if(!value.pending)setTimeout(()=>{
      if(deadlineUpdates.get(key)!==value)return
      deadlineUpdates.delete(key);fire('deadlineUpdate',key)
    },10000)
  }
  const clock=t=>stamp(t)===stamp(Date.now())?new Date(t).toLocaleTimeString('zh-CN',{hour12:false}):format(t)
  const success=(minutes,at)=>'已延长 '+minutes+' 分钟 · 新截止时间 '+clock(at)
  const locked=s=>!!s?.pending||s?.previous===target.revision
  const extend=async minutes=>{
    if(locked(deadlineUpdates.get(key)))return
    const live=latest(sid),row=live?.projects?.find(item=>item.run===p.run)
    const current=deadlineTarget(sid,live,row)
    if(!current||current.bindingId!==target.bindingId||current.team!==target.team||
      current.request!==target.request||current.revision!==target.revision){
      publish({error:'当前请求已变化，请核对最新截止时间。'})
      return refresh(sid,true)
    }
    publish({pending:minutes})
    try{
      const result=await api('groupExtendDeadline',{...target,minutes})
      if(!Number.isSafeInteger(result?.deadlineAt)||result.deadlineAt<=0||result.minutes!==minutes||
        result.revision!==target.revision+1)throw Error('未能确认延期结果，请刷新后核对截止时间。')
      publish({previous:target.revision,minutes,deadlineAt:result.deadlineAt})
      // The warning card may disappear as soon as the clock is renewed.
      if(right?.mounted.getSnapshot()===sid)try{deliveryMenus?.notify?.(p.name+' · '+success(minutes,result.deadlineAt),true)}catch{}
    }catch(e){publish({error:e.message||'无法延长本次请求，请核对执行状态。'})}
    finally{await refresh(sid,true)}
  }
  const at=update?.deadlineAt||p.execution.monitor.deadlineAt,left=at-Date.now()
  const title='仅延长当前分工的本次请求，适用于单步、无进展和总时限。团队与成员配置保持不变，上游请求和模型服务仍可能独立超时。'
  // Keep the countdown and its three exact durations together. The composer
  // and existing log entry share the same request lock and revision check.
  return offer(h('div',{className:'at-deadline',role:'group',title,'aria-label':'延长本次请求 · '+p.name,'data-extend-run':p.run},
    visible&&h('strong',{className:'at-deadline-time'},glyph('clock'),'延长本次请求'),
    state?.deadlineAt?h('span',{role:'status'},success(state.minutes,at)):
      visible&&Number.isFinite(at)&&span('','本次截止 '+clock(at)+(left>0?' · 剩余 '+elapsed(Math.ceil(left/1000)*1000):'')),
    visible&&box('at-deadline-options',...[15,30,60].map(minutes=>h('button',{key:minutes,type:'button',className:'at9-action',title,
      'data-extend-minutes':minutes,disabled:locked(update),onClick:()=>extend(minutes)},
      update?.pending===minutes?'延长中…':'+'+minutes+' 分钟'))),
    state?.error&&h('div',{className:'at9-error',role:'alert'},state.error)))
}
