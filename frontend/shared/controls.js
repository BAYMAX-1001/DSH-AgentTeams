const iconPaths={
  pencil:'M4 16 16.5 3.5a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3L8 20l-5 1 1-5ZM14.5 5.5l4 4',
  expand:'M9 4H4v5M15 4h5v5M4 15v5h5M20 15v5h-5',minus:'M5 12h14',
  backStep:'M19 5 9 12l10 7ZM5 5v14',
  image:'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15 8h.01',
  plus:'M12 5v14M5 12h14',x:'M6 6l12 12M18 6 6 18',chev:'m9 6 6 6-6 6',down:'m6 9 6 6 6-6',arrow:'M4 12h16m-5-5 5 5-5 5',check:'m5 12 4.5 4.5L19 7',
  left:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM9 4v16',
  right:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM15 4v16',
  grid:'M3 5q0-2 2-2h3q2 0 2 2v3q0 2-2 2H5q-2 0-2-2ZM14 5q0-2 2-2h3q2 0 2 2v3q0 2-2 2h-3q-2 0-2-2ZM3 16q0-2 2-2h3q2 0 2 2v3q0 2-2 2H5q-2 0-2-2ZM14 16q0-2 2-2h3q2 0 2 2v3q0 2-2 2h-3q-2 0-2-2Z',
  team:'M13.8 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM3 20v-1a5 5 0 0 1 5-5h3.5a5 5 0 0 1 5 5v1M17 4.6a3.8 3.8 0 0 1 0 7.2M18.5 14.8Q22 16 22 20',
  history:'M3.6 10a8.6 8.6 0 1 1 1.2 7M3 4.5V10h5.5M12 7.5V12l3.5 2',
  search:'M18 10.6a7.4 7.4 0 1 1-14.8 0 7.4 7.4 0 0 1 14.8 0Zm-2 5.2 5 5',
  folder:'M3 6a2 2 0 0 1 2-2h5l2.4 3H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18',
  chat:'M20.5 14.4C19.3 18 16 20 12 20c-1.7 0-3.1-.3-4.5-.8L3 20.5l1.3-4.1A8.4 8.4 0 0 1 3 12c0-4.8 4-8.4 9-8.4s9 3.6 9 8.4c0 .8-.2 1.7-.5 2.4ZM8 10h8M8 14h5',
  settings:'M12 3l2 .2.9 2.1 1.8.8 2.1-.7 2.1 3.3-1.5 1.7v3.1l1.5 1.8-2.1 3.3-2.1-.7-1.8.8-.9 2.1-4 .1-.9-2.2-1.8-.8-2.1.7-2.1-3.3 1.5-1.8v-3.1L3.1 8.7l2.1-3.3 2.1.7 1.8-.8.9-2.1ZM15.2 12a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 0 1 6.4 0Z',
  pause:'M8 5v14M16 5v14',play:'M7 4.5 19 12 7 19.5Z',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  chart:'M4 20v-7h3v7ZM10.5 20V4h3v16ZM17 20V9h3v11Z',
  book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  pulse:'M2 12h5l3-8 4 16 3-8h5',
  panel:'M7 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 3h6q1 0 1 1v2q0 1-1 1H9q-1 0-1-1V4q0-1 1-1Zm-2 9 1.5 1.5 3-3m2.5 2h3M7 17h3m4 0h3',
  branch:'M3 12h3q3 0 3-3V7q0-2 2-2h10M9 12h12M6 12q3 0 3 3v2q0 2 2 2h10m-3-3 3 3-3 3M18 2l3 3-3 3m0 1 3 3-3 3',
  at:'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM16 8v6q0 2.5 2.3 2.5c3.6 0 4-6.9.4-10.6A9 9 0 1 0 16 20',
  clip:'M20.4 11.2 11.6 20a5.6 5.6 0 0 1-8-8L13 2.9a3.8 3.8 0 0 1 5.4 5.4l-9.2 9.1a2 2 0 0 1-2.9-2.8l8.2-8.2',
  send:'M21 3 3 10.4l7.5 2.8 3 7.8L21 3ZM10.5 13.2 21 3',
  file:'M6 3h8l5 5v11q0 2-2 2H6q-2 0-2-2V5q0-2 2-2ZM13 3v6h6M8 13h7m-7 4h5',
  sheet:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 9h18M3 15h18M10 9v12',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
  more:'M5 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2M19 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2',
  step:'M5 5l10 7-10 7ZM19 5v14',reset:'M3.5 10a8.5 8.5 0 1 1 1.8 7.4M3 4v6h6',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5M12 7.5h.01',
  stop:'M6 5h12q1 0 1 1v12q0 1-1 1H6q-1 0-1-1V6q0-1 1-1Z'
};
const artwork={
  lead:['#c7ebdc','<path d="M19 45Q4 45 6 31q6-2 12 7 0-11 7-13 6 11-1 19" fill="#248977"/><path d="M36 24q4-12 12-11l3 10" fill="#228677"/><path fill="#35ad92" d="M14 45Q13 24 41 21t31 22q0 21-29 22-24 0-29-20Z"/><path fill="#fff9db" stroke="none" d="M24 54Q47 38 70 49q-4 14-26 14-14 0-20-9Z"/><path d="M37 44q-10-8-16 0 3 9 14 6" fill="#268f81"/><path d="M46 38v3m15-4v3" stroke-width="3.5"/><path d="M50 44q3 5 7 0"/><path d="M42 45h3m17-1h3" stroke="#f39f8e" stroke-width="3.3"/><path stroke="#fff" d="M29 29q4-3 10-3"/><circle cx="65" cy="17" r="4" fill="#effefb" stroke="#65b7a4" stroke-width="1.6"/>'],
  gold:['#ffebb9','<path d="M22 38Q5 22 6 35q1 7 6 9-10 8-1 12 6 2 14-7" fill="#f39c43"/><path d="M31 23q8-16 19-8l-3 10" fill="#ee8c39"/><path d="M21 51C10 26 43 13 58 24Q77 36 65 53 47 73 21 51Z" fill="#ffca44"/><path stroke="none" fill="#fff1bf" d="M28 52q18-8 37-5-8 17-29 10Z"/><path d="M32 40q-6-3-10 3 3 7 10 4" fill="#eca040"/><path d="M42 35v3m16-3v3" stroke-width="3.7"/><path d="M48 41q3 5 6 0"/><path d="M37 42h4m19 0h4" stroke="#ff9674" stroke-width="3.8"/><path d="M29 30q3-3 8-4" stroke="white"/><path d="M64 9v11m-5-5h10" stroke="#e99e31" stroke-width="2.6"/>'],
  blue:['#cee6ff','<path d="M25 47Q16 53 11 44 4 45 6 34q7-1 11 5 1-9 8-9 3 6-1 12" fill="#5c95ed"/><path d="M18 50C31 46 24 25 46 23S73 40 68 52Q62 68 36 64 22 61 18 50Z" fill="#5c9deb"/><path d="M30 58q22-14 38-10-3 15-23 15-10 0-15-5Z" fill="#fff8e9" stroke="none"/><path d="M38 47q-10-3-10 4 2 9 11 4" fill="#4987d3"/><path d="M45 40v2m15-2v2" stroke-width="3.4"/><path d="M50 46q3 4 6 0"/><path d="M40 47h4m17-1h3" stroke="#ffaf9e" stroke-width="3.4"/><path d="M45 19q-1-10-9-7m10 7q2-11 10-8" stroke="#4b9cdf" stroke-width="3.4"/><path d="M33 35q2-4 6-5" stroke="white"/>'],
  pink:['#f9d9d4','<path fill="#ff9687" d="M18 40q-3-23 21-23 24 0 23 25 0 6 5 8 7 4 2 11-6 4-13-3-3 14-16 3-10 12-16-3-10 9-15 1-2-7 5-9 5-2 4-10Z"/><path d="M25 58v-4m15 7v-5m16 2v-5" fill="none"/><path d="M31 37v3m18-3v3" stroke-width="3.6"/><ellipse cx="40" cy="44" rx="4.7" ry="3.9" fill="#f3736e"/><path d="M25 43h4m22 0h4" stroke="#f3757d" stroke-width="4"/><path d="M25 31q2-5 7-6" stroke="#fff1de" stroke-width="3.2"/><path d="M52 20q2-12 11-7 5 6-7 10" fill="#ffe69a"/><path d="M52 20q-10-10-12-2-1 6 12 5" fill="#ffdf78"/>'],
  me:['#eee6d9','<path d="M13 83Q15 58 39 57t29 26" fill="#5a7066"/><path d="M20 44q-4-25 19-28Q64 18 61 44q8-4 6 5-1 6-8 5-7 12-19 12T21 54q-9 0-8-7 0-4 7-3Z" fill="#ffdbb7"/><path d="M17 44Q6 31 19 20q4-11 16-8Q49 6 53 15q18 3 10 28-8-4-10-17-4 9-21 9l3-5q-5 6-18 14Z" fill="#43403b"/><g stroke-width="2"><circle cx="30" cy="45" r="8" fill="#fff" fill-opacity=".43"/><circle cx="50" cy="45" r="8" fill="#fff" fill-opacity=".43"/><path d="M38 44h4M30 44v2m20-2v2M37 55q3 4 7 0"/></g>']
};
// Encode only the built-in illustrations. Uploaded avatars still use the validated JPEG path.
const portraits=Object.fromEntries(Object.entries(artwork).map(([key,[bg,art]])=>[key,
  'data:image/svg+xml;charset=UTF-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="'+bg+'"/><g stroke="#2b3837" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4">'+art+'</g></svg>')]))
