import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {need,field} from './store.js'
import {isolated,chromePath} from './browser-chrome.js'
import {scanProject} from './browser-project.js'
import {initLocations,locations,homepage,saveLocation,repository} from './browser-locations.js'
import {report,writePlan} from './browser-report.js'
import {contracts,designMarkdown,casesMarkdown} from './browser-design.js'

import {catalog} from './browser-inputs.js'
import {describeProject,projectAction,liveModuleRevision} from './browser-modules.js'
import {Generation,preview,scanApproved} from './browser-generation.js'
import {readControls,writeControls,review,fingerprint,homeKey,target as memoryTarget} from './workspace-knowledge.js'
import {testProfile,guarded,suiteFor,coverage} from './browser-profile.js'
import {validateTarget} from './browser-journey.js'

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
  const width=suite.length>96?16:96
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
    },AbortSignal.any([signal,AbortSignal.timeout(120000)]))
    need(received,'未收到浏览器执行回执')
    if(offset+width>=suite.length||failed||result.failure||result.uncertain!==false||
      !Array.isArray(result.remaining)||result.remaining.length)return result
  }
}
const active=(r,key)=>r?.kind==='team'&&r.active&&!r.pending&&!r.denied&&!r.archived&&keyOf(r)===key
const note=e=>e?.name==='AbortError'?'已停止，请核对本轮测试数据':String(e?.message||'测试中断').slice(0,180)
const busy=new Set(['running','approval','queued','recovering'])
const schema={
  url:'',mode:'isolated',requirement:'',auto:true,daily:'',repairRun:'',ids:{},profile:testProfile()
}
function settings(p){
  const url=homepage(p.url)
  need(!p.daily||/^([01]\d|2[0-3]):[0-5]\d$/.test(p.daily),'请设置本机每日执行时间')
  need(['isolated','paired'].includes(p.mode),'请选择浏览器')
  const ids=p.ids||{}
  need(Object.getPrototypeOf(ids)===Object.prototype&&Object.entries(ids).every(([k,v])=>
    /^(list|title|save|create|row|detail|result|edit|delete|confirm|query|search|next|page)$/.test(k)&&typeof v==='string'&&/^[\w-]{1,48}$/.test(v)),'测试标识映射无效')
  return {url,mode:p.mode,daily:p.daily||'',requirement:field(p.requirement||'',1200,true),auto:p.auto===true,
    repairRun:field(p.repairRun||'',128,true),ids,profile:testProfile(p.profile)}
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
    initLocations(this.db)
    this.db.db.exec('CREATE TABLE IF NOT EXISTS browser_controls(path TEXT PRIMARY KEY,home TEXT,url TEXT,mode TEXT,updated INTEGER)')
    this.db.db.exec('CREATE TABLE IF NOT EXISTS browser_reviews(path TEXT PRIMARY KEY,home TEXT,target TEXT,text TEXT,updated INTEGER)')
    this.jobs=new Map();this.stable=new Map()
    this.db.db.exec('CREATE TABLE IF NOT EXISTS browser_projects(scope TEXT PRIMARY KEY,content TEXT NOT NULL);'+
      'CREATE TABLE IF NOT EXISTS browser_checks(id TEXT PRIMARY KEY,scope TEXT,summary TEXT NOT NULL)')
  }
  start(){
    this.timer=setInterval(()=>this.tick().catch(()=>{}),15000)
    this.timer.unref()
  }
  async close(){
    this.generations.close()
    this.closed=true;clearInterval(this.timer)
    for(const job of this.jobs.values())job.ctrl.abort()
    await Promise.allSettled([...this.jobs.values()].map(j=>j.done).concat(this.timerJob||[]))
  }
  project(key){return JSON.parse(this.db.get('SELECT content FROM browser_projects WHERE scope=?',key)?.content||'null')}
  save(key,p){this.db.sql('INSERT OR REPLACE INTO browser_projects VALUES(?,?)',key,JSON.stringify(p))}
  current(key,p){
    return !this.closed&&this.project(key)?.version===p.version&&active(this.room.workspace.route(p.session),key)
  }
  async handle(p){
    const r=await this.room.workspace.checkSource(p.session),key=keyOf(r)
    need(active(r,key)&&r.bindingId===p.bindingId&&r.team===p.team,'请从当前团队主会话打开浏览器验收')
    const old=this.project(key),job=this.jobs.get(key)
    if(p.op==='acknowledge'){
      need(!job&&old?.barrier&&old.version===p.version&&p.confirmed===true&&old.barrier.tag===p.tag,'请核对最新一轮的测试标识与清理结果')
      this.save(key,{...old,barrier:null,version:randomUUID(),paused:true})
      return this.handle({...p,op:'status'})
    }
    if(!job&&old?.barrier&&['save','run','disable','forget','saveLocation','removeLocation'].includes(p.op))
      need(false,'上轮验收缺少清理回执，请先核对本轮数据并确认')
    if(p.op==='saveLocation'||p.op==='removeLocation'){
      this.db.tx(()=>saveLocation(this.room,r,p,old))
      return locations(this.room,r,old)
    }
    if(['projectIndex','saveModules','classifyModule','locate','impact'].includes(p.op))
      return projectAction(this.room,r,p)
    if(p.op==='sources'){
      const {choices,count,limited,index,warning}=await catalog(this.room,r,p.repo,{refresh:p.refresh===true})
      this.room.group.current(r.session,r.bindingId)
      const miniPages=index.files.filter(f=>/\.wxml$/i.test(f.name)).length
      return {choices,count,limited,warning,mini:miniPages>0,miniPages,project:describeProject(this.room,r,index)}
    }
    if(['generate','generation','cancelGeneration'].includes(p.op)){
      return this.generations.handle(r,p,old?.baseline)
    }
    if(p.op==='approved'){
      need(old?.approved,'还没有审核过的 AI 用例')
      return {...preview(old.approved),reuse:true}
    }
    if(p.op==='report'){
      const row=this.db.get('SELECT id FROM browser_checks WHERE scope=? AND id=?',key,field(p.id,50))
      need(row&&['report.html','report.md','evidence.json','design.md','cases.md'].includes(p.name),'该报告不可用')
      return {text:await readFile(join(this.db.base,'browser-reports',row.id,p.name),'utf8')}
    }
    if(p.op==='stop')job?.ctrl.abort()
    if(p.op==='scan'){
      const {plan}=await scanProject(repository(this.room,r),field(p.requirement||'',1200,true),old?.baseline,{db:this.db,scope:homeKey(r)})
      return {plan,design:designMarkdown(plan),cases:casesMarkdown(plan)}
    }
    if(['run','save','disable','forget'].includes(p.op)){
      need(!job&&p.version===(old?.version||''),'正在执行或配置已变化，请刷新后再试')
      if(p.op==='disable')this.db.sql('DELETE FROM browser_projects WHERE scope=?',key)
      if(p.op==='forget'&&old){
        writeControls(this.db,r,old.config,{})
        this.save(key,{...old,memory:{},version:randomUUID()})
      }
      if(p.op==='save'){
        need(p.confirmed===true,'请核对测试目标和写入范围')
        const config=settings(p.config)
        need(config.mode!=='paired'||!guarded(config.profile)||bridge()?.profileVersion===1,
          '当前配对助手不支持角色和页面预检，请使用隔离 Chrome 或取消这些检查')
        if(config.repairRun){
          const row=this.room.group.control.row(p.session,config.repairRun)
          need(row&&row.team===r.team&&row.member!==r.leader,'请选择本会话内的原开发任务')
        }
        if(p.reuse)need(!p.id&&old?.approved&&old.approved.hash===p.hash&&old.config.requirement===config.requirement&&
          old.config.url===config.url&&old.session===p.session,'项目、需求或原会话已变化，请重新生成用例')
        const approved=p.reuse?old.approved:p.id?this.generations.handle(r,p):undefined
        const selection=locations(this.room,r,old)
        if(p.reuse)need(selection.repo===approved.ai.repo&&selection.homeUrl===config.url,'请先核对已授权的仓库和首页')
        const scanRepo=approved?.ai.repo||selection.repo
        const {plan}=await scanApproved(this.room,r,{config,approved,scanRepo},old?.baseline)
        need(locations(this.room,r,old).locationVersion===selection.locationVersion,'项目位置已变化，请重新确认用例')
        need(!plan.review&&plan.hash===p.hash&&(plan.count>0||plan.ai?.mode==='homepage'),'代码或需求已变化，请重新扫描并核对用例')
        const live=this.project(key)
        need(!this.jobs.has(key)&&!live?.barrier&&live?.version===old?.version&&active(this.room.workspace.route(p.session),key),'状态已变化，请刷新')
        suiteFor(plan,config.profile)
        config.scopeKey=fingerprint([scanRepo,config.profile,config.ids])
        const reuse=old&&memoryTarget(old.config)===memoryTarget(config)
        this.db.tx(()=>{
          if(approved)saveLocation(this.room,r,{confirmed:true,locationVersion:p.locationVersion??'',repo:approved.ai.repo,url:config.url},old)
          this.save(key,{session:p.session,version:randomUUID(),config,scanRepo,baseline:old?.baseline||{},last:'',day:'',
            contracts:contracts(plan.design),approved,memory:readControls(this.db,r,config,reuse?old.memory||{}:{})})
        })
        this.stable.delete(key)
      }
      if(p.op==='run'){
        need(old,'请先扫描并确认项目配置')
        need(old.contracts,'升级后请重新扫描并确认项目范围')
        const selection=locations(this.room,r,old)
        need(selection.repo===selection.approvedRepo,'当前仓库与原验收授权不同，请先重新确认用例')
        const next={...old,session:p.session}
        need(!old.config.repairRun||old.session===p.session,'原开发任务属于另一会话，请重新选择后保存')
        this.startJob(key,next,r,'手动')
      }
    }
    const project=this.project(key),running=this.jobs.get(key)
    const currentMemory=project?readControls(this.db,r,project.config,project.memory||{}):{}
    const learned=Object.values(currentMemory)
    return {...locations(this.room,r,project),hasPlan:!!project?.approved,
      config:project?{...project.config,profile:testProfile(project.config.profile)}:schema,version:project?.version||'',running:running?.status,legacy:!!project&&!project.contracts,
      barrier:!running&&project?.barrier||null,pairedProfile:bridge()?.profileVersion===1,
      learned:learned.reduce((n,m)=>n+Object.keys(m.locators).length,0),misses:learned.reduce((n,m)=>n+Object.keys(m.misses).length,0),
      paths:Object.entries(currentMemory).map(([root,m])=>({root,nav:(m.cases.open||[]).map(k=>m.locators[k]?.label||k),misses:Object.values(m.misses).map(x=>x.error)})),
      available:{isolated:!!chromePath(),paired:!!bridge()?.ready?.(r.team)},waiting:this.stable.get(key)?.text,paused:!!project?.paused,
      history:this.db.all('SELECT summary FROM browser_checks WHERE scope=? ORDER BY rowid DESC LIMIT 10',key).map(x=>JSON.parse(x.summary))}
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
      const due=config.daily&&project.day!==day&&(config.daily===now.toTimeString().slice(0,5)||project.due===day)
      if(!due&&!config.auto)continue
      if(due&&project.due!==day){project.due=day;this.save(key,project)}
      const r=this.room.workspace.route(session)
      try{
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
  startJob(key,project,r,reason,day=''){
    const current=this.project(key)
    need(!current?.barrier&&current?.version===project.version&&!this.jobs.has(key)&&
      (reason==='手动'||!current.paused),'配置已变化或验收暂停，请检查本轮数据')
    const job={status:'正在生成用例',ctrl:new AbortController()}
    this.jobs.set(key,job);this.stable.delete(key)
    job.done=this.perform(key,project,r,job,reason,day).catch(e=>{
      this.stable.set(key,{text:note(e)})
    }).finally(()=>this.jobs.delete(key))
    return job.done
  }
  async perform(key,project,r,job,reason,day){
    const {session,config}=project,signal=job.ctrl.signal
    const profile=testProfile(config.profile)
    const run={id:randomUUID(),started:new Date().toISOString(),mode:config.mode,url:config.url,reason,rounds:[],note:'',status:'未通过'}
    const check=()=>{signal.throwIfAborted();need(this.current(key,project),'授权或原团队会话已变化，停止验收')}
    let scan=await scanApproved(this.room,r,project,project.baseline)
    check()
    run.plan=scan.plan
    run.profile={environment:profile.environment,access:profile.access,identity:!!profile.role,
      entry:!!profile.entry,assertion:!!profile.expected,pageVersion:profile.pageVersion}
    const persist=async()=>{
      await report(this.db.base,run)
      this.db.sql('INSERT OR REPLACE INTO browser_checks VALUES(?,?,?)',run.id,key,JSON.stringify({
        id:run.id,started:run.started,status:run.status,note:run.note,rounds:run.rounds.length,reason,design:true}))
    }
    let target=config.repairRun,barrier=null
    const memory=readControls(this.db,r,config,project.memory||{})
    const watch=setInterval(()=>{if(!this.current(key,project))job.ctrl.abort()},1500)
    try{
      for(let i=0;i<=2;i++){
        check()
        run.plan=scan.plan
        const round={tag:executionTag(),items:[],hash:scan.plan.hash,developmentRun:target,plan:scan.plan}
        run.rounds.push(round)
        await writePlan(this.db.base,run,i)
        if(scan.plan.review||contracts(scan.plan.design).some(k=>!project.contracts.includes(k))){
          run.note='接口范围或已选仓库资料已变化，请重新生成并确认用例'
          run.review=true;break
        }
        check()
        job.status=i?'第 '+i+' 次复测':'执行中'
        const suite=suiteFor(scan.plan,profile)
        if(!suite.length&&scan.plan.ai?.mode&&scan.plan.design.cases.some(c=>c.key==='home'))
          suite.push({root:'/home',list:'/home',home:true,ops:[],entry:[],write:false})
        const writable=suite.some(r=>r.write)
        const hints=Object.fromEntries(suite.map(x=>[x.root,memory[x.root]?.locators||{}]))
        const result=await executeSuite(this.execute.bind(this),{url:config.url,suite,memory:hints,goal:scan.plan.design.goal,mode:config.mode,profile,
          ids:config.ids,tag:round.tag,team:r.team,session},signal,tag=>{
          check()
          if(scan.plan.ai?.revision)need(liveModuleRevision(this.room,r,scan.index)===scan.plan.ai.revision,'验收模块已变化，请重新生成')
          round.tag=tag
          if(suite.length>96)(round.batchTags??=[]).push(tag)
          if(writable){
            barrier={tag,started:run.started,stage:'准备测试',round:i+1}
            this.save(key,{...project,paused:true,barrier})
          }
        },item=>{
          round.items.push(item);job.status='已记录 · '+item.label
          if(barrier&&this.current(key,project)){
            barrier={...barrier,stage:/^[a-z-]{1,40}$/.test(item.key)?item.key:'处理中',received:round.items.length}
            this.save(key,{...project,paused:true,barrier})
          }
        })
        Object.assign(round,result)
        check()
        need(round.items.length,'未收到浏览器执行回执')
        round.coverage=coverage(scan.plan,profile,round.items)
        if(writable&&(!Array.isArray(result.remaining)||result.uncertain!==false||result.remaining.length||
          round.items.some(it=>!it.ok&&['cleanup','api-cleanup'].includes(it.key)))){
          const verified=round.items.find(it=>it.key==='api-reconcile')
          round.uncertain=true
          run.note=(verified?.ok?'只读查询发现同名记录，未自动处置。':verified?'只读查询未能确认结果。':'')+
            '未确认数据清理，请核查 '+round.tag
          break
        }
        barrier=null
        review(this.db,r,config,run,round,i,memory)
        remember(memory,round.items)
        writeControls(this.db,r,config,memory)
        if(result.uncertain||result.remaining?.length){run.note='请核查本轮未确认记录 '+round.tag;break}
        if(round.coverage.missingGuard||['identity','entry'].includes(result.failure)){
          run.status='环境阻塞'
          run.note=round.items.find(it=>!it.ok)?.error||'缺少测试角色或业务入口的验证回执'
          run.review=true;break
        }
        if(!result.failure&&round.items.every(it=>it.ok)&&(round.coverage.missing||round.coverage.manual.length)){
          run.status='覆盖不全'
          run.note=[round.coverage.missing?'缺少实际执行回执 '+round.coverage.missing+' 项':'',...round.coverage.manual].filter(Boolean).join('、')
          break
        }
        if(!result.failure&&round.items.every(it=>it.ok)){run.status='通过';run.note='已完成断言与清理';break}
        const fail=round.items.find(it=>!it.ok)
        run.note=(fail?.label||'页面验证')+' · '+(fail?.error||'未通过')
        if(!target||i===2||['cleanup','api-cleanup','coverage'].includes(result.failure)){
          run.note+='。请负责人核对';break
        }
        check()
        const control=this.room.group.control,row=control.row(session,target)
        need(row&&row.team===r.team&&row.member!==r.leader,'原任务无法核实，请负责人处理')
        const receipt=control.receipt(row,this.db.snapshot(r.team))
        need(receipt.actions.includes('rework'),'原开发成员当前不能返工，请核对审批和任务状态')
        job.status='等待原开发成员修复'
        await persist()
        check()
        const {run:next}=await control.act({session,team:r.team,bindingId:r.bindingId,member:row.member,run:target,
          thread:row.thread,version:receipt.version,op:'rework',confirmed:true,
          text:'第 '+(i+1)+' 次浏览器验收失败。请修复原开发任务中的相关代码，完成后反馈。失败步骤为 '+(fail.layer||'')+' '+(fail.root||'')+' '+fail.label+
            '，现象为 '+fail.error+'。接口状态 '+fail.requests.map(q=>q.method+' '+q.status).join('、')+'。请勿自行修改测试数据或执行额外操作。'})
        target=next
        const stop=Date.now()+30*60*1000
        while(true){
          await delay(1500,null,{signal});check()
          const change=control.row(session,next)
          need(change?.member===row.member&&Date.now()<stop,'修复任务已变化或等待超时，请核对')
          if(change.status==='done'&&!this.room.flow.active.has(change.thread)&&await this.ready(config.url))break
          need(busy.has(change.status)||change.status==='done','修复任务未完成，请负责人处理')
        }
        scan=await scanApproved(this.room,r,project,scan.files)
      }
    }catch(e){
      run.note=note(e)
      if(signal.aborted)run.status='已停止'
      const last=run.rounds.at(-1)
      if(last&&!Object.hasOwn(last,'failure')){
        last.uncertain=true
        run.note+='。请核实本轮测试数据 '+last.tag
      }
    }
    finally{
      clearInterval(watch)
      await persist()
      if(this.current(key,project)){
        const paused=run.status!=='通过'&&(run.review||run.rounds.length>=3||run.rounds.some(t=>t.uncertain||t.remaining?.length||t.failure==='cleanup')||signal.aborted)
        this.save(key,{...project,barrier,paused:!!paused||!!barrier,memory,config:{...config,repairRun:target},baseline:run.review?project.baseline:scan.files,last:scan.plan.hash,day:day||project.day})
      }
    }
  }
}
