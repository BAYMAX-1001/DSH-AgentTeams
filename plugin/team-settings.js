import {field,need} from './store.js'
import {audit,veto} from './policy.js'
import {homeKey,fingerprint} from './workspace-knowledge.js'
import {leanContext} from './workspace-efficiency.js'
import {mainModel} from './group-model.js'

// Planning preferences never change a grant, a running plan or an approval.
// A workspace override is private to the team that configured it.
const presets={
  simple:{mode:'direct',autoPlan:false},
  auto:{mode:'direct',autoPlan:true},
  confirm:{mode:'confirm',autoPlan:true}
}
const name=policy=>!policy.autoPlan?'simple':policy.mode==='confirm'?'confirm':'auto'
const stale='工作区、团队或设置已变化，请刷新后核对。'
export function resolveDispatch(workflow,sid,binding,snap){
  const {db,room}=workflow
  const row=sid&&binding&&db.get('SELECT mode,autoPlan,revision FROM group_dispatch_options WHERE session=? AND binding=? AND team=?',sid,binding,snap.id)
  const r=sid&&binding&&room.workspace.route(sid)
  const key=r?.workspaceId&&r.workspace&&r.team===snap.id&&r.bindingId===binding?homeKey(r):null
  const ws=key&&db.get('SELECT preset,revision FROM workspace_dispatch_options WHERE home=? AND team=?',key,snap.id)
  const workspace=ws?.preset||'inherit'
  const local=!!row&&row.mode!=='inherit'
  const team={mode:snap.dispatchMode||'direct',autoPlan:snap.autoPlan!==false}
  const chosen=local?{mode:row.mode,autoPlan:!!row.autoPlan}:workspace==='inherit'?team:presets[workspace]
  need(chosen,'工作区委派设置无效，请检查配置')
  const version=[snap.revision,row?.revision||0,ws?.revision||0].join('.')
  return {team:name(team),workspace,session:local?name(chosen):'inherit',
    policy:{local,...chosen,version,workspaceOverride:workspace!=='inherit'}}
}

// Only these fields can be edited at each layer. Never accept complete team
// profiles, credential material, member permissions or an arbitrary QA grant.
const editable={
  team:['approval','timeout','idleTimeout','totalTimeout','retries'],
  workspace:['lean'],
  session:['answer']
}
function validate(p){
  const {scope,preset,patch={}}=p
  need(['preview','save'].includes(p.op)&&Object.hasOwn(editable,scope)&&typeof scope==='string'&&
    patch&&typeof patch==='object'&&!Array.isArray(patch),'请选择有效的配置范围')
  need(preset===undefined?Object.keys(patch).length:
    typeof preset==='string'&&(preset==='inherit'&&scope!=='team'||Object.hasOwn(presets,preset)),'请选择有效的预设或修改项')
  for(const [key,value] of Object.entries(patch)){
    need(editable[scope].includes(key),'当前范围不支持此设置')
    if(key==='answer')need(['fast','auto','deep'].includes(value),'请选择有效的回答模式')
    else if(key==='retries')need(Number.isInteger(value)&&value>=0&&value<=3,'重试次数应为 0 至 3 的整数')
    else if(['timeout','idleTimeout','totalTimeout'].includes(key))
      need(value===0&&key!=='timeout'||Number.isInteger(value)&&value>=15&&value<=86400,'超时应为 15 至 86400 的整数秒，无进展或总时限可填 0')
    else need(typeof value==='boolean','设置开关取值无效')
  }
  need(p.op!=='save'||p.confirmed===true,'请先确认应用范围')
  return patch
}

function summarize(value,scope){
  const {approval,delegated}=value
  const source=value.session!=='inherit'?'session':value.workspace!=='inherit'?'workspace':'team'
  const warnings=[]
  if(value.session!=='inherit'&&(value.workspace!=='inherit'||scope==='workspace'))
    warnings.push('本会话已单独设置。更改工作区默认值不会覆盖它，选「跟随上级」可恢复继承。')
  if(scope==='team'&&source!=='team')warnings.push('本会话优先使用会话或工作区委派预设，团队默认值不会覆盖它。')
  if(!delegated)warnings.push('负责人未获委派权限。请在智能体设置中核对授权。')
  if(approval)warnings.push('团队审批已开启。即使选择自动推进，分工与交付仍要经过审批。')
  return {...value,source,effective:value[source],warnings}
}

