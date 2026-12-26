import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {scopeFor,leaderDesign} from './acceptance-scope.js'
import {collect} from './browser-inputs.js'
import {discoverProject} from './acceptance-discovery.js'
import {loopback,siteReady,startServices,stopServices} from './acceptance-services.js'
import {need,field,route,Notice} from './store.js'
import {gate} from './policy.js'
import {directory,repository,REMOTE,homepage} from './browser-locations.js'
import {supported,limit} from './document-text.js'
import {resourcesFor} from './workspace-resources.js'
import {fingerprint} from './workspace-knowledge.js'
import {settingsFor,permissionsOf} from './acceptance-settings.js'
import {trackQa,dispatchQa,dismissQa,completeQa} from './acceptance-progress.js'
import {cancelRetest,offerRetest,verifyRetest,claimRetest} from './acceptance-retest.js'
import {casesMarkdown,designMarkdown} from './browser-design.js'

export const handbook=(()=>{
  try{return readFileSync(new URL('./TEST_ENGINEER.md',import.meta.url),'utf8').trim()}
  catch{return ''}
})()
const pending=r=>JSON.stringify([r.session,r.bindingId])
const instructions={
  execute:'请按《测试工程师验收手册》执行当前主会话已确认的验收。先核对授权和用例，实际运行后分别汇报接口、页面、人工项、失败证据和清理结果。',
  prepare:'请按《测试工程师验收手册》核对本次项目资料、接口和页面的测试范围。系统正在准备用例，只做准备，在主会话等待我确认，不要执行。',
}
export function draftFor(browser,r){
  const job=browser.generations.jobs.get(pending(r))
  if(job?.launch?.team===r.team)return job
}
export function proposalFor(browser,r){
  const key=pending(r),v=browser.proposals?.get(key)
  if(v&&v.expires<Date.now()){v.controller?.abort();browser.proposals.delete(key);return}
  if(v?.quick&&v.quick.expires<=Date.now())cancelRetest(v)
  if(v?.team===r.team)return v
}
function checks(browser,r,state,models,explicit, intent){
  const {room}=browser,snap=room.db.snapshot(r.team)
  const options=settingsFor(room,r),casesOnly=intent==='cases'
  const resources=resourcesFor(room,r),all=snap.agents.filter(a=>a.enabled&&a.acceptance&&a.policy!=='none'&&(!explicit||a.id===explicit))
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
  add('测试成员',!!a,a?'@'+a.name:'请在「我的团队 → 编辑 → 内置角色」启用测试智能体，或为已有测试工程师开启验收权限')
  add('验收手册',!!handbook,handbook?'已载入':'请修复插件安装，缺少 TEST_ENGINEER.md')
  add('模型与预算',!!a&&!issue,issue||a?.model||'等待测试成员')
  const bridge=globalThis[Symbol.for('dsh.browser.acceptance.v1')]
  const plugin=typeof bridge?.run==='function'&&typeof bridge.ready==='function'
  add('浏览器助手',plugin,plugin?'插件已运行':'请在 DSH 启用支持验收的浏览器助手',!casesOnly)
  const previous=!!a&&state.hasPlan&&state.config.tester===a.id
  const mode=options.mode
  const paired=mode==='paired'
  if(paired&&(!options.allowScreenshots||!options.allowReports))
    add('截图权限',false,'当前配对助手需要截图及报告文件权限。可改用隔离浏览器进行无截图验收。',!casesOnly)
  add('执行浏览器',state.available[mode],paired?state.available.paired?'已配对并授权本团队':'请连接扩展并授权本团队':
    state.available.isolated?'隔离 Chrome / Edge':'请安装 Chrome 或 Edge，或配对浏览器',!casesOnly)
  let local=false
  try{local=!!directory(repository(room,r,state.repo))}catch{}
  const current=state.repo===state.approvedRepo
  const envs=resources.environments
  const env=state.homeUrl?envs.find(e=>e.url===state.homeUrl):envs.find(e=>e.id==='test')||envs.find(e=>e.id==='local')||envs[0]
  const url=state.homeUrl||env?.url||''
  // Replaying an old suite never silently repeats a developer rework grant.
  const previousGrants=permissionsOf(state.config.permissions)
  const grantsChanged=Object.entries(previousGrants).some(([key,allowed])=>options[key]!==allowed)
  const approved=!casesOnly&&previous&&current&&state.config.mode===mode&&state.config.url===url&&!state.needsReview&&!state.legacy&&!state.paused&&
    !grantsChanged&&!state.config.repairRun&&(state.config.autoLearn!==false)===options.autoLearn
  add('代码仓库',local,local?state.repos.find(x=>x.id===state.repo)?.name||'当前工作区':state.repo===REMOTE?'仅有 Git 地址，请先同步代码':'项目目录不可读，请核对仓库绑定',false)
  add('项目资料',!!(resources.include.length||resources.repos.length),
    resources.include.length+' 份指定资料 · '+resources.repos.filter(x=>x.role==='test').length+' 个用例仓 · '+(state.learned||0)+' 个已学控件',false)
  add('目标环境',!!url,url||'启动时将从项目识别首页与服务',false)
  add('用例授权',approved,approved?'已确认 · '+(state.config.profile.access==='read'?'只读':'仅本轮数据'):
    state.foreign?'其他会话授权不可复用':state.paused?'上轮已暂停，重新核对用例':'先准备，在主会话预览确认',false)
  add('数据清理',!state.barrier,state.barrier?'清理结果待核实 · '+state.barrier.tag:'没有未确认的清理记录',!casesOnly)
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
  const config={tester:a?.id,url,mode,auto:false,autoLearn:options.autoLearn,maxRetests:options.maxRetests,requirement:sameProject?state.config.requirement:'',
    profile:{...sameProject&&state.config.profile,access:!options.allowCreate||!options.allowDelete?'read':
      !previousGrants.allowCreate||!previousGrants.allowDelete?'owned':state.config.profile.access,environment:env?.id||state.config.profile.environment},
    ids:sameProject?state.config.ids:{}}
  const revision=fingerprint([r.team,r.session,r.bindingId,r.bindingRevision,target,state.repo,state.locationVersion,
    state.version,resources.version,mode,url,action,options.version,intent||'run'])
  return {items,target,config,action,revision,local,settings:options,ready:!items.some(x=>x.level==='block')}
}

