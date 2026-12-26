// One system clipboard item can carry several representations. DSH and
// rich editors get the original files, bitmap-only apps get one PNG.
const clipboardRaster=/^image\/(png|jpeg|webp|gif)$/i
function chatCopyParts(text,images){
  const parts=[],used=new Set()
  let start=0,match
  while((match=findPicture(text,start))){
    const i=match.data.index-1
    parts.push(text.slice(start,match.start))
    if(images[i]&&!used.has(i)){parts.push(images[i]);used.add(i)}
    else parts.push(text.slice(match.start,match.end))
    start=match.end
  }
  parts.push(text.slice(start))
  images.forEach((image,i)=>{if(!used.has(i))parts.push(image)})
  return parts
}
async function readChatImage(url,signal){
  // Only URLs already resolved by the session's image service. Never
  // follow a URL in a message or fetch remote Markdown on a copy click.
  if(!/^blob:|^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(url))throw Error('图片尚未加载')
  const response=await fetch(url,{signal})
  if(!response.ok)throw Error('图片已失效')
  return response.blob()
}
async function clipboardPng(blobs){
  if(blobs.length===1&&blobs[0].type==='image/png')return blobs[0]
  const frames=[]
  try{
    let width=0,height=0,pixels=0
    for(const blob of blobs){
      const frame=await createImageBitmap(blob)
      frames.push(frame)
      width=Math.max(width,frame.width);height+=frame.height
      pixels+=frame.width*frame.height
      if(pixels>64000000)throw Error('图片尺寸过大，请分开复制')
    }
    const scale=Math.min(1,8192/width,16384/height,Math.sqrt(24000000/(width*height)))
    const canvas=document.createElement('canvas')
    canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale)
    const ctx=canvas.getContext('2d')
    let y=0
    for(const frame of frames){
      ctx.drawImage(frame,0,Math.round(y*scale),Math.ceil(frame.width*scale),Math.round((y+frame.height)*scale)-Math.round(y*scale))
      y+=frame.height
    }
    return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('图片转换失败')),'image/png'))
  }finally{for(const frame of frames)frame.close()}
}
async function copyChatParts(parts,signal,valid){
  const plain=parts.filter(p=>typeof p==='string').join('')
  const sources=parts.filter(p=>typeof p==='function')
  if(!sources.length)return navigator.clipboard.writeText(plain)
  if(!navigator.clipboard?.write||typeof ClipboardItem!=='function')throw Error('当前浏览器无法复制图片，请使用本机或 HTTPS 页面并允许剪贴板权限')
  const check=()=>{
    if(signal.aborted||!valid())throw Error('消息已变化，请重新选择')
  }
  const images=Promise.all(sources.map(load=>load(signal))).then(blobs=>{
    check()
    if(blobs.some(b=>!b.size||!clipboardRaster.test(b.type)))throw Error('无法读取消息图片')
    return blobs
  })
  const html=images.then(async blobs=>{
    const urls=await Promise.all(blobs.map(blob=>new Promise((resolve,reject)=>{
      const reader=new FileReader()
      reader.onerror=()=>reject(Error('无法读取图片'))
      reader.onload=()=>resolve(reader.result)
      reader.readAsDataURL(blob)
    })))
    check()
    let index=0
    const body=parts.map(p=>typeof p==='string'?
      p.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replace(/\r?\n/g,'<br>'):
      '<img src="'+urls[index++]+'" alt="附图'+index+'">').join('')
    return new Blob(['<div data-dsh-chat-copy="1" style="white-space:pre-wrap">'+body+'</div>'],{type:'text/html'})
  })
  const png=images.then(clipboardPng).then(blob=>{check();return blob})
  // Begin the write during user activation, even if loading a large
  // attachment takes longer. Observe both promises on early denial.
  const formats={'text/html':html,'image/png':png}
  if(plain)formats['text/plain']=new Blob([plain],{type:'text/plain'})
  const pending=Promise.all([html,png])
  try{
    await Promise.all([pending,navigator.clipboard.write([new ClipboardItem(formats)])])
  }catch(e){await pending.catch(()=>{});throw e}
  return sources.length
}
function pasteChatImages(event){
  const transfer=event.clipboardData
  if(!transfer||event.defaultPrevented||!event.target?.closest?.('[data-composer-card] [contenteditable="true"]'))return
  const html=transfer.getData('text/html')
  if(!html.includes('data-dsh-chat-copy="1"')||html.length>48*1024*1024)return
  // Read inert inline data only. Dispatch through the standard DSH file
  // intake so the host still validates file count, size and permissions.
  try{
    const files=new DataTransfer()
    for(const hit of html.matchAll(/<img\b[^>]*?\ssrc="data:image\/(png|jpeg|webp|gif);base64,([a-zA-Z0-9+/]+=*)"/gi)){
      if(files.files.length>=32)return
      const bytes=Uint8Array.from(atob(hit[2]),c=>c.charCodeAt(0))
      files.items.add(new File([bytes],'image-'+(files.files.length+1)+'.'+hit[1],{type:'image/'+hit[1]}))
    }
    if(!files.files.length)return
    files.setData('text/plain',transfer.getData('text/plain'))
    const paste=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:files})
    if(paste.clipboardData?.files.length&&!event.target.dispatchEvent(paste)){
      event.preventDefault();event.stopImmediatePropagation()
    }
  }catch{} // Older webviews can still paste the standard PNG.
}
