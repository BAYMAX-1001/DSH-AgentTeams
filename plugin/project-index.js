import {lstat,opendir} from 'node:fs/promises'
import {basename,join,posix} from 'node:path'
import {setImmediate as pause} from 'node:timers/promises'
import {
  issue,canonicalRoot,checkDirectory,excluded,projectFileKind,binaryDocument,
  regular,version,projectModuleTypes,directoryType,stackHint,manifest
} from './project-index-files.js'
import {openCache,previousFiles,publish,analysisCache} from './project-index-cache.js'

export {canonicalRoot,projectModuleTypes,projectFileKind,readProjectText,readProjectBytes,projectTextChunks} from './project-index-files.js'
export {cachedProject} from './project-index-cache.js'

const kinds=()=>({code:0,doc:0,test:0,database:0,config:0})
const compare=(left,right)=>left<right?-1:left>right?1:0
const ongoing=new Map()

// Keep one directory open at a time, independent of nesting depth. Metadata
// reads run in small batches. No file content, Git command or project code is
// needed to build the inventory, including for nested Git worktrees.
async function inventory(root,signal){
  const stats={files:0,bytes:0,dirs:0,visited:0,ignored:0,reused:0,errors:0,kinds:kinds(),
    skipped:{excluded:0,links:0,unsupported:0}}
  const files=[],folders=new Map(),diagnostics=[],queue=['.']
  function skip(reason){stats.ignored++;stats.skipped[reason]++}
  function report(path,error){
    signal?.throwIfAborted()
    stats.errors++
    if(diagnostics.length<64)diagnostics.push({path,code:error.code||'EIO'})
  }
  async function inspect(folder,name,kind){
    try{
      const stat=await lstat(join(root,name),{bigint:true})
      if(!regular(stat)){skip('links');return}
      const base=posix.basename(name)
      if(manifest.test(base))folder.manifest=true
      files.push({name,kind,size:Number(stat.size),mtimeMs:Number(stat.mtimeNs)/1e6,
        version:version(stat),binary:binaryDocument.test(base)})
    }catch(e){report(name,e)}
  }
  while(queue.length){
    signal?.throwIfAborted()
    const path=queue.pop(),full=join(root,path),pending=[]
    try{
      await checkDirectory(full)
      const dir=await opendir(full,{bufferSize:128})
      const folder={path,git:false,manifest:false}
      folders.set(path,folder)
      stats.dirs++
      for await(const entry of dir){
        signal?.throwIfAborted()
        if(++stats.visited%512===0)await pause()
        const base=entry.name
        if(entry.isSymbolicLink()){skip('links');continue}
        if(base.toLowerCase()==='.git'&&(entry.isDirectory()||entry.isFile()))folder.git=true
        if(excluded(base)){skip('excluded');continue}
        const name=path==='.'?base:path+'/'+base
        if(entry.isDirectory()){queue.push(name);continue}
        const kind=entry.isFile()&&projectFileKind(name)
        if(!kind){skip('unsupported');continue}
        pending.push(inspect(folder,name,kind))
        if(pending.length>=32)await Promise.all(pending.splice(0))
      }
    }catch(e){
      signal?.throwIfAborted()
      if(path==='.')throw issue(e.code||'EIO','项目目录无法读取，请检查位置和访问权限')
      report(path,e)
    }finally{await Promise.all(pending)}
  }
  signal?.throwIfAborted()
  files.sort((a,b)=>compare(a.name,b.name))
  return {root,stats,files,folders,diagnostics,complete:stats.errors===0}
}

function resolveOverrides(folders,provided,previous=[]){
  if(provided===undefined)return previous.filter(item=>folders.has(item.path))
  const result=new Map()
  if(!Array.isArray(provided))throw issue('EINVAL','模块设置格式无效')
  for(const item of provided){
    if(!folders.has(item?.path)||!projectModuleTypes.includes(item?.type)||result.has(item.path))
      throw issue('EINVAL','请选择项目内未重复的目录和有效的模块类型')
    result.set(item.path,{path:item.path,type:item.type})
  }
  return [...result.values()].sort((a,b)=>compare(a.path,b.path))
}

function infer(module){
  if(module.type)return module.type
  const {code,test,doc,database}=module.kinds
  if(!code){
    if(test&&!database)return 'test'
    if(database&&!test)return 'database'
    if(doc&&!test&&!database&&!module.hints.size)return 'docs'
  }
  if(module.hints.has('miniapp'))return 'miniapp'
  if(module.hints.has('mobile'))return 'mobile'
  if(module.hints.size>1)return 'mixed'
  return module.hints.values().next().value||(code?'library':'unknown')
}