// Only offer completed, reworkable assignments from this session. Never guess
// which developer can change code from the most recent answer or model text.
function repairChoices(room,r,tester){
  const snap=room.db.snapshot(r.team),control=room.group.control
  const runs=room.db.all(`SELECT s.run,t.title FROM team_session_runs s JOIN threads t ON t.id=s.thread AND t.run=s.run
    WHERE s.session=? AND s.team=? AND t.status='done' ORDER BY t.updated DESC LIMIT 80`,r.session,r.team)
  const list=[]
  for(const {run,title} of runs){
    const row=control.row(r.session,run)
    const dev=snap.agents.find(a=>a.enabled&&a.id===row?.member&&a.id!==tester&&a.id!==snap.leader)
    if(dev&&control.receipt(row,snap).actions.includes('rework')){
      list.push({run,name:dev.name,anchor:row.anchor,title:String(title||run).slice(0,96)})
    }
  }
  return list
}

// Document-only requests must not replace an existing execution grant. Keep
// the two rendered files separate from runnable plans and browser traces.
function publishCases(room,r,job){
  const scope=JSON.stringify([r.workspaceId,r.workspace,r.team])
  const entry={id:job.id,started:new Date().toISOString(),tester:job.launch.config.tester,
    version:job.plan.hash,documentOnly:true,status:'用例已交付',name:job.launch.name,
    count:job.plan.design.cases.length+(job.plan.design.manual?.length||0)}
  room.db.tx(()=>{
    room.db.sql('INSERT INTO qa_documents VALUES(?,?,?,?,?,?)',job.id,scope,r.session,r.bindingId,casesMarkdown(job.plan),designMarkdown(job.plan))
    room.db.sql('INSERT INTO qa_deliveries VALUES(?,?,?,?,?,?)',job.id,scope,r.session,r.bindingId,Date.now(),JSON.stringify(entry))
  })
}

