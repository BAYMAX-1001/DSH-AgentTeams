import {field,need,routeKey} from './store.js'

const missing='请先让助手拆分任务，等本轮回复完成后再读取计划'
const invalid='请让助手重新给出 1 到 8 项任务的计划，每项包含标题、说明和验收要求'

function scope(windows,p){
  const route=windows.route(p.session)
  windows.checkScope(p,route)
  const binding=windows.workspace.get(route.bindingId)
  need(route.kind==='assistant'&&route.active&&!route.archived&&binding?.active&&binding.team===route.team&&
    binding.assistantSession===p.session,'仅可从当前工作区私聊助手查看')
  return binding
}

export function assistantOverview(windows,p){
  const b=scope(windows,p)
  const team=b.session&&windows.workspace.route(b.session)
  const teamSession=team?.kind==='team'&&!team.denied&&!team.pending&&team.active&&team.bindingId===b.id?b.session:null
  const rows=windows.db.all('SELECT w.thread,w.title,w.source,w.session,w.archived,w.ready,t.status,max(w.updated,t.updated) updated '+
    'FROM workspace_tasks w JOIN threads t ON w.thread=t.id JOIN jobs j ON j.run=t.run AND j.thread=t.id AND j.origin IS NULL '+
    'WHERE w.binding=? AND t.owner=? AND w.source IN (?,?) ORDER BY w.archived,updated DESC,w.rowid DESC',
    b.id,b.team,teamSession,b.assistantSession)
  return {tasks:rows.filter(row=>{
    const task=windows.workspace.route(row.session)
    return task?.kind==='task'&&!task.denied&&task.thread===row.thread&&task.bindingId===b.id&&task.sourceSession===row.source
  }).map(row=>{
    const own=row.source===p.session
    const q=windows.flow.queueState(row.thread)
    return {thread:row.thread,title:row.title,status:row.status,archived:!!row.archived,updated:row.updated,
      queued:q.queued,paused:q.paused,source:own?'assistant':'team',...(own&&row.ready?{sessionId:row.session}:{})}
  })}
}

function extract(text){
  // The UI can render the assistant's plan directly as ordinary Markdown.
  // Continue accepting structured replies produced by earlier sessions.
  const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
  const fenced=lines.findLastIndex(line=>/^```json$/i.test(line))
  if(fenced>=0||text.startsWith('{')){
    if(fenced>=0)need(lines.at(-1)==='```',invalid)
    try{return JSON.parse(fenced>=0?lines.slice(fenced+1,-1).join('\n'):text)?.tasks}
    catch{need(false,invalid)}
  }
  const heading=/^#{2,4}\s+任务\s*(\d+)\s*[·.、：:—-]\s*(.+)$/
  const first=lines.findIndex(s=>heading.test(s))
  need(first>=0&&(lines.length-first)%3===0&&lines.length-first<=24,invalid)
  const items=[]
  for(let i=first;i<lines.length;i+=3){
    const h=lines[i].match(heading)
    const text=lines[i+1].match(/^[-*]\s+\*{0,2}说明[：:]?\*{0,2}[：:]?\s*(.+)$/)?.[1]
    const acceptance=lines[i+2].match(/^[-*]\s+\*{0,2}验收(?:要求|条件)?[：:]?\*{0,2}[：:]?\s*(.+)$/)?.[1]
    need(h&&+h[1]===items.length+1&&text&&acceptance,invalid)
    items.push({title:h[2],text,acceptance})
  }
  return items
}

// Interpret only the last completed reply. Neither earlier drafts nor prose,
// tool calls, authorization flags or attachment fields can become task input.
export function parsePlan(events,profile){
  const last=events.findLastIndex(e=>['user/message','assistant/message','turn/start','turn/end','agent/inbox/spliced'].includes(e.type))
  const turn=events[last]
  need(turn?.type==='turn/end'&&turn.data?.reason?.kind==='completed',missing)
  const earlier=events.slice(0,last)
  const start=earlier.findLastIndex(e=>e.type==='turn/start'||e.type==='turn/end')
  const reply=earlier.findLastIndex(e=>e.type==='assistant/message')
  need(start>=0&&earlier[start].type==='turn/start'&&reply>start&&
    !earlier.slice(reply+1).some(e=>e.type==='user/message'||e.type==='agent/inbox/spliced'),missing)
  const msg=events[reply].data.message
  need(profile?.enabled&&msg?.source&&routeKey(msg.source)===routeKey(profile),'助手模型已变更，请重新生成计划')
  const text=msg.content.filter(c=>c.type==='text').map(c=>c.text).join('\n').trim()
  need(text.length<=160000,invalid)
  const tasks=extract(text)
  need(Array.isArray(tasks)&&tasks.length>=1&&tasks.length<=8,invalid)
  return {tasks:tasks.map(item=>{
    need(item&&typeof item==='object'&&!Array.isArray(item),invalid)
    const title=field(item.title,100).replace(/\s+/g,' ')
    const text=field(item.text,16000)
    const acceptance=field(item.acceptance??'',4000,true)
    if(acceptance)field(text+'\n验收要求：'+acceptance,16000)
    return {title,text,acceptance}
  })}
}

export async function assistantPlan(windows,ctx,p){
  const binding=scope(windows,p)
  const observation=await ctx.sessionQuery.observeSession(p.session)
  try{
    need(observation.header?.id===p.session,missing)
    const events=await observation.data.readEvents(Math.max(0,observation.cursor-255),observation.cursor+1)
    const checked=await windows.workspace.checkSource(p.session)
    need(checked.bindingId===binding.id&&scope(windows,p).id===binding.id,missing)
    const agent=windows.db.get("SELECT agent FROM bindings WHERE session=? AND owner=? AND scope='ws-assistant'",p.session,binding.team)
    const plan=parsePlan(events,windows.db.profiles().find(a=>a.id===agent?.agent))
    return {...plan,planId:String(events.findLast(e=>e.type==='turn/end').seq)}
  }finally{observation[Symbol.dispose]()}
}
