// Fixed acceptance protocol shared by isolated Chrome and the paired extension.
// Project files provide neither executable code nor arbitrary browser commands.
export const operations=['create','detail','edit','search','page','delete']
export const labels={open:'从首页进入业务页',create:'创建测试记录',detail:'读取详情',edit:'修改并核对',search:'模糊查询',empty:'无结果查询',page:'翻页并核对',delete:'删除并复查',cleanup:'清理本轮数据'}
const check=(ok,message)=>{if(!ok)throw Error(message)}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
export function validateTarget(url,api){
  const u=new URL(url)
  check(!u.username&&!u.password&&!u.search&&!u.hash&&
    (u.protocol==='https:'||u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname))&&
    /^\/[a-zA-Z0-9_/-]*$/.test(u.pathname)&&/^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(api)&&
    !/(?:^|\/)(?:auth|login|payment|billing|admin|password|tokens?|logout)(?:\/|$)/i.test(api),'请指定本机或 HTTPS 测试页和独立的集合接口路径')
  return u
}
const idOf=v=>/^[A-Za-z0-9_-]{1,72}$/.test(String(v??''))?String(v):''
const record=r=>r?.data??r
const items=r=>[record(r),record(r)?.items,record(r)?.list,record(r)?.records].find(Array.isArray)||[]
const isList=v=>[record(v),record(v)?.items,record(v)?.list,record(v)?.records].some(Array.isArray)
function scrub(value,tag,level=0){
  if(level>5)return '…'
  if(Array.isArray(value))return value.slice(0,16).map(v=>scrub(v,tag,level+1))
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).slice(0,40).map(([k,v])=>
    [k,/^(?:id|data|list|items|records|name|title|code|success|page|pageSize|size|total|count|keyword|q|query|search)$/i.test(k)?scrub(v,tag,level+1):'[已脱敏]']))
  if(typeof value==='string')return value.startsWith(tag)&&/^[\w-]{1,80}$/.test(value)||/^\d{1,8}$/.test(value)?value:'[已脱敏]'
  return value
}
export function mayWrite({method,path,body,api,owned,intent}){
  if(!intent||!['POST','PUT','PATCH','DELETE'].includes(method)||method!==intent.method&&!(intent.method==='PUT'&&method==='PATCH'))return false
  if(method==='POST'?path!==api:!owned.has(intent.id)||path!==api+'/'+intent.id)return false
  if(method==='DELETE')return body===undefined
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||!intent.title)return false
  return (body.title??body.name)===intent.title
}
// Only these DOM operations may be executed in the test page. Test IDs are
// mapped by the project. No HTML, selectors or script from a model are run.
function pageOperation({op,value,id,tag,ids,hints,entry,root,goal}){
  const visible=e=>e.getClientRects().length&&!e.hidden&&getComputedStyle(e).visibility!=='hidden'
  const all=(selector,scope=document)=>Array.from(scope.querySelectorAll(selector)).filter(visible)
  const label=e=>(e.getAttribute('aria-label')||e.getAttribute('placeholder')||e.labels?.[0]?.innerText||e.innerText||e.title||'').trim().replace(/\s+/g,' ').slice(0,50)
  const rules={create:/^(?:[+＋]\s*)?(新建|新增|添加|创建|create|new|add)/i,edit:/^(修改|编辑|edit)/i,delete:/^(删除|移除|delete|remove)/i,
    confirm:/^(确认删除|确定删除|确定|确认|confirm)$/i,save:/^(保存|提交|确定|save|submit|新建|创建)/i,detail:/^(查看|详情|明细|details?|view)/i,
    query:/搜索|查询|检索|筛选|关键词|keyword|search|filter/i,search:/^(搜索|查询|检索|筛选|search|filter)/i,
    next:/^(下一页|下页|next|›|→|>)$/i,title:/名称|标题|名字|title|name/i}
  const buttons='button,[role="button"],a[href],input[type="submit"]'
  const descriptor=e=>{
    const out={}
    for(const [k,v] of Object.entries({test:e.dataset.testid,id:e.id,name:e.getAttribute('name'),label:label(e)}))
      if(v&&v.length<=46&&/^[\w\u3400-\u9fff ＋+·›→-]+$/.test(v)&&!v.includes(tag)&&!/\d{5}/.test(v))out[k]=v
    return out
  }
  const similar=(e,d)=>d&&Object.entries(d).some(([k,v])=>descriptor(e)[k]===v)
  const log=[]
  function find(key,scope=document,trace=false){
    const byId=all('[data-testid="'+(ids[key]||key)+'"]',scope)
    if(byId.length>1)throw Error('控件不唯一 · '+key)
    const input=['title','query'].includes(key)
    const fields=input?'input:not([type]),input[type=text],input[type=search]':buttons
    const matches=byId.length?byId:all(fields,scope).filter(e=>{
      const name=[label(e),e.name,e.id].filter(Boolean).join(' ')
      return (rules[key]?.test(label(e))||rules[key]?.test(name))&&!(key==='title'&&rules.query.test(name))
    })
    const known=hints?.[key]
    const hits=matches.filter(e=>similar(e,known))
    const el=hits.length===1?hits[0]:matches.length===1?matches[0]:null
    if(el&&trace)log.push({key,locator:descriptor(el),mode:hits.length===1?'replay':known?'recovered':'learned'})
    return el
  }
  const rows=all('[data-testid="'+(ids.row||'row')+'"],tr[data-id],article[data-id],li[data-id],[role=row][data-id],tbody tr')
  const row=rows.find(r=>(r.dataset.id===id||!r.dataset.id&&r.textContent.includes(value))&&r.textContent.includes(tag))
  const click=el=>{if(!el||el.disabled||el.getAttribute('aria-disabled')==='true')throw Error('控件不可用');el.click()}
  const fill=(key,v)=>{
    const el=find(key,document,true)
    if(!el||el.disabled||!['text','search'].includes(el.type))throw Error('找不到测试输入框')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v)
    el.dispatchEvent(new Event('input',{bubbles:true}))
    el.dispatchEvent(new Event('change',{bubbles:true}))
  }
  if(op==='identity'){
    const found=all('[data-testid]').filter(e=>e.dataset.testid===value.marker)
    return found.length===1&&(found[0].dataset.role||found[0].innerText||'').trim()===value.role
  }
  if(op==='path')return location.pathname===value
  if(op==='entry'){
    const links=all('a[href]').filter(e=>{
      const u=new URL(e.href,location.href)
      return u.origin===location.origin&&!u.search&&!u.hash&&u.pathname===value&&!e.hasAttribute('download')&&
        !e.hasAttribute('target')&&!/删除|提交|发布|注销|退出|支付|导出|delete|submit|logout|pay|export/i.test(label(e))
    })
    if(links.length!==1)return false
    setTimeout(()=>links[0].click(),10)
    return {log:[{key:'nav0',mode:'configured',locator:descriptor(links[0])}]}
  }
  if(op==='nav'){
    const name=root.split('/').at(-1)
    const choices=all('a[href],nav button,[role=menuitem],[aria-expanded=false],summary,[data-testid=menu]').filter(e=>{
      const url=new URL(e.href||location.href,location.href)
      return e.target!=='_blank'&&url.origin===location.origin&&!url.search&&!url.hash&&!e.download&&
        !/登出|注销|退出|删除|提交|清空|发布|支付|新增|创建|上传|导出|logout|remove|delete|export|admin|billing|pay|submit|reset/i.test(label(e)+' '+url.pathname)
    }).map(e=>{
      const path=e.href?new URL(e.href).pathname:''
      const text=label(e),d=descriptor(e),signature=JSON.stringify([path,d])
      const exact=entry.find(x=>x.path===path||x.label===text)
      const menu=e.getAttribute('aria-expanded')==='false'||e.tagName==='SUMMARY'&&!e.parentElement.open||e.dataset.testid==='menu'
      const parent=path&&path!=='/'&&entry.some(x=>x.path.startsWith(path+'/'))
      const score=exact?10:path.split('/').includes(name)?8:parent?7:text.length>1&&goal.includes(text)?6:menu?2:0
      const replay=!!similar(e,hints?.['nav'+value.length])
      return {e,score:score?score+Number(replay):0,d,signature,replay}
    }).filter(x=>x.score&&!value.includes(x.signature)).sort((a,b)=>b.score-a.score)
    if(!choices.length||choices[0].score===choices[1]?.score)return null
    const {e,d,signature,replay}=choices[0]
    const key='nav'+value.length
    setTimeout(()=>e.click(),10)
    return {signature,log:[{key,locator:d,mode:replay?'replay':hints?.[key]?'recovered':'learned'}]}
  }
  if(op==='direct')return fetch(value.path,{method:value.method,cache:'no-store',...(value.body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(value.body)}:{})}).then(r=>r.ok)
  if(op==='loaded')return document.readyState!=='loading'&&!!document.body?.innerText.trim()
  if(op==='contains')return document.body.innerText.includes(value)
  if(op==='state')return {ready:!!find('list')||!!all('table,[role=table],[role=list]').length||!!rows.length,
    page:Number((find('page')||all('[aria-current=page]')[0])?.textContent)||1,
    totalRows:rows.length,rows:rows.map(r=>({id:r.dataset.id,text:r.textContent})).filter(r=>r.text.includes(tag)).slice(0,35)
      .map(r=>({id:r.id,title:r.text.match(new RegExp(tag+'[-a-z0-9]*','i'))?.[0]})),
    detail:(find('result')||all('output,[role=dialog],dialog')[0])?.textContent?.match(new RegExp(tag+'[-a-z0-9]*','i'))?.[0]||''}
  if(op==='mask'){
    const style=document.createElement('style')
    style.id='at-test-mask'
    style.textContent='input:not([data-testid]),input[type=password],textarea,[contenteditable],[data-private],img,video,canvas,iframe,[data-sensitive],.at-hide {visibility:hidden!important}'
    document.head.append(style)
    for(const r of rows)if(!r.textContent.includes(tag))r.classList.add('at-hide')
    return
  }
  if(op==='unmask'){document.getElementById('at-test-mask')?.remove();for(const r of document.querySelectorAll('.at-hide'))r.classList.remove('at-hide');return}
  if(op==='cleanup')return fetch(value,{method:'DELETE'}).then(r=>r.ok)
  if(op==='verify')return fetch(value,{cache:'no-store'}).then(r=>r.ok)
  if(op==='ready')return !!find('title')&&!find('title').disabled
  if(['edit','detail','delete'].includes(op)){if(!row)throw Error('未找到本轮记录');click(find(op,row,true))}
  else if(op==='submit'){fill('title',value);click(find('save',document,true))}
  else if(op==='search'){fill('query',value);click(find('search',document,true))}
  else if(op==='confirm'){if(find('confirm'))click(find('confirm',document,true))}
  else if(!(op==='create'&&!find('create')&&find('title')))click(find(op,document,true))
  return {log}
}
export async function runJourney(driver,config,emit,signal){
  if(!config.suite)return runFlow(driver,config,emit,signal)
  const {suite}=config
  check(Array.isArray(suite)&&suite.length<=96,'项目接口数量超出范围')
  const routes=suite.flatMap(r=>[r.list,r.create,r.detail,r.edit,r.delete].filter(Boolean))
  for(const path of routes)validateTarget(config.url,path.replace(/\/:id$/,''))
  const result={failure:'',remaining:[],uncertain:false}
  if(!suite.length){
    validateTarget(config.url,'/home')
    await emit({layer:'API',key:'coverage',label:'接口覆盖范围',ok:false,error:'源码中没有可确认的接口，需补充路由定义',requests:[]})
    result.failure='coverage'
  }
  const runners=suite.length?suite:[{root:'/home',list:'/home',home:true,ops:[],entry:[]}]
  for(const [i,r] of runners.entries()){
    check(Array.isArray(r.ops)&&r.ops.every(k=>operations.includes(k))&&(!r.write||r.create&&r.delete?.endsWith('/:id')&&(!r.edit||r.edit.endsWith('/:id'))),'接口计划不完整')
    const flow=await runFlow(driver,{...config,api:r.list,resource:r,steps:r.ops,pageSize:r.size||0,homeOnly:r.home||(!i&&!suite.some(x=>!x.apiOnly&&(x.ui||x.entry.length||x.write))),
      hints:config.memory?.[r.root]||{},tag:config.tag+'-'+i},item=>emit({...item,root:r.root}),signal)
    result.failure||=flow.failure
    result.remaining.push(...flow.remaining)
    result.uncertain||=flow.uncertain
    if(result.remaining.length||result.uncertain||['identity','entry'].includes(flow.failure))break
  }
  return result
}
async function runFlow(driver,config,emit,signal){
  const {url,api,steps,ids={},tag,resource:r}=config
  const origin=validateTarget(url,api).origin
  check(/^AT-[a-f0-9]{12}(?:-\d{1,2})?$/.test(tag)&&(r||steps?.length)&&steps.every(s=>operations.includes(s))&&
    Object.values(ids).every(v=>typeof v==='string'&&/^[\w-]{1,48}$/.test(v)),'验收计划不合法')
  const pathOf=(key,id)=>r?r[key]?.replace('/:id','/'+id):key==='create'?api:api+'/'+id
  const readPath=path=>path===api||(!r&&path.startsWith(api+'/'))||r?.detail&&path.startsWith(r.detail.slice(0,-3))&&!!idOf(path.split('/').at(-1))
  const allowed=path=>readPath(path)||config.suite?.some(x=>x.list===path)
  const titles=new Map()
  let layer=r?'API':'UI',actions=[]
  const owned=new Set(),seen=new Set(),evidence=[],records=[],pending=new Set()
  let intent,problem='',failure='',uncertain=false,filtered='',unconfirmedTitle=''
  const send=(name,p={})=>{signal.throwIfAborted();return driver.send(name,p)}
  const handle=async({requestId,request,resourceType,responseStatusCode:status,responseErrorReason})=>{
    const {method,postData}=request,u=new URL(request.url),path=u.pathname
    const hit=allowed(path)||intent?.path===path
    const denied=()=>send('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'})
    const allow=()=>send('Fetch.continueRequest',{requestId})
    if(u.origin!==origin||!['Document','Stylesheet','Script','Image','Font','XHR','Fetch','Other'].includes(resourceType)||
       resourceType==='Document'&&u.href!==new URL(url).href&&(!r||u.search||!/^\/[\w/-]*$/.test(u.pathname)))return denied()
    let body
    if(postData)try{body=JSON.parse(postData)}catch{return denied()}
    if(!status&&!responseErrorReason){
      if(method==='GET'&&(hit||!['Fetch','XHR'].includes(resourceType)))return allow()
      const key=method==='POST'?'create':method==='DELETE'?'delete':'edit'
      const dest=pathOf(key,intent?.id)
      if(!u.search&&dest===path&&(!r||r.write)&&!intent?.sent&&
         mayWrite({method,path,api:method==='POST'?path:path.slice(0,path.lastIndexOf('/')),body,intent,owned})){
        intent.sent=requestId;intent.path=path;return allow()
      }
      if(hit||method!=='GET')problem='已拦截未授权的接口操作'
      return denied()
    }
    if(status>=300&&status<400)return denied()
    if(!hit)return allow()
    let value
    try{
      if(status&&status!==204){
        const raw=await send('Fetch.getResponseBody',{requestId})
        if(raw.body.length<=512000)value=JSON.parse(raw.base64Encoded?
          new TextDecoder().decode(Uint8Array.from(atob(raw.body),c=>c.charCodeAt(0))):raw.body)
      }
    }catch{}
    const ok=status>=200&&status<300&&value?.success!==false
    if(!ok)problem='接口请求失败 · '+(status||'网络异常')
    if(method==='GET'&&ok&&path===api)for(const row of items(value))seen.add(idOf(row?.id))
    if(method==='POST'&&intent?.sent===requestId){
      const row=record(value),id=idOf(row?.id)
      if(ok&&status===201&&id&&(row?.title??row?.name)===intent.title&&!seen.has(id)&&!owned.has(id))owned.add(id)
      else{uncertain=true;unconfirmedTitle=intent.title;problem='未收到唯一的 201 创建回执，需手动核实数据'}
    }
    if(method==='DELETE'&&ok&&intent?.sent===requestId)owned.delete(intent.id)
    evidence.push({method,path:config.suite?.some(x=>x.list===path||x.create===path)||path===api?path:path.slice(0,path.lastIndexOf('/'))+'/:id',query:scrub(Object.fromEntries(u.searchParams),tag),
      input:scrub(body??null,tag),status:status||0,output:scrub(value??null,tag)})
    records.push({method,path,query:u.searchParams,value,ok})
    await allow()
  }
  const off=driver.listen((name,data)=>{
    if(name!=='Fetch.requestPaused')return
    const job=handle(data).catch(()=>{problem='无法读取或放行测试请求'}).finally(()=>pending.delete(job))
    pending.add(job)
  })
  const page=async(op,value,id)=>{
    const res=await send('Runtime.evaluate',{expression:'('+pageOperation.toString()+')('+JSON.stringify({op,value:value??titles.get(id),id,tag,ids,hints:config.hints,entry:r?.entry||[],root:r?.root,goal:config.goal||''})+')',
      returnByValue:true,awaitPromise:true,timeout:3000})
    check(!res.exceptionDetails,'页面控件不可用 · '+op)
    const v=res.result.value
    if(v?.log)actions.push(...v.log)
    if(op==='state'&&v?.rows)for(const row of v.rows)if(!row.id)row.id=[...titles].find(([,name])=>name===row.title)?.[0]
    return v
  }
  const wait=async(fn,hint)=>{
    const until=Date.now()+5000
    do{
      signal.throwIfAborted()
      check(!problem,problem)
      if(await fn())return
      await sleep(65)
    }while(Date.now()<until)
    throw Error(hint)
  }
  const step=async(key,run,shot=true,description)=>{
    actions=[]
    evidence.length=records.length=0
    problem='';intent=null
    const item={key,layer,label:description||labels[key],time:new Date().toISOString(),ok:false}
    try{
      await run()
      await Promise.all([...pending])
      check(!problem,problem)
      item.ok=true
    }catch(e){
      if(intent?.method==='POST'&&intent.sent&&!records.some(r=>r.method==='POST')){
        uncertain=true;unconfirmedTitle=intent.title
      }
      item.error=e.message.slice(0,160);failure||=key
    }
    try{
      item.state=await page('state')
      if(config.screenshots!==false&&(shot||!item.ok)&&key!=='identity'){
        await page('mask')
        try{item.image=(await send('Page.captureScreenshot',{format:'jpeg',quality:70,fromSurface:true})).data}
        finally{await page('unmask')}
      }
    }catch{item.ok=false;item.error||='页面取证失败';failure||=key}
    item.actions=actions.slice(0,100)
    item.requests=evidence.slice(0,80)
    await emit(item)
    if(!item.ok)throw Error(item.error)
  }
  const match=(m,p=api)=>records.findLast(r=>r.ok&&r.method===m&&r.path===p)
  const title=(id,n)=>page('state').then(s=>s.rows.some(x=>x.id===id&&x.title===n))
  const search=async value=>{
    const start=records.length
    await page('search',value)
    await wait(()=>records.slice(start).some(r=>r.method==='GET'&&r.path===api&&[...r.query.values()].includes(value)),'未收到匹配查询的接口结果')
  }
  const make=async suffix=>{
    const value=tag+'-'+suffix,prior=new Set(owned)
    await page('create')
    await wait(()=>page('ready'),'创建表单未显示')
    intent={method:'POST',title:value}
    await page('submit',value)
    await wait(()=>owned.size>prior.size,'未收到新增记录 ID')
    const id=[...owned].find(i=>!prior.has(i))
    titles.set(id,value)
    await wait(()=>title(id,value),'新增记录未出现在列表中')
    return id
  }
  const enterPage=async()=>{
    const {entry,expected}=r.checkPage
    if(entry&&!await page('path',entry)){
      await wait(()=>page('entry',entry),'没有找到唯一的已配置业务入口')
      await wait(()=>page('path',entry).catch(()=>false),'未进入已配置的业务页')
    }
    if(expected)await wait(()=>page('contains',expected).catch(()=>false),'业务页缺少约定的可见文字')
  }
  const identity=async()=>{
    if(config.profile?.role)await wait(()=>page('identity',{marker:config.profile.marker,role:config.profile.role}),
      '未确认已登录的测试角色，请检查首页角色标识')
  }
  try{
    await send('Page.enable')
    await send('Network.enable')
    await send('Network.setBypassServiceWorker',{bypass:true})
    await send('Network.setCacheDisabled',{cacheDisabled:true})
    await send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'},{urlPattern:'*',requestStage:'Response'}]})
    if(r){
      const direct=async(method,path,body,id)=>{
        if(method!=='GET')intent={method,id,title:body?.[r.field],path}
        const start=records.length
        const ok=await page('direct',{path,method,body})
        const hit=records.slice(start).find(x=>x.method===method&&x.path===path.split('?')[0])
        check(!problem&&ok&&hit?.ok,problem||'接口请求失败')
        return hit.value
      }
      const list=(q='',num=1)=>direct('GET',api+(q?'?'+new URLSearchParams({[r.query]:q,[r.number]:num}):''))
      const apiStep=(key,label,fn)=>step('api-'+key,fn,false,label)
      const name=tag+'-api'
      const makeRecord=async text=>{
        const row=record(await direct('POST',r.create,{[r.field]:text}))
        check(owned.has(idOf(row?.id)),'创建回执不属于本轮')
        return String(row.id)
      }
      const remove=async id=>direct('DELETE',pathOf('delete',id),null,id)
      const body=await send('Page.navigate',{url})
      check(!body.errorText,'无法访问项目首页')
      await wait(()=>page('loaded').catch(()=>false),'首页没有可见内容')
      if(config.profile?.role||r.checkPage){
        layer='UI'
        if(config.profile?.role)await step('identity',identity,false,'核对首页登录角色')
        if(r.checkPage)await step('entry',enterPage,true,'核对业务入口与页面断言')
        layer='API'
      }
      try{
        if(!r.home)await apiStep('list','读取接口',async()=>{
          const data=await list()
          check(data!=null&&typeof data==='object'&&data.success!==false,'接口未返回有效 JSON')
          if(r.write)check(isList(data),'列表数据格式不支持')
          // The response envelope and its data payload may both have assertions.
          for(const key of r.keys||[])check(Object.hasOwn(data,key)||Object.hasOwn(record(data)||{},key),
            '不符合本地用例，缺少响应字段 '+key)
        })
        if(r.write){
          let id,current=name
          await apiStep('create','创建',async()=>{id=await makeRecord(name)})
          if(steps.includes('detail'))await apiStep('detail','读取详情',async()=>{
            const row=record(await direct('GET',pathOf('detail',id)))
            check(idOf(row?.id)===id&&row?.[r.field]===name,'详情内容与创建回执不符')
          })
          if(steps.includes('edit'))await apiStep('edit','修改并回读',async()=>{
            current=name+'-edit'
            await direct(r.verb,pathOf('edit',id),{[r.field]:current},id)
            const row=r.detail?record(await direct('GET',pathOf('detail',id))):items(await list()).find(x=>idOf(x.id)===id)
            check(idOf(row?.id)===id&&row?.[r.field]===current,'修改后读取的值不一致')
          })
          if(steps.includes('search'))await apiStep('search','模糊与空结果查询',async()=>{
            const found=items(await list(tag))
            check(found.length===1&&idOf(found[0].id)===id,'查询未命中本轮数据')
            const empty=await list(name+'-absent')
            check(isList(empty)&&items(empty).length===0,'无结果查询错误')
          })
          if(steps.includes('page'))await apiStep('page','分页及跨页去重',async()=>{
            const initial=await list(tag)
            const size=r.size||Number(record(initial)?.pageSize||record(initial)?.size||0)
            check(size>=1&&size<=30&&Number.isInteger(size),'无法安全推断每页条数或需要超过 30 条记录')
            for(let n=0;n<size;n++)await makeRecord(name+'-p'+n)
            const pages=[await list(tag),await list(tag,2),await list(tag,3)]
            const [first,second,empty]=pages.map(items)
            check(pages.every(isList)&&!empty.length,'分页边界错误，末页之后仍有记录或响应格式不正确')
            for(const result of pages){
              const total=record(result)?.total??record(result)?.totalCount
              if(total!=null)check(Number(total)===size+1,'相同查询条件下的分页总数与本轮记录数不符')
            }
            const set=new Set([...first,...second].map(x=>idOf(x.id)))
            check(first.length===size&&second.length===1&&set.size===size+1&&[...set].every(x=>owned.has(x)),'分页结果重复、遗漏或包含无关数据')
          })
          if(steps.includes('delete'))await apiStep('delete','删除并回读',async()=>{
            await remove(id)
            const reply=await list(steps.includes('search')?tag:'')
            check(isList(reply)&&!items(reply).some(x=>idOf(x.id)===id),'删除后仍返回原记录')
          })
        }
      }catch(e){if(!failure)throw e}
      if(owned.size&&!signal.aborted)await apiStep('cleanup','清理接口测试数据',async()=>{
        for(const id of [...owned])await remove(id)
        check(!owned.size,'接口数据清理未完成')
        if(steps.includes('search')){
          const reply=await list(tag)
          check(isList(reply)&&!items(reply).length,'接口清理后仍有匹配数据')
        }
      }).catch(()=>{uncertain=true})
      layer='UI'
      if(config.homeOnly)await step('home',async()=>check(await page('loaded'),'首页没有可见内容'),true,'查看项目首页')
      if(uncertain||owned.size||r.apiOnly||!(r.write||r.ui||r.entry.length))return {failure,remaining:[...owned],uncertain}
    }
    await step('open',async()=>{
      const visited=[]
      await send('Page.navigate',{url})
      if(config.profile?.role||r?.checkPage){
        await wait(()=>page('loaded').catch(()=>false),'首页未就绪')
        await identity()
        if(r?.checkPage)await enterPage()
      }
      let next=Date.now()+400
      await wait(async()=>{
        if(!await page('loaded').catch(()=>false))return false
        if(match('GET')&&(!r||!r.write||(await page('state')).ready))return true
        if(r&&!r.checkPage?.entry&&visited.length<6&&Date.now()>next){
          const nav=await page('nav',visited).catch(()=>null)
          if(nav)visited.push(nav.signature)
          next=Date.now()+600
        }
        return false
      },'从首页未能定位唯一业务入口或未收到目标接口响应')
      for(const label of r?.texts||[])await wait(()=>page('contains',label),'不符合本地用例，页面缺少预期文字')
    },!!r)
    if(r&&!r.write)return {failure,remaining:[],uncertain}
    let id,name=tag+'-01'
    await step('create',async()=>{id=await make('01')})
    if(steps.includes('detail'))await step('detail',async()=>{
      await page('detail',null,id)
      await wait(async()=>idOf(record(match('GET',pathOf('detail',id))?.value)?.id)===id&&(await page('state')).detail===name,'详情接口与页面内容不一致')
    },false)
    if(steps.includes('edit'))await step('edit',async()=>{
      name=tag+'-edited'
      await page('edit',null,id)
      await wait(()=>page('ready'),'编辑表单未显示')
      intent={method:'PUT',id,title:name}
      titles.set(id,name)
      await page('submit',name)
      await wait(async()=>!!(match('PUT',pathOf('edit',id))||match('PATCH',pathOf('edit',id)))&&await title(id,name),'修改结果未在接口和页面同时生效')
    })
    if(steps.includes('search')||steps.includes('page')){
      await step('search',async()=>{
        await search(tag)
        await wait(async()=>items(match('GET')?.value).length===1&&idOf(items(match('GET')?.value)[0].id)===id&&await title(id,name)&&(await page('state')).totalRows===1,'模糊查询没有返回唯一匹配记录')
        if(r)r.observedSize=record(match('GET').value)?.pageSize||record(match('GET').value)?.size
        filtered=api+'?'+match('GET').query.toString()
      })
      if(steps.includes('search'))await step('empty',async()=>{
        await search(tag+'-absent')
        await wait(async()=>!items(match('GET')?.value).length&&(await page('state')).totalRows===0,'空结果断言失败')
        await search(tag)
        await wait(()=>title(id,name),'未恢复查询')
      },false)
    }
    if(steps.includes('page'))await step('page',async()=>{
      const size=Number(config.pageSize||record(records[0]?.value)?.pageSize||r?.observedSize)
      check(Number.isInteger(size)&&size>0&&size<=30,'无法安全推断每页条数或需要超过 30 条记录')
      for(let i=0;i<size;i++)await make('p'+i)
      const first=(await page('state')).rows.map(r=>r.id)
      check(first.length===size&&new Set(first).size===size&&first.every(id=>owned.has(id)),
        '第一页数量、去重或记录归属与本轮数据不一致')
      await page('next')
      await wait(async()=>{
        const r=match('GET'),s=await page('state')
        return r?.query.get(config.resource?.number||'page')==='2'&&s.page===2&&s.rows.length===1&&!first.includes(s.rows[0].id)&&
          owned.has(s.rows[0].id)&&items(r.value).some(x=>idOf(x.id)===s.rows[0].id)
      },'翻页参数、结果集或页码不正确')
    })
    if(steps.includes('delete'))await step('delete',async()=>{
      const target=(await page('state')).rows.find(r=>owned.has(r.id))?.id
      check(target,'未找到本轮待删除记录')
      intent={method:'DELETE',id:target}
      await page('delete',null,target)
      await page('confirm')
      await wait(async()=>!!match('DELETE',pathOf('delete',target))&&!(await page('state')).rows.some(x=>x.id===target),'删除后仍显示原记录')
    })
  }catch(e){if(!failure)throw e}
  finally{
    try{
      if(layer==='UI'&&(owned.size||filtered)&&!signal.aborted)await step('cleanup',async()=>{
        for(const id of [...owned]){
          intent={method:'DELETE',id}
          await page('cleanup',pathOf('delete',id))
        }
        check(!owned.size,'清理未完成')
        if(filtered){
          await page('verify',filtered)
          const result=match('GET')
          if(!result?.value||items(result.value).length||Number(record(result.value)?.total)>0){
            uncertain=true
            throw Error('清理后仍有匹配记录或查询失败，请核实本轮数据')
          }
        }
      },false).catch(()=>{})
      // A read-back can help the user locate an ambiguous submission, but it
      // cannot prove ownership. Never adopt, resubmit or delete such rows.
      if(uncertain&&!signal.aborted&&r?.write&&steps.includes('search')&&unconfirmedTitle?.startsWith(tag+'-')){
        layer='API'
        await step('api-reconcile',async()=>{
          const path=api+'?'+new URLSearchParams({[r.query]:unconfirmedTitle,[r.number]:1})
          const ok=await page('direct',{path,method:'GET'})
          const data=match('GET')?.value
          check(ok&&isList(data),'无法只读核对本轮数据')
          const n=items(data).filter(x=>(x.title??x.name)===unconfirmedTitle).length
          check(n>0,'首屏未看到本轮记录，仍需人工核对')
        },false,'只读核对未确认的创建请求 · '+tag).catch(()=>{})
      }
    }finally{off()}
  }
  return {failure,remaining:[...owned],uncertain}
}
