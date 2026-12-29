function GroupFeed({sid,data,anchor,direct,question}){
  const display=useDisplay43(sid,data)
  const index=display&&teamRounds37(data),round=index?.rounds.get(anchor)
  const merged=round?.dispatch58
  const folded=!merged&&collapsed43(round,display)
  const feed=index?.feeds.get(anchor)
  const items=index?feed?.items??[]:data.group.filter(m=>m.anchor===anchor)
  const projects=index?feed?.projects??[]:data.projects.filter(p=>p.anchor===anchor||!p.anchor&&p.run===direct)
  const workflow=anchor.startsWith('u:')?
    (index?index.plans.get(anchor):data.workflows?.find(w=>w.anchor===anchor)):undefined
  const planCard=workflow&&round&&!round.prompt.deleted&&data.bindingId&&
    (workflow.tasks?.length||workflow.draft?.length)&&index.owners.get(anchor)===round
  if(round?.prompt.followup&&!round.prompt.deleted&&!items.length&&!workflow)
    return h(Followup62,{sid,data,index,item:round.prompt})
  if(!items.length&&!workflow&&!merged)return null
  // Build each member's transcript from the same ordered rows as the
  // standalone feed. A retry and a concurrent job can have the same actor.
  const rows=[],trails=merged||planCard?new Map():null
  const record=(p,row)=>{
    if(!trails||!p){rows.push(row);return}
    if(index.runs.get(p.run)!==p)return
    if(!trails.has(p.run))trails.set(p.run,[])
    trails.get(p.run).push(row)
  }
  if(!merged&&data.reviewRows&&projects.length)rows.push(h(ExecutionSummary59,{key:'summary59',sid,data,anchor,projects}))
  if(round?.complete&&!round.prompt.deleted&&!merged&&!planCard){
    const toggle=()=>{
      display.folds.set(anchor,!folded)
      change43(sid,data,{reveal:null})
    }
    rows.push(h('div',{key:'round',className:'at43c-round'},
      h('button',{type:'button',className:'at9-link at43c-fold','aria-expanded':!folded,
        onClick:toggle},(folded?'展开':'收起')+'分工记录 · '+round.projects.length+' 项分工')))
  }
  if(workflow&&!planCard)rows.push(h('button',{key:'workflow',type:'button',className:'at9-link',
    onClick:()=>requestAction143(sid,data,{workflow:workflow.id})},(workflow.draft.length?'查看并确认计划':'查看任务依赖')+' · '+workflow.goal.slice(0,56)))
  const inspect=p=>btn(p.status==='approval'?'处理审批':'管理任务',()=>openRun(sid,p),'at9-link at18-execution')
  const original=p=>btn('查看原会话 ↗',()=>viewRun(sid,p),'at9-link at37-original')
  const trace=p=>p.execution?.monitor&&h(WorkerLog,{key:p.run,sid,data,p,chat:true,
    hasAlert:(merged||planCard&&p.workflow===workflow.id&&workflow.tasks.some(t=>t.run===p.run))&&
      !p.receipt?.nextRun&&!p.execution.leaderReview?.nextRun&&!['stopped','replaced'].includes(p.receipt?.state)&&
      !(p.status==='approval'&&p.execution.monitor.level==='warning')})
  const menu=item=>h(GroupMenu,{sid,data,item,key:item.key})
  const files=m=>m.media?.length>0&&box('at26-file',m.media.map(f=>f.name).join(' · '))
  const by=id=>data.members.find(a=>a.id===id)
  const actor=p=>({...by(p.member),name:p.name||by(p.member)?.name||'原成员',isLeader:p.isLeader??by(p.member)?.isLeader})
  const faceButton=a=>h('button',{type:'button',className:'at9-face',disabled:!a?.enabled,title:'@'+a.name,
    onClick:()=>{try{mention(sid,data.team,a)}catch{openPanel(sid)}}},face(a,36))
  const say=(key,who,body,footer,item,time,kind)=>h('div',{key,className:'at9-speech at18-line '+kind,'data-group-message':item?.key},
    faceButton(who),box('at9-body',box('at9-byline',
      h('strong',null,who.name),span('at9-role',dutyOf(who)),h('time',{title:format(time)},tick(time)),
      span('at9-fill'),item&&menu(item)),body,footer))
  // A plan has a single visible question. Index receipts by run, never by
  // speaker or parent, so parallel work, handoffs and retries stay separate.
  const runs=new Map(projects.map(p=>[p.run,p]))
  const replies=new Map(),progress=new Map(),inputs=new Map()
  for(const m of items){
    if(m.kind==='reply')replies.set(m.key,m)
    if(m.kind==='progress'&&!m.deleted)progress.set(m.run,m)
    if(m.kind==='user'&&!inputs.has(m.run))inputs.set(m.run,m)
  }
  const acknowledged=new Set(),completed=new Set()
  const timeline=[...items]
  for(const p of projects){
    const r=p.receipt
    if(!Number.isFinite(r?.acceptedAt)||!r.accepted)continue
    const reply=replies.get('m:'+r.replySeq)
    const done=p.status==='done'&&r.state==='done'&&reply?.run===p.run&&reply.agent===p.member&&!reply.deleted&&
      (!reply.thread||reply.thread===p.thread)&&(reply.text?.trim()||reply.media?.length)
    if(done)completed.add(reply.key)
    const active=p.status==='running'&&r.state==='accepted'
    if((p.isLeader??(p.member===data.leader||by(p.member)?.isLeader))||!trails&&!done&&!active)continue
    const input=inputs.get(p.plan&&!r.previousRun?p.plan.slice(2):p.run)
    if(!input||input.deleted)continue
    if(done||active)acknowledged.add(p.run)
    timeline.push({kind:'accepted',run:p.run,time:r.acceptedAt,key:'accepted:'+p.run})
  }
  // Equal timestamps are common on local branches. Place a receipt after
  // the assignment and before its reply, without changing the host log.
  const rank=m=>m.kind==='user'?0:m.kind==='accepted'?1:2
  timeline.sort((a,b)=>a.time-b.time||rank(a)-rank(b))
  const status=p=>{
    const r=p.receipt,who=actor(p)
    if(completed.has('m:'+r?.replySeq)&&replies.get('m:'+r.replySeq)?.run===p.run)return
    if(acknowledged.has(p.run))return
    const pending=['running','queued','recovering'].includes(p.status)
    const label=p.status==='done'?'待核对':r?.label||(p.status==='running'?'等待接单':statusName(p.status))
    const reason=['blocked','failed','interrupted','cancelled','rejected'].includes(p.status)?r?.detail:null
    record(p,h('div',{key:'state:'+p.run,className:'at18-progress'},
      pending&&span('at18-check',runBars()),span('',(p.stage?'第 '+p.stage+' 步 · ':'')+who.name+' · '+label),
      reason&&reason!==label&&reason!==p.execution?.monitor?.detail&&span('at9-subtle',reason),inspect(p),
      p.sessionId&&p.execution?.monitor?.level==='danger'&&original(p),trace(p)))
  }
  for(const m of timeline){
    const p=runs.get(m.run)
    if(!p||m.thread&&m.thread!==p.thread)continue
    const collapse=!planCard&&folded&&(m.kind==='accepted'||index.owners.get(m.key)===round&&!m.mine&&m.kind!=='intervention')
    if(collapse&&(m.kind==='accepted'||m.kind==='user'||m.kind==='progress'))continue
    if(m.deleted){
      record(p,h('div',{key:m.key,className:'at9-subtle at18-removed','data-group-message':m.key},'此消息已移除'))
      continue
    }
    const who={...by(m.agent),name:m.name,isLeader:m.isLeader??by(m.agent)?.isLeader}
    const dest=actor(p)
    if(m.kind==='accepted'){
      const running=p.status==='running'
      const latest=running&&!progress.has(p.run)&&p.progress?.at(-1)?.text
      // A receipt is synthetic. It can open its run, never edit or
      // delete the original assignment on behalf of the member.
      const receipt=display&&{...m,thread:p.thread,agent:p.member,name:dest.name,anchor}
      record(p,say(m.key,dest,box('at37-receipt',trails&&!running?'已收到委派并接单。':'收到委派，正在执行。',running&&inspect(p)),
        h(React.Fragment,null,latest&&box('at9-subtle at37-progress',latest),running&&trace(p)),receipt,m.time,'at37-accepted'))
    }else if(m.kind==='progress'){
      if(merged||planCard||display?.only===anchor||display?.reveal===m.key||!display&&p.status==='running'&&progress.get(p.run)===m)
        record(p,h('div',{key:m.key,className:'at18-progress at43c-progress','data-group-message':m.key},
          span('at9-subtle',who.name+' · '+tick(m.time)),span('at37-progress',m.text),menu(m)))
    }else if(m.kind==='intervention'){
      const note=m.noteId&&p.receipt?.supplements?.find(n=>n.id===m.noteId)
      rows.push(h('div',{key:m.key,className:'at18-progress','data-group-message':m.key},
        span('','补充给 '+dest.name+' · '+(note?noteStatus[note.status]+' · ':'')+m.text),inspect(p),menu(m)))
    }else if(m.mine){
      const source=index?.messages.get(m.sourceKey)
      rows.push(h('div',{key:m.key,className:'at9-question at18-own','data-group-message':m.key},menu(m),
        span('at9-prompt',!(p.plan&&!p.receipt?.previousRun)&&h('b',null,'@'+dest.name+' '),
          question&&!m.edited&&!p.receipt?.previousRun?question(m.text,true):m.text,files(m),
          source&&!source.deleted&&btn('定位引用消息',()=>locate43(sid,data,source.key),'at9-link at43c-ref'))))
    }else if(m.kind==='user'){
      // Keep the real target and attachments outside the untrusted body.
      // Suppress remote images (including references) only for display;
      // copying, quoting and dispatch continue to use the original text.
      const body=MarkdownText&&MarkdownDelegateProvider&&m.text?
        box('at18-markdown',h(MarkdownDelegateProvider,null,h(MarkdownText,{
          text:m.text.replaceAll('![','!\u200b['),labels:markdownLabels
        }))):m.text
      record(p,say(m.key,who,box('at18-order',btn('@'+dest.name,()=>viewRun(sid,p),'at18-tag'),body,files(m)),
        null,m,m.time,'at18-request'))
    }else if(m.kind==='reply'){
      const answer=box('at9-answer',MarkdownText?h(MarkdownText,{text:m.text,labels:markdownLabels}):span('at9-plain',m.text))
      const done=completed.has(m.key),leader=m.isLeader??(m.agent===data.leader||who.isLeader)
      // Only the member the user addressed is the speaker in a direct chat.
      // Other runs sharing this anchor (plans, retries, handoffs) stay folded.
      const directAnswer=direct===p.run&&p.kind==='mention'&&m.agent===p.member&&inputs.get(p.run)?.mine&&
        !p.plan&&!p.workflow&&!p.parent&&!p.receipt?.previousRun
      if(collapse&&round.summary&&!leader&&p.kind==='group'&&m.agent===p.member&&!m.media?.length)continue
      const body=leader?answer:box('at37-delivery',
        box('at37-receipt',done&&'已执行完毕。',original(p),
          round&&!round.prompt.deleted&&btn('定位原问题',()=>locate43(sid,data,round.prompt.key),'at9-link at43c-ref')),
        trails||directAnswer?answer:h('details',{className:'at37-result',key:display?.reveal===m.key?'reveal':'default',
          open:display?.reveal===m.key||undefined},h('summary',null,done?'查看结果':'查看回复'),answer),
        done&&trace(p))
      record(leader&&!(planCard&&p.workflow===workflow.id)?null:p,say(m.key,who,body,h(React.Fragment,null,h(DeliveryFiles,{sid,data,item:m}),
        leader&&box('at9-links',original(p))),m,m.time,'at18-result'))
    }
    if(m.kind==='user'){
      if(p.plan&&!p.receipt?.previousRun){
        for(const peer of projects)if(peer.plan===p.plan&&!peer.receipt?.previousRun)status(peer)
      }else status(p)
    }
  }
  if(planCard)return h(PlanCard78,{sid,data,round,display,workflow,rows,trails})
  if(merged)return h(Delegation58,{sid,data,round,display,rows,trails})
  return h(TeamRound37,{sid,data,anchor,direct},h('div',{className:'at9 at9-message at18-feed notranslate',
    'aria-label':'群内协作','data-at43c-anchor':round?.anchor},...rows))
}
