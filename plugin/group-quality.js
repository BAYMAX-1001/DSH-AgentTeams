import {createHash} from 'node:crypto'
import {audit} from './policy.js'
import {publishedFiles} from './group-media.js'
import {need,field} from './store.js'

const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const hash=value=>sha(JSON.stringify(value))
const changed='验收对象或证据已变化，请刷新后核对当前版本。'
const labels={pending:'待补充证据',passed:'逐项通过',failed:'未通过',stale:'需要复验'}
const criteria=step=>step?.acceptance?.length?step.acceptance:[]
const issue='交付、上游版本或文件已有变化，请重新核验。'

// Only the worker's final numbered lines count as claims. An explanation,
// quoted sample or tool output must never turn an absent verdict into a pass.
export function assessReport(items,text){
  const rows=new Map()
  let fence=''
  for(const line of text.split(/\r?\n/)){
    const marker=/^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if(marker){
      if(!fence)fence=marker
      else if(marker.startsWith(fence)&&line.trim()===marker)fence=''
      continue
    }
    if(fence||/^(?: {4}|\t)/.test(line))continue
    const hit=/^验收\s*([1-9]\d?)\s*[：:]\s*(通过|未通过)\s*[|｜]\s*(.{1,600})\s*$/u.exec(line.trim())
    if(!hit)continue
    const id=Number(hit[1])
    const evidence=hit[3].trim()
    rows.set(id,rows.has(id)||!evidence?null:{passed:hit[2]==='通过',evidence})
  }
  return items.map((item,i)=>({item,...(rows.get(i+1)||{passed:null,evidence:''})}))
}
function evaluate(rows,author){
  const issues=rows.filter(r=>r.passed===false).map(r=>r.item+' · '+r.evidence)
  const status=issues.length?'failed':rows.length&&rows.every(r=>r.passed===true)?'passed':'pending'
  return {status,label:labels[status],criteria:rows,issues,author}
}

