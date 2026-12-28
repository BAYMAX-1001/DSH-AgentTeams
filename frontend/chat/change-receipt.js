// Build the message lookup once per immutable session snapshot. An old
// receipt must never be shown under the nearest user message by position.
const requirementCache135=new WeakMap()
function requirementIndex135(data){
  const saved=requirementCache135.get(data)
  if(saved)return saved
  const byMessage=new Map()
  const get=key=>{
    if(!byMessage.has(key))byMessage.set(key,{choices:[],updates:[]})
    return byMessage.get(key)
  }
  for(const q of data.requirementChoices||[])if(q.source&&q.targets?.length)get(q.source).choices.push(q)
  for(const w of data.workflows||[]){
    if(w.focus?.following||w.archived||w.state==='discarded')continue
    for(const c of w.requirements?.changes||[]){
      if(!c.sourceKey||c.sourceKind!=='request')continue
      get(c.sourceKey).updates.push({w,c})
    }
  }
  requirementCache135.set(data,byMessage)
  return byMessage
}
// The original message owns the receipt even after a later edit supersedes
// some of its clauses. A signed dispatch is distinct from verified work.
function changeReceipt139(c,w){
  const count=c.items?.length||1
  const states=c.items?.map(x=>x.state)||[]
  const changed=states.filter(s=>s==='replaced'||s==='revoked').length
  const duplicate=states.filter(s=>s==='duplicate').length
  const cancelled=states.filter(s=>s==='revoke').length
  const labels=[]
  if(changed===count)labels.push(states.every(s=>s==='revoked')?'要求已撤销':'原要求已更新')
  else if(duplicate===count)labels.push('要求未变 · 已合并')
  else if(cancelled===count)labels.push('已撤销 '+count+' 项要求')
  else{
    const active=count-changed-duplicate-cancelled
    if(active)labels.push('已纳入计划 · '+active+' 项要求')
    if(changed)labels.push(changed+' 项已更新')
    if(cancelled)labels.push('撤销 '+cancelled+' 项')
    if(duplicate)labels.push('合并 '+duplicate+' 项重复要求')
  }
  const affected=w.progress?.issues?.filter(x=>x.seq===c.seq)
  const actions=w.requirements?.changeImpact?.filter(x=>x.seq===c.seq)||[]
  const follow=affected?.length?w.progress.message:
    actions.some(x=>x.state==='notify')?'等待成员签收':
    c.receivedBy?.length?'成员已签收':actions.some(x=>x.state==='pending')?'待派发':''
  return {label:labels.join(' · '),follow:changed+duplicate===count?'':follow}
}
function requirementNotices(sid,data,item){
  const scope=scope43(sid,data)
  if(!scope||!item.mine||item.edited||item.deleted)return null
  const source=item.key
  const info=requirementIndex135(data).get(source)
  const operation=item.operationScope?.message
  const repeated=operation&&data.workNotices?.some(n=>n.source===source&&n.mode==='scope'&&n.message===operation)
  const notices=[item.instruction?.message,!repeated&&operation].filter(Boolean)
  if(!notices.length&&!info)return null
  return h(React.Fragment,null,
    !!notices.length&&h('div',{className:'at9 at62-follow at130-effective',role:'status',
      'data-operation-scope':!repeated&&operation?'':undefined,'data-attention':item.instruction?.scope==='choose'},
      h('strong',null,[...new Set(notices)].join(' · '))),
    ...info?.choices.map(q=>h(ResolveRequirement135,{key:JSON.stringify([scope,source,q.excerpt,q.targets.map(t=>[t.stamp,t.itemId,t.expired])]),sid,data,q}))||[],
    ...info?.updates.filter(()=>!info.choices.length).map(({w,c})=>{
      const {label,follow}=changeReceipt139(c,w)
      const steps=(c.impact||[]).map(id=>w.tasks.find(t=>phaseOf(t)===id)?.phaseTitle||id)
      const open=()=>requestAction143(sid,data,{workflow:w.id})
      return h('div',{className:'at9 at62-follow at135-receipt',role:'status',key:JSON.stringify([w.id,c.seq])},
        h('strong',null,label),
        follow?span('at139-follow',follow):!!steps.length&&span('at9-ell','影响 '+steps.join('、')),
        btn('查看计划',open,'at9-link'))
    })||[])
}
function ResolveRequirement135({sid,data,q,offer}){
  const [busy,wait]=useState(false),[error,report]=useState('')
  const lock=useRef(false)
  const resolve=async(target,decision)=>{
    if(lock.current||!scope43(sid,data)||!q.targets.includes(target)||decision==='new'&&target.expired)return
    lock.current=true;wait(true);report('')
    const {id,version,phase,stamp}=target
    try{
      await api('groupWorkflow',{op:'resolveRequirement',session:sid,team:data.team,bindingId:data.bindingId,
        confirmed:true,source:q.source,id,version,phase,stamp,decision,...target.itemId&&{itemId:target.itemId}})
      await refresh(sid,true)
    }catch(e){report(e.message||'计划已变化，请刷新后核对。');refresh(sid,true)}
    finally{lock.current=false;wait(false)}
  }
  const option=offer||(node=>node)
  const targets=q.targets.filter(t=>!q.failure||!t.expired)
  const label=t=>q.failure?'重试登记到「'+t.goal+'」· '+t.stage:t.expired?'原分项已更新，请忽略或重新说明':t.itemId?'修改「'+t.goal+'」· '+t.stage+' · '+t.itemId+' '+(t.itemText||''):'纳入「'+t.goal+'」· '+t.stage
  return h('div',{role:'status',className:'at9 at62-follow at134-decision at135-choice','data-attention':true},
    h('strong',null,q.failure||(q.applied?'已纳入 '+q.applied+' 项，':'')+'请确认这项要求的归属'),
    !!q.excerpt&&span('at9-plain',q.excerpt),
    offer&&h('ol',null,...targets.map((t,i)=>h('li',{key:i},label(t)))),
    ...targets.map((t,i)=>option(h('button',{type:'button',className:'at9-link',key:JSON.stringify([t.id,t.phase,t.itemId]),
        disabled:busy||!!t.expired,onClick:()=>resolve(t,'new')},
        offer?(q.failure?'重试登记':t.itemId?'修改':'纳入')+'第 '+(i+1)+' 项':label(t)))),
    option(btn('忽略此项',()=>resolve(q.targets[0],'keep'),'at9-link',busy)),
    error&&span('at9-error',error))
}
