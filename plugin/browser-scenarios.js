import {Notice,need} from './store.js'
import {redact} from './team-generation.js'
import {operations,labels} from './browser-journey.js'
import {generateCases} from './browser-design.js'

// Keep each resource (including both layers and its cleanup) in one request.
// IDs remain global to the plan, but models can only bind to their own batch.
export function modules(d){
  const groups=new Map()
  for(const resource of d.resources){
    const key=resource.root.split('/').filter(x=>x&&!/^(api|v\d+)$/i.test(x))[0]||'other'
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(resource)
  }
  const batches=[]
  let batch
  for(const [name,resources] of groups){
    for(const r of resources){
      const cases=d.cases.filter(c=>c.root===r.root)
      if(!batch||batch.resources.length>=8||batch.cases.length+cases.length>32){
        batch={names:[],resources:[],cases:[]}
        batches.push(batch)
      }
      if(!batch.names.includes(name))batch.names.push(name)
      batch.resources.push(r)
      batch.cases.push(...cases)
    }
  }
  if(!batches.length)batches.push({names:['项目'],resources:[],cases:[]})
  for(const c of d.cases.filter(c=>!c.root)){
    let target=batches.find(b=>b.cases.length<8)||batches.find(b=>b.cases.length<32)
    if(!target){
      target={names:['项目'],resources:[],cases:[]}
      batches.push(target)
    }
    target.cases.push(c)
  }
  return batches
}

export class PlanFormatError extends Notice {}
const clean=(v,max=150)=>typeof v==='string'?redact(v).replace(/[\x00-\x1f<>\x60[\]]/g,' ').trim().slice(0,max):''
const idOf=v=>typeof v==='string'?v.trim():''
const display=id=>/^[\w.-]{1,40}$/.test(id)&&!/(?:sk-|ghp_|token|secret)/i.test(id)?id:'（无有效编号）'
function problem(path,why){throw new PlanFormatError(path+' '+why)}
function readRows(reply){
  for(const key of ['cases','manual']){
    if(reply?.[key]!=null&&!Array.isArray(reply[key]))problem(key,'应为数组')
  }
  const rows=[...(reply?.cases||[]).map((row,i)=>({row,at:'cases['+i+']'})),
    ...(reply?.manual||[]).map((row,i)=>({row,at:'manual['+i+']',manual:true}))]
  if(!rows.length)problem('cases / manual','均为空，请至少提供一个有标题、操作和预期的场景')
  if(rows.length>200)problem('cases / manual','单批超过 200 项，请缩小本次需求范围')
  return rows
}

// No model-supplied URL, request body, selector or script reaches the driver.
// An unbound scenario may only match an exact read already present in source.
export function interpret(batch,reply){
  const byId=new Map(batch.cases.map(c=>[c.id,c]))
  const automatic=new Map(),manual=[],notes=[]
  let duplicates=0
  for(const {row,at,manual:only} of readRows(reply)){
    if(!row||typeof row!=='object'||Array.isArray(row))problem(at,'应为用例对象')
    const id=idOf(row.id)
    let c=!only&&byId.get(id)
    if(!only&&!id&&typeof row.target==='string'){
      c=batch.cases.find(x=>x.key==='list'&&x.layer==='API'&&x.label===row.target.trim())
    }
    const title=clean(row.title)||clean(row.name)||c?.label
    if(!title)problem(at+'.title','缺少业务场景标题，编号 '+display(id)+' 未匹配本批可执行项')
    const raw=typeof row.steps==='string'?[row.steps]:row.steps??[]
    if(!Array.isArray(raw)||raw.some(s=>typeof s!=='string'))problem(at+'.steps','应为操作文字列表')
    const steps=raw.slice(0,10).map(s=>clean(s,220)).filter(Boolean)
    const expected=clean(row.expected,300)
    const scenario={title,steps,expected:expected||c?.expected||'需补充预期结果'}
    let why=''
    if(only)why='需人工验证'
    else if(!c)why=id?'编号 '+display(id)+' 未匹配本批执行范围':'暂无匹配的自动化操作'
    else if(row.target&&row.target!==c.label)why='目标与编号不一致'
    else if(row.layer&&row.layer!==c.layer)why='验证层与编号不一致'
    else if(row.field&&(c.layer!=='API'||c.key!=='list'||typeof row.field!=='string'||!/^[a-zA-Z_]\w{0,49}$/.test(row.field)))why='field 仅支持列表接口响应的顶层字段名'
    else if(row.visible&&(c.layer!=='UI'||c.key!=='open'||typeof row.visible!=='string'||!/^[\p{L}\d ._-]{1,40}$/u.test(row.visible)||!row.visible.trim()))why='visible 仅支持业务页面短文本'
    else if(raw.length>10)why='步骤过多，请拆分场景'
    if(!why){
      const value={label:title,steps,...expected&&{goal:expected},...row.field&&{field:row.field},...row.visible&&{visible:row.visible}}
      if(!automatic.has(c.id)){automatic.set(c.id,value);continue}
      if(JSON.stringify(automatic.get(c.id))===JSON.stringify(value)){duplicates++;continue}
      why='编号 '+c.id+' 已用于其他场景，本场景单独保留'
    }
    manual.push({...scenario,reason:why,layer:clean(row.layer,16)||c?.layer||'业务',target:clean(row.target,140)||c?.root||''})
    if(!only)notes.push(at+' · '+why)
  }
  return {automatic,manual,notes,duplicates}
}

