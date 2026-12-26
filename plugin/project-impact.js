import {posix} from 'node:path'
import {setImmediate as yieldTurn} from 'node:timers/promises'
import {need} from './store.js'
import {safeForRecall} from './group-memory.js'
import {locateProject,projectLayer,projectPath} from './project-locator.js'
import {projectTextChunks} from './project-index.js'
import {impactGraph} from './project-graph.js'
import {recallRanker} from './project-recall.js'

export const cacheKey='context-v2'
export const browserAnalysisKey='browser-v2'
const stem=name=>name.replace(/\.[^./]+$/,'')
const asRoute=value=>value.replace(/\$\{[^}/]+\}|\{[^}/]+\}|:\w+/g,'*').replace(/\/+/g,'/').replace(/\/$/,'')
const codeFile=file=>file.kind!=='doc'&&(file.kind!=='config'||/\.xml$/i.test(file.name))

// Cache only bounded structural references. Never persist source snippets,
// query strings, external addresses, or tool-supplied file paths.
export function createReferences(file){
  const refs=new Set(),layer=file.role==='frontend'?'frontend':projectLayer(file)
  let partial=false,tail='',prefix='',dynamic=false
  function add(type,value){
    if(!value||value.length>240||!safeForRecall(value))return
    if(type==='import'&&!projectPath(value.replace(/^(?:(?:\.{1,2}|[@~])\/)+/,'')))return
    if(refs.size>=500){partial=true;return}
    refs.add(type+' '+value)
  }
  function route(kind,verb,path){
    if(!path||path.startsWith('//')||path.includes('..'))return
    const normalized=asRoute('/'+path)
    if(normalized)add(kind,(verb||'*').toUpperCase()+' '+normalized)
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
    for(const [,table] of text.matchAll(/(?:@Table(?:Name)?\s*\(\s*(?:name\s*=\s*)?|__tablename__\s*=\s*)["'](\w+)["']/g))
      add('sql',table.toLowerCase())
    if(layer!=='test'&&layer!=='frontend'){
      const base=/@(?:Controller|RequestMapping)\s*\(\s*(?:(?:value|path)\s*=\s*)?["']([/\w.{}:-]+)["']/.exec(text)?.[1]||
        /\bAPIRouter\s*\(\s*prefix\s*=\s*["']([/\w.{}:-]+)["']/.exec(text)?.[1]
      if(base)prefix=base.replace(/\/$/,'')
      for(const [,verb,path] of text.matchAll(/@(Get|Post|Put|Patch|Delete)(?:Mapping)?\b(?:\s*\(\s*(?:(?:value|path)\s*=\s*)?['"]([/\w.{}:-]*)['"]|(?!\s*\())/g))
        route('endpoint',verb,[prefix,path].filter(Boolean).join('/'))
      for(const [,verb,path] of text.matchAll(/(?:\b(?:app|server|router|route|fastify|api)\.(get|post|put|delete|patch|route|all)|\bHandleFunc)\s*\(\s*['"\x60](\/[/\w.{}:-]*)['"\x60]/ig))
        route('endpoint',/^(route|all)$/i.test(verb)?null:verb,prefix+path)
    }
    const requests=/(?:\b(fetch|request|axios|(?:axios|http|client|requests|api)\.(get|post|put|delete|patch))\s*\(\s*|\burl\s*:\s*)['"\x60](\/(?!\/)[/\w.{}$:-]+)(?:\?[^'"\x60\r\n]{0,192})?['"\x60]/ig
    for(const match of text.matchAll(requests)){
      const [,call,verb,path]=match
      const options=text.slice(match.index+match[0].length,match.index+match[0].length+180)
      const method=verb||/^\s*,\s*\{?[^{};)]{0,120}\bmethod\s*:\s*['"](get|post|put|delete|patch)['"]/i.exec(options)?.[1]
      route('http',method||(call==='fetch'?'GET':null),path)
    }
    if(layer==='test'){
      for(const [,verb,path] of text.matchAll(/\b(get|post|put|delete|patch)\s*\(\s*['"\x60](\/[/\w.{}$:-]+)(?=["'\x60?])/ig))
        route('http',verb,path)
    }
    dynamic||=/\b(?:fetch|request|axios\.\w+)\s*\(\s*[\w$]/.test(text)
  }
  return {visit,finish:()=>({refs:[...refs],partial,dynamic})}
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
export function dependencyGraph(files,records,issues){
  const definitions=new Map(),edges=new Map()
  function define(key,file){
    if(!definitions.has(key))definitions.set(key,[])
    definitions.get(key).push(file)
  }
  // Only HTTP endpoints can bridge separately registered repositories.
  const scoped=(repo,key)=>key.startsWith('endpoint ')?key:(repo||'')+'\0'+key
  for(const file of files){
    const {id=file.name,name,repo}=file
    const path=stem(name),base=posix.basename(path)
    define(scoped(repo,'file '+name),file)
    define(scoped(repo,'path '+path),file)
    if(!/\.xml$/i.test(name))define(scoped(repo,'type '+base),file)
    if(base.endsWith('ServiceImpl'))define(scoped(repo,'impl '+base.slice(0,-4)),file)
    for(const entry of records.get(id)||[]){
      if(/^(?:endpoint|table|mapper) /.test(entry))define(scoped(repo,entry),file)
      if(entry.startsWith('endpoint '))define('endpoint ANY '+entry.split(' ')[2],file)
    }
  }
  for(const {name,module,repo,id=name} of files){
    const out=new Map()
    function warn(reason){issues?.set(id,reason)}
    function link(to,kind,evidence,confidence='medium'){
      if(to&&to!==id&&!out.has(to))out.set(to,{from:id,to,kind,...issues&&{evidence,confidence}})
    }
    function unique(key){
      const options=definitions.get(scoped(repo,key))||[]
      let match=options[0]
      if(options.length>1){
        const local=options.filter(f=>repo===f.repo&&module&&module!=='.'&&module===f.module)
        const pool=local.length?local:options
        match=pool[0]
        if(pool.some(f=>f!==match)){warn('存在多个同名定义，未自动选择。');return}
      }
      return match?.id??match?.name
    }
    const base=posix.basename(stem(name))
    if(!/\.xml$/i.test(name)){
      link(unique('mapper '+base),'mapper','映射命名空间 '+base)
      link(unique('impl '+base),'implementation','实现类 '+base+'Impl')
    }
    for(const entry of records.get(id)||[]){
      const [kind,ref,path]=entry.split(' ')
      if(kind==='import'){
        const rel=ref.startsWith('.')?posix.join(posix.dirname(name),ref):posix.join(module||'','src',ref.slice(2))
        link(unique('file '+rel)||unique('path '+rel)||unique('path '+rel+'/index')||
          (/\.[cm]?js$/.test(rel)&&unique('path '+stem(rel))),kind,'导入 '+ref,'high')
      }else if(kind==='package'){
        const target=ref.replace(/^\.+/,'').replaceAll('.','/')
        link(unique('path '+posix.join(posix.dirname(name),target))||unique('path '+target)||unique('type '+posix.basename(target)),kind,'包引用 '+ref)
      }else if(kind==='type')link(unique(entry),kind,'类型引用 '+ref)
      else if(kind==='http'){
        const exact=ref!=='*'&&unique('endpoint '+ref+' '+path)
        const match=exact||unique('endpoint '+(ref==='*'?'ANY':'*')+' '+path)
        if(!match)warn('请求未匹配唯一的路由，请核对方法、路径和网关前缀。')
        link(match,kind,(ref==='*'?'方法待核实':ref)+' '+path,exact&&!path.includes('*')?'high':'medium')
      }else if(kind==='sql')link(unique('table '+ref),kind,'数据表 '+ref,'high')
    }
    if(out.size)edges.set(id,[...out.values()])
  }
  return edges
}

export async function projectImpact(index,{query='',file,limit=20,signal,guard,repo}={}){
  signal?.throwIfAborted()
  const files=index.files.filter(f=>projectPath(f.name)&&codeFile(f))
  const byName=new Map(files.map(f=>[f.name,f]))
  if(file!=null)need(byName.has(file),'请选择当前仓库索引中的代码、数据库或测试文件')
  const targets=file?[file]:locateProject({files,modules:index.modules},query,{limit:3}).matches.map(f=>f.name)
  const records=new Map(),issues=new Map(),coverage={files:files.length,analyzed:0,reused:0,skipped:0,partial:index.complete===false}
  if(targets.length||query.trim())try{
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
      if(data.dynamic)issues.set(source.name,'存在动态请求，无法静态确认目标。')
      coverage.analyzed++
      if(data.partial)coverage.partial=true
    }
  }finally{await index.flushAnalysis()}
  guard?.()
  signal?.throwIfAborted()
  if(!targets.length&&query.trim()){
    const ranker=recallRanker(query)
    const scored=[]
    for(const [name,refs] of records){
      const score=ranker.rank('',refs.filter(r=>/^(?:endpoint|http|table|sql) /.test(r)).join('\n')).score
      if(score)scored.push({name,score})
    }
    targets.push(...scored.sort((a,b)=>b.score-a.score).slice(0,3).map(x=>x.name))
  }
  const edges=dependencyGraph(files.filter(f=>records.has(f.name)),records,issues),reverse=new Map()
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
  const graph=impactGraph(index,targets,edges,reverse,issues,records,coverage,limit,repo)
  const legacy=rows=>rows.slice(0,limit).map(({from,to,kind})=>({from,to,kind}))
  return {targets,dependencies:legacy(dependencies),dependents:legacy(dependents),
    affected:affected.slice(0,limit),tests:tests.slice(0,limit),coverage,graph}
}