function describe(room,r,snap){
  const {team,workspace,session,policy}=resolveDispatch(room.group.workflow,r.session,r.bindingId,snap)
  const leader=snap.agents.find(a=>a.id===snap.leader)
  const answer=room.group.answer.view(r,leader)
  const model=mainModel(room,r.session,leader)
  const lean=leanContext(room.db,r)
  const delegated=!!leader?.enabled&&!veto(leader,'team_dispatch',{})
  const version=fingerprint([r.session,r.bindingId,homeKey(r),r.team,policy.version,lean,answer,
    model.provider,model.model,model.reasoningEffort,snap.agents.map(a=>[a.id,a.revision])])
  const {timeout,totalTimeout,idleTimeout,retries}=snap
  return summarize({team,workspace,session,version,approval:!!snap.approval,delegated,lean,
    answer:answer.mode,timeout,totalTimeout,idleTimeout,retries})
}

function propose(before,{scope,preset},patch){
  const proposal=summarize({...before,...patch,...preset&&{[scope]:preset}},scope)
  const risks=[]
  if(before.approval&&!proposal.approval)risks.push('关闭分工与交付前的团队审批')
  // Bind the second confirmation to this exact preview, including unrelated edits.
  if(risks.length)Object.assign(proposal,{risks,confirmation:fingerprint([scope,proposal])})
  return proposal
}

function teamPatch(before,next){
  const patch={}
  if(before.team!==next.team)Object.assign(patch,{dispatchMode:presets[next.team].mode,autoPlan:presets[next.team].autoPlan})
  for(const key of ['approval','timeout','idleTimeout','totalTimeout','retries'])if(before[key]!==next[key])patch[key]=next[key]
  return patch
}

export async function teamSettings(room,p,afterSave){
  const sid=field(p.session,128),binding=field(p.bindingId,128),team=field(p.team,50)
  const checked=await room.workspace.checkSource(sid)
  need(checked?.kind==='team'&&checked.workspaceId&&checked.workspaceId===p.workspaceId&&checked.session===sid&&
    checked.team===team&&checked.bindingId===binding,stale)
  const {session}=await room.sessions.check(sid,team)
  const {db,group}=room
  const current=()=>{
    const r=group.current(sid,binding)
    need(r.team===team&&r.workspaceId===p.workspaceId&&r.workspace&&homeKey(r)===homeKey(checked)&&
      room.sessions.current(room.sessions.binding(sid),session),stale)
    const snap=db.snapshot(team)
    return {r,snap,value:describe(room,r,snap)}
  }
  if(p.op==='status')return current().value
  const patch=validate(p)
  const preview=()=>{
    const {r,snap,value:before}=current()
    need(before.version===p.version,stale)
    const next=propose(before,p,patch)
    if(p.op==='save'&&next.confirmation)need(p.confirmation===next.confirmation,'请先预览并确认权限与自动执行变更')
    return {r,snap,before,next}
  }
  if(p.op==='preview')return preview().next
  if(p.scope==='team'){
    const {before,next}=preview(),changes=teamPatch(before,next)
    if(!Object.keys(changes).length)return before
    const catalog=[]
    const profile=db.profiles().find(a=>a.id===team&&a.kind==='team')
    need(profile,stale)
    // Store.save owns the roster transaction and verifies the exact revision.
    // Do not resubmit the team's separately maintained memory.
    db.save({...profile,memory:undefined,...changes},catalog,[],preview)
    await afterSave?.(team)
    return current().value
  }
  const catalog=patch.answer?await room.runtime.catalog():[]
  return db.tx(()=>{
    const {r,snap,before,next}=preview()
    if(before.session!==next.session){
      const wf=group.workflow
      wf.setPolicy(sid,binding,snap,{...presets[next.session]||{mode:'inherit'},version:wf.policy(sid,binding,snap).version})
    }
    if(before.workspace!==next.workspace){
      db.sql('INSERT INTO workspace_dispatch_options VALUES(?,?,?,1) ON CONFLICT(home,team) DO UPDATE SET '+
        'preset=excluded.preset,revision=revision+1',homeKey(r),team,next.workspace)
      audit(db,'','用户','修改工作区委派设置',homeKey(r)+' '+team+' '+next.workspace)
    }
    if(before.lean!==next.lean)
      db.sql('INSERT OR REPLACE INTO team_context_preferences(home,lean) VALUES(?,?)',homeKey(r),Number(next.lean))
    if(before.answer!==next.answer)
      group.answer.apply({session:sid,bindingId:binding,team,leader:snap.leader,mode:next.answer},session,catalog)
    return describe(room,r,snap)
  })
}
