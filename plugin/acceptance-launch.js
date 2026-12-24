import {readFileSync} from 'node:fs'
import {need,field,route} from './store.js'
import {gate} from './policy.js'
import {directory,repository,REMOTE} from './browser-locations.js'
import {resourcesFor} from './workspace-resources.js'
import {fingerprint} from './workspace-knowledge.js'

export const handbook=(()=>{
  try{return readFileSync(new URL('./TEST_ENGINEER.md',import.meta.url),'utf8').trim()}
  catch{return ''}
})()
const pending=r=>JSON.stringify([r.session,r.bindingId])
const instructions={
  execute:'请按《测试工程师验收手册》执行当前主会话已确认的验收。先核对授权和用例，实际运行后分别汇报接口、页面、人工项、失败证据和清理结果。',
  prepare:'请按《测试工程师验收手册》核对本次项目资料、接口和页面的测试范围。系统正在准备用例，只做准备，在主会话等待我确认，不要执行。',
  inspect:'请按《测试工程师验收手册》检查项目验收条件，说明缺少的资料、建议测试范围和下一步。仅做准备，不要执行。'
}
export function draftFor(browser,r){
  const job=browser.generations.jobs.get(pending(r))
  if(job?.launch?.team===r.team)return job
}
function checks(browser,r,state,models){
  const {room}=browser,snap=room.db.snapshot(r.team)
  const resources=resourcesFor(room,r),all=snap.agents.filter(a=>a.enabled&&a.acceptance&&a.policy!=='none')
  const preferred=state.config.tester
  const capable=all.map(a=>{
    try{route(a,models);return {a,issue:gate(room.db,snap,a)}}
    catch{return {a,issue:'请检查成员模型与推理强度'}}
  }).sort((x,y)=>Number(x.a.id!==preferred)-Number(y.a.id!==preferred)||Number(x.a.id===snap.leader)-Number(y.a.id===snap.leader))
  const {a,issue}=capable.find(x=>!x.issue)||capable[0]||{}
  const items=[]
  const add=(name,ok,detail,hard=true)=>items.push({name,level:ok?'ok':hard?'block':'note',detail})
  const leader=snap.agents.some(m=>m.id===snap.leader&&m.enabled)
  add('主会话',leader,leader?'当前工作区 · '+snap.name:'请先恢复团队负责人')
  add('测试成员',!!a,a?'@'+a.name:'将测试工程师加入团队，开启验收权限')
  add('验收手册',!!handbook,handbook?'已载入':'请修复插件安装，缺少 TEST_ENGINEER.md')
  add('模型与预算',!!a&&!issue,issue||a?.model||'等待测试成员')
  const bridge=globalThis[Symbol.for('dsh.browser.acceptance.v1')]
  const plugin=typeof bridge?.run==='function'&&typeof bridge.ready==='function'
  add('浏览器助手',plugin,plugin?'插件已运行':'请在 DSH 启用支持验收的浏览器助手')
  const previous=!!a&&state.hasPlan&&state.config.tester===a.id
  const mode=previous?state.config.mode:state.available.isolated?'isolated':state.available.paired?'paired':'isolated'
  const paired=mode==='paired'
  add('执行浏览器',state.available[mode],paired?state.available.paired?'已配对并授权本团队':'请连接扩展并授权本团队':
    state.available.isolated?'隔离 Chrome / Edge':'请安装 Chrome 或 Edge，或配对浏览器')
  let local=false
  try{local=!!directory(repository(room,r,state.repo))}catch{}
  const current=state.repo===state.approvedRepo
  const envs=resources.environments
  const env=envs.find(e=>e.url===state.homeUrl)||envs.find(e=>e.id==='test')||envs.find(e=>e.id==='local')||envs[0]
  const url=env?.url||state.homeUrl
  const approved=previous&&current&&state.config.url===url&&!state.needsReview&&!state.legacy&&!state.paused
  add('代码仓库',local,local?state.repos.find(x=>x.id===state.repo)?.name||'当前工作区':state.repo===REMOTE?'仅有 Git 地址，请先同步代码':'项目目录不可读，请核对仓库绑定',false)
  add('项目资料',!!(resources.include.length||resources.repos.length),
    resources.include.length+' 份指定资料 · '+resources.repos.filter(x=>x.role==='test').length+' 个用例仓 · '+(state.learned||0)+' 个已学控件',false)
  add('目标环境',!!url,url||'未登记网址，可先请成员检查项目',false)
  add('用例授权',approved,approved?'已确认 · '+(state.config.profile.access==='read'?'只读':'仅本轮数据'):
    state.foreign?'其他会话授权不可复用':state.paused?'上轮已暂停，重新核对用例':'先准备，在主会话预览确认',false)
  add('数据清理',!state.barrier,state.barrier?'清理结果待核实 · '+state.barrier.tag:'没有未确认的清理记录')
  const job=browser.generations.jobs.get(pending(r))
  const active=room.db.get(`SELECT t.status FROM team_session_runs s JOIN threads t ON t.id=s.thread AND t.run=s.run
    WHERE s.session=? AND s.team=? AND s.request LIKE '["user","qa-launch-%' AND t.status IN ('queued','running','approval','recovering') LIMIT 1`,r.session,r.team)
  const occupied=browser.jobs.has(JSON.stringify([r.workspaceId,r.workspace,r.team]))
  const waiting=state.running||occupied&&'工作区正在验收'||active&&'测试成员正在处理上一条指令'||job?.launch&&'请先处理主会话的验收草案'||
    job&&!job.state.error&&!job.plan&&'正在生成用例'
  add('任务冲突',!waiting,waiting||'可启动')
  const action=approved&&local?'execute':local&&url?'prepare':'inspect'
  const target=a&&{id:a.id,name:a.name,revision:a.revision}
  const sameProject=current&&state.config.url===url
  const config={tester:a?.id,url,mode,auto:false,requirement:sameProject?state.config.requirement:'',
    profile:{...sameProject&&state.config.profile,access:state.config.profile.access,environment:env?.id||state.config.profile.environment},
    ids:sameProject?state.config.ids:{}}
  const revision=fingerprint([r.team,r.session,r.bindingId,r.bindingRevision,target,state.repo,state.locationVersion,
    state.version,resources.version,mode,url,action])
  return {items,target,config,action,revision,ready:!items.some(x=>x.level==='block')}
}

