import {opendir,readFile,lstat} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {buildDesign} from './browser-design.js'
import {operations,labels} from './browser-journey.js'

const kinds={
  create:/\b(create|post|insert|add)\b|新增|创建|新建/i,
  detail:/\b(detail|result|getbyid|fetchone)\b|详情|查看/i,
  edit:/\b(edit|put|patch|update)\b|编辑|更新|修改/i,
  search:/\b(search|keyword|query|filter|like|includes)\b|模糊|检索|搜索|查询/i,
  page:/page|offset|limit|下一页|分页|翻页/i,
  delete:/\b(delete|destroy|remove)\b|删除/i
}
const detected=text=>operations.filter(k=>kinds[k].test(text))
const digest=text=>createHash('sha256').update(text).digest('hex').slice(0,20)
export async function scanProject(root,requirement='',baseline={}){
  const files={},sources=[],front=[],back=[],endpoints=new Map(),marks=new Set(),changed=new Set()
  let bytes=0,limited=false,visited=0
  async function walk(dir,path='',depth=0){
    for await(const entry of await opendir(dir)){
      if(++visited>4000||bytes>=8*1024*1024){limited=true;return}
      if(entry.name.startsWith('.')||entry.isSymbolicLink()||/^(?:node_modules|vendor|dist|target|build|coverage|__pycache__|deliverables|out)$/i.test(entry.name))continue
      const name=path+entry.name,full=join(dir,entry.name)
      if(entry.isDirectory()&&depth<16){await walk(full,name+'/',depth+1);continue}
      if(entry.isDirectory())limited=true
      if(!entry.isFile()||!/\.(?:[cm]?[jt]sx?|wxml|html?|vue|svelte|java|py|go|cs|php|kt|rb|mdx?|feature)$/i.test(name)||/\.min\./.test(name))continue
      const meta=await lstat(full)
      if(!meta.isFile()||meta.nlink!==1||meta.size>384000)continue
      bytes+=meta.size
      const text=await readFile(full,'utf8')
      const test=/(?:^|\/)(?:tests?|__tests__|specs?|e2e|cypress|playwright)(?:\/|_)|(?:\.test|\.spec|_test|Test)\.|\.feature$/i.test(name)
      const doc=!test&&/\.mdx?$/i.test(name)
      const mini=/\.wxml$/i.test(name)||/(?:^|\/)(?:miniprogram|mini-program|uni_modules)\//i.test(name)||/\bwx\.(?:request|navigateTo|switchTab)\s*\(/.test(text)
      const ui=!mini&&(/\.(html?|[jt]sx|vue|svelte)$/i.test(name)||/data-testid|document\.|useState/.test(text))
      const service=/createServer|(?:router|app|server)\.(?:get|post|put|delete)|@(?:RestController|RequestMapping)|Http(?:Post|Get)|req\.method|urlpatterns|@app\.|\/api\/|HandleFunc/.test(text)
      sources.push({name,text,ui,service,test,doc,mini})
      if((ui||mini)&&!test&&!doc)front.push(name)
      if(!test&&!doc&&(service&&!ui||/createServer/.test(text)))back.push(name)
      if(!test&&!doc)for(const [,route] of text.matchAll(/['"\x60](\/api\/[\w/-]+)/g))endpoints.set(route,(endpoints.get(route)||0)+(ui?1:2))
      for(const [,id] of text.matchAll(/data-testid\s*=\s*['"]([\w-]+)['"]/g))marks.add(id)
      const hash=digest(text),before=baseline[name]
      const groups={}
      for(const line of text.split('\n')){
        for(const k of detected(line))(groups[k]??=[]).push(line)
      }
      const parts=Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,digest(v.join('\n'))]))
      files[name]={hash,parts}
      if(hash!==before?.hash){
        let known=false
        for(const k of operations)if(parts[k]!==before?.parts?.[k]){changed.add(k);known=true}
        if(!known)for(const k of operations)changed.add(k)
      }
    }
  }
  await walk(root)
  const names=Object.keys(files).sort()
  const removed=Object.keys(baseline).filter(n=>!Object.hasOwn(files,n))
  if(removed.length)for(const k of operations)changed.add(k)
  const diff=names.filter(n=>files[n].hash!==baseline[n]?.hash).concat(removed)
  sources.sort((a,b)=>a.name.localeCompare(b.name))
  const references=sources.filter(s=>s.test||s.doc)
  const context=references.map(s=>s.text).join('\n')
  const required=/增删改查|全量|完整|crud/i.test(requirement)?operations:detected(requirement)
  const reused=detected(context)
  const impact=Object.keys(baseline).length&&diff.length?changed:new Set()
  const steps=operations.filter(k=>!required.length&&!impact.size||k==='create'||required.includes(k)||impact.has(k)||reused.includes(k))
  const api=[...endpoints].sort((a,b)=>b[1]-a[1])[0]?.[0]||''
  const plan={front:front.slice(0,12),back:back.slice(0,12),api,markers:[...marks].slice(0,60),limited,
    changed:diff.slice(0,20),count:names.length,hash:digest(JSON.stringify(names.map(n=>[n,files[n].hash]))+requirement),
    steps,required,titles:steps.map(k=>labels[k])}
  plan.design=buildDesign(sources,plan,requirement)
  plan.design.uncovered=required.filter(k=>!plan.design.resources.some(r=>r.ops.includes(k))).map(k=>labels[k])
  plan.api=plan.design.resources[0]?.list||api
  return {files,plan,sources}
}
