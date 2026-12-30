// All detail views are mounted on demand in the team root's composer.
// Persist neither answer drafts nor cross-room log pages in the plugin.
function recoveryFacts143(p,t){
  const q=t?.quality||p?.quality,r=p?.receipt||{},m=p?.execution?.monitor||{}
  const writer=r.state==='failed'&&['writer_required','merge_business'].includes(r.code)
  const unmet=q?.criteria?.filter(c=>!c.passed)||[]
  const first=unmet.find(c=>c.passed===false)||unmet[0]
  const stale=!writer&&q?.status==='stale',quality=!writer&&!!q&&q.status!=='passed'
  const unknown=r.operationOutcome?.state==='unknown'
  const reason=writer?r.label||r.detail:quality?(stale?q.issues?.[0]||'交付版本已变化，请重新核验。':
    first?.evidence||q.issues?.[0]||'没有收到可核验的逐项结论。'):
    (r.detail!==r.label&&r.detail)||p?.dispatchIssue?.message||t?.reason||m.detail||r.detail||'暂无明确的失败原因，请核对执行日志。'
  const warn=r.recovery?.unknown>0||m.checkResults||unknown||
    m.checkpoint?.writes?.unconfirmed||p?.execution?.tools?.some(x=>x.state==='interrupted'||x.state==='running')
  const advice=writer&&r.advice?[r.advice]:[]
  if(warn){
    advice.push('先在「完整日志」找出最后一次有回执的操作，再核对文件或外部结果。工具返回成功不代表所有修改都已核实。')
    if(!quality)advice.push('结果不明时不会重发原命令。可以让负责人根据现有记录梳理待核对项，或用自定义回答补充你已核实的结果。')
  }
  if(stale)advice.push('先核对最新交付和上游版本。需要重新检查时，在其他操作中预览重跑范围。')
  else if(quality){
    advice.push('已有核验结果时，选「补充并重验」，逐项填写实测结果和核对位置。可附截图。复验不会重新执行原步骤。')
    if(q.status==='failed')advice.push('确认现有交付可以采用时，选「人工验收并继续」。如果仍有缺陷，先向负责人说明需要修正的内容。')
    else advice.push('尚未实际验证时，请让负责人安排核实，再决定是否通过。')
  }else{
    const hint=writer?r.advice:warn?m.advice:r.advice||m.advice
    if(hint)advice.push(hint)
    if(r.actions?.includes('remaining'))advice.push('有部分工作已经完成时，核对回执后选「仅继续剩余工作」，明确还要完成的部分。')
    else if(r.actions?.includes('retry')&&!warn)advice.push('确认原操作可重复且阻塞已解除后，再单独重试。')
    if(r.actions?.includes('reassign'))advice.push('成员能力或可用性不合适时，选「改派」并填写交接要求。')
    if(!advice.length)advice.push('先对照实际执行记录与要求，再用自定义回答告诉负责人还需要核实什么。')
  }
  return {q,quality,reason,first,unmet,warn,writer,advice:[...new Set(advice)]}
}

function RunLog143({sid,data,p}){
  const {run,thread}=p
  const [path,move]=useState([null]),[page,setPage]=useState(null),[rev,reload]=useState(0)
  const before=path.at(-1)
  const root=useRef(null)
  useEffect(()=>{
    let active=true
    setPage(null)
    if(root.current)root.current.scrollTop=0
    const live=()=>active&&activeFlow75(sid,data)?.projects?.some(x=>x.run===run&&x.thread===thread&&x.execution?.task!==null)
    if(!live()){setPage({error:'分工已变化，请重新打开日志。'});return}
    api('groupExecutionLog',{session:sid,bindingId:data.bindingId,team:data.team,run,thread,before})
      .then(result=>{
        if(!live())return
        if(!Array.isArray(result?.events))throw Error('未收到执行记录。')
        setPage(result)
      }).catch(e=>{if(live())setPage({error:e.message||'未能读取执行记录。'})})
    return ()=>{active=false}
  },[sid,data.bindingId,data.team,run,thread,before,rev])
  const latest=()=>{move([null]);reload(x=>x+1)}
  return h('section',{className:'at143-log',role:'region','aria-label':'完整执行日志'},
    box('at143-log-nav',
      span('at9-fill',page?.error?'加载失败':page?'第 '+path.length+' 页 · 共 '+page.total+' 条':'读取执行日志…'),
      path.length>1&&btn('较新',()=>move(path.slice(0,-1)),'at9-link at143-newer',!page),
      page?.before!=null&&btn('更早',()=>move([...path,page.before]),'at9-link at143-older'),
      btn(page?.error?'重试':'刷新',latest,'at9-link at143-refresh',!page)),
    page?.error&&box('at9-error',page.error),
    page?.truncated&&box('at9-subtle','此分工的早期日志未保留，以下为可查记录。'),
    page?.events?.length===0&&box('at9-subtle','未记录到可展示的执行事件。'),
    h('div',{ref:root,className:'at143-log-list',tabIndex:0,role:'list','aria-label':'执行事件，最近在前'},
      ...(page?.events||[]).map((e,i)=>h('div',{key:i,role:'listitem','data-level':e.level},
        h('time',{title:e.at?format(e.at):''},e.at?new Date(e.at).toLocaleTimeString('zh-CN',{hour12:false}):'—'),
        box('',h('b',null,e.label),e.attempt>1&&span('at9-subtle',' · 第 '+e.attempt+' 次'),
          Number.isFinite(e.elapsedMs)&&span('at9-subtle',' · '+elapsed(e.elapsedMs)),
          e.detail&&box('at9-subtle',e.detail))))))
}

