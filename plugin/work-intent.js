import {createHash} from 'node:crypto'
import {digestOf,messageControl,textOf,userInput,requestOf,followIntent} from './group-followups.js'
import {userSpeech} from './user-instruction.js'
import {operationOrder,scopeCommand,taskOperations} from './operation-scope.js'
import {withoutPublicationControl} from './publication.js'

const code=anchor=>createHash('sha256').update(anchor).digest('hex').slice(0,10)
export const human=e=>e?.type==='user/message'&&e.data?.source?.kind==='user'&&(!e.data.role||e.data.role==='user')&&!!e.data.id

// Only the native user's own text can request a change. A quote, an
// attachment or an injected reminder is never a source of permission.
export function userControl(session,m){
  if(!session?.snapshotEvents||session.header?.origin||session.header?.id!==session.id)return
  if(!userInput(m))return
  let intent=messageControl(m)
  const raw=requestOf(m),pin=raw.match(/^【追加 #([a-f0-9]{10})】\s*/u)
  const text=raw.slice(pin?.[0].length||0)
  if(!text||/^(?:另一个问题|另外(?:一个)?问题|新任务|新问题|另外帮我|换个话题)/u.test(text))return intent
  const actions=operationOrder(text,m.content.length===1&&raw.length<=2000)
  if(actions?.publication&&['hold','cancel'].includes(intent?.kind)&&!intent.whole&&!intent.regressionOnly){
    const local=withoutPublicationControl(raw)
    if(local!==raw){
      const remaining=messageControl({...m,content:[{type:'text',text:local}]})
      if(remaining?.kind!=='resume')intent=remaining
    }
  }
  if(intent?.kind==='resume'||intent?.whole||intent?.regressionOnly)return {...intent,actions}
  // A limit on commit/push/publication is independent of permission to
  // change local files. An explicit request to keep investigating still
  // preserves the existing inspection-only gate.
  const scope=scopeCommand(text,actions)
  if(scope&&(!intent||!/(?:只查|只排查|继续调查|仅定位|只读|不改|别改|不修|不要改|不要修|拒绝|等我|动手|修复前|我确认|我批准|经我)/u.test(text)))
    return {...scope,pin:pin?.[1],follow:!!followIntent(raw)}
  if(intent)return {...intent,actions}
}
export function command(session,m){
  const intent=userControl(session,m)
  if(intent)return {intent,source:'u:'+m.id,digest:digestOf(m)}
}

// Treat an unknown action as potentially mutating. The tool guard applies
// independently to every branch, even when a read-only result may return.
export function writeTask(node){
  // A repeated boundary such as “只分析不修改” is not a write request.
  // Strip only a complete negative clause, never the rest of a mixed task.
  const task=(node.duty||node.task||node.text||'').replace(
    /(^|[，,。；;\s]|只(?:分析|排查|查询|定位|读))(?:先|暂时)?(?:不要|禁止|不得|不许|别|不)(?:修复|修改|改动|写入)(?:代码|文件)?(?=[，,。；;\s]|$)/gu,'$1')
  return node.writeScopes?.length>0||['develop','fix'].includes(node.kind)||node.tools?.some(t=>/^(?:write|edit|bash|exec|apply_patch)$/i.test(t))||taskOperations(node).length>0||
    /修复|修正|修补|修改|改动|更改|改写|替换|删除|新增|添加|写入|落盘|开发|实现|发出|更新|生成文件|运行命令|\b(?:edit|write|fix)\b/iu.test(task)
}
export function readTask(node){
  return !writeTask(node)&&(['review','verify'].includes(node.kind)||
    /只读|排查|调查|核查|核实|核对|检查|查看|查询|^查|审查|复核|分析|诊断|查明|查找|定位|阅读|评估|评审|比对|确认原因|\b(?:read|inspect|review|investigate)\b/iu.test(node.duty||node.task||node.text||''))
}
export function heldNode(hold,node){
  if(hold?.mode!=='hold')return false
  if(hold.scope==='step')return !node?.id||hold.stepIds.includes(node.id)
  return hold.scope!=='writes'||!readTask(node)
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
  const op=intent.kind==='scope'?'scope':intent.kind==='resume'?'release':intent.kind==='cancel'&&!intent.repairOnly&&!intent.regressionOnly?'halt':'hold'
  const scope=op==='hold'&&intent.step?'step':op==='hold'&&intent.repairOnly&&!intent.whole&&!intent.continuation?'writes':'all'
  const originals=new Map(session.snapshotEvents().filter(human).map(e=>['u:'+e.data.id,e.data]))
  const plans=new Map(db.all("SELECT anchor,id,version,goal FROM group_workflows WHERE session=? AND team=? AND binding=? AND state IN ('active','draft')",
    sid,team,binding).map(w=>[w.anchor,w]))
  const groups=work.rows(sid,team)
  const matches=[],uncertain=[]
  for(const anchor of new Set([...plans.keys(),...groups.keys()])){
    const plan=plans.get(anchor),rows=groups.get(anchor)||[],hold=work.state(sid,anchor)
    if(intent.planOnly&&!plan||intent.pin&&code(anchor)!==intent.pin||source===anchor)continue
    if(anchor.startsWith('u:')&&(!originals.has(anchor)||!group.workflow.replay.unchanged(sid,anchor)))continue
    const topic=intent.stopTopic
    const original=topic&&userSpeech(textOf(originals.get(anchor))||plan?.goal||'').replace(/\s/g,'')
    const named=!topic||original.includes(topic)
    if(!named){
      // A generic reference to a module can require disambiguation. A
      // different named issue must never freeze this user's other work.
      const subject=topic.replace(/(?:模块|功能|部分|环节|步骤|这块|那块)$/u,'')
      if(op!=='hold'||!intent.repairOnly||intent.pin||subject.length<2||!original.includes(subject))continue
    }
    const candidates=named?matches:uncertain
    if(!plan){
      if(db.get('SELECT 1 FROM group_workflows WHERE session=? AND anchor=?',sid,anchor))continue
      const ordinary=db.get("SELECT 1 FROM group_dispatches WHERE session=? AND binding=? AND anchor=? AND state IN ('pending','sent')",sid,binding,anchor)
      if(op==='scope'&&ordinary&&intent.follow)continue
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
      if(op!=='scope'&&ordinary&&!writing&&group.followups.controls(sid,binding,anchor,intent)&&hold?.mode!=='hold'){
        const through=db.get('SELECT max(revision) n FROM group_directive_events WHERE session=? AND binding=? AND anchor=?',sid,binding,anchor).n
        candidates.push({anchor,follow:true,through})
        continue
      }
    }
    if(op==='release'?hold?.mode!=='hold'||intent.repairOnly&&hold.scope!=='writes'&&hold.scope!=='step':hold?.mode==='halt')continue
    if(scope==='step'){
      const w=group.workflow.read(plan.id)
      const nodes=[...w.tasks,...w.draft]
      const phase=n=>n.phase||n.stageId||n.id
      const target=[...new Set(nodes.map(phase))][intent.step-1]
      const stepIds=nodes.filter(n=>phase(n)===target).map(n=>n.id)
      const item={anchor,revision:hold?.revision||0,planVersion:plan.version,...intent.confirmation&&{confirmation:true},actions:intent.actions}
      if(stepIds.length)candidates.push({...item,step:intent.step,stepIds})
      else uncertain.push(item)
      continue
    }
    candidates.push({anchor,revision:hold?.revision||0,planVersion:plan?.version||0,
      ...intent.actions&&{actions:intent.actions},
      ...op==='hold'&&intent.kind==='cancel'&&{withdrawn:true},
      ...op==='hold'&&intent.confirmation&&{confirmation:true},
      ...op==='release'&&intent.noPublish&&{noPublish:true},
      ...op==='release'&&intent.repairOnly&&{repair:true}})
  }
  // An unmatched restriction cannot be silently dropped or applied to
  // another subject. Even a sole candidate must be explicitly selected.
  if(!matches.length&&uncertain.length)return {sid,binding,team,source,digest,op,scope:'writes',choices:uncertain,choose:true}
  // The same "local repair only" reply can be sent before a hold exists.
  // Apply the prohibition in that case without manufacturing a release.
  if(!matches.length&&op==='release'&&intent.actions&&Object.values(intent.actions).includes('deny'))
    return prepare(work,session,{...cmd,intent:{...intent,kind:'scope'}})
  if(!matches.length||matches.every(x=>x.follow))return
  return {sid,binding,team,source,digest,op,scope,choices:matches}
}
