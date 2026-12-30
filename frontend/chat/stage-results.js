// Derive results from the current public snapshot. Never copy reply bodies
// or attachment metadata into the host transcript or local storage.
function completedStages101(index,w){
  const round=index.rounds.get(w.anchor),standalone=w.anchor==='w:'+w.id
  if(!w.id||w.archived||w.state==='discarded'||index.plans.get(w.anchor)!==w)return []
  if(!standalone&&(!round||round.prompt.deleted||index.owners.get(round.prompt.key)!==round))return []
  const groups=new Map()
  for(const t of w.tasks){
    if(t.supersededBy)continue
    const key=phaseOf(t)
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(t)
  }
  const result=[]
  const title=list=>list.find(t=>t.phaseTitle)?.phaseTitle||list[0].task||phaseOf(list[0])
  const reply=t=>{
    if(!t.run||t.status!=='done'||t.reason||t.quality&&t.quality.status!=='passed')return
    const p=index.runs.get(t.run)
    if(!p||p.anchor!==w.anchor||p.workflow!==w.id||p.node!==t.id||p.member!==t.member||
      !p.thread||t.thread&&t.thread!==p.thread||p.status!=='done'||p.execution?.task===null||
      p.execution?.leaderReview?.nextRun||p.receipt?.state!=='done'||p.receipt.nextRun||p.receipt.replySeq==null)return
    const item=index.messages.get('m:'+p.receipt.replySeq)
    if(!item||item.kind!=='reply'||item.deleted||item.mine||item.anchor!==w.anchor||
      item.run!==p.run||item.thread!==p.thread||item.agent!==p.member||
      !standalone&&index.owners.get(item.key)!==round||!item.text?.trim()&&!item.media?.length)return
    return item
  }
  let number=0
  for(const [phase,list] of groups){
    number++
    const items=list.map(reply)
    if(!items.every(Boolean))continue
    const focus=w.focus?.phase===phase?w.focus:null
    const next=focus?focus.next?.map(t=>t.name||t.id)||[]:[...groups.values()]
      .filter(other=>other!==list&&other.some(t=>list.some(parent=>t.after?.includes(parent.id))))
      .map(other=>title(other))
    const archived=w.focus?.notice==='已归档'&&!w.draft?.length
    const issue=w.progress?.blocked&&w.progress.issues?.some(x=>list.some(t=>t.run&&t.run===x.run))
    const status=archived?'已归档':issue?'交付待核对':focus?.accepted?'已验收':focus?.ready?'待验收':focus?'待核对':'已交付'
    const work=w.held&&w.holdMessage
    const complete=w.snapshot?w.snapshot.state==='done':w.state==='done'&&!w.draft?.length
    const attention=w.snapshot&&['draft','pending','stopped','paused'].includes(w.snapshot.state)&&!focus
    const follow=archived?'':work||w.held||(issue&&w.progress.message)||(attention?w.snapshot.reason:!focus&&complete?'计划已完成':
      next.length?(focus&&!focus.accepted?'验收后可进入':'后续步骤')+' · '+next.join('、'):
      focus?.accepted&&w.state==='done'?'可归档':focus?.ready&&w.state==='done'?'验收后可归档':'')
    result.push({w,phase,title:title(list),items,status,follow,number,
      time:Math.max(...items.map(m=>m.time||0)),key:JSON.stringify([w.id,...items.map(m=>m.key)])})
  }
  return result.sort((a,b)=>b.time-a.time||b.number-a.number)
}

