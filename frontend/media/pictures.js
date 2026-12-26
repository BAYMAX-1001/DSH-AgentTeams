function installPictures(ctx){
  const conversation=ctx.get?.('conversation')
  if(!ctx.uiConversation?.userText||!conversation?.resolveDraftAttachments||!conversation.releaseDraftAttachment)return
  const {createPortal}=require('react-dom')
  const {useLayoutEffect}=React
  if(!createPortal||!useLayoutEffect)return
  const drafts=new Map()
  const imagesOf=field=>conversation.resolveDraftAttachments(field.state.getSnapshot().attachmentIds).filter(a=>a.kind==='image')
  const number=id=>{
    const field=drafts.get(id)
    if(!field||!field.state.getSnapshot().occurrences.some(o=>isPicture(o)&&o.ref===id))return 0
    return imagesOf(field).findIndex(a=>a.id===id)+1
  }
  ctx.effect(()=>{
    const css=document.createElement('style')
    css.textContent=inlineCSS
    document.head.append(css)
    return ()=>{css.remove();drafts.clear()}
  },'teams.inlineImageStyles')
  ctx.effect(()=>ctx.inputTriggers.registerSource({
    trigger:'@',name:imageSource,showGroupTitle:false,async candidates(){return []},onPick(){},
    codec:{
      clipboardText:id=>imageLabel(number(id)||1),
      async serialize(id){
        const n=number(id)
        if(!n)throw Error('草稿图片已失效，请删除后重新粘贴。')
        return imageLabel(n)
      }
    }
  }),'teams.inlineImages')
  ctx.uiConversation.userText.register({id:imageSource,order:10,match:findPicture})
  ctx.slots.inject('conversation.user.text.node',()=>ctx.slots.register({
    name:'conversation.user.text.node',key:imageSource
  },({node,raw})=>h('span',{className:'ati-target','data-ati-index':node.data.index},
    h('span',{className:'ati-fallback'},raw))))
  // Match only siblings in the same user message. DSH passes a single
  // authorized image to each gallery slot. Unmarked messages keep the
  // original factory, compact layout and any separate file cards.
  function Gallery({images,loadImage,align,compact,thumbnail,renderFactorySlot}){
    const here=useRef(null),[target,setTarget]=useState(null)
    useLayoutEffect(()=>{
      const row=here.current?.closest('[data-message-attachments]')
      const stack=row?.parentElement
      if(!stack)return
      const update=()=>{
        const index=[...row.querySelectorAll('.ati-gallery')].indexOf(here.current)+1
        const next=index&&stack.querySelector('[data-message-bubble] .ati-target[data-ati-index="'+index+'"]')
        setTarget(next||null)
      }
      update()
      const observer=new MutationObserver(update)
      observer.observe(stack,{childList:true,subtree:true,attributeFilter:['data-ati-index']})
      return ()=>observer.disconnect()
    },[])
    const gallery=renderFactorySlot('conversation.images.content',{images,loadImage,align,compact:target?false:compact,thumbnail})
    return h('span',{ref:here,className:'ati-gallery'+(target?' ati-homed':'')},
      target?createPortal(h('span',{className:'ati-rendered'},gallery),target):gallery)
  }
  ctx.slots.inject('conversation.chat.user.images',()=>ctx.slots.register({
    name:'conversation.chat.user.images',priority:50
  },Gallery))
  function Pictures({sid,input}){
    const last=useRef(null),[shown,show]=useState([])
    const binding=ctx.sessions.binding(sid)
    const field=binding&&conversation.input.for(binding.ctx)
    const pending=input.attachmentIds,locked=!['plain','claimed'].includes(input.phase)
    // An adopted draft can be ready before Lexical mounts the new
    // contenteditable. Its revision does not change when the root arrives.
    const [editorRoot,mount]=useState(null)
    useLayoutEffect(()=>field?.editor?.registerRootListener?.(root=>mount(root)),[field])
    useLayoutEffect(()=>{
      if(!field?.editor?.getRootElement||!field.projection||!field.caretSpan||!field.insertReference||!field.insertText||!pending)return
      const root=field.editor.getRootElement(),card=root?.closest('[data-composer-card]')
      if(!card)return
      const current=field.state.getSnapshot()
      if(current.draftRev!==input.draftRev||current.attachmentIds!==pending)return
      const refs=current.occurrences.filter(isPicture)
      const images=imagesOf(field)
      const prev=last.current?.field===field?last.current:null
      const owned=refs.map(o=>o.ref)
      const next=images.map(a=>a.id)
      if(!locked){
        last.current={field,ids:next,owned}
        // Deleting a chip must never leave a hidden image in a submission.
        for(const id of prev?.owned||[]){
          if(!owned.includes(id)&&next.includes(id)&&field.removeAttachment(id))conversation.releaseDraftAttachment(id)
        }
        const fresh=images.flatMap((a,i)=>owned.includes(a.id)||prev?.ids.includes(a.id)?[]:
          [{source:imageSource,ref:a.id,label:'附图'+(i+1),clipboardText:imageLabel(i+1)}])
        if(fresh.length&&(!current.claim||current.claim.name.startsWith('agentteams-'))&&field.addReferences(fresh))return
      }
      if(!refs.length){
        show(old=>old.length?[]:old)
        return
      }
      const render=()=>{
        const chips=[...root.querySelectorAll('[data-composer-chip="'+imageSource+'"]')]
        const list=refs.flatMap((o,i)=>{
          if(!chips[i])return []
          const image=images.find(a=>a.id===o.ref)
          const button=image&&[...card.querySelectorAll('[role="group"] button img')].find(el=>el.src===image.previewUrl)?.closest('button')
          return [{o,field,chip:chips[i],image,button,busy:button?.getAttribute('aria-busy')}]
        })
        show(old=>old.length===list.length&&list.every((a,i)=>a.chip===old[i].chip&&a.image===old[i].image&&
          a.button===old[i].button&&a.busy===old[i].busy&&a.o.ref===old[i].o.ref&&a.field===old[i].field)?old:list)
      }
      for(const a of images)drafts.set(a.id,field)
      render()
      const observer=new MutationObserver(render)
      observer.observe(card,{childList:true,subtree:true,attributeFilter:['aria-busy','src']})
      return ()=>{
        observer.disconnect()
        for(const a of images)if(drafts.get(a.id)===field)drafts.delete(a.id)
      }
    },[field,pending,input.draftRev,input.phase,editorRoot])
    useLayoutEffect(()=>{
      const hidden=new Set()
      const hide=el=>{el.setAttribute('data-ati-hidden','');hidden.add(el)}
      for(const {button,chip} of shown){
        if(!chip.isConnected||!button?.isConnected||!button.title||button.getAttribute('aria-busy')==='true')continue
        const rail=button.closest('[role="group"]')
        const item=rail&&[...rail.children].find(el=>el.contains(button))
        if(!item)continue
        hide(item)
        const holder=rail.parentElement?.parentElement
        if(holder&&holder.closest('[data-composer-card]')&&!holder.contains(chip)&&[...rail.children].every(el=>hidden.has(el)))hide(holder)
      }
      return ()=>{for(const el of hidden)el.removeAttribute('data-ati-hidden')}
    },[shown,input.phase,pending])
    return shown.map(({o,chip,field:owner,image,button})=>{
      if(field!==owner)return null
      const remove=()=>{
        const range=imageSpan(field,o.ref)
        if(!locked&&range&&field.insertText('',range))field.focus()
      }
      const action=(label,kind,click,content)=>h('button',{type:'button',className:'ati-action ati-'+kind,disabled:locked,
        title:label,'aria-label':label,onClick:e=>{e.stopPropagation();click()}},content)
      const preview=()=>field.editor.getRootElement()?.closest('[data-composer-card]')
      return createPortal(h('span',{className:'ati-draft'+(image?'':' ati-gone'),contentEditable:false,
        onMouseDown:e=>e.preventDefault(),onClick:e=>e.stopPropagation()},
        image?h('button',{type:'button',title:'查看原图',onClick:()=>{
          if(button?.isConnected)button.click()
          else [...preview()?.querySelectorAll('button img')||[]].find(el=>el.src===image.previewUrl)?.closest('button')?.click()
        }},h('img',{src:image.previewUrl,alt:image.file.name||'截图',draggable:false})):
        '图片已失效，请重新粘贴',
        image&&action('先点正文选位置，再将此图移至光标','move',()=>movePicture(field,o),'移至光标'),
        action('移除图片','remove',remove,'×')),chip,o.ref)
    })
  }
  ctx.slots.inject('conversation.input.dock',()=>ctx.slots.register({
    name:'conversation.input.dock',id:'local-inline-images',order:-25,inject:sid=>({sid})
  },Pictures))
}
