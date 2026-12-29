// Redraw the chosen raster locally to strip metadata. The preview uses the
// exact bytes the user may later submit, never a file path or remote URL.
async function evidencePicture143(file){
  if(!['image/png','image/jpeg'].includes(file.type)||!file.size||file.size>6*1024*1024)throw Error()
  const header=new Uint8Array(await file.slice(0,8).arrayBuffer())
  const signature=file.type==='image/png'?[137,80,78,71,13,10,26,10]:[255,216,255]
  if(signature.some((b,i)=>header[i]!==b))throw Error()
  const frame=await createImageBitmap(file)
  try{
    if(!frame.width||!frame.height||frame.width*frame.height>32000000)throw Error()
    const canvas=document.createElement('canvas')
    const ctx=canvas.getContext('2d')
    for(const edge of [1920,1280,960]){
      const scale=Math.min(1,edge/Math.max(frame.width,frame.height))
      canvas.width=Math.max(1,Math.round(frame.width*scale))
      canvas.height=Math.max(1,Math.round(frame.height*scale))
      ctx.fillStyle='#fff'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.drawImage(frame,0,0,canvas.width,canvas.height)
      const data=canvas.toDataURL('image/jpeg',.9).split(',')[1]
      if(data&&data.length<=1398100)return {mediaType:'image/jpeg',data}
    }
    throw Error()
  }finally{frame.close()}
}

// The attachment factory's preview arm accepts a browser-local URL. Never
// register a durable attachment or add it to the ordinary draft on preview.
function AnswerThumbnail146({picture,index,renderFactorySlot,large,expand}){
  return React.useMemo(()=>{
    const url='data:image/jpeg;base64,'+picture.data,name='回答图片 '+(index+1)
    const fallback=h(AnswerButton146,{type:'button',className:'at9-link','aria-label':'查看'+name,
      onClick:()=>expand(large?null:picture)},h('img',{alt:name,src:url}))
    if(typeof renderFactorySlot!=='function')return fallback
    try{
      return renderFactorySlot('conversation.images.content',{
        images:[{preview:{url,name}}],loadImage:async()=>url,align:'start',thumbnail:true
      },{fallback})||fallback
    }catch{return fallback}
  },[picture,index,renderFactorySlot,large,expand])
}

function EvidenceImages143({images=[],onChange,disabled,onBusy,compact=false,renderFactorySlot}){
  const picker=useRef(null),working=useRef(false)
  const [busy,lock]=useState(false),[error,warn]=useState(''),[large,expand]=useState(null)
  useEffect(()=>()=>{working.current=false},[])
  async function add(files){
    if(!files.length||disabled||working.current)return
    if(files.length+images.length>3)return warn('最多附 3 张图片，本次选择未添加。')
    working.current=true
    onBusy?.(true)
    lock(true)
    warn('')
    try{
      const next=images.slice()
      for(const file of files){
        next.push(await evidencePicture143(file))
        if(!working.current)return
      }
      onChange(next)
    }catch{
      if(working.current)warn('本次选择未添加。请使用每张 6 MB、3200 万像素以内的 PNG 或 JPEG 图片。')
    }finally{
      if(working.current){
        working.current=false
        lock(false)
        onBusy?.(false)
      }
    }
  }
  // Handle only pasted files inside this review. Leave plain text paste
  // and the main conversation's attachment tray alone.
  useEffect(()=>{
    const scope=picker.current?.closest(compact?'.at143-reply':'.at26-controls')
    const paste=e=>{
      const files=Array.from(e.clipboardData?.files||[])
      if(!files.length)return
      e.preventDefault()
      e.stopPropagation()
      if(working.current)return warn('正在处理图片，请稍后再次粘贴。')
      add(files)
    }
    scope?.addEventListener('paste',paste)
    return ()=>scope?.removeEventListener('paste',paste)
  })
  if(compact)return box('at143-upload',
    h('input',{type:'file',hidden:true,multiple:true,ref:picker,accept:'image/png,image/jpeg',
      disabled:disabled||busy||images.length>=3,'aria-label':'选择回答图片',onChange:e=>{add(Array.from(e.target.files));e.target.value=''}}),
    h(AnswerButton146,{type:'button','aria-label':'添加回答图片',title:'添加图片或直接粘贴 · PNG / JPEG · 最多 3 张',className:'at9-link',
      disabled:disabled||busy||images.length>=3,onClick:()=>picker.current?.click()},
      answerUi146.IconPlusOutlineRegular?h(answerUi146.IconPlusOutlineRegular,{size:16}):glyph('image')),
    (images.length>0||error||busy)&&box('at143-thumbs',
      ...images.map((picture,i)=>h('div',{key:i,className:large===picture?'at143-zoom':''},
        h(AnswerThumbnail146,{picture,index:i,renderFactorySlot,large:large===picture,expand}),
        h(AnswerButton146,{type:'button',disabled:disabled||busy,className:'at143-remove','aria-label':'移除回答图片 '+(i+1),
          onClick:()=>{expand(null);warn('');onChange(images.filter((_,n)=>n!==i))}},
          answerUi146.IconCloseOutlineMedium?h(answerUi146.IconCloseOutlineMedium,{size:12}):'×'))),
      busy&&span('at9-subtle','正在处理图片…'),error&&h('div',{role:'alert',className:'at9-error'},error)))
  return box('at26-fields at143-evidence-images',
    h('input',{type:'file',hidden:true,multiple:true,ref:picker,accept:'image/png,image/jpeg',
      disabled:disabled||busy||images.length>=3,'aria-label':'选择复验图片',
      onChange:e=>{add(Array.from(e.target.files));e.target.value=''}}),
    box('at9-links',btn(busy?'正在处理图片…':'添加图片',()=>picker.current?.click(),'at9-action',disabled||busy||images.length>=3),
      box('at9-subtle','可在文字框粘贴截图 · PNG / JPEG · '+images.length+'/3')),
    ...images.map((picture,i)=>h('div',{key:i,className:'at9-links'},
      h('button',{type:'button',className:'at9-link','aria-label':(large===picture?'缩小':'放大')+'复验图片 '+(i+1),
        style:{maxWidth:'100%',minWidth:0},onClick:()=>expand(large===picture?null:picture)},
        h('img',{alt:'复验图片 '+(i+1),src:'data:image/jpeg;base64,'+picture.data,
          style:{width:large===picture?'100%':82,maxWidth:'100%',height:large===picture?'auto':56,objectFit:'contain',borderRadius:5}})),
      btn('移除图 '+(i+1),()=>{expand(null);warn('');onChange(images.filter((_,n)=>n!==i))},'at9-link',disabled||busy))),
    images.length>0&&box('at9-subtle','提交后，压缩图将保存到 DSH 附件库并发送给负责人模型。请先遮挡敏感信息，仍需填写文字依据。'),
    error&&h('div',{role:'alert',className:'at9-error'},error))
}