// A member's report is not a workflow sign-off. Never attribute a
// quote, a previous run or an unacknowledged change to this reply.
function clauseReport138(w,item){
  if(!item?.run||item.edited||item.deleted)return []
  // New snapshots pin each report to the exact public reply. Keep the text
  // reader below only for snapshots without a server-side assessment.
  if(Array.isArray(w.progress?.reports)&&item.key){
    return w.progress.reports.filter(r=>r.run===item.run&&r.replySeq!=null&&item.key==='m:'+r.replySeq)
  }
  const changes=(w.requirements?.current||w.requirements?.changes)?.filter(c=>c.receivedBy?.includes(item.run)&&c.items?.length)
  if(!changes?.length)return []
  let fence=false
  const verdicts=new Map()
  for(const line of (item.text||'').split(/\r?\n/)){
    if(/^\s*(```|~~~)/.test(line)){fence=!fence;continue}
    if(fence)continue
    const match=/^ {0,3}(?:[-*] )?变更\s*#(\d+\.\d+)\s*[|｜]\s*(通过|未通过|未验证)\s*[|｜]\s*(.+?)\s*$/u.exec(line)
    if(!match)continue
    const [,id,state,proof]=match
    if(verdicts.has(id))verdicts.set(id,{state:'需核对',proof:'同一项有多条回报'})
    else if(state==='通过'&&/^(?:无|略|未知|无依据|没有|暂无|未验证|待核实|待确认|无证据|[-—…]+)[。.]?$/.test(proof))
      verdicts.set(id,{state:'未验证',proof:'缺少具体依据'})
    else if(state==='通过'&&/未做任何测试|无法核实|尚未验证|没有测试|未执行|未通过/.test(proof))
      verdicts.set(id,{state:'需核对',proof})
    else verdicts.set(id,{state,proof})
  }
  return changes.flatMap(c=>c.items.map(({text,index},i)=>{
    const id=c.seq+'.'+(index||i+1)
    return {id,text,...(verdicts.get(id)||{state:'未逐项说明'})}
  }))
}

function FullStageReply144({text}){
  const [open,setOpen]=useState(false)
  return h('details',{onToggle:e=>setOpen(e.currentTarget.open)},h('summary',null,'展开完整回复'),
    open&&reviewMarkdown(text))
}
function StageResult101({sid,data,stage,standalone}){
  const {w,phase,title,number,items,status,follow}=stage
  const member=item=>{
    const raw=item.text?.trim()||''
    const clauses=clauseReport138(w,item)
    // Render as text. A URL or a file path mentioned in a reply isn't an attachment.
    // Keep the complete original accessible without duplicating a member's
    // structured checklist in the short preview.
    const preview=clauses.length?raw.split('\n').filter(line=>{
      const id=/^ {0,3}(?:[-*] )?变更\s*#(\d+\.\d+)\s*[|｜]/u.exec(line)?.[1]
      return !id||!clauses.some(c=>c.id===id&&c.proof)
    }).join('\n'):raw
    const plain=preview.slice(0,1600).replace(/!?\[([^\]]*)\]\([^)]+\)/g,'$1')
      .replace(/^\s*#{1,6}\s+/gm,'').replace(/\*\*|\x60+/g,'').replace(/\s+/g,' ').trim()
    const chars=Array.from(plain)
    const truncated=chars.length>220||preview.length>1600
    const clipped=preview!==raw||truncated
    const excerpt=truncated?chars.slice(0,220).join('')+'…':plain
    return h('div',{className:'at101-result',key:item.key,'data-stage-reply':item.key},
      h('strong',{title:item.name},item.name||'成员'),
      excerpt&&h('span',null,excerpt),
      !!clauses.length&&h('div',{className:'at138-checks'},
        h('strong',null,'成员自报 · 变更核对'),
        ...clauses.map(c=>h('div',{key:c.id,'data-check-result':c.state},h('b',null,c.state+' · '),c.text,
          c.proof&&h('details',null,h('summary',null,'依据'),box('at9-plain',c.proof))))),
      clipped&&h(FullStageReply144,{text:raw}),
      !!item.media?.length&&h(DeliveryFiles,{sid,data,item}))
  }
  return h('section',{className:'at101-stage','data-stage-result':phase,'aria-label':'阶段小结 · '+title},
    standalone&&box('at9-subtle',roundExcerpt37(w.goal||'整体计划')),
    box('at101-heading',h('strong',null,'第 '+number+' 步 · '+title),span('at9-role',status)),
    ...items.map(member),
    follow&&box('at101-follow',follow))
}

// The latest result stays open when the scheduler moves to the next step.
// Older stages stay available here, including plans created without a prompt.
function stageResults101(sid,data,stages,standalone=false){
  if(!stages.length||data.sessionId!==sid||!data.bindingId)return null
  const [latest,...older]=stages
  const gate=latest.w.focus?.phase===latest.phase&&latest.w.snapshot?.todos?.length===1&&latest.w.snapshot.todos[0]
  const accepted=latest.w.focus?.accepted&&gate?.kind==='archive'&&gate.actions?.includes('finishStep')
  const final=gate?.kind==='review'&&gate.afterAccept==='finish'
  const show=stage=>h(StageResult101,{key:stage.key,sid,data,stage,standalone})
  const history=older.length>0&&h('details',{className:'at101-history'},
    h('summary',null,'查看之前的阶段小结（'+older.length+'）'),...older.map(show))
  if(standalone||accepted||final)return h('details',{className:standalone?'at101-standalone':'at101-stages',key:latest.key,open:!accepted&&!final},
    h('summary',null,accepted?'第 '+latest.number+' 步已验收 · 查看阶段小结':final?'查看最后一步交付':'整体计划 · 阶段小结'),show(latest),history)
  return h('div',{className:'at101-stages'},h('strong',null,'阶段小结'),show(latest),history)
}
function standaloneStages101(sid,data,index){
  const plans=(data.workflows||[]).filter(w=>w.anchor==='w:'+w.id||w.anchor?.startsWith('r:'))
  const stages=plans.flatMap(w=>completedStages101(index,w)).sort((a,b)=>b.time-a.time)
  return h(React.Fragment,null,...plans.map(w=>planRecoveryAlert(sid,data,w,true)),stageResults101(sid,data,stages,true))
}
