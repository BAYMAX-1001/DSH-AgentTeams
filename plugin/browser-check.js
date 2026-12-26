import {randomUUID} from 'node:crypto'
import {testerAuthorized} from './acceptance-agent.js'
import {limitSuite,permissionsOf,approvalFor,permitsApproval} from './acceptance-settings.js'
import {launchAction,proposalFor} from './acceptance-launch.js'
import {redeemRetest,retestStamp} from './acceptance-retest.js'
import {runQa,qaSubmission} from './acceptance-progress.js'
import {stopServices,serviceKey} from './acceptance-services.js'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {need,field} from './store.js'
import {isolated,chromePath} from './browser-chrome.js'
import {initLocations,locations,homepage,saveLocation} from './browser-locations.js'
import {report,writePlan} from './browser-report.js'
import {contracts,designMarkdown,casesMarkdown} from './browser-design.js'

import {catalog} from './browser-inputs.js'
import {describeProject,projectAction,liveModuleRevision} from './browser-modules.js'
import {Generation,preview,scanApproved} from './browser-generation.js'
import {readControls,writeControls,review,fingerprint,target as memoryTarget} from './workspace-knowledge.js'
import {testProfile,guarded,suiteFor,coverage} from './browser-profile.js'
import {validateTarget} from './browser-journey.js'
import {BrowserTrace,initTraces,history,traceRow,traceDetail,diagnose,scopedSuite,interruptedRun} from './browser-trace.js'
import {resourcesFor,workspaceResourceRevision} from './workspace-resources.js'
import {testDesigner} from './team-generation.js'

