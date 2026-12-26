function WorkspaceResources({sid,data,onSaved}){
  const [open,toggle]=useState(false),[form,edit]=useState(null),[busy,wait]=useState(false)
  const [error,warn]=useState(''),[notice,tell]=useState(''),[dirty,mark]=useState(false)
  const [path,typePath]=useState(''),[folder,choose]=useState(''),[role,setRole]=useState('frontend')
  const [listing,display]=useState(null)
  const [files,list]=useState(null),[query,filter]=useState(''),[count,show]=useState(40)
  const sequence=useRef(0)
  const roles={frontend:'前端',backend:'后端',fullstack:'全栈',test:'测试用例'},environments={local:'本地',test:'测试',staging:'预发布'}
  const call=(op,params={})=>api('workspaceResources',{session:sid,bindingId:data.bindingId,team:data.team,op,...params})
  const run=async(op,params,receive)=>{
    const ticket=++sequence.current
    warn('');tell('');wait(true)
    try{
      const result=await call(op,params)
      if(ticket===sequence.current)receive(result)
    }catch(e){if(ticket===sequence.current)warn(e.message)}
    finally{if(ticket===sequence.current)wait(false)}
  }
  const apply=next=>{edit(next);list(null);choose('');typePath('');display(null);mark(false)}
  const reload=()=>run('catalog',{},apply)
  useEffect(()=>{
    apply(null);warn('');tell('');wait(false)
    if(open)reload()
    return ()=>{sequence.current++}
  },[sid,data.bindingId,data.team])
  const change=patch=>{edit({...form,...patch});mark(true);tell('')}
  const add=(id,extra={})=>{
    if(!id)return
    change({...extra,repos:form.repos.some(x=>x.id===id)?form.repos:[...form.repos,{id,role}]})
    choose('');list(null)
  }
  const browse=async directory=>{
    const ticket=++sequence.current
    warn('');wait(true)
    try{
      if(!directory&&ctx.uiWorkspace?.pickDirectory){
        try{
          const picked=await ctx.uiWorkspace.pickDirectory()
          if(picked&&ticket===sequence.current){typePath(picked);display(null)}
          return
        }catch{} // Web clients can still use the DSH directory listing.
      }
      const item=await ctx.uiWorkspace.listDirectory(directory||path.trim()||undefined)
      if(ticket===sequence.current){typePath(item.path);display(item)}
    }catch{if(ticket===sequence.current)warn('无法打开目录选择器，请粘贴完整路径。')}
    finally{if(ticket===sequence.current)wait(false)}
  }
  const register=()=>run('register',{path:path.trim(),locationVersion:form.locationVersion,confirmed:true},result=>{
    add(result.repo,{folders:result.folders,locationVersion:result.locationVersion})
    typePath('');display(null);tell('目录已登记。保存项目资源后按所选类型使用。')
  })
  const remove=id=>{
    const retain=x=>x.kind!=='file'||x.repo!==id
    change({repos:form.repos.filter(x=>x.id!==id),include:form.include.filter(retain),exclude:form.exclude.filter(retain)})
    list(null)
  }
  const save=()=>run('save',{confirmed:true,version:form.version,locationVersion:form.locationVersion,
    environments:form.environments.filter(x=>x.url.trim()),repos:form.repos,include:form.include,exclude:form.exclude},state=>{
    apply(state);tell('已保存到当前工作区。请重新生成测试用例。');onSaved?.(state)
  })
  const entries=[...(form?.deliveries||[]),...(form?.knowledge||[]),...(files?.files||[])]
  const key=x=>x.kind+':'+x.id
  const byKey=new Map(entries.map(x=>[key(x),x]))
  const pinned=new Map(['include','exclude'].flatMap(k=>(form?.[k]||[]).map(x=>[key(x),{k,item:x}])))
  const pick=(item,k)=>{
    const retain=x=>key(x)!==key(item)
    const next={include:form.include.filter(retain),exclude:form.exclude.filter(retain)}
    if(k)next[k].push(item)
    change(next)
  }
  const matching=rows=>rows.filter(x=>(x.name+' '+(x.category||'')+' '+(x.group||'')).toLowerCase().includes(query.trim().toLowerCase()))
  const renderList=(title,rows)=>{
    const found=matching(rows)
    return h('details',{},h('summary',{},title+' · '+found.length),
      !found.length&&span('at9-subtle',query?'没有匹配项':'暂无资料'),
      ...found.slice(0,count).map(row=>{
        const value=pinned.get(key(row)),changed=value&&value.item.version!==row.version
        const label=row.group==='交付中心'?row.category+' · 第 '+row.ordinal+' 版':row.group?row.group+' · 第 '+row.version+' 版':
          row.test?'用例':row.type==='code'?'源码':'文档'
        return h('label',{key:key(row),style:{display:'flex',alignItems:'center',gap:8,marginBlock:6}},
          h('span',{style:{flex:1,minWidth:0,overflowWrap:'anywhere'}},row.name,h('br'),span('at9-subtle',label+(changed?' · 已更新':''))),
          row.supported===false?span('at9-subtle','仅展示'):h('select',{'aria-label':'使用方式 · '+row.name,disabled:busy,
            style:{width:'auto',maxWidth:'44%'},value:changed?'changed':value?.k||'',onChange:e=>pick(row,e.target.value)},
            changed&&h('option',{value:'changed',disabled:true},'版本变化'),
            h('option',{value:''},row.kind==='knowledge'?'不引用':'默认'),
            row.type!=='code'&&h('option',{value:'include'},'指定引用'),h('option',{value:'exclude'},'排除')))
      }),
      found.length>count&&btn('显示更多',()=>show(n=>n+40),'at9-link',busy))
  }
  const folderRow=(id,type)=>{
    const item=form.folders.find(x=>x.id===id),primary=id===form.repo
    // Keep pins and exclusions when correcting a code role. A tests-only
    // folder still requires an explicit removal before it can supply code.
    const editable=item&&type&&type!=='test'
    return h('div',{key:id,style:{marginBlock:8}},
      h('div',{style:{overflowWrap:'anywhere'}},(primary?'主仓 · ':'')+(editable?'':(roles[type]||'默认')+' · ')+(item?.path||'目录已失效')),
      editable&&h('select',{'aria-label':'修改目录用途 · '+item.name,value:type,disabled:busy,
        style:{width:'auto',marginRight:8},onChange:e=>{
          change({repos:form.repos.map(x=>x.id===id?{...x,role:e.target.value}:x)})
          list(null)
        }},...Object.entries(roles).filter(([role])=>role!=='test').map(([role,label])=>h('option',{key:role,value:role},label))),
      item&&btn('选择文件',()=>run('files',{repo:id,role:type||''},result=>{list({...result,repo:id,name:item.name});show(40)}),'at9-link',busy),
      type&&btn('取消绑定',()=>remove(id),'at9-link',busy))
  }
  return h('section',{className:'at18-board','aria-label':'项目资源'},
    toolHeading('folder','项目资源',open,()=>{if(!open&&!form)reload();toggle(!open)},'',
      span('at9-subtle',dirty?'未保存':form?form.repos.length+' 个绑定 · '+form.include.length+' 份指定资料':'仓库、资料与环境')),
    open&&box('at-qa at26-fields',
      box('at9-actions',btn(dirty?'放弃更改并刷新':'刷新',reload,'at9-link',busy)),
      error&&box('at9-error',error),busy&&span('at9-subtle','正在处理…'),
      form&&box('at-qa at26-fields',
        span('at9-subtle','主仓沿用当前会话设置。额外仓库按工作区共享。前后端在同一目录时选「全栈」，按模块识别。测试用例仓只读分析，不运行仓内脚本。'),
        h('article',{className:'at53-location'},
          h('strong',{},'代码与用例仓库'),
          !form.repos.some(x=>x.id===form.repo)&&folderRow(form.repo),
          ...form.repos.map(x=>folderRow(x.id,x.role)),
          h('label',{className:'at-qa-field'},'目录用途',h('select',{value:role,disabled:busy,onChange:e=>setRole(e.target.value)},
            ...Object.entries(roles).map(([id,name])=>h('option',{key:id,value:id},name)))),
          h('label',{className:'at-qa-field'},'已有目录',h('select',{value:folder,disabled:busy,onChange:e=>choose(e.target.value)},
            h('option',{value:''},'选择已登记目录'),...form.folders.filter(x=>!form.repos.some(y=>x.id===y.id)).map(x=>
              h('option',{key:x.id,value:x.id},x.name+' · '+x.path)))),
          btn('加入仓库',()=>add(folder),'at9-link',busy||!folder),
          h('label',{className:'at-qa-field'},'其他本地目录',h('input',{value:path,disabled:busy,placeholder:'粘贴 DSH 所在电脑的完整目录路径',onChange:e=>{typePath(e.target.value);display(null)}})),
          listing&&box('at52-pick',
            listing.crumbs.length>1&&btn('上一级',()=>browse(listing.crumbs.at(-2).path),'at9-link',busy),
            ...listing.entries.map(w=>h('button',{key:w.path,type:'button',className:'at9-link at9-row',disabled:busy,onClick:()=>browse(w.path)},glyph('folder'),w.name)),
            listing.truncated&&box('at9-subtle','更多目录可直接输入完整路径。')),
          box('at9-links',(ctx.uiWorkspace?.pickDirectory||ctx.uiWorkspace?.listDirectory)&&btn('选择目录',()=>browse(),'at9-link',busy),
            btn('登记并加入',register,'at9-action',busy||!path.trim()))),
        h('details',{},h('summary',{},'环境网址 · '+form.environments.filter(x=>x.url).length),
          span('at9-subtle','保存网址供验收选择。执行前仍需确认测试环境。'),
          ...Object.entries(environments).map(([id,name])=>h('label',{className:'at-qa-field',key:id},name,
            h('input',{type:'url',value:form.environments.find(x=>x.id===id)?.url||'',disabled:busy,
              placeholder:'例如 http://localhost:4179/',onChange:e=>change({environments:[...form.environments.filter(x=>x.id!==id),{id,url:e.target.value}]})})))),
        h('article',{className:'at53-location'},
          h('strong',{},'资料范围'),
          span('at9-subtle','生成用例时会向所选模型发送已启用的源码节选、指定资料和用例仓节选。用例仓未指定文件时自动纳入全部可读用例。知识仅按指定引用，交付文件沿用会话权限。排除项不参与分析。'),
          h('input',{type:'search',value:query,'aria-label':'查找项目资料',placeholder:'查找文件、分类或知识',onChange:e=>{filter(e.target.value);show(40)}}),
          form.warning&&span('at9-subtle',form.warning),
          files&&!files.complete&&span('at9-subtle','该目录部分文件不可读，请检查项目索引。'),
          files&&renderList('仓库文件 · '+files.name,files.files),
          renderList('交付中心',form.deliveries),renderList('知识库',form.knowledge),
          h('details',{},h('summary',{},'指定 '+form.include.length+' · 排除 '+form.exclude.length),
            ...Array.from(pinned.values()).map(({k,item})=>{
              const current=byKey.get(key(item))
              return h('div',{key:key(item),style:{overflowWrap:'anywhere'}},k==='include'?'指定 · ':'排除 · ',
                current?.name||item.name||'当前不可用',item.ordinal?' · 第 '+item.ordinal+' 版':'',
                current&&current.version!==item.version?' · 版本已变化':'',btn('移除',()=>pick(item,''),'at9-link',busy))
            }))),
        notice&&span('at9-subtle',notice),btn('保存项目资源',save,'at9-primary',busy||!dirty))))
}
