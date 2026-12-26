import {need,field} from './store.js'

// DSH claims the inbox before pre-step. A rejected step has no user/message
// and no transcript anchor. Only a durable, unsettled *human* claim can be
// restored, never a tool result, notice, ancestor prompt or cancelled edit.
const human=m=>m?.source?.kind==='user'&&typeof m.id==='string'&&m.id.length&&Array.isArray(m.content)
const failureLabels={blocked:'执行被拦截',error:'执行出错',interrupted:'执行中断','max-tokens':'输出未完成',refusal:'模型拒绝执行'}
const causes={AUTH:'模型身份验证失败，请核对服务配置',MODEL_SWITCH_COMPACTION_FAILED:'切换模型时历史整理失败，请先核对消息队列',TIMEOUT:'模型响应超时',RATE_LIMIT:'模型服务限流',NETWORK:'模型连接失败',UNAVAILABLE:'模型服务暂不可用',AUTHENTICATION:'模型身份验证失败'}
const markKey=(binding,key)=>'delivery96:'+binding+':'+key
const stale='消息已变化，请回到原团队会话重新核对。'

export function deliveryHistory(events){
  const queues={'next-turn':[],'next-step':[]},claims=new Map(),issues=new Map(),used=new Set()
  let turn,active=[],lastOk=-1,marker=-1
  // Reopening the same DSH session also appends an empty end-seed marker.
  // Only the inherited boundary of a fork excludes earlier user messages.
  for(let n=events.length-1;n>=0;n--)if(events[n]?.type==='session/end-seed'&&events[n].data?.inherited===true){marker=n;break}
  for(let i=marker+1;i<events.length;i++){
    const {type,data:d,seq,time}=events[i]
    if(!d)continue
    if(type==='agent/inbox/spliced'&&Object.hasOwn(queues,d.target)){
      const q=queues[d.target],ins=d.inserted,at=d.start,remove=d.removedCount??0
      if(!Array.isArray(ins)||!Number.isSafeInteger(at)||!Number.isSafeInteger(remove)||at<0||remove<0||at+remove>q.length){
        q.length=0;claims.clear();continue
      }
      const gone=q.splice(at,remove,...ins)
      for(const m of gone)if(human(m)){
        if(d.outcome==='canceled'){claims.delete(m.id);issues.delete(m.id)}
        else if(turn!=null&&!used.has(m.id))claims.set(m.id,m)
      }
      for(const m of ins)if(human(m)){claims.delete(m.id);issues.delete(m.id)}
    }else if(type==='turn/start'){
      turn=d.turn;active=[];claims.clear()
    }else if(type==='step/start'){
      // The host has crossed its admission boundary. Never offer to replay
      // an ambiguous claim even if the session ended between two appends.
      claims.clear()
    }else if(type==='user/message'&&human(d)){
      used.add(d.id);issues.delete(d.id);claims.delete(d.id);active.push(d)
    }else if(type==='turn/end'){
      const reason=d.reason?.kind
      if(reason==='completed'&&active.length)lastOk=seq
      if(d.turn===turn&&turn!=null&&Object.hasOwn(failureLabels,reason)){
        const text=Object.hasOwn(causes,d.reason.error?.code)?causes[d.reason.error.code]:failureLabels[reason]
        for(const m of active)issues.set(m.id,{seq,time,turn,reason,label:text,message:m,admitted:true})
        if(reason==='blocked')for(const m of claims.values())issues.set(m.id,{seq,time,turn,reason,label:'发送被拦截',message:m,admitted:false})
      }
      turn=undefined;claims.clear();active=[]
    }
  }
  return [...issues.values()].reverse().map(({message,...row})=>({
    ...row,key:row.seq+'-'+message.id,older:row.seq<lastOk,id:message.id,
    files:message.content.filter(b=>b?.type==='image'||b?.type==='file').length,
    hasText:message.content.some(b=>b?.type==='text'&&b.text?.trim?.())
  }))
}

export function deliveryView(db,sid,binding,events){
  const all=deliveryHistory(events)
  if(!all.length)return
  const seen=new Set(db.all("SELECT item FROM group_marks WHERE session=? AND item GLOB 'delivery96:*'",sid).map(v=>v.item))
  const rows=all.filter(v=>!seen.has(markKey(binding,v.key)))
  if(rows.length)return {count:rows.length,items:rows.slice(0,10)}
}

export async function deliveryAction(group,p){
  const sid=field(p.session,128),binding=field(p.bindingId,128),team=field(p.team,50),key=field(p.key,250)
  const {room,db}=group
  const r=await room.workspace.checkSource(sid)
  need(r?.kind==='team'&&r.session===sid&&r.team===team&&r.bindingId===binding,stale)
  const {session}=await room.sessions.check(sid,team)
  const events=await group.events(sid)
  need(group.current(sid,binding).team===team&&room.sessions.current(room.sessions.binding(sid),session),stale)
  const row=deliveryView(db,sid,binding,events)?.items.find(x=>x.key===key)
  need(row,stale)
  if(p.op==='dismiss'){
    db.sql('INSERT OR IGNORE INTO group_marks(session,item,data) VALUES(?,?,?)',sid,markKey(binding,key),'{}')
    return {ok:true}
  }
  need(p.op==='restore'&&!row.admitted,stale)
  // Do not store raw input in the plugin DB or copy it into snapshots.
  for(let i=events.length-1;i>=0;i--){
    const e=events[i]
    if(e.type==='session/end-seed'&&e.data?.inherited===true)break
    if(e.seq>=row.seq||e.type!=='agent/inbox/spliced')continue
    const m=e.data.inserted?.find(x=>human(x)&&x.id===row.id)
    if(!m)continue
    const text=m.content.filter(b=>b?.type==='text'&&typeof b.text==='string').map(b=>b.text).join('')
    need(text.trim(),'消息仅包含附件，请重新选择原文件。')
    return {text,files:row.files,key}
  }
  need(false,stale)
}