const glyph=(name,cls='')=>h('svg',{className:'ico '+cls,viewBox:'0 0 24 24','aria-hidden':true},h('path',{d:iconPaths[name],style:name==='pause'?{strokeWidth:3.2}:undefined}))
const modes={agent:'我的智能体',team:'我的团队',log:'任务记录',usage:'用量与审计'}
const states={approval:'等待审批',recovering:'恢复中',rejected:'已拒绝',running:'运行中',done:'已完成',blocked:'待处理',interrupted:'已中断',queued:'等待接力',cancelled:'已取消'}
const route=m=>JSON.stringify([m.provider,m.model])
const opts=(values,selected,onChange,label)=>h('select',{value:selected,onChange:e=>onChange(e.target.value),'aria-label':label},values.map(([id,name])=>h('option',{key:id,value:id},name)))
const btn=(label,onClick,className='',disabled=false)=>h('button',{type:'button',className,onClick,disabled},label)
const box=(cls,...children)=>h('div',{className:cls},...children)
const row=(...kids)=>box('at-row',...kids)
const line=(...kids)=>box('at-row at-between',...kids)
const hint=text=>box('at-sub',text)
const tag=(text,ok)=>h('span',{className:'at-tag'+(ok?' at-green':'')},text)
const check=(label,value,set,disabled)=>h('label',null,h('input',{type:'checkbox',checked:!!value,onChange:e=>set(e.target.checked),disabled}),label)
const field=(label,el)=>h('label',{className:'at-field'},label,el)
const input=(value,set,placeholder,max=48,area=false)=>h(area?'textarea':'input',{value:value||'',onChange:e=>set(e.target.value),placeholder,maxLength:max,...area?{rows:4}:{}})
const faces=['🐟','🐠','🐱','🐶','🦊','🐼','🐧','🐰','🐻','🤖']
const tints=['#cdeaff','#fff0bd','#ffe0cf','#e9dbff','#ffdac8','#d5f0e1','#d3e2ff','#ffdeeb','#f2dec6','#c6eeee']
function portrait(a){
  if(a.avatar?.startsWith('data:image/jpeg;base64,'))return {src:a.avatar}
  const item=a.avatar?fixedPortrait(a.avatar):a.modelAvatar&&modelPortrait(a.model)
  if(item)return {src:'/plugins/dsh-agent-teams-local/portrait?v=1&id='+item.id,tint:item.tint,fallback:portraits.lead}
  const label=a.name||''
  const hash=Array.from(label).reduce((n,c)=>(n*31+c.codePointAt(0))>>>0,0)
  if(a.avatar?.startsWith('face-')){
    const index=Number(a.avatar.slice(5))
    if(index===0||index===1)return {src:portraits[index?'gold':'lead']}
    if(faces[index])return {symbol:faces[index],tint:tints[index]}
  }
  if((a.channel==='qq'||/bot/i.test(label))&&!/鱼|鲸/.test(label))return {symbol:faces[9],tint:tints[9]}
  const selected=/黄鱼|金鱼/.test(label)?'gold':/章鱼|丸子/.test(label)?'pink':/鲸|蓝鱼/.test(label)?'blue':
    /鱼/.test(label)?'lead':['lead','gold','blue','pink'][hash%4]
  return {src:portraits[selected]}
}
function face(a,size=40){
  const p=portrait(a)
  const style={display:'inline-grid',placeItems:'center',flex:'none',width:size,height:size,fontSize:typeof size==='number'?Math.round(size*.62):'calc(var(--av,38px)*.62)',lineHeight:1,
    background:p.tint,borderRadius:typeof size==='number'?Math.round(size*.25):'inherit',objectFit:'cover',verticalAlign:'middle'}
  return p.src?h('img',{style,src:p.src,alt:a.name?a.name+'的头像':'',
    ...p.fallback&&{loading:'lazy',decoding:'async',onError:e=>{
      if(e.currentTarget.getAttribute('src')===p.src)e.currentTarget.src=p.fallback
    }}}):h('span',{style,'aria-hidden':true},p.symbol)
}
// Personal appearance stays in this browser. Never include these bytes in
// an agent profile, message, exported workflow, or model context.
const selfKey='agentteams.appearance.self-v1'
const selfWatchers=new Set()
const readSelf=()=>{
  try{
    const value=localStorage.getItem(selfKey)
    return value&&value.length<=65536&&/^(?:face-\d|data:image\/jpeg;base64,[A-Za-z0-9+/]+=*)$/.test(value)?value:''
  }catch{return ''}
}
const notifySelf=()=>{for(const sync of selfWatchers)sync()}
const syncSelf=e=>{if(e.key===null||e.key===selfKey)notifySelf()}
function useSelf(){
  const [avatar,set]=useState(readSelf)
  useEffect(()=>{
    const sync=()=>set(readSelf())
    if(!selfWatchers.size)globalThis.addEventListener?.('storage',syncSelf)
    selfWatchers.add(sync)
    sync()
    return ()=>{
      selfWatchers.delete(sync)
      if(!selfWatchers.size)globalThis.removeEventListener?.('storage',syncSelf)
    }
  },[])
  return avatar
}
const myFace=(avatar,size)=>avatar?face({avatar,name:'我'},size):
  h('img',{src:portraits.me,alt:'我的头像',width:size,height:size,style:{flex:'none',borderRadius:Math.round(size*.25),verticalAlign:'middle'}})
