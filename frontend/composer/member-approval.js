// A branch owns its DSH request. Only mirror the exact, live object in its
// current team root. Never re-issue it, send a message, or change a preset.
function memberApprovals16(sid,data,registry){
  if(!registry?.size||!scope43(sid,data))return []
  const owned=new Map()
  for(const p of data.projects||[]){
    if(p.status!=='running'||!p.sessionId||p.sessionId===sid||p.receipt?.nextRun||
       p.receipt?.state==='stopping'||!p.run||!p.member||!registry.has(p.sessionId))continue
    // Ambiguous reuse of one branch must not offer an approval for the wrong job.
    owned.set(p.sessionId,owned.has(p.sessionId)?null:p)
  }
  const queue=[]
  for(const [id,request] of registry){
    const p=owned.get(id)
    if(p&&request?.kind==='approval'&&request.sessionId===id&&request.answerable===true&&
       typeof request.answer==='function'&&request.key&&request.toolName)queue.push({p,request})
  }
  return queue
}

function MemberApproval16({sid,data,queue,renderFactorySlot}){
  const [choice,select]=useState(null)
  const current=queue.find(x=>x.request===choice)||queue[0]
  const {p,request}=current
  return h('div',{'data-member-permission':p.run},
    queue.length>1&&box('at16-permission-actions',h('select',{'aria-label':'待授权的成员操作',value:request.key,
      onChange:e=>select(queue.find(x=>x.request.key===e.target.value)?.request)},
      ...queue.map(({p,request},i)=>h('option',{key:request.key,value:request.key},
        (i+1)+' / '+queue.length+' · '+p.name+' · '+request.toolName)))),
    h(MemberDecision16,{key:JSON.stringify([sid,p.run,request.key]),sid,data,p,request,renderFactorySlot}))
}

function MemberDecision16({sid,data,p,request,renderFactorySlot}){
  const [preview,show]=useState(null),[issue,report]=useState(''),[revision,retry]=useState(0)
  const ref=useRef(null),writing=useRef(false)
  const [scope,pick]=useState('once'),[saving,setSaving]=useState(false)
  const params={session:sid,team:data.team,bindingId:data.bindingId,
    run:p.run,member:p.member,branch:p.sessionId,tool:request.toolName,callId:request.callId}
  const read=signal=>api('groupToolApproval',params,signal)
  const current=()=>{
    if(!ref.current?.isConnected||nativeComposer144(sid)||!request.answerable)return false
    const live=activeFlow75(sid,data)
    return live?.leader===data.leader&&!!live?.canPost&&
      memberApprovals16(sid,live,pendingActions55?.getSnapshot?.()).some(x=>
        x.request===request&&x.p.run===p.run&&x.p.member===p.member&&x.p.thread===p.thread)
  }
  useEffect(()=>{
    const controller=new AbortController()
    read(controller.signal).then(r=>{
      if(!controller.signal.aborted)show(r)
    }).catch(()=>{if(!controller.signal.aborted)report('暂时无法核对申请，请刷新或查看成员会话。')})
    return ()=>controller.abort()
  },[sid,p.run,p.sessionId,request,revision])
  const answer=async outcome=>{
    if(!current()||writing.current||!preview?.ticket)throw Error('该申请已失效')
    writing.current=true;setSaving(true)
    const defaults={...params,ticket:preview.ticket,grantKey:preview.grantKey,scope}
    let staged
    try{
      const check=await read()
      if(!current()||check.ticket!==preview.ticket||check.detail!==preview.detail||
         outcome==='allowed-once'&&(check.needsOriginal||preview.needsOriginal))throw Error()
      if(outcome==='allowed-once'&&scope!=='once'){
        if(!preview.grantKey||check.grantKey!==preview.grantKey||check.mode!==preview.mode)throw Error()
        staged=await api('groupToolDefault',{...defaults,op:'remember',confirmed:true})
        if(!current()||!staged?.id)throw Error()
      }
      await request.answer(outcome)
      if(staged){
        try{
          await api('groupToolDefault',{...defaults,op:'ack',confirmed:true,id:staged.id})
        }catch{
          if(typeof deliveryMenus!=='undefined')deliveryMenus?.notify?.('已答复本次申请，默认授权请在配置中心核对。',false)
        }
      }
    }catch(e){
      if(staged?.id)await api('groupToolDefault',{...defaults,op:'cancel',id:staged.id}).catch(()=>{})
      if(ref.current){pick('once');show(null);report(e.message||'申请已变化，请重新核对。')}
      throw Error('未提交成员授权')
    }finally{writing.current=false;if(ref.current)setSaving(false)}
  }
  const name=p.name||'成员'
  const title=name+' 申请工具权限 · '+request.toolName
  const why=request.displayReason?.zh||request.displayReason?.['zh-CN']||request.reason||request.displayReason?.en
  const detail=preview?.detail
  const canRemember=!!preview?.grantKey&&!preview.needsOriginal
  const remember=canRemember&&scope!=='once'
  const access=preview?.mode==='danger-full-access'?'完全访问（含工作区外）':'工作区内修改'
  const note=remember&&(scope==='all'?'本主会话所有成员（含后续委派）':name+' 在本会话')+
    '后续使用 '+request.toolName+' 申请'+access+'时将自动允许，操作内容可不同。可在配置中心撤销。'
  const description=[why,detail&&'操作 · '+detail].filter(Boolean).join('\n')
  const allow=()=>answer('allowed-once'),reject=()=>answer('rejected')
  const ready=preview?.ticket&&!preview.needsOriginal
  const alternate=h('section',{className:'at143-approval','aria-label':title},
    h('strong',null,title),
    description&&h('div',{style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},description),
    h('div',{role:'status'},issue||(!preview?'正在核对成员操作…':preview.needsOriginal?'请在成员会话中核对完整操作。':'')),
    box('at9-links',
      issue&&btn('重新检查',()=>{report('');retry(n=>n+1)},'at9-link'),
      ready&&btn(remember?'允许并记住':'仅允许这一次',()=>allow().catch(()=>{}),'at9-action'),
      preview?.ticket&&btn('拒绝',()=>reject().catch(()=>{}),'at9-link')))
  let card=alternate
  if(ready&&typeof renderFactorySlot==='function'){
    // callId belongs to the child context. Passing it to the parent detail
    // renderer could show an unrelated command with the same identifier.
    try{card=renderFactorySlot('conversation.approval.card',{
      requestKey:JSON.stringify(['member',sid,p.run,request.key]),title,
      description,...(remember?{allowLabel:'允许并记住'}:{}),canAnswer:()=>!writing.current&&current(),onAllow:allow,onReject:reject
    },{fallback:alternate})??alternate}catch{}
  }
  return h('div',{ref,className:'at16-member-decision'},
    h('div',{className:'at16-permission-actions at16-scope'},
      canRemember&&h('label',null,'授权范围',
      h('select',{'aria-label':'授权范围',value:scope,disabled:saving,onChange:e=>{
        if(!writing.current)pick(e.target.value)
      }},
        h('option',{value:'once'},'允许一次'),
        h('option',{value:'member'},'本成员在本会话默认允许'),
        h('option',{value:'all'},'本主会话所有成员默认允许'))),
      btn('查看成员会话',()=>{if(current())viewRun(sid,p)},'at9-link')),
    note&&h('div',{className:'at16-permission-note',role:'status'},note),card)
}