function RecoveryDetails143({sid,data,p,t}){
  const [view,show]=useState('')
  const {q,quality,reason,first,unmet,advice,warn,writer}=recoveryFacts143(p,t)
  const r=p?.receipt||{},m=p?.execution?.monitor
  const row=(name,value)=>value!=null&&value!==''&&box('at143-fact',h('b',null,name),span('',value))
  const label=quality?(q.status==='pending'?'待核验':q.status==='stale'?'需复验':'未通过'):'失败原因'
  const actual=()=>{
    const reply=r.replySeq!=null&&data.group?.find(x=>x.key==='m:'+r.replySeq&&x.kind==='reply'&&x.run===p.run&&
      x.agent===p.member&&x.thread===p.thread&&!x.deleted&&!x.edited)
    return box('at143-facts',
      row('任务',t?.duty||t?.task||p?.execution?.task||p?.title),
      row('接单',r.acceptedAt?format(r.acceptedAt):r.accepted?'成员已接单':null),
      row('执行情况',[r.label,elapsed(p?.execution?.elapsedMs??r.elapsedMs),m?.attempt>0&&'第 '+m.attempt+' 次尝试'].filter(Boolean).join(' · ')),
      row('工具调用',Number.isFinite(r.toolCount)?r.toolCount+' 次':null),
      r.recovery&&(r.recovery.confirmed>0||r.recovery.unknown>0)&&row('操作回执','已确认 '+r.recovery.confirmed+' 次 · 未确认 '+r.recovery.unknown+' 次'),
      warn&&row('结果核对','工具返回成功与实际修改是否已核实分别统计。缺少回执不能推断成功或失败。'),
      m?.checkpoint&&workerCheckpoint(m),
      ...(r.supplements||[]).map(n=>row('已补充',n.text)),
      row('最后成功',m?.lastSuccess),row('最近进展',m?.lastProgressAt&&format(m.lastProgressAt)),
      m&&workerActivity(p,m,true,at=>at?format(at):''),
      reply?.text&&h('details',null,h('summary',null,'成员交付原文'),box('at9-plain',reply.text)),
      !reply?.text&&!m&&!r.label&&box('at9-subtle','没有可核对的执行回执，无法推断实际结果。'),
      q?.criteria?.length>0&&h('strong',null,'验收依据 · '+(q.author||'本次记录')),
      ...(q?.criteria||[]).map((c,i)=>h('div',{key:i},row(c.passed===true?'通过':c.passed===false?'未通过':'待核验',c.item),
        box('at9-subtle',c.evidence||'未提供实际核验结果'))))
  }
  const options=[['cause','失败原因'],['actual','实际执行'],['advice','解决建议'],['log','完整日志']]
  return box('at143-diagnosis',
    h('div',{className:'at143-reason',title:reason},h('b',null,label+' · '),
      !quality&&r.operationOutcome?.state==='unknown'&&r.label===reason?
        (writer?reason+' · ':'')+'操作结果未确认，已阻止重复执行':reason,
      unmet.length>1&&'（共 '+unmet.length+' 项待处理）'),
    h('div',{className:'at143-views',role:'group','aria-label':'核对失败详情'},
      ...options.map(([key,title])=>h('button',{key,type:'button','aria-pressed':view===key,className:'at9-link at143-view-'+key,
        onClick:()=>show(view===key?'':key)},title))),
    view&&h('div',{className:'at143-detail at143-body-expanded'},
      view==='log'?p?.thread&&p?.run?h(RunLog143,{key:p.run,sid,data,p}):box('at9-subtle','没有关联到可查的分工记录。'):
      view==='actual'?actual():
      view==='advice'?h('ol',null,...advice.map((a,i)=>h('li',{key:i},a))):
      box('at143-facts',row('期望',first?.item||t?.task||p?.execution?.task),
        row(quality?'验收记录':'执行回执',reason),
        ...unmet.filter(c=>c!==first).map((c,i)=>h('div',{key:i},row('期望',c.item),row('验收记录',c.evidence||'暂无依据'))),
        !quality&&m?.detail!==reason&&row('执行日志',m?.detail),
        !quality&&r.detail!==reason&&row('失败记录',r.detail),
        warn&&box('at9-subtle','存在未确认的操作，请核实结果后再继续。'))))
}

// Only a real decision goes through the plan, approval or verification APIs.
// These choices and the free-form field are replies to the leader.
function RecoveryFooter143({sid,data,item,later,answerRef,offer,useAccess,renderFactorySlot,paused}){
  const {plan,project,clarify,ask}=item
  const [target,choose]=useState('')
  const prompt=useAccess?.('session/prompt'),upload=useAccess?.('fileUploads/upload')
  if(prompt===false)return null
  const tasks=plan?.tasks.filter(t=>recoverableQuality(t)||failedExecution(t))||[]
  if(plan&&!tasks.length&&!plan.progress?.blocked&&!(plan.focus?.following&&stepDecision(plan)))return null
  if(!item.check&&!ask&&!clarify&&!plan&&!['blocked','failed','interrupted','cancelled','rejected'].includes(project?.status)&&project?.receipt?.state!=='unconfirmed')return null
  const t=tasks.find(t=>t.run===target)||tasks[0]
  const p=t?data.projects.find(p=>p.run===t.run&&(!t.thread||p.thread===t.thread)&&
    (!p.workflow||p.workflow===plan.id)&&(!p.node||p.node===t.id)):project
  return h(RecoveryReply143,{key:JSON.stringify([sid,data.team,data.bindingId,data.leader,item.id]),
    sid,data,item,p,t,plan,clarify,tasks,choose,later,answerRef,offer,upload,renderFactorySlot,paused})
}

