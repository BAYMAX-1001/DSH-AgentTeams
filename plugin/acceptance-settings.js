import {randomUUID} from 'node:crypto'
import {need} from './store.js'
import {browserNotes,homeKey} from './workspace-knowledge.js'

// Defaults for the next invitation. Neither a saved preference nor a change
// to a preference grants permission to run a suite or to edit a project.
const defaults={reviewDocuments:true,reviewCases:true,autoPlan:true,autoRepair:false,maxRetests:2,autoLearn:true,mode:'isolated'}
function validated(patch){
  need(patch&&typeof patch==='object'&&!Array.isArray(patch)&&Object.keys(patch).length,'请选择要修改的验收设置')
  for(const [name,value] of Object.entries(patch)){
    need(Object.hasOwn(defaults,name),'不支持此验收设置')
    if(name==='mode')need(['isolated','paired'].includes(value),'请选择隔离浏览器或已配对的 Chrome')
    else if(name==='maxRetests')need(value===1||value===2,'自动复测次数只能选择 1 或 2')
    else need(typeof value==='boolean','验收开关取值无效')
  }
  return patch
}

export function settingsFor(room,r){
  const db=room?.db
  const row=r?.workspace&&db?.get?.("SELECT 1 FROM sqlite_master WHERE type='table' AND name='acceptance_settings'")&&
    db.get('SELECT version,content FROM acceptance_settings WHERE home=?',homeKey(r))
  if(!row)return {...defaults,version:''}
  return {...defaults,...validated(JSON.parse(row.content)),version:row.version}
}

export async function acceptanceSettings(room,p){
  const checked=await room.workspace.checkSource(p.session)
  const r=room.group.current(p.session,p.bindingId)
  need(r.workspaceId&&r.workspace&&r.team===p.team&&r.bindingId===p.bindingId&&checked?.session===r.session&&
    checked.team===r.team&&checked.bindingId===r.bindingId&&homeKey(checked)===homeKey(r),'请从当前团队主会话管理验收设置')
  if(p.op==='status')return settingsFor(room,r)
  if(p.op==='notes')return {items:browserNotes(room.db,r)}
  need(p.op==='save','未知的验收设置操作')
  const patch=validated(p.patch)
  return room.db.tx(()=>{
    const {version,...old}=settingsFor(room,r)
    need(version===p.version,'工作区验收设置已更新，请核对后再修改')
    if(Object.keys(patch).every(k=>patch[k]===old[k]))return {...old,version}
    const next={...old,...patch},id=randomUUID()
    room.db.db.exec('CREATE TABLE IF NOT EXISTS acceptance_settings(home TEXT PRIMARY KEY,version TEXT NOT NULL,content TEXT NOT NULL)')
    room.db.sql('INSERT OR REPLACE INTO acceptance_settings VALUES(?,?,?)',homeKey(r),id,JSON.stringify(next))
    return {...next,version:id}
  })
}
