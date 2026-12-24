import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {discoverProject} from './acceptance-discovery.js'
import {loopback,siteReady,startServices,stopServices} from './acceptance-services.js'
import {need,field,route} from './store.js'
import {gate} from './policy.js'
import {directory,repository,REMOTE,homepage} from './browser-locations.js'
import {resourcesFor,workspaceResources} from './workspace-resources.js'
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
export function proposalFor(browser,r){
  const key=pending(r),v=browser.proposals?.get(key)
  if(v&&v.expires<Date.now()){browser.proposals.delete(key);return}
  if(v?.team===r.team)return v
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
  const env=state.homeUrl?envs.find(e=>e.url===state.homeUrl):envs.find(e=>e.id==='test')||envs.find(e=>e.id==='local')||envs[0]
  const url=state.homeUrl||env?.url||''
  const approved=previous&&current&&state.config.url===url&&!state.needsReview&&!state.legacy&&!state.paused
  add('代码仓库',local,local?state.repos.find(x=>x.id===state.repo)?.name||'当前工作区':state.repo===REMOTE?'仅有 Git 地址，请先同步代码':'项目目录不可读，请核对仓库绑定',false)
  add('项目资料',!!(resources.include.length||resources.repos.length),
    resources.include.length+' 份指定资料 · '+resources.repos.filter(x=>x.role==='test').length+' 个用例仓 · '+(state.learned||0)+' 个已学控件',false)
  add('目标环境',!!url,url||'启动时将从项目识别首页与服务',false)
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
  return {items,target,config,action,revision,local,ready:!items.some(x=>x.level==='block')}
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
  const proposal=proposalFor(browser,r)
  if(p.op==='stopServices'){
    need(!browser.launching.has(key)&&browser.services.get(key)?.team===r.team&&!(await status()).running,'请先停止验收或等待启动完成')
    stopServices(browser,key)
    return {stopped:true}
  }
  if(p.op==='discovery'||p.op==='dismissProject'){
    need(proposal&&proposal.id===p.id,'确认卡已过期，请重新启动检查')
    if(p.op==='dismissProject'){
      need(!browser.launching.has(key),'正在处理，请稍候')
      browser.proposals.delete(key)
      return {dismissed:true}
    }
    const {sites,summary,services,options,ask}=proposal
    return {sites,summary,ask,services:services.map(({id,url,cwd,command,args,source,reason})=>({id,url,cwd,command,source,reason,canStart:!!(args.length&&url)})),
      options:options.map(({id,group,name,ordinal})=>({id,group,name,ordinal}))}
  }
  if(p.op==='dismissDraft'){
    const draft=draftFor(browser,r)
    need(draft&&draft.id===p.id&&!browser.launching.has(key),'草案已变化，请刷新')
    stopServices(browser,key)
    return browser.generations.handle(r,{op:'cancelGeneration',id:p.id})
  }
  const models=await room.runtime.catalog().catch(()=>[])
  let state=await status()
  let {items,target,config,action,revision,ready,local}=checks(browser,current(),state,models)
  if(p.op==='readiness')return {items,target,action,revision,ready:ready&&!proposal,choosing:!!proposal,
    services:browser.services.get(key)?.commands,progress:state.progress,history:state.history,
    running:state.running,version:state.version,barrier:state.barrier,foreign:state.foreign}
  need(!browser.launching.has(key),'正在启动，请勿重复提交')
  browser.launching.add(key)
  let started=false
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
    const choosing=p.op==='chooseProject'
    if(choosing&&!ready)need(false,items.find(i=>i.level==='block')?.detail||'请重新检查项目')
    need(ready&&(choosing?proposal&&proposal.id===p.id&&proposal.revision===revision:!proposal&&revision===p.revision),'启动条件已变化，请重新检查')
    const request=choosing?proposal.id:field(p.requestId,90)
    const verify=async()=>{
      const latest=await status()
      const live=checks(browser,current(),latest,models)
      need(live.ready&&live.revision===revision&&!browser.closed,'项目或成员状态已变化，请重新检查')
    }
    let focusFiles
    if(local){
      const resources=resourcesFor(room,r)
      if(choosing){
        need(p.confirmed===true,'请先确认本次项目')
        const url=homepage(p.url)
        const chosen=p.services??[],ids=p.materials??[]
        need(Array.isArray(chosen)&&Array.isArray(ids)&&new Set(chosen).size===chosen.length&&new Set(ids).size===ids.length,'请核对服务和资料选择')
        const selected=proposal.options.filter(x=>ids.includes(x.id))
        need(selected.length===ids.length,'项目资料已变化，请重新识别')
        const requirement=field(p.requirement||'',1200,true)
        if(chosen.length){
          need(p.trusted===true,'请确认信任仓库并允许启动所选服务')
          const fresh=await discoverProject(room,r,state,{refresh:true})
          const services=fresh.services.filter(s=>chosen.includes(s.id))
          need(services.length===chosen.length&&proposal.digest===fresh.digest&&services.every(s=>proposal.services.some(t=>s.id===t.id)),'服务入口或代码已变化，请取消后重新识别')
          await verify()
          await startServices(browser,r,services,url,()=>{
            const live=current()
            need(proposalFor(browser,r)===proposal&&checks(browser,live,state,models).revision===revision,'成员或资料发生变化，请重新确认项目')
          })
          started=true
        }else need(await siteReady(url),'本机首页未就绪，请核对地址、勾选可启动的服务或手动启动后重试')
        await verify()
        if(selected.length){
          const saved=await workspaceResources(room,{...who,op:'save',...resources,locationVersion:state.locationVersion,
            confirmed:true,include:[...resources.include,...selected]})
          const live=await status()
          const now=checks(browser,current(),live,models)
          need(now.ready&&now.target.id===target.id&&now.target.revision===target.revision&&live.repo===state.repo&&
            live.locationVersion===state.locationVersion&&live.version===state.version&&resourcesFor(room,r).version===saved.version,'项目已变化，请重新检查')
          state=live;revision=now.revision
        }
        const environment=resources.environments.find(x=>x.url===url)?.id||(loopback(url)?'local':'test')
        const same=url===config.url
        config={...config,url,requirement,ids:same?config.ids:{},profile:{...same&&config.profile,access:config.profile.access,environment}}
        action='prepare'
        focusFiles=proposal.rank
        browser.proposals.delete(key)
      }else{
        const ambiguous=state.homeUrl
          ?resources.environments.length>0&&!resources.environments.some(e=>e.url===state.homeUrl)&&action!=='execute'
          :resources.environments.length>1
        const offline=!ambiguous&&config.url&&loopback(config.url)&&!await siteReady(config.url)
        if(offline||action!=='execute'){
          const discovery=await discoverProject(room,r,state)
          await verify()
          if(!config.url||offline||ambiguous||discovery.options.length){
            const id=randomUUID()
            for(const [k,v] of browser.proposals)if(v.expires<Date.now())browser.proposals.delete(k)
            browser.proposals.set(key,{...discovery,id,revision,team:r.team,expires:Date.now()+1800000})
            if(discovery.sites.length||action!=='inspect')return {action:'choose',name:target.name,id}
          }
          focusFiles=discovery.rank
        }else await verify()
      }
    }
    current()
    const task=await post(target,action,request)
    if(action==='prepare'){
      current()
      const live=await status()
      need(checks(browser,current(),live,models).revision===revision,'资料已变化，已通知成员核对范围，请重新启动')
      const result=await browser.handle({...who,op:'generate',repo:state.repo,url:config.url,tester:target.id,
        requirement:config.requirement,autoMaterials:true,focusFiles})
      const job=browser.generations.jobs.get(key)
      need(job?.id===result.id,'生成任务已变化')
      job.launch={team:r.team,revision,config,name:target.name,run:task.run,replace:state.foreign}
      if(started){
        const lease=browser.services.get(key)
        job.done.then(()=>{if(job.state.error&&lease===browser.services.get(key))stopServices(browser,key)})
      }
    }
    return {run:task.run,name:target.name,action}
  }catch(e){
    if(started)stopServices(browser,key)
    throw e
  }finally{browser.launching.delete(key)}
}
