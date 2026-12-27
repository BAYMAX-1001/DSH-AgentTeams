import {createHash} from 'node:crypto'
import {controlIntent} from './group-followups.js'

const code=anchor=>createHash('sha256').update(anchor).digest('hex').slice(0,10)
export const human=e=>e?.type==='user/message'&&e.data?.source?.kind==='user'&&!!e.data.id
const textOf=m=>m?.content?.filter(b=>b.type==='text').map(b=>b.text).join('\n').trim()||''

// Only the native user's own text can request a change. A quote, an
// attachment or an injected reminder is never a source of permission.
export function command(session,m){
  if(!session?.snapshotEvents||session.header?.origin||session.header?.id!==session.id||
    m?.source?.kind!=='user'||m.role&&m.role!=='user'||typeof m.id!=='string'||!m.id||m.id.length>240||
    !Array.isArray(m.content)||!m.content.length||m.content.some(b=>b?.type!=='text'||typeof b.text!=='string'))return
  const text=textOf(m)
  const intent=controlIntent(m.source.rpcId?.startsWith?.('leader-')?text.replace(/^@\S+\s+/u,''):text)
  if(intent)return {intent,source:'u:'+m.id,digest:createHash('sha256').update(text).digest('hex')}
}

// Treat an unknown action as potentially mutating. The tool guard applies
// independently to every branch, even when a read-only result may return.
export function writeTask(node){
  const task=node.duty||node.task||''
  return ['develop','fix'].includes(node.kind)||node.tools?.some(t=>/^(?:write|edit|bash|exec|apply_patch)$/i.test(t))||
    /修复|修正|修补|修改|改动|更改|改写|替换|删除|新增|添加|写入|开发|实现|提交|发布|部署|发出|上传|更新|生成文件|运行命令|\b(?:edit|write|fix|deploy|commit)\b/iu.test(task)
}
export function readTask(node){
  return !writeTask(node)&&(['review','verify'].includes(node.kind)||
    /只读|排查|调查|核查|核实|核对|检查|查看|审查|复核|分析|诊断|查明|查找|定位|阅读|评估|评审|比对|确认原因|\b(?:read|inspect|review|investigate)\b/iu.test(node.duty||node.task||''))
}

// Build candidates by immutable session, binding and anchor. The title is
// only for display. A named topic narrows the user's own original messages.
export function prepare(work,session,cmd){
  const {room,db}=work,{intent,source,digest}=cmd
  const sid=session.id,r=room.workspace.route(sid)
  if(!r?.bindingId||r.kind!=='team'||r.denied||!r.active||r.archived||r.pending)return
  const {team,bindingId:binding}=r,group=room.group
  const live=room.ctx.agents?.get(sid)?.session||room.ctx.sessions?.get(sid)
  if(live!==session||!room.sessions.current(room.sessions.binding(sid),session))return
  const op=intent.kind==='resume'?'release':intent.kind==='cancel'&&!intent.repairOnly&&!intent.regressionOnly?'halt':'hold'
  const scope=op==='hold'&&intent.repairOnly&&!intent.whole&&!intent.continuation?'writes':'all'
  const originals=new Map(session.snapshotEvents().filter(human).map(e=>['u:'+e.data.id,e.data]))
  const plans=new Map(db.all("SELECT anchor,id,version FROM group_workflows WHERE session=? AND team=? AND binding=? AND state IN ('active','draft')",
    sid,team,binding).map(w=>[w.anchor,w]))
  const groups=work.rows(sid,team)
  const matches=[]
  for(const anchor of new Set([...plans.keys(),...groups.keys()])){
    const plan=plans.get(anchor),rows=groups.get(anchor)||[],hold=work.state(sid,anchor)
    if(intent.planOnly&&!plan||intent.pin&&code(anchor)!==intent.pin||source===anchor)continue
    if(anchor.startsWith('u:')&&(!originals.has(anchor)||!group.workflow.replay.unchanged(sid,anchor)))continue
    if(intent.stopTopic&&!textOf(originals.get(anchor)).replace(/\s/g,'').includes(intent.stopTopic))continue
    if(!plan){
      if(db.get('SELECT 1 FROM group_workflows WHERE session=? AND anchor=?',sid,anchor))continue
      const ordinary=db.get("SELECT 1 FROM group_dispatches WHERE session=? AND binding=? AND anchor=? AND state IN ('pending','sent')",sid,binding,anchor)
      if(anchor.startsWith('u:')&&!ordinary&&hold?.mode!=='hold')continue
      if(!ordinary&&!rows.some(row=>['running','approval','queued'].includes(row.status)&&!row.stopped)&&hold?.mode!=='hold')continue
      if(db.get('SELECT 1 FROM group_plans WHERE session=? AND root=? AND binding<>?',sid,anchor.slice(2),binding))continue
      if(rows.some(row=>row.request?.startsWith('["automation",')))continue
      // A conditional repair that has not left the outbox belongs to
      // followups. A direct, already authorized write is a live assignment.
      const writing=ordinary&&intent.repairOnly&&rows.some(row=>['running','approval','queued'].includes(row.status)&&
        !row.stopped&&writeTask(work.task(row.run))&&
        (!db.get("SELECT 1 FROM group_addenda WHERE session=? AND binding=? AND anchor=? AND (nextRun=? OR source=anchor)",
          sid,binding,anchor,row.run)||work.inFlight(row.run)&&row.request.startsWith('["user-repair",')))
      if(ordinary&&!writing&&group.followups.controls(sid,binding,anchor,intent)&&hold?.mode!=='hold'){
        const through=db.get('SELECT max(revision) n FROM group_directive_events WHERE session=? AND binding=? AND anchor=?',sid,binding,anchor).n
        matches.push({anchor,follow:true,through})
        continue
      }
    }
    if(op==='release'?hold?.mode!=='hold'||intent.repairOnly&&hold.scope!=='writes':hold?.mode==='halt')continue
    matches.push({anchor,revision:hold?.revision||0,planVersion:plan?.version||0})
  }
  if(!matches.length||matches.every(x=>x.follow))return
  return {sid,binding,team,source,digest,op,scope,choices:matches}
}
