import {randomUUID} from 'node:crypto'
import {need,field} from './store.js'
import {fingerprint,homeKey} from './workspace-knowledge.js'
import {veto} from './policy.js'

const stale='工具授权或会话已变化，请刷新后核对。'
const ackWaitMs=5000
const modes=new Set(['danger-full-access','workspace-write'])
const tools=new Set(['pwsh','bash','write','edit','read','read_image','glob','grep'])
const pendingId=(branch,ticket)=>JSON.stringify([branch,ticket])
const sameRequest=(a,b)=>['session','team','bindingId','run','member','branch','tool','callId'].every(k=>a[k]===b[k])

// Older rows have one opaque epoch. Each tool/mode now keeps the last
// revocation covering all-member choices, plus exceptions for the current
// roster. Replacing that roster on each revoke bounds storage even with churn.
const epochs=s=>s.epoch.startsWith('{')?JSON.parse(s.epoch):{base:s.epoch}
const memberEpoch=(cap,id)=>cap.members?.[id]??cap.all
function revokeEpoch(s,{tool,mode,member}){
  const versions=epochs(s),name=tool+'/'+mode
  const prior=versions[name]||{all:versions.base}
  const members={}
  if(member!==null)for(const {id} of s.snap.agents){
    if(id!==member)members[id]=memberEpoch(prior,id)
  }
  versions[name]={all:randomUUID(),members}
  return JSON.stringify(versions)
}

// A DSH sandbox escalation has a specific target and a host-generated
// reason. Never remember other pre-tool prompts, remote hosts, or plugin asks.
export function localEscalation(name,args,ask){
  const mode=args?.sandbox_permissions
  if(tools.has(name)&&modes.has(mode)&&typeof args.justification==='string'&&args.justification.trim()&&
    !args.host&&!args.exec_host&&ask.reason==='escalate sandbox to '+mode+': '+args.justification)return mode
}

