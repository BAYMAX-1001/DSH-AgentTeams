function qaSiteIssue89(value,casesOnly){
  if(!value.trim())return casesOnly?'':'请填写测试首页，或从候选地址中选择。'
  try{
    const u=new URL(value)
    if(!u.username&&!u.password&&!u.search&&!u.hash&&/^\/[a-zA-Z0-9_/-]*$/.test(u.pathname)&&
      (u.protocol==='https:'||u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)))return ''
  }catch{}
  return '请使用本机或 HTTPS 测试地址，路径仅含字母、数字、斜杠、下划线或短横线，不带凭据、参数或片段。'
}

function QaProject({sid,data,id}){
  const [v,set]=useState(null),[url,site]=useState(''),[error,warn]=useState(''),[busy,lock]=useState(false)
  const [visible,show]=useState(!data.qaDiscovery.requested),[reviewDocuments,reviewDocs]=useState(true),[reviewCases,reviewSuite]=useState(true)
  const [manual,step]=useState(false),[questions,scope]=useState([]),[query,search]=useState(''),[filter,group]=useState('')
  const [materials,pick]=useState(new Map()),[services,start]=useState([]),[goal,write]=useState('')
  const [uploads,attach]=useState([]),[brief,design]=useState(''),[authoring,author]=useState(false),[requestDesign,request]=useState(false)
  const [repairRun,repair]=useState('')
  const [section,expand]=useState('')
  const casesOnly=v?.intent==='cases'
  const [count,more]=useState(40),[edit,editor]=useState(null),[changed,mark]=useState(false),[find,locate]=useState('')
  const dialog=useRef(null),content=useRef(null),uploadDesign=useRef(null),uploadTests=useRef(null)
  const call=(op,params)=>api('browserCheck',{...scope72(sid,data),id,op,...params})
  const words=value=>{
    const parts=value.toLowerCase().match(/[\p{Script=Han}]{2,}|[a-z][a-z0-9]{2,}/gu)||[]
    return [...new Set(parts.flatMap(s=>/^[a-z]/.test(s)?s:Array.from(s.slice(1),(_,i)=>s.slice(i,i+2)))
      .filter(s=>!['验收','测试','设计','文档','用例','项目','功能','需求','一下','问题','处理','修复','检查'].includes(s)))].slice(0,64)
  }
  const suggest=(info,ids,requirement)=>{
    const selected=new Map(),seen=new Set()
    const terms=words([requirement,...info.questions.filter(x=>ids.includes(x.id)).map(x=>x.title)].join(' '))
    for(const row of info.options){
      const related=row.question&&ids.includes(row.question)
      if(row.question&&!related)continue
      const relevant=terms.some(t=>row.name.toLowerCase().includes(t))
      const repo=row.group==='代码仓库'||/^(前端|后端|全栈|测试用例)仓 · /.test(row.group)
      if(!row.pinned&&!related&&(!repo||!row.suggested||info.questions.length>1&&!relevant))continue
      const key=row.group+'/'+row.name
      if(row.ordinal&&seen.has(key)&&!row.pinned)continue
      seen.add(key);selected.set(row.id,row.test?'tests':'design')
    }
    return selected
  }
  useEffect(()=>{
    let dead=false
    if(!data.qaDiscovery.requested){show(true);set(null);warn('')}
    call('discovery').then(next=>{
      if(dead)return
      const ids=next.recommended?[next.recommended]:[]
      const target=next.sites[0]?.url||''
      set(next);site(target);scope(ids);pick(suggest(next,ids,next.requirement))
      expand(!next.repo?'repo':qaSiteIssue89(target,next.intent==='cases')?'site':!ids.length&&!next.requirement?.trim()?'scope':'')
      write(next.requirement||'')
      reviewDocs(next.settings?.reviewDocuments!==false)
      reviewSuite(next.settings?.reviewCases!==false)
      if(next.design?.busy)author(true)
      if(next.design?.text)design(next.design.text)
    }).catch(e=>{if(!dead)warn(e.message)})
    const open=e=>{if(e.detail===sid)show(true)}
    const stale=e=>{if(e.detail?.workspaceId===data.workspaceId)mark(true)}
    changes.addEventListener('qa-open',open)
    changes.addEventListener('repository56',stale)
    changes.addEventListener('resources68',stale)
    return ()=>{dead=true;changes.removeEventListener('qa-open',open);changes.removeEventListener('repository56',stale);changes.removeEventListener('resources68',stale)}
  },[id,data.qaDiscovery.requested])
  useEffect(()=>{
    const el=dialog.current
    if(visible&&!el.open)el.showModal()
    else if(!visible&&el.open)el.close()
    return ()=>{if(el.open)el.close()}
  },[visible])
  useEffect(()=>{if(content.current)content.current.scrollTop=0},[manual,!!edit])
  useEffect(()=>{
    if(!visible||!section||manual||edit)return
    const part=content.current?.querySelector('[data-qa-section="'+section+'"]')
    if(part){
      part.scrollIntoView({block:'nearest'})
      part.querySelector('textarea,input[type=url],summary')?.focus({preventScroll:true})
    }
  },[visible,section,manual,!!edit])
  useEffect(()=>{
    if(!authoring)return
    let dead=false,timer
    const poll=async()=>{
      try{
        const result=await call('designState')
        if(dead)return
        if(result.busy){timer=setTimeout(poll,950);return}
        author(false)
        if(result.text)design(result.text)
        else warn(result.error||'没有取得设计文档，请重试')
      }catch(e){if(!dead){author(false);warn(e.message)}}
    }
    poll()
    return ()=>{dead=true;clearTimeout(timer)}
  },[authoring,id])
  const selection=Array.from(materials.keys()),disabled=busy||authoring
  const upload=async(kind,files)=>{
    if(!files.length)return
    warn('');lock(true)
    try{
      if(uploads.filter(x=>x.kind===kind).length+files.length>12)throw Error('每类最多上传 12 份')
      const added=[]
      for(const f of files){
        if(!f.size||f.size>2097152||!documentFormats.split(',').some(ext=>f.name.toLowerCase().endsWith(ext)))throw Error(f.name+' 格式不支持、为空或超过 2 MB')
        added.push({kind,name:f.name,data:await readAttachment(f)})
      }
      attach([...uploads,...added])
    }catch(e){warn(e.message)}
    finally{lock(false)}
  }
  const customMaterials=()=>{
    const recommended=suggest(v,questions,goal)
    return materials.size!==recommended.size||selection.some(id=>materials.get(id)!==recommended.get(id))
  }
  const modified=()=>v&&(brief||uploads.length||goal!==(v.requirement||'')||url!==(v.sites[0]?.url||'')||
    questions.join('\n')!==(v.recommended||'')||services.length||requestDesign||repairRun||
    reviewDocuments!==(v.settings?.reviewDocuments!==false)||reviewCases!==(v.settings?.reviewCases!==false)||customMaterials())
  const submit=async(op,entry)=>{
    if(busy)return
    if(op==='refreshProject'&&modified()&&!window.confirm('重新识别会重置本次的选择、上传和草稿，继续吗？'))return
    if(op==='chooseProject'&&services.length&&!window.confirm('仅对可信项目操作。DSH 将用本机账户运行以下仓库代码，代码可读写文件和访问网络。确认启动？\n\n'+v.services.filter(s=>services.includes(s.id)).map(s=>s.cwd+'\n'+s.command).join('\n\n')))return
    if(op==='reuse'&&!window.confirm((entry?'仅复测未通过模块及必要步骤。':'复跑上次批准的全部用例。')+'本次新填的范围和资料不会用于复跑。\n'+v.prior.url))return
    lock(true);warn('')
    try{
      const base={url,requirement:goal,questions,materials:selection,testIds:selection.filter(id=>materials.get(id)==='tests'),uploads,confirmed:true}
      if(op==='materialText'){
        const doc=await call(op,{url,materials:[entry.id],confirmed:true})
        editor({id:entry.id,name:entry.name,text:doc.text})
        return
      }
      if(op==='designDraft'){
        if(brief&&!window.confirm('重新生成将替换当前设计草稿，继续吗？'))return
        await call(op,base);author(true);return
      }
      if(op==='reuse')await call('chooseProject',{reuse:true,confirmed:true,hash:v.prior.hash,retryId:entry?.id})
      else await call(op,op==='chooseProject'?{...base,services,brief,repairRun,trusted:!!services.length,reviewDocuments,requestDesign,reviewCases,authorizeExecution:!casesOnly&&!reviewCases}:{})
      refresh(sid,true)
    }catch(e){
      warn(e.message)
      if(/首页|服务|端口|地址/.test(e.message)){step(false);expand('site')}
      else if(/跨会话.*人工审核/.test(e.message)){step(false);reviewSuite(true)}
    }
    finally{lock(false)}
  }
  const update=(id,kind)=>{
    const next=new Map(materials)
    if(kind)next.set(id,kind);else next.delete(id)
    pick(next)
  }
  const saveEdit=async()=>{
    const file=new File([edit.text],edit.name.split(/[\\/]/).at(-1).replace(/\.[^./]*$/,'').slice(0,140)+'-修订.md',{type:'text/markdown'})
    const kind=materials.get(edit.id)||'design'
    if(!file.size||file.size>2097152||uploads.filter(x=>x.kind===kind).length>=12){warn('请核对修订稿长度和上传份数');return}
    attach([...uploads,{kind,name:file.name,data:await readAttachment(file)}])
    update(edit.id);editor(null)
  }
  const chooseIssue=(id,on)=>{
    const list=on?[...questions,id]:questions.filter(q=>q!==id)
    if((brief||customMaterials()||uploads.length)&&!window.confirm('更换关联问题后会重新推荐资料并清除设计草稿，保留本次上传。继续吗？'))return
    scope(list);pick(suggest(v,list,goal));design('')
  }
  const flip=(label,value,fn)=>h('label',null,label,h('input',{type:'checkbox',role:'switch',checked:value,disabled,onChange:e=>fn(e.target.checked)}))
  const fileButton=(kind,ref,label)=>h(React.Fragment,null,
    h('input',{hidden:true,ref,type:'file',multiple:true,accept:documentFormats,'aria-label':label,onChange:e=>{upload(kind,Array.from(e.target.files));e.target.value=''}}),
    btn('＋ '+label,()=>ref.current.click(),'at9-action',disabled))
  const all=v?.options||[],d=v?.summary
  const match=(s,key)=>s.toLowerCase().includes(key.trim().toLowerCase())
  const candidate=manual?all.filter(x=>(!filter||(filter==='selected'?materials.has(x.id):x.group===filter))&&match(x.name+' '+x.group,query)):[]
  const keys=words(goal)
  const topics=(v?.questions||[]).filter(q=>match(q.title,find))
    .map(q=>({...q,score:keys.filter(k=>q.title.toLowerCase().includes(k)).length}))
    .sort((a,b)=>b.score-a.score||Number(b.id===v.recommended)-Number(a.id===v.recommended))
  const matching=topics[0]?.score>=2&&topics[0].score>(topics[1]?.score||0)+1?topics[0].id:''
  const tests=selection.filter(k=>materials.get(k)==='tests').length+uploads.filter(x=>x.kind==='tests').length
  const docs=materials.size+uploads.length-tests
  const summary='设计资料 '+docs+' 份 · 原用例 '+tests+' 份'+(brief?' · 已附设计稿':'')
  const siteIssue=qaSiteIssue89(url,casesOnly)
  const ambiguous=!questions.length&&!goal.trim()
  const canContinue=v?.repo&&!siteIssue&&!ambiguous&&!changed
  const reason=v?.sites.find(s=>s.url===url)?.reason
  const linked=(v?.questions||[]).filter(x=>questions.includes(x.id)).map(x=>x.title).join('、')
  const selected=all.filter(x=>materials.has(x.id)).map(x=>x.group+' · '+x.name+(x.ordinal?' · 第 '+x.ordinal+' 版':''))
    .concat(uploads.map(x=>'本次上传 · '+x.name))
  const autoDesign=!reviewDocuments&&!brief&&(requestDesign||!docs)
  const advanced=section==='all'
  const showPart=key=>advanced||section===key
  const row=(key,label,title,hint,issue)=>h('div',{className:'at89-row','data-missing':!!issue},
    h('b',null,label),box('at89-value',issue||title,!issue&&hint&&box('at9-subtle',hint)),
    h('button',{type:'button',className:'at9-link','data-qa-fix':key,'aria-label':(section===key?'收起':issue?'补充':'调整')+label,
      'aria-expanded':showPart(key),disabled,onClick:()=>expand(section===key?'':key)},section===key?'收起':issue?'补充':'调整'))
  const detail=(key,...children)=>h('div',{className:'at75-section at89-detail','data-qa-section':key,hidden:!showPart(key)},...children)
  const review=()=>{warn('');step(true)}
  const route=reviewCases?(casesOnly?'审核后交付用例':'审核用例后执行'):casesOnly?'生成后自动交付':'本次授权后自动执行'
  const target=casesOnly?'仅生成用例，不启动服务或浏览器':(v?.mode==='paired'?'已配对 Chrome':'隔离浏览器')+' · '+
    (v?.access==='read'?'仅读取':'仅操作本轮创建的数据，结束时清理')+(services.length?' · 将启动 '+services.length+' 项服务':'')
  const scopeView=v&&!manual&&h('section',{className:'at75-section','aria-label':'验收启动摘要'},
    v.quickReason?h('div',{className:'at75-guide','data-qa-quick-reason':'',role:'status'},v.quickReason):
      v.intent==='rerun'&&!v.prior&&box('at75-guide','当前没有可复用的授权，请核对范围后重新生成用例。'),
    row('scope','验收范围',goal||linked,goal&&linked&&linked!==goal?'关联问题 · '+linked:'',ambiguous?'请填写需求或选择关联问题。':''),
    detail('scope',
      box('at9-row',h('b',{className:'at9-fill'},'这次要验收什么？'),v.ask&&btn('带入最近一条需求',()=>write(v.ask),'at9-link',disabled)),
      h('textarea',{className:'at75-control','aria-label':'验收需求',rows:2,value:goal,disabled,placeholder:'例如  验收订单导出，重点核对跨页、筛选条件和数据总量',maxLength:1200,onChange:e=>write(e.target.value)}),
      showPart('scope')&&v.questions.length>0&&box('at9-row',h('b',{className:'at9-fill'},'关联主会话问题 · 已选 '+questions.length+' 项'),
        span('at9-subtle',v.recommended?'已推荐，可改选或多选':'未能唯一定位，请选择或填写本次范围')),
      showPart('scope')&&v.questions.length>5&&h('input',{type:'search',value:find,'aria-label':'搜索关联问题',placeholder:'搜索本会话的问题',onChange:e=>locate(e.target.value)}),
      showPart('scope')&&v.questions.length>0&&box('at75-list',...topics.slice(0,count).map(q=>h('label',{className:'at75-option',key:q.id},
        h('input',{type:'checkbox',disabled,checked:questions.includes(q.id),onChange:e=>chooseIssue(q.id,e.target.checked)}),
        box('at9-fill',q.title,box('at9-subtle',q.id===matching?'与需求匹配 · ':q.id===v.recommended?'推荐 · ':'',q.time?new Date(q.time).toLocaleString()+' · ':'',q.count+' 条关联消息')))),
        topics.length>count&&btn('查看更多问题',()=>more(count+40),'at9-link'),!topics.length&&box('at75-option','没有匹配的问题'))),
    row('site','测试首页',url||'无需提供',[reason,target].filter(Boolean).join(' · '),siteIssue),
    detail('site',
      box('at9-row',h('b',{className:'at9-fill'},casesOnly?'测试首页（可选）':'测试首页'),d&&span('at9-subtle',d.sources+' 份源码 · '+d.changed+' 个变更文件')),
      h('input',{'aria-label':'测试首页','aria-invalid':!!siteIssue,type:'url',value:url,disabled,placeholder:'本机地址或 HTTPS',maxLength:500,onChange:e=>{site(e.target.value);start([])}}),
      v.sites.length>0&&box('at74-offers',...v.sites.map(s=>h('button',{type:'button',key:s.url,'aria-pressed':url===s.url,disabled,
        onClick:()=>{site(s.url);start([])}},s.reason+(s.url===url?'':' · '+s.url)))),
      !casesOnly&&v.settings.allowServices!==false&&v.services.length>0&&h('details',{open:v.services.some(s=>s.canStart&&s.url===url)||undefined},
        h('summary',null,'本机服务 · '+(services.length?'已选 '+services.length+' 项':'默认复用已启动的服务')),
        ...v.services.map(s=>s.canStart?h('label',{key:s.id},h('input',{type:'checkbox',checked:services.includes(s.id),disabled,
          onChange:e=>start(e.target.checked?[...services,s.id]:services.filter(id=>id!==s.id))}),s.command+' · '+s.url+' · '+s.cwd):
          h('div',{className:'at9-subtle',key:s.id},s.source+' · '+s.command+' '+s.url)))),
    row('repo','代码仓库',v.repo?.name||v.repo?.path,v.repo?.path,!v.repo?'请选择可读取的本地仓库，保存后重新识别。':''),
    showPart('repo')&&detail('repo',
      h('details',{open:!v.repo||section==='repo'||undefined},h('summary',null,'仓库与项目资源 · '+(v.repo?.path||'请选择代码仓库')),
        ...v.repos.map(x=>box('at9-subtle',({frontend:'前端',backend:'后端',fullstack:'全栈',test:'用例仓'})[x.role]+' · '+x.name)),
        h(RepositoryEditor,{target:{session:sid,bindingId:data.bindingId,team:data.team}}),
        h(WorkspaceResources,{sid,data,onSaved:()=>{mark(true);changes.dispatchEvent(new CustomEvent('resources68',{detail:{workspaceId:data.workspaceId}}))}}))),
    box('at89-row',h('b',null,'验收资料'),box('at89-value',summary,
      selected.length>0&&h('details',null,h('summary',null,'查看清单'),...selected.map(name=>box('at9-subtle',name))),
      autoDesign&&box('at9-subtle','由负责人整理本轮设计文档'),
      !selected.length&&!brief&&reviewDocuments&&box('at9-subtle','下一步可上传资料或请负责人生成设计稿')),
      btn('选择与修订',review,'at9-link',disabled||!canContinue)),
    box('at9-row',h('b',{className:'at9-fill'},'本次人工审核'),span('at9-subtle',(reviewDocuments?'先审核资料':'使用当前资料')+' · '+route)),
    box('at75-route',flip('前置文档',reviewDocuments,reviewDocs),flip('测试用例',reviewCases,reviewSuite)),
    advanced&&box('at75-section',
      !casesOnly&&v.settings?.autoRepair&&box('at26-fields',
        h('b',null,'若验收失败，交给哪项原分工修复？'),
        h('select',{'aria-label':'原开发分工',value:repairRun,disabled,onChange:e=>repair(e.target.value)},
          h('option',{value:''},v.repairChoices.length?'只报告，不安排返工':'没有可返工的开发分工，仅报告'),
          ...v.repairChoices.map(x=>h('option',{key:x.run,value:x.run},x.name+' · '+x.title+' · '+x.run.slice(-6))))),
      !reviewDocuments&&h('label',null,h('input',{type:'checkbox',checked:requestDesign,disabled,onChange:e=>request(e.target.checked)}),'已有资料时也请负责人整理最新设计文档')),
    v.prior&&h('details',{open:v.intent==='rerun'||undefined},h('summary',null,'或复跑上次批准的 '+v.prior.count+' 条用例 · '+v.prior.hash.slice(0,8)),
        box('at9-subtle',v.prior.url+' · '+(v.prior.mode==='paired'?'已配对 Chrome':'隔离浏览器')+' · '+
          (v.prior.access==='read'?'仅读取':'仅操作本轮数据')+' · '+(v.prior.requirement||'原验收范围')),
        ...v.prior.materials.map(x=>box('at9-subtle',x.source+' · '+x.name)),
        v.prior.retry&&box('at9-row',span('at9-fill',v.prior.retry.roots.join('、')),
          btn('只复测未通过模块',()=>submit('reuse',v.prior.retry),'at9-primary',disabled||changed)),
        btn('复跑上次用例',()=>submit('reuse'),'at9-action',disabled||changed)))
  const documentView=v&&manual&&h(React.Fragment,null,
    box('at75-guide',v.repo?.name,' · ',url||'无需首页',' · ',target,' · ',route),
    box('at75-section',box('at9-row',h('b',{className:'at9-fill'},'以哪些资料为准？'),span('at9-subtle',summary)),
      box('at9-row',
        h('input',{type:'search',style:{flex:'1 1 160px'},value:query,'aria-label':'搜索验收资料',placeholder:'搜索文件或知识库标题',onChange:e=>{search(e.target.value);more(40)}}),
        h('select',{'aria-label':'资料来源',value:filter,onChange:e=>{group(e.target.value);more(40)}},
          h('option',{value:''},'全部来源 · '+all.length),h('option',{value:'selected'},'只看已选 · '+materials.size),
          ...[...new Set(all.map(x=>x.group))].map(k=>h('option',{key:k,value:k},k))),
        btn('清空勾选',()=>pick(new Map()),'at9-link',disabled||!selection.length)),
      box('at75-list',...candidate.slice(0,count).map(x=>h('div',{key:x.id,className:'at75-option'},
        h('label',null,h('input',{type:'checkbox',disabled,checked:materials.has(x.id),
          onChange:e=>update(x.id,e.target.checked?(x.test?'tests':'design'):null)}),
          box('at9-fill',x.name,box('at9-subtle',[x.group,x.ordinal?'第 '+x.ordinal+' 版':'',x.pinned?'已指定':questions.includes(x.question)?'本题交付':x.suggested?'推荐':''].filter(Boolean).join(' · ')))),
        materials.has(x.id)&&h('select',{'aria-label':x.name+' 的用途',value:materials.get(x.id),disabled,onChange:e=>update(x.id,e.target.value)},
          h('option',{value:'design'},'设计资料'),h('option',{value:'tests'},'原用例')),
        materials.has(x.id)&&btn('修订',()=>submit('materialText',x),'at9-link',disabled))),
        !candidate.length&&box('at75-option at9-subtle',all.length?'没有匹配项，请更换搜索条件。':'没有识别到可选资料，可以上传或请负责人生成。'),
        candidate.length>count&&btn('显示更多 · 剩余 '+(candidate.length-count)+' 份',()=>more(count+40),'at9-link')),
      box('at9-row',fileButton('design',uploadDesign,'上传设计文档'),fileButton('tests',uploadTests,'上传原用例')),
      ...uploads.map((f,i)=>box('at9-row',span('at9-fill',(f.kind==='tests'?'原用例':'设计资料')+' · '+f.name),btn('移除',()=>attach(uploads.filter((_,j)=>i!==j)),'at9-link',disabled))),
      box('at9-subtle','支持 Markdown、Word (.docx)、Excel (.xlsx)、CSV、JSON、YAML 和文本等。每类最多 12 份上传，单份 2 MB。修订只生成本次副本。')),
    box('at75-section',box('at9-row',h('b',{className:'at9-fill'},'本轮设计文档'),
      btn(authoring?'负责人正在整理…':'请负责人生成设计文档',()=>submit('designDraft'),'at9-action',disabled||ambiguous),
      brief&&h(QaFile,{doc:'brief',text:brief,disabled})),
      authoring&&h('progress',{'aria-label':'正在生成设计稿'}),
      h('textarea',{className:'at75-control',rows:brief?8:3,disabled,'aria-label':'本轮设计文档',placeholder:'补充设计要求，或根据所选问题、相关交付和源码生成可编辑的设计稿。',value:brief,maxLength:100000,onChange:e=>design(e.target.value)}),
      box('at9-subtle','生成设计稿时仅向负责人模型提供本次选定的问题、明确关联的消息、资料和代码节选。')))
  return h(React.Fragment,null,
    !visible&&box('at75-alert',span('at9-fill',(v?.name||data.qaDiscovery.name||'测试工程师')+' 想确认本次验收范围、设计文档和原用例。'),
      btn('选择验收资料',()=>show(true),'at9-primary'),btn('取消本次准备',()=>submit('dismissProject'),'at9-link',busy),error&&box('at9-error',error)),
    h('dialog',{className:'at9 at75-window',ref:dialog,'aria-label':'确认验收项目',onCancel:e=>{e.preventDefault();show(false)}},
      h('section',{className:'at74-project','aria-label':'确认验收项目'},
        box('at75-top',h('strong',{className:'at9-fill'},edit?'修订资料':manual?'审核前置文档':casesOnly?'选择用例资料':v?.intent==='rerun'?'确认复测范围':'确认验收范围'),
          span('at9-subtle',v?.name?'测试成员 · '+v.name:'浏览器验收'),
          v&&!manual&&h('button',{type:'button',className:'at9-link','data-qa-config':'','aria-expanded':advanced,disabled,
            onClick:()=>expand(advanced?'':'all')},advanced?'收起完整配置':'展开完整配置'),
          btn('稍后处理',()=>show(false),'at9-link')),
        h('div',{className:'at75-content',ref:content},
          !v&&!error&&box('at9-subtle','正在识别本次问题和项目资料…'),
          ...(v?.warnings||[]).map(w=>box('at9-error',w)),
          edit?box('at75-section',h('b',null,edit.name),h('textarea',{className:'at75-control','aria-label':'修订内容',rows:16,value:edit.text,onChange:e=>editor({...edit,text:e.target.value})}),
            box('at9-subtle','使用修订稿后，原件会取消勾选。原文件保持不变。')):manual?documentView:scopeView,
          v&&!edit&&box('at75-section',box('at9-subtle','所选资料和代码节选将发送给 @'+v.name+' 的模型。'+(casesOnly?'':'仅限获准的测试环境，提交用例时保存工作区首页。')),
            repairRun&&box('at75-guide','已允许失败后由 '+v.repairChoices.find(x=>x.run===repairRun)?.name+' 返工，最多复测 '+v.settings.maxRetests+' 次。'),
            !reviewCases&&!casesOnly&&canContinue&&box('at75-guide','本轮自动执行 · '+target+' · '+url))),
        box('at75-bottom',
          error&&h('div',{role:'alert',className:'at9-error',style:{width:'100%'}},error),
          changed&&box('at9-error','仓库或工作区资料已修改，请重新识别。'),
          edit?h(React.Fragment,null,btn('返回',()=>editor(null),'at9-link'),span('at9-fill',''),btn('使用修订稿',saveEdit,'at9-primary',!edit.text.trim())):
          h(React.Fragment,null,btn('取消本次准备',()=>submit('dismissProject'),'at9-link',busy),
            btn('重新识别',()=>submit('refreshProject'),'at9-link',disabled),span('at9-fill',''),
            manual&&btn('上一步',()=>step(false),'at9-action',disabled),
            reviewDocuments&&!manual?btn('下一步 · 审核前置文档',review,'at9-primary',disabled||!canContinue):
              btn(busy?'提交中…':!casesOnly&&!reviewCases?'发送并授权本次自动执行':(services.length?'启动服务并发送给 @':'发送给 @')+(v?.name||'测试工程师'),
                ()=>submit('chooseProject'),'at9-primary',disabled||!canContinue))))))
}
