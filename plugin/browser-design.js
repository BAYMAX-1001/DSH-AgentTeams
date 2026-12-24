import {validateTarget,labels} from './browser-journey.js'

const safe=s=>String(s).replace(/(?:bearer|password|token|secret|密钥|密码)\s*[:= ]\s*\S+/gi,'[已隐藏]').replace(/[\x00-\x1f<>\x60|[\]]/g,' ').slice(0,180)
const titles=s=>[...s.text.matchAll(s.test?/(?:it|test|scenario|describe)\s*\(\s*['"]([^'"\r\n]{2,100})|(?:Scenario|场景)[:：]\s*([^\r\n]+)/gi:/^#{1,4}\s+(.{2,100})/gm)].slice(0,8).map(m=>safe(m[1]||m[2]))
const unique=v=>[...new Set(v)]
const cleanPath=s=>s.replace(/\/(?:\{[\w]+\}|:[\w]+|<[\w:]+>|\$\{[\w.]+\})/g,'/:id').replace(/\/+$/,'')
function routesOf(text,java){
  const routes=new Map()
  const add=(method,raw)=>{
    const path=cleanPath(raw)
    if(!path||path.length>140||/\/(?:deleteAll|bulk|export|reset|send|publish|drop|purge|execute|upload|download|destroy|pay|revoke|clear|sync)(?:\/|$)/i.test(path))return
    try{validateTarget('http://localhost/',path.replace(/\/:id$/,''))}catch{return}
    if(!routes.has(path))routes.set(path,new Set())
    if(method)routes.get(path).add(method.toUpperCase())
  }
  // A Spring controller's class mapping is a prefix, not a route of its own.
  if(java){
    const base=text.split(/\bclass\s+\w+/,1)[0].match(/@RequestMapping\s*\(\s*(?:(?:value|path)\s*=\s*)?"([^"]+)"/)?.[1]||''
    for(const m of text.matchAll(/@(Get|Post|Put|Patch|Delete)Mapping\b(?:\s*\(\s*(?:(?:value|path)\s*=\s*)?"([^"]*)")?/g)){
      if(!m[2]&&/^\s*\(\s*[^)]/.test(text.slice(m.index+m[0].length)))continue
      add(m[1],('/'+base+'/'+(m[2]||'')).replace(/\/+/g,'/'))
    }
    return routes
  }
  for(const m of text.matchAll(/(?:\b(?:router|app|api|server|axios|client|http|request)\.|@)(get|put|patch|post|delete)(?:Mapping)?\s*\(\s*['"\x60](\/[^'"?\x60\s]+)(?=['"?\x60])/gi))add(m[1],m[2])
  for(const m of text.matchAll(/\b(wx\.request|uni\.request|axios|request|http)\s*\(\s*\{([^{}]{1,1200})\}/gi)){
    const url=m[2].match(/\burl\s*:\s*['"\x60](\/[^'"\x60?\s]+)['"?\x60]/)?.[1]
    const method=m[2].match(/\bmethod\s*:\s*['"](GET|POST|PUT|PATCH|DELETE)['"]/i)?.[1]
    if(url)add(method||(!/\bmethod\s*:/.test(m[2])&&m[1].includes('.')?'GET':''),url)
  }
  for(const m of text.matchAll(/['"\x60](\/(?:api|v\d+)\/[\w/:{}$.<>-]+)/g))add('',m[1])
  for(const m of text.matchAll(/fetch\(\s*['"\x60](\/[^'"?\x60\s]+)['"\x60]\s*(?:,\s*\{[^}]{0,160}?method\s*:\s*['"](GET|PUT|PATCH|POST|DELETE)['"])?/gi))add(m[2]||'GET',m[1])
  const all=[...routes.keys()].filter(k=>!k.endsWith('/:id'))
  if(all.length===1&&/\b(?:req|request)\.method/.test(text)){
    for(const [,verb] of text.matchAll(/\.method\s*={2,3}\s*['"](GET|PUT|PATCH|POST|DELETE)['"]/gi)){
      add(verb,all[0]+(/PUT|PATCH|DELETE/i.test(verb)?'/:id':''))
      if(verb.toUpperCase()==='GET'&&/findIndex|params\.id/.test(text))add(verb,all[0]+'/:id')
    }
  }
  return routes
}
function infer(sources,r){
  const text=sources.filter(s=>r.sources.includes(s.name)).map(s=>s.text).join('\n')
  const key=(re,fallback)=>text.match(re)?.[1]||fallback
  r.query=key(/(?:[?&]|\.get\(['"]|\bquery\.)(keyword|query|q|search|name|title)(?:=|['"]|\b)/,'q')
  r.number=key(/(?:[?&]|\.get\(['"]|\bquery\.)(pageNumber|pageNum|pageIndex|page)(?:=|['"]|\b)/,'page')
  r.size=Number(key(/\b(?:pageSize|limit|perPage|PAGE_SIZE)\s*[:=]\s*(\d{1,2})\b/i,0)||key(/\.slice\(\s*start\s*,\s*start\s*\+\s*(\d{1,2})\s*\)/,0))
  r.field=/\b(?:body|data|row)\??\.name\b/.test(text)&&!/\b(?:body|data|row)\??\.title\b/.test(text)?'name':'title'
}
// Documents and tests inform case selection. Only production source can introduce endpoints.
export function buildDesign(sources,plan,requirement){
  const main=sources.filter(s=>!s.doc&&!s.test)
  const mini=main.some(s=>s.mini)
  const miniPages=main.filter(s=>s.mini&&/\.wxml$/i.test(s.name)).map(s=>s.name)
  const groups=new Map(),links=main.filter(s=>s.ui).flatMap(s=>[...s.text.matchAll(/<(?:a|router-link|Link)\b[^>]*?\b(?:href|to)=["'](\/[\w/-]*)["'][^>]*>\s*([^<\n]{1,45})\s*</gi)]
    .map(m=>({path:m[1],label:safe(m[2].trim())})).filter(x=>x.path!=='/'))
  const refs=sources.filter(s=>s.doc||s.test).map(s=>({path:s.name,test:s.test,titles:titles(s)}))
  for(const source of main){
    for(const [path,methods] of routesOf(source.text,/\.java$/i.test(source.name))){
      const item=path.endsWith('/:id'),base=path.replace(/\/:id$/,'')
      const root=base.split('/').length>3?base.replace(/\/(list|page|search|query|create|add|detail|edit|update|remove|delete)$/,''):base
      const role=base.slice(root.length+1)
      const r=groups.get(root)||{root,sources:[],methods:[],ui:false}
      r.ui||=source.ui
      r.sources=unique([...r.sources,source.name])
      for(const method of methods){
        if(method==='GET'&&!item&&/^(list|search|page|query)?$/.test(role))r.list=path
        if(method==='GET'&&item)r.detail=path
        if(method==='POST'&&!item&&/^(create|add)?$/.test(role))r.create=path
        if((method==='PUT'||method==='PATCH')&&item){r.edit=path;r.verb=method}
        if(method==='DELETE'&&item)r.delete=path
        r.methods.push(method+' '+path)
      }
      if(!methods.size&&!item&&/^(list|search|page|query)?$/.test(role))r.candidate=path
      groups.set(root,r)
    }
  }
  const resources=[]
  for(const r of groups.values()){
    // Bare strings and custom calls are design evidence only. Never
    // infer GET or grant write access from a path without a known method.
    if(!r.list)continue
    r.methods=unique(r.methods).sort()
    const name=r.root.split('/').at(-1).toLowerCase()
    const direct=links.filter(x=>x.path.toLowerCase().split('/').includes(name))
    const related=main.filter(s=>r.sources.includes(s.name)&&s.ui)
    r.entry=(direct.length?direct:links.filter(x=>related.some(s=>s.name.split('/').at(-1).split('.')[0]===x.path.split('/').at(-1)))).slice(0,5)
    r.navigation=unique(links.filter(x=>r.entry.some(e=>e.path===x.path||e.path.startsWith(x.path+'/'))).sort((a,b)=>a.path.length-b.path.length).map(x=>x.label))
    const specifications=sources.filter(s=>s.test||s.doc).flatMap(s=>s.text.split('\n')).filter(line=>line.includes(r.list+' '))
    r.keys=unique(specifications.map(l=>l.match(/(?:响应包含字段|response contains field)\s*([a-zA-Z_][\w]{0,50})/i)?.[1]).filter(Boolean)).slice(0,10)
    r.texts=unique(specifications.map(l=>l.match(/(?:页面显示|page contains)\s*["“]([\w\u3400-\u9fff -]{1,40})["”]/i)?.[1]).filter(Boolean)).slice(0,6)
    r.sources=r.sources.slice(0,12)
    infer(main,r)
    if(mini&&!r.ui&&!r.entry.length)r.apiOnly=true
    r.write=!!(r.create&&r.delete)
    r.ops=r.write?plan.steps.filter(k=>!['edit','detail'].includes(k)||r[k]):[]
    r.changed=r.sources.some(f=>plan.changed.includes(f))
    r.rank=Number(r.ui)*4+Number(r.changed)*2+Number(r.write)*3+Number(requirement.toLowerCase().includes(name))*5
    resources.push(r)
  }
  resources.sort((a,b)=>b.rank-a.rank||a.root.localeCompare(b.root))
  const pending=[...groups.values()].filter(r=>!r.list).map(r=>({root:r.root,methods:unique(r.methods),sources:r.sources.slice(0,3)}))
  const design={miniPages:miniPages.slice(0,100),mini,pending:pending.slice(0,120),version:plan.hash,goal:safe(requirement)||'回归本次交付涉及的页面与接口',resources:resources.slice(0,96),
    omitted:Math.max(0,resources.length-96),links:links.slice(0,18),
    tests:refs.filter(x=>x.test).slice(0,24),docs:refs.filter(x=>!x.test).slice(0,16)}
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
export const contracts=design=>design.resources.map(r=>[r.root,r.list,r.create,r.detail,r.edit,r.verb,r.delete,r.field,r.query,r.number]).map(a=>JSON.stringify(a)).sort()
export function designMarkdown(plan){
  const d=plan.design
  const show=list=>list.map(safe).join('、')||'未识别'
  const refs=list=>list.map(x=>'- '+safe(x.path)+'　'+show(x.titles)).join('\n')||'本次未发现'
  return ['# 交付设计说明','版本指纹　'+d.version,d.goal,
    '## 本次实现','变更文件　'+show(plan.changed),'前端　'+show(plan.front),'后端　'+show(plan.back),
    '## 页面与数据流',...d.resources.map(r=>'### '+r.root+'\n\n'+(!r.apiOnly&&(r.ui||r.entry.length||r.write)?['首页',...r.navigation].join(' → '):'接口独立检查')+
    ' → GET '+r.list+'\n\n'+show(r.methods)+'\n\n'+(r.write?'名称字段 '+r.field+'，查询参数 '+r.query+'，分页参数 '+r.number+'。创建回执绑定本轮 ID，验证结束后清理。':'未确认完整的创建和清理路径，仅进行读取。')+
    '\n\n涉及文件　'+show(r.sources)),...(d.mini?['## 小程序模板（需原生环境验证）',show(d.miniPages)]:[]),
    ...(d.pending?.length?['## 待适配接口',...d.pending.map(r=>'- '+r.root+' · '+show(r.methods))]:[]),'## 项目文档',refs(d.docs),'## 参考的本地用例',refs(d.tests),
    '## 核对项','根据最终源码和本地资料推断，未执行仓库脚本。'+(plan.limited?'扫描已达到上限。':'')+(d.omitted?'另有 '+d.omitted+' 个资源超出范围。':'')+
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
