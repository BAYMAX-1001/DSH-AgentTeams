import {existsSync,lstatSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs'
import {isAbsolute,join,parse,relative,resolve} from 'node:path'
import {need} from './notice.js'

// Only a local host administrator chooses storage locations. No path from
// a chat, workspace, model or API argument may override them.
export function storageRoots(home){
  const state=resolve(home,'agent-teams-local')
  const file=resolve(home,'agent-teams-storage.json')
  const lock=join(state,'storage-roots.json')
  if(!existsSync(file)&&!existsSync(lock))return {state,files:state,database:state}
  const json=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
  const config=json(file)
  need(config&&typeof config==='object'&&!Array.isArray(config)&&Object.keys(config).length&&
    Object.keys(config).every(k=>k==='database'||k==='files'),'请检查 agent-teams-storage.json，仅支持 database 和 files。')
  function directory(value=state){
    need(typeof value==='string'&&isAbsolute(value)&&!/^[/\\]{2}/.test(value)&&
      resolve(value)!==parse(resolve(value)).root,'请指定本机专用目录的绝对路径。')
    const root=resolve(value)
    if(relative(root,state)==='')return state
    need(existsSync(root)&&lstatSync(root).isDirectory()&&!relative(root,realpathSync(root)),
      '指定目录不可用，请先创建本机专用目录，不要使用链接。')
    return root
  }
  const database=directory(config.database),files=directory(config.files)
  const db=join(database,'teams.sqlite')
  const chosen={database,files}
  if(existsSync(lock)){
    const saved=json(lock)
    need(saved.database===database&&saved.files===files&&existsSync(db),
      '插件数据目录已变化或数据库不可用，请恢复原配置和数据，未创建空库。')
  }else{
    if(database!==state)need(!existsSync(join(state,'teams.sqlite')),'原数据库仍在默认目录，请先停机备份并完成迁移。')
    if(files!==state)need(!['workspaces','browser-reports'].some(k=>existsSync(join(state,k))),
      '旧工作目录仍在使用，请保留原目录或先完成离线迁移。')
  }
  if(existsSync(db))need(lstatSync(db).isFile(),'数据库路径不能是链接或目录。')
  mkdirSync(state,{recursive:true})
  return {state,...chosen,pin(){
    if(!existsSync(lock))writeFileSync(lock,JSON.stringify(chosen),{flag:'wx'})
  }}
}
