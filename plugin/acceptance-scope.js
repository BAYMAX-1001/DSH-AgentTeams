import {safeForRecall} from './group-memory.js'
import {queryTerms} from './project-locator.js'
import {fingerprint} from './workspace-knowledge.js'
import {need} from './store.js'
import {generateModelText,leader,redact} from './team-generation.js'

// A question owns only its explicit follow-ups, anchored assignments and
// replies. In particular a late reply never belongs to the last user turn.
export async function questions(room,r){
  const group=await room.group.feed(r.session,r.bindingId,true)
  const visible=group.filter(m=>!m.deleted&&m.text?.trim()&&!m.automation&&!m.text.startsWith('请按《测试工程师验收手册》'))
  const parents=new Map(),users=new Map()
  const anchor=m=>m.key?.startsWith('u:')?m.key:m.anchor||m.key
  for(const m of visible)if(m.mine&&anchor(m)&&(!m.kind||m.kind==='user')){
    const key=anchor(m)
    users.set(key,m)
    if(m.followup?.anchor&&m.followup.state!=='choose')parents.set(key,m.followup.anchor)
  }
  const root=key=>{
    const seen=new Set()
    while(parents.has(key)&&!seen.has(key)){seen.add(key);key=parents.get(key)}
    return key
  }
  const groups=new Map(),byMessage=new Map()
  for(const [key,user] of users){
    if(root(key)!==key||!safeForRecall(user.text))continue
    groups.set(key,{id:key,title:user.text.slice(0,180),time:user.time,messages:[]})
  }
  for(const m of visible){
    if(m.kind==='progress')continue
    const item=groups.get(root(m.replyTo||m.originKey||m.anchor||m.key))
    if(!item)continue
    byMessage.set(m.key,item.id)
    // Users select a question before excerpts enter the design prompt.
    const text=m.text.split('\n').filter(line=>safeForRecall(line)).join('\n').trim()
    if(text)item.messages.push({role:m.mine?'需求':m.kind==='user'?'委派':m.kind==='reply'?'交付':'答复',text:redact(text).slice(0,3200)})
  }
  const list=[...groups.values()].reverse()
  for(const item of list)item.version=fingerprint(item.messages)
  return {list,byMessage}
}

const keywords=text=>queryTerms(text).filter(s=>!['验收','测试','设计','文档','功能','项目','浏览','器验'].includes(s))
export function suggestScope(list,options,changed,anchor){
  const exact=list.find(x=>x.id===anchor)
  if(exact)return exact.id
  if(list.length===1)return list[0].id
  const context=[...changed,...options.filter(x=>x.pinned).map(x=>x.name)].join(' ').toLowerCase()
  const ranked=list.map(q=>({id:q.id,n:keywords(q.title).filter(k=>context.includes(k)).length}))
    .sort((a,b)=>b.n-a.n)
  return ranked[0]?.n>=2&&ranked[0].n>ranked[1]?.n+1?ranked[0].id:''
}

export async function scopeFor(room,r,proposal,ids){
  need(Array.isArray(ids)&&ids.length===new Set(ids).size,'请核对所选问题')
  if(!ids.length)return []
  const now=await questions(room,r)
  return ids.map(id=>{
    const original=proposal.questions.find(q=>q.id===id)
    const current=now.list.find(q=>q.id===id)
    need(current&&current.version===original?.version,'所选问题或交付已有新内容，请重新识别后确认')
    return current
  })
}

export async function leaderDesign(room,r,{refs,scan,checkResources},requirement,topics,signal){
  const actor=leader(room,r)
  const changed=new Set(scan.plan.changed)
  const terms=keywords([requirement,...topics.map(q=>q.title)].join(' '))
  const score=x=>terms.filter(t=>x.name.toLowerCase().includes(t)).length*4+Number(changed.has(x.name))*2+Number(x.ui||x.service)
  const files=scan.sources.filter(x=>!x.doc&&!x.test).map(s=>({s,score:score(s)})).sort((a,b)=>b.score-a.score)
  const code=await Promise.all(files.slice(0,20).map(async({s})=>({name:s.name,text:redact(await scan.excerpt(s)).slice(0,1100)})))
  const documents=refs.slice(0,48).map(doc=>({name:doc.name,text:redact(doc.text).slice(0,Math.max(300,Math.floor(16000/refs.length)))}))
  const issues=topics.map(({title,messages})=>{
    const recent=messages.length<=20?messages:[messages[0],...messages.slice(-19)]
    return {title,history:recent.map(m=>({...m,text:m.text.slice(0,Math.max(150,Math.floor(15000/topics.length/recent.length)))}))}
  })
  const data={requirement:redact(requirement),issues,documents,code,
    interfaces:scan.plan.design.resources.slice(0,60).map(x=>({path:x.list,methods:x.methods,files:x.sources.slice(0,5)}))}
  const prompt='AT_QA_DESIGN_V1\n作为本团队负责人，依据当前代码与所选问题的需求、追问和交付，编写本轮最新设计文档，直接输出中文 Markdown。'+
    '只覆盖本次范围，不拼接无关模块。最新明确变更优先。逐项说明目标与边界、页面操作、数据结构、接口入参与出参、异常、权限、验收标准、来源路径和待核实差异。'+
    '未找到的证据标待核实，不推测已经实现。不要输出凭据、个人信息或可执行命令。'
  const text=redact(await generateModelText(room.ctx,actor,prompt,data,signal,undefined,'负责人模型'))
  const live=leader(room,r)
  need(live.id===actor.id&&live.revision===actor.revision,'负责人已更换，请重新生成设计文档')
  room.group.current(r.session,r.bindingId)
  checkResources()
  need(text.trim()&&!/^\s*[\[{]/.test(text),'负责人未返回可用的设计文档，请重试或手动补充')
  return text+'\n\n资料范围 · '+topics.length+' 个问题，'+documents.length+' / '+refs.length+' 份资料节选，'+code.length+' / '+files.length+' 份源码节选。'
}