// The host QuestionComposer only accepts the host's own PendingQuestion.
// Team prompts use its public controls and a separate draft per answer.
const answerUi146=typeof teamUi146!=='undefined'&&teamUi146||{}
const AnswerButton146=typeof TeamButton146!=='undefined'?TeamButton146:'button'
function recommendedOption144(label,reason){
  return h('span',{className:'at144-option-copy'},
    h('span',{className:'at144-option-title'},label,
      h(answerUi146.Tag||'span',{className:'at144-recommended',...answerUi146.Tag&&{tone:'success'}},'推荐')),
    reason&&h('span',{className:'at144-option-reason'},reason))
}

// A recommendation belongs to one question. Keep it out of option values,
// answer text and authorization. Never infer one from position or styling.
function replyOptions144(raw,blocked){
  const fallback=()=>({question:raw,choices:[
    ...blocked?[]:[['按原范围继续','请在原任务范围和现有权限内继续，保留原审批与验收要求。']],
    ['请先给出建议','请先说明可选方案和你的建议，等我确认后再执行。'],
    ['暂不执行','暂不执行这项工作，请保留已有结果。']
  ]})
  // Only parse the explicit, final recommendation or an annotation inside
  // its own alternative. Multiple/conflicting suggestions remain unmarked.
  const suffix=raw.match(/(?:^|[。！？?；;\s])(?:负责人|我)?(?:推荐|建议)(?:选择|选)?[：:\s]*(?:选项|方案)?\s*[「“]?([^，,：:。！？!?；;”」\s]{1,44})[」”]?(?=$|[，,：:。；;\s])(?:[，,：:；;]\s*|。\s*(?=理由|原因|因为)|\s+(?=理由|原因|因为))?([^。！？!?\n；;]*)[。！？!?]?\s*$/u)
  const tail=suffix&&suffix.index>0&&/\S/u.test(raw.slice(0,suffix.index))?suffix:null
  const text=tail?raw.slice(0,tail.index).trimEnd():raw
  const markers=[...text.matchAll(/(?:^|[\s；;：:，,？?])([1-9A-Z])[.、)）:：]\s*/gu)]
  if(markers.length<2||markers.length>5||!['A','1'].includes(markers[0][1])||
    !markers.every((m,i)=>m[1].charCodeAt(0)===markers[0][1].charCodeAt(0)+i))return fallback()
  const suggestions=tail?[[tail[1],tail[2]]]:[]
  const values=markers.map((m,i)=>{
    const value=text.slice(m.index+m[0].length,markers[i+1]?.index).trim()
    const note=value.match(/[（(【](?:推荐|建议)(?:[，,：:；;\s]+(?:因为|理由(?:是|为)?)?[：:\s]*([^）)】]*))?[）)】][。；;]?$/u)
    if(note)suggestions.push([m[1],note[1]])
    return (note?value.slice(0,note.index):value).trim().replace(/[；;。]$/u,'').trimEnd()
  })
  if(values.some(v=>!v||v.length>44)||new Set(values).size!==values.length)return fallback()
  const [id,explanation]=suggestions[0]||[]
  const reason=explanation?.trim().replace(/^(?:因为|(?:理由|原因)(?:是|为)?)[：:\s]*/u,'').replace(/[。！？!?]$/u,'').trim()
  const first=markers[0]
  const stem=text.slice(0,first.index+Number(/^[？?]/u.test(first[0]))).trim()
  const votes=markers.flatMap((m,i)=>m[1]===id||values[i]===id?[i]:[])
  const clear=suggestions.length===1&&votes.length===1&&reason&&reason.length<=80&&
    !/[。！？!?\n]|推荐|建议|^(?:或|以及|和[ A-Z1-9]|与[ A-Z1-9]|无$|暂无$|略$|待定$|不确定$)/u.test(reason)&&
    ![stem,...values].some(v=>/推荐|建议(?:选择|选|[ A-Z1-9])/u.test(v))
  const choices=values.map((v,i)=>{
    const code=markers[i][1]
    const pair=[v,'我选择 '+code+'「'+v+'」。']
    if(clear&&i===votes[0])pair.push(reason+'。')
    return pair
  })
  const question=suggestions.length?[stem,...values.map((v,i)=>markers[i][1]+'. '+v)].join(' ').trim():raw
  return {question,stem:stem||'请选择',choices}
}
// Split explicitly numbered questions and independent interrogative
// sentences. A list of answer choices belongs to one question.
function splitQuestions144(raw){
  const text=raw.trim()
  const numbered=[...text.matchAll(/(?:^|[\s；;：:，,。？?])(?:问题\s*|Q)?[（(]?([1-9]\d?)[.、)）：:]\s*/gu)]
  if(numbered.length>1&&numbered.every((m,i)=>Number(m[1])===i+1)){
    const parts=numbered.map((m,i)=>text.slice(m.index+m[0].length,numbered[i+1]?.index).trim())
    const preamble=text.slice(0,numbered[0].index)
    if(parts.every(Boolean)&&(
      numbered.every(m=>/问题|Q/.test(m[0]))||
      parts.every(v=>/[?？]|^(?:是否|能否|请确认|请选择|请说明)/u.test(v))||
      /(?:以下|下列|分别).{0,14}(?:问题|事项|内容|确认)/u.test(preamble)
    ))return parts
  }
  if(/[A-Z1-9][.、)）：:]\s*\S/u.test(text)||/(?:多选|可同时选择)/u.test(text))return [text]
  const parts=text.match(/[^?？]*[?？]+/gu)
  if(parts?.length>1&&!text.slice(parts.join('').length).trim()&&
     parts.every(v=>v.replace(/[?？\s]/gu,'').length>1))return parts.map(v=>v.trim())
  return [text]
}
function replyQuestions144(entries){
  return entries.flatMap(entry=>{
    const raw=entry.ask?.reason||entry.clarify?.intent?.question||entry.task||''
    const blocked=entry.clarify?.scheduler?.state==='blocked'||entry.plan?.progress?.blocked
    return (entry.ask||entry.clarify?splitQuestions144(raw):['']).map((question,i)=>{
      const options=replyOptions144(question,blocked)
      const key=entry.replyScope&&replyKeyOf144(entry)
      const draftKey=key&&JSON.stringify([entry.replyScope,key,entry.askRun,
        entry.clarify?.key,entry.clarify?.version,entry.clarify?.intent?.updatedAt,i,question])
      return {...options,draftKey,multiple:/多选|可同时选择/u.test(question)&&options.choices[0][1].startsWith('我选择 ')}
    })
  })
}
const hasAnswer144=a=>!!(a?.text?.trim()||a?.images?.length||a?.selected?.length)
function collectReply144(questions,answers){
  const images=[]
  const lines=questions.map(({question},i)=>{
    const row=answers[i]
    if(!hasAnswer144(row))throw Error('请先完成第 '+(i+1)+' 题。')
    const names=(row.images||[]).map(picture=>'附图 '+images.push(picture))
    const answer=[...row.selected||[],row.text?.trim(),names.length?'请查看'+names.join('、')+'。':''].filter(Boolean).join('\n')
    return questions.length>1?(i+1)+'. '+question+'\n答：'+answer:answer
  })
  return {images,content:lines.join('\n')}
}

