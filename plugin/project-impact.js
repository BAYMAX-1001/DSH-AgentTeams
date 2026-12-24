import {posix} from 'node:path'
import {setImmediate as yieldTurn} from 'node:timers/promises'
import {need} from './store.js'
import {safeForRecall} from './group-memory.js'
import {locateProject,projectLayer,projectPath} from './project-locator.js'
import {projectTextChunks} from './project-index.js'

const cacheKey='context-v1'
export const browserAnalysisKey='browser-v1'
const stem=name=>name.replace(/\.[^./]+$/,'')
const asRoute=value=>value.replace(/\$\{[^}/]+\}|\{[^}/]+\}|:\w+/g,'*').replace(/\/+/g,'/').replace(/\/$/,'')
const codeFile=file=>file.kind!=='doc'&&(file.kind!=='config'||/\.xml$/i.test(file.name))

// Cache only bounded structural references. Never persist source snippets,
// query strings, external addresses, or tool-supplied file paths.
export function createReferences(file){
  const refs=new Set(),layer=projectLayer(file)
  let partial=false,tail='',prefix=''
  function add(type,value){
    if(!value||value.length>240||!safeForRecall(value))return
    if(type==='import'&&!projectPath(value.replace(/^(?:(?:\.{1,2}|[@~])\/)+/,'')))return
    if(refs.size>=500){partial=true;return}
    refs.add(type+' '+value)
  }
  function visit(chunk){
    const source=tail+chunk
    tail=source.slice(-512)
    if(partial)return
    const text=source.replace(/^[ \t]*(?:\/\/|#|--).*$/gm,'')
    for(const [,path] of text.matchAll(/(?:\b(?:from|import|require|include|include_once|require_once)\s*(?:\(\s*)?|\bsrc\s*=\s*)['"]((?:\.{1,2}|[@~])\/[./\w\p{L}@+-]{1,230})['"]/gu))
      add('import',path)
    for(const [,mod] of text.matchAll(/^[ \t]*(?:from|import|using)\s+([.\w]{2,200})/gm))
      add('package',mod)
    if(/\.(?:java|kt|cs|php|go|py|xml)$/i.test(file.name)){
      if(/\.xml$/i.test(file.name)){
        const mapper=/<mapper\s+namespace\s*=\s*['"]([\w.]+)['"]/.exec(text)?.[1]
        if(mapper)add('mapper',mapper.split('.').at(-1))
      }else for(const [symbol] of text.matchAll(/\b[A-Z]\w{0,94}(?:Service(?:Impl)?|Repository|Dao|DAO|Mapper|Manager|Controller|Handler|Client|Model|DTO)\b/g))add('type',symbol)
    }
    for(const [,table] of text.matchAll(/\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?["\x60\[]?(?:\w+\.)?(\w+)/ig))add('table',table.toLowerCase())
    if(/\.(?:sql|xml)$/i.test(file.name)||/\b(?:select|insert|update|delete|join|alter\s+table)\b/i.test(text)){
      for(const [,table] of text.matchAll(/\b(?:from|join|insert\s+into|update|alter\s+table)\s+["\x60\[]?(?:\w+\.)?(\w+)/ig))add('sql',table.toLowerCase())
    }
    if(layer!=='test'&&layer!=='frontend'){
      const base=/@(?:Controller|RequestMapping)\s*\(\s*(?:(?:value|path)\s*=\s*)?["']([/\w.{}:-]+)["']/.exec(text)?.[1]
      if(base){prefix=base;add('endpoint',asRoute('/'+prefix))}
      for(const [,path] of text.matchAll(/@(?:Get|Post|Put|Patch|Delete)(?:Mapping)?\s*\(\s*(?:(?:value|path)\s*=\s*)?['"]([/\w.{}:-]+)['"]/gi))
        add('endpoint',asRoute('/'+prefix+'/'+path))
      for(const [,path] of text.matchAll(/(?:\b(?:app|server|router|route|fastify|api)\.(?:get|post|put|delete|patch|route|all)|\bHandleFunc)\s*\(\s*['"\x60](\/[/\w.{}:-]*)['"\x60]/ig))
        add('endpoint',asRoute(path))
    }
    for(const [,path] of text.matchAll(/(?:\b(?:fetch|request|axios(?:\.\w+)?|(?:api|http|client)\.(?:get|post|put|delete|patch))\s*\(\s*|\burl\s*:\s*)['"\x60](\/[/\w.{}$:-]+)(?=["'\x60?])/ig))
      add('http',asRoute(path))
    for(const [,path] of text.matchAll(/['"\x60](\/api\/[/\w.{}$:-]+)(?=["'\x60?])/ig))
      add('http',asRoute(path))
  }
  return {visit,finish:()=>({refs:[...refs],partial})}
}
async function extract(index,file,signal){
  const reader=createReferences(file)
  for await(const chunk of projectTextChunks(index.root,file,{signal})){
    signal?.throwIfAborted()
    reader.visit(chunk)
  }
  return reader.finish()
}

// Resolve against the current manifest, including on cache hits. Adding a
// previously missing module or deleting a target can change unchanged callers.
export function dependencyGraph(files,records){
  const names=new Set(files.map(f=>f.name)),definitions=new Map(),edges=new Map()
  function define(key,name){
    const list=definitions.get(key)||[]
    list.push(name)
    definitions.set(key,list)
  }
  for(const {name} of files){
    const path=stem(name),base=posix.basename(path)
    define('path '+path,name)
    if(!/\.xml$/i.test(name))define('type '+base,name)
    if(base.endsWith('ServiceImpl'))define('impl '+base.slice(0,-4),name)
    for(const entry of records.get(name)||[]){
      if(/^(?:endpoint|table|mapper) /.test(entry))define(entry,name)
    }
  }
  for(const {name,module} of files){
    const out=new Map()
    function link(to,kind){
      if(to&&to!==name&&!out.has(to))out.set(to,{from:name,to,kind})
    }
    function unique(key){
      const options=definitions.get(key)||[]
      if(options.length===1)return options[0]
      if(!module||module==='.')return
      const local=options.filter(p=>p.startsWith(module+'/'))
      if(local.length===1)return local[0]
    }
    const base=posix.basename(stem(name))
    if(!/\.xml$/i.test(name)){
      link(unique('mapper '+base),'mapper')
      link(unique('impl '+base),'implementation')
    }
    for(const entry of records.get(name)||[]){
      const [kind,ref]=entry.split(' ')
      if(kind==='import'){
        const rel=ref.startsWith('.')?posix.join(posix.dirname(name),ref):posix.join(module||'','src',ref.slice(2))
        link(names.has(rel)?rel:unique('path '+rel)||unique('path '+rel+'/index')||
          (/\.[cm]?js$/.test(rel)&&unique('path '+stem(rel))),kind)
      }else if(kind==='package'){
        const path=ref.replace(/^\.+/,'').replaceAll('.','/')
        link(unique('path '+posix.join(posix.dirname(name),path))||unique('path '+path)||unique('type '+posix.basename(path)),kind)
      }else if(kind==='type')link(unique(entry),kind)
      else if(kind==='http')link(unique('endpoint '+ref),kind)
      else if(kind==='sql')link(unique('table '+ref),kind)
    }
    if(out.size)edges.set(name,[...out.values()])
  }
  return edges
}

export async function projectImpact(index,{query='',file,limit=20,signal,guard}={}){
  signal?.throwIfAborted()
  const files=index.files.filter(f=>projectPath(f.name)&&codeFile(f))
  const byName=new Map(files.map(f=>[f.name,f]))
  if(file!=null)need(byName.has(file),'请选择当前仓库索引中的代码、数据库或测试文件')
  const targets=file?[file]:locateProject({files,modules:index.modules},query,{limit:3}).matches.map(f=>f.name)
  const records=new Map(),coverage={files:files.length,analyzed:0,reused:0,skipped:0,partial:index.complete===false}
  if(targets.length)try{
    for(const [i,source] of files.entries()){
      if(i%64===0){await yieldTurn();guard?.()}
      signal?.throwIfAborted()
      let data=index.getAnalysis(source,cacheKey)??index.getAnalysis(source,browserAnalysisKey)?.references
      if(data)coverage.reused++
      else{
        try{data=await extract(index,source,signal)}
        catch{signal?.throwIfAborted();coverage.skipped++;continue}
        await index.setAnalysis(source,cacheKey,data)
      }
      records.set(source.name,data.refs)
      coverage.analyzed++
      if(data.partial)coverage.partial=true
    }
  }finally{await index.flushAnalysis()}
  guard?.()
  signal?.throwIfAborted()
  const edges=dependencyGraph(files,records),reverse=new Map()
  for(const list of edges.values())for(const edge of list){
    if(!reverse.has(edge.to))reverse.set(edge.to,[])
    reverse.get(edge.to).push(edge)
  }
  const dependencies=targets.flatMap(name=>edges.get(name)||[])
  const dependents=targets.flatMap(name=>reverse.get(name)||[])
  const seen=new Set(targets),queue=targets.map(name=>({name,distance:0})),affected=[],tests=[]
  for(const {name,distance} of queue){
    for(const {from} of reverse.get(name)||[]){
      if(seen.has(from))continue
      seen.add(from)
      const layer=projectLayer(byName.get(from)),item={name:from,layer,distance:distance+1}
      if(layer==='test')tests.push(from)
      affected.push(item)
      queue.push(item)
    }
  }
  coverage.partial||=coverage.analyzed<coverage.files||[dependencies,dependents,affected,tests].some(a=>a.length>limit)
  return {targets,dependencies:dependencies.slice(0,limit),dependents:dependents.slice(0,limit),
    affected:affected.slice(0,limit),tests:tests.slice(0,limit),coverage}
}
