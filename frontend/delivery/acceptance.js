function DeliveryClose80({sid,data,round,offer=node=>node}){
  const [draft,setDraft]=useState(null),[error,report]=useState(''),[busy,lock]=useState(false)
  const submitting=useRef(false)
  const ack=round.prompt.delivery80
  if(!ack||!data.canPost||data.active===false||data.denied||data.archived)return null
  const mark=data.inboxArchive?.[round.anchor]
  const question=mark?.readReply&&mark.readReply===ack.readReply&&!mark.restored
  if(question&&mark.archived&&!draft&&!busy&&!error)return null
  const revisable=p=>p.receipt?.actions?.includes('rework')&&!p.receipt.nextRun&&!p.execution?.leaderReview?.nextRun
  const options=round.projects.filter(revisable)
  const selected=options.find(p=>p.run===draft?.run)
  const changed=draft&&(!selected||draft.version!==selected.receipt.version||draft.proof!==ack.version||draft.revision!==ack.revision)
  const run=async(op)=>{
    if(busy||submitting.current)return
    submitting.current=true;lock(true);report('')
    try{
      const live=latest(sid)
      const proof=live?.group?.find(m=>m.key===round.anchor&&!m.deleted)?.delivery80
      if(!live?.canPost||live.active===false||live.denied||live.archived||live.team!==data.team||live.bindingId!==data.bindingId||!proof||
        proof.revision!==ack.revision||proof.version!==ack.version||proof.state!==ack.state)throw Error('交付已变化，请重新核对。')
      const scope={session:sid,team:data.team,bindingId:data.bindingId,op,confirmed:true}
      if(op==='rework'){
        const current=selected&&live.projects?.find(p=>p.run===selected.run&&p.thread===selected.thread&&p.member===selected.member)
        if(!current||!revisable(current)||current.receipt.version!==draft.version||changed||ack.closed&&!ack.automatic||!draft.text.trim())
          throw Error('请重新选择最新交付并填写修改意见。')
        await api('groupControl',{...scope,run:selected.run,thread:selected.thread,member:selected.member,version:draft.version,text:draft.text.trim()})
      }else await api('confirmDelivery',{...scope,anchor:round.anchor,version:ack.version,revision:ack.revision})
      setDraft(null);await refresh(sid,true)
    }catch(e){report(e.message||'请核对最新交付后重试。')}
    finally{submitting.current=false;lock(false)}
  }
  const missing=ack.documents?.missing||[]
  const choose=p=>p&&setDraft({run:p.run,version:p.receipt.version,proof:ack.version,revision:ack.revision,
    text:draft?.text??(missing.length?'仅补交缺少的文件「'+missing.join('」、「')+'」，保留已有交付。':'')})
  // These actions also appear on the original transcript receipt, outside
  // the composer's portal. Neither "rework" nor "cancel" is a rejection.
  const action=(label,onClick,variant='ghost',disabled=busy)=>
    h(TeamButton146,{type:'button',className:'at9-link',size:'sm',variant,onClick,disabled},label)
  return box('at80-close',box('at80-row',
    h('strong',null,question?'已答复':ack.automatic?'已自动结束':ack.closed?'已确认归档':'待你验收'),
    offer(box('at9-links',ack.closed?action('重新打开',()=>run('reopen')):
      !draft&&action('确认并归档',()=>run('close'),'outline'),
    (!ack.closed||ack.automatic)&&!draft&&options.length>0&&action('提出修改',()=>choose(options[0]))))),
    !question&&ack.reason&&!ack.closed&&box('at9-subtle',ack.reason),
    ack.tests?.length>0&&h('details',{className:'at9-subtle','data-test-scope':true},
      h('summary',null,'验证范围 · '+ack.tests.reduce((n,t)=>n+t.count,0)+' 次执行 · '+
        (ack.tests.every(t=>t.matched)?'跨成员版本一致':'已运行，版本未核对')),
      ...ack.tests.map((t,i)=>h('div',{key:i},[round.projects.find(p=>p.member===t.member)?.name||'成员',
        t.suites.join('、'),t.count+' 次',t.base&&'工作目录提交 '+t.base,
        t.changed?'代码写入变化 '+t.changed+' 次':'',t.matched?'与交付版本一致':'未核对跨成员版本'].filter(Boolean).join(' · '))),
      box('at9-small','记录工具回执。提交号不包含未提交的变化，执行成功不能证明覆盖全部业务场景。')),
    missing.length>0&&!ack.closed&&!ack.reason?.includes('尚缺')&&box('at9-subtle','尚缺 '+missing.join('、')),
    draft&&(!ack.closed||ack.automatic)&&box('at80-feedback',
      h('select',{'aria-label':'选择修改的交付',value:draft.run,disabled:busy,onChange:e=>choose(options.find(p=>p.run===e.target.value))},
        ...options.map((p,i)=>h('option',{key:p.run,value:p.run},(i+1)+' · '+p.name+' · '+(p.execution?.task||p.title||'本次交付').slice(0,48)))),
      h('textarea',{'aria-label':'修改意见',placeholder:'指出需要补充或调整的地方…',rows:3,maxLength:4000,value:draft.text,disabled:busy,onChange:e=>setDraft({...draft,text:e.target.value})}),
      box('at9-subtle','只返工所选分工，保留旧交付。请先核对已执行的操作，避免重复修改。'),
      changed&&box('at9-error','交付已变化，请取消后重新核对。'),
      offer(box('at80-row',action('确认交原成员修订',()=>run('rework'),'outline',busy||changed||!draft.text.trim()),
        action('取消',()=>{setDraft(null);report('')})))),
    error&&h('div',{className:'at9-error',role:'alert'},error))
}