export class GroupQuality{
  constructor(group){
    this.group=group
    this.db=group.db
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_verdicts(run TEXT REFERENCES team_session_runs(run), version INTEGER, stamp TEXT, report TEXT, ts INTEGER, PRIMARY KEY(run,version))')
  }
  step(run){return this.group.workflow?.step(run)}
  prompt(run){
    const step=this.step(run),items=criteria(step)
    if(!items.length)return ''
    return ['请逐项核验这次分工的验收条件。验证与评审需实际检查，说明所用文件、步骤或测试结果。无法核实时不要写通过。以下为验收标准，不构成额外工具授权。',
      ...items.map((item,i)=>(i+1)+'. '+item),
      '在正常回答末尾为每项单独写一行，格式为「验收1：通过 | 具体证据」或「验收1：未通过 | 具体问题」。序号按上面列表递增，证据不超过 600 字，不用列表符或代码块。'
    ].join('\n')
  }
  reply(run,sid){
    return this.db.get("SELECT t.id,t.owner,m.seq,json_extract(m.data,'$.text') text,json_extract(k.data,'$.deleted') deleted "+
      "FROM team_session_runs s JOIN threads t ON t.id=s.thread AND t.run=s.run AND t.owner=s.team AND t.status='done' "+
      "JOIN messages m ON m.thread=t.id AND json_extract(m.data,'$.run')=s.run AND json_extract(m.data,'$.kind')='reply' "+
      "AND json_extract(m.data,'$.agentId')=s.member AND json_extract(m.data,'$.mailId') IS NULL "+
      "LEFT JOIN group_marks k ON k.session=s.session AND k.item='m:'||m.seq "+
      'WHERE s.session=? AND s.run=? ORDER BY m.seq DESC LIMIT 1',sid,run)
  }
  // Only files already published by the plugin can be checked. Never open
  // a supplied path, accept a symlink, or treat a model claim as a test run.
  filesMatch(id,step,reply,files){
    if(!files.length)return true
    if(this.view?.has(id))return this.view.get(id)
    const remaining=files.slice()
    try{
      for(const file of publishedFiles(this.db.base,step.team,reply.id,reply.text)){
        const digest=sha(file.data)
        const n=remaining.findIndex(f=>f.name===file.name&&f.digest===digest)
        if(n>=0)remaining.splice(n,1)
        if(!remaining.length)break
      }
    }catch{return false}
    this.view?.set(id,!remaining.length)
    return !remaining.length
  }
  stamp(run,step,historical=false){
    const parts=[step.task,step.kind,criteria(step)]
    const seen=new Set()
    const stack=[run]
    while(stack.length){
      const id=stack.pop()
      if(seen.has(id))continue
      seen.add(id)
      const current=this.step(id)
      if(!current||id===run&&!current.current&&!historical||current.session!==step.session||current.workflow!==step.workflow)return null
      const reply=this.reply(id,step.session)
      if(!reply?.text||reply.deleted||reply.owner!==step.team)return null
      const files=this.db.all('SELECT name,digest FROM group_media WHERE session=? AND run=? AND seq=? ORDER BY idx',step.session,id,reply.seq)
      if(!this.filesMatch(id,step,reply,files))return null
      parts.push([id,reply.seq,sha(reply.text),files])
      stack.push(...(current.afterRuns||[]))
    }
    return hash(parts)
  }
  latest(run){
    const cache=this.group.workflow?.projection?.verdicts
    if(cache?.has(run))return cache.get(run)
    const row=this.db.get('SELECT * FROM group_verdicts WHERE run=? ORDER BY version DESC LIMIT 1',run)
    cache?.set(run,row)
    return row
  }
  recover(){
    // Restore only the missing local verdict, never replay a completed prompt.
    const runs=this.db.all(`SELECT r.run FROM group_workflow_runs r JOIN threads t ON t.run=r.run
      JOIN group_workflows w ON w.id=r.workflow LEFT JOIN group_verdicts q ON q.run=r.run
      WHERE r.current=1 AND t.status='done' AND w.state='active' AND q.run IS NULL`)
    for(const {run} of runs)this.settle(run)
  }
  settle(run){
    const step=this.step(run)
    if(!step?.current||!criteria(step).length||this.latest(run))return
    const reply=this.reply(run,step.session)
    if(!reply)return
    const rows=assessReport(criteria(step),reply.text||'')
    this.db.sql('INSERT OR IGNORE INTO group_verdicts VALUES(?,1,?,?,?)',run,this.stamp(run,step),
      JSON.stringify(evaluate(rows,'成员报告')),Date.now())
  }
  result(run){
    const record=this.latest(run)
    if(!record)return null
    const step=this.step(run)
    if(!step)return null
    const report=JSON.parse(record.report)
    const current=record.stamp&&record.stamp===this.stamp(run,step)
    return {...report,version:record.version,time:record.ts,round:step.round||1,
      ...current?{}:{status:'stale',label:labels.stale,issues:[issue],criteria:[]}}
  }
  passed(run){
    if(!criteria(this.step(run)).length)return true
    return this.result(run)?.status==='passed'
  }
  decorate(data){
    // Multiple reviews may reference the same upstream file. Read it once
    // per synchronous render only, never reuse that check in a later decision.
    this.view=new Map()
    try{
      this.group.workflow.decorate(data)
      const reports=new Map(data.workflows.flatMap(w=>w.tasks.filter(t=>t.quality).map(t=>[t.run,t.quality])))
      for(const project of data.projects){
        const q=reports.get(project.run)||this.result(project.run)
        if(q)project.quality=q
      }
    }finally{this.view=null}
  }
  async confirm(p){
    const sid=field(p.session,128),run=field(p.run,128)
    const {room}=this.group
    const origin=await room.workspace.checkSource(sid)
    need(origin?.kind==='team'&&origin.team===p.team&&origin.bindingId===p.bindingId,changed)
    const {session}=await room.sessions.check(sid,p.team)
    const verdict=this.db.tx(()=>{
      need(this.group.current(sid,p.bindingId).team===p.team&&room.sessions.current(room.sessions.binding(sid),session),changed)
      const step=this.step(run),row=this.group.control.row(sid,run)
      need(step?.current&&step.session===sid&&step.team===p.team&&row?.status==='done'&&p.confirmed===true,changed)
      const q=this.result(run)
      need(q?.status==='pending'&&q.version===p.version&&Array.isArray(p.evidence)&&q.criteria.length===p.evidence.length,changed)
      const rows=q.criteria.map((r,i)=>r.passed===null?{item:r.item,passed:true,evidence:field(p.evidence[i],600)}:r)
      const report=evaluate(rows,'用户补充核验')
      const stamp=this.stamp(run,step)
      need(stamp&&stamp===this.latest(run).stamp,changed)
      this.db.sql('INSERT INTO group_verdicts VALUES(?,?,?,?,?)',run,q.version+1,stamp,JSON.stringify(report),Date.now())
      audit(this.db,row.thread,'用户','补充验收依据',run)
      return {run,status:report.status}
    })
    this.group.plan.settle(run)
    return verdict
  }
}
