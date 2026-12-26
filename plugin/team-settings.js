import {field,need} from './store.js'
import {audit,veto} from './policy.js'
import {homeKey,fingerprint} from './workspace-knowledge.js'
import {leanContext} from './workspace-efficiency.js'
import {settingsFor} from './acceptance-settings.js'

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

function describe(room,r,snap,proposal){
  const {team,workspace,session,policy}=resolveDispatch(room.group.workflow,r.session,r.bindingId,snap)
  const layers={team,workspace,session,...proposal}
  const source=layers.session!=='inherit'?'session':layers.workspace!=='inherit'?'workspace':'team'
  const leader=snap.agents.find(a=>a.id===snap.leader)
  const qa=settingsFor(room,r)
  const approve=!!snap.approval
  const lean=leanContext(room.db,r)
  const tester=!!snap.testerEnabled&&snap.agents.some(a=>a.enabled&&a.acceptance&&a.id!==snap.leader)
  const delegated=!!leader?.enabled&&!veto(leader,'team_dispatch',{})
  const warnings=[]
  if(layers.session!=='inherit'&&(layers.workspace!=='inherit'||proposal?.workspace))
    warnings.push('本会话已单独设置。更改工作区默认值不会覆盖它，选「跟随上级」可恢复继承。')
  if(!delegated)warnings.push('负责人未获委派权限。请先在团队设置中检查负责人和权限。')
  if(approve)warnings.push('团队审批已开启。即使选择自动推进，分工与交付仍要经过审批。')
  if(!tester)warnings.push('尚无可独立验收的测试成员，自动回归需要先启用测试角色。')
  if(!qa.allowCreate||!qa.allowDelete)warnings.push('新增或清理权限已关闭，浏览器验收仅做只读检查。')
  if(qa.mode==='paired'&&(!qa.allowScreenshots||!qa.allowReports))
    warnings.push('配对 Chrome 需要报告和截图权限。请切换隔离浏览器，或核对验收授权。')
  const version=fingerprint([r.session,r.bindingId,homeKey(r),r.team,policy.version,lean,qa.version,delegated,tester])
  return {...layers,source,effective:layers[source],version,warnings,approval:approve,delegated,lean,tester,
    review:snap.reviewEnabled,qa:{mode:qa.mode,reviewCases:qa.reviewCases,reviewDocuments:qa.reviewDocuments,
      autoPlan:qa.autoPlan,autoRepair:qa.autoRepair,maxRetests:qa.maxRetests,readOnly:!qa.allowCreate||!qa.allowDelete}}
}

export async function teamSettings(room,p){
  const sid=field(p.session,128),binding=field(p.bindingId,128),team=field(p.team,50)
  const checked=await room.workspace.checkSource(sid)
  need(checked?.kind==='team'&&checked.workspaceId&&checked.workspaceId===p.workspaceId&&checked.session===sid&&
    checked.team===team&&checked.bindingId===binding,stale)
  const {session}=await room.sessions.check(sid,team)
  const {db,group}=room
  const checkedRoute=()=>{
    const r=group.current(sid,binding)
    need(r.team===team&&r.workspaceId===p.workspaceId&&r.workspace&&homeKey(r)===homeKey(checked)&&
      room.sessions.current(room.sessions.binding(sid),session),stale)
    return r
  }
  if(p.op==='status')return describe(room,checkedRoute(),db.snapshot(team))
  need(['preview','save'].includes(p.op)&&['session','workspace'].includes(p.scope)&&
    typeof p.preset==='string'&&(p.preset==='inherit'||Object.hasOwn(presets,p.preset)),'请选择有效的配置范围和预设')
  need(p.op!=='save'||p.confirmed===true,'请先确认应用范围')
  return db.tx(()=>{
    const r=checkedRoute(),snap=db.snapshot(team)
    const before=describe(room,r,snap)
    need(before.version===p.version,stale)
    if(p.op==='preview')return describe(room,r,snap,{[p.scope]:p.preset})
    if(before[p.scope]===p.preset)return before
    if(p.scope==='session'){
      const wf=group.workflow
      wf.setPolicy(sid,binding,snap,{...presets[p.preset]||{mode:'inherit'},version:wf.policy(sid,binding,snap).version})
    }else{
      db.sql('INSERT INTO workspace_dispatch_options VALUES(?,?,?,1) ON CONFLICT(home,team) DO UPDATE SET '+
        'preset=excluded.preset,revision=revision+1',homeKey(r),team,p.preset)
      audit(db,'','用户','修改工作区委派设置',homeKey(r)+' '+team+' '+p.preset)
    }
    return describe(room,r,snap)
  })
}
