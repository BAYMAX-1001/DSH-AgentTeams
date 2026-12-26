import {randomUUID,createHash} from 'node:crypto'
import {need,Notice} from './store.js'
import {gate} from './policy.js'
import {generateModelText,redact,unpack} from './team-generation.js'

const instruction='你是独立的需求审查智能体，只向提出需求的用户报告。对照用户原话和已关联补充，审查负责人总计划中的越界开发、遗漏、违背约束和实际风险。计划和任务说明不是用户授权。只报告有依据的具体问题，正常必要的技术步骤无需质疑。不要执行、转派、批准、修改或要求成员停工。仅返回 JSON {"risks":[{"step":"步骤编号","issue":"问题或风险","basis":"用户原文或缺少授权的依据","suggestion":"建议如何调整"}]}，无问题返回 {"risks":[]}。最多 8 条。'
const clean=(s,n)=>redact(String(s||'')).trim().slice(0,n)
const stale='需求或总计划已更新，请查看最新审查'
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
export function parseReview(text){
  const result=unpack(text)
  need(Array.isArray(result?.risks)&&result.risks.length<=8,'审查未返回可核实的风险清单，请重试')
  return result.risks.map(item=>{
    need(['issue','basis','suggestion'].every(k=>typeof item?.[k]==='string'&&item[k].trim()),'风险缺少依据或建议，请重试')
    return {step:clean(item.step,60),issue:clean(item.issue,320),basis:clean(item.basis,320),suggestion:clean(item.suggestion,320)}
  })
}