export function applyBatches(plan,results){
  const d=plan.design,previous=d.cases
  const selected=new Map(),manual=new Map(),routes=new Map()
  let duplicates=0
  d.notes=[]
  for(const [i,result] of results.entries()){
    duplicates+=result.duplicates
    for(const [id,value] of result.automatic)selected.set(id,value)
    for(const item of result.manual){
      const key=JSON.stringify([item.layer,item.target,item.title,item.steps,item.expected])
      if(manual.has(key))duplicates++
      else manual.set(key,item)
    }
    for(const msg of result.notes)d.notes.push('第 '+(result.batch||i+1)+' 批 · '+msg)
  }
  if(duplicates)d.notes.unshift('已合并 '+duplicates+' 条重复用例。')
  d.manual=[...manual.values()]
  need(selected.size||d.manual.length,'没有可展示的测试场景，请补充设计内容')
  for(const c of previous){
    const entry=selected.get(c.id)
    if(!entry||!c.root)continue
    if(!routes.has(c.root))routes.set(c.root,new Set())
    if(operations.includes(c.key))routes.get(c.root).add(c.key)
    const r=d.resources.find(x=>x.root===c.root)
    if(entry.field&&!r.keys.includes(entry.field))r.keys.push(entry.field)
    if(entry.visible&&!r.texts.includes(entry.visible))r.texts.push(entry.visible)
  }
  d.resources=d.resources.filter(r=>routes.has(r.root))
  for(const r of d.resources){
    const keys=routes.get(r.root)
    if(keys.size)keys.add('create')
    r.ops=r.ops.filter(k=>keys.has(k))
    r.write=r.write&&r.ops.includes('create')
    if(previous.some(c=>c.key==='open'&&c.root===r.root&&selected.has(c.id)))r.ui=true
  }
  plan.steps=operations.filter(k=>d.resources.some(r=>r.ops.includes(k)))
  plan.titles=plan.steps.map(k=>labels[k])
  d.uncovered=plan.required.filter(k=>!plan.steps.includes(k)).map(k=>labels[k])
  d.cases=selected.size?generateCases(d).map((c,i)=>{
    const original=previous.find(x=>x.layer===c.layer&&x.key===c.key&&x.root===c.root)
    const entry=selected.get(original?.id)
    return {...c,...entry,base:c.label,dependency:!entry,id:'QA-'+(i+1)}
  }):[]
  if(!d.resources.length)d.uncovered.push('接口契约')
  if(d.manual.length)d.uncovered.push('待适配或人工检查 '+d.manual.length+' 项')
  if(d.omitted)d.uncovered.push('未扫描的资源 '+d.omitted+' 个')
  d.batches=results.length
  d.duplicates=duplicates
}
