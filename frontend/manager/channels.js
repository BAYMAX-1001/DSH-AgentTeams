function ChannelIcon({size=18}){
  return h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
    h('path',{d:'M19 11V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h1v4l4-4h2M7 8h8M7 12h4'}),
    h('path',{d:'M15 15h6l-2-2m2 6h-6l2 2'}))
}
function ChannelGuide(){
  const [guide,setGuide]=useState(''),[error,fail]=useState(''),[copied,mark]=useState(false)
  const area=useRef(null)
  useEffect(()=>{
    const ctrl=new AbortController()
    api('channelGuide',{},ctrl.signal).then(({text})=>{
      if(!text)throw Error('未找到接入指南')
      if(!ctrl.signal.aborted)setGuide(text)
    }).catch(()=>{if(!ctrl.signal.aborted)fail('无法读取接入指南，请检查插件内的 CHANNEL_ADAPTER.md。')})
    return ()=>ctrl.abort()
  },[])
  const copy=async()=>{
    try{await navigator.clipboard.writeText(guide);fail('');mark(true)}
    catch{
      mark(false);area.current?.focus();area.current?.select()
      fail('请用 Ctrl+C 或 ⌘C 复制已选中的指南。')
    }
  }
  return box('at47-guide at-stack',
    h('strong',null,'接入其他消息渠道'),
    box('at47-note','把指南交给开发智能体，并告诉它要接入的平台和网关项目位置。指南不含本机账号、密钥或会话记录。'),
    guide&&row(btn(copied?'已复制指南':'复制给智能体',copy,'primary'),
      h('a',{href:'data:text/markdown;charset=utf-8,'+encodeURIComponent(guide),download:'CHANNEL_ADAPTER.md'},'下载 Markdown')),
    error&&h('div',{role:'alert',className:'at47-note'},error),
    guide?h('textarea',{ref:area,'aria-label':'渠道接入指南',value:guide,readOnly:true,rows:8,spellCheck:false}):!error&&hint('读取指南中…'))
}
function QQInbound({source}){
  const [last,record]=useState(source.inbound),[error,fail]=useState('')
  useEffect(()=>{
    const ctrl=new AbortController()
    let timer
    record(source.inbound);fail('')
    async function verify(){
      if(ctrl.signal.aborted)return
      if(!document.hidden){
        try{
          const {inbound}=await api('qqRouteStatus',{peer:source.peer,session:source.session},ctrl.signal)
          if(ctrl.signal.aborted)return
          record(inbound);fail('')
          if(inbound?.matched)return
        }catch(e){if(ctrl.signal.aborted)return;fail(e.message)}
      }
      timer=setTimeout(verify,5000)
    }
    if(!source.inbound?.matched)timer=setTimeout(verify,3000)
    return ()=>{clearTimeout(timer);ctrl.abort()}
  },[source])
  if(error)return hint(error)
  if(!last)return hint('等待 QQ 来信验证。请从该来源发一条普通消息，群聊需 @机器人。')
  return last.matched?box('at47-check','已核对 QQ 来信的目标会话 · ',new Date(last.at).toLocaleTimeString()):
    h('div',{className:'at-error',role:'alert'},'最近一次 QQ 来信未能打开目标会话。请重新扫描并核对绑定。')
}
function ChannelSessions(){
  const [guide,showGuide]=useState(false)
  const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(true)
  const [type,setType]=useState(''),[peer,setPeer]=useState(''),[query,setQuery]=useState(''),[pick,setPick]=useState('')
  const [confirm,setConfirm]=useState(false),[notice,tell]=useState(''),[edit,setEdit]=useState(false)
  const request=useRef(null)
  const clear=()=>{setQuery('');setPick('');setConfirm(false);setEdit(false)}
  const reload=async change=>{
    request.current?.abort()
    const ctrl=request.current=new AbortController()
    setBusy(true);setError('');tell('')
    try{
      if(change){
        const saved=await api('switchChannelSession',change,ctrl.signal)
        if(ctrl.signal.aborted)return
        if(saved.session!==change.session)throw Error('未能确认目标，请重新扫描。')
      }
      const result=await api('channelSessions',{},ctrl.signal)
      if(ctrl.signal.aborted)return
      const current=result.channels.find(c=>c.type===type)||result.channels[0]
      const options=result.sources.filter(s=>s.type===current?.type)
      setData(result);clear();setType(current?.type||'')
      setPeer(options.find(s=>s.peer===peer)?.peer||options[0]?.peer||'')
      if(change){
        if(options.some(s=>s.peer===peer&&s.session===change.session))tell(type==='qq'?'已切换当前 QQ 来源的主会话。':'已切换。后续消息将进入下方主会话。')
        else setError('未能核实最新关联，请重新扫描。')
      }
    }catch(e){if(!ctrl.signal.aborted){setError(e.message);setData(null);clear()}}
    finally{if(!ctrl.signal.aborted)setBusy(false)}
  }
  useEffect(()=>{reload();return ()=>request.current?.abort()},[])
  const platform=data?.channels.find(c=>c.type===type)
  const sources=data?.sources.filter(s=>s.type===type)||[]
  const source=sources.find(s=>s.peer===peer)
  const now=source&&data.sessions.find(s=>s.id===source.session)
  const show=s=>(s.team&&!s.title.startsWith('团队')?'团队 · ':'')+s.title
  const eligible=data?.sessions.filter(s=>!s.occupied&&!s.busy)||[]
  const available=eligible.filter(s=>(show(s)+' '+s.workspace+' '+s.id).toLowerCase().includes(query.trim().toLowerCase()))
  const next=available.find(s=>s.id===pick)
  const choose=id=>{setPick(id);setConfirm(false)}
  const scan=()=>reload()
  const select=c=>{
    if(busy||type===c.type)return
    setType(c.type);setPeer(data.sources.find(s=>s.type===c.type)?.peer||'');clear();tell('');setError('')
  }
  const switchable=source?.writable&&!source.busy&&!busy
  const session=(s,id)=>box('at-fill',h('strong',null,s?show(s):id?'未列出的会话':'尚未关联'),
    s&&box('at47-note',s.workspace),id&&hint(id))
  const info=platform&&(platform.failed?'扫描异常':!platform.gateways?'已发现插件':!platform.connected?'未连接':
    !sources.length?'等待首条消息':sources.some(s=>s.writable)?'可配置':'仅查看')
  return box('at-home notranslate',h('style',null,style+channelStyle),
    box('at-stack at47-page',
      line(h('h2',null,'消息渠道'),row(h('button',{type:'button',className:'at47-help','aria-expanded':guide,
        onClick:()=>showGuide(!guide)},guide?'收起指南':'接入指南'),btn(busy?'正在读取…':'重新扫描',scan,'border',busy))),
      guide&&h(ChannelGuide),
      h('p',null,'将外部消息接入 DSH 主会话，共用对话历史。选择团队会话后，由负责人接收消息。'),
      error&&h('div',{className:'at-error',role:'alert'},error),
      notice&&h('div',{role:'status',className:'at47-status'},notice),
      data?.incomplete&&box('at-error','部分渠道无法读取。请检查接入插件后重新扫描，期间暂停切换。'),
      data&&!platform&&box('at-box at-stack',h('strong',null,'未发现消息渠道'),hint('请先在 DSH Web 中安装并配置消息插件，再重新扫描。')),
      platform&&h(React.Fragment,null,
        h('div',{className:'at47-picker',role:'group','aria-label':'渠道类型'},...data.channels.map(c=>
          h('button',{key:c.type,type:'button',className:'at47-type',disabled:busy,'aria-pressed':type===c.type,onClick:()=>select(c)},
            h('span',{className:'at47-dot'+(c.connected&&!c.failed?' ok':'')}),c.label))),
        box('at-stack at47-summary',line(h('span',{className:'at47-title'},platform.label,' · ',sources.length,' 个来源'),
          box('at47-note',info)),
          !platform.gateways?hint('已安装对应插件，尚未提供会话接口。请启用兼容的消息网关或适配器后重新扫描。'):
            !platform.connected?hint('请在对应插件中完成账号连接，再重新扫描。'):
            !source&&hint('请从该渠道给机器人发一条消息，再重新扫描以获取来源。'),
          source&&field('消息来源',opts(sources.map(s=>[s.peer,s.label]),peer,v=>{if(!busy){setPeer(v);clear();tell('')}},'消息来源')),
          source&&box('at-stack at47-target',line(h('strong',null,'当前主会话'),
            box('at47-status',source.busy?'处理中':source.session?'已关联':'未关联')),
            session(now,source.session),
            type==='qq'&&source.session&&h(QQInbound,{key:source.peer+source.session,source}),
            !edit&&row(btn(source.session?'切换主会话':'关联主会话',()=>setEdit(true),'border',!switchable),
              source.busy?hint('等待当前工作完成后重新扫描。'):!source.writable&&hint('当前来源未开放切换。')))),
        source&&edit&&box('at-stack at-box',
          line(h('h3',null,'选择主会话'),btn('取消',clear,'',busy)),
          input(query,v=>{setQuery(v);choose(eligible.find(s=>s.id===v.trim())?.id||'')},'搜索标题、工作区或完整会话 ID',160),
          available.length?h('div',{className:'at47-options',role:'group','aria-label':'目标主会话'},...available.map(s=>
            h('button',{key:s.id,className:'at47-item',type:'button',disabled:busy,'aria-pressed':s.id===pick,onClick:()=>choose(s.id)},
              box('at-fill',show(s),hint(s.workspace+' · '+s.id.slice(-8))),s.id===pick&&glyph('check')))):
            hint('没有匹配的空闲主会话。正在执行、已关联或已归档的会话不会列出。'),
          next&&box('at47-target',session(next,next.id)),
          hint('只切换后续消息。原记录和定时任务保留，消息回传沿用对应插件的设置。'),
          source.group&&check('确认群成员可以使用此会话，并看到基于会话历史和资料的回复。',confirm,setConfirm,busy),
          row(btn(source.session?'确认切换':'确认关联',()=>reload({type,peer,previous:source.session,session:pick,confirmGroup:confirm}),
            'primary',!switchable||!next||source.group&&!confirm)))),
      box('at47-note','扫描当前 DSH Web 的接入插件与运行中的网关。添加微信、飞书等插件后可重新扫描，切换会话需要插件提供相应接口。')))
}
