// Resolve both identities in the same live request before and after the
// asynchronous reads. A withdrawn edition must never fall back to another.
async function compareEditions82(scope,base,target,signal,links){
  const editions=[base,target],limit=262144
  const validate=()=>{
    const data=latest(scope.sid)
    if(signal.aborted||right&&right.mounted.getSnapshot()!==scope.sid||
      !scope43(scope.sid,data)||!editions.every(({f})=>matchDelivery(data,{...f,...scope,owner:f.key,revision:f.version})))
      throw Error('附件已失效或会话已切换，请重新选择。')
    const files=deliveryArchive82(data,teamRounds37(data))
    const archive=target.displayName?formalArchive97(files,links):files
    if(base.id===target.id||!archive.some(([,list])=>list[0].folder.key===target.folder.key&&
      editions.every(v=>list.some(entry=>entry.id===v.id))))
      throw Error('文件归属已变化，请重新选择同一需求的版本。')
  }
  validate()
  if(editions.some(({f})=>f.bytes>limit))return {notice:'文件超过 256 KB，仅比较文件信息。可分别预览或下载。'}
  const binaryNotice={notice:'此格式不支持文本对比，可分别预览或下载原文件。'}
  if(editions.some(({f})=>raster(f)||binary(f)))return binaryNotice
  const files=await Promise.all(editions.map(({f})=>fetchDelivery(scope,f,signal)))
  validate()
  const [before,after]=files.map(({raw})=>deliveryText(raw,limit).text)
  if(before===undefined||after===undefined)return binaryNotice
  const diff=deliveryDiff82(before,after)
  if(!diff)return {notice:'变更行过多，仅比较文件信息。可分别预览或下载。'}
  if(!diff.added&&!diff.removed)return {notice:files[0].raw===files[1].raw?'两版内容相同。':'仅换行格式或 UTF-8 字节顺序标记有变化。'}
  return diff
}
function DeliveryDiff82({scope,base,target,links}){
  const [result,setResult]=useState(null),[attempt,retry]=useState(0)
  onLayout(()=>{
    const request=new AbortController()
    compareEditions82(scope,base,target,request.signal,links).then(value=>{
      if(!request.signal.aborted)setResult(value)
    }).catch(e=>{
      if(!request.signal.aborted)setResult({error:e.message||'暂时无法读取附件。'})
      request.abort()
    })
    return ()=>request.abort()
  },[attempt,links])
  if(result?.error)return h('div',{className:'at9-error',role:'alert'},result.error,
    btn('重试',()=>{setResult(null);retry(attempt+1)},'at9-link'))
  if(!result||result.notice)return h('div',{className:'at9-subtle',role:'status'},result?.notice||'正在读取两个版本…')
  const {added,removed,lines}=result
  return box('at26-fields',
    h('strong',{role:'status'},'新增 '+added+' 行 · 删除 '+removed+' 行'),
    h('div',{className:'at82-diff',tabIndex:0,role:'region','aria-label':'文本差异，减号为基准版行号，加号为目标版行号'},
      ...lines.map(({remove,number,text},i)=>h('div',{key:i,className:remove?'at82-remove':'at82-add'},
        h('span',null,(remove?'−':'+')+number),h('code',null,text||'↵')))),
    lines.length<added+removed&&box('at9-subtle','仅显示前 '+lines.length+' 行变化。'))
}
// Save just opaque edition IDs within one live room binding. A link can
// change the display and comparison group only, never an attachment route.
function useLinks98(scope){
  const key='agentteams.delivery98.'+scope
  const read=()=>{
    let links
    try{links=JSON.parse(localStorage.getItem(key))}catch{}
    return {key,links:Array.isArray(links)?links.filter(v=>Array.isArray(v)&&v.length===2&&v.every(id=>typeof id==='string')):[]}
  }
  const [state,set]=useState(read)
  const current=state.key===key?state:read()
  const save=links=>{
    const next={key,links}
    try{
      if(links.length)localStorage.setItem(key,JSON.stringify(links))
      else localStorage.removeItem(key)
    }catch{next.temporary=true}
    set(next)
  }
  return {...current,save}
}
function VersionLinks98({choice,list,all,links,change}){
  const [target,select]=useState('')
  const editions=new Map(list.map(v=>[v.id,v]))
  const active=links.filter(([a,b])=>editions.has(a)&&editions.has(b))
  const candidates=all.filter(([,vs])=>vs!==list&&canLink98(choice,vs[0]))
  if(!active.length&&!candidates.length)return null
  const candidate=candidates.find(([,vs])=>vs[0].id===target)
  return h('details',{className:'at98-links'},
    h('summary',null,'关联改名版本'+(active.length?' · 已关联 '+active.length+' 次':'')),
    box('at26-fields',
      box('at9-subtle','仅合并本需求下同类、同格式文件的版本列表，原件保留。关联保存在本浏览器。'),
      candidates.length>0&&opts([['','选择原文档'],...candidates.map(([name,vs])=>[vs[0].id,name+' · '+vs.length+' 版'])],
        candidate?target:'',select,'选择要关联的原文档'),
      candidate&&btn('将本组 '+list.length+' 版并入「'+candidate[0]+'」',()=>change([...links,[choice.id,target]]),'at9-link'),
      ...active.map(pair=>h('button',{type:'button',className:'at9-link',key:JSON.stringify(pair),
        onClick:()=>change(links.filter(p=>p!==pair))},'解除关联 · '+editions.get(pair[0]).f.name+' 与 '+editions.get(pair[1]).f.name))))
}
function DeliveryCenter({sid,data,dedicated=false}){
  // Opening the host preview unmounts the team pane. Keep only the
  // selection and filters in this live room, never the fetched bytes.
  const view=display43(sid,data),initial=view?.files46
  const [expanded,toggle]=useState(initial?.open||false),[query,search]=useState(initial?.query||''),[filter,show]=useState(initial?.filter||'all')
  const [picked,select]=useState(initial?.picked||null),[take,more]=useState(initial?.take||8)
  const [field,setField]=useState(initial?.field||'auto'),[status,setStatus]=useState(initial?.status||'all')
  const [attachments,setAttachments]=useState(!!initial?.attachments)
  const open=dedicated||expanded
  onLayout(()=>{if(view)view.files46={open:expanded,query,filter,field,picked,take,status,attachments}},[view,expanded,query,filter,field,picked,take,status,attachments])
  const bound=scope43(sid,data),{links,save,temporary}=useLinks98(bound)
  if(!bound)return null
  const scope={sid,team:data.team,bindingId:data.bindingId}
  const archive=deliveryArchive82(data,teamRounds37(data))
  const all=attachments?archive:formalArchive97(archive,links)
  const filtered=!!query.trim()||filter!=='all'||status!=='all'
  const visible=status==='all'?all:all.filter(([,list])=>list[0].folder.closed===(status==='closed'))
  const {groups,matched}=filterDeliveries46(visible,query,filter,field)
  const reset=()=>{more(8);select(null)}
  const fileKey=([name,list])=>JSON.stringify([list[0].folder.key,name])
  const history=open&&new Map(visible.map(row=>[fileKey(row),row[1]]))
  const author=v=>v.item.name+' · '+format(v.item.time)
  const label=v=>(v.displayName||'第 '+v.f.ordinal+' 版')+' · '+author(v)
  const controls=(v,main)=>h(DeliveryList,{key:v.id,...scope,owner:v.item.key,revision:v.item.version,files:[v.displayName?{...v.f,downloadName:v.displayName}:v.f],
    tools:h(React.Fragment,null,btn('定位来源',()=>locate43(sid,data,v.item.key),'at9-link at46-locate'),
      main&&h(GroupMenu,{sid,data,item:v.item,edition:v.f}))})
  const card=row=>{
    const [name,versions]=row,key=fileKey(row),expanded=picked?.key===key
    // Pin concrete sources, independent of list order or new arrivals.
    const choice=expanded&&versions.find(v=>v.id===picked.id)
    const list=history.get(key),base=choice&&list.find(v=>v.id===picked.base)
    const comparing=choice&&!!picked.base
    const current=choice||versions[0],{f}=current
    const shown=current.displayName||name
    const suffix=current.displayName&&shown.match(/_v[0-9.]+(?:_r\d+)?\.[^.]+$/)?.[0]
    const pick=id=>select({key,id,base:comparing?(id===picked.base?picked.id:picked.base):null})
    const compare=()=>select({...picked,base:comparing?null:(list[list.indexOf(choice)+1]||list[0]).id})
    const option=v=>[v.id,label(v)]
    const description=v=>box('at9-subtle',bytes(v.f.bytes)+' · '+(v.f.mediaType||v.f.name.split('.').pop())+' · '+roundExcerpt37(messageText(v.item)))
    const relink=next=>{
      if(!choice||scope43(sid,latest(sid))!==bound)return
      const updated=formalArchive97(archive,next)
      const row=updated.find(([,items])=>items.some(v=>v.id===choice.id))
      if(!row)return
      save(next)
      if(filter==='many'&&row[1].length===1)show('all')
      more(Math.max(take,updated.indexOf(row)+1))
      select({key:fileKey(row),id:choice.id})
    }
    const change=base&&f.bytes-base.f.bytes
    return h('div',{key,className:'at46-file'},
      h('button',{type:'button',className:'at9-link at9-row at46-name','aria-expanded':expanded,title:shown,
        onClick:()=>expanded?select(null):pick(versions[0].id)},
        glyph(raster(f)?'image':/\.[ct]sv$/i.test(name)?'sheet':'file'),
        span('at9-fill',h('strong',{className:'at97-doc-name'},span('at9-ell',suffix?shown.slice(0,-suffix.length):shown),suffix&&span('at97-suffix',suffix)),
          !expanded&&h('small',{className:'at9-subtle at9-ell'},attachments?label(current):current.category+' · '+author(current))),
        list.length>1&&span('at9-count',list.length+' 版'),glyph(expanded?'down':'chev')),
      expanded&&box('at26-fields at46-selected',
        !choice&&h('div',{className:'at9-subtle',role:'status'},'所选版本已失效，请重新选择。'),
        comparing&&h('strong',null,'目标版本'),
        versions.length>1||!choice?opts([...(!choice?[['','选择版本']]:[]),...versions.map(option)],choice?.id||'',pick,'选择 '+name+' 的版本'):
          box('at9-subtle',label(choice)),
        choice&&choice.displayName&&box('at9-subtle at98-origin',choice.category+
          (choice.association?' · '+choice.association:'')+(choice.f.name!==choice.displayName?' · 原件 '+choice.f.name:'')),
        choice&&description(choice),
        choice&&controls(choice,true),
        choice&&!attachments&&!comparing&&h(VersionLinks98,{key:'links:'+choice.id,choice,list,all,links,change:relink}),
        choice&&(list.length>1||comparing)&&btn(comparing?'结束对比':'对比版本',compare,'at9-link at82-compare'),
        comparing&&box('at26-fields at82-baseline',
          h('strong',null,'基准版本'),
          !base&&h('div',{className:'at9-subtle',role:'status'},'基准版本已失效，请重新选择。'),
          opts([...(!base?[['','选择基准版本']]:[]),...list.filter(v=>v.id!==choice.id).map(option)],base?.id||'',
            id=>select({...picked,base:id}),'选择 '+name+' 的基准版本'),
          base&&description(base),base&&controls(base,false),
          base&&box('at9-subtle',(attachments?'第 '+base.f.ordinal+' 版 → 第 '+f.ordinal+' 版':base.displayName+' → '+shown)+' · '+(change?(change>0?'增加 ':'减少 ')+bytes(Math.abs(change)):'大小相同')),
          base&&h(DeliveryDiff82,{key:JSON.stringify([scope,base.f,f]),scope,base,target:choice,links}))))
  }
  const folders=new Map()
  if(open)for(const row of groups.slice(0,take)){
    const {folder}=row[1][0]
    if(!folders.has(folder))folders.set(folder,[])
    folders.get(folder).push(row)
  }
  const section=([folder,rows])=>h('section',{className:'at82-request',key:folder.key},
    box('at82-heading',
      h('strong',null,folder.title?roundExcerpt37(folder.title):'独立附件'),
      box('at9-row',span('at9-subtle at9-fill',(folder.automatic?'已自动结束':folder.closed?'已归档':folder.pending?'待验收':'未归档')+' · '+format(folder.closedAt||folder.time)),
        folder.prompt&&btn('定位需求',()=>locate43(sid,data,folder.prompt.key),'at9-link'))),
    ...rows.map(card))
  return h('section',{className:'at18-board at26-fields at46-center','aria-label':'交付中心'},
    !dedicated&&toolHeading('folder','交付中心',expanded,()=>toggle(!expanded),'at46-toggle',span('at9-count',filtered?groups.length+' / '+all.length:all.length)),
    open&&box('at26-fields',
      (dedicated||archive.length>0)&&box('at9-row at97-file-mode',
        box('at9-row at9-fill',h('strong',null,attachments?'全部附件':'正式交付'),
          dedicated&&span('at9-count',filtered?groups.length+' / '+all.length:all.length)),
        (archive.length>0||attachments)&&btn(attachments?'返回正式交付':'查看全部附件',()=>{setAttachments(!attachments);reset();show('all');search('');setField('auto');setStatus('all')},'at9-link at97-file-switch')),
      temporary&&box('at9-subtle','浏览器未能保存版本关联，本次查看仍然有效。'),
      !all.length&&!filtered?box('at9-subtle',attachments?'暂无附件。':archive.length?'暂无正式交付。上传资料和过程文件可在全部附件中查看。':'暂无交付文档。'):
      h(React.Fragment,null,
        box('at46-search',
          h('input',{type:'search','aria-label':'搜索共享文件',placeholder:field==='auto'?'搜索文件、成员或需求':'搜索'+searchFields46[field],value:query,
            onChange:e=>{search(e.target.value);reset()}}),
          opts(Object.entries(searchFields46).filter(([id])=>!attachments||id!=='category'),field,value=>{setField(value);reset()},'搜索范围')),
        attachments&&box('at46-filters',...Object.entries({all:'全部',team:'团队交付',mine:'我上传的',many:'多版本'}).map(([id,label])=>
          h('button',{type:'button',className:'at9-link',key:id,'aria-pressed':filter===id,onClick:()=>{show(id);reset()}},label))),
        h('div',{className:'at46-filters at82-status',role:'group','aria-label':'按需求归档状态筛选'},
          ...Object.entries({all:'全部需求',open:'未归档',closed:'已归档'}).map(([id,label])=>
            h('button',{type:'button',className:'at9-link',key:id,'aria-pressed':status===id,onClick:()=>{setStatus(id);reset()}},label)),
          !attachments&&all.some(([,rows])=>rows.length>1)&&h('button',{type:'button',className:'at9-link','aria-pressed':filter==='many',
            onClick:()=>{show(filter==='many'?'all':'many');reset()}},'多版本')),
        filtered&&box('at9-row',
          h('span',{className:'at9-subtle at9-fill',role:'status'},!groups.length?'没有匹配的文件。':
            (matched?searchFields46[matched]+'匹配 · ':'')+groups.length+' 个文件'),
          btn('清除筛选',()=>{search('');show('all');setField('auto');setStatus('all');reset()},'at9-link'))),
      data.workspaceId&&h(QaDeliveries,{sid,data,hidden:filtered,formal:!attachments}),
      ...[...folders].map(section),
      groups.length>take&&btn('查看更多 · 还有 '+(groups.length-take)+' 个文件',()=>more(take+8),'at9-link')))
}
