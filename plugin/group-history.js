import {field,need} from './store.js'

const missing='本群中找不到该消息，请重新查询'
const sender=m=>m.mine?'用户':m.name
const startOfPair=(text,n)=>n>0&&n<text.length&&/[\uDC00-\uDFFF]/.test(text[n])?n-1:n

// This module only receives the validated public timeline of the caller's root.
// A model may name a message, never a different session, task or filesystem path.
export function readHistory(items,args,anchor){
  const {source,offset=0,before,current=false}=args
  const query=args.query==null?'':field(args.query,100).toLowerCase()
  const from=args.from==null?'':field(args.from,100)
  need(typeof current==='boolean'&&Number.isSafeInteger(offset)&&offset>=0,'请核对历史消息查询条件')
  const visible=items.filter(m=>!m.deleted&&(!current||m.key===anchor||m.anchor===anchor||'r:'+m.run===anchor))
  if(source!=null){
    const m=visible.find(m=>m.key===source)
    need(m&&offset<=m.text.length,missing)
    const start=startOfPair(m.text,offset),end=startOfPair(m.text,Math.min(m.text.length,start+4000))
    return {source:m.key,from:sender(m),to:m.to,text:m.text.slice(start,end),offset:start,
      next:end<m.text.length?end:undefined,attachments:m.media}
  }
  const end=before==null?visible.length:visible.findIndex(m=>m.key===before)
  need(end>=0,missing)
  const messages=[]
  for(let i=end-1;i>=0;i--){
    const m=visible[i]
    if(from&&sender(m)!==from)continue
    const hit=query?m.text.toLowerCase().indexOf(query):0
    if(hit<0&&!m.media?.some(f=>f.name.toLowerCase().includes(query)))continue
    if(messages.length===5)return {messages,before:messages.at(-1).source}
    const at=startOfPair(m.text,Math.max(0,hit-80))
    const stop=startOfPair(m.text,Math.min(m.text.length,at+320))
    messages.push({source:m.key,from:sender(m),to:m.to,text:m.text.slice(at,stop),
      offset:at||undefined,partial:at>0||stop<m.text.length||undefined,attachments:m.media})
  }
  return {messages}
}

// Keep the dependency edge but avoid copying whole reports into every successor.
export function prerequisite(answer,count,canRead=true){
  const text=answer.text
  // Text-only members cannot follow references. Retain the previous direct
  // dependency budget for them, never a copy of the wider conversation.
  const size=Math.min(1200,Math.floor(3600/count))*(canRead?1:10)
  if(text.length<=size)return {text}
  return {text:text.slice(0,startOfPair(text,size)),partial:true,...(canRead?{source:'m:'+answer.seq}:{})}
}