async function organize(index,overrides,signal){
  const {root,folders,files,stats}=index
  const chosen=new Map(overrides.map(o=>[o.path,o.type])),modules=[]
  let visited=0
  // Parents are discovered before children. Assign the nearest real project
  // boundary once per directory, so deeply nested files stay cheap to group.
  for(const folder of folders.values()){
    if(++visited%1024===0){await pause();signal?.throwIfAborted()}
    const {path,git}=folder,parent=posix.dirname(path)
    const name=path==='.'?basename(root):posix.basename(path)
    const outer=path==='.'?undefined:folders.get(parent).module
    const manual=chosen.has(path),type=chosen.get(path)||directoryType(name)
    // src/main/java/.../service and src/services/foo are implementation
    // folders, while services/foo at the repository level can be a module.
    const internal=/(?:^|\/)(?:src|lib|app|main|internal|tests?|views|components|pages)(?:\/|$)/i.test(parent)
    const group=/^(?:apps|packages|modules|projects|repos|services|项目|代码|源码|工程|子项目)$/i.test(posix.basename(parent))
    const inferred=!internal&&(group||type&&(parent==='.'||outer?.path==='.'))
    const boundary=!outer||manual||git||!outer.manual&&(folder.manifest||inferred)
    if(boundary){
      folder.module={path,type,name,git,manual,files:0,bytes:0,kinds:kinds(),hints:new Set()}
      modules.push(folder.module)
    }else folder.module=outer
  }
  for(const file of files){
    const module=folders.get(posix.dirname(file.name)).module
    file.module=module.path
    if(module.type==='test')file.kind='test'
    if(module.type==='docs'&&file.kind==='code')file.kind='doc'
    module.files++
    module.bytes+=file.size
    module.kinds[file.kind]++
    if(file.kind==='code'||file.kind==='config'){
      const hint=stackHint(posix.basename(file.name))
      if(hint)module.hints.add(hint)
    }
    stats.bytes+=file.size
    stats.kinds[file.kind]++
    if(++stats.files%1024===0){await pause();signal?.throwIfAborted()}
  }
  for(const module of modules){
    module.type=infer(module)
    delete module.hints
  }
  index.modules=modules.filter(m=>m.files||m.git||m.manual).sort((a,b)=>compare(a.path,b.path))
  index.overrides=overrides
  index.directories=[...folders.keys()].sort(compare)
  delete index.folders
}

async function build(root,options){
  const {signal,refresh=false}=options
  signal?.throwIfAborted()
  const cache=openCache(root,options)
  const index=await inventory(root,signal)
  if(!index.complete&&options.overrides!==undefined)
    throw issue('EINCOMPLETE','部分项目目录不可用，暂未保存模块设置')
  const overrides=resolveOverrides(index.folders,options.overrides,cache.summary?.overrides)
  await organize(index,overrides,signal)
  const before=await previousFiles(cache,signal)
  const oldTypes=new Map(cache.summary?.modules.map(m=>[m.path,m.type]))
  const newTypes=new Map(index.modules.map(m=>[m.path,m.type]))
  const changes={added:[],modified:[],deleted:[]},changed=[],tokens=new WeakMap()
  let count=0
  for(const file of index.files){
    const old=before.get(file.name)
    const same=old?.version===file.version&&old.kind===file.kind&&old.module===file.module&&
      oldTypes.get(old.module)===newTypes.get(file.module)
    if(!old)changes.added.push(file.name)
    else if(!same)changes.modified.push(file.name)
    if(same&&!refresh){
      index.stats.reused++
      tokens.set(file,old.token)
    }else changed.push(file)
    before.delete(file.name)
    if(++count%1024===0){await pause();signal?.throwIfAborted()}
  }
  // An inaccessible subtree is not proof of deletion. Keep the last complete
  // snapshot intact so a transient permission failure cannot erase the cache.
  if(index.complete)changes.deleted=[...before.keys()].sort(compare)
  index.changes=changes
  index.updated=Date.now()
  signal?.throwIfAborted()
  if(index.complete)await publish(cache,index,changed,tokens,signal)
  return Object.assign(index,analysisCache(cache,tokens,signal))
}

export async function indexProject(path,options={}){
  options.signal?.throwIfAborted()
  let root
  try{root=await canonicalRoot(path)}
  catch(e){throw issue(e.code||'EIO','项目目录不可用，请检查访问权限、链接和路径')}
  const key=JSON.stringify([options.db?.base,options.scope??'',root])
  const previous=ongoing.get(key)
  const current=(previous||Promise.resolve()).catch(()=>{}).then(()=>build(root,options))
  ongoing.set(key,current)
  try{return await current}
  finally{if(ongoing.get(key)===current)ongoing.delete(key)}
}
