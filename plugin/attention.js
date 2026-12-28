import {createHash} from 'node:crypto'
import {need,field} from './store.js'

const minute=60000
const defaults={interval:1,slow:10,revision:0,checked:0}
const stale='工作区或提醒已变化，请刷新后重试'
const key=parts=>createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const labels={
  approval:['待审批','核对分工或交付内容，再作出审批决定。'],
  blocked:['受阻','查看失败步骤和授权状态，排除问题后再恢复。'],
  failed:['执行失败','核对失败原因和实际结果，再决定是否继续。'],
  rejected:['已驳回','根据审批意见修改要求，再发起下一轮。'],
  interrupted:['已中断','核对已写入的文件，再恢复未完成的步骤。'],
  stopped:['成员已停止','核对该成员的产物，再重试或改派。'],
  unclaimed:['待认领','为未认领的步骤选择执行成员。'],
  stalled:['状态未更新','检查 DSH 是否仍在运行，确认任务状态后再恢复。'],
  slow:['执行较久','查看成员是否等待授权或模型响应，必要时单独停止。'],
  done:['已完成','查看本轮交付和验收记录。'],
  verification:['验证未通过','查看失败阶段与测试输出，核对变更后修正或重新验证。'],
  code:['待核对代码','预览差异，在副本中验证后决定是否合入。']
}
const rank=['approval','blocked','failed','verification','stalled','stopped','unclaimed','slow','interrupted','rejected','code','done']
const rootSQL=`SELECT r.session,r.binding,r.kind FROM conversation_routes r JOIN workspace_bindings b ON b.id=r.binding
 WHERE r.current=1 AND r.kind='team' AND r.state='ready' AND b.active IN (1,2)`
const jobs=`SELECT w.thread,w.title,w.session,w.ready,w.fallback,w.archived,w.created,w.revision,t.run,t.status,t.updated,
  j.heartbeat,json_extract(j.waiting,'$.slot') waiting,p.paused,p.round,p.phase,p.nodes,
  x.thread IS NOT NULL code
  FROM workspace_tasks w JOIN threads t ON t.id=w.thread JOIN jobs j ON j.thread=w.thread AND j.run=t.run
  LEFT JOIN projects p ON p.run=t.run LEFT JOIN workspace_code_tasks x ON x.thread=w.thread
  WHERE w.source=? AND w.binding=? AND t.owner=? AND j.origin IS NULL`
