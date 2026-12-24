import {createHash} from 'node:crypto'
import {createReferences,dependencyGraph} from './project-impact.js'
import {operations} from './browser-journey.js'
import {designEvidence} from './browser-design.js'
import {projectTextChunks} from './project-index.js'
import {redact} from './team-generation.js'

const kinds={
  create:/\b(create|post|insert|add)\b|新增|创建|新建/i,
  detail:/\b(detail|result|getbyid|fetchone)\b|详情|查看/i,
  edit:/\b(edit|put|patch|update)\b|编辑|更新|修改/i,
  search:/\b(search|keyword|query|filter|like|includes)\b|模糊|检索|搜索|查询/i,
  page:/page|offset|limit|下一页|分页|翻页/i,
  delete:/\b(delete|destroy|remove)\b|删除/i
}
export const detected=text=>operations.filter(k=>kinds[k].test(text))
const sha=()=>createHash('sha256')
const finish=h=>h.digest('hex').slice(0,20)

// Preserve the old digest of matching lines joined by LF. A very long
// single line may match an operation only at its end. Fork the hashes
// until the newline so it need never be held in memory.
function operationHashes(){
  const groups=new Map()
  let carry='',long
  function append(part,last){
    if(!long)long={keys:new Set(),tail:'',hashes:new Map(operations.map(k=>[k,groups.get(k)?.copy().update('\n')||sha()]))}
    for(const k of detected(long.tail+part))long.keys.add(k)
    for(const hash of long.hashes.values())hash.update(part)
    long.tail=part.slice(-24)
    if(last){
      for(const k of long.keys)groups.set(k,long.hashes.get(k))
      long=undefined
    }
  }
  function visit(text){
    const lines=(carry+text).split('\n')
    carry=lines.pop()
    for(const line of lines){
      if(long){append(line,true);continue}
      for(const k of detected(line)){
        if(groups.has(k))groups.get(k).update('\n')
        else groups.set(k,sha())
        groups.get(k).update(line)
      }
    }
    if(carry.length>65536){append(carry,false);carry=''}
  }
  return {visit,finish(){
    visit('\n')
    return Object.fromEntries(Array.from(groups,([k,h])=>[k,finish(h)]))
  }}
}