function SelfEditor({initial,dismiss}){
  const modal=useRef(null),[value,choose]=useState(initial),[error,report]=useState(''),[decoding,wait]=useState(false)
  useEffect(()=>{
    const el=modal.current
    if(!el.open)el.showModal()
    return ()=>el.close()
  },[])
  const save=()=>{
    if(decoding)return
    try{
      if(readSelf()!==initial){report('头像已在其他页面更改，请重新打开后编辑。');return}
      if(value)localStorage.setItem(selfKey,value)
      else localStorage.removeItem(selfKey)
    }catch{report('浏览器无法保存头像，请检查本站的存储权限或可用空间。');return}
    notifySelf();dismiss()
  }
  return h('dialog',{ref:modal,className:'at-self-dialog notranslate','aria-label':'我的头像',
    onClick:e=>{if(e.target===modal.current)dismiss()},
    onKeyDown:e=>{if(e.key==='Escape')e.stopPropagation()},
    onCancel:e=>{e.preventDefault();dismiss()}},
    h('style',null,`
      dialog.at-self-dialog{margin:auto;padding:0;width:min(414px,calc(100vw - 28px));max-height:calc(100dvh - 36px);
        overflow:auto;box-sizing:border-box;border:1px solid light-dark(#dee6e5,#384148);border-radius:18px;
        color:light-dark(#172120,#ededee);background:light-dark(#fff,#232627);box-shadow:0 18px 72px #0b1c2333;
        font:14px/1.5 system-ui,"Microsoft YaHei",sans-serif;text-align:start}
      .at-self-dialog::backdrop{background:#0b1c2352}
      .at-self-dialog .self-shell{padding:22px;display:grid;gap:16px;min-width:0}
      .at-self-dialog .self-shell button{box-sizing:border-box;color:inherit;background:transparent;display:inline-flex;align-items:center;
        justify-content:center;font:inherit;font-size:13px;border:1px solid light-dark(#dbe3e0,#505655);border-radius:9px;cursor:pointer;padding:6px 12px}
      .at-self-dialog .self-shell button:is(:focus-visible,:hover){background:light-dark(#f1f8f6,#183b35);border-color:#168b74}
      .at-self-dialog .self-shell button.self-apply{background:#117762;border-color:#117762;color:white;font-weight:600}
      .at-self-dialog .self-shell button:disabled{opacity:.48;cursor:default}
      .at-self-dialog .self-sample,.at-self-dialog .self-ops,.at-self-dialog .self-foot{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .at-self-dialog .self-sample{gap:18px}
      .at-self-dialog .self-note{font-size:12px;color:light-dark(#657570,#b6bfbd);line-height:1.6}
      .at-self-dialog .self-options{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;margin-top:6px}
      .at-self-dialog .self-options button{border-color:transparent;padding:5px 0}
      .at-self-dialog .self-options button[aria-pressed=true]{background:light-dark(#e8f6f0,#183b35);border-color:#138269}
      .at-self-dialog .self-foot{justify-content:flex-end}
      .at-self-dialog .self-shell strong{font-size:17px}
      .at-self-dialog .self-shell [role=alert]{font-size:13px;color:light-dark(#b02a28,#ff9286)}
    `),
    box('self-shell',h('strong',null,'我的头像'),
      h(PortraitEditor,{personal:true,agent:{avatar:value},change:({avatar})=>choose(avatar),report,wait}),
      error&&h('div',{role:'alert'},error),
      box('self-note','只保存在当前浏览器，供此 DSH 地址下的所有团队使用。不会更改 DSH 账号头像。'),
      box('self-foot',btn('取消',dismiss),btn(decoding?'处理图片中…':'保存头像',save,'self-apply',value===initial||decoding||!!error))))
}
function SelfAvatar({size=26,place}){
  const avatar=useSelf(),[editing,start]=useState(null)
  if(!place)return myFace(avatar,size)
  return h(React.Fragment,null,
    h('button',{type:'button',className:'at-self-'+place,'aria-label':'更换我的头像',title:'更换我的头像','aria-haspopup':'dialog',
      onClick:e=>{e.stopPropagation();start(avatar)}},myFace(avatar,size),
      place==='home'&&h(React.Fragment,null,'我的头像',glyph('pencil'))),
    editing!==null&&h(SelfEditor,{initial:editing,dismiss:()=>start(null)}))
}
function PortraitEditor({agent,change,report,personal=false,wait}){
  const picker=useRef(null),ticket=useRef(0)
  const [models,showModels]=useState(()=>!!fixedPortrait(agent.avatar)||!agent.avatar&&!!agent.modelAvatar)
  useEffect(()=>()=>{ticket.current++},[])
  const select=avatar=>{ticket.current++;change({avatar});report('');wait?.(false)}
  async function choose(file){
    if(!file)return
    const id=++ticket.current
    let url
    wait?.(true)
    try{
      if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>6*1024*1024)throw Error()
      url=URL.createObjectURL(file)
      const img=new Image()
      img.src=url
      await img.decode()
      if(id!==ticket.current)return
      const w=img.naturalWidth,h=img.naturalHeight,n=Math.min(w,h)
      if(!n||w*h>40000000)throw Error()
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=160
      const ctx=canvas.getContext('2d')
      ctx.fillStyle='#fff';ctx.fillRect(0,0,160,160)
      ctx.drawImage(img,(w-n)/2,(h-n)/2,n,n,0,0,160,160)
      select(canvas.toDataURL('image/jpeg',.87))
    }catch{if(id===ticket.current)report('请使用 6 MB 以内的 PNG、JPEG 或 WebP 头像')}
    finally{if(id===ticket.current)wait?.(false);if(url)URL.revokeObjectURL(url)}
  }
  const file=h('input',{type:'file',hidden:true,accept:'image/png,image/jpeg,image/webp',ref:picker,
    'aria-label':personal?'上传我的头像':'上传智能体头像',onChange:e=>{choose(e.target.files[0]);e.target.value=''}})
  const buttons=[btn('上传头像',()=>picker.current?.click(),'border'),btn('恢复默认',()=>select(''))]
  const choices=faces.map((f,i)=>h('button',{type:'button',key:i,className:'at-choose','aria-label':'使用头像 '+f,
    'aria-pressed':agent.avatar==='face-'+i,onClick:()=>select('face-'+i)},face({avatar:'face-'+i},32)))
  if(personal)return h(React.Fragment,null,box('self-sample',myFace(agent.avatar,76),
    box('',file,box('self-ops',...buttons),box('self-note','PNG、JPEG 或 WebP，最大 6 MB',h('br'),'自动居中裁为正方形'))),
    box('',box('self-note','或选择一个内置头像'),box('self-options',...choices)))
  const automatic=!agent.avatar&&agent.modelAvatar
  const matched=automatic&&modelPortrait(agent.model)
  const mode=automatic?'跟随模型'+(matched?' · '+matched.name:agent.model?' · 使用经典头像':''):
    !agent.avatar?'经典默认':agent.avatar.startsWith('data:')?'自定义上传':'手动选择'
  const tab=(label,on)=>h('button',{type:'button','aria-pressed':models===on,onClick:()=>showModels(on)},label)
  return box('at-stack at-portrait-editor',
    row(face(agent,56),box('at-fill',h('strong',null,'智能体头像'),hint(mode)),file,...buttons),
    line(box('at-portrait-tabs',tab('模型头像',true),tab('经典头像',false)),
      models&&h('a',{className:'at-sub',href:'https://github.com/lokicorvus/crosspet/blob/397864f8b1d9b20f15181ad26bc5e738cddf3fe6/characters/LICENSE.md',
        target:'_blank',rel:'noopener noreferrer',title:'CrossPet · 上善无形、ZipZipPipe 及社区作者 · CC BY-NC-SA 4.0'},'CrossPet · 非商用授权')),
    models?box('at-portrait-grid',...modelPortraits.map(({id,name})=>{
      const avatar='model-'+id
      return h('button',{type:'button',className:'at-choose',key:id,'aria-label':'使用头像 '+name,title:'固定使用 '+name,
        'aria-pressed':agent.avatar===avatar,onClick:()=>select(avatar)},face({avatar},32))
    })):box('at-portrait-grid',...choices))
}
function addressed(text,people){
  if(!/^\s*[@＠]/.test(text))return
  const rest=text.trimStart().slice(1)
  return [...people].sort((a,b)=>b.name.length-a.name.length).find(a=>rest.startsWith(a.name))
}
const format=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
const currentRun=status=>['running','approval','recovering'].includes(status)
const bytes=n=>!Number.isFinite(n)?'大小未知':n>=1048576?(n/1048576).toFixed(1)+' MB':n>=1024?(n/1024).toFixed(1)+' KB':n+' B'
const stepState=n=>n.waitingForCapacity?'等待名额':n.native&&n.state==='failed'?'失败':n.claimed===false?'待认领':n.held&&n.state!=='running'?'已暂停':({
  pending:'等待中',running:n.held?'暂停中':'执行中',done:'已完成',failed:'未完成',invalid:'格式错误',blocked:'已阻塞'
}[n.state]||states[n.state]||'等待中')
const tick=t=>t?new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}):''
const stamp=t=>t?new Date(t).toLocaleDateString('zh-CN',{year:'numeric',month:'numeric',day:'numeric'}):''
const span=(className,...children)=>h('span',{className},...children)
const runBars=()=>span('eq',h('i'),h('i'),h('i'),h('i'))
function elapsed(ms){
  if(!Number.isFinite(ms)||ms<0)return ''
  if(ms<1000)return Math.floor(ms)+' 毫秒'
  const seconds=Math.floor(ms/1000),m=Math.floor(seconds/60),h=Math.floor(m/60)
  return h?h+' 小时 '+m%60+' 分':m?m+' 分 '+seconds%60+' 秒':seconds+' 秒'
}
const tokensLabel=value=>Number.isFinite(value)?value.toLocaleString('zh-CN')+' Token':''
const metrics=node=>[elapsed(node.stats?.elapsedMs),tokensLabel(node.stats?.tokens)].filter(Boolean).join(' · ')
const failureOf=node=>node.stats?.error||node.error||''
const cleanRows=value=>value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean)
const documentFormats='.md,.mdx,.txt,.feature,.csv,.tsv,.yaml,.yml,.json,.html,.htm,.docx,.xlsx'
const readAttachment=f=>new Promise((ok,fail)=>{
  const reader=new FileReader()
  reader.onload=()=>ok(reader.result.split(',')[1]);reader.onerror=()=>fail(Error('文件读取失败'))
  reader.readAsDataURL(f)
})
// A retry after a lost response must keep the same identity for the same message.
function newMessageId(){
  if(globalThis.crypto?.randomUUID)return crypto.randomUUID()
  const bytes=globalThis.crypto?.getRandomValues(new Uint8Array(16))
  if(!bytes)throw Error('浏览器无法安全生成投递编号，请在本机或 HTTPS 打开 DSH。')
  bytes[6]=bytes[6]&15|64;bytes[8]=bytes[8]&63|128
  return [...bytes].map((x,i)=>([4,6,8,10].includes(i)?'-':'')+x.toString(16).padStart(2,'0')).join('')
}