const activeRoute=r=>r&&!r.denied&&!r.archived&&!r.pending&&r.active
function dateKey(ts){
  const d=new Date(ts)
  return [d.getFullYear(),String(1+d.getMonth()).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
function recentDays(now){
  const d=new Date(now)
  d.setHours(0,0,0,0)
  return Array.from({length:7},(_,i)=>dateKey(new Date(d.getFullYear(),d.getMonth(),d.getDate()-i)))
}

// Persist only ids, timestamps and conditions. Names and task titles are
// resolved under the current source's permissions at display time.
export class Attention{
  constructor(windows,clock=Date.now){
    this.windows=windows
    this.workspace=windows.workspace
    this.db=windows.db
    this.now=clock
    this.db.db.exec(`
      CREATE TABLE IF NOT EXISTS workspace_watch(
        source TEXT PRIMARY KEY,interval INTEGER NOT NULL,slow INTEGER NOT NULL,revision INTEGER NOT NULL,checked INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS workspace_alerts(
        source TEXT NOT NULL,thread TEXT NOT NULL,run TEXT NOT NULL,kind TEXT NOT NULL,token TEXT NOT NULL,
        since INTEGER NOT NULL,seen INTEGER,PRIMARY KEY(source,thread));
      CREATE TABLE IF NOT EXISTS workspace_digest(
        source TEXT NOT NULL,day TEXT NOT NULL,entries TEXT NOT NULL,PRIMARY KEY(source,day));
      CREATE INDEX IF NOT EXISTS workspace_outbox_daily ON workspace_task_outbox(source,created);
    `)
  }
  settings(source){
    return this.db.get('SELECT interval,slow,revision,checked FROM workspace_watch WHERE source=?',source)||{...defaults}
  }
  origin(session){
    const r=this.workspace.route(session)
    need(activeRoute(r)&&r.kind==='team',stale)
    const b=this.workspace.get(r.bindingId)
    need(b?.active&&b.team===r.team&&session===b.session,stale)
    return r
  }
  valid(row,r){
    const dst=this.workspace.route(row.session)
    return dst&&!dst.denied&&dst.kind==='task'&&dst.active&&dst.team===r.team&&dst.sourceSession===r.session&&
      dst.thread===row.thread&&dst.run===row.run&&dst.bindingId===r.bindingId&&(!dst.pending||row.fallback)
  }
  reason(row,now,settings,copyTable){
    const {thread,run,status}=row
    if(status==='approval')return ['approval',row.waiting]
    if(['blocked','failed','interrupted','rejected'].includes(status))return [status,row.updated]
    if(status==='done'){
      if(row.code&&copyTable){
        const copy=this.db.get('SELECT state,generation FROM source_copies WHERE thread=?',thread)
        const v=this.windows.source.verify.summary(row)
        if(copy?.state!=='applied'&&v){
          if(v.current&&['running','pending'].includes(v.state))return
          if(!v.current||v.state!=='passed')return ['verification',v.id,v.state]
        }
        if(copy?.state==='ready')return ['code',copy.generation,v?.id]
      }
      return ['done',row.updated]
    }
    if(!['running','recovering'].includes(status))return
    const queue=this.windows.flow.queueState(thread)
    if(row.nodes){
      const current=JSON.parse(row.nodes).filter(n=>!n.archived)
      const stopped=current.find(n=>n.workerState==='stopped')
      if(stopped)return ['stopped',stopped.slot,stopped.version]
      const unclaimed=current.find(n=>n.claimed===false)
      if(unclaimed)return ['unclaimed',unclaimed.slot,unclaimed.revision]
    }
    if(queue.queued||queue.paused||row.paused)return
    if(now-(row.heartbeat||row.updated)>2*minute)return ['stalled']
    const work=this.db.get("SELECT s.request,w.started FROM work_times w JOIN stages s ON s.run=w.run AND s.slot=w.slot AND s.request=w.request "+
      "WHERE w.run=? AND w.ended IS NULL AND s.state='running' ORDER BY w.started ASC LIMIT 1",run)
    if(work&&now-work.started>=settings.slow*minute)return ['slow',work.request]
  }
  // The durable outbox retains earlier deliveries after the same window
  // starts another run. Rebuild per local calendar day, even after downtime.
  digest(session,days,valid){
    const grouped=new Map()
    const rows=this.db.all("SELECT thread,run,round,status,created FROM workspace_task_outbox WHERE source=? AND created>=? ORDER BY created DESC,id DESC",
      session,new Date(days.at(-1)+'T00:00:00').getTime())
    for(const row of rows){
      const day=dateKey(row.created)
      if(!valid.has(row.thread)||!days.includes(day))continue
      if(!grouped.has(day))grouped.set(day,[])
      grouped.get(day).push(row)
    }
    for(const [day,entries] of grouped){
      this.db.sql('INSERT INTO workspace_digest VALUES(?,?,?) ON CONFLICT(source,day) DO UPDATE SET entries=excluded.entries WHERE entries<>excluded.entries',
        session,day,JSON.stringify(entries))
    }
    for(const {day} of this.db.all('SELECT day FROM workspace_digest WHERE source=?',session))
      if(!grouped.has(day))this.db.sql('DELETE FROM workspace_digest WHERE source=? AND day=?',session,day)
  }
  scan(session,force=false){
    const settings=this.settings(session),now=this.now()
    if(!force&&(!settings.interval||now>=settings.checked&&now-settings.checked<settings.interval*minute))return
    const route=this.origin(session)
    const rows=this.db.all(jobs,session,route.bindingId,route.team)
    const valid=new Map(),alerts=new Map()
    const copyTable=this.db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='source_copies'")
    for(const row of rows){
      if(!this.valid(row,route))continue
      valid.set(row.thread,row)
      if(row.archived)continue
      const reason=this.reason(row,now,settings,copyTable)
      if(reason){
        const token=key([session,row.thread,row.run,row.round||1,...reason])
        alerts.set(row.thread,{kind:reason[0],token,run:row.run})
      }
    }
    this.db.tx(()=>{
      this.db.sql('INSERT INTO workspace_watch VALUES(?,?,?,?,?) ON CONFLICT(source) DO UPDATE SET checked=excluded.checked',
        session,settings.interval,settings.slow,settings.revision,now)
      for(const {thread} of this.db.all('SELECT thread FROM workspace_alerts WHERE source=?',session))
        if(!alerts.has(thread))this.db.sql('DELETE FROM workspace_alerts WHERE source=? AND thread=?',session,thread)
      for(const [thread,a] of alerts){
        this.db.sql(`INSERT INTO workspace_alerts VALUES(?,?,?,?,?,?,NULL) ON CONFLICT(source,thread) DO UPDATE SET
          run=excluded.run,kind=excluded.kind,token=excluded.token,since=excluded.since,seen=NULL WHERE token<>excluded.token`,
          session,thread,a.run,a.kind,a.token,now)
      }
      this.digest(session,recentDays(now),valid)
    })
    return {valid,alerts}
  }
  tick(){
    if(this.windows.flow.closing)return
    const roots=this.db.all(rootSQL+" AND EXISTS (SELECT 1 FROM workspace_tasks WHERE source=r.session)")
    for(const {session} of roots){
      try{this.scan(session)}catch(e){
        if(e.message!==stale)this.windows.flow.runtime?.ctx?.logger?.warn?.('团队无法检查一个工作区，请核对绑定和任务状态。')
      }
    }
  }
  start(){
    const tick=()=>{
      const flow=this.windows.flow
      // Explicit work rules have their own switch. Disabling the passive
      // reminder scan must neither enable nor cancel a work rule.
      flow.automation?.tick()?.catch(()=>flow.runtime?.ctx?.logger?.warn?.('团队自动化检查失败，请核对本地数据库。'))
      try{this.tick()}catch{flow.runtime?.ctx?.logger?.warn?.('团队巡检失败，请检查本地数据库。')}
    }
    const first=setTimeout(tick,2500),timer=setInterval(tick,15000)
    timer.unref?.()
    return ()=>{clearTimeout(first);clearInterval(timer)}
  }
  badge(session){
    const settings=this.settings(session)
    if(!settings.interval)return 0
    return this.db.get(`SELECT count(*) n FROM workspace_alerts a JOIN workspace_tasks w ON w.thread=a.thread AND w.source=a.source
      JOIN threads t ON t.id=a.thread AND t.run=a.run
      JOIN conversation_routes r ON r.session=a.source AND r.binding=w.binding AND r.current=1
        AND r.kind='team' AND r.state='ready'
      JOIN workspace_bindings b ON b.id=r.binding AND b.active IN (1,2) AND b.team=t.owner
      WHERE w.archived=0 AND a.source=? AND a.seen IS NULL
      AND ((a.kind IN ('approval','blocked','failed','interrupted','rejected') AND a.kind=t.status)
        OR (a.kind IN ('done','code','verification') AND t.status='done') OR (a.kind IN ('slow','stalled','stopped','unclaimed') AND t.status IN ('running','recovering')))`,session).n
  }
  summary(session,valid,days){
    const alerts=[]
    for(const a of this.db.all('SELECT * FROM workspace_alerts WHERE source=? ORDER BY since DESC',session)){
      const row=valid.get(a.thread)
      if(!row||row.archived||a.run!==row.run||!labels[a.kind])continue
      const [label,next]=labels[a.kind]
      alerts.push({token:a.token,thread:a.thread,run:a.run,kind:a.kind,since:a.since,seen:!!a.seen,title:row.title,label,
        suggestion:a.kind==='approval'&&row.waiting?.startsWith('final')?'查看验收结论和交付文件，再决定是否通过。':next})
    }
    alerts.sort((a,b)=>Number(a.seen)-Number(b.seen)||rank.indexOf(a.kind)-rank.indexOf(b.kind)||b.since-a.since)
    const reports=this.db.all('SELECT * FROM workspace_digest WHERE source=? ORDER BY day DESC',session)
    const daily=days.map(day=>{
      const entries=JSON.parse(reports.find(r=>r.day===day)?.entries||'[]').filter(e=>valid.has(e.thread))
      const deliveries=[],problems=[]
      for(const e of entries){
        const row=valid.get(e.thread)
        const list=e.status==='done'?deliveries:problems
        list.push({thread:e.thread,title:row.title,round:e.round,created:e.created,status:e.status,archived:!!row.archived})
      }
      return {day,deliveries,problems}
    })
    const rows=[...valid.values()].filter(r=>!r.archived)
    const running=rows.filter(r=>['running','recovering'].includes(r.status))
    const queued=running.filter(r=>this.windows.flow.queueState(r.thread).queued).length
    const paused=running.filter(r=>!this.windows.flow.queueState(r.thread).queued&&(this.windows.flow.queueState(r.thread).paused||r.paused)).length
    return {session,settings:this.settings(session),alerts,daily,unread:alerts.filter(a=>!a.seen).length,
      counts:{active:running.length-queued-paused,queued,paused,approval:rows.filter(r=>r.status==='approval').length},
      next:alerts.find(a=>a.kind!=='done')?.suggestion||alerts.find(a=>!a.seen)?.suggestion||
        (running.length?'等待当前任务提交，完成后核对交付。':'暂无待处理事项。')}
  }
  async handle(p){
    const session=field(p.session,128)
    await this.workspace.checkSource(session)
    const route=this.origin(session)
    this.windows.checkScope(p,route)
    if(p.action==='watchSettings'){
      need([0,1,5,15,30].includes(p.interval)&&[1,5,10,15,30,60].includes(p.slow),'请选择支持的巡检间隔和提醒时间')
      this.db.tx(()=>{
        const old=this.settings(session)
        need(old.revision===p.revision,stale)
        this.db.sql('INSERT OR REPLACE INTO workspace_watch VALUES(?,?,?,?,?)',session,p.interval,p.slow,old.revision+1,0)
      })
    }
    const {valid,alerts}=this.scan(session,true)
    if(p.action==='attentionRead'||p.action==='attentionOpen'){
      const token=field(p.token,64)
      const row=valid.get(p.thread)
      need(row&&row.run===p.run&&alerts.get(p.thread)?.token===token,stale)
      if(p.action==='attentionOpen'){
        const result=await this.windows.openTask({session,thread:p.thread,bindingId:route.bindingId})
        need(this.origin(session).bindingId===route.bindingId&&result.run===p.run&&result.task?.sourceSession===session,stale)
        this.db.sql('UPDATE workspace_alerts SET seen=? WHERE source=? AND thread=? AND token=?',this.now(),session,p.thread,token)
        return result
      }
      this.db.sql('UPDATE workspace_alerts SET seen=? WHERE source=? AND thread=? AND token=?',this.now(),session,p.thread,token)
    }
    return this.summary(session,valid,recentDays(this.now()))
  }
}
