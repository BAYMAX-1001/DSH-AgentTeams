import {need,field} from './store.js'

export function testProfile(p={}){
  need(p&&typeof p==='object'&&!Array.isArray(p),'请检查项目验收配置')
  const pick=(k,n)=>field(p[k]??'',n,true).trim()
  const environment=pick('environment',16)||'test'
  const role=pick('role',32),marker=pick('marker',48),pageVersion=pick('pageVersion',40)
  const entry=pick('entry',180),expected=pick('expected',80),resource=pick('resource',180)
  const access=pick('access',16)||'owned'
  need(['local','test','staging'].includes(environment)&&['owned','read'].includes(access),'请选择测试环境和数据范围')
  need(!!role===!!marker&&(!role||/^[\p{L}\p{N} _-]+$/u.test(role)&&/^[\w-]+$/.test(marker)),'请同时填写测试角色和首页角色标识 data-testid')
  need(!pageVersion||/^[\w.\-]+$/.test(pageVersion),'页面版本仅支持字母、数字、点、横线或下划线')
  need(!entry||/^\/[\w-]+(?:\/[\w-]+)*\/?$/.test(entry)&&!/delete|remove|submit|publish|logout|pay|reset|export/i.test(entry),'请填写只读页面路径，例如 /orders，不带域名、参数或片段')
  need(!/[\x00-\x1f<>]/.test(expected),'请输入单行页面断言文字')
  need(!resource||/^\/[\w.-]+(?:\/[\w.-]+)*$/.test(resource)&&!resource.split('/').some(k=>k==='.'||k==='..'),'请按预览中的接口资源路径填写，例如 /api/orders')
  return {environment,role,marker,pageVersion,entry,expected,resource,access}
}
export const guarded=p=>!!(p?.role||p?.entry||p?.expected)
export function suiteFor(plan,profile){
  const resources=plan.design.resources
  if(profile.entry||profile.expected){
    const hits=resources.filter(r=>!r.apiOnly&&(!profile.resource||r.root===profile.resource))
    need(hits.length===1,'请指定唯一的可测页面资源，核对业务入口与页面断言')
  }
  const suite=resources.map(({sources,methods,...r})=>{
    const target=!r.apiOnly&&(!profile.resource||r.root===profile.resource)
    if(profile.access==='read'){
      if(r.write&&!r.apiOnly)r.ui=true
      r.write=false
      r.ops=[]
      delete r.create;delete r.edit;delete r.delete
    }
    if(target&&(profile.entry||profile.expected)){
      r.ui=true
      r.checkPage={entry:profile.entry,expected:profile.expected}
    }
    return r
  })
  // Run the resource carrying the page gate first. A failed entry must
  // block writes on other resources too.
  return suite.sort((a,b)=>Number(!!b.checkPage)-Number(!!a.checkPage))
}

// Only verified receipts count, including hand-authored checks from the
// reviewed plan. No generic HTTP 200 substitutes for a missing assertion.
export function coverage(plan,profile,items=[]){
  const d=plan.design,manual=new Set(d.uncovered||[])
  if(d.manual?.length)manual.add('待适配或人工检查 '+d.manual.length+' 项')
  if(d.mini)manual.add('小程序原生交互')
  if(d.omitted)manual.add('未扫描的资源 '+d.omitted+' 个')
  if(plan.limited)manual.add('达到扫描上限，部分代码未核实')
  if(d.pending?.length)manual.add('缺少可信列表接口 '+d.pending.length+' 项')
  if(/导出|下载文件|export\b/i.test(plan.requirement||d.goal||''))manual.add('导出文件内容与业务记录一致性')
  if(profile.access==='read'&&d.resources.some(r=>r.write))manual.add('仅授权读取，写入流程未执行')
  const expected=d.cases||[]
  const rows=['API','UI'].map(layer=>{
    const cases=expected.filter(c=>c.layer===layer)
    return {layer,planned:cases.length,verified:cases.filter(c=>items.some(i=>i.ok&&i.layer===layer&&
      (!c.root||c.root===i.root)&&i.key===(layer==='API'?'api-':'')+c.key)).length}
  })
  const checks=d.resources.filter(r=>!r.apiOnly&&(!profile.resource||r.root===profile.resource))
  const missingGuard=!!profile.role&&(!d.resources.length||d.resources.some(r=>!items.some(i=>i.layer==='UI'&&i.root===r.root&&i.key==='identity'&&i.ok)))||
    !!(profile.entry||profile.expected)&&(!checks.length||checks.some(r=>!items.some(i=>i.layer==='UI'&&i.root===r.root&&i.key==='entry'&&i.ok)))
  return {rows,manual:[...manual],missingGuard,missing:rows.reduce((n,x)=>n+x.planned-x.verified,0)}
}