function currentQuestions144(live,entries){
  const index=teamRounds37(live)
  for(const entry of entries){
    const {ask,clarify}=entry,key=replyKeyOf144(entry)
    if((key||entries.length>1)&&!/^[a-f0-9]{24}$/.test(key||''))throw Error('问题已更新，请重新核对。')
    if(ask){
      const job=index.runs.get(entry.askRun),review=job?.execution?.leaderReview
      if(review?.action!=='ask'||review.answered||review.nextRun||job.receipt?.nextRun||review.replyKey144!==key||
         review.reason!==ask.reason||live.inboxArchive?.[job.anchor]?.archived)throw Error('追问已更新，请重新核对。')
    }
    if(clarify){
      const m=index.messages.get(clarify.key)
      if(!m||m.deleted||m.edited||m.version!==clarify.version||live.inboxArchive?.[m.key]?.archived||
         !ask&&(m.replyKey144!==key||m.intent?.updatedAt!==clarify.intent?.updatedAt||!contract93(live,m)?.clarify))
        throw Error('问题已更新，请重新核对。')
    }
  }
}

// A new sibling question changes the batch key and remounts the dialog.
// Preserve only versioned replies inside this live room, bounded by size
// and count. Never persist pictures, ordinary chat drafts or approvals.
function replyDrafts151(sid,data,questions){
  if(!questions.some(q=>q.draftKey))return
  const view=display43(sid,data)
  if(!view)return
  if(!view.replyDrafts||view.replyDrafts.leader!==data.leader)
    view.replyDrafts={leader:data.leader,rows:new Map(),size:0}
  return view.replyDrafts
}
function rememberReply151(store,key,row){
  if(!store||!key)return
  const {rows}=store
  store.size-=rows.get(key)?.size||0
  rows.delete(key)
  if(!hasAnswer144(row))return
  const size=key.length+(row.text?.length||0)+(row.selected||[]).reduce((n,x)=>n+x.length,0)+
    (row.images||[]).reduce((n,x)=>n+(x.data?.length||0),0)
  if(size>8*1024*1024)return
  rows.set(key,{row,size})
  store.size+=size
  while(rows.size>256||store.size>8*1024*1024)rememberReply151(store,rows.keys().next().value)
}
// Remounted cards must share pending identities until DSH admits the message.
const pendingAnswers144=new WeakMap()
// InlineEditor autofocuses on mount. A disabled fieldset keeps the ordinary
// composer focused while one or many answers mount. DSH owns resize and IME.
function AnswerEditor146({field,label,placeholder,value,disabled,onFocus,onChange,onSave}){
  const group=useRef(null)
  const [mounted,enable]=useState(false)
  onLayout(()=>{
    const input=group.current.querySelector('textarea')
    input.placeholder=placeholder
    input.maxLength=4000
    if(field)field.current=input
    enable(true)
    return ()=>{if(field)field.current=null}
  },[field,placeholder])
  return h('fieldset',{ref:group,className:'at146-answer-field',disabled:!mounted||disabled,onFocus,
    onKeyDown:e=>{if(e.key==='Enter'&&e.defaultPrevented)e.stopPropagation()}},
    h(answerUi146.InlineEditor,{label,value,onChange,onSave,onCancel:()=>{}}))
}
// Keep each editor independent. A keystroke should not recreate the image
// pickers or rebind the paste handlers for all the other questions.
function replyFields144({i,q,value={},batch,upload,sending,busy,actions,submit,field,put,renderFactorySlot}){
  const {choices,multiple}=q
  const {selected=[],text='',images=[]}=value
  const select=answer=>{
    if(busy||sending)return
    if(!batch&&!multiple)return put(answer)
    const next=selected.includes(answer)?selected.filter(v=>v!==answer):multiple?[...selected,answer]:[answer]
    actions.change(i,{selected:next},!multiple)
  }
  const pill=batch&&answerUi146.Pill
  const options=box('at143-choices',...choices.map(([label,answer,reason])=>h(pill||AnswerButton146,{
    type:'button',key:answer,className:pill?'at144-answer at146-choice':'at143-option at144-answer',
    ...pill&&{active:selected.includes(answer)},
    'aria-description':batch?reason:undefined,
    'aria-pressed':batch||multiple?selected.includes(answer):undefined,
    onClick:()=>select(answer),disabled:busy||sending||!batch&&!multiple&&(!!text.trim()||images.length>0)},
    reason?recommendedOption144(label,batch?null:reason):label)))
  const label=batch?'第 '+(i+1)+' 题的回答':'自定义回答'
  const placeholder=batch?'请输入'+label:'请输入回答'
  const onFocus=batch?()=>actions.edit(i):undefined
  const onChange=text=>actions.change(i,{text})
  const onSave=()=>batch?actions.advance(i):put()
  const input=box('at143-input',
    h(EvidenceImages143,{key:i,compact:true,disabled:sending||upload===false,images,renderFactorySlot,
      onChange:next=>actions.change(i,{images:next}),onBusy:active=>actions.uploading(i,active)}),
    answerUi146.InlineEditor&&typeof ResizeObserver==='function'?
    h(AnswerEditor146,{field,label,value:text,disabled:sending,placeholder,onFocus,onChange,onSave}):
    h('textarea',{ref:field,disabled:sending,rows:1,maxLength:4000,value:text,
      'aria-label':label,placeholder,onFocus,onChange:e=>onChange(e.target.value),
      onKeyDown:e=>{
        if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent?.isComposing&&!e.isComposing&&e.keyCode!==229){
          e.preventDefault();e.stopPropagation()
          onSave()
        }
      }}),
    !batch&&submit)
  return {input,options}
}

