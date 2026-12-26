function RepositoryEditor({target,onSource}){
  const [info,set]=useState(null),[scope,tab]=useState(target.session?'session':'workspace')
  const [repo,pick]=useState(''),[path,typePath]=useState(''),[git,typeGit]=useState(''),[listing,list]=useState(null)
  const [error,report]=useState(''),[busy,lock]=useState(false),[note,tell]=useState(''),[pending,ask]=useState('')
  const epoch=useRef(0)
  const reset=(data,next)=>{
    set(data);tab(next);pick((next==='session'?data.sessionRepo:data.workspaceRepo)||'')
    typePath('');typeGit(data.git);list(null);ask('');report('');tell('');onSource?.(data.source)
  }
  const request=async op=>{
    const seq=++epoch.current
    lock(true);report('');tell('')
    try{
      const data=await api('repositoryBinding',{...target,op,scope,confirmed:op!=='status',revision:info?.revision,
        ...op==='save'&&{git,...repo===':add:'?{path}:{repo}}})
      if(epoch.current!==seq)return
      reset(data,scope)
      if(op!=='status'){
        tell(data.result?data.result.status+' · '+(data.result.head?.slice(0,8)||data.result.path):scope==='session'?'已保存本会话设置':'已保存工作区默认设置')
        fire('repository56',{workspaceId:data.workspaceId})
      }
    }catch(e){if(epoch.current===seq){report(e.message);ask('')}}
    finally{if(epoch.current===seq)lock(false)}
  }
  useEffect(()=>{request('status');return ()=>{epoch.current++}},[])
  const browse=async folder=>{
    lock(true);report('')
    try{
      if(!folder&&repositoryUi?.pickDirectory){
        try{
          const value=await repositoryUi.pickDirectory()
          if(value){typePath(value);list(null)}
          return
        }catch{}
      }
      const v=await repositoryUi.listDirectory(folder||path.trim()||undefined)
      typePath(v.path);list(v)
    }catch{report('无法打开目录选择器，请粘贴本机绝对路径。')}
    finally{lock(false)}
  }
  const local=scope==='session',current=info?.current
  const chosen=info?.repos.find(x=>x.id===repo)
  const dirty=info&&(repo!==(local?info.sessionRepo:info.workspaceRepo)||git!==info.git)
  const control=(text,fn,disabled=false,cls='')=>btn(text,fn,cls,busy||disabled)
  return h('div',{className:'at56-repo'},
    h('style',null,repositoryStyle),
    !info&&!error&&box('','正在读取仓库设置…'),
    info&&h(React.Fragment,null,
      box('summary56',h('strong',null,(target.session?'当前生效':'默认仓库')+' · '+sourceTitle56[info.source]),
        current?.unavailable?box('error56','绑定目录已失效，请重新选择'):current?.path?box('path56',current.path):
        box('',info.git?'需要分析代码时拉取到专用目录。':'未配置代码仓库，沿用工作区目录。'),
        info.git&&box('path56','Git · '+info.git),
        !!info.git&&(local||!target.session||!info.sessionRepo)&&!current?.unavailable&&!dirty&&!pending&&box('row56',control(current?.path?'拉取最新代码':'拉取到本地',()=>ask(current?.path?'pull':'prepare'))),
        pending&&box('',h('small',null,current?.path?'将更新上方目录的当前分支。非空目录须匹配 origin，仅允许快进。':'将从上方 Git 地址拉取到工作区专用目录。'),
          box('row56',control('取消',()=>ask('')),control(busy?'拉取中…':'确认拉取',()=>request(pending),false,'commit56')))),
      !pending&&h(React.Fragment,null,
        target.session&&box('tabs56',...[['session','当前会话'],['workspace','工作区默认']].map(([id,label])=>
          h('button',{type:'button',key:id,'aria-pressed':scope===id,disabled:busy,onClick:()=>reset(info,id)},label))),
        h('label',null,local?'本会话本地仓库':'工作区本地仓库',
          h('select',{value:repo,disabled:busy,onChange:e=>{pick(e.target.value);list(null);report('');tell('')}},
            h('option',{value:''},local?'跟随工作区':'不指定本地仓库'),
            repo&&repo!==':add:'&&!chosen&&h('option',{disabled:true,value:repo},'原目录不可用'),
            ...info.repos.map(w=>h('option',{key:w.id,value:w.id},w.name+' · '+w.path)),
            h('option',{value:':add:'},'＋ 选择其他目录…'))),
        repo===':add:'&&h(React.Fragment,null,
          box('row56',h('input',{style:{flex:'1 1 150px'},'aria-label':'本地仓库路径',value:path,disabled:busy,placeholder:'本机文件夹绝对路径',
            onChange:e=>{typePath(e.target.value);list(null)}}),control('浏览…',()=>browse())),
          listing&&box('folders56',listing.crumbs?.length>1&&control('上一级',()=>browse(listing.crumbs.at(-2).path)),
            ...listing.entries.map(w=>h('button',{key:w.path,type:'button',disabled:busy,onClick:()=>browse(w.path)},w.name)))),
        !local&&h('label',null,'Git 仓库地址',h('input',{value:git,disabled:busy,placeholder:'https://github.com/组织/项目.git',
          onChange:e=>{typeGit(e.target.value);tell('');report('')}})),
        h('small',null,local?'会话仓库优先。选择「跟随工作区」可解除单独绑定，成员跟随本会话。':
          '本地仓库优先于 Git 地址。仅影响跟随此工作区的会话。支持 HTTPS、SSH，请勿填写令牌或密码。'),
        box('row56',control('保存绑定',()=>request('save'),!dirty||repo===':add:'&&!path.trim(),'commit56'),
          control('刷新',()=>request('status'))))),
    note&&h('div',{role:'status',className:'ok56'},note),
    error&&box('error56',h('div',{role:'alert'},error),!info&&control('重试',()=>request('status'))))
}
function WorkspaceRepo({binding,disabled}){
  const [open,show]=useState(false),ref=useRef(null)
  useEffect(()=>{if(open&&ref.current&&!ref.current.open)ref.current.showModal()},[open])
  return h(React.Fragment,null,btn('代码仓库',()=>show(true),'at10-quick',disabled),
    open&&h('dialog',{ref,className:'at56-dialog notranslate','aria-label':'工作区代码仓库',onCancel:()=>show(false)},
      h('header',null,h('strong',null,'工作区代码仓库'),btn('关闭',()=>show(false))),
      h(RepositoryEditor,{target:{bindingId:binding.id,workspaceId:binding.workspaceId,team:binding.team}})))
}