// Only the local owner endpoint can send a task, start generation or accept a
// proposal. No tool argument can supply a URL, member, approval or file path.
export async function launchAction(browser,r,p,asking,quick){
  const {room}=browser,key=pending(r)
  const who={session:r.session,bindingId:r.bindingId,team:r.team}
  const current=()=>room.group.current(r.session,r.bindingId)
  const status=()=>browser.handle({...who,op:'status'})
  const post=(target,action,id)=>room.sessionPost(r.session,{...who,target:target.id,targetName:target.name,
    requestId:'qa-launch-'+id,text:instructions[action]})
  const proposal=proposalFor(browser,r)
  const draft=draftFor(browser,r)
  const explicit=asking?.id||draft?.launch.config.tester||proposal?.tester
  const mention=asking?.mention||proposal?.mention
  const intent=draft?.launch.intent||mention?.intent||'run'
  const casesOnly=intent==='cases'
  const inspect=(live,st,models)=>checks(browser,live,st,models,explicit,intent)
  if(p.op==='stopServices'){
    need(!browser.launching.has(key)&&browser.services.get(key)?.team===r.team&&!(await status()).running,'请先停止验收或等待启动完成')
    stopServices(browser,key)
    return {stopped:true}
  }
  if(['discovery','dismissProject','designState'].includes(p.op)){
    need(proposal&&proposal.id===p.id,'确认卡已过期，请重新启动检查')
    if(p.op==='designState')return proposal.design||{}
    if(p.op==='dismissProject'){
      need(!browser.launching.has(key),'正在处理，请稍候')
      proposal.controller?.abort()
      browser.proposals.delete(key)
      return {dismissed:true}
    }
    const {sites,summary,services,options,ask,warnings,repo,repos,name,prior,requirement}=proposal
    return {sites,summary,ask,warnings,repo,repos,name,prior,requirement,intent,settings:proposal.settings,quickReason:proposal.quickReason,
      repairChoices:proposal.repairChoices,mode:proposal.mode,access:proposal.access,questions:proposal.questions||[],recommended:proposal.recommended,design:proposal.design,
      services:services.map(({id,url,cwd,command,args,source,reason})=>({id,url,cwd,command,source,reason,
        canStart:!casesOnly&&proposal.settings.allowServices&&!!(args.length&&url)})),
      options:options.map(({id,group,name,ordinal,test,pinned,suggested,question})=>({id,group,name,ordinal,test,pinned,suggested,question}))}
  }
  if(p.op==='dismissDraft'){
    need(draft&&draft.id===p.id&&!browser.launching.has(key),'草案已变化，请刷新')
    dismissQa(browser,r,p.id)
    stopServices(browser,key)
    return browser.generations.handle(r,{op:'cancelGeneration',id:p.id})
  }
  const models=await room.runtime.catalog().catch(()=>[])
  let state=await status()
  let {items,target,config,action,revision,ready,local,settings}=inspect(current(),state,models)
  if(p.op==='readiness')return {items,target,action,revision,settings,ready:ready&&!proposal,choosing:!!proposal,
    services:browser.services.get(key)?.commands,progress:state.progress,history:state.history,
    running:state.running,version:state.version,barrier:state.barrier,foreign:state.foreign}
  need(!browser.launching.has(key),'正在启动，请勿重复提交')
  browser.launching.add(key)
  let started=false
  try{
    const dispatch=async(id,options)=>{
      let task
      try{task=await post(target,'execute',id)}
      catch(e){
        dispatchQa(browser,r,id,null,{...options,error:'委派失败，未启动'})
        throw e
      }
      dispatchQa(browser,r,id,task.run,options)
      return task
    }
    if(['acceptDraft','finishCases','reviseDraft','restoreDraft'].includes(p.op)){
      const job=draftFor(browser,r),saved=job?.launch
      need(job&&job.id===p.id&&job.plan&&job.plan.hash===p.hash,'草案已变化，请先预览本次生成的用例')
      need(!job.revising,'正在按意见修订，完成后请重新确认')
      const finish=p.op==='finishCases'
      need(p.op!=='acceptDraft'&&!finish||p.confirmed===true,'请先预览本次生成的用例')
      need(revision===saved.revision&&target?.id===saved.config.tester&&items.every(i=>i.level!=='block'||i.name==='任务冲突'),
        '项目、测试成员或运行条件发生变化，请取消本次草案，重新检查')
      if(finish){
        need(casesOnly,'请从仅生成用例的任务交付')
        publishCases(room,r,job)
        completeQa(browser,r,job.id)
        browser.generations.handle(r,{op:'cancelGeneration',id:job.id})
        return {action:'delivered',id:job.id}
      }
      if(p.op!=='acceptDraft'){
        need(!saved.autoExecute&&!asking,'自动执行期间不能修订用例')
        const result=browser.generations.revise(r,job,p)
        trackQa(browser,r,job)
        return result
      }
      need(!casesOnly,'仅生成用例的任务没有执行授权')
      await browser.handle({...who,op:'save',id:p.id,hash:p.hash,config:saved.config,confirmed:true,
        version:state.version,locationVersion:state.locationVersion,settingsVersion:settings.version})
      current()
      if(browser.generations.jobs.get(key)===job)browser.generations.handle(r,{op:'cancelGeneration',id:p.id})
      const task=await dispatch(p.id,saved.progress)
      return {run:task.run,name:target.name,action:'execute'}
    }
    const choosing=['chooseProject','designDraft','materialText'].includes(p.op),refreshing=p.op==='refreshProject'
    if((choosing||refreshing)&&!ready)need(false,items.find(i=>i.level==='block')?.detail||'请重新检查项目')
    // If only the execution prerequisites are missing, still let the owner
    // inspect the project. No selection or dispatch can bypass readiness.
    const reviewOnly=asking?.quick&&!ready&&!items.some(i=>i.name==='任务冲突'&&i.level==='block')
    if(asking){
      asking.check()
      need((ready||reviewOnly)&&target?.id===asking.id,items.find(i=>i.level==='block')?.detail||'请检查所选测试成员及验收权限')
    }
    need((ready||reviewOnly)&&(choosing||refreshing?proposal&&proposal.id===p.id&&(refreshing||proposal.revision===revision):!proposal&&(asking||revision===p.revision)),
      '启动条件已变化，请重新检查')
    if(proposal?.quick)cancelRetest(proposal,'已进入手动确认，请核对本次选择。')
    const request=proposal?.id||randomUUID()
    const verify=async()=>{
      const latest=await status()
      const live=inspect(current(),latest,models)
      need((live.ready||reviewOnly)&&live.revision===revision&&!browser.closed,'项目或成员状态已变化，请重新检查')
    }
    const resources=resourcesFor(room,r)
    if(!choosing){
      // A saved homepage and an old authorization are suggestions, never an
      // answer to what the owner wants to test on this new manual request.
      const anchor=asking?.anchor||proposal?.anchor
      let discovery,unavailable
      if(local)try{
        discovery=await discoverProject(room,r,state,{refresh:refreshing,anchor,requirement:mention?.requirement})
      }catch(e){
        if(!asking?.quick)throw e
        unavailable=e instanceof Notice?e.message:'无法核实项目资料，请核对仓库和资料后重新识别。'
      }
      discovery??={sites:config.url?[{url:config.url,reason:'工作区首页'}]:[],questions:[],services:[],options:[],
        warnings:[unavailable||'请先绑定可读取的本地代码仓库。']}
      let prior
      if(local&&!unavailable&&action==='execute'){
        const {plan}=await browser.handle({...who,op:'approved'})
        const last=state.history[0]
        const retry=last?.resumable&&last.hash===plan.hash?{id:last.id,roots:last.retryRoots}:null
        prior={hash:plan.hash,retry,url:config.url,requirement:config.requirement,count:plan.design.cases.length,
          access:config.profile.access,mode:config.mode,materials:plan.ai.meta.map(({kind,name,source})=>({kind,name,source}))}
      }
      await verify()
      asking?.check()
      const id=randomUUID()
      for(const [k,v] of browser.proposals)if(v.expires<Date.now()){v.controller?.abort();browser.proposals.delete(k)}
      proposal?.controller?.abort()
      const next={...discovery,id,revision,team:r.team,expires:Date.now()+1800000,name:target.name,
        repo:local?state.repos.find(x=>x.id===state.repo):null,repos:resources.repos.map(({name,role})=>({name,role})),
        tester:target.id,settings,anchor,mention,repairChoices:settings.autoRepair&&!casesOnly?repairChoices(room,r,target.id):[],
        requested:!!asking&&!mention,prior,mode:config.mode,access:config.profile.access,requirement:mention?.requirement||''}
      const qaQuick=asking?.quick&&offerRetest(browser,r,next,state,unavailable||items.find(i=>i.level==='block')?.detail)
      browser.proposals.set(key,next)
      return {action:'choose',name:target.name,id,...qaQuick&&{qaQuick}}
    }
    need(p.confirmed===true&&local,'请先确认本次项目与代码仓库')
    let inputs,files
    need(!proposal.design?.busy,'正在生成设计文档，请稍候')
    const autoExecute=!casesOnly&&p.reviewCases===false
    if(autoExecute)need(p.authorizeExecution===true&&!state.foreign,'请明确授权本轮自动执行，跨会话更换授权须人工审核用例')
    if(p.reuse===true){
      if(quick)await verifyRetest(browser,r,quick,p.hash)
      need(!casesOnly&&action==='execute'&&proposal.prior?.hash===p.hash&&p.hash&&await siteReady(config.url),'原用例或服务已变化，请重新核对项目')
      files=proposal.prior.materials
      await verify()
      if(p.retryId){
        const prior=proposal.prior.retry,last=(await status()).history[0]
        need(prior&&last?.resumable&&last.hash===p.hash&&p.retryId===prior.id&&last.id===prior.id&&
          fingerprint(last.retryRoots)===fingerprint(prior.roots),'可复测的模块已变化，请重新核对')
        current()
        room.db.sql('INSERT OR REPLACE INTO qa_retests VALUES(?,?,?,?,?)',r.session,r.bindingId,
          JSON.stringify(['user','qa-launch-'+request]),state.version,last.id)
      }
    }else{
      const url=homepage(p.url||'',casesOnly)
      if(p.repairRun){
        need(!casesOnly&&settings.autoRepair&&proposal.repairChoices.some(x=>x.run===p.repairRun)&&
          repairChoices(room,r,target.id).some(x=>x.run===p.repairRun),'原开发分工已变化，请重新核对')
        config.repairRun=p.repairRun
      }
      const chosen=p.services??[],ids=p.materials??[],tests=p.testIds,uploads=p.uploads??[]
      need(Array.isArray(chosen)&&Array.isArray(ids)&&new Set(chosen).size===chosen.length&&new Set(ids).size===ids.length,'请核对服务和资料选择')
      const wanted=new Set(ids)
      const selected=proposal.options.filter(x=>wanted.has(x.id))
      need(selected.length===ids.length,'项目资料已变化，请重新识别')
      need(tests===undefined||Array.isArray(tests)&&tests.every(id=>wanted.has(id)),'请核对原用例选择')
      need(Array.isArray(uploads)&&uploads.length<=24,'每类最多上传 12 份资料')
      const testIds=tests&&new Set(tests)
      inputs={design:[],tests:[],selection:selected.map(({id,kind,version,repo,test})=>
        ({id,kind,version,repo,test:testIds?testIds.has(id):!!test}))}
      for(const doc of uploads){
        need(doc&&['design','tests'].includes(doc.kind)&&inputs[doc.kind].length<12,'每类最多上传 12 份资料')
        const name=field(doc.name,160)
        need(!/[\\/\x00-\x1f]/.test(name)&&supported.test(name)&&typeof doc.data==='string'&&doc.data&&
          Buffer.byteLength(doc.data,'base64')<=limit,'请上传支持的非空文档，单份不超过 2 MB')
        inputs[doc.kind].push({name,data:doc.data})
      }
      inputs.topics=await scopeFor(room,r,proposal,p.questions||[])
      const requirement=field(p.requirement||inputs.topics.map(q=>q.title).join('；').slice(0,1200),1200,true)
      const gather=signal=>collect(room,r,{...inputs,url,repo:state.repo},requirement,{},()=>{},signal)
      if(p.op==='materialText'){
        need(ids.length===1&&!uploads.length,'请先选择一份资料')
        const {refs}=await gather(new AbortController().signal)
        need(refs.length===1&&!refs[0].partial,'该文档较长，请编辑原件后上传修订版')
        await verify()
        return {text:refs[0].text}
      }
      if(p.op==='designDraft'){
        need(inputs.topics.length||requirement||!proposal.questions?.length,'请指定关联问题或填写本次验收范围')
        const ctrl=proposal.controller=new AbortController()
        proposal.design={busy:true}
        const writeDraft=async()=>{
          const source=await gather(ctrl.signal)
          const text=await leaderDesign(room,r,source,requirement,inputs.topics,ctrl.signal)
          await verify()
          await scopeFor(room,r,proposal,p.questions||[])
          proposal.design={text}
        }
        writeDraft().catch(e=>{proposal.design={error:e.message||'生成设计文档失败，请重试'}})
        return {busy:true}
      }
      inputs.brief=field(p.brief||'',100000,true)
      // Build both the visible receipt and the model inputs from the same
      // validated selection. Do not trust client-supplied repository labels.
      files=selected.map(({name,group,ordinal},i)=>({
        name,source:ordinal?group+' · 第 '+ordinal+' 版':group,kind:inputs.selection[i].test?'tests':'design'
      }))
      for(const kind of ['design','tests'])for(const {name} of inputs[kind])files.push({name,source:'上传',kind})
      if(inputs.brief)files.push({name:'本轮设计.md',source:'本次确认',kind:'design'})
      inputs.writeDesign=p.reviewDocuments===false&&!inputs.brief&&(p.requestDesign===true||
        !inputs.design.length&&!inputs.selection.some(x=>!x.test))
      if(inputs.writeDesign)need(inputs.topics.length||requirement||!proposal.questions?.length,'请选择要整理的问题，或填写本次验收范围')
      if(casesOnly)need(!chosen.length,'生成用例不会启动项目服务')
      else if(chosen.length){
        need(settings.allowServices,'本工作区未允许启动项目服务，请手动启动后再验收')
        need(p.trusted===true,'请确认信任仓库并允许启动所选服务')
        const fresh=await discoverProject(room,r,state,{refresh:true})
        const services=fresh.services.filter(s=>chosen.includes(s.id))
        need(services.length===chosen.length&&proposal.digest===fresh.digest&&services.every(s=>proposal.services.some(t=>s.id===t.id)),'服务入口或代码已变化，请取消后重新识别')
        await verify()
        await startServices(browser,r,services,url,()=>{
          const live=current()
          need(proposalFor(browser,r)===proposal&&inspect(live,state,models).revision===revision,'成员或资料发生变化，请重新确认项目')
        })
        started=true
      }else need(await siteReady(url),'本机首页未就绪，请核对地址、勾选可启动的服务或手动启动后重试')
      await verify()
      const environment=resources.environments.find(x=>x.url===url)?.id||(url&&loopback(url)?'local':'test')
      const same=url===config.url
      config={...config,url,requirement,ids:same?config.ids:{},profile:{...same&&config.profile,access:config.profile.access,environment}}
      action='prepare'
    }
    need(proposalFor(browser,r)===proposal,'本次资料确认已过期，请重新启动')
    const liveRoute=current()
    if(quick)claimRetest(browser,liveRoute,quick,request)
    browser.proposals.delete(key)
    const progress={plan:settings.autoPlan,casesOnly,anchor:proposal.anchor,name:target.name,tester:target.id,requirement:config.requirement}
    if(mention)progress.submission={repo:proposal.repo?.name,files,automaticDesign:!!inputs?.writeDesign}
    if(p.reuse&&p.retryId)progress.requirement='复测未通过模块 · '+proposal.prior.retry.roots.join('、')
    // An explicit mention already has a chat message. The selected member's
    // model generates the suite, so never enqueue another preparation turn.
    const task=action==='prepare'&&(mention||autoExecute)?{}:await (action==='execute'?dispatch(request,progress):post(target,action,request)).catch(e=>{
      if(!browser.closed&&!browser.proposals.has(key))browser.proposals.set(key,proposal)
      throw e
    })
    if(action==='prepare'){
      current()
      const live=await status()
      need(inspect(current(),live,models).revision===revision,'资料已变化，请重新核对范围')
      const source={repo:state.repo,url:config.url,tester:target.id,requirement:config.requirement,...inputs}
      const result=await browser.handle({...who,op:'generate',...source})
      const job=browser.generations.jobs.get(key)
      need(job?.id===result.id,'生成任务已变化')
      // Only the owner review can reuse these inputs. Never accept replacement
      // uploads, URLs or configuration from a feedback request.
      job.source={...source,topics:source.topics?.map(({title})=>({title}))}
      const deliverOnly=casesOnly&&p.reviewCases===false
      job.launch={team:r.team,revision,config,intent,progress,autoExecute:autoExecute||deliverOnly,name:target.name,run:task.run,replace:state.foreign&&!casesOnly,
        materials:files.map(x=>x.name)}
      trackQa(browser,r,job,progress)
      if(autoExecute||deliverOnly){
        job.dispatched=job.done.then(async()=>{
          if(!job.plan||browser.closed||draftFor(browser,r)!==job)return
          try{
            need(!job.plan.limited&&!job.plan.design.drafts&&(deliverOnly||job.plan.design.cases.length),
              '用例需要人工核对，本次未自动执行')
            await scopeFor(room,r,proposal,p.questions||[])
            await launchAction(browser,r,{op:deliverOnly?'finishCases':'acceptDraft',id:job.id,hash:job.plan.hash,confirmed:true})
          }catch(e){
            job.launch.autoExecute=false
            job.launch.autoError=e.message||'无法自动执行，请核对用例'
          }
        })
      }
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