function AnswerRow144(props){
  const {i,q,value,editing,sending,busy,actions}=props
  const answered=hasAnswer144(value)
  const fold=answered&&!editing&&!busy
  const title=q.stem||q.question
  const number=h('span',{className:'at144-number'},i+1)
  const row={'data-answer-index':i,'aria-label':'第 '+(i+1)+' 题',className:'at144-item'}
  if(fold){
    const summary=[...(value.selected||[]).map(answer=>q.choices.find(c=>c[1]===answer)?.[0]||answer),
      value.text?.trim(),value.images?.length?value.images.length+' 张图':''].filter(Boolean).join(' · ')
    const preview=h('span',{className:'at144-preview',title:summary},summary)
    const edit=h('span',{className:'at144-edit'},'修改')
    if(answerUi146.DisclosureRow)return h('section',{...row,title},h(answerUi146.DisclosureRow,{
      title,icon:number,open:false,expandable:!sending,expandOnRowClick:true,previewChevron:false,onToggle:()=>actions.locate(i),
      rowClassName:'at144-summary',leadingClassName:'at146-index',titleClassName:'at144-stem',
      contentClassName:'at146-summary-text',contentLayoutClassName:'at146-summary-layout',
      collapsedContent:h(React.Fragment,null,preview,edit)}))
    return h('section',row,h(AnswerButton146,{type:'button',className:'at144-summary',disabled:sending,
      'aria-expanded':false,'aria-label':'修改第 '+(i+1)+' 题，'+title+'，已答 '+summary,
      onClick:()=>actions.locate(i)},number,
      h('span',{className:'at144-stem',title},title),
      preview,edit))
  }
  const advice=q.choices.find(choice=>choice[2])
  const {input,options}=replyFields144(props)
  return h('section',{...row,
    onBlur:e=>{
      // DSH portals the image lightbox and its menu outside this row.
      if(e.target.closest?.('.at143-thumbs')&&e.relatedTarget?.closest?.('[role="dialog"],[role="menu"]'))return
      // Let the target button receive the click before changing row heights.
      if(!e.currentTarget.closest('.at144-batch')?.contains(e.relatedTarget))actions.finish(i)
    }},
    h('div',{className:'at144-question',title:q.question},number,
      h('span',{className:'at9-fill'},title),
      answered&&h(AnswerButton146,{type:'button',className:'at9-link at144-done',disabled:sending||busy,
        onClick:()=>actions.finish(i)},'收起')),
    options,
    advice&&box('at144-hint',h('span',null,advice[0]),h('span',{className:'at144-option-reason'},advice[2])),
    box('at143-reply',input))
}

