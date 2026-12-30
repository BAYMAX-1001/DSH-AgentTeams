import {claimCommand,writerRoot,WriterBusy} from './group-writers.js'
import {Notice} from './notice.js'

const command=/^(?:bash|pwsh|powershell|cmd|shell|exec|run_command|apply_patch)$/i
const conflict='共享仓库中还有其他分工正在修改文件，无法安全合并命令的写入。读取请用 read，修改请先读取再用 edit 或 write，其他命令请等写入结束后再执行。'
const stale='执行命令前团队或仓库已变化，请在当前会话重新核对。'

// This recognizes a few standalone inspections, not arbitrary shell syntax.
// Paths, interpreter snippets, patches, pipelines and redirects stay opaque.
// This filter never grants a command that the host or another policy denied.
export function inspection(cmd){
  return typeof cmd==='string'&&cmd.length<=2048&&
    /^(?:pwd|Get-Location|git (?:status(?: --short)?|diff(?: --stat)?)|(?:Get-Content|Get-ChildItem|Get-Item|cat|ls|dir)(?: (?:-LiteralPath )?[\p{L}\p{N}_./:\\-]+)?)$/iu.test(cmd.trim())
}
function relevant(exec){
  return !exec.host&&!exec.parent?.host&&command.test(exec.name)&&
    (exec.name==='apply_patch'||!inspection(exec.arguments?.command))
}
function scope(link,exec){
  if(link?.scope==='ws-team'&&link.workspace?.kind==='team')return {sid:exec.agent.session.id}
  if(link?.project?.kind==='team'&&link.run)return {sid:exec.agent.session.header?.parentSession,run:link.run}
}
function binding(room,link,sid){
  const route=room.workspace.route(sid)
  return JSON.stringify([link.agent,link.root,route?.bindingId,route?.team,route?.leader,writerRoot(room,sid)])
}
function reason(error){
  if(error instanceof WriterBusy)return conflict
  return error instanceof Notice?error.message:stale
}

export function commandWrites(room,identity){
  const pending=new WeakMap()
  return {
    check(link,exec){
      if(!relevant(exec))return
      // DSH also queries this guard with just a tool name and optional
      // file path. It does not dispatch these capability checks. A real
      // execution must still present a matching claim below.
      if(!exec.token&&!exec.callId&&Object.keys(exec.arguments??{}).every(k=>k==='file_path'))return
      const owner=scope(link,exec)
      if(!owner?.sid)return
      try{
        claimCommand(room,owner.sid,owner.run,exec,true)
        pending.set(exec,{...owner,binding:binding(room,link,owner.sid)})
      }catch(e){return reason(e)}
    },
    async execute(exec,next){
      if(!relevant(exec))return next()
      const link=identity(exec.agent?.session)
      const current=scope(link,exec),prior=pending.get(exec)
      if(!current&&!prior)return next()
      if(!prior||link?.denied||!current?.sid||prior.sid!==current.sid||prior.run!==current.run||
         prior.binding!==binding(room,link,current.sid))throw new Notice(stale)
      pending.delete(exec)
      let release
      try{release=claimCommand(room,current.sid,current.run,exec,false)}
      catch(error){throw new Notice(reason(error))}
      try{return await next()}finally{release?.()}
    }
  }
}
