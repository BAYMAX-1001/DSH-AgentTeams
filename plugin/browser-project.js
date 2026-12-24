import {createHash} from 'node:crypto'
import {relative,resolve} from 'node:path'
import {setImmediate as yieldTurn} from 'node:timers/promises'
import {buildDesign} from './browser-design.js'
import {operations,labels} from './browser-journey.js'
import {analyzeFile,detected,fileExcerpt,linkSources} from './project-analysis.js'
import {canonicalRoot,indexProject} from './project-index.js'
import {locateProject,projectLayer,queryTerms} from './project-locator.js'
import {browserAnalysisKey as cacheKey} from './project-impact.js'
import {need} from './store.js'

const digest=text=>createHash('sha256').update(text).digest('hex').slice(0,20)
function version(names,files,requirement){
  const hash=createHash('sha256').update('[')
  for(const [i,name] of names.entries()){
    if(i)hash.update(',')
    hash.update(JSON.stringify([name,files[name].hash]))
  }
  return hash.update(']').update(requirement).digest('hex').slice(0,20)
}
function compare(names,files,baseline){
  const removed=Object.keys(baseline).filter(n=>!Object.hasOwn(files,n)).sort()
  const changed=names.filter(n=>files[n].hash!==baseline[n]?.hash).concat(removed)
  const impact=new Set()
  if(Object.keys(baseline).length){
    for(const name of changed){
      const keys=operations.filter(k=>files[name]?.parts[k]!==baseline[name]?.parts?.[k])
      for(const key of !files[name]||!keys.length?operations:keys)impact.add(key)
    }
  }
  return {changed,impact}
}