const hook=/data-testid|<button|@(?:RestController|RequestMapping|GetMapping|PostMapping|Service|Mapper)|(?:router|app|server|http|axios)\.(?:get|post|delete|put|patch)\(|\/api\/|wx\.request|Scenario:|响应包含字段|页面显示/i
// Rank individual pieces, not entire files. A late handler in a large
// generated controller can be the best excerpt for this request.
function sampler(terms){
  const selected=[],matches=new Set()
  const width=1024
  let length=0,tail='',small='',hidden=false
  function visit(text){
    const size=text.length
    if(length+size<=width*4)small+=text
    else small=''
    // Redaction of an assignment extends to the end of its line, even
    // when the rest of the value arrives in a later chunk.
    if(hidden){
      text=text.replace(/^[^\r\n]*/,'')
      if(!text){length+=size;return}
    }
    const clean=redact(tail+text),lower=clean.toLowerCase()
    hidden=clean.lastIndexOf('[已隐藏]')>Math.max(clean.lastIndexOf('\n'),clean.lastIndexOf('\r'))
    for(let i=0;i<clean.length;i+=width){
      // Look ahead for a keyword split across panels. Keep its context at
      // the start of the panel, where even a short model prompt sees it.
      const view=lower.slice(i,i+width+128)
      const anchor=view.search(hook)
      let score=anchor>=0?3:0,first=-1
      for(const term of terms){
        const at=view.indexOf(term)
        if(at<0)continue
        if(first<0||at<first)first=at
        matches.add(term)
        score+=4
      }
      if(selected.length===4&&score<=selected.at(-1).score)continue
      const start=Math.max(0,i+Math.max(0,first<0?anchor:first)-128)
      const at=length-tail.length+start,part=clean.slice(start,start+width)
      const near=selected.findIndex(p=>Math.abs(p.at-at)<width/2)
      if(near!==-1){
        const old=selected[near]
        if(old.score>score||old.score===score&&old.part.length>=part.length)continue
        selected.splice(near,1)
      }
      selected.push({score,part,at})
      selected.sort((a,b)=>b.score-a.score)
      if(selected.length>4)selected.pop()
    }
    length+=size
    tail=hidden?'':clean.slice(-256)
  }
  return {visit,finish(){
    const partial=length>width*4
    const text=partial?selected.map(x=>x.part).join('\n…\n'):redact(small)
    return {text:Buffer.from(text).toString(),partial,score:matches.size*4}
  }}
}

export async function analyzeFile(root,file,terms,signal){
  const hash=sha(),parts=operationHashes(),sample=sampler(terms)
  const parser=designEvidence({name:file.name,doc:file.kind==='doc',test:file.kind==='test'})
  const markers=new Set(),references=createReferences(file)
  let mini=/\.(?:wxml|wxss|axml|swan|ttml)$/i.test(file.name)||/(?:^|\/)(?:miniprogram|mini-program|uni_modules)\//i.test(file.name)
  let ui=/\.(html?|[jt]sx|n?vue|uvue|svelte|astro)$/i.test(file.name),service=false,server=false
  function visit(text,end){
    parser.visit(text,end)
    mini||=/\bwx\.(?:request|navigateTo|switchTab)\s*\(/.test(text)
    ui||=/data-testid|document\.|useState|<button\b/.test(text)
    service||=/createServer|(?:router|app|server)\.(?:get|post|put|delete)|@(?:RestController|RequestMapping|Service)|Http(?:Post|Get)|req\.method|urlpatterns|@app\.|\/api\/|HandleFunc/.test(text)
    server||=/createServer|(?:router|app|server)\.(?:get|post|put|delete|patch)|@(?:RestController|RequestMapping)|req\.method/.test(text)
    for(const [,id] of text.matchAll(/data-testid\s*=\s*['"]([\w-]{1,128})['"]/g))if(redact(id)===id)markers.add(id)
  }
  let pending=''
  for await(const text of projectTextChunks(root,file,{signal})){
    hash.update(text)
    parts.visit(text)
    sample.visit(text)
    references.visit(text)
    pending+=text
    if(pending.length>8192){
      const end=pending.length-4096
      visit(pending,end)
      pending=pending.slice(end)
    }
  }
  visit(pending,pending.length)
  const evidence=parser.finish()
  // Detach regex captures from the large input strings that back them.
  const facts={hash:finish(hash),parts:parts.finish(),ui,mini,service,server,markers:[...markers],references:references.finish(),evidence}
  return {facts:structuredClone(facts),excerpt:sample.finish()}
}

export async function fileExcerpt(root,file,terms,signal){
  const sample=sampler(terms)
  for await(const text of projectTextChunks(root,file,{signal}))sample.visit(text)
  return sample.finish()
}

// Resolve evidence again after every update, including deleted and renamed
// targets. Only the importer names are needed to propagate impact through
// cycles. This never executes the repository's resolver or build scripts.
export function linkSources(sources,changed,baseline,files){
  const records=new Map(sources.filter(s=>!s.doc).map(s=>[s.name,s.references.refs]))
  const graph=dependencyGraph(sources,records)
  const reverse=new Map()
  for(const s of sources){
    s.dependencies=(graph.get(s.name)||[]).map(edge=>edge.to)
    if(s.dependencies.length)files[s.name].dependencies=s.dependencies
    // Replacing an endpoint may break the old edge. Keep both sets of
    // callers for impact, but expose only live dependencies on sources.
    for(const path of new Set([...s.dependencies,...(baseline[s.name]?.dependencies||[])])){
      if(!reverse.has(path))reverse.set(path,[])
      reverse.get(path).push(s.name)
    }
    delete s.references
  }
  const seen=new Set(changed),affected=[]
  for(const name of seen){
    for(const upstream of reverse.get(name)||[])if(!seen.has(upstream)){
      seen.add(upstream)
      affected.push(upstream)
    }
  }
  const byName=new Map(sources.map(s=>[s.name,s]))
  for(const path of affected)byName.get(path).affected=true
  for(const s of sources){
    for(const name of s.dependencies){
      const dependency=byName.get(name)
      if(!dependency)continue
      dependency.score=Math.max(dependency.score,s.directScore*0.7)
      s.score=Math.max(s.score,dependency.directScore*0.7)
    }
  }
  return affected
}
