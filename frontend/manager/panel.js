function Panel({open,openWorkspace,enterNative,renderFactorySlot,initialView,routeSession,initialProject,initialTeam,close}) {
  const [data,setData]=useState({profiles:[],models:[],threads:[],peers:[]})
  const [view,setView]=useState(initialView||'agent'),[draft,setDraft]=useState(null),[chat,setChat]=useState(null)
  const [builder,setBuilder]=useState(null)
  const draftTitle=useRef(null)
  useEffect(()=>{
    const title=draftTitle.current
    if(title){
      title.focus({preventScroll:true})
      title.closest('.at-home').scrollTop=0
    }
  },[!!builder&&!!draft])
  const [handoffs,setHandoffs]=useState([])
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[ready,setReady]=useState(false)
  const [text,setText]=useState(''),[image,setImage]=useState(null)
  const [query,setQuery]=useState(''),[confirm,setConfirm]=useState(false)
  const bottom=useRef(null),files=useRef(null),docs=useRef(null)
  const [file,setFile]=useState(null)
  const [note,setNote]=useState(null),[rate,setRate]=useState({})
  const [extra,setExtra]=useState(''),[feedback,setFeedback]=useState(''),[focus,setFocus]=useState('all'),[qqText,setQqText]=useState('')
  const [qqFile,setQqFile]=useState(''),[peer,setPeer]=useState(''),[preview,setPreview]=useState(null)
  const pendingDirect=useRef(null),revision=useRef(0)
  const {profiles,threads,models}=data
  const find=id=>profiles.find(p=>p.id===id)
  const avatar=(a,size=40)=>a.kind==='team'?box('at-avatar group',h(Icon,{size:22})):face({...a,avatar:find(a.id)?.avatar},size)
  const agents=profiles.filter(p=>p.kind==='agent')
  const modelOf=a=>models.find(m=>route(m)===route(a))
  // A bound task can only be inspected or changed through its own DSH
  // session (or its verified source). Do not carry that route into legacy chats.
  const bound=!!routeSession&&chat?.id===initialProject
  const quick=bound&&!chat?.window,archived=bound&&!!chat?.window?.archived
  const detailOf=id=>api('detail',{id,...(routeSession&&id===initialProject?{session:routeSession}:{})})
  const windowParams=()=>bound?{session:routeSession,run:chat.run,windowRevision:chat.window?.windowRevision??chat.window?.revision}:{}
  const reload=async()=>{const list=await api('list');setData(list);setReady(true);return list}
  const action=async fn=>{
    if(busy)return
    revision.current++
    setBusy(true);setError('')
    try{await fn()}catch(e){setError(e.message)}finally{revision.current++;setBusy(false)}
  }
  useEffect(()=>{action(async()=>{
    if(initialTeam){
      setView('team')
      const list=await reload()
      const item=list.profiles.find(a=>a.kind==='team'&&a.id===initialTeam)
      if(!item)throw Error('未找到该团队。')
      edit(item);return
    }
    if(initialProject){
      setView('log')
      const d=await detailOf(initialProject)
      setChat(d)
    }
    await reload()
  })},[])
  useEffect(()=>{
    if(!currentRun(chat?.status)||busy)return
    let closed=false,timer
    const poll=async()=>{
      try{
        const token=revision.current,d=await detailOf(chat.id)
        if(closed||token!==revision.current)return
        setChat(d)
        if(!['running','approval','recovering'].includes(d.status)){await reload();return}
      } catch(e){if(!closed)setError(e.message)}
      if(!closed)timer=setTimeout(poll,1200)
    }
    timer=setTimeout(poll,650)
    return ()=>{closed=true;clearTimeout(timer)}
  },[chat?.id,chat?.status,busy])
  useEffect(()=>{if(chat?.messages?.length)bottom.current?.scrollIntoView({block:'nearest'})},[chat?.messages?.length,chat?.id])
  const reset=()=>{
    setBuilder(null)
    pendingDirect.current=null
    setHandoffs([])
    setNote(null);setExtra('');setFeedback('');setFocus('all');setText('');setImage(null);setFile(null)
    setConfirm(false);setError('');setQuery('');setQqText('');setQqFile('');setPeer('');setPreview(null)
  }
  const back=next=>{reset();setDraft(null);setChat(null);setView(next);action(reload)}
  const edit=p=>{reset();setDraft(p)}
  const build=()=>{
    reset()
    setBuilder({requirement:'',extra:'',questions:[],choices:[],modelKey:models.length===1?route(models[0]):''})
  }
  const previewAgent=(state,profile)=>{setBuilder(state);setDraft(profile);setError('')}
  const reviseAgent=()=>{
    setBuilder({...builder,previous:{state:builder,draft}})
    setDraft(null);setError('')
  }
  const create=kind=>edit(kind==='team'?{kind,name:'',members:[],leader:'',role:''}:{kind:'agent',name:'',role:'',provider:'',model:'',effort:'',enabled:true,channel:'web'})
  const change=patch=>setDraft(d=>({...d,...patch}))
  const newChat=p=>{
    reset()
    setChat({owner:p.id,messages:[],links:[],snapshot:{...p,agents:[p],leader:p.id}})
  }
  const resume=id=>action(async()=>{const d=await detailOf(id);reset();setChat(d)})
  const submitProfile=(op,successors)=>action(async()=>{
    await api(op,{profile:draft,successors})
    changes.dispatchEvent(new Event('profiles'))
    await reload()
    setView(draft.kind);setDraft(null);setBuilder(null);setConfirm(false);setHandoffs([])
  })
  const send=()=>action(async()=>{
    if(!text.trim()||currentRun(chat.status)||chat.snapshot.kind!=='agent')return
    const {id}=await api('start',{owner:chat.owner,thread:chat.id,text,file,image,mode:'work'})
    setText('');setImage(null);setFile(null)
    setChat(await detailOf(id))
    await reload()
  })
  const attach=file=>action(async()=>{
    if(!file)return
    if(!/^image\/(png|jpeg|webp|gif)$/.test(file.type)||file.size>6291456)return setError('请选择 6 MB 以内的 PNG、JPEG、WebP 或 GIF 图片')
    const data=await readAttachment(file)
    setImage({mediaType:file.type,name:file.name,data})
  })
  const alert=error&&h('div',{role:'alert',className:'at-error'},error)
  const uploads=useRef(null)
  const number=(label,v,onChange,placeholder='0 表示不限')=>field(label,h('input',{type:'number',inputMode:'decimal',value:v??'',min:0,placeholder,onChange:e=>onChange(e.target.value)}))
  const section=(title,...body)=>h('details',{className:'at-section'},h('summary',null,title),box('at-stack',...body))
  const saveRate=()=>action(async()=>{await api('price',rate);await reload();setFeedback('计价与预算已更新')})
  const update=(name,p={})=>action(async()=>{
    const body={id:chat.id,run:chat.run,slot:chat.waiting?.slot,round:chat.collab?.round,revision:chat.collab?.revision,...p,...windowParams()}
    if(name==='direct'||bound&&name==='intervene'){
      const key=JSON.stringify([body.id,body.run,body.round,body.agent,body.text])
      if(pendingDirect.current?.key!==key)pendingDirect.current={key,id:newMessageId()}
      body.requestId=pendingDirect.current.id
    }
    try{
      if(archived)throw Error('本任务已归档，请在来源会话中恢复。')
      if(bound&&!quick&&(name==='direct'||name==='intervene')){
        await api('followTask',{...body,thread:chat.id,target:body.agent})
      }else await api(name,body)
    }
    catch(e){
      if(['control','direct','approve','rework','hold','retryNative'].includes(name)){
        try{setChat(await detailOf(chat.id))}catch{/* Preserve the original operation error. */}
      }
      throw e
    }
    if(name==='direct'||bound&&name==='intervene')pendingDirect.current=null
    if(['direct','intervene','approve'].includes(name))setExtra('')
    const d=await detailOf(chat.id);setChat(d)
    if(name==='memo'){setNote(null);setFeedback('项目记忆已保存')}
    if(name==='intervene')setFeedback(bound?'已提交到本任务。':'已记录补充，下个步骤将读取')
    await reload()
  })
  const uploadFile=(f,first=false)=>action(async()=>{
    if(!f)return
    if(f.size>6291456)throw Error('单个上传文件不能超过 6 MB')
    const data=await readAttachment(f)
    if(first){setFile({name:f.name,data});return}
    const result=await api('upload',{id:chat.id,file:{name:f.name,data},...windowParams()})
    setChat(await detailOf(chat.id))
    setFeedback('已上传至 '+result.name)
  })
  const download=path=>action(async()=>{
    const file=await api('download',{id:chat.id,path,...windowParams()})
    const el=document.createElement('a')
    const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(file.data),c=>c.charCodeAt(0))],{type:'application/octet-stream'}))
    el.href=url;el.download=file.name;el.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
  })
  function events(rows){
    return rows?.length?box('at-scroll',rows.map(r=>h('div',{key:r.id,className:'at-item'},line(row(tag(r.action),hint(find(r.actor)?.name||r.actor)),hint(format(r.ts))),r.detail&&hint(r.detail),r.thread&&threads.some(t=>t.id===r.thread)&&!chat&&btn('查看任务',()=>resume(r.thread),'border')))):hint('暂无操作记录')
  }
  function budget(){
    const {usage:u}=data
    const group=(title,values)=>box('at-box',h('h3',null,title),
      !values.length&&hint('模型回报 Token 用量后，这里会开始统计。'),
      values.map(v=>h('div',{className:'at-item',key:v.id||route(v)},
        h('strong',null,v.id?find(v.id)?.name||'已删除档案':v.provider+' / '+v.model),
        line(tag(v.tokens.toLocaleString()+' tokens',true),hint(v.calls+' 次 · '+(v.unpriced?'含未计价请求':'已计价')+' ¥'+Number(v.fee||0).toFixed(5))),
        hint('输入 '+v.input+' · 输出 '+v.output))))
    return box('at-stack',
      h(ProjectReview59,{profiles:data.profiles}),
      box('at-grid',group('按智能体',u.agents),group('按团队',u.owners.filter(v=>find(v.id)?.kind==='team')),group('按模型',u.models)),
      box('at-box at-stack',h('h2',null,'模型计价与累计预算'),
        hint('按每百万 Token 录入人民币单价。未录入时只统计用量。新单价仅影响之后的请求，缓存按输入计。预算在下一次调用前检查，已发出的请求可能超出限额。'),
        opts([['','选择要配置的模型'],...models.map(m=>[route(m),m.providerName+' / '+m.name])],rate.model?route(rate):'',v=>{
          const m=models.find(x=>route(x)===v)
          setRate(m?{model:m.model,provider:m.provider,...u.prices.find(x=>route(x)===v)}:{});setFeedback('')
        },'选择要配置的模型'),
        rate.model&&box('at-split',...[['输入单价','inRate'],['输出单价','outRate'],['累计 Token 上限','budget'],['累计费用上限（元）','costLimit']].map(([label,key])=>number(label,rate[key],v=>setRate({...rate,[key]:v}),key.endsWith('Rate')?'未计价':'0 表示不限'))),
        rate.model&&row(btn('保存计价与预算',saveRate,'primary',busy),hint(feedback))),
      section('操作审计 · 最近 200 条',events(u.events)))
  }
  function grants(a){
    const tokens=(key,label,placeholder,picks)=>box('at-stack',
      field(label,input(Array.isArray(a[key])?a[key].join(', '):a[key]||'',v=>change({[key]:v}),placeholder,3000)),
      box('at-row',...picks.slice(0,48).map(name=>{
        const list=String(a[key]||'').split(/[\s,，]+/).filter(Boolean)
        const on=list.includes(name)
        return btn((on?'✓ ':'＋ ')+name,()=>change({[key]:on?list.filter(x=>x!==name):[...list,name]}),on?'at-green':'border')
      })))
    return box('at-box at-stack',h('h3',null,'工具和技能权限'),
      opts([['none','仅对话和图片'],['read','基础只读工具'],['custom','自定义工具清单'],['inherit','沿用 DSH 工具权限']],a.policy||'read',policy=>change({policy}),'工具权限'),
      check('担任负责人时允许委派成员',a.policy!=='none'&&(a.allowDelegate??(a.policy==='inherit')),allowDelegate=>change({allowDelegate}),a.policy==='none'),
      check('允许作为测试智能体执行已授权验收',a.policy!=='none'&&!!a.acceptance,acceptance=>change({acceptance}),a.policy==='none'),
      a.policy!=='none'&&a.acceptance&&box('at-stack',hint('接单时自动读取验收手册，按确认的范围执行并核对证据。'),
        QaHandbookControl?h(QaHandbookControl,{doc:'handbook',disabled:busy}):btn('下载测试工程师验收手册',()=>action(async()=>{
          const {text}=await api('acceptanceHandbook')
          if(!text)throw Error('缺少 TEST_ENGINEER.md，请修复插件安装。')
          downloadQa('测试工程师验收手册.md',text)
        }),'border',busy)),
      a.acceptance&&a.policy!=='none'&&hint('需在团队主会话选定此成员并确认用例。验收可单独授权本轮测试数据的写入，不能自行切换网址或扩大范围。'),
      hint('团队委派会生成独立任务。托管会话禁用原生 QQ 发送工具，外发文字须在 Web 预览确认。'),
      hint('权限实时生效。只读模式允许读取任务文件、搜索和项目内成员问答。开放终端或继承 DSH 时，工具可能访问任务目录外的文件。'),
      a.policy==='custom'&&tokens('tools','允许的工具','工具名，用逗号分隔',[...new Set(['read','read_image','glob','grep','edit','write','pwsh','bash','web_search','web_fetch','team_send','team_inbox','team_reply','group_send','group_inbox','group_reply',...(data.tools||[]).filter(t=>!t.startsWith('mcp__')&&t!=='skill'&&t!=='run_code')])]),
      a.policy!=='none'&&section('Skills 与 MCP',
        hint('技能与工具分别授权。成员使用自己的技能清单，沿用 DSH 工具权限不会自动开放全部技能。'),
        check('允许 DSH 已启用的全部技能',a.skillMode==='inherit',v=>change({skillMode:v?'inherit':'selected'})),
        a.skillMode!=='inherit'&&tokens('skills','允许的技能','填写 DSH 技能名称，空白表示不允许',data.skills||[]),
        check('允许 DSH 已启用的全部 MCP 工具',a.mcpMode==='inherit',v=>change({mcpMode:v?'inherit':'selected'})),
        a.mcpMode!=='inherit'&&tokens('mcp','允许的 MCP 服务或具体工具','服务名或 mcp__服务名__工具名',(data.tools||[]).filter(x=>x.startsWith('mcp__')))))
  }
  function workflow(){
    const nodes=chat.stages||[]
    const done=nodes.filter(n=>n.state==='done').length
    const pending=chat.status==='approval',running=chat.status==='running'
    return box('at-stack',
      box('at-box at-stack',
        line(h('h3',null,'本轮工作流'),row(tag(chat.origin),tag(done+' / '+nodes.length+' 步'),btn('更新',()=>resume(chat.id),'border',busy))),
        nodes.length>0&&h('progress',{value:done,max:nodes.length,'aria-label':'执行进度'}),
        running&&chat.heartbeat&&hint('最近心跳 · '+format(chat.heartbeat)),
        nodes.map((n,i)=>h('div',{key:n.slot,className:'at-node'},line(row(tag((i+1)+' · '+n.phase),
          h('strong',null,n.claimed===false?'待认领':n.name),hint(n.model)),tag(stepState(n),n.state==='done')),
          n.todo&&hint(n.todo),n.after?.length>0&&hint('依赖 '+n.after.join('、')),n.attempt>1&&hint('尝试 '+n.attempt+' 次'),
          metrics(n)&&hint(metrics(n)),failureOf(n)&&hint(failureOf(n)))),
        !archived&&chat.resumable&&!chat.native?.canRetry&&row(btn('从未完成步骤恢复',()=>update('resume'),'border',busy),hint('请先检查上次失败步骤有无已执行的写入操作。'))),
      section('项目记忆与文件 · '+(chat.files?.length||0),
        field('项目记忆',input(note??chat.memory,setNote,'仅在这个任务中共享',12000,true)),
        row(btn('保存记忆',()=>update('memo',{text:note}),'border',busy||archived||note===null),hint(feedback)),
        hint(chat.cwd),h('input',{type:'file',ref:uploads,hidden:true,onChange:e=>{uploadFile(e.target.files[0]);e.target.value=''}}),
        row(btn('上传到共享目录',()=>uploads.current.click(),'border',busy||archived),hint('单个文件最大 6 MB，不覆盖同名文件。')),
        chat.files?.map(f=>h('div',{key:f.path},line(box('at-fill',f.path,hint(Math.ceil(f.size/1024)+' KB')),btn('下载',()=>download(f.path),'border',busy||f.size>16777216))))),
      section('执行与工具审计',events(chat.audit)),
      !archived&&(pending||running)&&box('at-box at-stack',
        h('h3',null,pending?chat.waiting?.title:'人工介入'),
        hint('补充会在下一个模型步骤加入。若需改变正在执行的操作，请先停止。'),
        input(extra,setExtra,pending?'审批备注或补充要求':'补充本轮要求',3000,true),
        row(btn('补充要求',()=>update('intervene',{text:extra}),'border',busy||!extra.trim()),
          pending&&btn('批准',()=>update('approve',{yes:true,note:extra}),'primary',busy),
          pending&&btn('拒绝',()=>update('approve',{yes:false,note:extra}),'danger',busy),hint(feedback))))
  }
  function editor(){
    const a=draft,team=a.kind==='team',info=modelOf(a),label=team?'团队':'智能体'
    const invalidTimeout=[a.idleTimeout,a.totalTimeout].some(value=>{
      const seconds=Number(value||0)
      return seconds!==0&&(!Number.isInteger(seconds)||seconds<15||seconds>86400)
    })
    const roster=team?a.members:[]
    const testers=team?agents.filter(p=>p.enabled&&p.acceptance&&p.policy!=='none'&&roster.some(m=>m.id===p.id)):[]
    const testing=!!(testers.length||a.provisionTester)&&a.testerEnabled!==false
    const affected=profiles.filter(p=>p.members?.some(m=>m.id===a.id))
    const led=affected.filter(t=>t.leader===a.id)
    const others=confirm?affected.filter(t=>t.leader!==a.id):[]
    const transfers=!team&&(confirm||!a.enabled)?led.map(t=>{
      const options=agents.filter(m=>m.id!==a.id&&m.enabled&&modelOf(m)&&t.members.some(v=>v.id===m.id))
      const pick=handoffs.find(v=>v.team===t.id&&v.revision===t.revision)
      const selected=options.some(m=>m.id===pick?.successor)?pick.successor:''
      return {t,options,selected}
    }):[]
    const incomplete=transfers.some(v=>!v.selected)
    const submit=()=>submitProfile(confirm?'remove':'save',transfers.map(({t,selected})=>({team:t.id,revision:t.revision,successor:selected})))
    const toggle=(p,yes)=>{
      const members=yes?[...roster,{id:p.id,duty:''}]:roster.filter(m=>m.id!==p.id)
      change({members,leader:members.some(m=>m.id===a.leader)?a.leader:(!a.id&&!roster.length?p.id:'')})
    }
    return box(builder?'at-form at54-preview':'at-form',
      line(h('h1',builder?{ref:draftTitle,tabIndex:-1}:null,builder?'预览智能体':(a.id?'编辑':'新建')+label),row(
        builder&&btn('调整需求',reviseAgent,'border',busy),btn('取消',()=>back(view),'border',busy))),
      builder&&draftSteps(2),
      builder&&box('at54-summary at-stack',
        h('strong',null,builder.manual?'手动填写 · 已带入你的要求和回答，请补充名称并核对正文':'草稿 · 可以直接修改，保存后生效'),
        builder.advice&&h('p',null,builder.advice),
        builder.needsImages&&!info?.image&&h('p',{role:'alert'},'这项工作需要看图，请在下方选择支持图片的模型。'),
        agents.some(p=>p.name.toLowerCase()===a.name.trim().toLowerCase())&&h('p',{role:'alert'},'已有同名智能体，请修改名称。'),
        hint('写入、终端、技能和成员委派需要在下方手动授权。')),
      !team&&h(PortraitEditor,{agent:a,change,report:setError}),
      field(label+'名称',input(a.name,name=>change({name}),team?'例如，产品研发组':'例如，视觉分析师')),
      field(team?'团队职责（可选）':'角色与工作要求（可选）',input(a.role,role=>change({role}),'说明擅长的工作、交付要求或需要注意的事项',team?3000:5000,true)),
      builder&&a.role.length>5000&&h('div',{className:'at-error',role:'alert'},'已完整保留输入。保存前请将工作要求缩短 '+(a.role.length-5000)+' 字。'),
      team?box('at-box',line(h('h2',null,'固定成员'),tag(roster.length+' 人')),
        hint('勾选成员，指定一位负责人。更换负责人后沿用原团队会话和聊天记录，下一轮使用新负责人的模型与权限。'),
        agents.map(p=>{
          const member=roster.find(m=>m.id===p.id)
          return h('div',{className:'at-item',key:p.id},
            line(check(p.name,member,yes=>toggle(p,yes),!p.enabled&&!member),tag(p.enabled?p.model:'已停用'),member&&h('label',null,h('input',{type:'radio',name:'lead',disabled:!p.enabled||!modelOf(p),checked:a.leader===p.id,onChange:()=>change({leader:p.id})}),'负责人')),
            member&&input(member.duty,duty=>change({members:roster.map(m=>m.id===p.id?{...m,duty}:m)}),'团队内分工（可选）',500))
        }),!agents.length&&hint('请先创建智能体。')):h(React.Fragment,null,
          field('绑定 DSH 模型',opts([['','请选择模型'],...models.map(m=>[route(m),m.providerName+' / '+m.name+(m.image?' · 支持图片':'')])],info?route(info):'',v=>{
            const m=models.find(x=>route(x)===v)
            change({provider:m?.provider||'',model:m?.model||'',vision:!!m?.image && a.vision,effort:''})
          },'绑定模型')),
          a.model&&!info&&hint('原模型 '+a.model+' 不可用，请在 DSH 设置中检查提供商。'),
          info&&row(tag(info.model),tag(info.image?'可接收图片':'未声明图片能力',info.image)),
          info?.efforts.length>0&&field('推理强度',opts([['','模型默认'],...info.efforts.map(e=>[e.id,e.name])],a.effort,v=>change({effort:v}),'推理强度')),
          check('优先交给这位成员识别团队图片',a.vision,v=>change({vision:v}),!info?.image),
          check('启用智能体',a.enabled,enabled=>{setHandoffs([]);change({enabled})},confirm),
          led.length>0&&a.enabled&&!confirm&&hint('停用或删除时，需为每个负责的团队指定接任者。'),
          affected.length>0&&hint('所在团队：'+affected.map(p=>p.name).join('、'))),
      team?box('at-stack',
        box('at-box',h('h2',null,'内置角色'),
          check('需求审查智能体',a.reviewEnabled===true,reviewEnabled=>change({reviewEnabled})),
          hint('负责人派单或提交总计划后自动送审。审查独立使用负责人模型，只向你提示风险，不会暂停执行或自行改计划。'),
          check('测试智能体',testing,on=>change({testerEnabled:on,provisionTester:on&&!testers.length})),
          hint(testers.length?(testing?'使用团队成员 · ':'已暂停本团队验收 · ')+testers.map(p=>p.name).join('、'):
            testing?'保存后加入专职测试工程师，初始模型沿用负责人。':'开启后自动配备测试工程师，无需手动创建。'),
          hint('在团队会话的「测试与验收」中按工作区设置浏览器和数据权限。关闭测试角色保留成员与历史报告。')),
        check('自动多步计划',a.autoPlan!==false,autoPlan=>change({autoPlan})),
        a.autoPlan!==false&&field('计划委派方式',opts([['direct','直接委派'],['confirm','委派前确认']],a.dispatchMode||'direct',
          dispatchMode=>change({dispatchMode}),'计划委派方式')),
        hint('团队会话默认沿用这里的设置，可在任务进度单独切换。普通分工照常直接委派。'),
        check('分工执行前和最终交付前由我审批',a.approval,approval=>change({approval})),
        a.approval&&hint('团队审批始终生效，直接委派也需要审批。')):grants(a),
      section(team?'团队长期记忆':'个人长期记忆',input(a.memory,memory=>change({memory}),team?'该团队所有新任务可用，适合存放团队规范':'个人独立对话共用，不自动带入团队',12000,true)),
      section('预算、超时与重试',box('at-split',
        number('累计 Token 上限',a.budget,budget=>change({budget})),
        number('累计费用上限（元）',a.costLimit,costLimit=>change({costLimit})),
        !team&&number('每次分工联网次数',a.groupSearchLimit??8,groupSearchLimit=>change({groupSearchLimit})),
        !team&&number('每次分工工具 Token 阈值',a.groupTokenLimit,groupTokenLimit=>change({groupTokenLimit})),
        number('单步超时（秒）',a.timeout??900,timeout=>change({timeout}),'最短 15 秒'),
        number('暂时性错误重试次数',a.retries??1,retries=>change({retries}),'0 至 3 次'),
        number('无进展超时（秒）',a.idleTimeout??0,idleTimeout=>change({idleTimeout})),
        number('分工总时限（秒）',a.totalTimeout??0,totalTimeout=>change({totalTimeout}))),
        hint('团队分工的无进展超时和总时限可填 15 至 86400 秒。0 表示此处不设置，团队与成员都设置时取较小值。'),
        hint('模型输出、工具完成等实际进展会重置无进展计时。总时限从开始执行算起，包含等待审批和续跑。默认单步 900 秒且未设总时限时，近期有进展可自动延长两次，每次 15 分钟。设置总时限后自动延长最多到总时限。也可在告警中手动加时。'),
        hint('成员任务断流或超时时，确认没有写入、外发或未完成工具后可在原会话续跑。次数取团队和成员设置中的较小值，填 0 关闭。'),
        !team&&hint('团队群中，搜索和网页读取各计一次。达到 Token 阈值后，停止调用工具，仍可回复。填 0 可关闭对应限制。'),
        hint('团队和成员同时设置时取较小值。费用上限需先在用量页填写模型单价。')),
      a.id&&hint('已有任务保留原模型和分工。工具权限、长期记忆和预算在后续调用时更新。'),
      team&&roster.length>0&&!find(a.leader)?.enabled&&hint('请明确选择一名已启用的成员担任负责人。'),
      others.length>0&&hint('删除前请先从以下团队移出该成员：'+others.map(t=>t.name).join('、')),
      transfers.length>0&&box('at-box at-stack',h('h3',null,'指定接任者'),
        hint((confirm?'删除时将从下列团队移除原负责人。':'停用后原负责人保留为停用成员。')+'交接与本次操作同时生效，原会话保留。'),
        ...transfers.map(({t,options,selected})=>h('div',{className:'at-stack',key:t.id},
          field(t.name+' · 新负责人',opts([['','请选择接任者'],...options.map(m=>[m.id,m.name+' · '+m.model])],selected,
            successor=>setHandoffs(prev=>[...prev.filter(v=>v.team!==t.id),{team:t.id,revision:t.revision,successor}]),t.name+' 的接任者')),
          !options.length&&hint('暂无可接任成员。请先在「我的团队」添加其他已启用且模型可用的成员。')))),
      alert,
      !confirm&&invalidTimeout&&h('div',{className:'at-error',role:'alert'},'请在「预算、超时与重试」中将无进展超时和分工总时限设为 0 或 15 至 86400 的整数。'),
      confirm?box('at-box',h('p',null,'确认删除“'+a.name+'”？历史任务保留为只读记录。'),row(btn('返回',()=>{setConfirm(false);setHandoffs([])},'border',busy),btn('确认删除',submit,'danger',busy||incomplete||!!others.length))):
      line(a.id?btn('删除'+label,()=>{setConfirm(true);setHandoffs([])},'danger',busy):hint('模型凭证由 DSH 管理'),btn('保存'+label,submit,'primary',busy||incomplete||invalidTimeout||!a.name.trim()||!!builder&&a.role.length>5000||(team?!find(a.leader)?.enabled:(!info&&a.enabled)))))
  }
  function logs(list) {
    return list.map(t=>h('button',{className:'at-log',key:t.id,onClick:()=>resume(t.id),disabled:busy},
      box('at-fill',box('at-truncate',t.title),hint((find(t.owner)?.name||'已删除的档案')+' · '+format(t.updated))),
      tag(states[t.status],t.status==='done'),' ›'))
  }
  function conversation(toolsOnly=false) {
    const s=chat.snapshot,group=s.kind==='team',profile=find(chat.owner),running=chat.status==='running'
    const targets=(data.peers||[]).filter(p=>p.owner===chat.owner&&p.reachable&&(chat.origin!=='QQ'||p.thread===chat.id))
    const destination=chat.origin==='QQ'?(targets[0]?.peer||''):peer
    const hist=threads.filter(t=>t.owner===s.id)
    const total=chat.messages.reduce((n,m)=>n+(m.tokens || 0),0)
    const members=s.agents.map(a=>h('div',{key:a.id,className:'at-item'},
      line(row(avatar(a),box('at-fill',h('h3',null,a.name),hint(a.provider+' / '+a.model)),
        group&&s.leader===a.id&&tag('负责人',true),a.duty&&tag(a.duty)),
        chat.links.some(l=>l.agent===a.id)&&btn('打开 DSH 会话 ↗',()=>open(chat.links.find(l=>l.agent===a.id).session),'border'))))
    const variants=chat.messages.filter(m=>m.kind!=='receipt'&&m.kind!=='step')
    const phase=chat.messages.filter(m=>m.kind==='step').at(-1)
    const tools=box('at-stack',
      chat.id&&workflow(),
      profile&&targets.length>0&&chat.id&&section('发送到 QQ',
        hint('每次只发送一段文字或一个已交付文件，确认有效期两分钟。'),
        opts([['','选择唯一收件会话'],...targets.map(p=>[p.peer,p.alias])],destination,v=>{setPeer(v);setPreview(null);setFeedback('')},'QQ 收件人'),
        chat.status==='done'&&chat.files?.length>0&&opts([['','发送文字'],...chat.files.filter(f=>f.size<=16777216).map(f=>[f.path,'文件 · '+f.path])],qqFile,v=>{setQqFile(v);setPreview(null);setFeedback('')},'发送内容'),
        !qqFile&&input(qqText,v=>{setQqText(v);setPreview(null);setFeedback('')},'输入要发送到 QQ 的文字',1700,true),
        preview?box('at-item at-stack',h('strong',null,preview.from+' → '+preview.label),
          preview.group&&hint('这是群聊，所有群成员可见。'),
          h('div',{style:{whiteSpace:'pre-wrap'}},preview.text),
          row(btn('取消',()=>setPreview(null),'border',busy),btn('确认发送',()=>action(async()=>{
            setPreview(null);setFeedback('')
            await api('sendqq',{ticket:preview.ticket})
            setQqText('');setQqFile('');setFeedback('已提交给 QQ · '+preview.label)
          }),'primary',busy))):
          btn('预览发送内容',()=>action(async()=>{
            setFeedback('');setPreview(await api('previewqq',{id:profile.id,thread:chat.id,peer:destination,text:qqText,path:qqFile}))
          }),'border',busy||!destination||(!qqFile&&!qqText.trim())),
        hint(feedback)))
    if(toolsOnly)return tools
    return box('',
      line(btn('‹ 返回',()=>back(view),'border',busy),!group&&profile&&chat.id&&btn('＋ 新对话',()=>newChat(profile),'border',busy)),
      box('at-item',line(row(avatar(s),box('at-fill',h('h2',null,s.name),hint(group?s.agents.length+' 名成员 · '+s.agents.find(a=>a.id===s.leader)?.name+' 负责':s.agents[0].model))),chat.status&&tag(states[chat.status],chat.status==='done')),
        h('details',{style:{marginTop:12}},h('summary',{style:{cursor:'pointer',fontSize:13}},group?'成员与原始会话':'模型与原始会话'),members,
          chat.cwd&&hint('任务目录 · '+chat.cwd),total>0&&hint('已记录的模型用量 · '+total.toLocaleString()+' tokens'))),
      tools,
      chat.id?box('at-transcript',variants.map(m=>message(m,s.agents,group?s.leader:null)),running&&box('at-wait',line(phase?phase.name+' · '+phase.phase+'…':'正在启动…',btn('停止',()=>action(()=>api('stop',{id:chat.id})),'border',busy)),hint('如需审批或查看工具进度，请展开上方的原始会话。')),
      h('div',{ref:bottom})):box('at-transcript',hint(group?'发送任务后，团队将按此名单协作。也可以只向指定成员提问。':'开始独立对话，消息不会自动分享给所在团队。')),
      alert,
      chat.origin==='QQ'?hint('QQ 历史仅供查阅。请在 QQ 继续，或新建 Web 对话。'):
      group?hint('此处保留团队历史记录。请在 DSH 会话中选择团队继续协作。'):
      profile?['running','approval','recovering'].includes(chat.status)?null:box('at-compose',
        h('textarea',{rows:3,placeholder:'输入消息…',value:text,maxLength:16000,onChange:e=>setText(e.target.value),onKeyDown:e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}),
        image&&row(tag(image.name),btn('移除图片',()=>setImage(null))),
        file&&row(tag(file.name),btn('移除文件',()=>setFile(null))),
        h('input',{type:'file',hidden:true,ref:docs,onChange:e=>{uploadFile(e.target.files[0],true);e.target.value=''}}),
        line(row(
          h('input',{type:'file',accept:'image/png,image/jpeg,image/webp,image/gif',hidden:true,ref:files,onChange:e=>{attach(e.target.files[0]);e.target.value=''}}),
          btn('＋ 图片',()=>files.current?.click(),'border',busy||running),btn('＋ 文件',()=>docs.current?.click(),'border',busy||running)),
          btn(running?'运行中':'发送 ↑',send,'primary',busy||running||!text.trim()))):
        hint('档案已删除，历史记录只供查看。'),
      !chat.id&&hist.length>0&&box('at-transcript',h('h3',null,'继续上次的工作'),logs(hist.slice(0,8))))
  }
  function message(m,people,leader,onMention){
    if(m.kind==='notice')return h('div',{key:m.seq,className:'at-center'},m.text)
    if(m.kind!=='reply'&&m.kind!=='user')return h('div',{key:m.seq,className:'at-center'},m.phase||m.name,' · ',m.text)
    const mine=m.kind==='user'
    const member=people.find(a=>m.agentId?a.id===m.agentId:a.name===m.name)
    const sender={name:m.name||'未知成员',id:member?.id}
    const canMention=member?.enabled!==false&&member&&onMention
    return h('div',{key:m.seq,className:'at-message'+(mine?' mine':'')},
      mine?h(SelfAvatar,{size:40}):canMention?
        h('button',{type:'button',className:'at-choose',title:'@'+member.name,onClick:()=>onMention(member)},avatar(sender)):avatar(sender),
      box('at-body',row(!mine&&h('strong',null,sender.name),
        !mine&&(m.isLeader??(!!leader&&member?.id===leader))&&tag('负责人',true),
        !mine&&m.phase&&!['负责人','成员回复','直接对话'].includes(m.phase)&&tag(m.phase),
        !mine&&m.model&&hint(m.model),hint(format(m.time))),
        box('at-bubble',mine&&m.to&&h('b',null,'@'+m.to+' '),m.attachment&&hint('图片 · '+m.attachment),m.file&&hint('文件 · shared/'+m.file),m.text)))
  }
  function library() {
    const team=view==='team',history=view==='log'
    const filtered=profiles.filter(a=>a.kind===view)
    const list=(history?threads:filtered).filter(p=>[p.name,p.title,p.role,find(p.owner)?.name].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    const add=()=>team&&!agents.length?create('agent'):create(view)
    const addText=team&&agents.length?'＋ 新建团队':'＋ 新建智能体'
    return box('',
      box('at-row at-between at-library-head',box('at-fill',h('h1',null,'智能体与团队'),hint('使用 DSH 中的模型，单独对话或交给固定团队。')),
        btn('加载检查',()=>window.open('/plugins/dsh-agent-teams-local/diagnostics','_blank','noopener'),'border'),
        btn('刷新',()=>action(reload),'border',busy),
        view==='agent'&&btn('AI 创建智能体',build,'at-green',busy||!ready),
        view==='agent'&&btn('测试工程师模板',()=>edit({kind:'agent',name:'测试工程师',provider:'',model:'',effort:'',enabled:true,
          policy:'read',channel:'web',allowDelegate:false,acceptance:true,
          role:'根据已批准的测试用例执行浏览器与接口验收。核对测试范围，给出步骤证据、覆盖缺口和待修复项，遇到环境或授权问题先报告。'}),'border',busy||!ready),
        ['agent','team'].includes(view)&&btn(addText,add,'primary',busy||!ready)),
      box('at-nav',box('at-nav-tabs',...Object.entries(modes).map(([key,name])=>btn(name+(key==='usage'?'':' '+(key==='log'?threads.length:profiles.filter(a=>a.kind===key).length)),()=>back(key),view===key?'on':'',busy))),
        h(SelfAvatar,{place:'home',size:34})),
      alert,
      !ready?hint('正在读取 DSH 模型和本地档案…'):view==='usage'?budget():h(React.Fragment,null,
        team&&enterNative&&h(WorkspaceManager,{profiles,renderFactorySlot,open,createTeam:add}),
        team&&enterNative&&h('h2',{className:'at10-head'},'固定团队'),
        history&&box('at-item',row(...[['all','全部'],['running','运行中'],['approval','待审批'],['blocked','待处理'],['done','已完成']].map(([key,name])=>btn(name,()=>setFocus(key),key===focus?'primary':'border')))),
        (history?threads:filtered).length>4&&h('div',{style:{marginBottom:16}},input(query,setQuery,history?'搜索任务或智能体':'搜索名称或职责',120)),
        !list.length?box('at-empty',box('at-avatar',h(Icon,{size:30})),h('h2',null,query?'没有匹配项':history?'还没有任务记录':team?'组建固定团队':'创建第一位智能体'),
          h('p',null,query?'试试其他关键词。':history?'单聊和团队任务将在这里保存。':team?'选择已有智能体和负责人。保存后，下一次只需输入任务。':'为它选择擅长的工作和模型。保存后可立即对话，也能加入多个团队。'),
          !query&&!history&&btn(addText,add,'primary',busy)):history?logs(list.filter(t=>focus==='all'||t.status===focus)):
        box('at-grid',list.map(p=>{
          const members=team?p.members.map(m=>find(m.id)):[p]
          const unavailable=members.find(a=>!a?.enabled || !modelOf(a))
          const owned=threads.filter(t=>t.owner===p.id)
          const recent=owned[0]
          const resumeTask=t=>btn(t.status==='approval'?'待审批 ›':currentRun(t.status)?'查看进度 ›':
            ['blocked','interrupted'].includes(t.status)?'继续处理 ›':'继续上次 ›',()=>resume(t.id),'',busy)
          return h('article',{className:'at-card',key:p.id},
            line(row(avatar(p),box('at-fill',h('h2',null,p.name),hint(team?p.members.length+' 人 · '+find(p.leader)?.name+' 负责':modelOf(p)?.providerName || p.provider))),btn('编辑',()=>edit(p),'border',busy)),
            row(team?members.map(a=>h('span',{key:a.id,className:'at-tag'},a.name)):tag(p.model),!team&&modelOf(p)?.image&&tag('支持图片',true)),
            box('at-desc',p.role|| (team?'已保存成员与分工':'独立智能体')),
            unavailable&&hint(unavailable.name+(!unavailable.enabled?' 已停用':' 的模型不可用')),
            box('at-row at-between at26-enter',
              btn(team?'进入团队':'独立对话',()=>team?action(()=>enterNative(p.id)):newChat(p),'primary',busy||(!team&&!!unavailable)),
              !team&&recent&&resumeTask(recent)))
        }))))
  }
  return h('div',{className:'at-home notranslate',lang:'zh-CN',translate:'no'},h('style',null,style),box('at-wrap',close&&btn('‹ 原会话',close,'border'),
    draft?editor():builder?h(AgentBuilder,{models,value:builder,update:setBuilder,preview:previewAgent,cancel:()=>back(view)}):chat?conversation():library()))
}