// This is only an in-memory working set for model requests. All selected
// files contribute full fingerprints and evidence, including evicted files.
function excerpts(index,terms,signal,analysis){
  const held=new Map(),files=new WeakMap()
  let length=0
  const capacity=512*1024
  function keep(source,sample){
    source.text=sample.text
    source.partial=sample.partial
    held.set(source,sample.text.length)
    length+=sample.text.length
    analysis.excerpted++
  }
  return {
    put(source,file,sample){
      files.set(source,file)
      if(sample&&length+sample.text.length<=capacity)keep(source,sample)
    },
    async get(source){
      signal?.throwIfAborted()
      const file=files.get(source)
      need(file,'文件不属于本次分析范围')
      if(held.has(source))return source.text
      const sample=await fileExcerpt(index.root,file,terms,signal)
      while(length+sample.text.length>capacity&&held.size){
        const [other,size]=held.entries().next().value
        held.delete(other)
        other.text=''
        other.partial=true
        length-=size
      }
      keep(source,sample)
      return sample.text
    }
  }
}
export async function scanProject(root,requirement='',baseline={},options={}){
  const {signal}=options
  signal?.throwIfAborted()
  const index=options.index||await indexProject(root,options)
  if(relative(resolve(root),index.root))need(!relative(await canonicalRoot(root),index.root),'仓库路径已变化，请重新识别')
  const modules=options.modules==null?null:new Set(options.modules)
  const included=new Set(options.includeNames)
  const selected=index.files.filter(f=>!f.binary&&(f.kind==='code'?(!modules||modules.has(f.module)):
    (f.kind==='doc'||f.kind==='test')&&(!modules||included.has(f.name))))
  const terms=queryTerms(requirement),query=digest(JSON.stringify(terms))
  const matches=locateProject({files:selected,modules:index.modules},requirement,{limit:Infinity}).matches
  const priorities=new Map(matches.map(x=>[x.name,x.score]))
  const priority=file=>(priorities.get(file.name)||0)+Number(included.has(file.name))*250
  selected.sort((a,b)=>priority(b)-priority(a))
  const types=new Map(index.modules.map(m=>[m.path,m.type]))
  const analysis={analyzed:0,reused:0,excerpted:0,affected:[],diagnostics:[],partialReferences:0}
  const samples=excerpts(index,terms,signal,analysis)
  const files={},sources=[],warnings=[]
  try{
    for(const [i,file] of selected.entries()){
      if(i&&i%128===0)await yieldTurn()
      signal?.throwIfAborted()
      const {name,kind,module}=file
      let facts=index.getAnalysis?.(file,cacheKey),excerpt
      if(facts)analysis.reused++
      else{
        let result
        try{result=await analyzeFile(index.root,file,terms,signal)}
        catch(e){
          signal?.throwIfAborted()
          if(!['ESECRET','EBINARY','EACCES','EPERM','EBUSY','ENOENT'].includes(e.code))throw e
          analysis.diagnostics.push({path:name,code:e.code})
          continue
        }
        analysis.analyzed++
        excerpt=result.excerpt
        facts={...result.facts,query,score:excerpt.score}
        await index.setAnalysis?.(file,cacheKey,facts)
      }
      const type=types.get(module),hint=projectLayer(file)
      const layer=hint==='code'&&['frontend','backend'].includes(type)?type:hint
      const mini=facts.mini||type==='miniapp'
      const ui=!mini&&(facts.ui||!facts.server&&(type==='frontend'||layer==='frontend'))
      const service=facts.service||type==='backend'||layer==='backend'||layer==='business'
      const hints=query!==facts.query&&terms.length?JSON.stringify([facts.evidence,facts.markers]).toLowerCase():''
      const directScore=priority(file)+(query===facts.query?facts.score:terms.filter(k=>hints.includes(k)).length*4)
      const source={name,kind,module,layer,ui,service,mini,test:kind==='test',doc:kind==='doc',
        hash:facts.hash,server:facts.server,markers:facts.markers,evidence:facts.evidence,references:facts.references,
        text:'',partial:true,score:directScore,directScore}
      if(facts.references.partial)analysis.partialReferences++
      samples.put(source,file,excerpt)
      sources.push(source)
      files[name]={hash:facts.hash,parts:facts.parts}
    }
  }finally{await index.flushAnalysis?.()}
  signal?.throwIfAborted()
  const names=Object.keys(files).sort()
  const {changed,impact}=compare(names,files,baseline)
  sources.sort((a,b)=>a.name.localeCompare(b.name))
  analysis.affected=linkSources(sources,changed,baseline,files)
  const front=[],back=[],marks=new Set(),reused=new Set(),endpoints=new Map()
  for(const source of sources){
    const {name,ui,service,server,mini,markers,evidence}=source
    if(source.affected)source.score+=2
    for(const id of markers)marks.add(id)
    if(source.test||source.doc){
      for(const key of Object.keys(files[name].parts))reused.add(key)
      continue
    }
    if(ui||mini)front.push(name)
    if(service&&!ui||server)back.push(name)
    for(const [route] of evidence.routes)if(route.startsWith('/api/')&&!route.endsWith('/:id'))
      endpoints.set(route,(endpoints.get(route)||0)+(ui?1:2))
  }
  const required=/增删改查|全量|完整|crud/i.test(requirement)?operations:detected(requirement)
  const steps=operations.filter(k=>!required.length&&!impact.size||k==='create'||required.includes(k)||impact.has(k)||reused.has(k))
  const api=[...endpoints].sort((a,b)=>b[1]-a[1])[0]?.[0]||''
  const limited=index.complete===false||analysis.diagnostics.length>0
  if(analysis.diagnostics.length)warnings.push(analysis.diagnostics.length+' 个文件含敏感内容、非文本或不可读，未用于验收。')
  if(analysis.partialReferences)warnings.push(analysis.partialReferences+' 个文件的依赖关系需进一步核对。')
  const plan={front,back,api,markers:[...marks],limited,changed,count:names.length,hash:version(names,files,requirement),
    steps,required,titles:steps.map(k=>labels[k])}
  plan.design=buildDesign(sources,plan,requirement)
  plan.design.uncovered=required.filter(k=>!plan.design.resources.some(r=>r.ops.includes(k))).map(k=>labels[k])
  plan.api=plan.design.resources[0]?.list||api
  return {files,plan,sources,index,analysis,warnings,excerpt:samples.get}
}
