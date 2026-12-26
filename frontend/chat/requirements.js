function FlowRecord75({sid,data,record,preview,actions}){
  const [marked,mark]=useState(true)
  useEffect(()=>{
    mark(true)
    const timer=setTimeout(()=>mark(false),1900)
    return ()=>clearTimeout(timer)
  },[preview])
  const message=messageText(record)
  return h('section',{className:'at75-linked',
    'data-group-message':record.key,'data-at43c-focus':marked?'':undefined},
    box('at9-row',h('strong',null,preview.sidebar?'侧栏计划记录':'原消息未加载 · 群聊记录'),
      span('at9-ell',record.name),h(GroupMenu,{sid,data,native:true,item:record}),actions),
    h('details',{style:{maxHeight:'22vh',overflow:'auto'}},
      h('summary',null,roundExcerpt37(message)),
      box('at9-plain',message),h(DeliveryFiles,{sid,data,item:record})))
}
function RequirementCard({sid,data,review:r,inbox=false}){
  const [selected,tick]=useState([]),[busy,lock]=useState(false),[error,warn]=useState(''),[note,tell]=useState('')
  const act=async op=>{
    if(busy)return
    lock(true);warn('');tell('')
    try{
      const reply=await api('requirementReview',{...scope72(sid,data),id:r.id,anchor:r.anchor,op,indices:selected})
      if(op==='draft'){
        const input=facade(sid),draft=input?.state.getSnapshot()
        if(draft?.phase!=='plain'||draft.draft||!input.insertText(reply.text,{start:0,end:0,draftRev:draft.draftRev}))
          throw Error('请先处理输入框已有的草稿，再转交意见。')
        input.focus();tell('已填入主会话，核对后发送给负责人。')
      }else await refresh(sid,true)
    }catch(e){warn(e.message)}
    finally{lock(false)}
  }
  const label={running:'审查中',risk:r.risks?.length+' 项风险',seen:'已知悉',error:'审查未完成',clear:'未发现明显偏离'}[r.state]
  return h('details',{className:'at9 at75-guide at-review notranslate',open:inbox||['risk','error'].includes(r.state)},
    h('summary',null,r.leader+' → ',h('strong',null,'@需求审查智能体'),' · 总计划 '+r.count+' 项 · ',
      span(['error','risk'].includes(r.state)?'at-review-risk':'',label)),
    box('at9-subtle',r.subject,' · 仅你可见 · 不阻塞执行'),
    r.error&&box('at9-error',r.error),
    r.risks?.map((risk,i)=>h('label',{key:i},
      r.state==='risk'&&h('input',{type:'checkbox',checked:selected.includes(i),disabled:busy,
        onChange:e=>tick(e.target.checked?[...selected,i]:selected.filter(n=>n!==i))}),
      box('',h('strong',null,(risk.step?risk.step+' · ':'')+risk.issue),box('at9-subtle','依据 · '+risk.basis),box('','建议 · '+risk.suggestion)))),
    r.state==='risk'&&box('at9-row',btn('请负责人调整 · 写入草稿',()=>act('draft'),'at9-action',busy||!selected.length),
      btn('我已知悉',()=>act('dismiss'),'at9-link',busy)),
    r.state==='error'&&btn('重新审查',()=>act('retry'),'at9-link',busy),
    error&&box('at9-error',error),note&&box('at9-subtle',note))
}
function ReviewInbox({sid,data}){
  const rows=data.requirementReviews
  const pending=rows.filter(r=>['risk','error'].includes(r.state))
  if(!pending.length&&!rows.some(r=>!r.anchor.startsWith('u:')))return null
  return h('details',{className:'at9 at-review at-review-inbox'},
    h('summary',null,span(pending.length?'at-review-risk':'',pending.length?'需求审查 · '+pending.length+' 份待查看':'需求审查记录')),
    ...rows.map(review=>h(RequirementCard,{key:review.id,sid,data,review,inbox:pending.includes(review)})))
}
const followingStep=w=>w.focus?.following&&!w.archived&&w.focus.notice!=='已归档'&&w.held!=='本次工作已停止'
function advanceHint(w,brief=false){
  const next=w.focus.next||[]
  if(!next.length)return w.state==='done'?'在主会话说「进行归档」。':'暂无可推进的步骤，请核对计划依赖。'
  // A stage name or action kind may identify more than one branch.
  // In that case show the exact commands accepted by the scheduler.
  const commands=next.map(n=>{
    if(next.length===1){
      const kinds=w.tasks.filter(t=>phaseOf(t)===n.id).map(t=>t.kind)
      const action=['开发','测试','归档','修复','验收','需求确认'].find(s=>n.name?.includes(s))||
        ({develop:'开发',verify:'测试',fix:'修复',review:'验收'})[kinds[0]]
      if(action)return (action==='归档'?'进行':'开始')+action
    }
    return '进入步骤 '+n.id
  })
  if(brief&&next.length>1)return '有 '+next.length+' 个可选步骤，请查看步骤并选择下一项。'
  return '在主会话说「'+commands.join('」或「')+'」。'
}
const followHint='补充会自动归入本步骤的下一轮。临时另问请用「新问题：」开头。'
function stepReminder(sid,data){
  const w=data.workflows?.find(followingStep)
  if(!w)return null
  const f=w.focus,states=w.tasks.filter(t=>phaseOf(t)===f.phase).map(t=>workflowState(t))
  const state=['error','hold','running','wait'].map(key=>states.find(s=>s[0]===key)).find(Boolean)
  const label=w.held||(f.accepted?'已验收':f.ready?'待验收':w.draft.length?'草案待确认':state?.[1]||'等待交付')
  const title='正在跟进 · '+f.phase+' · '+f.stage
  const view=()=>openPanel(sid,{focusFlow:{view:'step',workflow:w.id,phase:f.phase,
    team:data.team,bindingId:data.bindingId,nonce:newMessageId()}})
  return h('div',{className:'at9 at-step-focus notranslate',role:'status','data-step-focus':f.phase},
    box('at9-fill',box('at9-row',h('strong',{className:'at9-ell',title},title),span('at9-role',label)),
      f.notice&&box('at9-error',f.notice),
      (f.accepted||!f.notice)&&box('at9-small',f.accepted?advanceHint(w,true):followHint)),
    btn(f.ready&&!f.accepted?'查看验收':'查看步骤',view,'at9-link'))
}