// Only the local owner endpoint can send a task, start generation or accept a
// proposal. No tool argument can supply a URL, member, approval or file path.
export async function launchAction(browser,r,p){
  const {room}=browser,key=pending(r)
  const who={session:r.session,bindingId:r.bindingId,team:r.team}
  const current=()=>room.group.current(r.session,r.bindingId)
  const status=()=>browser.handle({...who,op:'status'})
  const post=(target,action,id)=>room.sessionPost(r.session,{...who,target:target.id,targetName:target.name,
    requestId:'qa-launch-'+id,text:instructions[action]})
  if(p.op==='dismissDraft'){
    const draft=draftFor(browser,r)
    need(draft&&draft.id===p.id&&!browser.launching.has(key),'草案已变化，请刷新')
    return browser.generations.handle(r,{op:'cancelGeneration',id:p.id})
  }
  const models=await room.runtime.catalog().catch(()=>[])
  const state=await status()
  const {items,target,config,action,revision,ready}=checks(browser,current(),state,models)
  if(p.op==='readiness')return {items,target,action,revision,ready,progress:state.progress,history:state.history,
    running:state.running,version:state.version,barrier:state.barrier,foreign:state.foreign}
  need(!browser.launching.has(key),'正在启动，请勿重复提交')
  browser.launching.add(key)
  try{
    if(p.op==='acceptDraft'){
      const job=draftFor(browser,r),saved=job?.launch
      need(job&&job.id===p.id&&p.confirmed===true&&job.plan&&job.plan.hash===p.hash,'请先预览本次生成的用例')
      need(revision===saved.revision&&target?.id===saved.config.tester&&items.every(i=>i.level!=='block'||i.name==='任务冲突'),
        '项目、测试成员或运行条件发生变化，请取消本次草案，重新检查')
      await browser.handle({...who,op:'save',id:p.id,hash:p.hash,config:saved.config,confirmed:true,
        version:state.version,locationVersion:state.locationVersion})
      current()
      if(browser.generations.jobs.get(key)===job)browser.generations.handle(r,{op:'cancelGeneration',id:p.id})
      const task=await post(target,'execute',p.id)
      return {run:task.run,name:target.name,action:'execute'}
    }
    need(ready&&revision===p.revision,'启动条件已变化，请重新检查')
    const request=field(p.requestId,90)
    const task=await post(target,action,request)
    if(action==='prepare'){
      current()
      const live=await status()
      need(checks(browser,current(),live,models).revision===revision,'资料已变化，已通知成员核对范围，请重新启动')
      const result=await browser.handle({...who,op:'generate',repo:state.repo,url:config.url,tester:target.id,
        requirement:config.requirement,autoMaterials:true})
      const job=browser.generations.jobs.get(key)
      need(job?.id===result.id,'生成任务已变化')
      job.launch={team:r.team,revision,config,name:target.name,run:task.run,replace:state.foreign}
    }
    return {run:task.run,name:target.name,action}
  }finally{browser.launching.delete(key)}
}
