import {validateTarget,labels} from './browser-journey.js'
import {redact} from './team-generation.js'
import {queryTerms} from './project-locator.js'

const safe=s=>redact(s).replace(/(?:bearer|password|token|secret|密钥|密码)\s*[:= ]\s*\S+/gi,'[已隐藏]')
  .replace(/[\x00-\x1f<>\x60|[\]]/g,' ').slice(0,180)
const unique=v=>[...new Set(v)]
const cleanPath=s=>s.replace(/\/(?:\{[\w]+\}|:[\w]+|<[\w:]+>|\$\{[\w.]+\})/g,'/:id').replace(/\/+$/,'')
const destructive=/\/(?:deleteAll|bulk|export|reset|send|publish|drop|purge|execute|upload|download|destroy|pay|revoke|clear|sync)(?:\/|$)/i

// Capture contracts while the source is in memory. An excerpt may omit a
// method, or place unrelated fragments together, so never parse it as code.
export function designEvidence(source){
  const java=/\.java$/i.test(source.name)
  const routes=new Map(),verbs=new Set(),links=new Map(),params={},titles=new Set(),assertions=[]
  let base='',inClass=false,dispatch=false,detail=false
  function add(method,raw){
    const path=cleanPath(raw)
    if(!path||path.length>140||destructive.test(path)||redact(path)!==path)return
    try{validateTarget('http://localhost/',path.replace(/\/:id$/,''))}catch{return}
    if(!routes.has(path))routes.set(path,new Set())
    if(method)routes.get(path).add(method.toUpperCase())
  }
  function visit(text,end=text.length){
    // The suffix is lookahead for tokens that cross a read boundary.
    function* matches(re){
      for(const m of text.matchAll(re)){
        if(m.index>=end)break
        yield m
      }
    }
    if(source.doc||source.test){
      for(const m of matches(source.test?/(?:it|test|scenario|describe)\s*\(\s*['"]([^'"\r\n]{2,100})|(?:Scenario|场景)[:：]\s*([^\r\n]{1,180})/gi:/^#{1,4}\s+(.{2,100})/gm)){
        if(titles.size<8)titles.add(safe(m[1]||m[2]))
      }
      for(const [,path,tail] of matches(/(\/[\w/-]{1,139}) ([^\r\n]*)/g)){
        const key=tail.match(/(?:响应包含字段|response contains field)\s*([a-zA-Z_][\w]{0,50})/i)?.[1]
        const label=tail.match(/(?:页面显示|page contains)\s*["“]([\w\u3400-\u9fff -]{1,40})["”]/i)?.[1]
        if((key||label)&&redact(path)===path)assertions.push({path,key,text:label&&safe(label)})
      }
      return
    }
    for(const [,path,label] of matches(/<(?:a|router-link|Link)\b[^>]*?\b(?:href|to)=["'](\/[\w/-]*)["'][^>]*>\s*([^<\n]{1,45})\s*</gi)){
      if(path!=='/'&&redact(path)===path)links.set(path,{path,label:safe(label.trim())})
    }
    params.query||=text.match(/(?:[?&]|\.get\(['"]|\bquery\.)(keyword|query|q|search|name|title)(?:=|['"]|\b)/)?.[1]
    params.number||=text.match(/(?:[?&]|\.get\(['"]|\bquery\.)(pageNumber|pageNum|pageIndex|page)(?:=|['"]|\b)/)?.[1]
    params.size||=text.match(/\b(?:pageSize|limit|perPage|PAGE_SIZE)\s*[:=]\s*(\d{1,2})\b/i)?.[1]
    params.slice||=text.match(/\.slice\(\s*start\s*,\s*start\s*\+\s*(\d{1,2})\s*\)/)?.[1]
    params.name||=/\b(?:body|data|row)\??\.name\b/.test(text)
    params.title||=/\b(?:body|data|row)\??\.title\b/.test(text)
    if(java){
      // A Spring controller's class mapping is a prefix, not a route of its own.
      if(!inClass){
        const head=text.split(/\bclass\s+\w+/,1)[0]
        base||=head.match(/@RequestMapping\s*\(\s*(?:(?:value|path)\s*=\s*)?"([^"]+)"/)?.[1]||''
        inClass=head.length<end
      }
      for(const m of matches(/@(Get|Post|Put|Patch|Delete)Mapping\b(?:\s*\(\s*(?:(?:value|path)\s*=\s*)?"([^"]*)")?/g)){
        if(!m[2]&&/^\s*\(\s*[^)]/.test(text.slice(m.index+m[0].length)))continue
        add(m[1],('/'+base+'/'+(m[2]||'')).replace(/\/+/g,'/'))
      }
      return
    }
    for(const m of matches(/(?:\b(?:router|app|api|server|axios|client|http|request)\.|@)(get|put|patch|post|delete)(?:Mapping)?\s*\(\s*['"\x60](\/[^'"?\x60\s]+)(?=['"?\x60])/gi))add(m[1],m[2])
    for(const m of matches(/\b(wx\.request|uni\.request|axios|request|http)\s*\(\s*\{([^{}]{1,1200})\}/gi)){
      const url=m[2].match(/\burl\s*:\s*['"\x60](\/[^'"\x60?\s]+)['"?\x60]/)?.[1]
      const method=m[2].match(/\bmethod\s*:\s*['"](GET|POST|PUT|PATCH|DELETE)['"]/i)?.[1]
      if(url)add(method||(!/\bmethod\s*:/.test(m[2])&&m[1].includes('.')?'GET':''),url)
    }
    for(const m of matches(/['"\x60](\/(?:api|v\d+)\/[\w/:{}$.<>-]+)/g))add('',m[1])
    for(const m of matches(/fetch\(\s*['"\x60](\/[^'"?\x60\s]+)['"\x60]\s*(?:,\s*\{[^}]{0,160}?method\s*:\s*['"](GET|PUT|PATCH|POST|DELETE)['"])?/gi))add(m[2]||'GET',m[1])
    dispatch||=/\b(?:req|request)\.method/.test(text)
    detail||=/findIndex|params\.id/.test(text)
    for(const [,verb] of matches(/\.method\s*={2,3}\s*['"](GET|PUT|PATCH|POST|DELETE)['"]/gi))verbs.add(verb.toUpperCase())
  }
  function finish(){
    if(source.doc||source.test)return {titles:[...titles],assertions}
    const all=[...routes.keys()].filter(k=>!k.endsWith('/:id'))
    if(all.length===1&&dispatch)for(const verb of verbs){
      add(verb,all[0]+(/PUT|PATCH|DELETE/.test(verb)?'/:id':''))
      if(verb==='GET'&&detail)add(verb,all[0]+'/:id')
    }
    return {routes:Array.from(routes,([path,methods])=>[path,[...methods]]),links:[...links.values()],params}
  }
  return {visit,finish}
}
function evidenceOf(source){
  if(source.evidence)return source.evidence
  const parser=designEvidence(source)
  parser.visit(source.text)
  return parser.finish()
}
function infer(params,r){
  const first=key=>params.find(p=>p[key])?.[key]
  r.query=first('query')||'q'
  r.number=first('number')||'page'
  r.size=Number(first('size')||first('slice')||0)
  r.field=first('name')&&!first('title')?'name':'title'
}
function addTo(map,key,value){
  if(!map.has(key))map.set(key,[])
  map.get(key).push(value)
}
// Documents and tests inform case selection. Only production source can introduce endpoints.
export function buildDesign(sources,plan,requirement){
  const main=new Map(),refs=[],specs=new Map(),links=[],bySegment=new Map(),byPath=new Map()
  const groups=new Map(),miniPages=[],changed=new Set(plan.changed)
  const terms=new Set(queryTerms(requirement)),goal=requirement.toLowerCase()
  let mini=false
  for(const source of sources){
    const evidence=evidenceOf(source)
    if(source.doc||source.test){
      refs.push({path:source.name,test:source.test,titles:evidence.titles})
      for(const row of evidence.assertions)addTo(specs,row.path,row)
      continue
    }
    main.set(source.name,{source,params:evidence.params})
    if(source.mini){
      mini=true
      if(/\.wxml$/i.test(source.name))miniPages.push(source.name)
    }
    if(source.ui)for(const link of evidence.links){
      links.push(link)
      for(const k of unique(link.path.toLowerCase().split('/').filter(Boolean)))addTo(bySegment,k,link)
      addTo(byPath,link.path,link)
    }
    for(const [path,methods] of evidence.routes){
      const item=path.endsWith('/:id'),base=path.replace(/\/:id$/,'')
      const root=base.split('/').length>3?base.replace(/\/(list|page|search|query|create|add|detail|edit|update|remove|delete)$/,''):base
      const role=base.slice(root.length+1)
      const r=groups.get(root)||{root,sources:new Set(),methods:new Set(),ui:false}
      r.ui||=source.ui
      r.sources.add(source.name)
      for(const method of methods){
        if(method==='GET'&&!item&&/^(list|search|page|query)?$/.test(role))r.list=path
        if(method==='GET'&&item)r.detail=path
        if(method==='POST'&&!item&&/^(create|add)?$/.test(role))r.create=path
        if((method==='PUT'||method==='PATCH')&&item){r.edit=path;r.verb=method}
        if(method==='DELETE'&&item)r.delete=path
        r.methods.add(method+' '+path)
      }
      groups.set(root,r)
    }
  }
  const resources=[],pending=[]
  for(const r of groups.values()){
    r.sources=[...r.sources]
    r.methods=[...r.methods].sort()
    // Bare strings and custom calls can never grant read/write access.
    if(!r.list){
      pending.push({root:r.root,methods:r.methods,sources:r.sources})
      continue
    }
    const name=r.root.split('/').at(-1).toLowerCase()
    const related=r.sources.map(path=>main.get(path))
    const fallback=()=>related.filter(x=>x.source.ui).flatMap(({source})=>{
      const stem=source.name.split('/').at(-1).split('.')[0]
      return (bySegment.get(stem.toLowerCase())||[]).filter(x=>x.path.split('/').at(-1)===stem)
    })
    r.entry=(bySegment.get(name)||fallback()).slice(0,5)
    const ancestors=r.entry.flatMap(({path})=>{
      const parents=[]
      for(let p=path;p;p=p.slice(0,p.lastIndexOf('/')))parents.push(...byPath.get(p)||[])
      return parents
    })
    r.navigation=unique(ancestors.sort((a,b)=>a.path.length-b.path.length).map(x=>x.label))
    const assertions=specs.get(r.list)||[]
    r.keys=unique(assertions.map(x=>x.key).filter(Boolean)).slice(0,10)
    r.texts=unique(assertions.map(x=>x.text).filter(Boolean)).slice(0,6)
    infer(related.map(x=>x.params),r)
    if(!r.ui&&!r.entry.length)r.apiOnly=true
    r.write=!!(r.create&&r.delete)
    r.ops=r.write?plan.steps.filter(k=>!['edit','detail'].includes(k)||r[k]):[]
    r.changed=related.some(({source})=>changed.has(source.name)||source.affected)
    r.rank=Number(r.ui)*4+Number(r.changed)*2+Number(r.write)*3+Number(goal.includes(name)||terms.has(name))*8
    resources.push(r)
  }
  resources.sort((a,b)=>b.rank-a.rank||a.root.localeCompare(b.root))
  // Generation paginates these collections independently. Truncating here
  // would also omit contracts during revalidation of an approved plan.
  const design={miniPages,mini,pending,version:plan.hash,goal:safe(requirement)||'回归本次交付涉及的页面与接口',resources,
    omitted:0,links,tests:refs.filter(x=>x.test),docs:refs.filter(x=>!x.test)}
  design.cases=generateCases(design)
  return design
}
export function generateCases(d){
  const cases=[]
  for(const r of d.resources){
    const put=(layer,key,label,expected)=>cases.push({id:layer+'-'+(cases.length+1),layer,root:r.root,key,label,expected})
    put('API','list','GET '+r.list,'成功返回 JSON 并检查业务状态'+(r.keys.length?'，包含字段 '+r.keys.join('、'):''))
    for(const k of r.ops)put('API',k,labels[k],{create:'201 返回新 ID 与原样名称',detail:'详情与创建回执一致',edit:'更新后查询到新值',
      search:'部分关键字命中，缺失关键字返回空集',page:'分页去重、越界空页及已提供的总数一致',delete:'仅删除本轮已确认的记录'}[k])
    if(r.apiOnly)continue
    if(r.ui||r.entry.length||r.write)put('UI','open',['首页',...r.navigation].join(' → '),'出现目标页面并收到 '+r.list+' 响应'+(r.texts.length?'，显示 '+r.texts.join('、'):''))
    for(const k of r.ops)put('UI',k,labels[k],{create:'列表出现本轮新记录',detail:'展示完整名称',edit:'页面显示修改后的值',search:'命中和空结果均正确',page:'第二页的行和页码与响应一致',delete:'页面移除该记录'}[k])
  }
  if(!cases.some(c=>c.layer==='UI')&&(!d.mini||d.resources.length))cases.push({id:'UI-home',layer:'UI',key:'home',label:d.mini?'仅打开 Web 测试入口':'打开项目首页',expected:'页面可用且有可见内容'})
  return cases
}
export const contracts=design=>design.resources.map(r=>[r.root,r.list,r.create,r.detail,r.edit,r.verb,r.delete,r.field,r.query,r.number,
  ...(r.apiOnly?['apiOnly']:[])]).map(a=>JSON.stringify(a)).sort()
export function designMarkdown(plan){
  const d=plan.design
  const show=list=>list.map(safe).join('、')||'未识别'
  const refs=list=>list.map(x=>'- '+safe(x.path)+'　'+show(x.titles)).join('\n')||'本次未发现'
  return ['# 交付设计说明','版本指纹　'+d.version,d.goal,
    ...(d.questions?.length?['## 本轮关联问题',...d.questions.map(x=>'- '+safe(x))]:[]),
    ...(d.brief?['## 本轮设计文档',d.brief]:[]),
    '## 本次实现','变更文件　'+show(plan.changed),'前端　'+show(plan.front),'后端　'+show(plan.back),
    '## 页面与数据流',...d.resources.map(r=>'### '+r.root+'\n\n'+(!r.apiOnly&&(r.ui||r.entry.length||r.write)?['首页',...r.navigation].join(' → '):'接口独立检查')+
    ' → GET '+r.list+'\n\n'+show(r.methods)+'\n\n'+(r.write?'名称字段 '+r.field+'，查询参数 '+r.query+'，分页参数 '+r.number+'。创建回执绑定本轮 ID，验证结束后清理。':'未确认完整的创建和清理路径，仅进行读取。')+
    '\n\n涉及文件　'+show(r.sources)),...(d.mini?['## 小程序模板（需原生环境验证）',show(d.miniPages)]:[]),
    ...(d.pending?.length?['## 待适配接口',...d.pending.map(r=>'- '+r.root+' · '+show(r.methods))]:[]),'## 项目文档',refs(d.docs),'## 参考的本地用例',refs(d.tests),
    '## 核对项','根据最终源码和本地资料推断，未执行仓库脚本。'+(plan.limited?'有文件未能完成核验，请检查扫描诊断。':'')+(d.omitted?'另有 '+d.omitted+' 个资源超出范围。':'')+
    (!d.resources.length?'未识别可独立验证的接口，需要补充接口契约。':'')].join('\n\n')+'\n'
}
export function casesMarkdown(plan){
  const d=plan.design
  return ['# 本次验收用例',d.version,...caseGroups(d).flatMap(g=>['## '+g.title,...g.lines]),
    ...(d.notes?.length?['## 生成说明',...d.notes]:[]),
    ...(d.uncovered.length?['## 暂无自动化覆盖',d.uncovered.join('、')]:[])].join('\n\n')+'\n'
}
function caseGroups(d){
  const groups=['API','UI'].map(layer=>({
    key:layer.toLowerCase(),title:layer,
    lines:d.cases.filter(c=>c.layer===layer).map(c=>'- '+c.id+'　'+(c.root||'')+'　'+c.label+
      (c.steps?.length?'。'+c.steps.join(' → '):'')+(c.goal?'。场景目标 · '+c.goal:'')+'。自动断言 · '+c.expected)
  }))
  if(d.manual?.length)groups.push({key:'manual',title:'人工检查',lines:d.manual.map(m=>
    '- '+[m.title,m.target,m.steps?.join(' → '),m.expected,m.reason].filter(Boolean).join(' · '))})
  return groups
}
// Build the smaller files from the reviewed, deduplicated plan, including
// dependencies. The full document remains the canonical export.
export function caseFiles(plan){
  const files=[]
  for(const {key,title,lines} of caseGroups(plan.design)){
    for(let i=0;i<lines.length;i+=12){
      const part=i/12+1,label=title+(lines.length>12?' · 第 '+part+' 份':'')
      const text=['# 验收用例 · '+label,plan.design.version,...lines.slice(i,i+12)].join('\n\n')+'\n'
      files.push({name:'cases-'+key+'-'+part+'.md',label,text})
    }
  }
  return files.length>1?files:[]
}