const bridge=()=>globalThis[Symbol.for('dsh.browser.acceptance.v1')]
const driver=(config,...args)=>{
  if(config.mode!=='paired')return isolated(config,...args)
  need(bridge(),'需启用支持验收的浏览器助手并在扩展中授权')
  need(!guarded(config.profile)||bridge().profileVersion===1,'配对助手不支持执行前角色和页面校验，请切换到隔离模式')
  return bridge().run(config,...args)
}
const keyOf=r=>JSON.stringify([r.workspaceId,r.workspace,r.team])
const executionTag=()=>'AT-'+randomUUID().replaceAll('-','').slice(0,12)
// Both drivers use a two-digit resource suffix. Each chunk has its own
// cleanup identity and timeout. Never advance without a clean receipt.
export async function executeSuite(execute,config,signal,begin,record){
  const suite=config.suite
  const width=config.mode==='paired'?1:suite.length>96?16:96
  if(suite.length>width){
    for(const r of suite)for(const path of [r.list,r.detail,r.create,r.edit,r.delete])
      if(path)validateTarget(config.url,path.replace(/\/:id$/,''))
  }
  for(let offset=0;;offset+=width){
    signal.throwIfAborted()
    const part=suite.slice(offset,offset+width),tag=offset?executionTag():config.tag
    begin(tag)
    const scope={...config,tag,suite:part,memory:Object.fromEntries(part.map(r=>[r.root,config.memory?.[r.root]||{}]))}
    let received=0,failed=false
    const result=await execute(scope,item=>{
      received++;failed||=!item.ok
      record(suite.length>width?{...item,batchTag:tag}:item)
    },AbortSignal.any([signal,AbortSignal.timeout(browserBatchTimeout(part))]))
    need(received,'未收到浏览器执行回执')
    if(offset+width>=suite.length||failed||result.failure||result.uncertain!==false||
      !Array.isArray(result.remaining)||result.remaining.length)return result
  }
}
export function browserBatchTimeout(part){
  return Math.min(3600,120+part.reduce((seconds,r)=>seconds+15+(r.ops?.length||0)*12+(r.ops?.includes('page')?90:0),0))*1000
}
const active=(r,key)=>r?.kind==='team'&&r.active&&!r.pending&&!r.denied&&!r.archived&&keyOf(r)===key
const note=e=>e?.name==='AbortError'?'已停止，请核对本轮测试数据':String(e?.message||'测试中断').slice(0,180)
const busy=new Set(['running','approval','queued','recovering'])
const schema={
  url:'',mode:'isolated',requirement:'',auto:true,daily:'',repairRun:'',tester:'',ids:{},profile:testProfile()
}
function settings(p){
  const url=homepage(p.url)
  need(!p.daily||/^([01]\d|2[0-3]):[0-5]\d$/.test(p.daily),'请设置本机每日执行时间')
  need(['isolated','paired'].includes(p.mode),'请选择浏览器')
  const ids=p.ids||{}
  need(Object.getPrototypeOf(ids)===Object.prototype&&Object.entries(ids).every(([k,v])=>
    /^(list|title|save|create|row|detail|result|edit|delete|confirm|query|search|next|page)$/.test(k)&&typeof v==='string'&&/^[\w-]{1,48}$/.test(v)),'测试标识映射无效')
  return {url,mode:p.mode,daily:p.daily||'',requirement:field(p.requirement||'',1200,true),auto:p.auto===true,
    autoLearn:p.autoLearn!==false,maxRetests:p.maxRetests===1?1:2,
    tester:field(p.tester||'',48,true),repairRun:field(p.repairRun||'',128,true),ids,profile:testProfile(p.profile)}
}
function remember(memory,items){
  for(const i of items){
    if(i.layer!=='UI'||!i.root?.startsWith('/'))continue
    const m=memory[i.root]??={locators:{},cases:{},misses:{}}
    if(!i.ok){
      m.misses[i.key]={error:i.error,at:i.time}
      for(const a of i.actions||[])if(a.mode==='replay')delete m.locators[a.key]
      continue
    }
    delete m.misses[i.key]
    if(!i.actions?.length)continue
    m.cases[i.key]=i.actions.map(a=>a.key)
    for(const a of i.actions)if(Object.keys(a.locator).length)m.locators[a.key]=a.locator
  }
}
export class BrowserChecks{
  constructor(room,execute=driver){
    this.room=room;this.db=room.db;this.execute=execute
    this.generations=new Generation(room)
    this.launching=new Set()
    this.proposals=new Map();this.services=new Map()
    initLocations(this.db)
    this.db.db.exec('CREATE TABLE IF NOT EXISTS browser_controls(path TEXT PRIMARY KEY,home TEXT,url TEXT,mode TEXT,updated INTEGER)')
    this.db.db.exec('CREATE TABLE IF NOT EXISTS browser_reviews(path TEXT PRIMARY KEY,home TEXT,target TEXT,text TEXT,updated INTEGER)')
    this.jobs=new Map();this.stable=new Map()
    this.db.db.exec('CREATE TABLE IF NOT EXISTS browser_projects(scope TEXT PRIMARY KEY,content TEXT NOT NULL);'+
      'CREATE TABLE IF NOT EXISTS browser_report_text(id TEXT,name TEXT,content TEXT,PRIMARY KEY(id,name));'+
      'CREATE TABLE IF NOT EXISTS browser_checks(id TEXT PRIMARY KEY,scope TEXT,summary TEXT NOT NULL)')
    initTraces(this.db)
  }
  start(){
    this.timer=setInterval(()=>this.tick().catch(()=>{}),15000)
    this.timer.unref()
  }
  async close(){
    this.generations.close()
    for(const v of this.proposals.values())v.controller?.abort()
    this.proposals.clear()
    for(const key of this.services.keys())stopServices(this,key)
    this.closed=true;clearInterval(this.timer)
    for(const job of this.jobs.values())job.ctrl.abort()
    await Promise.allSettled([...this.jobs.values()].map(j=>j.done).concat(this.timerJob||[]))
  }
  project(key){return JSON.parse(this.db.get('SELECT content FROM browser_projects WHERE scope=?',key)?.content||'null')}
  save(key,p){this.db.sql('INSERT OR REPLACE INTO browser_projects VALUES(?,?)',key,JSON.stringify(p))}
  current(key,p){
    const r=this.room.workspace.route(p.session)
    return !this.closed&&this.project(key)?.version===p.version&&active(r,key)&&(!p.bindingId||r.bindingId===p.bindingId)
  }
  async handle(p,stamp){
    const r=await this.room.workspace.checkSource(p.session),key=keyOf(r)
    need(active(r,key)&&r.bindingId===p.bindingId&&r.team===p.team,'请从当前团队主会话打开浏览器验收')
    if(p.op==='submission')return qaSubmission(this,r,p)
    if(p.op==='quickRetest')return redeemRetest(proposalFor(this,r),p,(choice,quick)=>launchAction(this,r,choice,undefined,quick))
    if(['readiness','launch','finishCases','acceptDraft','reviseDraft','restoreDraft','dismissDraft','discovery','refreshProject','designDraft','designState','materialText','chooseProject','dismissProject','stopServices'].includes(p.op))return launchAction(this,r,p)
    const old=this.project(key),job=this.jobs.get(key)
    const foreign=old&&(old.session!==r.session||old.bindingId&&old.bindingId!==r.bindingId)
    if(foreign&&['approved','forget','disable','run','resume','stop','acknowledge'].includes(p.op))
      need(false,'本次验收属于另一会话，请回原会话处理或重新生成并确认配置')
    if(['trace','evidence'].includes(p.op))return traceDetail(this.db,key,r,p,job,foreign?null:old)
    if(p.op==='acknowledge'){
      need(!job&&old?.barrier&&old.version===p.version&&p.confirmed===true&&old.barrier.tag===p.tag,'请核对最新一轮的测试标识与清理结果')
      this.save(key,{...old,acknowledged:old.barrier.id,barrier:null,version:randomUUID(),paused:true})
      return this.handle({...p,op:'status'})
    }
    if(!job&&old?.barrier&&['save','run','resume','disable','forget','saveLocation','removeLocation'].includes(p.op))
      need(false,'上轮验收缺少清理回执，请先核对本轮数据并确认')
    if(p.op==='saveLocation'||p.op==='removeLocation'){
      this.db.tx(()=>saveLocation(this.room,r,p,old))
      return locations(this.room,r,old)
    }
    if(['projectIndex','saveModules','classifyModule','locate','impact'].includes(p.op))
      return projectAction(this.room,r,p)
    if(p.op==='sources'){
      const {choices,count,limited,index,warning,resourceSummary}=await catalog(this.room,r,p.repo,{refresh:p.refresh===true})
      this.room.group.current(r.session,r.bindingId)
      const miniPages=index.files.filter(f=>/\.wxml$/i.test(f.name)).length
      return {choices,count,limited,warning,resourceSummary,mini:miniPages>0,miniPages,project:describeProject(this.room,r,index)}
    }
    if(['generate','generation','cancelGeneration'].includes(p.op)){
      return this.generations.handle(r,p,foreign?undefined:old?.baseline)
    }
    if(p.op==='approved'){
      need(old?.approved,'还没有审核过的 AI 用例')
      return {...preview(old.approved),reuse:true}
    }
    if(p.op==='report'){
      if(this.room.browser===this&&['cases.md','design.md'].includes(p.name)){
        const doc=this.db.get('SELECT cases_md,design_md FROM qa_documents WHERE id=? AND scope=? AND session=? AND binding=?',p.id,key,r.session,r.bindingId)
        if(doc)return {text:p.name==='cases.md'?doc.cases_md:doc.design_md}
      }
      const row=traceRow(this.db,key,r,p.id)
      need(row.design&&['report.html','report.md','evidence.json','design.md','cases.md'].includes(p.name),'该报告不可用，请查看步骤回执')
      const saved=this.db.get('SELECT content AS text FROM browser_report_text WHERE id=? AND name=?',row.id,p.name)
      return saved||{text:await readFile(join(this.db.base,'browser-reports',row.id,p.name),'utf8')}
    }
    if(p.op==='stop')job?.ctrl.abort()
    if(p.op==='scan'){
      const config={requirement:field(p.requirement||'',1200,true)},scanRepo=locations(this.room,r,old).repo
      const {plan}=await scanApproved(this.room,r,{config,scanRepo},foreign?undefined:old?.baseline)
      this.room.group.current(r.session,r.bindingId)
      return {plan,design:designMarkdown(plan),cases:casesMarkdown(plan)}
    }
    if(['run','resume','save','disable','forget'].includes(p.op)){
      need(!job&&p.version===(old?.version||''),'正在执行或配置已变化，请刷新后再试')
      if(p.op==='disable')this.db.sql('DELETE FROM browser_projects WHERE scope=?',key)
      if(p.op==='forget'&&old){
        writeControls(this.db,r,old.config,{})
        this.save(key,{...old,memory:{},version:randomUUID()})
      }
      if(p.op==='save'){
        need(p.confirmed===true,'请核对测试目标和写入范围')
        const config=settings(p.config)
        Object.assign(config,approvalFor(this.room,r,p.settingsVersion))
        if(!config.permissions.allowCreate||!config.permissions.allowDelete)config.profile.access='read'
        need(config.mode!=='paired'||config.permissions.allowScreenshots&&config.permissions.allowReports,
          '当前配对助手需要截图及报告文件权限，请切换到隔离浏览器')
        need(permitsApproval(this.room,r,config),'当前工作区未允许使用配对登录态')
        need(config.mode!=='paired'||!guarded(config.profile)||bridge()?.profileVersion===1,
          '当前配对助手不支持角色和页面预检，请使用隔离 Chrome 或取消这些检查')
        if(config.repairRun){
          const row=this.room.group.control.row(p.session,config.repairRun)
          need(row&&row.team===r.team&&row.member!==r.leader,'请选择本会话内的原开发任务')
          config.repairMember=row.member
        }
        if(p.reuse)need(!foreign&&!p.id&&old?.approved&&old.approved.hash===p.hash&&old.config.requirement===config.requirement&&
          old.config.url===config.url&&old.session===p.session,'项目、需求或原会话已变化，请重新生成用例')
        const approved=p.reuse?old.approved:p.id?this.generations.handle(r,p):undefined
        if(config.tester){
          const actor=testDesigner(this.room,r,config.tester)
          need(approved?.ai?.tester===actor.id&&approved.ai.testerRevision===actor.revision,'请用当前测试智能体重新生成并确认用例')
        }
        const selection=locations(this.room,r,old)
        if(p.reuse)need(selection.repo===approved.ai.repo&&selection.homeUrl===config.url,'请先核对已授权的仓库和首页')
        const scanRepo=approved?.ai.repo||selection.repo
        const {plan}=await scanApproved(this.room,r,{config,approved,scanRepo},foreign?undefined:old?.baseline)
        need(locations(this.room,r,old).locationVersion===selection.locationVersion,'项目位置已变化，请重新确认用例')
        need(!plan.review&&plan.hash===p.hash&&(plan.count>0||plan.ai?.mode==='homepage'),'代码或需求已变化，请重新扫描并核对用例')
        const live=this.project(key)
        need(permitsApproval(this.room,r,config),'验收权限已变化，请重新确认')
        need(!this.jobs.has(key)&&!live?.barrier&&live?.version===old?.version&&active(this.room.workspace.route(p.session),key),'状态已变化，请刷新')
        suiteFor(plan,config.profile)
        const resources=resourcesFor(this.room,r)
        need((plan.ai?.resourceRevision||plan.resourceRevision||'')===resources.version,'项目资源已变更，请重新扫描')
        config.scopeKey=fingerprint([scanRepo,config.profile,config.ids,...resources.repos.map(x=>[x.id,x.role])])
        const reuse=!foreign&&old&&memoryTarget(old.config)===memoryTarget(config)
        this.db.tx(()=>{
          if(approved)saveLocation(this.room,r,{confirmed:true,locationVersion:p.locationVersion??'',repo:approved.ai.repo,url:config.url},old)
          this.save(key,{session:p.session,bindingId:r.bindingId,version:randomUUID(),config,scanRepo,baseline:foreign?{}:old?.baseline||{},last:'',day:'',
            resourceRevision:resources.version,resourceDigest:plan.resourceDigest,
            contracts:contracts(plan.design),approved,memory:readControls(this.db,r,config,reuse?old.memory||{}:{})})
        })
        this.stable.delete(key)
      }
      if(p.op==='run'||p.op==='resume'){
        need(old,'请先扫描并确认项目配置')
        need(old.contracts,'升级后请重新扫描并确认项目范围')
        need((old.resourceRevision||'')===workspaceResourceRevision(this.room,r),'项目资源设置已变更，请重新生成并确认用例')
        const selection=locations(this.room,r,old)
        need(selection.repo===selection.approvedRepo,'当前仓库与原验收授权不同，请先重新确认用例')
        const retry=p.op==='resume'?traceDetail(this.db,key,r,p,job,old):undefined
        if(stamp)need(retestStamp(this.room,r,old)===stamp,'复测授权或项目已变化，请重新确认')
        this.startJob(key,old,r,'手动','',retry,stamp)
      }
    }
    const live=this.project(key),outside=live&&(live.session!==r.session||live.bindingId&&live.bindingId!==r.bindingId)
    const project=outside?null:live,running=outside?null:this.jobs.get(key)
    const currentMemory=project?readControls(this.db,r,project.config,project.memory||{}):{}
    const learned=Object.values(currentMemory)
    const needsReview=!!project&&(!testerAuthorized(this.room,r,project)||(project.resourceRevision||'')!==workspaceResourceRevision(this.room,r))
    return {...locations(this.room,r,project),hasPlan:!!project?.approved,needsReview,
      foreign:!!outside,progress:running?.trace?.progress(),config:project?{...project.config,profile:testProfile(project.config.profile)}:schema,
      version:live?.version||'',running:running?.status,legacy:!!project&&!project.contracts,
      barrier:!running&&project?.barrier||null,pairedProfile:bridge()?.profileVersion===1,
      learned:learned.reduce((n,m)=>n+Object.keys(m.locators).length,0),misses:learned.reduce((n,m)=>n+Object.keys(m.misses).length,0),
      paths:Object.entries(currentMemory).map(([root,m])=>({root,nav:(m.cases.open||[]).map(k=>m.locators[k]?.label||k),misses:Object.values(m.misses).map(x=>x.error)})),
      available:{isolated:!!chromePath(),paired:!!bridge()?.ready?.(r.team)},waiting:outside?undefined:this.stable.get(key)?.text,
      paused:!!project&&(!!project.paused||!running&&interruptedRun(this.db,key,project)),
      history:history(this.db,key,r,running,project)}
  }
  tick(now=new Date()){
    if(this.closed||this.timerJob)return
    this.timerJob=this.poll(now).finally(()=>{this.timerJob=null})
    return this.timerJob
  }
  async poll(now){
    const day=now.toDateString()
    for(const {scope:key,content} of this.db.all('SELECT * FROM browser_projects')){
      if(this.closed)return
      const project=JSON.parse(content),{config,session}=project
      if(!project.contracts||project.paused||project.barrier||this.jobs.has(key)||!this.current(key,project))continue
      const manualKey=JSON.stringify([project.session,project.bindingId])
      if(this.proposals.get(manualKey)?.expires>Date.now()||this.generations.jobs.get(manualKey)?.launch||this.launching.has(manualKey))continue
      if(interruptedRun(this.db,key,project)){
        this.stable.set(key,{text:'上次验收中断，请核对步骤回执并手动恢复'})
        continue
      }
      const due=config.daily&&project.day!==day&&(config.daily===now.toTimeString().slice(0,5)||project.due===day)
      if(!due&&!config.auto)continue
      if(due&&project.due!==day){project.due=day;this.save(key,project)}
      const r=this.room.workspace.route(session)
      try{
        if(!testerAuthorized(this.room,r,project)){
          this.stable.set(key,{text:'测试成员或验收权限已变更，请重新生成并确认用例'})
          continue
        }
        const scan=await scanApproved(this.room,r,project,project.baseline)
        if(!this.current(key,project)||this.jobs.has(key))continue
        if(scan.plan.review){this.stable.set(key,{text:'项目范围或接口已变化，请重新生成并确认用例'});continue}
        if(!due&&scan.plan.hash===project.last)continue
        const state=this.stable.get(key)
        if(!due&&scan.plan.hash!==state?.hash){
          this.stable.set(key,{hash:scan.plan.hash,text:'检测到改动，等待代码稳定'});continue
        }
        if(config.repairRun&&busy.has(this.room.group.control.row(session,config.repairRun)?.status)){
          this.stable.set(key,{hash:scan.plan.hash,text:'等待开发任务交付'});continue
        }
        if(!await this.ready(config.url)){
          this.stable.set(key,{hash:scan.plan.hash,text:'等待测试服务就绪'});continue
        }
        if(this.current(key,project)&&!this.jobs.has(key))this.startJob(key,project,r,due?'每日定时':'代码变更',due?day:'')
      }catch(e){this.stable.set(key,{text:note(e)})}
    }
  }
  async ready(url){
    try{
      const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(4000)})
      await res.body?.cancel()
      return res.ok
    }catch{return false}
  }
  startJob(key,project,r,reason,day='',retry,stamp){
    need(testerAuthorized(this.room,r,project),'测试智能体已变更或授权失效，请重新核对用例与执行成员')
    const current=this.project(key)
    need(!current?.barrier&&current?.version===project.version&&!this.jobs.has(key)&&current.session===r.session&&
      this.current(key,project)&&
      (reason==='手动'||!current.paused),'配置已变化或验收暂停，请检查本轮数据')
    const job={id:randomUUID(),status:'核对项目与用例',ctrl:new AbortController(),retry,stamp}
    this.jobs.set(key,job);this.stable.delete(key)
    job.done=this.perform(key,project,r,job,reason,day).catch(e=>{
      this.stable.set(key,{text:note(e)})
      if(job.trace?.summary.open){
        const run=job.trace.run
        run.status=job.ctrl.signal.aborted?'已停止':'未通过'
        run.note=note(e)
        run.diagnosis=diagnose(run)
        job.trace.finish()
      }
    }).finally(()=>{
      this.jobs.delete(key)
      stopServices(this,serviceKey(r))
    })
    runQa(this,r,job)
    return job.done
  }
  async perform(key,project,r,job,reason,day){
    const {session,config}=project,signal=job.ctrl.signal
    const profile=testProfile(config.profile)
    const permissions=permissionsOf(config.permissions)
    const screenshots=permissions.allowScreenshots&&permissions.allowReports
    if(!permissions.allowCreate||!permissions.allowDelete)profile.access='read'
    const run={id:job.id,started:new Date().toISOString(),mode:config.mode,url:config.url,reason,rounds:[],note:'',status:'未通过',
      session,bindingId:r.bindingId,workspaceId:r.workspaceId,sourceId:job.retry?.id,selected:job.retry?.roots}
    const trace=job.trace=new BrowserTrace(this.db,key,run,project.version)
    const valid=()=>this.current(key,project)&&testerAuthorized(this.room,r,project)&&
      (!job.stamp||retestStamp(this.room,this.room.workspace.route(session),project)===job.stamp)
    const check=()=>{signal.throwIfAborted();need(valid(),'授权或原团队会话已变化，停止验收')}
    let scan=await scanApproved(this.room,r,project,project.baseline)
    check()
    run.plan=scan.plan
    run.profile={environment:profile.environment,access:profile.access,identity:!!profile.role,
      entry:!!profile.entry,assertion:!!profile.expected,pageVersion:profile.pageVersion}
    const persist=async()=>{
      await report(this.db.base,run,permissions.allowReports?null:files=>this.db.tx(()=>{
        for(const [name,text] of Object.entries(files))
          this.db.sql('INSERT OR REPLACE INTO browser_report_text VALUES(?,?,?)',run.id,name,text)
      }))
      trace.summary.design=true
      trace.flush()
    }
    let target=config.repairRun,barrier=null
    const memory=readControls(this.db,r,config,project.memory||{})
    const watch=setInterval(()=>{if(!valid())job.ctrl.abort()},1500)
    try{
      const maxRetests=config.maxRetests===1?1:2
      for(let i=0;i<=maxRetests;i++){
        check()
        run.plan=scan.plan
        run.diagnosis=null
        run.note=''
        const round={tag:executionTag(),items:[],hash:scan.plan.hash,developmentRun:target,plan:scan.plan}
        run.rounds.push(round)
        if(permissions.allowReports)await writePlan(this.db.base,run,i)
        if(scan.plan.review||job.stamp&&scan.plan.hash!==project.approved.hash||
          job.retry&&job.retry.hash!==scan.plan.hash||contracts(scan.plan.design).some(k=>!project.contracts.includes(k))){
          run.note='接口范围或已选仓库资料已变化，请重新生成并确认用例'
          run.review=true;break
        }
        check()
        job.status=i?'第 '+i+' 次复测':'执行中'
        const {suite:requested,focus}=scopedSuite(scan.plan,profile,run.selected)
        const suite=limitSuite(requested,permissions)
        trace.begin(round,suite,profile)
        const writable=suite.some(r=>r.write)
        const hints=Object.fromEntries(suite.map(x=>[x.root,memory[x.root]?.locators||{}]))
        const result=await executeSuite(this.execute.bind(this),{url:config.url,suite,memory:hints,goal:scan.plan.design.goal,mode:config.mode,profile,
          ids:config.ids,tag:round.tag,team:r.team,session,screenshots},signal,tag=>{
          check()
          if(scan.plan.ai?.revision)need(liveModuleRevision(this.room,r,scan.index)===scan.plan.ai.revision,'验收模块已变化，请重新生成')
          need(workspaceResourceRevision(this.room,r)===(project.resourceRevision||''),'项目资源设置已变更，请重新生成')
          round.tag=tag
          if(suite.length>96||config.mode==='paired'&&suite.length>1)(round.batchTags??=[]).push(tag)
          if(writable){
            barrier={tag,id:run.id,started:run.started,stage:'准备测试',round:i+1}
            this.save(key,{...project,paused:true,barrier})
          }
        },item=>{
          item={...item}
          if(!screenshots)delete item.image
          if(!permissions.allowEvidence)item.requests=[]
          round.items.push(item);job.status='已记录 · '+item.label
          trace.record(item,round.items.length-1)
          if(barrier&&this.current(key,project)){
            barrier={...barrier,stage:/^[a-z-]{1,40}$/.test(item.key)?item.key:'处理中',received:round.items.length}
            this.save(key,{...project,paused:true,barrier})
          }
        })
        // Only emitted steps have passed the storage permission checks.
        // A bridge summary may echo raw steps, requests or screenshots.
        const {failure,remaining,uncertain}=result
        Object.assign(round,{failure,remaining,uncertain})
        check()
        need(round.items.length,'未收到浏览器执行回执')
        round.coverage=coverage(focus,profile,round.items)
        if(profile.access!=='read'&&!permissions.allowEdit&&requested.some(t=>t.ops?.includes('edit')))
          round.coverage.manual.push('未授权修改本轮记录，未执行修改校验')
        if(writable&&(!Array.isArray(result.remaining)||result.uncertain!==false||result.remaining.length||
          round.items.some(it=>!it.ok&&['cleanup','api-cleanup'].includes(it.key)))){
          const verified=round.items.find(it=>it.key==='api-reconcile')
          round.uncertain=true
          run.note=(verified?.ok?'只读查询发现同名记录，未自动处置。':verified?'只读查询未能确认结果。':'')+
            '未确认数据清理，请核查 '+round.tag
          break
        }
        barrier=null
        trace.assess(round,focus,profile)
        if(config.autoLearn!==false){
          if(permissions.allowReports)review(this.db,r,config,run,round,i,memory)
          remember(memory,round.items)
          writeControls(this.db,r,config,memory)
        }
        if(result.uncertain||result.remaining?.length){run.note='请核查本轮未确认记录 '+round.tag;break}
        if(round.coverage.missingGuard||['identity','entry'].includes(result.failure)){
          run.status='环境阻塞'
          run.note=round.items.find(it=>!it.ok)?.error||'缺少测试角色或业务入口的验证回执'
          run.review=true;break
        }
        if(!result.failure&&round.items.every(it=>it.ok)&&(round.coverage.missing||round.coverage.manual.length)){
          run.status='覆盖不全'
          const checked=round.coverage.rows.reduce((sum,row)=>sum+row.verified,0)
          const summary=round.coverage.missing?'缺少实际执行回执 '+round.coverage.missing+' 项':
            checked?'自动用例 '+checked+' 项全部通过':'未验证自动用例'
          run.note=[summary,...round.coverage.manual].join(' · ')
          break
        }
        if(!result.failure&&round.items.every(it=>it.ok)){
          run.status='通过'
          run.note=(run.selected?'仅本次重测范围 · ':'')+'已完成断言与清理'
          break
        }
        const fail=round.items.find(it=>!it.ok)
        run.note=(fail?.label||'页面验证')+' · '+(fail?.error||'未通过')
        run.diagnosis=round.diagnosis=diagnose(run,suite)
        if(!target||i===maxRetests||job.retry||!run.diagnosis?.repairable){
          run.note+='。请负责人核对';break
        }
        check()
        const control=this.room.group.control,row=control.row(session,target)
        need(row&&row.team===r.team&&row.member===config.repairMember&&row.member!==r.leader,'原任务无法核实，请负责人处理')
        const receipt=control.receipt(row,this.db.snapshot(r.team))
        need(receipt.actions.includes('rework'),'原开发成员当前不能返工，请核对审批和任务状态')
        job.status='等待原开发成员修复'
        trace.summary.diagnosis=run.diagnosis
        trace.phase('等待原开发成员修复',run.note)
        await persist()
        check()
        const before=await scanApproved(this.room,r,project,scan.files)
        check()
        need(!before.plan.review&&before.plan.hash===scan.plan.hash,'修复前代码或资料已变化，请重新核对')
        const {run:next}=await control.act({session,team:r.team,bindingId:r.bindingId,member:row.member,run:target,
          thread:row.thread,version:receipt.version,op:'rework',confirmed:true,
          text:'第 '+(i+1)+' 次浏览器验收失败。请修复原开发任务中的相关代码，完成后反馈。失败步骤为 '+fail.layer+' '+fail.root+' '+fail.key+
            '，现象为 '+fail.error+'。接口状态 '+fail.requests.map(q=>q.method+' '+q.status).join('、')+'。请勿自行修改测试数据或执行额外操作。'})
        target=next
        round.repairRun=next
        trace.phase('修复中',next)
        const stop=Date.now()+30*60*1000
        while(true){
          await delay(1500,null,{signal});check()
          const change=control.row(session,next)
          need(change?.member===row.member&&change.team===r.team&&Date.now()<stop,'修复任务已变化或等待超时，请核对')
          if(change.status==='done'&&!this.room.flow.active.has(change.thread)&&await this.ready(config.url))break
          need(busy.has(change.status)||change.status==='done','修复任务未完成，请负责人处理')
        }
        scan=await scanApproved(this.room,r,project,scan.files)
      }
    }catch(e){
      run.note=note(e)
      run.diagnosis=null
      if(signal.aborted)run.status='已停止'
      const last=run.rounds.at(-1)
      if(config.mode==='paired'&&e?.message==='OUTCOME_UNKNOWN'){
        const received=last?.items.at(-1)?.label
        run.note='配对浏览器未返回完整结果'+(received?'，最后收到「'+received+'」的回执':'，尚未收到执行回执')
      }
      if(last&&(barrier||e?.message==='OUTCOME_UNKNOWN')&&!Object.hasOwn(last,'failure')){
        if(barrier)last.uncertain=true
        run.note+='。请核实本轮测试数据 '+last.tag
      }
    }
    finally{
      clearInterval(watch)
      run.diagnosis??=diagnose(run)
      if(run.rounds.length)run.rounds.at(-1).diagnosis??=run.diagnosis
      trace.phase('生成报告',run.note)
      await persist()
      if(this.current(key,project)){
        const paused=run.status!=='通过'&&(run.review||target||run.rounds.some(t=>t.uncertain||t.remaining?.length||t.failure==='cleanup')||signal.aborted)
        this.save(key,{...project,barrier,paused:!!paused||!!barrier||!!(run.selected&&project.paused),memory,
          config:{...config,repairRun:target},baseline:run.review||run.selected?project.baseline:scan.files,
          last:run.selected?project.last:scan.plan.hash,day:day||project.day})
      }
      trace.finish()
      if(this.current(key,project)){
        try{await this.room.publishAcceptance?.(r,run,project)}
        catch{this.stable.set(key,{text:'验收报告已保存，交付中心同步失败，请查看本次验收。'})}
      }
    }
  }
}