function RecoveryReply143({sid,data,item,p,t,plan,clarify,tasks,choose,later,answerRef,offer=node=>node,upload,renderFactorySlot,paused}){
  const [saved,save]=useState(null),[active,setActive]=useState(null),[error,report]=useState('')
  const [busy,setBusy]=useState(0),[sending,wait]=useState(false)
  const field=useRef(null),lock=useRef(false)
  const entries=item.questions||[item],keys=entries.map(replyKeyOf144).filter(Boolean)
  const questions=React.useMemo(()=>replyQuestions144(entries),[item])
  const store=replyDrafts151(sid,data,questions)
  const answers=saved??Object.fromEntries(questions.flatMap(({draftKey},i)=>{
    const row=store?.rows.get(draftKey)?.row
    return row?[[i,row]]:[]
  }))
  const draftsRef=useRef(answers),pendingImages=useRef(new Set())
  const batch=questions.length>1
  const gallery=paused?undefined:renderFactorySlot
  const Row=React.useMemo(()=>batch?React.memo(AnswerRow144):null,[batch])
  const {question,stem,multiple}=questions[0]
  const {text='',images=[]}=answers[0]||{}
  const ready=questions.filter((_,i)=>hasAnswer144(answers[i])).length
  const step=t?.stageId||t?.id,ask=item.ask
  const title=ask||clarify?'问题「'+roundExcerpt37(questions[0].stem||ask?.reason||clarify?.text||question)+'」':plan?'计划「'+roundExcerpt37(plan.goal||'')+'」'+(step?' · 步骤 '+step:''):
    '分工「'+roundExcerpt37(p?.execution?.task||p?.title||p?.name||'')+'」'
  const ticket=JSON.stringify([sid,data.bindingId,data.team,data.leader,p?.run,p?.thread,p?.receipt?.version,
    item.id,keys,clarify?.key,clarify?.version,clarify?.intent?.updatedAt,plan?.id,plan?.version,t?.run,t?.quality?.version])
  const origin=useRef(ready?ticket:null)
  // The list remains mounted even after the final editor folds. It also
  // guards the async DSH send against a detached conversation.
  const actions=React.useMemo(()=>{
    const edit=i=>setActive(old=>old?.index===i?old:{index:i})
    const finish=i=>setActive(old=>old?.index===i?null:old)
    const locate=i=>{
      if(i>=0&&!lock.current)setActive({index:i,focus:i})
    }
    const advance=i=>{
      if(lock.current||pendingImages.current.has(i))return
      const rows=draftsRef.current
      for(let n=1;n<questions.length;n++){
        const next=(i+n)%questions.length
        if(!hasAnswer144(rows[next]))return locate(next)
      }
      if(hasAnswer144(rows[i]))setActive({index:-1,focus:i})
    }
    const change=(i,patch,fold=false)=>{
      if(lock.current)return
      // Image decoding can finish after another editor has gained focus.
      const rows=draftsRef.current
      const next={...rows,[i]:{...rows[i],...patch}}
      draftsRef.current=next
      rememberReply151(store,questions[i].draftKey,next[i])
      if(!Object.values(next).some(hasAnswer144))origin.current=null
      else if(!origin.current)origin.current=ticket
      if(batch&&!('images' in patch)){
        if(fold&&hasAnswer144(next[i]))setActive({index:-1,focus:i})
        else edit(i)
      }
      save(next);report('')
    }
    const uploading=(i,active)=>{
      if(active){
        pendingImages.current.add(i)
        if(batch)edit(i)
      }else pendingImages.current.delete(i)
      setBusy(pendingImages.current.size)
    }
    return {edit,finish,locate,advance,change,uploading}
  },[ticket,questions,store])
  onLayout(()=>{
    if(active?.focus==null)return
    const row=field.current?.querySelector('[data-answer-index="'+active.focus+'"]')
    const scroller=row?.closest('.at143-body')
    if(!scroller)return
    const target=row.querySelector('textarea, .at144-summary')
    // A newly reopened InlineEditor enables itself in its layout effect.
    if(target?.matches(':disabled'))queueMicrotask(()=>{if(target.isConnected)target.focus({preventScroll:true})})
    else target?.focus({preventScroll:true})
    // Only move the questions, never the conversation behind the card.
    const bounds=scroller.getBoundingClientRect(),rect=row.getBoundingClientRect()
    if(rect.height>bounds.height&&target){
      const input=target.getBoundingClientRect()
      scroller.scrollTop+=input.bottom-bounds.bottom+4
    }else if(rect.top<bounds.top||rect.bottom>bounds.bottom)scroller.scrollTop+=rect.top-bounds.top-4
  },[active])
  useEffect(()=>{
    answerRef.current=run=>{
      if(lock.current)return
      if((text||images.length)&&run!==(t?.run||p?.run))return report('请先处理当前步骤的回答。')
      if(run!==t?.run&&tasks.some(a=>a.run===run))choose(run)
      if(!batch&&!text.trim())actions.change(0,{text:'请只根据已有日志和回执，列出已确认的结果、未确认的操作和建议核对的位置。不要执行命令、写入文件或重新派单。'})
      if(batch)actions.locate(questions.findIndex((_,i)=>!hasAnswer144(answers[i])))
      else field.current?.focus()
    }
    return ()=>{answerRef.current=null}
  })
  const put=async preset=>{
    if(busy||pendingImages.current.size||lock.current||(preset?batch||multiple||text.trim()||images.length:ready!==questions.length))return
    const session=ctx.sessions.binding(sid)?.session,service=ctx.conversation
    if(!session||!service?.sendSession)return report('当前 DSH 无法直接发送回答，请更新后重试。')
    const targets=keys.length?keys:[ticket]
    const active=pendingAnswers144.get(session)||new Set()
    if(targets.some(key=>active.has(key)))return report('回答正在发送，请勿重复提交。')
    targets.forEach(key=>active.add(key));pendingAnswers144.set(session,active)
    lock.current=true;wait(true);report('')
    let sent=false,drafts=[]
    const check=()=>{
      const live=activeFlow75(sid,data),host=session.getSnapshot()
      if(!field.current||ctx.sessions.binding(sid)?.session!==session||host?.sessionId!==sid||host.removed||host.subagent||
         !mayPost(live)||live.leader!==data.leader||live.bindingId!==data.bindingId||live.team!==data.team)
        throw Error('会话已变化，请重新核对。')
      const block=service.blocks?.storeFor(sid).getSnapshot()
      if(block)throw Error(block.reason||'当前会话暂时无法发送。')
      if(origin.current&&origin.current!==ticket)throw Error('分工已更新，请清空后重新核对。')
      if(ask||clarify){
        currentQuestions144(live,entries)
        if(item.replyScope&&keys.length&&!dispatchRequests(live).some(q=>q.id===item.id&&q.replyScope===item.replyScope))
          throw Error('问题列表已更新，请核对后统一发送。')
      }
      if(plan&&!live.workflows?.some(w=>w.id===plan.id&&w.version===plan.version&&(!t||w.tasks.some(a=>
        a.run===t.run&&!a.supersededBy&&a.quality?.version===t.quality?.version))))throw Error('计划已更新，请重新核对。')
      if(p&&!live.projects.some(x=>x.run===p.run&&x.thread===p.thread&&x.receipt?.version===p.receipt?.version&&!x.receipt?.nextRun))
        throw Error('分工已更新，请重新核对。')
      const anchor=clarify?.key||plan?.anchor||p?.anchor
      return !keys.length&&anchor?topics79(sid,live).find(it=>it.key===anchor)?.code:undefined
    }
    try{
      const topic=check()
      const reply=preset?{images:[],content:preset}:collectReply144(questions,answers)
      const body='关于'+title+'，我的补充是\n'+reply.content
      const message=keys.length?'【答复 #'+keys.join(' #')+'】'+body:topic?topicPrefix79(topic,' '+body)+' '+body:body
      const token=new AbortController(),deadline=setTimeout(()=>token.abort(),8000)
      let model
      try{model=await modelCall95(sid,data,'check',{},token.signal)}
      finally{clearTimeout(deadline)}
      if(token.signal.aborted||model.reason)throw Error(model.reason||'模型检查超时，请重试。')
      if(reply.images.length){
        if(upload===false)throw Error('当前会话不允许上传图片。')
        if(!model.image)throw Error('当前模型不支持图片，请选择支持图片的模型。')
        if(!service.createDrafts||!service.releaseDraftAttachment)throw Error('当前 DSH 不支持添加图片，请更新后重试。')
        const limits=session.projections?.faceOf('imageLimits')?.getSnapshot()
        if(reply.images.length>limits?.maxImagesPerMessage)
          throw Error('本条消息最多附 '+limits.maxImagesPerMessage+' 张图片，请减少图片后重试。回答已保留。')
        const files=reply.images.map(({data,mediaType},i)=>new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],
          '回答-'+(i+1)+'.jpg',{type:mediaType}))
        if(files.some(f=>f.size>limits?.maxImageBytes)||files.reduce((sum,f)=>sum+f.size,0)>limits?.maxMessageImageBytes)
          throw Error('图片大小超过 DSH 限制，请调整后重试。回答已保留。')
        drafts=service.createDrafts(sid,files,false)
        if(drafts.length!==files.length||drafts.some(a=>a.kind!=='image'))throw Error('图片未完整加入，未发送。')
      }
      if(topic!==check())throw Error('关联任务已更新，请重新核对。')
      // Use DSH's own prompt sink, including attachment ownership and the
      // Host receipt. The default field.submit queues and does not return it.
      const mode=session.getSnapshot().running?'steer':'queue'
      const outcome=await service.sendSession(session,message,drafts.map(a=>a.id),mode)
      if(outcome?.kind!=='success')throw Error('回答未送达，内容已保留，请重试。')
      sent=true
      for(const q of questions)rememberReply151(store,q.draftKey)
      answered143(sid,data,item)
      if(field.current&&activeFlow75(sid,data))later?.()
    }catch(e){report(e.message||'回答未送达，请重试。')}
    finally{
      targets.forEach(key=>active.delete(key))
      if(!sent){
        lock.current=false;wait(false)
        for(const a of drafts)service.releaseDraftAttachment(a.id)
      }
    }
  }
  const blocked=plan?.progress?.blocked&&!tasks.length&&!plan?.draft.length&&!plan?.focus?.following
  const disabled=!!busy||sending
  const status=sending?h('div',{role:'status',className:'at9-subtle'},'正在发送回答…'):
    error&&h('div',{role:'alert',className:'at9-error'},error)
  const submit=h(AnswerButton146,{type:'button',variant:'primary',className:batch?'at9-primary at144-submit-all':'at143-send',
    'aria-label':batch?'统一发送':'发送回答',title:batch?'答完所有问题后统一发送':'发送给负责人，Shift + Enter 换行',
    onClick:()=>put(),disabled:disabled||ready!==questions.length},
    batch?'统一发送':answerUi146.IconSendOutlineMedium?h(answerUi146.IconSendOutlineMedium,{size:16}):glyph('send'))
  if(batch)return h(React.Fragment,null,
    offer(h('div',{className:'at144-batch',ref:field},...questions.map((q,i)=>
      h(Row,{key:i,i,q,batch,value:answers[i],editing:active?.index===i,
        busy:pendingImages.current.has(i),sending,upload,actions,renderFactorySlot:gallery})))),
    box('at144-bottom',status,box('at144-footer',
      h('span',{className:'at9-fill','aria-live':'polite'},'已答 '+ready+' / '+questions.length+' 题'),
      ready<questions.length&&h(AnswerButton146,{type:'button',className:'at9-link at144-locate',
        onClick:()=>actions.locate(questions.findIndex((_,i)=>!hasAnswer144(answers[i]))),disabled:sending},'定位未答题'),
      submit)))
  const {input,options}=replyFields144({i:0,q:questions[0],value:answers[0],batch,upload,sending,busy:disabled,
    actions,submit,field,put,renderFactorySlot:gallery})
  return h(React.Fragment,null,
    (ask||clarify||blocked)&&offer(box('at26-fields',
      !!(ask||clarify)&&question&&h('div',{className:'at144-question',title:question},stem||question),
      options)),
    box('at143-reply',
      tasks.length>1&&h('select',{'aria-label':'回答对应步骤',value:t.run,disabled:disabled||!!text||images.length>0,
        onChange:e=>choose(e.target.value)},...tasks.map(a=>h('option',{key:a.run,value:a.run},'步骤 '+(a.stageId||a.id)+' · '+(data.members.find(m=>m.id===a.member)?.name||a.id)))),
      input,status))
}
// When replay is unsafe, give the owner concrete ways to resolve the
// reminder without manufacturing a new task or changing the failed receipt.
function BlockedOptions143({sid,data,p,t,plan,later,answerRef,offer=node=>node}){
  const [choice,select]=useState(null),[error,report]=useState(''),[busy,setBusy]=useState(false)
  const lock=useRef(false)
  if(!data.canPost)return box('at9-subtle','当前会话只读，请由有权限的用户处理。')
  const r=p?.receipt,anchor=p?.anchor||'r:'+p?.run,mark=data.inboxArchive?.[anchor]
  const archive=!plan&&!p?.workflow&&mark&&!mark.archived&&['blocked','interrupted','failed'].includes(p?.status)
  const begin=op=>{report('');select({op,run:p?.run,version:r?.version,anchor,stamp:mark?.version,revision:mark?.revision})}
  const cancel=()=>{report('');select(null)}
  const submit=async()=>{
    if(lock.current)return false
    setBusy(true);lock.current=true;report('')
    try{
      const live=activeFlow75(sid,data),row=live?.projects?.find(x=>x.run===choice.run&&x.thread===p.thread)
      if(!live?.canPost||live.team!==data.team||live.bindingId!==data.bindingId||!row||row.member!==p.member||
        row.status!==p.status||row.receipt?.nextRun||row.receipt?.version!==choice.version||choice.run!==p.run)
        throw Error('分工已变化，请重新核对。')
      const scope={session:sid,team:data.team,bindingId:data.bindingId}
      if(choice.op==='archive'){
        const current=live.inboxArchive?.[choice.anchor]
        if(!archive||anchor!==choice.anchor||!current||current.archived||current.version!==choice.stamp||current.revision!==choice.revision)
          throw Error('待办已更新，请重新核对。')
        await api('archiveInbox',{...scope,anchor,op:'archive',version:choice.stamp,revision:choice.revision})
      }else{
        if(choice.op!=='verify'||!row.receipt?.mayVerify||!choice.version)throw Error('当前分工无法只读核对。')
        await api('groupControl',{...scope,thread:p.thread,run:p.run,member:p.member,version:choice.version,op:'verify',confirmed:true})
      }
      await refresh(sid,true)
      if(activeFlow75(sid,data))later?.()
    }catch(e){report(e.message||'提交失败，请重新核对。');return false}
    finally{lock.current=false;setBusy(false)}
  }
  if(choice){
    if(choice.op==='archive'){
      const inline=confirm=>box('at143-inbox-confirm',
        h('span',null,'收起此问题的全部待办，保留失败记录。不会标记成功、停止或重试，可从「已归档」恢复。'),
        error&&h('div',{className:'at9-error',role:'alert'},error),
        box('at9-links',btn('取消',cancel,'at9-link',busy),btn(busy?'提交中…':'确认归档',confirm,'at9-primary at143-resolve',busy)))
      return offer(offer.approval?.({inline,allow:submit,ready:()=>!busy&&!lock.current})??inline(submit))
    }
    const description='原成员只读核对本次交付目录的文件快照，可能产生模型费用。不会执行命令或重试写入，外部结果仍需另行核实。'
    const buttons=box('at9-links',btn('取消',cancel,'at9-link',busy),btn(busy?'提交中…':'确认只读核对',submit,'at9-primary at143-resolve',busy))
    // Rejecting a new model request returns to the recovery choices. It
    // never archives the original failure or replays an interrupted write.
    const decision=!plan&&!p?.workflow&&offer.approval?.({
      key:[choice.op,choice.run,choice.version,choice.stamp,choice.revision],
      title:'允许原成员只读核对交付文件？',
      description,allowLabel:'确认只读核对',ready:()=>!busy&&!lock.current,allow:submit,reject:cancel
    },buttons)
    return box('at26-fields at143-body-expanded',
      box('',description),
      error&&h('div',{className:'at9-error',role:'alert'},error),
      offer(decision?box('at143-resolve',decision):buttons))
  }
  return box('at26-fields',
    offer(box('at143-choices',
      r?.mayVerify&&r.version&&btn('只读核对交付文件',()=>begin('verify'),'at143-option at143-verify'),
      btn('请负责人核对现有记录',()=>answerRef.current?.(t?.run||p?.run),'at143-option at143-ask'),
      archive&&btn('不再跟进，归档待办',()=>begin('archive'),'at143-option at143-archive'))),
    r?.mayRecheckWrites&&r.request&&h(RecheckWrites113,{sid,data,p,offer,key:p.run+':'+r.request}))
}

function ExecutionRecovery143({sid,data,p,t,plan,later,answerRef,offer=node=>node}){
  const fallback=h(BlockedOptions143,{sid,data,offer,p,t,plan,later,answerRef})
  return box('at26-fields',
    h(RecoveryDetails143,{sid,data,p,t}),
    p?.receipt&&!(p.workflow&&uncertainPlanRun144(p))?h(GroupControls,{sid,data,offer,p,recovery:true,fallback}):fallback)
}
function FullHistoryToggle143({sid,data,p}){
  const [open,toggle]=useState(false)
  return box('at143-history',btn(open?'收起完整日志':'查看完整执行日志',()=>toggle(!open),'at9-link'),
    open&&h(RunLog143,{sid,data,p}))
}
