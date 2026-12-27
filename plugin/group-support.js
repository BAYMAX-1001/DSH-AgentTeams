import {randomUUID} from 'node:crypto'

const labels={queued:'已排队',delivered:'已送达',answered:'已回应',failed:'未确认',cancelled:'已取消',
  expired:'求助超时',interrupted:'原运行已中断',closed:'已结束，未收到答复'}
const pending=m=>m.intent==='support'&&['queued','delivered'].includes(m.status)

// The mail ID is the question ID. No second job, lease or actionable user
// request is created. Only the original service may finish an open exchange.
export class GroupSupport{
  constructor(db){
    this.db=db
    this.epoch=randomUUID()
    const fields=new Set(db.all('PRAGMA table_info(group_mail)').map(c=>c.name))
    for(const [name,type] of Object.entries({epoch:'TEXT',deadline:'INTEGER',answeredAt:'INTEGER',disputed:'INTEGER'}))
      if(!fields.has(name))db.db.exec('ALTER TABLE group_mail ADD COLUMN '+name+' '+type)
    db.db.exec(`CREATE TABLE IF NOT EXISTS group_mail_limits(
      session TEXT,binding TEXT,anchor TEXT,src TEXT,run TEXT,reason TEXT,
      PRIMARY KEY(session,binding,anchor,src,run,reason))`)
  }
  limit({sid,binding,anchor,actor,parent},reason){
    this.db.sql('INSERT OR IGNORE INTO group_mail_limits VALUES(?,?,?,?,?,?)',
      sid,binding,anchor,actor.id,parent||'',reason)
  }
  decorate(data,runs){
    for(const {run,src,reason} of this.db.all(
      "SELECT run,src,reason FROM group_mail_limits WHERE session=? AND binding=? AND run<>''",data.sessionId,data.bindingId)){
      const p=runs.get(run)
      if(p?.member===src)(p.supportLimits??=[]).push(reason)
    }
  }
  // Evaluate deadlines again at the point of use. A parked process or an
  // unopened UI must not leave a late reply admissible. No polling timer.
  state(m){
    if(!pending(m))return m
    if(m.epoch!==this.epoch)return {...m,status:'interrupted'}
    const expired=Date.now()>=m.deadline
    for(const run of [m.srcRun,m.dstRun])if(run){
      const row=this.db.get(`SELECT t.status,t.updated FROM team_session_runs r JOIN threads t ON t.run=r.run AND t.id=r.thread
        WHERE r.run=? AND r.session=? AND NOT EXISTS(SELECT 1 FROM group_replacements WHERE previousRun=r.run)`,run,m.session)
      if(!row||!['queued','running','approval'].includes(row.status)){
        if(expired&&row?.updated>=m.deadline)continue
        return {...m,status:row?.status==='done'?'closed':'interrupted'}
      }
    }
    return expired?{...m,status:'expired'}:m
  }
  show(mail,n){
    const m=this.state(mail)
    const from=n.get(m.src)||'原成员',to=n.get(m.dst)||'原成员'
    const issue=m.disputed?'答复有分歧':m.status==='expired'?labels.expired:undefined
    return {mailId:m.id,from,to,intent:m.intent,text:m.body,answer:m.answer||undefined,
      status:m.status,label:labels[m.status],time:m.created,pending:pending(m),issue,
      deadline:m.deadline||undefined,answerSource:m.answer&&m.answeredAt?
        {mailId:m.id,member:m.dst,name:to,run:m.dstRun||undefined,at:m.answeredAt}:undefined}
  }
  // Only exceptions go up in the existing receipt. Neither raw peer text
  // nor a proposed action is a grant, a review decision or a verified fact.
  alerts({session,binding,anchor,run,member},snap){
    const issues=this.db.all(`SELECT reason FROM group_mail_limits WHERE session=? AND binding=? AND anchor=? AND src=? AND run=?`,
      session,binding,anchor,member,run)
    for(const raw of this.db.all(`SELECT * FROM group_mail WHERE session=? AND binding=? AND anchor=? AND team=?
      AND srcRun=? AND src=? AND intent='support'`,session,binding,anchor,snap.id,run,member)){
      const m=this.state(raw)
      if(m.disputed||m.status==='expired')issues.push({mailId:m.id,reason:m.disputed?'答复有分歧':'求助超时'})
    }
    return issues.length?{supportIssues:issues}:{}
  }
}
