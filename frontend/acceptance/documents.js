// The host persists tab parameters. Keep only document references there,
// never model output, uploaded material, report HTML or unsaved edits.
const qaDocuments={
  cases:['测试用例.md','本次用例'],design:['设计依据.md','本次用例'],previous:['验收用例-上一稿.md','上一稿'],
  brief:['本轮设计.md','编辑中的设计稿'],handbook:['测试工程师验收手册.md','验收手册'],
  'cases.md':['测试用例','验收报告'],'report.md':['测试结果','验收报告'],'report.html':['图文报告','验收报告'],
  'design.md':['设计依据','验收报告'],'evidence.json':['执行证据','验收报告']
}
const qaReport=doc=>Object.hasOwn(qaDocuments,doc)&&doc.includes('.')
const qaName=({doc,qaId})=>qaReport(doc)?qaId.slice(0,8)+'-'+doc:qaDocuments[doc][0]
function validQaScope(data,scope){
  if(!data||data.sessionId!==scope.sid||data.team!==scope.team||data.bindingId!==scope.bindingId||
    !data.active||!data.canPost||typeof scope.qaId!=='string'||!scope.qaId)return false
  if(qaReport(scope.doc))return true
  const draft=data.qaDraft
  return ['cases','design','previous'].includes(scope.doc)&&draft?.id===scope.qaId&&
    !!scope.qaHash&&(!draft.hash||draft.hash===scope.qaHash)&&!draft.revising
}
async function qaRead(scope,signal){
  const {sid,team,bindingId,doc,qaId:id,qaHash}=scope
  const params={session:sid,team,bindingId,id}
  let text
  if(doc==='handbook')text=(await api('acceptanceHandbook',{},signal)).text
  else if(qaReport(doc))text=(await api('browserCheck',{...params,op:'report',name:doc},signal)).text
  else if(['cases','design','previous'].includes(doc)){
    const result=await api('browserCheck',{...params,op:'generation'},signal)
    if(!result.plan||result.plan.hash!==qaHash)throw Error('用例版本已变化，请回到主会话重新选择。')
    text=doc==='previous'?result.review?.markdown:result[doc]
  }
  if(typeof text!=='string')throw Error('文档已不可用，请重新选择。')
  return text
}
function QaReader({scope,dismiss,direct,drawer=false}){
  useStyles()
  const {doc,qaId,qaHash}=scope,name=qaName(scope),ref=useRef(null)
  const [text,show]=useState(direct),[error,warn]=useState(''),[rev,retry]=useState(0),[note,tell]=useState('')
  const modes=doc==='report.html'?[['html','图文报告'],['source','源码']]:
    doc==='evidence.json'?[['json','格式化 JSON'],['source','原文']]:deliveryModes({name})
  const [mode,select]=useState(modes[0][0])
  onLayout(()=>{
    if(!drawer)return
    const el=ref.current
    if(!el.open)el.showModal()
    return ()=>el.close()
  },[drawer])
  useEffect(()=>{
    if(direct!==undefined)return
    const ctrl=new AbortController()
    qaRead(scope,ctrl.signal).then(v=>{if(!ctrl.signal.aborted)show(v)}).catch(e=>{if(!ctrl.signal.aborted)warn(e.message)})
    return ()=>ctrl.abort()
  },[rev])
  const ready=typeof text==='string'
  const copy=async()=>{
    try{await navigator.clipboard.writeText(text);tell('已复制全文')}
    catch{tell('无法复制，请检查剪贴板权限')}
  }
  let content=text
  if(ready&&mode==='json')try{content=JSON.stringify(JSON.parse(text),null,2)}catch{}
  const reader=h('aside',{className:'at9 at37-preview notranslate','aria-label':'预览 '+name,'data-qa-file':doc,
    onKeyDown:e=>{if(e.key==='Escape'){e.stopPropagation();e.preventDefault();dismiss()}}},
    box('at37-head',glyph('file'),box('at9-fill',h('strong',null,qaReport(doc)?qaDocuments[doc][0]+' · '+doc:name),box('at9-subtle',
      [qaDocuments[doc][1],(doc==='previous'?text?.match(/\n([0-9a-f]{64})\s/)?.[1]:qaHash||qaId)?.slice(0,8)].filter(Boolean).join(' · '))),
      btn('下载',()=>downloadQa(name,text),'at9-primary',!ready),btn('关闭',dismiss,'at9-action')),
    ready&&box('at38-bar',...modes.map(([key,label])=>h('button',{type:'button',key,className:'at9-link','aria-pressed':mode===key,onClick:()=>select(key)},label)),
      box('at9-fill'),note&&h('span',{role:'status'},note),btn('复制全文',copy,'at9-link')),
    ready&&mode==='html'?h('iframe',{title:'图文验收报告',className:'at76-report',sandbox:'',referrerPolicy:'no-referrer',
      srcDoc:'<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
        '<style>body{overflow-wrap:anywhere}body dd,body dt{min-width:0;margin:0}body dl{grid-template-columns:minmax(4em,24%) minmax(0,1fr)}body pre{white-space:pre-wrap}body header,body article{padding:15px}</style>'+text}):
    h('div',{className:'at37-body',key:mode,'aria-live':'polite'},
      error?box('at9-error',error,btn('重新读取',()=>{warn('');retry(n=>n+1)},'at9-link')):
      !ready?'正在读取文档…':deliveryBody({f:{name},mode,text:content})))
  return drawer?createPortal(h('dialog',{ref,className:'at9 at76-drawer','aria-label':'右侧预览',
    onCancel:e=>{e.preventDefault();e.stopPropagation();dismiss()}},reader),document.body):reader
}
function QaFile({sid,data,doc,id,hash,text,disabled}){
  useStyles()
  const [drawer,show]=useState(false),[error,warn]=useState(''),[busy,lock]=useState(false)
  const scope={sid,team:data?.team,bindingId:data?.bindingId,doc,qaId:id,qaHash:hash}
  const name=qaName(scope),label=qaReport(doc)?qaDocuments[doc][0]+' · '+doc:name
  const open=()=>{
    warn('')
    if(sid&&right?.mounted.getSnapshot()===sid&&parts.delivery&&parts.filePane){
      dismissDrawer?.()
      if(right.openContent)try{return right.openContent(deliveryKind,scope,{key:'preview',destination:'sidebar'})}catch{}
      if(right.openTab)try{return right.openTab(deliveryKind,{params:scope})}catch{}
    }
    show(true)
  }
  const save=async()=>{
    warn('');lock(true)
    try{downloadQa(name,text??await qaRead(scope))}
    catch(e){warn(e.message)}
    finally{lock(false)}
  }
  return box('at76-file',
    h('button',{type:'button',className:'at76-open',title:'在右侧预览 · '+label,'data-qa-open':doc,disabled,onClick:open},glyph('file'),label),
    h('button',{type:'button',className:'at76-save',title:'下载 '+name,'aria-label':'下载 '+name,disabled:disabled||busy,onClick:save},busy?'下载中…':'下载'),
    error&&box('at9-error',error),
    drawer&&h(QaReader,{scope,direct:text,drawer:true,dismiss:()=>show(false)}))
}
