function Knowledge({sid,data,remember,summarize,nav}){
  const [open,toggle]=useState(false),[list,update]=useState([]),[draft,edit]=useState(null)
  const [issue,report]=useState(''),[pending,wait]=useState(false),[query,search]=useState('')
  const [chosen,pick]=useState(null),[batch,preview]=useState(null),[matches,found]=useState(null)
  const messages=(data.group||[]).filter(m=>/^[ua]:/.test(m.key)&&!m.deleted&&m.text)
  const [suggestions,suggest]=useState(null),[notice,tell]=useState('')
  const root=useRef(null),lock=useRef(false)
  const identity={session:sid,team:data.team,bindingId:data.bindingId}
  const people=data.members.filter(a=>a.enabled)
  const audience=n=>n.public?'🌐 全部工作区可见':n.scope==='team'?'本工作区':n.scope==='member'?'仅本群 · '+(people.find(a=>a.id===n.member)?.name||'原成员'):'仅本群'
  const original=source=>source&&data.group?.find(m=>m.key===source.key&&m.run===source.run&&!m.deleted&&!m.edited)
  const reference=source=>{
    const m=original(source)
    if(!m)return null
    return h('details',{className:'at45-source'},
      h('summary',null,source.author+' · '+stamp(source.time)+' '+tick(source.time)+' · 查看原回复'),
      box('at9-plain',m.text))
  }
  const start=value=>{edit(value);report('');tell('')}
  const load=async payload=>{
    if(lock.current)return
    lock.current=true;wait(true);report('');tell('')
    try{
      if(payload?.op==='downloadFile'){
        const file=await api('groupMemory',{...payload,...identity})
        if(root.current)tell(await saveDelivery(root.current.ownerDocument,file,atob(file.data),'download',()=>!!root.current,new AbortController().signal))
        return
      }
      if(payload?.op==='previewFiles'){
        preview(null)
        const files=payload.files
        if(!files.length)return
        if(files.length>12||files.some(f=>f.size>2097152)||files.reduce((n,f)=>n+f.size,0)>8388608)
          throw Error('最多 12 份，每份不超过 2 MB，合计不超过 8 MB。')
        const inputs=await Promise.all(files.map(async f=>({name:f.name,data:await readAttachment(f)})))
        const {items}=await api('groupMemory',{op:'previewFiles',files:inputs,...identity})
        preview({inputs,items})
        return
      }
      if(payload?.op==='summary'||payload?.op==='excerpt'){
        const summary=await api('groupMemory',{op:payload.op,keys:chosen,...identity})
        pick(null);start({...fresh(),...summary,category:'conversation'})
        return
      }
      if(payload?.op==='suggest'){
        const result=await api('groupMemory',{op:'suggest',...identity})
        suggest(result.items)
        return
      }
      suggest(null)
      if(payload){
        await api('groupMemory',{...payload,...identity,confirmed:true})
        edit(null);search('');preview(null)
        tell({importFiles:'已导入 '+(payload.files?.length||0)+' 份文档，仅当前工作区可见。',share:'已更新共享范围。',save:'已保存到知识库。',pause:'已停用，后续不再提供此条。',resume:'已启用。',delete:'已删除。'}[payload.op])
      }
      const result=await api('groupNotes',identity)
      update(result.items)
    }catch(e){report(e.message||'请刷新后再试。')}
    finally{lock.current=false;wait(false)}
  }
  const fresh=(text='')=>({op:'save',scope:'team',title:'',text})
  useEffect(()=>{
    if(!remember)return
    const m=data.group.find(x=>x.key===remember&&!x.deleted)
    if(!m)return
    toggle(true);preview(null)
    if(summarize){
      const origin=teamRounds37(data).owners.get(m.key)?.prompt?.key
      pick(messages.filter(x=>x.key===m.key||x.key===origin).map(x=>x.key))
      start(null)
    }else{pick(null);start(fresh(messageText(m)))}
    const timer=requestAnimationFrame(()=>root.current?.scrollIntoView?.({block:'nearest'}))
    return ()=>cancelAnimationFrame(timer)
  },[remember,summarize,nav])
  useEffect(()=>{if(open)load()},[open])
  const needle=query.trim().normalize('NFKC').toLowerCase()
  useEffect(()=>{
    found(null)
    if(!open||!needle||!list.some(n=>n.category==='uploads'))return
    let current=true
    const timer=setTimeout(async()=>{
      try{
        const result=await api('groupNotes',{...identity,query:query.trim()})
        if(current)found({needle,items:result.items})
      }catch(e){if(current)report(e.message)}
    },260)
    return ()=>{current=false;clearTimeout(timer)}
  },[open,query,list])
  const change=fields=>edit({...draft,...fields})
  const saving=draft?.op==='save'
  const action={share:draft?.public?'共享至全部工作区':'取消共享',delete:'删除',pause:'停用',resume:'启用',save:'保存'}[draft?.op]
  const submit=()=>{
    const {op,id,version,title,text,scope,member,source}=draft
    return load({op,...(op==='share'||!id&&draft.public)&&{public:!!draft.public},...!id&&{category:draft.category},
      ...id&&{id,version},...saving&&{title,text,scope,...member&&{member},...!id&&source&&{source}}})
  }
  const missing=draft?.source&&draft.op!=='delete'&&!original(draft.source)
  const folders={notes:'工作区笔记',uploads:'上传文档',conversation:'主会话总结',sessions:'会话笔记',members:'成员经验','browser/controls':'浏览器验收 / 控件映射','browser/reviews':'浏览器验收 / 问题复盘',shared:'🌐 公共知识'}
  const folder=n=>n.public?'shared':n.category||'notes'
  const filtered=(matches?.needle===needle?matches.items:list).filter(n=>(n.title+' '+n.text).normalize('NFKC').toLowerCase().includes(needle))
  const choices=suggestions?.filter(n=>original(n.source))
  return h('section',{ref:root,className:'at18-board at26-fields','aria-label':'知识库'},
    toolHeading('book','知识库',open,()=>toggle(!open),'at26-knowledge',open&&span('at9-count',list.length)),
    open&&box('at26-fields',issue&&box('at9-error',issue),notice&&h('div',{role:'status',className:'at9-subtle'},notice),
      draft?box('at26-fields',
        missing?box('at9-error','来源已变化，请取消并刷新。'):null,
        !saving?h('strong',null,action+'「'+draft.title+'」？'):h(React.Fragment,null,
          draft.source&&reference(draft.source),
          draft.truncated&&box('at9-subtle','内容较长，已截取可保存的部分，请核对后再保存。'),
          h('input',{'aria-label':'知识标题',placeholder:'标题',maxLength:80,value:draft.title,onChange:e=>change({title:e.target.value})}),
          h('textarea',{'aria-label':'知识内容',placeholder:'记录规范、结论或成员经验…',rows:5,maxLength:2000,value:draft.text,onChange:e=>change({text:e.target.value})}),
          draft.text.length>2000&&box('at9-error','引用超过 2000 字，请精简后保存。'),
          !draft.id&&opts([['group','仅本群'],['member','本群指定成员'],...draft.source?[]:[['team','当前工作区']]],draft.scope,
            scope=>change({scope,member:'',public:false}),'知识可见范围'),
          !draft.id&&draft.scope==='team'&&h('label',null,h('input',{type:'checkbox',checked:!!draft.public,onChange:e=>change({public:e.target.checked})}),' 🌐 全部工作区可见'),
          !draft.id&&draft.scope==='member'&&opts([['','选择成员'],...people.map(a=>[a.id,a.name])],draft.member||'',
            member=>change({member}),'接收知识的成员')),
        box('at9-subtle',audience(draft)+' · '+(draft.op==='delete'?'将从知识库移除。已发送的会话记录会保留。':
          draft.op==='pause'?'停用后不再检索或自动提供。已发送的会话记录会保留。':draft.op==='resume'?'后续相关请求可以再次引用。':
          draft.paused?'保存后仍为停用状态。':draft.source?'请核对内容并移除敏感信息。来源撤回或被替换后，此条将失效。':
          draft.public?'请确认其他工作区可读取此内容，移除敏感信息后保存。':draft.scope==='team'?'仅在当前工作区内共享。':'保存后，所选范围的成员会在后续回复中参考这条知识。')),
        box('at9-links',btn('取消',()=>start(null),'at9-link',pending),
          btn('确认'+action,submit,'at9-primary at26-save',pending||missing||saving&&
            (!draft.title.trim()||!draft.text.trim()||draft.text.length>2000||draft.scope==='member'&&!draft.member)))):
        batch?box('at26-fields',
          h('strong',null,'导入至「'+data.workspaceName+'」'),
          box('at9-subtle','确认后保存原文件和可检索正文，默认仅当前工作区可见。匹配时向成员提示文件名，正文按需查询。'),
          ...batch.items.map((f,i)=>h('details',{key:i,className:'at45-note',open:i===0},
            h('summary',null,f.name+' · '+bytes(f.bytes)),box('at9-plain',f.text+(f.length>320?'…':'')))),
          box('at9-links',btn('取消',()=>{preview(null);report('')},'at9-link',pending),
            btn('确认导入 · '+batch.items.length,()=>load({op:'importFiles',files:batch.inputs}),'at9-primary',pending))):
        h(React.Fragment,null,
          box('at9-subtle',data.workspaceName+' · 新笔记默认仅在本工作区共享'),
          box('at9-links',!chosen&&h('label',{className:'at9-action at53-upload'},'上传文件',
            h('input',{type:'file',multiple:true,disabled:pending,'aria-label':'上传知识文件',accept:documentFormats,
              onChange:e=>{load({op:'previewFiles',files:Array.from(e.target.files)});e.target.value=''}})),
            btn(chosen?'取消选择':'从主会话总结',()=>pick(chosen?null:messages.slice(-6).map(m=>m.key)),'at9-action',pending)),
          !chosen&&box('at9-subtle','支持文本、Markdown、CSV、JSON、HTML、DOCX、XLSX 等。单份 ≤ 2 MB，每批 ≤ 12 份、合计 ≤ 8 MB。'),
          chosen&&box('at26-fields',box('at9-subtle',messages.length?'仅总结勾选的消息，最多 20 条。如需保留结论，请勾选最终回复。':'还没有可总结的主会话消息。'),
            h('div',{style:{maxHeight:230,overflow:'auto'}},...messages.map(m=>h('label',{key:m.key,style:{display:'block',marginBlock:5}},
              h('input',{type:'checkbox',checked:chosen.includes(m.key),disabled:pending||chosen.length>=20&&!chosen.includes(m.key),
                onChange:e=>pick(e.target.checked?[...chosen,m.key]:chosen.filter(k=>k!==m.key))}),m.name+' · '+m.text.slice(0,85)))),
            btn(pending?'正在总结…':'生成知识草稿 · '+chosen.length,()=>load({op:'summary'}),'at9-primary',pending||!chosen.length),
            btn('用选中原文编辑',()=>load({op:'excerpt'}),'at9-link',pending||!chosen.length)),
          box('at9-row at45-actions',btn('新增',()=>start(fresh()),'at9-action at26-add',pending),
            btn(choices?'收起建议':'从交付中找结论',()=>choices?suggest(null):load({op:'suggest'}),'at9-action at45-suggest',pending),
            btn('刷新',()=>load(),'at9-link',pending)),
          choices&&box('at26-fields',box('at9-subtle',choices.length?
            '以下建议尚未保存。请核对来源后再确认。':'近期没有可提取的新结论。也可手动新增。'),
            ...choices.map(n=>h('div',{key:n.source.run,className:'at45-choice'},
              h('strong',null,n.source.accepted?'负责人已验收':'点名任务已交付'),box('at9-plain',n.text),reference(n.source),
              btn('核对并编辑',()=>start({...fresh(),...n,scope:'group'}),'at9-action at45-use',pending)))),
          box('at9-subtle','负责人和成员接单时自动匹配相关笔记和文档。文档按需查阅，验收记录仅本工作区使用。'),
          list.length>0&&h('input',{'aria-label':'筛选知识',placeholder:'搜索标题或内容',maxLength:100,value:query,onChange:e=>search(e.target.value)}),
          list.length>0&&!filtered.length&&box('at9-subtle','没有匹配的知识。'),
          ...Object.keys(folders).flatMap(k=>{
            const notes=filtered.filter(n=>folder(n)===k)
            if(!notes.length)return []
            return [h('h4',{key:k,style:{margin:'6px 0 0'}},folders[k]+' · '+notes.length),...notes.map(n=>{
            const expired=n.unavailable||n.source&&!original(n.source)
            return h('details',{key:n.id+':'+n.version,className:'at45-note'},
              h('summary',null,(expired?'来源已失效':(n.paused?'已停用 · ':n.category==='uploads'?'按需查阅 · ':n.manualOnly?'仅供检索 · ':'')+n.title)+(n.category?.startsWith('browser/')?'':' · '+audience(n))),
              n.path&&box('at9-subtle',n.path),
              !expired&&n.category==='uploads'&&btn('下载原文件',()=>load({op:'downloadFile',id:n.id,version:n.version}),'at9-link',pending),
              !expired&&n.category!=='uploads'&&n.manualOnly&&box('at9-subtle','可能包含敏感信息或操作要求，未自动带入回复。请核对后编辑或停用。'),
              !expired&&box('at9-plain',n.text),!expired&&reference(n.source),
              !n.readonly&&box('at9-links',!expired&&n.scope==='team'&&btn(n.public?'取消共享':'共享至全部工作区',()=>start({...n,op:'share',public:!n.public}),'at9-link',pending),
                !expired&&n.category!=='uploads'&&btn('编辑',()=>start({...n,op:'save'}),'at9-link at45-edit',pending),
                !expired&&btn(n.paused?'启用':'停用',()=>start({...n,op:n.paused?'resume':'pause'}),'at9-link at45-toggle',pending),
                btn('删除',()=>start({...n,op:'delete'}),'at9-link at45-delete',pending)))
          })]}))))
}
