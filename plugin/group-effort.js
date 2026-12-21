import {randomUUID} from 'node:crypto'

// Limits belong to a single member's run. Main conversations, independent
// projects and other workers sharing this model have separate accounting.
export const defaultSearchLimit=8
function reached(db,link,web){
  if(link.project?.kind!=='team'||!link.thread||!link.run||!link.who)return
  const {groupSearchLimit=defaultSearchLimit,groupTokenLimit}=link.who
  if(groupTokenLimit>0&&db.get('SELECT sum(tokens) AS n FROM work_times WHERE run=? AND agent=?',link.run,link.agent)?.n>=groupTokenLimit)
    return '本次分工已达到工具使用的 Token 阈值，请停止调用工具，直接交付已有结果并说明未完成项。'
  if(web&&groupSearchLimit>0&&db.get(`SELECT count(*) AS n FROM events WHERE thread=? AND action='调用工具'
    AND detail IN ('web_search','web_fetch') AND ts>=(SELECT min(started) FROM work_times WHERE run=? AND agent=?)`,
    link.thread,link.run,link.agent)?.n>=groupSearchLimit)
    return '本次分工已达到联网次数上限，请用已有资料完成交付，注明尚未核实的内容。'
}

function key(name,args){
  if(!args||typeof args!=='object')return
  // Include every parameter in the key, so changing filters is a new request.
  return name+' '+JSON.stringify(Object.entries(args).sort(([a],[b])=>a.localeCompare(b)))
}
export function effortGuard(db,link,exec){
  if(link.project?.kind!=='team')return
  const web=['web_search','web_fetch'].includes(exec.name)
  const warning=reached(db,link,web)
  if(warning||!web||link.who?.groupSearchLimit===0)return warning
  const target=key(exec.name,exec.arguments)
  if(!target)return
  const succeeded=new Set()
  const events=exec.agent?.session?.snapshotEvents?.()||[]
  for(let i=events.length-1;i>=0;i--){
    const {type,data}=events[i]
    if(type==='turn/start'||type==='user/message'&&data.source?.kind==='user')break
    if(type==='tool/result'&&data.message?.toolCallId&&!data.message.isError)succeeded.add(data.message.toolCallId)
    if(type!=='tool/call'||data.name!==exec.name||!succeeded.delete(data.callId))continue
    let args=data.arguments
    if(typeof args==='string')try{args=JSON.parse(args)}catch{continue}
    if(target===key(exec.name,args))return '相同请求已成功返回，请使用已有结果或调整检索条件。'
  }
}

export function effortNotice(db,link,session,decision){
  if(decision.kind!=='enter'||link.project?.kind!=='team')return decision
  const text=reached(db,link,true)
  if(!text)return decision
  const kind='agentteams-effort'
  if(session.snapshotEvents?.().some(e=>e.type==='user/message'&&e.data.source?.kind===kind&&e.data.source.summary===text))return decision
  return {...decision,messages:[...decision.messages,{id:randomUUID(),role:'user',source:{kind,form:'notice',summary:text},content:[{type:'text',text}]}]}
}
