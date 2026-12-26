// Only explicit references to prior work invite a choice. A shared
// keyword, a similar task title or a new subject never selects a task.
function ambiguous79(state){
  if(state?.phase!=='plain'||state.occurrences?.length||state.attachmentIds?.length)return false
  const text=state.draft.trim()
  if(!text||text.length>1970||text.includes('\n\n')||/(?:先别|暂不|停下|暂停|停止|取消|撤销|不要修|别修|等我确认)/u.test(text))return false
  return /^(?:请)?(?:你)?(?:刚才那|刚刚那|刚才的|刚才说的|上面那|前面那|前面说的|之前那|上述问题|这个问题|那个问题|这项任务|那项任务|再检查一下[。？?!！]?$|补充要求[：:]|追问[：:]|排查时|查的时候|排查的时候|排查重点|(?:等(?:你|他|她|成员)?|待)?(?:查到|查明|查清|排查完|查完|定位|找到|弄清|分析完).{0,14}(?:后|就)|(?:顺便|同时|再确认|还有).{0,32}(?:吗|是否|有没有|影响范围|受影响))/u.test(text)
}
// DSH routes both Enter and the native send button through this
// per-session shell. Preserve its command, attachment and IME handling.
// Several panes may share the same shell. Restore its own descriptor
// only after the final view detaches, never displacing another plugin.
const gates79=new WeakMap()
function gate79(sid,field,notify,inspect){
  if(!field||typeof field.submit!=='function')return
  let gate=gates79.get(field)
  if(!gate){
    const original=Object.getOwnPropertyDescriptor(field,'submit'),submit=field.submit,views=new Set(),checks=new Set()
    const guarded=function(...args){
      const state=field.state.getSnapshot()
      if(!disposed&&views.size&&!args[2]&&ambiguous79(state)&&!field.editor?.isComposing?.()&&
        !field.draftSnapshot?.quotes?.length&&topics79(sid,latest(sid)).length>1){
        for(const show of views)show({rev:state.draftRev,args})
        return
      }
      const check=checks.values().next().value
      if(!disposed&&check&&state.phase==='plain'&&!args[2]&&!field.editor?.isComposing?.()&&
        (state.draft.trim()||state.attachmentIds?.length||field.draftSnapshot?.quotes?.length))
        return check(state,()=>submit.apply(this,args))
      return submit.apply(this,args)
    }
    try{Object.defineProperty(field,'submit',{value:guarded,writable:true,configurable:true})}
    catch{return}
    gate={original,guarded,views,checks}
    gates79.set(field,gate)
  }
  if(notify)gate.views.add(notify)
  if(inspect)gate.checks.add(inspect)
  return ()=>{
    gate.views.delete(notify);gate.checks.delete(inspect)
    if(gate.views.size||gate.checks.size)return
    gates79.delete(field)
    if(field.submit!==gate.guarded)return
    if(gate.original)Object.defineProperty(field,'submit',gate.original)
    else delete field.submit
  }
}
function TopicDock79({sid,data,input,useAccess,bar}){
  const allowed=useAccess?.('session/prompt')&&parts.topic79&&input.phase==='plain'
  const choices=topics79(sid,data),chip=topicChips79(input)[0]
  const current=chip&&resolve79(sid,data,chip.ref)
  const attached=current?.key&&input.attachmentIds?.length>0
  const [menu,toggle]=useState(false),[error,report]=useState('')
  const pending=menu&&menu.rev!=null&&menu.rev===input.draftRev
  const visible=allowed&&(choices.length||chip||data.workflows?.some(w=>w.focus?.following))
  const gated=allowed&&choices.length>1&&!chip,field=gated?facade(sid):null
  onLayout(()=>field?gate79(sid,field,attempt=>{report('');toggle(attempt)}):undefined,[sid,field])
  useEffect(()=>{if(!visible||menu?.rev!=null&&!pending)toggle(false);report('')},[!!visible,input.draftRev])
  if(!visible)return null
  const select=key=>{
    try{
      const target=facade(sid)
      if(target?.state.getSnapshot().draftRev!==input.draftRev)throw Error('草稿已变化，请重新选择。')
      chooseTarget79(sid,key,data)
      toggle(false);report('')
      // Resume the very same native admission, only if the user had
      // already pressed Send and the original draft was not edited.
      if(pending&&key!=null&&topicChips79(target.state.getSnapshot()).length===1)target.submit(...menu.args)
    }catch(e){report(e.message)}
  }
  const label=chip?'更换关联':'关联任务'
  const actions=h(React.Fragment,null,
    h('button',{type:'button',className:bar?'at-tool at79-toggle'+(chip?' at-targeted':''):'at9-link at79-toggle',
      'aria-expanded':!!menu,title:current?label+' · '+current.label:label,'aria-label':label,onClick:()=>{report('');toggle(!menu)}},
      toolIcon('follow'),span('at-label',label)),
    chip&&h('button',{type:'button',className:(bar?'at-tool':'at9-link')+' at79-clear',
      'aria-label':'取消关联',title:'取消关联，保留已输入内容',onClick:()=>select(null)},glyph('x')))
  const choice=t=>h('button',{type:'button',className:'at79-choice',key:t.key,'aria-pressed':current?.key===t.key,
    onClick:()=>select(t.key)},t.key?toolIcon('follow'):glyph('plus'),
    span('at9-fill',t.label,t.key&&span('at9-subtle',[t.names,t.at].filter(Boolean).join(' · '))),
    t.status&&span('at79-state',t.status),current?.key===t.key&&glyph('check'))
  return h(React.Fragment,null,
    bar&&createPortal(h('div',{className:'at9 at-tools notranslate'},actions),bar),
    (!bar||menu||chip&&!current||attached||error)&&h('div',{className:'at79-scope',onKeyDown:e=>{
      if(e.key==='Escape'&&menu){e.stopPropagation();toggle(false);facade(sid)?.focus()}
    }},
      menu&&h('div',{className:'at79-choices',role:'group','aria-label':'选择关联任务'},
        box('at79-title',pending?'你指的是哪一项？':'补充到哪一项？',
          btn('关闭',()=>toggle(false),'at9-link')),
        pending&&span('at9-subtle','选择后立即发送，关闭可继续编辑。'),
        choices.map(choice),choice({key:'',label:'作为独立问题'})),
      attached&&box('at9-subtle','附件随原问题发给负责人。要直接交给成员，请选择具体分工补充。'),
      (!bar||chip&&!current)&&box('at79-row',!bar&&actions,chip&&!current&&span('at9-error',stale79)),
      error&&h('div',{className:'at9-error',role:'alert'},error)))
}
function Append62({sid,data,item}){
  const [error,report]=useState('')
  const append=()=>{
    try{chooseTarget79(sid,item.key,data);report('')}catch(e){report(e.message)}
  }
  return h(React.Fragment,null,btn('补充要求',append,'at9-link at62-append'),error&&span('at9-error',error))
}