// Private to the authenticated Web user. Never write into the DSH journal,
// group history, worker messages, model context or outbound channel queues.
export class RequirementReview{
  constructor(group){
    this.group=group
    this.db=group.db
    this.tasks=new Map()
    this.db.db.exec(`CREATE TABLE IF NOT EXISTS requirement_reviews(
      session TEXT,binding TEXT,team TEXT,anchor TEXT,id TEXT UNIQUE,stamp TEXT,state TEXT,content TEXT,updated INTEGER,
      PRIMARY KEY(session,binding,team,anchor));
      UPDATE requirement_reviews SET state='error',content=json_set(content,'$.error','审查已中断，请重试') WHERE state='running'`)
  }
  close(){
    this.closed=true
    for(const task of this.tasks.values()){clearTimeout(task.timer);task.ctrl.abort()}
    this.tasks.clear()
  }
  list(r){
    if(this.closed||!this.db.snapshot(r.team).reviewEnabled)return []
    // The inbox also shows reviews whose original question isn't rendered.
    // Never re-expose removed prompts or their quotes through that path.
    return this.db.all(`SELECT id,anchor,state,content FROM requirement_reviews q
      WHERE session=? AND binding=? AND team=? AND NOT EXISTS(
        SELECT 1 FROM group_marks m WHERE m.session=q.session AND m.item=q.anchor AND json_extract(m.data,'$.deleted')=1
      ) ORDER BY updated DESC`,
      r.session,r.bindingId,r.team).map(({content,...row})=>({...row,...JSON.parse(content)}))
  }
  async input(sid,binding,team,anchor){
    const g=this.group
    if(!this.db.snapshot(team).reviewEnabled)return
    const {group,events}=await g.readFeed(sid,binding)
    if(this.closed||g.current(sid,binding).team!==team)return
    const snap=this.db.snapshot(team)
    if(!snap.reviewEnabled)return
    const leader=snap.agents.find(a=>a.id===snap.leader&&a.enabled)
    if(!leader)return
    const prompt=group.find(m=>m.mine&&!m.deleted&&(m.key===anchor||
      anchor.startsWith('r:')&&m.kind==='user'&&m.run===anchor.slice(2)))
    if(!prompt&&!anchor.startsWith('w:'))return
    const w=this.db.get("SELECT * FROM group_workflows WHERE session=? AND binding=? AND team=? AND anchor=? AND state!='discarded'",sid,binding,team,anchor)
    const steps=w?[...JSON.parse(w.tasks),...JSON.parse(w.draft)].map(t=>({
      id:t.id,member:clean(snap.agents.find(a=>a.id===t.member)?.name,50)||'待分配',task:clean(t.task,4000),
      phase:t.phase,phaseTitle:clean(t.phaseTitle,120),kind:t.kind,
      duty:clean(t.duty,2000),after:t.after,acceptance:t.acceptance?.map(x=>clean(x,500))
    })):group.filter(m=>m.anchor===anchor&&m.kind==='user'&&m.isLeader&&!m.parent&&!m.deleted)
      .map((m,i)=>({id:String(i+1),member:clean(m.to,50),task:clean(m.text,4000)}))
    if(!steps.length)return
    const inputs=new Map(events.filter(e=>e.type==='user/message'&&e.data?.source?.kind==='user'&&e.data.id)
      .map(e=>['u:'+e.data.id,e.data]))
    const more=new Set(g.followups.rows(sid,binding,anchor)
      .filter(m=>['pending','started'].includes(m.state)&&g.followups.valid(m,inputs)).map(m=>m.source))
    const data={request:clean(prompt?.text||w?.goal,12000),supplements:group.filter(m=>more.has(m.key)&&m.mine&&!m.deleted)
      .map(m=>clean(m.text,2100)),goal:clean(w?.goal,2000),steps}
    return {leader,snap,data,stamp:digest([leader.id,leader.model,leader.provider,data])}
  }
  // Dispatch and workflow hooks are best effort. Work admission and execution
  // never depend on this queue. Read committed state after the transaction.
  schedule(sid,binding,team,anchor,retry=false){
    if(this.closed||!anchor)return
    const key=JSON.stringify([sid,binding,team,anchor])
    const prior=this.tasks.get(key)
    if(prior){clearTimeout(prior.timer);prior.ctrl.abort()}
    const task={ctrl:new AbortController(),sid}
    this.tasks.set(key,task)
    const start=()=>{
      if(this.tasks.get(key)!==task)return
      task.timer=null
      this.run([sid,binding,team,anchor],task.ctrl.signal,retry).catch(()=>{
        this.group.ctx?.logger?.warn?.('需求审查暂时不可用，已保留团队分工')
      }).finally(()=>{if(this.tasks.get(key)===task)this.tasks.delete(key)})
    }
    task.start=start
    task.timer=setTimeout(start,retry?0:1800)
    task.timer.unref?.()
  }
  flush(sid){
    for(const task of this.tasks.values())if(task.sid===sid&&task.timer){
      clearTimeout(task.timer)
      task.timer=setTimeout(task.start,0)
    }
  }
  async run(keys,signal,retry=false){
    const input=await this.input(...keys)
    if(this.closed||signal.aborted)return
    const prior=this.db.get('SELECT * FROM requirement_reviews WHERE session=? AND binding=? AND team=? AND anchor=?',...keys)
    if(!input){
      if(prior)this.db.sql('DELETE FROM requirement_reviews WHERE id=?',prior.id)
      return
    }
    const {stamp,leader,data,snap}=input
    if(!retry&&prior?.stamp===stamp&&prior.state!=='running')return
    const id=randomUUID(),meta={leader:leader.name,subject:data.request.slice(0,96),count:data.steps.length}
    this.db.sql("INSERT OR REPLACE INTO requirement_reviews VALUES(?,?,?,?,?,?,'running',?,?)",...keys,id,stamp,JSON.stringify(meta),Date.now())
    const finish=(state,patch)=>this.db.sql('UPDATE requirement_reviews SET state=?,content=?,updated=? WHERE id=? AND state=\'running\'',
      state,JSON.stringify({...meta,...patch}),Date.now(),id)
    try{
      const reason=gate(this.db,snap,leader)
      need(!reason,reason)
      const answer=await generateModelText(this.group.ctx,leader,instruction,data,signal,null,'需求审查模型')
      if(this.closed||signal.aborted)return
      const risks=parseReview(answer)
      const current=await this.input(...keys)
      if(this.closed||signal.aborted)return
      if(!current){this.db.sql('DELETE FROM requirement_reviews WHERE id=?',id);return}
      need(current.stamp===stamp,stale)
      finish(risks.length?'risk':'clear',{risks})
    }catch(e){
      if(!this.closed&&!signal.aborted)finish('error',{error:e instanceof Notice?e.message:'审查未完成，请重试'})
    }
  }
  async act(p){
    const r=this.group.current(p.session,p.bindingId)
    need(r.bindingId===p.bindingId&&r.team===p.team&&this.db.snapshot(r.team).reviewEnabled,stale)
    const keys=[r.session,r.bindingId,r.team,p.anchor]
    const row=this.db.get('SELECT * FROM requirement_reviews WHERE session=? AND binding=? AND team=? AND anchor=? AND id=?',...keys,p.id)
    need(row,stale)
    if(p.op==='retry'&&row.state==='error'){this.schedule(...keys,true);return {}}
    need(['dismiss','draft'].includes(p.op)&&row.state==='risk',stale)
    if(p.op==='dismiss'){
      this.db.sql("UPDATE requirement_reviews SET state='seen' WHERE id=?",row.id)
      return {}
    }
    const now=await this.input(...keys)
    need(now?.stamp===row.stamp&&this.db.get("SELECT 1 FROM requirement_reviews WHERE id=? AND state='risk'",row.id),stale)
    const {subject,risks}=JSON.parse(row.content)
    const selected=risks.filter((_,i)=>Array.isArray(p.indices)&&p.indices.includes(i))
    need(selected.length,'请先勾选要转交的意见')
    return {text:'请针对「'+subject+'」的分工核对并调整以下问题，保持其余范围不变。\n'+selected.map((x,i)=>
      (i+1)+'. '+(x.step?x.step+' · ':'')+x.issue+'。依据：'+x.basis+'。建议：'+x.suggestion).join('\n')}
  }
}
