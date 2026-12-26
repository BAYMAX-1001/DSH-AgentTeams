import {randomUUID} from 'node:crypto'
import {need} from './store.js'
import {browserNotes,homeKey} from './workspace-knowledge.js'

// Defaults for the next invitation. Neither a saved preference nor a change
// to a preference grants permission to run a suite or to edit a project.
// A permission is a ceiling, not consent to run. The project, target,
// approved cases and driver still have to independently allow each operation.
export const qaPermissions={allowCreate:true,allowEdit:true,allowDelete:true,allowScreenshots:true,
  allowEvidence:true,allowReports:true,allowServices:true}
const defaults={reviewDocuments:true,reviewCases:true,autoPlan:true,autoRepair:false,maxRetests:2,autoLearn:true,mode:'isolated',...qaPermissions}
export const permissionsOf=settings=>Object.fromEntries(Object.keys(qaPermissions).map(k=>[k,settings?.[k]!==false]))
// A later opt-in must not revive a revoked approval, including a scheduled
// run. Track changes only to grants actually held by the saved configuration.
export function approvalFor(room,r,version){
  const {settings,revisions}=readSettings(room,r)
  need(version===undefined||version===settings.version,'验收权限已变化，请重新确认')
  return {permissions:permissionsOf(settings),permissionRevisions:revisions}
}
export function permitsApproval(room,r,config){
  const {settings:current,revisions}=readSettings(room,r)
  const unchanged=k=>config.permissionRevisions?.[k]===revisions[k]
  const grants=permissionsOf(config.permissions)
  if(config.mode==='paired'&&(current.mode!=='paired'||!unchanged('mode')||!grants.allowScreenshots||!grants.allowReports))return false
  return Object.keys(grants).every(k=>!grants[k]||current[k]&&unchanged(k))
}
export function limitSuite(suite,grants){
  const permissions=permissionsOf(grants)
  return suite.map(resource=>{
    const r={...resource}
    if(!permissions.allowCreate||!permissions.allowDelete){
      if(r.write&&!r.apiOnly)r.ui=true
      r.write=false;r.ops=[]
      delete r.create;delete r.edit;delete r.delete
    }else if(!permissions.allowEdit){
      r.ops=r.ops.filter(op=>op!=='edit')
      delete r.edit
    }
    return r
  })
}
export function validateQaPatch(patch){
  need(patch&&typeof patch==='object'&&!Array.isArray(patch)&&Object.keys(patch).length,'请选择要修改的验收设置')
  for(const [name,value] of Object.entries(patch)){
    need(Object.hasOwn(defaults,name),'不支持此验收设置')
    if(name==='mode')need(['isolated','paired'].includes(value),'请选择隔离浏览器或已配对的 Chrome')
    else if(name==='maxRetests')need(value===1||value===2,'自动复测次数只能选择 1 或 2')
    else need(typeof value==='boolean','验收开关取值无效')
  }
  return patch
}

function readSettings(room,r){
  const db=room?.db
  const row=r?.workspace&&db?.get?.("SELECT 1 FROM sqlite_master WHERE type='table' AND name='acceptance_settings'")&&
    db.get('SELECT version,content FROM acceptance_settings WHERE home=?',homeKey(r))
  if(!row)return {settings:{...defaults,version:''},revisions:{}}
  const {revisions={},...values}=JSON.parse(row.content)
  return {settings:{...defaults,...validateQaPatch(values),version:row.version},revisions}
}
export const settingsFor=(room,r)=>readSettings(room,r).settings

export async function acceptanceSettings(room,p){
  const checked=await room.workspace.checkSource(p.session)
  const r=room.group.current(p.session,p.bindingId)
  need(r.workspaceId&&r.workspace&&r.team===p.team&&r.bindingId===p.bindingId&&checked?.session===r.session&&
    checked.team===r.team&&checked.bindingId===r.bindingId&&homeKey(checked)===homeKey(r),'请从当前团队主会话管理验收设置')
  if(p.op==='status')return settingsFor(room,r)
  if(p.op==='notes')return {items:browserNotes(room.db,r)}
  need(p.op==='save','未知的验收设置操作')
  return room.db.tx(()=>writeQaSettings(room,r,p))
}

// Caller checks the main session and holds the workspace write transaction.
export function writeQaSettings(room,r,p){
  const patch=validateQaPatch(p.patch)
  const {settings:{version,...old},revisions}=readSettings(room,r)
  need(version===p.version,'工作区验收设置已更新，请核对后再修改')
  if(Object.keys(patch).every(k=>patch[k]===old[k]))return {...old,version}
  const next={...old,...patch},id=randomUUID()
  const changed=Object.keys(patch).filter(k=>(Object.hasOwn(qaPermissions,k)||k==='mode')&&old[k]!==next[k])
  if(changed.length){
    // Settings belong to the workspace. Its active job can belong to a
    // different team or session that shares this same workspace.
    for(const scope of room.browser?.jobs?.keys()||[]){
      const [workspaceId,workspace]=JSON.parse(scope)
      need(homeKey({workspaceId,workspace})!==homeKey(r),'请先停止当前工作区验收并核实数据清理，再更改权限')
    }
    for(const k of changed)revisions[k]=id
  }
  room.db.db.exec('CREATE TABLE IF NOT EXISTS acceptance_settings(home TEXT PRIMARY KEY,version TEXT NOT NULL,content TEXT NOT NULL)')
  room.db.sql('INSERT OR REPLACE INTO acceptance_settings VALUES(?,?,?)',homeKey(r),id,JSON.stringify({...next,revisions}))
  return {...next,version:id}
}