// The host still asks and records a separate decision for each operation.
// Only a confirmed approval/decided event may create a durable default.
export class MemberToolGrants{
  constructor(monitor){
    this.monitor=monitor
    this.db=monitor.db
    this.pending=new Map()
    monitor.stop.signal.addEventListener('abort',()=>{
      for(const item of this.pending.values())this.discard(item)
    },{once:true})
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_tool_defaults('+
      'session TEXT PRIMARY KEY REFERENCES conversation_routes(session) ON DELETE CASCADE,'+
      'identity TEXT NOT NULL,epoch TEXT NOT NULL,entries TEXT NOT NULL)')
  }
  state(r,snap=this.db.snapshot(r.team,r.session,r.bindingId)){
    const identity=fingerprint([r.session,r.bindingId,r.team,homeKey(r),r.generation,r.leader,snap.leader])
    const row=this.db.get('SELECT epoch,entries FROM group_tool_defaults WHERE session=? AND identity=?',r.session,identity)
    const epoch=row?.epoch||''
    const entries=row?JSON.parse(row.entries):[]
    const version=fingerprint([identity,epoch,entries])
    return {session:r.session,identity,epoch,entries,version,snap}
  }
  store(s){
    this.db.sql('INSERT INTO group_tool_defaults(session,identity,epoch,entries) VALUES(?,?,?,?) '+
      'ON CONFLICT(session) DO UPDATE SET identity=excluded.identity,epoch=excluded.epoch,entries=excluded.entries',
      s.session,s.identity,s.epoch,JSON.stringify(s.entries))
  }
  list(r,snap){
    const s=this.state(r,snap)
    return {version:s.version,entries:s.entries.map(({id,member,revision,tool,mode})=>{
      const a=member&&s.snap.agents.find(a=>a.id===member)
      return {id,tool,mode,member,name:member?a?.name||'已移除成员':'所有成员',
        inactive:!!member&&(!a||a.revision!==revision||!!veto(a,tool,{}))}
    })}
  }
  // Resolve the *live* route again rather than deriving ownership from
  // workspace, branch name, an earlier job or a browser-supplied profile.
  authority(item,scope=item.choice?.scope){
    const {p,req,mode,session,request}=item,m=this.monitor
    const r=m.group.current(p.session,p.bindingId)
    need(!m.stop.signal.aborted&&!req.signal?.aborted&&m.ctx.agents.get(p.branch)===req.agent&&
      req.agent.session===session&&session.header.parentSession===p.session&&r.team===p.team&&
      m.active.get(session)?.request===request&&m.active.get(session)?.run===p.run,stale)
    const s=this.state(r),agent=s.snap.agents.find(a=>a.id===p.member)
    need(r.leader===s.snap.leader&&p.member!==r.leader&&agent&&!veto(agent,p.tool,{}),stale)
    const versions=epochs(s),cap=versions[p.tool+'/'+mode]||{all:versions.base}
    if(scope==='all')need(item.all===cap.all,stale)
    const key=fingerprint([s.identity,memberEpoch(cap,p.member),p.branch,p.run,request,p.member,agent.revision,
      p.tool,p.callId,mode,item.ticket])
    return {s,agent,key,all:cap.all}
  }
  discard(item){
    if(this.pending.get(item.id)!==item)return
    this.pending.delete(item.id)
    if(!item.accepted)item.choice?.ack.resolve(false)
  }
  // Called by DSH only after its own session policy and the tool guards.
  async answer(req,next){
    let item
    try{
      const session=req.agent?.session,m=this.monitor
      const active=m.active.get(session)
      if(!active||!req.callId||!tools.has(req.toolName)||session.header?.origin!=='side'||
        !req.reason?.startsWith('escalate sandbox to '))return next()
      const sid=session.header.parentSession,r=m.group.current(sid)
      const row=this.db.get('SELECT member FROM team_session_runs WHERE run=? AND session=? AND team=?',active.run,sid,r.team)
      const p={session:sid,bindingId:r.bindingId,team:r.team,branch:session.id,member:row.member,
        run:active.run,callId:req.callId,tool:req.toolName}
      const proof=m.toolApproval(p,true)
      if(!proof.mode||proof.reason!==req.reason||!active.permissions?.has(proof.ticket))return next()
      const id=pendingId(p.branch,proof.ticket)
      if(this.pending.has(id))return next()
      const candidate={p,req,session,id,ticket:proof.ticket,mode:proof.mode,request:active.request,detail:proof.detail}
      const {s,agent,key,all}=this.authority(candidate)
      if(s.entries.some(g=>g.mode===proof.mode&&g.tool===p.tool&&
        (g.member===null||g.member===p.member&&g.revision===agent.revision)))return 'allowed-once'
      item={...candidate,key,all}
      this.pending.set(id,item)
    }catch{return next()}
    const withdrawn=()=>this.discard(item)
    req.signal?.addEventListener('abort',withdrawn,{once:true})
    try{
      const outcome=await next()
      const choice=item.choice
      if(outcome==='allowed-once'&&choice&&!req.signal?.aborted&&this.pending.get(item.id)===item){
        // A scope selection alone is not authority. A lost HTTP reply or a
        // second window answering once must never commit the staged choice.
        // The DSH response and the owner's acknowledgement can arrive in
        // either order. Bound the wait and otherwise keep this call one-shot.
        choice.until=performance.now()+ackWaitMs
        const timeout=setTimeout(withdrawn,ackWaitMs)
        try{
          const accepted=await choice.ack.promise
          item.accepted=accepted&&item.choice===choice&&!req.signal?.aborted&&this.pending.get(item.id)===item
        }finally{clearTimeout(timeout)}
      }
      return outcome
    }finally{
      req.signal?.removeEventListener('abort',withdrawn)
      if(!item.accepted)withdrawn()
    }
  }
  offer(p,preview,mode,reason){
    const x=this.pending.get(pendingId(p.branch,preview.ticket))
    if(x&&!x.accepted&&sameRequest(x.p,p)&&x.detail===preview.detail&&x.mode===mode&&x.req.reason===reason){
      try{
        if(this.authority(x,p.scope).key===x.key)return {...preview,grantKey:x.key,mode}
      }catch{} // The host may still handle this request as a one-shot.
    }
    return preview
  }
  change(p){
    const sid=field(p.session,128),r=this.monitor.group.current(sid,field(p.bindingId,128))
    need(p.team===r.team&&!this.monitor.stop.signal.aborted,stale)
    if(p.op==='revoke'){
      const {entry,list}=this.db.tx(()=>{
        const s=this.state(r)
        const entry=s.entries.find(e=>e.id===p.id)
        need(p.confirmed===true&&s.version===p.version&&entry,stale)
        s.entries=s.entries.filter(e=>e.id!==p.id)
        s.epoch=revokeEpoch(s,entry)
        this.store(s)
        return {entry,list:this.list(r,s.snap)}
      })
      // Release overlapping waits only after the revocation commits.
      for(const x of this.pending.values()){
        if(x.choice&&x.p.session===sid&&x.p.tool===entry.tool&&x.mode===entry.mode&&
          (entry.member===null||x.choice.scope==='all'||x.p.member===entry.member))this.discard(x)
      }
      return list
    }
    const x=this.pending.get(pendingId(p.branch,p.ticket))
    need(x&&x.key===p.grantKey&&sameRequest(x.p,p)&&!x.accepted,stale)
    if(p.op==='cancel'){
      if(x.choice&&x.choice.id===p.id){
        x.choice.ack.resolve(false)
        delete x.choice
      }
      return {}
    }
    const proof=this.monitor.toolApproval(p)
    need(proof.ticket===p.ticket&&proof.grantKey===x.key&&p.confirmed===true,stale)
    if(p.op==='ack'){
      need(x.choice&&x.choice.id===p.id&&x.choice.scope===p.scope,stale)
      // A busy event loop can deliver the HTTP request before an overdue timer.
      need(x.choice.until===undefined||performance.now()<x.choice.until,stale)
      x.choice.ack.resolve(true)
      return {id:x.choice.id}
    }
    need(p.op==='remember'&&['member','all'].includes(p.scope)&&!x.choice,stale)
    x.choice={scope:p.scope,id:randomUUID(),ack:Promise.withResolvers()}
    return {id:x.choice.id}
  }
  decided(session,data){
    const id=pendingId(session.id,data.id),x=this.pending.get(id)
    if(!x||x.session!==session)return
    this.discard(x)
    if(data.outcome!=='allowed-once'||!x.accepted||!x.choice)return
    try{
      this.db.tx(()=>{
        const {s,key,agent}=this.authority(x)
        need(this.db.get(`SELECT 1 FROM stages s JOIN threads t ON t.run=s.run
          WHERE s.run=? AND s.request=? AND s.agent=? AND s.state='running' AND t.status='running'`,
          x.p.run,x.request,x.p.member),stale)
        need(key===x.key,stale)
        const member=x.choice.scope==='member'?agent.id:null,tool=x.p.tool,mode=x.mode
        // A wider grant subsumes member grants for that exact capability.
        // Revoking it must not unexpectedly restore a superseded default.
        if(member&&s.entries.some(g=>g.tool===tool&&g.mode===mode&&g.member===null))return
        const entries=s.entries.filter(g=>g.tool!==tool||g.mode!==mode||member&&g.member!==member)
        entries.push({id:x.choice.id,member,tool,mode,revision:member?agent.revision:null})
        this.store({...s,entries})
      })
    }catch{this.monitor.ctx.logger?.warn?.('本次已处理，成员工具默认授权未保存，请在本会话设置中核对。')}
  }
  withdraw(session){
    for(const x of this.pending.values())if(x.session===session)this.discard(x)
  }
}
