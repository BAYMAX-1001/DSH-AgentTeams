// Discovery reads only the same repository/module scope as case generation.
// No command line, hostname, or credential from a project is executed here.
import {lstat} from 'node:fs/promises'
import {join,posix} from 'node:path'
import {indexProject,readProjectText} from './project-index.js'
import {resourceContext} from './browser-resource-scan.js'
import {moduleSettings,selectedModules} from './browser-modules.js'
import {repository} from './browser-locations.js'
import {materialOptions} from './acceptance-materials.js'
import {deliveryChoices,knowledgeChoices,fileId} from './workspace-resources.js'
import {fingerprint,homeKey} from './workspace-knowledge.js'
import {gitRun} from './repository-git.js'
import {questions,suggestScope} from './acceptance-scope.js'
import {safeForRecall} from './group-memory.js'

const localUrl=port=>'http://127.0.0.1:'+port+'/'
const valid=port=>Number.isInteger(port)&&port>0&&port<65536
const hint=/^(?:package\.json|vite\.config\.[cm]?[jt]s|application(?:-dev|-local|-test)?\.(?:ya?ml|properties)|pom\.xml|(?:docker-)?compose\.ya?ml|(?:server|index|app|main)\.[cm]?js|(?:openapi|swagger)\.(?:json|ya?ml))$/i
const entry=/^(?:\.\/)?([a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\.[cm]?js)$/
const pathText=name=>name.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'?')
function parseNode(text){
  const port=text.match(/\b(?:listen|serve|demo)\(\s*(\d{2,5})\b/)?.[1]||
    text.match(/(?:process\.env\.PORT\s*(?:\|\||\?\?)|\b(?:const|let|var)\s+[Pp][Oo][Rr][Tt]\s*=)\s*['"]?(\d{2,5})\b/)?.[1]
  return Number(port)
}
async function changes(root){
  try{
    if(!(await lstat(join(root,'.git'))).isDirectory())return []
    const result=await gitRun(root,['--no-optional-locks','status','--porcelain=v1','-z','--ignore-submodules=all','--untracked-files=normal'],AbortSignal.timeout(3500))
    return result.split('\0').filter(Boolean).map(s=>s.replace(/^[ MADRCU?!]{1,2} /,''))
  }catch{return []}
}
function terms(text){
  const tokens=text.toLowerCase().match(/[a-z0-9][a-z0-9_-]{2,}|[\p{Script=Han}]{2,}/gu)||[]
  return [...new Set(tokens.flatMap(s=>/^[a-z0-9]/.test(s)?s.split(/[-_]/):Array.from(s.slice(1),(_,i)=>s.slice(i,i+2))))]
    .filter(s=>s.length>=2&&!/^(?:server|src|main|index|app|test|json|设计|需求|文档|测试|前端|后端|项目)$/.test(s)).slice(0,100)
}
async function scanRepo(item,enabled,result){
  const {index,prefix,role}=item
  const files=index.files.filter(f=>!enabled||enabled.has(f.module))
  const byName=new Map(files.map(f=>[f.name,f]))
  const changed=(await changes(index.root)).filter(f=>byName.has(f))
  const names=new Set(changed)
  result.changed.push(...changed.slice(0,80).map(s=>prefix+s))
  for(const f of files){
    if(f.kind==='code')result.sources++
    if(f.kind==='doc'||f.kind==='test')result.docs.push({name:f.name,changed:names.has(f.name),id:fileId(index.root,f.name),test:f.kind==='test'})
  }
  const groups=new Map()
  const read=async f=>{
    if(f&&f.size<=384*1024)try{return await readProjectText(index.root,f,{maxBytes:384*1024})}catch{}
    result.skipped++
    return ''
  }
  // A full-stack repository can contain several services and a separate UI.
  // Respect the index's module classification, including owner overrides.
  const backendModules=new Set(index.modules.filter(m=>m.type==='backend').map(m=>m.path))
  const add=(dir,port,source,command='',args=[],reason='')=>{
    const url=valid(port)?localUrl(port):''
    const cwd=join(index.root,dir)
    const id=fingerprint([cwd,url,command,args,source])
    const backend=role==='backend'||role==='fullstack'&&backendModules.has(byName.get(source)?.module)||
      /backend|后端|application\.|pom\.xml/i.test(dir+'/'+source)
    result.services.push({id,url,cwd,command,args,source:pathText(prefix+source),reason,backend})
  }
  for(const f of files){
    const name=posix.basename(f.name)
    if(!hint.test(name)||!['config','code'].includes(f.kind))continue
    const dir=posix.dirname(f.name)
    if(!groups.has(dir))groups.set(dir,new Map())
    groups.get(dir).set(name,f)
  }
  for(const [dir,group] of groups){
    const vite=[...group.keys()].find(n=>n.startsWith('vite.config.'))
    const manifest=group.get('package.json')
    let script='',label=''
    if(manifest){
      const text=await read(manifest)
      try{
        const data=JSON.parse(text)
        for(const key of ['dev','start','serve'])if(typeof data.scripts?.[key]==='string'){
          script=data.scripts[key].trim();label=key;break
        }
      }catch{}
    }
    const match=script.match(/^vite(?:\s+--port(?:=|\s+)(\d{2,5}))?$/)
    if(match||vite){
      const configured=vite&&(await read(group.get(vite))).match(/\bserver\s*:\s*\{[^{}]{0,2000}?\bport\s*:\s*(\d{2,5})\b/)?.[1]
      const port=Number(match?.[1]||configured||5173)
      const file='node_modules/vite/bin/vite.js'
      const args=match?[file,'--host','127.0.0.1','--port',String(port),'--strictPort']:[]
      add(dir,port,group.get(vite)?.name||manifest.name,match?'node '+args.join(' '):'请在本机启动 Vite',args,configured||match?.[1]?'Vite 端口':'Vite 默认端口')
    }
    const node=script.startsWith('node ')&&script.slice(5).match(entry)?.[1]
    const server=node?byName.get(posix.join(dir,node)):[...group.values()].find(f=>/^(server|app|index|main)\.[cm]?js$/.test(posix.basename(f.name)))
    let launched=false
    if(server&&(!script||node)&&server.kind==='code'){
      const text=await read(server),port=parseNode(text)
      if(valid(port)&&/\.listen\s*\(/.test(text)){
        const file=node||posix.basename(server.name)
        add(dir,port,server.name,'node '+file,[file],'Node 入口')
        launched=true
      }
    }
    if(script&&!match&&!launched&&!vite){
      const port=Number(script.match(/(?:--port[ =]|-p |PORT=)(\d{2,5})\b/)?.[1]||(/^next (?:dev|start)\b/.test(script)?3000:0))
      add(dir,port,manifest.name,'请在本机核对 npm run '+label,[],'自定义脚本')
    }
    for(const [name,f] of group){
      if(name==='pom.xml')add(dir,0,f.name,'请核对 Maven 模块和启动方式',[],'Java')
      if(/^application/.test(name)){
        const text=await read(f)
        const port=Number(text.match(/(?:^|\n)server(?:\.port\s*[:=]|:\s*\n[ \t]+port\s*:)\s*(?:\$\{[\w.]+:)?(\d{2,5})\b/)?.[1])
        if(valid(port))add(dir,port,f.name,'请在本机启动 Spring 服务',[],'Spring')
      }
      if(/compose\.ya?ml$/.test(name)){
        const text=await read(f)
        for(const m of text.matchAll(/^\s*-\s*["']?(?:127\.0\.0\.1:)?(\d{2,5}):\d+\b/gm))
          add(dir,Number(m[1]),f.name,'请在本机核对 Docker Compose',[],'映射端口')
      }
      if(/^(openapi|swagger)\./.test(name))result.specs.push(prefix+f.name)
    }
  }
  // Rechecking before launch also catches changed entrypoints and config files.
  result.locks.push(fingerprint([index.root,files.map(f=>[f.name,f.version]).sort(([a],[b])=>a<b?-1:a>b?1:0)]))
}
export async function discoverProject(room,r,state,{refresh=false,anchor,requirement=''}={}){
  const index=await indexProject(repository(room,r,state.repo),{db:room.db,scope:homeKey(r),refresh})
  const context=await resourceContext(room,r,index,state.repo)
  const {settings}=context
  const result={sources:0,skipped:0,services:[],docs:[],specs:[],changed:[],locks:[]}
  for(const item of context.repos){
    if(item.role==='test')continue
    const paths=item.modules??selectedModules(item.index,moduleSettings(room,r,item.index).paths)
    await scanRepo(item,paths&&new Set(paths),result)
  }
  const sites=[]
  const offer=(url,reason)=>{if(url&&!sites.some(s=>s.url===url))sites.push({url,reason})}
  offer(state.homeUrl,'工作区首页')
  for(const e of settings.environments)offer(e.url,e.name+'环境')
  result.services.sort((a,b)=>Number(a.backend)-Number(b.backend)||Number(!a.args.length)-Number(!b.args.length))
  for(const s of result.services)offer(s.url,s.source+' · '+s.reason)
  let ask=''
  try{
    const user=(await room.group.feed(r.session,r.bindingId)).slice().reverse().find(m=>m.mine&&!m.deleted&&m.text&&!m.text.startsWith('请按《测试工程师验收手册》'))
    if(user&&safeForRecall(user.text))ask=user.text.slice(0,400)
  }catch{}
  // The latest user turn may belong to an unrelated feature. An explicit
  // mention takes priority for both document ranking and question matching.
  const words=terms((requirement||ask)+' '+result.changed.join(' '))
  const score=x=>words.filter(t=>x.name.toLowerCase().includes(t)).length+(x.changed?5:0)
  let feed=[],notes=[]
  const warnings=[]
  const scope=await questions(room,r).catch(()=>{
    warnings.push('主会话问题暂时不可用，请填写本次需求。')
    return {list:[],byMessage:new Map()}
  })
  try{feed=await deliveryChoices(room,r)}catch{warnings.push('无法读取交付中心，请检查会话或改用上传。')}
  try{notes=knowledgeChoices(room,r)}catch{warnings.push('无法读取知识库，请重新检查。')}
  const ranked=result.docs.sort((a,b)=>score(b)-score(a))
  const docs=ranked.filter(f=>score(f)||f.test||/设计|需求|接口|design|requirements?|specification|prd\b/i.test(f.name))
  const {sources,changed,services,skipped,specs}=result
  const preferred=new Set(docs.map(x=>x.id))
  const options=[...materialOptions(room,r,context,feed,notes).values()]
  const owners=new Map(feed.map(x=>[x.id,scope.byMessage.get(x.key)]))
  for(const row of options){
    row.question=owners.get(row.id)
    row.suggested=preferred.has(row.id)||score(row)>0
  }
  let recommended=suggestScope(scope.list,options,changed,anchor)
  if(requirement){
    const focus=terms(requirement.replace(/请帮我|麻烦|帮我|测试|生成|用例|复测|重跑|验收|完整|检查|浏览器|自动化|执行|刚才|刚刚|上次|模块|功能|项目|一次|一下|进行|页面|接口|文档|问题|失败|需求|测试工程师|之前|上轮|最新|刚做|开发|工作区/g,' '))
    if(focus.length){
      const ranked=scope.list.map(q=>({id:q.id,score:focus.filter(term=>q.title.toLowerCase().includes(term)).length}))
        .sort((a,b)=>b.score-a.score)
      const score=ranked[0]?.score||0
      recommended=score>=Math.min(focus.length,2)&&score>(ranked[1]?.score||0)?ranked[0].id:''
    }
  }
  options.sort((a,b)=>Number(b.pinned)-Number(a.pinned)||Number(b.suggested)-Number(a.suggested)||score(b)-score(a))
  return {sites,services,options,ask,warnings,recommended,questions:scope.list.map(({id,title,time,version,messages})=>({id,title,time,version,count:messages.length})),digest:fingerprint(result.locks),
    summary:{sources,changed:changed.length,skipped,specs:specs.length,docs:docs.filter(x=>!x.test).slice(0,5).map(x=>x.name),
      tests:ranked.filter(f=>f.test).length,testRepos:settings.repos.filter(x=>x.role==='test').length,pinned:settings.include.length}}
}
