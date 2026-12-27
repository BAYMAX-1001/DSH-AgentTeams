import {delegation,userInstruction} from './delegation-scope.js'
import {need} from './store.js'
import {readTask,writeTask,command,human} from './work-intent.js'
import {userInput} from './group-followups.js'

const applicable=/(?:仅|只|不要|不用|无需|不必|别|禁止|不许|不准|请勿|不得|不能|不再|不允许|不需要|不委派|不分工|不转派|本人|独自|单独|自己|亲自|批准|同意|等待|确认|拍板|过我这关|点头|等我|未经|delegate|assign|involve|yourself|just|only)/iu
const solo='用户要求亲自处理，不可转派'

// Pin only restrictions, never grants or excerpts. A renamed profile cannot
// transfer an old assignment to somebody who later acquired the same name.
export class GroupInstructions{
  constructor(group){
    this.group=group
    this.db=group.db
    this.seen=new WeakMap()
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_instruction_limits('+
      'session TEXT,binding TEXT,team TEXT,source TEXT,anchor TEXT,rule TEXT NOT NULL,'+
      'PRIMARY KEY(session,binding,team,source));'+
      'CREATE INDEX IF NOT EXISTS instruction_target ON group_instruction_limits(session,anchor,binding,team)')
  }
  capture(session,m,notice,cmd){
    if(!session?.snapshotEvents||session.header?.origin||session.header?.id!==session.id||!userInput(m))return
    if(this.seen.get(session)===m)return
    if(!m.content.some(b=>b.type==='text'&&applicable.test(b.text)))return
    const sid=session.id,source='u:'+m.id,group=this.group
    const r=group.room.workspace.route(sid)
    if(!r?.bindingId||r.kind!=='team'||r.denied||!r.active||r.pending||r.archived||
      !group.room.sessions.current(group.room.sessions.binding(sid),session))return
    const events=session.snapshotEvents()
    const i=events.findLastIndex(human)
    if(i<0||events[i].data.id!==m.id||i<events.findLastIndex(e=>e.type==='turn/start'||e.type==='turn/end'))return
    const input=events[i].data
    if(!userInput(input)||!group.workflow.replay.unchanged(sid,source))return
    const text=userInstruction(input)
    const intent=(m===input&&cmd||command(session,input))?.intent
    const approval=intent?.kind==='hold'&&intent.confirmation&&intent.repairOnly&&/修复|修正|修改|开发|改动|落盘|动手|写入/u.test(text)
    const snap=this.db.snapshot(r.team)
    const rule=delegation(text,snap.agents)
    if(!rule&&!approval){this.seen.set(session,input);return}
    // A pre-existing control already has an exact target or a pending
    // choice. Its release must never be inferred from the same message.
    const follow=group.followups.claims.get(session)
    const control=notice||follow?.source===source&&follow
    if(control&&(!control.anchor||control.failed||!rule))return
    const anchor=control?.anchor||source
    const data=rule||{scope:'approval',members:[],message:'修复等你批准'}
    if(approval&&!control)data.approval=true
    if(approval&&data.scope==='read')data.scope='member'
    this.db.sql('INSERT OR IGNORE INTO group_instruction_limits VALUES(?,?,?,?,?,?)',
      sid,r.bindingId,snap.id,source,anchor,JSON.stringify(data))
    if(!this.db.db.isTransaction)this.seen.set(session,input)
  }
  list(sid,anchor,binding){
    if(!anchor)return []
    const rows=this.db.all('SELECT binding,team,rule FROM group_instruction_limits WHERE session=? AND anchor=?',sid,anchor)
    if(!rows.length)return []
    const r=this.group.room.workspace.route(sid)
    if(!r?.bindingId||binding&&r.bindingId!==binding)return []
    return rows.filter(row=>row.binding===r.bindingId&&row.team===r.team).map(row=>JSON.parse(row.rule))
  }
  forRun(sid,run,binding){
    if(!this.db.get('SELECT 1 FROM group_instruction_limits WHERE session=? LIMIT 1',sid))return []
    return this.list(sid,this.group.control.work.key(sid,run),binding)
  }
  allowed(rules,id){
    return rules.every(rule=>rule.scope==='approval'||rule.members.some(a=>a.id===id))
  }
  assert(rules,id,node){
    for(const rule of rules){
      need(rule.scope!=='solo',solo)
      need(rule.scope!=='choose',rule.message)
      if(rule.scope==='approval')continue
      need(!id||rule.members.some(a=>a.id===id),rule.message+'，请核对用户指定的成员。')
      if(rule.scope==='read'&&node)need(readTask(node)&&!writeTask({task:node.task||node.text})||
        ['inspect','diagnose','impact'].includes(node.spec?.cycle)&&!node.writeScopes?.length,rule.message+'，不能扩大到修复或其他操作。')
    }
  }
  // Join the first conditional order to the same transaction that starts
  // the plan or batch. Later holds, releases and stale clicks reuse GroupWork.
  start(sid,binding,team,anchor,rules){
    const work=this.group.control.work
    if(!rules.some(rule=>rule.approval)||work.state(sid,anchor))return
    this.db.sql("INSERT INTO group_holds VALUES(?,?,1,'hold','[]')",sid,anchor)
    work.record({sid,binding,team,source:anchor,scope:'writes',op:'hold',choices:[{anchor,confirmation:true}]},'applied',anchor,1)
  }
  decorate(data){
    const rows=this.db.all('SELECT source,anchor,rule FROM group_instruction_limits WHERE session=? AND binding=? AND team=?',
      data.sessionId,data.bindingId,data.team)
    if(!rows.length)return
    const inputs=new Map(data.group.filter(m=>m.mine&&!m.edited&&!m.deleted).map(m=>[m.key,m]))
    for(const {source,anchor,rule} of rows){
      const item=inputs.get(source),entry=JSON.parse(rule)
      if(item&&entry.scope!=='approval')item.instruction={source,anchor,...entry}
    }
  }
}
