// Share one clock among visible, expanded live plans. It only advances the
// ruler. All state changes arrive through the normal sessionInfo updates.
let laneClock40
function subscribeLane40(listener){
  if(!laneClock40){
    const listeners=new Set()
    let timer
    const tick=()=>{const now=Date.now();for(const fn of listeners)fn(now)}
    const stop=()=>{clearInterval(timer);timer=null}
    const sync=()=>{
      stop()
      if(!document.hidden){tick();timer=setInterval(tick,1000)}
    }
    document.addEventListener('visibilitychange',sync)
    laneClock40={listeners,dispose(){stop();document.removeEventListener('visibilitychange',sync)}}
    sync()
  }
  const clock=laneClock40
  clock.listeners.add(listener)
  return ()=>{
    clock.listeners.delete(listener)
    if(!clock.listeners.size){clock.dispose();laneClock40=null}
  }
}
function laneStamp40(at,dates=false){
  if(!at)return '—'
  const d=new Date(at)
  return (dates?(d.getMonth()+1)+'/'+d.getDate()+' ':'')+d.toTimeString().slice(0,8)
}
function laneElapsed40(ms){
  const s=Math.max(0,Math.floor(ms/1000))
  return s>=3600?Math.floor(s/3600)+'时'+Math.floor(s%3600/60)+'分':
    s>=60?Math.floor(s/60)+'分'+s%60+'秒':s?s+'秒':Math.round(ms)+'毫秒'
}
function LaneDetail40({row,model,until,sid,data,original,graph,close}){
  const panel=useRef(null)
  useEffect(()=>{panel.current?.scrollIntoView?.({block:'nearest',behavior:'instant'})},[])
  const p=row.project,e=p?.execution||{},r=p?.receipt||{}
  const waiting=(e.waitingFor||[]).map(id=>model.byRun.get(id)).filter(child=>child&&!child.hidden)
  const parent=model.byRun.get(row.parent),previous=row.previousRun&&model.byRun.get(row.previousRun)
  const tokens=e.tokens??r.tokens,tools=e.toolCount??r.toolCount
  const summary=[e.actualModel,Number.isFinite(tokens)&&tokens.toLocaleString()+' Token',Number.isFinite(tools)&&tools+' 次工具调用',
    r.attempt>1&&'第 '+r.attempt+' 次尝试',r.resumes>0&&'续跑 '+r.resumes+' 次'].filter(Boolean)
  const times=[row.start&&laneStamp40(row.start,true),row.end?laneStamp40(row.end,true):row.live?'现在':''].filter(Boolean)
  return h('section',{ref:panel,className:'at40-detail','aria-label':'分工详情','data-signal':row.tone},
    box('at9-row',h('strong',{className:'at9-fill at9-ell'},row.name+' · '+row.label),
      h('button',{type:'button',className:'at9-icon','aria-label':'收起分工详情',onClick:close},glyph('x'))),
    box('at9-plain',row.task),
    row.reason&&row.reason!==row.label&&box('at40-reason',row.reason),
    row.advice&&row.advice!==row.reason&&box('at9-subtle',row.advice),
    parent&&!parent.hidden&&box('at9-subtle','上级分工 · '+parent.name+' · '+parent.task),
    previous&&!previous.hidden&&box('at9-subtle','前次分工 · '+previous.name+' · '+previous.task),
    row.after.length>0&&box('at9-subtle','前置步骤 · '+row.after.join('、')),
    ...waiting.map(c=>h('div',{key:c.id,className:'at9-subtle'},'等待 '+c.name+' · '+c.task+' · '+c.label)),
    times.length>0&&box('at9-subtle',times.join(' – '),row.start&&until?' · '+laneElapsed40(until-row.start):''),
    r.nativeAudit?.label&&box('at9-subtle',r.nativeAudit.label),
    row.partial&&box('at9-subtle','时间记录不完整，仅显示已记录的片段。'),
    summary.length>0&&box('at9-subtle',summary.join(' · ')),
    box('at9-links',btn('在流程图中查看',()=>graph(row),'at9-link'),
      p?.sessionId&&btn('成员会话 ↗',()=>original(p),'at9-link')),
    e.monitor&&h(WorkerLog,{key:p.run,sid,data,p}))
}
// A queued step has no run yet. The chart is keyed by room, binding and plan.
// Keep just enough of the step to recognize the next attempt in this chart.
function lanePick41(row,plan){
  if(row.run||row.status==='draft')return row.id
  const step=plan?.tasks?.find(t=>t.id===row.node&&!t.run)
  if(!step)return row.id
  return {id:row.id,plan:plan.id,node:step.id,task:step.task,member:step.member,
    count:step.versions?.length||0,previous:step.versions?.at(-1)?.run}
}
function laneBinding41(selection,plan,model){
  if(!selection||typeof selection==='string')return selection
  const step=plan?.id===selection.plan&&plan?.tasks?.find(t=>t.id===selection.node)
  if(!step||step.task!==selection.task||selection.member&&step.member!==selection.member)return null
  const versions=step.versions||[],n=selection.count
  if(n&&versions[n-1]?.run!==selection.previous)return null
  if(!step.run)return versions.length===n?selection:null
  const row=model.byRun.get(step.run)
  if(!row||row.hidden||row.node!==step.id||row.parent)return null
  if(versions.length){
    if(versions.length!==n+1||versions[n]?.run!==step.run)return null
  }else if(row.previousRun||row.project?.receipt?.attempt>1)return null
  return row.id
}
function Swimlanes40({chain,sid,data,index,graph,original,ended,initial,remember}){
  const model=React.useMemo(()=>laneModel40(chain,data,index),[chain,index])
  const {rows}=model
  const [now,tick]=useState(()=>Date.now()),[selected,pick]=useState(initial||null),[wide,expand]=useState(false)
  const [only,filter]=useState(false),dialog=useRef(null)
  const live=!ended&&rows.some(row=>row.live&&row.start)
  useEffect(()=>{if(live){tick(Date.now());return subscribeLane40(tick)}},[live])
  useEffect(()=>{
    if(!wide)return
    const el=dialog.current
    if(el&&!el.open)el.showModal()
    return ()=>{if(el?.open)el.close()}
  },[wide])
  const needed=row=>row.tone==='error'||row.tone==='wait'
  const pending=rows.filter(needed),working=rows.filter(r=>r.live).length
  // Bind before filtering. A first dispatch may briefly leave the waiting
  // subset, and a later retry must never inherit the original selection.
  const bound=laneBinding41(selected,chain.workflow,model)
  useEffect(()=>{
    if(bound!==selected)pick(value=>value===selected?bound:value)
    remember?.(bound)
  },[bound,selected])
  const shown=only?pending:rows
  const current=shown.find(row=>row.id===(bound?.id||bound)&&!row.hidden)
  const endOf=row=>row.end||(row.live&&live?Math.max(now,row.start,row.events.at(-1)?.at||0):null)
  let left=Infinity,right=0
  for(const row of rows)if(row.start){
    left=Math.min(left,row.start)
    right=Math.max(right,endOf(row)||row.events.at(-1)?.at||row.start)
  }
  const dated=right&&new Date(left).toDateString()!==new Date(right).toDateString()
  const spanMs=Math.max(1,right-left)
  const position=t=>Math.min(100,Math.max(0,(t-left)*100/spanMs))+'%'
  const band=(from,to)=>({left:position(from),width:(to-from)*100/spanMs+'%'})
  const range=(row,until)=>{
    const last=until||row.events.at(-1)?.at
    if(!row.start||!last||last<row.start)return span('at40-missing at9-ell',row.start||row.end||row.run&&!row.hidden&&!['queued','pending'].includes(row.status)?'无完整时间记录':row.reason||row.label)
    const spans=laneSpans40(row,last)
    return h(React.Fragment,null,
      h('span',{className:'at40-length',style:band(row.start,last)}),
      ...spans.map((s,i)=>h('span',{key:i,className:'at40-band','data-signal':s.type,style:band(s.from,s.to),
        title:s.label+' · '+laneStamp40(s.from)+' – '+laneStamp40(s.to)+' · '+laneElapsed40(s.to-s.from)})),
      ...row.events.filter(e=>/重试|历史整理|恢复|续跑|检查点|未成功/.test(e.label)).map((e,i)=>
        h('span',{key:'m'+i,className:'at40-mark','data-signal':e.label.includes('历史')?'compact':'retry',
          style:{left:position(Math.min(last,Math.max(row.start,e.at)))},title:laneStamp40(e.at)+' · '+e.label})),
      h('span',{className:'at40-point',style:{left:position(last)}}))
  }
  const lane=row=>{
    const agent=index.people.get(row.member)
    const tag=row.successor||[row.depth?(row.replica?'副本':'子任务'):row.node,row.index>1?'#'+(row.replica?row.index-1:row.index):''].filter(Boolean).join(' ')
    const until=endOf(row)
    const label=[row.name,tag,row.task,row.label,row.reason].filter(Boolean).join(' · ')
    return h('button',{key:row.id,type:'button',className:'at40-lane','data-timeline-run':row.id,
      'data-signal':row.tone,'aria-expanded':row===current,disabled:row.hidden,title:label,'aria-label':label,
      onClick:()=>pick(row===current?null:lanePick41(row,chain.workflow))},
      span('at40-who',span('at9-row',row.depth>0&&span('at40-indent','↳'),agent&&face(agent,18),
        h('strong',{className:'at9-ell'},row.name),tag&&span('at40-tag at9-ell',tag)),
        span('at40-state at9-ell',row.label)),
      span('at40-track',range(row,until)),
      span('at40-desc',span('at9-ell',row.task),
        span('at9-ell',row.reason||row.partial&&'记录不全'||row.start&&until&&laneElapsed40(until-row.start)||row.label)))
  }
  if(!rows.length)return box('at9-subtle at40-empty','暂无分工记录')
  const chart=()=>h('div',{className:'at40-chart'},
    box('at40-head',span('at9-fill at9-ell',rows.length+' 项分工'+(live?' · '+working+' 进行中':'')),
      h('button',{type:'button',className:'at9-link at40-filter','aria-pressed':only,onClick:()=>filter(!only)},
        only?'显示全部':'等待或异常 '+pending.length),
      h('button',{type:'button',className:'at9-icon',title:wide?'关闭时间线':'放大时间线',
        'aria-label':wide?'关闭时间线':'放大时间线',onClick:()=>expand(!wide)},glyph(wide?'x':'expand'))),
    box('at40-axis',span('at9-ell','智能体'),span('at40-scale',right?laneStamp40(left,dated):'暂无时间记录',
      right>left&&span('at40-mid',laneStamp40((left+right)/2)),right>left&&span('',laneStamp40(right,dated))),
      span('at40-caption','分工与当前状态')),
    h('div',{className:'at40-list'},...shown.flatMap(row=>row!==current?[lane(row)]:[lane(row),
      h(LaneDetail40,{key:'detail:'+current.id,row:current,model,until:endOf(current),sid,data,
        close:()=>pick(null),graph,original:p=>{expand(false);original(p)}})]),
      !shown.length&&box('at9-subtle at40-empty','当前没有等待或异常的分工。')),
    box('at40-legend',...[['run','执行'],['wait','等待'],['compact','压缩'],['retry','异常 / 重试 / 恢复'],['idle','分工跨度']].map(([type,label])=>
      h('span',{key:type,'data-signal':type},label))))
  return h('section',{className:'at40-timeline','aria-label':'智能体泳道时间线'},
    wide?h('dialog',{ref:dialog,className:'at40-dialog','aria-label':'智能体泳道时间线',onCancel:()=>expand(false)},chart()):chart())
}
