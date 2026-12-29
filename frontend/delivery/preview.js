const raster=f=>f.type==='image'&&/^image\/(?:jpeg|png|gif|webp)$/.test(f.mediaType)
const binary=f=>/\.(?:pdf|docx?|xlsx?|pptx?|zip|rar|7z|gz|tar|exe|dll|mp[34]|m4a|webm|wav|mov|avi|woff2?|ttf)$/i.test(f.name)
function deliveryModes(f){
  if(raster(f))return [['image','图片预览'],['original','原始尺寸']]
  if(binary(f))return [['info','文件信息']]
  if(/\.(?:md|mdown|markdown|mkd|mkdn)$/i.test(f.name)&&MarkdownText&&MarkdownDelegateProvider)
    return [['markdown','Markdown 阅读'],['source','源码']]
  if(/\.[ct]sv$/i.test(f.name))return [['table','表格'],['source','纯文本']]
  return [['source','纯文本']]
}
// The sidebar can outlive the virtualized chat row. Resolve the chosen
// identity in a live room snapshot, including the leader's referring row.
function matchDelivery(data,selection){
  if(!selection||!data||data.sessionId!==selection.sid||data.team!==selection.team||data.bindingId!==selection.bindingId||
    data.active===false||data.canPost===false)return
  const {owner,revision,key,run,index,version}=selection
  const item=data.group?.find(m=>m.key===owner&&m.version===revision&&!m.deleted)
  if(selection.ordinal!==undefined){
    if(!scope43(selection.sid,data)||!item||owner!==key||revision!==version||item.run!==run)return
    const media=item.media?.find(f=>f.index===index)
    const f=media&&edition46(item,media)
    if(f?.ordinal===selection.ordinal&&f.name===selection.name&&f.bytes===selection.bytes&&
      f.type===selection.type&&f.mediaType===selection.mediaType)return f
    return
  }
  const hit=item&&deliveryEntries(item)?.find(f=>f.key===key&&f.run===run&&f.index===index&&f.version===version)
  if(!hit||owner===key)return hit
  const source=data.group.find(m=>m.kind==='reply'&&m.key===key&&m.run===run&&m.version===version&&!m.deleted)
  if(source?.media?.some(f=>f.index===index&&f.name===hit.name&&f.type===hit.type&&f.bytes===hit.bytes&&f.mediaType===hit.mediaType))
    return hit
}
async function fetchDelivery({sid,team,bindingId},f,signal){
  const {key,version,run,index}=f
  let file
  try{file=await api(f.shared?'groupSharedFile':'groupFile',
    {session:sid,team,bindingId,key,version,run,index,...f.shared?{ordinal:f.ordinal}:{}},signal)}
  catch(e){
    if(e.message?.includes('未知操作'))throw Error('团队服务尚未加载文件接口，请重新启动 DSH Web 后刷新页面。')
    throw e
  }
  if(file?.name!==f.name||file.index!==index||file.bytes!==f.bytes||file.type!==f.type||file.mediaType!==f.mediaType||
    typeof file.data!=='string'||file.data.length>8388608||!Number.isSafeInteger(file.bytes)||file.bytes<0||
    typeof file.name!=='string'||!file.name||/[<>:"/\\|?*\x00-\x1f\x7f]/.test(file.name)||file.name.startsWith('.')||file.name.endsWith('.'))
    throw Error('附件信息已变化，请刷新群聊后重试')
  let raw
  try{raw=atob(file.data)}catch{}
  if(raw?.length!==file.bytes)throw Error('附件不完整，请重试')
  return {raw,data:file.data}
}
function deliveryText(raw,limit){
  const cut=raw.length>limit
  let text
  try{
    const part=Uint8Array.from(raw.slice(0,limit),c=>c.charCodeAt(0))
    if(!part.includes(0))text=new TextDecoder('utf-8',{fatal:true}).decode(part,{stream:cut})
  }catch{}
  return {text,cut}
}
// Limit cell count separately from byte size. CSV content stays text,
// including formulas, quoted separators and embedded newlines.
function deliveryTable(text,separator){
  const rows=[]
  let row=[],cell='',quoted=false,trimmed=false
  for(let i=0;i<=text.length;i++){
    const c=text[i]
    if(c==='"'&&quoted&&text[i+1]==='"'){cell+='"';i++;continue}
    if(c==='"'&&(quoted||!cell)){quoted=!quoted;continue}
    if(i<text.length&&(quoted||c!==separator&&c!=='\r'&&c!=='\n')){cell+=c;continue}
    if(i===text.length&&!cell&&!row.length)break
    if(row.length<40)row.push(cell)
    else trimmed=true
    cell=''
    if(c===separator)continue
    if(c==='\r'&&text[i+1]==='\n')i++
    rows.push(row);row=[]
    if(rows.length===200){if(i+1<text.length)trimmed=true;break}
  }
  return h(React.Fragment,null,
    trimmed&&box('at9-subtle at38-notice','表格最多显示 200 行、40 列。'),
    h('table',{className:'at38-grid'},h('tbody',null,...rows.map((cells,i)=>
      h('tr',{key:i},...cells.map((value,j)=>h(i?'td':'th',{key:j},value)))))))
}
// Approval text is untrusted, exactly like a downloaded Markdown attachment.
// Reuse the same no-HTML renderer. Only unwrap a complete Markdown envelope,
// never an ordinary fenced code example within the report.
function reviewText(text){
  const wrapped=/^\s*(`{3,}|~{3,})(?:markdown|md)[ \t]*\r?\n([\s\S]*?)\r?\n\1\s*$/i.exec(text)
  return wrapped&&!wrapped[2].split('\n').some(line=>line.trim()===wrapped[1])?wrapped[2]:text
}
function reviewMarkdown(text){
  if(!text)return null
  return box('at144-review-text',deliveryBody({f:{name:'交付说明.md'},mode:'markdown',text:reviewText(text)}))
}
function approvalDetails(waiting){
  return waiting.slot?.startsWith('final')?reviewMarkdown(waiting.details):box('at9-plain',waiting.details)
}
function deliveryBody(view){
  const {f,mode,image,text,cut}=view
  if(image)return h('img',{className:'at38-picture'+(mode==='original'?' at38-original':''),src:image,alt:f.name,onError:view.failImage})
  if(text===undefined)return box('at9-subtle','此格式无法预览，可下载原文件后用本机应用打开。')
  if(text==='')return box('at9-subtle','空文件')
  // Isolate the host's untrusted GFM renderer from conversation file
  // handlers. Break remote image syntax before parsing (also references)
  // and leave the exact source available via the source switch/download.
  const content=mode==='markdown'&&MarkdownText&&MarkdownDelegateProvider?
    h('div',{className:'at38-markdown',ref:root=>{
      for(const a of root?.querySelectorAll('a[href]')||[]){
        if(!/^https?:$/i.test(a.protocol))a.removeAttribute('href')
        else {a.target='_blank';a.rel='noopener noreferrer'}
      }
    }},h(MarkdownDelegateProvider,null,h(MarkdownText,{text:text.replaceAll('![','!\u200b['),labels:markdownLabels,omitHtml:true}))):
    mode==='table'?deliveryTable(text,/\.tsv$/i.test(f.name)?'\t':','):
      h('pre',{className:'at38-source'},text)
  return h(React.Fragment,null,cut&&box('at9-subtle at38-notice','仅预览前 256 KB，下载可查看完整文件。'),content)
}
// Only the desktop's explicit save-as receipt can identify a local copy.
// Never open a message path, renamed executable, or network destination.
function desktopDocument(f,path){
  if(typeof path!=='string'||!/^(?:[a-z]:[\\/]|\/(?!\/))/i.test(path)||
    /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(path)||path.slice(2).includes(':')||
    path.split(/[\\/]/).some(p=>p==='.'||p==='..'))return
  const name=path.split(/[\\/]/).at(-1)
  const ext=f.name.match(/\.(?:md|markdown|mkd|mkdn|mdown|txt|log|sql|json|csv|tsv|pdf|docx|pptx|xlsx|png|jpe?g|gif|webp)$/i)?.[0]
  return ext&&name.toLowerCase().endsWith(ext.toLowerCase())?name:null
}
function applicationIcon(app){
  const src=app?.icon
  return {key:'open-in-app.application',...typeof src==='string'&&src.length<262144&&
    /^data:image\/(?:png|jpeg|webp|x-icon|svg\+xml);base64,[a-z0-9+/]+=*$/i.test(src)?{src}:{}}
}
async function savedCopy(f,path,current,signal){
  const host=desktopFiles,name=desktopDocument(f,path)
  if(!name||!host?.canOpen||!host.open)return
  try{
    const capable=await host.canOpen()
    if(!current()||!capable?.ok||capable.value!==true)return
    const launch=async request=>{
      if(!current()||host!==desktopFiles||!(await host.open({path,...request},signal)).ok)throw Error('无法打开已保存的副本')
    }
    deliveryMenus?.notify?.('已另存为 '+name,true,{label:'在文件夹中显示',failureLabel:'无法显示保存位置',
      run:()=>launch({action:'reveal'})})
    const apps=await host.applications?.({path},signal)
    if(!current()||!apps?.ok||!Array.isArray(apps.value))return
    const choices=apps.value.filter(a=>typeof a?.id==='string'&&a.id&&typeof a.name==='string'&&a.name)
      .map((a,i)=>({id:'app'+i,label:a.name+(a.default?'（默认）':''),icon:applicationIcon(a),run:()=>launch({application:a.id})}))
    if(choices.length)return {f,name,choices}
  }catch{/* Saving succeeded even when the optional desktop lookup failed. */}
}
async function saveDelivery(doc,f,raw,action,current,signal){
  const copy=action==='copyImage'
  // DSH rewrites a conflicting extension from the MIME, e.g. octet-stream
  // turns report.md into report.bin. Keep the server-validated name when
  // the snapshot does not declare a type. Never infer active HTML or JS.
  const type=raster(f)?f.mediaType:fileActions?.save?'':'application/octet-stream'
  const blob=new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type})
  const url=URL.createObjectURL(blob)
  if(copy||fileActions?.save){
    const source={name:f.name,mediaType:blob.type,url,read:async signal=>{
      if(signal.aborted||!current())throw Error('请从当前群聊重新选择附件')
      return blob
    }}
    try{
      if(copy){await fileActions.copyImage(source);return '已复制图片'}
      const result=await fileActions.save(source,action)
      if(result?.status==='cancelled')return ''
      if(action==='saveAs'&&fileActions?.canSaveAs&&result?.status==='saved'&&current())
        return await savedCopy(f,result.path,current,signal)||'已保存文件'
      return result?.status==='saved'?'已保存文件':'已请求下载'
    }finally{URL.revokeObjectURL(url)}
  }
  try{
    if(action==='saveAs')throw Error('此客户端不支持另存为，请使用下载')
    const a=doc.createElement('a')
    a.href=url;a.download=f.name;a.click()
    return '已请求下载'
  }finally{setTimeout(()=>URL.revokeObjectURL(url),30000)}
}
function originalFile({sid,team,bindingId},{key,version,run,index},signal){
  return api('groupFileLocation',{session:sid,team,bindingId,key,version,run,index},signal)
}
function useDelivery(scope,root){
  const request=useRef(null)
  const [saved,setSaved]=useState(null)
  const [view,setView]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,tell]=useState('')
  const cancel=()=>{request.current?.abort();request.current=null}
  const close=()=>{cancel();setSaved(null);setView(null);setBusy(false);setError('');tell('')}
  onLayout(()=>cancel,[])
  const run=async(f,op,mode=deliveryModes(f)[0][0])=>{
    cancel()
    const controller=request.current=new AbortController()
    const current=()=>!controller.signal.aborted&&(!right||right.mounted.getSnapshot()===scope.sid)
    if(!current())return
    setError('');tell('');setBusy(true);setSaved(null)
    const preview=op==='preview'
    if(preview)setView({f,mode})
    let checked=op==='name'
    try{
      let message
      if(op==='name'){await navigator.clipboard.writeText(f.name);message='已复制文件名'}
      else if(op==='original'){
        checked=true
        const loc=await originalFile(scope,f,controller.signal)
        if(!current())return
        if(!loc.path||loc.path!==mode.path||loc.relativePath!==mode.relativePath)
          throw Error('原文件已变更，请下载交付时的版本。')
        if(mode.copy){
          await navigator.clipboard.writeText(loc[mode.copy])
          message='已复制路径'
        }else{
          if(mode.host!==desktopFiles||desktopDocument(f,loc.path)!==f.name||
            !(await desktopFiles.open({path:loc.path,...mode.request},controller.signal))?.ok)
            throw Error('无法在本机打开文件，请检查默认应用或下载文件。')
        }
      }
      else{
        const {raw,data}=await fetchDelivery(scope,f,controller.signal)
        if(!current())return
        checked=true
        if(preview){
          if(raster(f))setView({f,mode,image:'data:'+f.mediaType+';base64,'+data,
            failImage:()=>setView(v=>v?.f===f?{f,mode:'info'}:v)})
          else setView({f,mode,...binary(f)?{}:deliveryText(raw,262144)})
        }else if(op==='copy'){
          const {text}=deliveryText(raw,raw.length)
          if(text===undefined)throw Error('此附件不是 UTF-8 文本，请下载原文件。')
          await navigator.clipboard.writeText(text)
          message='已复制全文'
        }else message=await saveDelivery(root.current.ownerDocument,f.downloadName?{...f,name:f.downloadName}:f,raw,op,current,controller.signal)
      }
      if(current()&&message){
        if(typeof message==='string')tell(message)
        else setSaved(message)
      }
    }catch(e){
      if(!current())return
      if(!checked)setView(v=>v&&{f,mode,failed:true})
      setError(checked&&['copy','copyImage','name'].includes(op)&&!e.message?.includes('UTF-8')?
        '无法复制，请检查剪贴板权限。':e.message||'暂时无法读取附件')
    }finally{if(current())setBusy(false)}
  }
  const choices=saved?.choices.map(({id,label,icon,run})=>({id,label,icon,run:async()=>{
    try{await run();setError('')}catch{setError('无法用该应用打开已保存的副本，请检查文件位置。')}
  }}))
  const status=h(React.Fragment,null,
    error?h('div',{className:'at9-error',role:'alert'},error):notice&&h('div',{className:'at9-subtle',role:'status'},notice),
    saved&&h('details',{className:'at38-notice'},h('summary',{className:'at9-link'},'打开已另存的副本 · '+saved.name),
      ...choices.map(a=>h('button',{key:a.id,type:'button',className:'at9-action',onClick:a.run},a.label))))
  function panel(dismiss,drawer=false){
    if(!view)return null
    const {f,mode,failed}=view
    const modes=deliveryModes(f)
    return h('aside',{ref:drawer?undefined:root,className:'at9 at37-preview notranslate'+(drawer?' at38-drawer':''),'aria-label':'预览 '+f.name,
      onKeyDown:e=>{if(e.key==='Escape'){e.stopPropagation();e.preventDefault();dismiss()}}},
      box('at37-head',glyph('file'),box('at9-fill',h('strong',null,f.name),box('at9-subtle',
        (f.ordinal?'第 '+f.ordinal+' 版 · ':'')+(f.author?f.author+' · ':'')+bytes(f.bytes))),
        btn('下载',()=>run(f,'download'),'at9-primary',busy||failed),btn('关闭',dismiss,'at9-action')),
      !failed&&box('at38-bar',
        ...modes.map(([id,label])=>h('button',{key:id,type:'button',className:'at9-link','aria-pressed':id===mode,
          disabled:busy,onClick:()=>setView({...view,mode:id})},label)),
        box('at9-fill'),view.text!==undefined&&btn('复制全文',()=>run(f,'copy'),'at9-link',busy),
        fileActions?.canSaveAs&&btn('另存为…',()=>run(f,'saveAs'),'at9-link',busy)),
      h('div',{className:'at37-body',key:mode,'aria-live':'polite'},status,
        failed?btn('重新读取',()=>run(f,'preview',mode),'at9-action',busy):
        busy&&!view.image&&view.text===undefined?'正在读取附件…':deliveryBody(view)))
  }
  const savedApps=f=>saved&&['key','run','index','version'].every(k=>f[k]===saved.f[k])?choices:[]
  return {run,close,view,busy,status,panel,savedApps}
}
function DeliveryPanel({scope,f,dismiss}){
  const root=useRef(null),reader=useDelivery(scope,root)
  onLayout(()=>{reader.run(f,'preview',scope.mode)},[])
  return reader.panel(dismiss)
}
