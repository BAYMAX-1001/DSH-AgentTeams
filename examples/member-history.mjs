// Optional, version-locked DSH right-sidebar compatibility fix. The plugin
// never runs this file. Keep the persisted layout and the DockKit core intact.
import {readFileSync,realpathSync,writeFileSync,renameSync,lstatSync,existsSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash,randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'

export function memberHistory(layout,history){
  const {entries,cursor}=history
  if(!cursor||cursor!==entries.length)return history
  const latest=entries.at(-1)
  const member=op=>op.type==='openTab'?op.tab.kind==='subagentchat':
    (op.type==='focusTab'||op.type==='closeTab')&&layout.tabs[op.tabId]?.kind==='subagentchat'
  if(!latest.ops.some(member))return history
  const prev=entries.at(-2),a=prev?.ops[0],b=latest.ops[0]
  // DSH already undoes a chain of pure focus operations as a group.
  // Only collapse within the same pane, preserving its original inverse.
  if(prev?.ops.length===1&&latest.ops.length===1&&a.type==='focusTab'&&b.type==='focusTab'&&member(a)&&
    Object.values(layout.nodes).some(p=>p.kind==='pane'&&p.tabs.includes(a.tabId)&&p.tabs.includes(b.tabId))){
    const kept=entries.slice(-257,-2)
    kept.push({ops:latest.ops,inverse:prev.inverse})
    return {entries:kept,cursor:kept.length}
  }
  return cursor>256?{entries:entries.slice(-256),cursor:256}:history
}

const digest=data=>createHash('sha256').update(data).digest('hex')
const known='b4baf455b355797c03b7dd9a42c29d6515500f27f1541e2ad3dd97eaf401de01'
export function install(root,mode){
  assert.ok(root&&['--check','--apply','--restore'].includes(mode),'传入 --check、--apply 或 --restore 和 DSH 的 node_modules 路径')
  const dir=join(realpathSync(root),'@deepseek-ai','dsh-client-ui-sidebar-right')
  const manifest=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'))
  assert.equal(manifest.name,'@deepseek-ai/dsh-client-ui-sidebar-right')
  assert.equal(manifest.version,'0.3.0-rc.2')
  const file=join(dir,'lib','client.js'),backup=file+'.before-agentteams-1427'
  const read=f=>{
    assert.equal(realpathSync(f),f)
    const s=lstatSync(f)
    assert.ok(s.isFile()&&s.nlink===1)
    return readFileSync(f,'utf8')
  }
  const current=read(file),original=existsSync(backup)?read(backup):current
  assert.equal(digest(original),known,'宿主文件不匹配，未修改')
  const marker='history:stepped.history,minted:counter.used()'
  assert.equal(original.split(marker).length,2)
  const patched=original.replace(marker,()=> 'history:('+memberHistory.toString().replaceAll('\r\n','\n')+')(surface.layout,stepped.history),minted:counter.used()')
  assert.ok(current===original||current===patched,'检测到其他修改，未覆盖')
  const desired=mode==='--check'?current:mode==='--apply'?patched:original
  if(desired!==current){
    if(!existsSync(backup))writeFileSync(backup,original,{flag:'wx'})
    assert.equal(read(backup),original)
    const stage=file+'.'+randomUUID()+'.tmp'
    writeFileSync(stage,desired,{flag:'wx'})
    assert.equal(read(stage),desired)
    assert.equal(read(file),current)
    renameSync(stage,file)
    assert.equal(read(file),desired)
  }
  console.log(desired===patched?'Member history bounded':'Original sidebar',digest(desired))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
  install(process.argv[3],process.argv[2])
