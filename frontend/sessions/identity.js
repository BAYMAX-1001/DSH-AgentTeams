// Keep DSH's own markdown, tool cards, file picker and input state intact.
// Its assistant renderer is a single keyed slot with no prefix extension.
const pastLeaders=new WeakMap()
function decorate(root,speaker,mention,team){
  const selector='[data-chat-flow-kind="assistant-step"]:not([data-chat-group-part="reasoning"])'
  // Page translators can replace React's text nodes with wrappers. Subsequent
  // chunks then update detached nodes, leaving just the start of each paragraph.
  // Protect the team transcript before new steps arrive, never the composer
  // or the whole DSH page. The host may remount or reuse its chat column.
  const flow='[data-chat-flow]',targets=team?flow+','+selector:selector
  const guarded=new Map()
  const protect=el=>{
    if(guarded.has(el))return
    const prior=el.getAttribute('translate'),hadClass=el.classList.contains('notranslate')
    guarded.set(el,()=>{
      if(!hadClass)el.classList.remove('notranslate')
      if(el.getAttribute('translate')!=='no')return
      if(prior===null)el.removeAttribute('translate')
      else el.setAttribute('translate',prior)
    })
    el.setAttribute('translate','no')
    el.classList.add('notranslate')
  }
  const badge=(speaker,mention)=>{
    const node=document.createElement(mention?'button':'div')
    node.className='at-native-sender notranslate'
    node.setAttribute('translate','no')
    node.lang='zh-CN'
    if(mention){node.type='button';node.title='@'+speaker.name;node.onclick=mention}
    const p=portrait(speaker)
    const img=document.createElement(p.src?'img':'span')
    if(p.src){
      if(p.fallback){
        img.style.background=p.tint
        img.decoding='async'
        img.loading='lazy'
        img.onerror=()=>{img.onerror=null;img.src=p.fallback}
      }
      img.src=p.src;img.alt=''
    }else{img.textContent=p.symbol;img.style.background=p.tint}
    node.append(img,document.createTextNode(speaker.name))
    if(speaker.isLeader){
      const role=document.createElement('small')
      role.textContent='负责人';node.append(role)
    }
    return node
  }
  const mark=row=>{
    if(row.closest('[data-conversation-content]')!==root)return
    if(team&&row.matches(flow))return protect(row)
    if(team&&!row.closest(flow))protect(row)
    if(row.querySelector(':scope > .at-native-sender'))return
    const past=pastLeaders.get(row)
    row.prepend(badge(past||speaker,past?null:mention))
  }
  const changeAuthor=e=>{
    const target=e.target
    if(target.closest('[data-conversation-content]')!==root||!target.matches(selector))return
    target.querySelector(':scope > .at-native-sender')?.remove()
    mark(target)
  }
  root.addEventListener('at-leader',changeAuthor)
  const observer=new MutationObserver(changes=>{
    for(const change of changes)for(const el of change.addedNodes){
      if(el.nodeType!==1||el.classList.contains('at-native-sender'))continue
      if(el.matches(targets))mark(el)
      el.querySelectorAll(targets).forEach(mark)
    }
    for(const [el,restore] of guarded)if(!root.contains(el)){
      restore();guarded.delete(el)
    }
  })
  root.querySelectorAll(targets).forEach(mark)
  observer.observe(root,{childList:true,subtree:true})
  return ()=>{
    observer.disconnect()
    root.removeEventListener('at-leader',changeAuthor)
    for(const restore of guarded.values())restore()
    root.querySelectorAll('.at-native-sender').forEach(n=>{
      if(n.closest('[data-conversation-content]')===root)n.remove()
    })
  }
}
