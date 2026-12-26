// A Markdown workspace image is displayed through DSH's file route.
// Copy the visible pixels only, without re-opening a path from prose.
function renderedFileImage(img){
  if(!img.complete||!img.naturalWidth||!img.getClientRects().length)return
  const src=img.currentSrc||img.src
  let url
  try{url=new URL(src)}catch{return}
  if(url.protocol!==location.protocol||url.host!==location.host||!url.pathname.endsWith('/api/file')||
    !/\.(png|jpe?g|webp|gif)$/i.test(url.searchParams.get('path')||''))return
  return async signal=>{
    const check=()=>{
      if(signal.aborted||!img.isConnected||(img.currentSrc||img.src)!==src)throw Error('图片已变更')
    }
    check()
    const canvas=document.createElement('canvas')
    if(img.naturalWidth*img.naturalHeight>24000000)throw Error('图片尺寸过大，请单独打开')
    canvas.width=img.naturalWidth;canvas.height=img.naturalHeight
    canvas.getContext('2d').drawImage(img,0,0)
    const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
    check()
    if(!png)throw Error('图片转换失败')
    return png
  }
}
function messagePictures(sid,data,item,native=[],button){
  const source=ref=>async signal=>readChatImage(await ctx.uiConversation.imageUrl(sid,ref),signal)
  const images=native.map(source)
  const tail=button?.closest?.('[data-chat-flow-kind="turn-tail"]')
  if(tail&&!images.length&&!item?.deleted&&!item?.edited){
    const host=tail.closest('[data-conversation-content]')
    const nodes=ctx.uiConversation.binding(sid)?.target?.('chat')?.getSnapshot()?.nodes
    const seq=nodes?.get(tail.dataset.chatNodeKey)?.data.closing?.finalNode?.seq
    if(seq!=null&&host?.dataset.conversationSession===sid){
      for(const step of host.querySelectorAll('[data-chat-flow-kind="assistant-step"]:not([data-chat-group-part="reasoning"])')){
        if(step.dataset.chatTurn!==tail.dataset.chatTurn||nodes.get(step.dataset.chatNodeKey)?.data.finalNode?.seq!==seq)continue
        for(const img of step.querySelectorAll('img')){
          const load=renderedFileImage(img)
          if(load)images.push(load)
        }
      }
    }
  }
  if(!item||item.deleted)return images
  const files=[...(!native.length&&item.kind!=='reply'?(item.media||[]).map(f=>edition46(item,f)).filter(Boolean):[]),
    ...(deliveryEntries(item)||[])].filter(raster)
  for(const f of files)images.push(async signal=>{
    const {raw}=await fetchDelivery({sid,team:data.team,bindingId:data.bindingId},f,signal)
    return new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:f.mediaType})
  })
  return images
}
function nativeCopy(button){
  const bar=button.closest('[data-clock]'),row=bar?.closest('[data-chat-node-key]')
  const sid=row?.closest('[data-conversation-content]')?.dataset.conversationSession
  if(!sid||bar.querySelector('button')!==button||!ctx.sessions.binding(sid)||
    !/^(?:复制|已复制|copy|copied)$/i.test(button.getAttribute('aria-label')))return
  const chat=ctx.uiConversation.binding(sid)?.target?.('chat')
  const key=row.dataset.chatNodeKey,node=chat?.getSnapshot()?.nodes?.get(key)
  if(!node||node.kind!==row.dataset.chatFlowKind)return
  const mine=node.kind==='user'||node.kind==='steering'
  if(!mine&&node.kind!=='turn-tail')return
  const closing=node.data.closing,id=mine?node.data.messageId:closing?.finalNode?.messageId
  const blocks=mine?node.data.content:closing?.blocks
  if(!Array.isArray(blocks))return
  const data=latest(sid)
  const item=id&&data?.sessionId===sid?data.group?.find(m=>m.key===(mine?'u:':'a:')+id):null
  if(item?.deleted||item?.edited)return
  const refs=[],texts=[]
  for(const block of blocks){
    const type=mine?block?.type:block?.kind
    if(type==='text')texts.push(block.text)
    if(type==='image'&&block.attachment)refs.push(block.attachment)
  }
  const images=messagePictures(sid,data,item,refs,button)
  if(!images.length)return
  const valid=()=>row.isConnected&&row.dataset.chatNodeKey===key&&
    row.closest('[data-conversation-content]')?.dataset.conversationSession===sid&&
    (!item||currentMessage(sid,data,item))
  return {parts:chatCopyParts(texts.join(''),images),valid}
}
function currentMessage(sid,data,item){
  const live=latest(sid)
  return !disposed&&live?.sessionId===sid&&live.bindingId===data.bindingId&&live.team===data.team&&
    live.group?.some(m=>m.key===item.key&&!m.deleted&&m.version===item.version)
}
function selectedPictures(){
  const selection=document.getSelection()
  if(!selection||selection.isCollapsed||selection.rangeCount!==1)return
  const range=selection.getRangeAt(0),root=range.commonAncestorContainer
  const el=root.nodeType===1?root:root.parentElement
  if(!el?.closest('[data-conversation-content]')||el.isContentEditable)return
  const parts=[],urls=[]
  const textOf=fragment=>{
    const copy=fragment.cloneContents()
    for(const n of copy.querySelectorAll('.ati-fallback,[hidden],script,style'))n.remove()
    for(const br of copy.querySelectorAll('br'))br.replaceWith('\n')
    return copy.textContent
  }
  const cursor=range.cloneRange()
  for(const img of el.querySelectorAll('[data-message-attachments] img,.ati-rendered img,[data-chat-group-part="response"] img')){
    if(!range.intersectsNode(img)||!img.getClientRects().length||img.closest('.at-native-sender,.at9-avatar'))continue
    const url=img.currentSrc||img.src
    const load=/^blob:|^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(url)?
      signal=>readChatImage(url,signal):renderedFileImage(img)
    if(!load)continue
    const before=cursor.cloneRange()
    before.setEndBefore(img)
    parts.push(textOf(before),load)
    urls.push([img,url])
    cursor.setStartAfter(img)
  }
  if(!urls.length)return
  parts.push(textOf(cursor))
  return {parts,valid:()=>urls.every(([img,url])=>img.isConnected&&(img.currentSrc||img.src)===url)}
}
ctx.effect(()=>{
  if(typeof document==='undefined'||!document.addEventListener)return
  let active,notice,timer
  const notify=(text,failed)=>{
    if(disposed)return
    if(deliveryMenus?.notify)return deliveryMenus.notify(text,!failed)
    notice?.remove();clearTimeout(timer)
    notice=document.createElement('div')
    notice.setAttribute('role',failed?'alert':'status')
    notice.style.cssText='position:fixed;bottom:88px;left:50%;transform:translateX(-50%);padding:8px 14px;background:#202827;color:white;border-radius:10px;z-index:2147483646;font-size:14px;pointer-events:none'
    notice.textContent=text;document.body.append(notice)
    timer=setTimeout(()=>notice.remove(),2500)
  }
  const handle=event=>{
    if(event.defaultPrevented)return
    const button=event.type==='click'&&event.target?.closest?.('button[aria-label]')
    const msg=event.type==='copy'?selectedPictures():button&&nativeCopy(button)
    if(!msg)return
    event.preventDefault();event.stopImmediatePropagation()
    active?.abort()
    const task=active=new AbortController()
    copyChatParts(msg.parts,task.signal,msg.valid).then(count=>{
      if(!task.signal.aborted)notify('已复制消息，含 '+count+' 张图片')
    },()=>{if(!task.signal.aborted)notify('未能复制图片，请检查图片加载状态和剪贴板权限。',true)})
  }
  document.addEventListener('click',handle,true)
  document.addEventListener('copy',handle,true)
  document.addEventListener('paste',pasteChatImages,true)
  return ()=>{
    active?.abort();notice?.remove();clearTimeout(timer)
    document.removeEventListener('click',handle,true)
    document.removeEventListener('copy',handle,true)
    document.removeEventListener('paste',pasteChatImages,true)
  }
},'teams.messageClipboard')
ctx.effect(()=>{
  if(typeof window==='undefined'||!window.location)return
  const locate=async()=>{
    if(!window.location.hash.startsWith('#team-message='))return
    try{
      const [sid,key]=JSON.parse(decodeURIComponent(window.location.hash.slice(14)))
      if(typeof sid!=='string'||typeof key!=='string'||key.length>180||sid.length>128)return
      const data=await api('sessionInfo',{session:sid})
      if(!data.group?.some(m=>m.key===key&&!m.deleted)||data.sessionId!==sid)return
      await navigate(sid,{message:key})
      if(right?.mounted.getSnapshot()===sid)openPanel(sid,{message:key})
    }catch{}
  }
  window.addEventListener('hashchange',locate)
  const timer=setTimeout(locate,600)
  return ()=>{clearTimeout(timer);window.removeEventListener('hashchange',locate)}
},'teams.groupLinks')
