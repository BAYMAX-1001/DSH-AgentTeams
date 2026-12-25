import {randomUUID} from 'node:crypto'
import {need,Notice,field} from './store.js'
import {buildDesign,contracts,designMarkdown,casesMarkdown,caseFiles} from './browser-design.js'
import {scanProject} from './browser-project.js'
import {selectedContext} from './acceptance-materials.js'
import {leaderDesign} from './acceptance-scope.js'
import {collect,repositoryDoc,resourceMaterials} from './browser-inputs.js'
import {resourceContext,scanResources} from './browser-resource-scan.js'
import {deliveryChoices,workspaceResourceRevision} from './workspace-resources.js'
import {moduleSettings,selectedModules,liveModuleRevision} from './browser-modules.js'
import {indexProject} from './project-index.js'
import {repository} from './browser-locations.js'
import {fingerprint,homeKey} from './workspace-knowledge.js'
import {generateJSON,testDesigner,redact} from './team-generation.js'
import {modules,interpret,applyBatches} from './browser-scenarios.js'
import {generatePages} from './browser-pages.js'
import {operations,labels} from './browser-journey.js'

const prompt='AT_QA_PLAN_V2\n结合所选设计文档、实现和原用例独立设计中文回归场景，说明操作和预期。按本批业务模块覆盖正常、异常与边界。'+
  '返回 {"cases":[{"id":"照抄本分段候选编号","layer":"照抄 API 或 UI","title":"标题","steps":["操作"],"expected":"预期"}],"manual":[]}。'+
  '仅为本段 candidates 中符合需求的操作生成自动用例。每项必须照抄候选 id 和 layer，不得重新编号、遗漏编号或重复使用 id。'+
  '每个自动用例的步骤和预期只能描述该候选 expected 已能验证的行为。禁止把额外的负例、请求或断言合并进同一编号。'+
  '每个 cases 元素默认只写 id、layer、title、steps、expected 这五项。不要把请求参数、筛选字段写入 field。'+
  '只有候选明确给出 optionalAssertion 且资料明确要求额外断言时，才可添加其中指定的单一字段。否则省略 field 和 visible。'+
  '只有本次需求或所选资料明确要求、候选操作不能验证的内容才放入 manual，格式同 cases 但不填 id。包括小程序原生操作、自定义业务请求和不能自动断言的场景。'+
  'otherSegments 是交给其他分段的操作清单，禁止将它们写入 cases 或 manual。不要重复列出已有自动用例，没有额外人工检查时 manual 必须为空数组。'+
  '资料不足时注明待核对。禁止编造接口、权限、凭据或执行代码。只设计当前分段内的场景。每个场景最多三步，每步不超过 40 字，预期不超过 60 字。'
const stepHint=percent=>percent<=10?'检查所选仓库是否存在、可读，重新识别项目。':
  percent<=30?'核对文档版本、格式和大小，重新选择出错的资料。':
  percent<=45?'检查项目模块、负责人模型和团队绑定。':
  percent<95?'可保留选择重试，若仍失败请按提示检查负责人模型。':'核对执行范围和代码版本后重新生成。'
function failure(e,state){
  const code=({ENOENT:'文件已移动或不存在',EACCES:'没有读取权限',EPERM:'没有访问权限',EBUSY:'文件正在被占用'})[e?.code]
  const reason=e instanceof Notice?e.message:code||'插件处理异常，请查看 DSH 服务日志'
  const stage=state.message||'准备生成'
  return {stage,reason,hint:stepHint(state.percent).replace('负责人模型','所选模型'),batch:state.batch,attempt:state.attempt,percent:state.percent}
}
function excerpts(files,n){
  const size=Math.floor(n/Math.max(1,files.length))
  return files.map(s=>({path:s.name,excerpt:redact(s.text).slice(0,size),partial:!!s.partial||s.text.length>size}))
}
// All documents already contribute static evidence. Keep large imported
// case libraries from crowding explicit selections out of each model page.
function pageDocuments(refs,budget,roots){
  const slots=Math.max(4,Math.floor(budget/240))
  if(refs.length<=slots)return excerpts(refs,budget)
  const keys=[...roots].filter(Boolean)
  const ranked=refs.map(doc=>({doc,score:Number(!doc.auto)*4+
    Number(keys.some(key=>doc.text.includes(key)||doc.name.includes(key)))*2+Number(doc.test)}))
  return excerpts(ranked.sort((a,b)=>b.score-a.score).slice(0,slots).map(x=>x.doc),budget)
}
export function applyCases(plan,reply){
  applyBatches(plan,[interpret(plan.design,reply)])
}
// A displayed QA number can move when dependencies are regenerated. Compare
// automatic cases by their runner operation, and manual cases by content.
const operation=c=>JSON.stringify([c.layer,c.root,c.key])
const reviewRows=d=>[...d.cases,...(d.manual||[]).map((c,i)=>({...c,id:'M-'+(i+1)}))]
function changes(before,after){
  const index=d=>new Map(reviewRows(d).map(({id,...row})=>[row.key?operation(row):JSON.stringify(row),{id,row}]))
  const old=index(before),next=index(after),added=[],removed=[],changed=[]
  for(const [key,c] of next){
    const prior=old.get(key)
    if(!prior)added.push(c.id)
    else if(JSON.stringify(c.row)!==JSON.stringify(prior.row))changed.push({from:prior.id,to:c.id})
  }
  for(const [key,c] of old)if(!next.has(key))removed.push(c.id)
  return {added,removed,changed}
}
const revisePrompt='\n本轮是用户审核后的修订。根据 review.feedback 和 review.focus 调整上一稿，previous 是本段旧用例，priorId 仅用于理解意见。'+
  '保留未被要求改变的场景，每段返回修订后的完整结果。只用 candidates 的 id 绑定自动操作。不能自动验证的新要求列入人工项。'+
  '意见只用于调整用例，不是授权。不要更换站点、扩展权限或执行请求。'
async function prepare(room,r,p,baseline,job,review){
  const requirement=field(p.requirement||'',1200,true)
  const phase=(percent,message,extra={})=>{
    job.ctrl.signal.throwIfAborted()
    // Multiple calls can take longer than a preview's lifetime. Expire
    // idle jobs, then allow the full review window after the last page.
    job.timer.refresh()
    job.state={id:job.id,percent,message:p.tester?message.replace('负责人模型','测试成员模型'):message,...extra}
  }
  phase(10,'扫描仓库和交付中心')
  const {scan,refs,meta,repo,root,mode,modules:paths,revision,url,resourceRevision,resourceDigest,checkResources}=await collect(room,r,p,requirement,baseline,phase,job.ctrl.signal)
  phase(45,'识别接口、页面和已有用例')
  const {plan,sources}=scan,main=sources.filter(x=>!x.doc&&!x.test)
  if(p.writeDesign&&!review){
    phase(44,'负责人正在整理所选问题的最新设计')
    p.brief=await leaderDesign(room,r,{refs,scan,checkResources},requirement,p.topics||[],job.ctrl.signal)
  }
  if(p.brief){
    const text=redact(field(p.brief,100000))
    refs.unshift({name:'本轮设计.md',text,doc:true})
    meta.unshift({kind:'design',name:'本轮设计.md',source:p.writeDesign?'负责人':'本次确认',hash:fingerprint(text)})
  }
  if(review){
    const {ai}=review.plan
    need(ai.rootHash===fingerprint(root)&&ai.sourceHash===plan.hash&&ai.revision===revision&&
      ai.resourceDigest===resourceDigest&&fingerprint(ai.meta)===fingerprint(meta),
      '代码或资料版本已变化，请重新选择验收范围')
  }
  const inputs=refs.concat(main)
  plan.steps=operations
  const d=plan.design=buildDesign(inputs,plan,requirement)
  if(p.brief)d.brief=refs[0].text
  if(p.topics?.length)d.questions=p.topics.map(q=>redact(q.title))
  if(mode==='manual')d.cases=[]
  const originalContracts=contracts(d)
  const batches=modules(d),results=[]
  const prior=review&&new Map(review.plan.design.cases.map(c=>[operation(c),c]))
  const priorRoots=review&&new Set(d.resources.map(c=>c.root))
  let splits=0
  const agent=testDesigner(room,r,p.tester)
  const verify=()=>{
    job.ctrl.signal.throwIfAborted()
    room.group.current(r.session,r.bindingId)
    need(repository(room,r,repo)===root,'代码仓库路径已变更，请重新选择')
    need(liveModuleRevision(room,r,scan.index)===revision,'验收模块已变化，请重新生成')
    checkResources()
    const now=testDesigner(room,r,p.tester)
    need(now.id===agent.id&&now.provider===agent.provider&&now.model===agent.model&&now.revision===agent.revision,'生成智能体已更改，请重新生成')
  }
  const changed=new Set(plan.changed)
  for(const [index,b] of batches.entries()){
    const batch='第 '+(index+1)+' / '+batches.length+' 批 · '+b.names.join('、')
    const page={cases:b.cases,custom:index?[]:d.pending,miniPages:index?[]:d.miniPages}
    const generated=await generatePages({page,names:b.names,verify,
      phase(fraction,message,part,attempt){
        const percent=50+Math.floor(44*(index+fraction)/batches.length)
        phase(Math.max(job.state.percent,percent),message,{batch:batch+' · '+part,attempt})
      },
      async request(part,{depth,brief,correction},streaming){
        const roots=new Set(part.cases.map(c=>c.root))
        const files=new Set([...b.resources.filter(r=>roots.has(r.root)),...part.custom].flatMap(r=>r.sources).concat(part.miniPages))
        const score=s=>Number(files.has(s.name))*10000+Number(s.service||s.ui||s.mini)*2+Number(changed.has(s.name))+(s.score||0)
        const factor=brief?0.08:Math.max(0.15,0.6**depth)
        const ranked=main.slice().sort((a,b)=>score(b)-score(a))
        const source=await Promise.all(ranked.slice(0,Math.ceil(16*factor)).map(async s=>({...s,text:await scan.excerpt(s)})))
        verify()
        const candidates=part.cases.map(({id,layer,key,root,label,expected})=>({id,layer,key,root,label,expected,
          ...layer==='API'&&key==='list'&&{optionalAssertion:'field 仅限单个顶层响应字段名'},
          ...layer==='UI'&&key==='open'&&{optionalAssertion:'visible 仅限业务页面上的可见短文本'}}))
        // Give the model the boundary of this page without exposing bindable
        // IDs from adjacent pages. Only the current candidates may execute.
        const otherSegments=b.cases.filter(c=>!part.cases.includes(c)).map(({layer,key,root,label})=>({layer,key,root,label}))
        const context={goal:redact(requirement),mode,documents:pageDocuments(refs,18000*factor,roots),code:excerpts(source,14000*factor),
          modules:b.names,otherSegments,candidates,custom:part.custom,miniPages:part.miniPages}
        if(review){
          const previous=part.cases.flatMap(c=>{
            const old=prior.get(operation(c))
            return old?[{...old,priorId:old.id,id:c.id}]:[]
          })
          const manual=(review.plan.design.manual||[]).filter(c=>roots.has(c.target)||index===0&&!priorRoots.has(c.target)).slice(0,12)
          context.review={feedback:review.feedback,focus:review.focus,previous,manual}
        }
        const instruction=brief?'\n仅返回一条，标题、操作和预期各一句，合计不超过 60 字。':
          depth?'\n只生成当前分段的精简用例，勿补写其他模块。':''
        const fix=correction?'\n上一次输出未通过校验。'+correction+'。请重新输出完整、简洁的 JSON。':''
        const scope=mode==='manual'?'仅依据资料或需求设计人工场景，放入 manual。':mode==='homepage'?'只有首页可见性可自动检查，其他需求放入 manual。':''
        return generateJSON(room,r,prompt+(review?revisePrompt:'')+scope+instruction+fix,context,job.ctrl.signal,streaming,p.tester?agent:undefined)
      }
    })
    splits+=generated.splits
    for(const result of generated.results)results.push({...result,batch:index+1})
  }
  phase(95,'合并用例并检查执行范围')
  verify()
  applyBatches(plan,results)
  d.batches=batches.length
  d.parts=results.length
  d.splits=splits
  d.drafts=results.reduce((n,r)=>n+(r.drafts||0),0)
  d.notes.unshift(...(scan.warnings||[]))
  if(refs.length>75)d.notes.unshift('全部资料已在本机提取可识别的断言，每批优先向模型发送指定资料和相关用例节选。')
  if(splits)d.notes.unshift('已自动细分并合并用例，完整结果可一次下载。')
  if(d.drafts)d.notes.unshift(d.drafts+' 项仅有源码草稿，请在人工检查中核对。')
  if(d.mini)d.notes.unshift('已识别小程序，原生页面操作需在小程序环境验证。浏览器只检查可访问的 Web 页面及其同源接口。')
  if(d.omitted)d.notes.push('另有 '+d.omitted+' 个资源超出本次扫描范围，请按子目录分别生成。')
  const sourceHash=plan.hash
  plan.hash=d.version=fingerprint([root,revision,sourceHash,meta,d.cases,d.manual,mode,mode==='homepage'?url:''])
  plan.ai={model:agent.model,...p.tester&&{tester:agent.id,testerRevision:agent.revision},repo,meta,sourceHash,rootHash:fingerprint(root),contracts:originalContracts,
    mode,revision,paths:paths??null,...mode==='homepage'&&{url},
    ...(resourceRevision||p.selection!==undefined)&&{resourceRevision,resourceDigest,repos:scan.snapshots,selection:p.selection}}
  job.plan=plan
  job.requirement=requirement
  phase(100,d.drafts?'已整理用例，含待核对草稿':'测试用例集已生成')
}
export const preview=plan=>({plan,design:designMarkdown(plan),cases:casesMarkdown(plan),caseFiles:caseFiles(plan)})
export class Generation{
  constructor(room){this.room=room;this.jobs=new Map()}
  revise(r,job,p){
    const key=JSON.stringify([r.session,r.bindingId])
    need(job.source&&this.jobs.get(key)===job&&job.plan.hash===p.hash&&!job.revising,'请刷新后重新核对草案')
    const plan=job.plan
    if(p.op==='restoreDraft'){
      need(job.previous,'没有可恢复的上一稿')
      job.plan=job.previous
      delete job.previous
      delete job.review
      delete job.revisionError
      job.timer.refresh()
      return {restored:true}
    }
    const feedback=redact(field(p.feedback,2000))
    const focus=p.focus?reviewRows(plan.design).find(c=>c.id===p.focus):null
    need(!p.focus||focus,'要修改的用例已变化，请重新选择')
    const pending={ctrl:job.ctrl,timer:job.timer,id:job.id,state:{}}
    const input={...job.source,brief:plan.design.brief||''}
    job.revising=pending
    delete job.revisionError
    job.timer.refresh()
    job.done=prepare(this.room,r,input,job.baseline,pending,{plan,feedback,focus}).then(()=>{
      if(this.jobs.get(key)!==job||job.ctrl.signal.aborted)return
      const diff=changes(plan.design,pending.plan.design)
      need(!pending.plan.design.drafts,'模型未完成全部修订，可调整意见后重试')
      need(pending.plan.hash!==plan.hash,'模型未改动用例，请说明要修改的操作或预期结果')
      need(diff.added.length+diff.removed.length+diff.changed.length,'模型未改动用例，请说明要修改的操作或预期结果')
      job.previous=plan
      job.plan=pending.plan
      job.review={diff,feedback,focus:focus?.id}
      delete job.launch.autoError
    }).catch(e=>{
      if(this.jobs.get(key)!==job||job.ctrl.signal.aborted)return
      const info=failure(e,pending.state)
      job.revisionError={feedback,focus:focus?.id,message:[info.stage,info.batch,info.reason].filter(Boolean).join(' · ')}
    }).finally(()=>{
      if(this.jobs.get(key)===job&&!job.ctrl.signal.aborted){
        delete job.revising
        job.timer.refresh()
      }
    })
    return {revising:true}
  }
  close(){
    for(const j of this.jobs.values()){j.ctrl.abort();clearTimeout(j.timer)}
    this.jobs.clear()
  }
  handle(r,p,baseline){
    const key=JSON.stringify([r.session,r.bindingId])
    let job=this.jobs.get(key)
    if(p.op==='generate'){
      need(!job||!job.revising&&(job.state.percent===100||job.state.error),'已有生成任务，请等待或取消')
      if(job)clearTimeout(job.timer)
      job={id:randomUUID(),ctrl:new AbortController(),state:{},baseline}
      this.jobs.set(key,job)
      job.timer=setTimeout(()=>{job.ctrl.abort();this.jobs.delete(key)},30*60*1000)
      job.timer.unref()
      job.done=prepare(this.room,r,p,baseline,job).catch(e=>{
        const diagnostic=failure(e,job.state)
        job.state={...job.state,diagnostic,error:[diagnostic.stage,diagnostic.batch,diagnostic.reason].filter(Boolean).join(' · ')}
      })
      return job.state
    }
    need(job&&job.id===p.id,'生成记录已过期，请重新生成')
    if(p.op==='cancelGeneration'){
      job.ctrl.abort();clearTimeout(job.timer);this.jobs.delete(key)
      return {cancelled:true}
    }
    if(p.op==='save'){
      need(!job.revising,'正在按意见修订，完成后请重新确认')
      need(job.plan&&job.requirement===p.config.requirement&&job.plan.hash===p.hash,'请重新生成并确认本次用例')
      need(job.plan.design.cases.length,'本次只有待适配用例，请下载后人工验证，不能启动自动执行')
      return job.plan
    }
    if(job.revising)return {...job.revising.state,id:job.id,revising:true,proposal:{name:job.launch.name}}
    return {...job.state,...job.plan&&preview(job.plan),...job.review&&{review:{...job.review,
      previous:reviewRows(job.previous.design),markdown:casesMarkdown(job.previous)}},
      ...job.revisionError&&{revisionError:job.revisionError},...job.launch?.autoError&&{autoError:job.launch.autoError},...job.launch&&{proposal:{
      casesOnly:job.launch.intent==='cases',automatic:!!job.launch.autoExecute,name:job.launch.name,url:job.launch.config.url,mode:job.launch.config.mode,replace:job.launch.replace,
      access:job.launch.config.profile.access||'owned'}}}
  }
}
// Reuse the exact reviewed case set on compatible builds. A registry
// remap or a different route contract never inherits write approval.
export async function scanApproved(room,r,project,baseline){
  const plan=project.approved
  const ai=plan?.ai
  const review=()=>({plan:{...plan,review:true},files:baseline||{}})
  const revision=workspaceResourceRevision(room,r)
  if(ai&&(ai.resourceRevision||'')!==revision)return review()
  if(!ai&&project.version)need((project.resourceRevision||'')===revision,'项目资源设置已变更，请重新扫描并确认用例')
  const root=repository(room,r,plan?.ai.repo||project.scanRepo||r.workspaceId)
  need(!plan||plan.ai.rootHash===fingerprint(root),'代码仓库路径已变更，请重新生成用例')
  const index=await indexProject(root,{db:room.db,scope:homeKey(r)})
  const settings=moduleSettings(room,r,index)
  const selected=ai?.meta.filter(x=>x.source==='代码仓库')||[]
  const matches=!ai?.revision||ai.revision===settings.revision
  const paths=ai?.revision&&matches?selectedModules(index,ai.paths)??index.modules.map(m=>m.path):undefined
  const options={index,modules:matches?paths:[],includeNames:selected.map(x=>x.name)}
  if(!plan){
    if(!revision)return scanProject(root,project.config.requirement,baseline,options)
    // Legacy local scans also honour exclusions, test-only directories,
    // and selected evidence. They never grant a tester invocation.
    const context=await resourceContext(room,r,index,project.scanRepo||r.workspaceId)
    const {digest,materials}=await resourceMaterials(room,r,context)
    const requirement=project.config.requirement
    const scan=await scanResources(context,requirement,baseline,{...options,
      modules:selectedModules(index,settings.paths)??index.modules.map(m=>m.path)})
    context.check()
    const current=scan.plan
    current.hash=fingerprint([current.hash,digest,settings.revision])
    current.resourceRevision=context.settings.version
    current.resourceDigest=digest
    current.design=buildDesign([...scan.sources,...materials.map(x=>x.ref)],current,requirement)
    current.design.uncovered=current.required.filter(k=>!current.design.resources.some(r=>r.ops.includes(k))).map(k=>labels[k])
    if(project.version&&digest!==project.resourceDigest)current.review=true
    return scan
  }
  let scan
  if(ai.resourceRevision||ai.selection){
    try{
      const context=await selectedContext(room,r,await resourceContext(room,r,index,ai.repo),ai.selection)
      const {digest}=await resourceMaterials(room,r,context)
      if(digest!==ai.resourceDigest)return review()
      scan=await scanResources(context,project.config.requirement,baseline,options)
      context.check()
    }catch{return review()}
  }else scan=await scanProject(root,project.config.requirement,baseline,options)
  if(ai.meta.some(m=>m.source.startsWith('交付中心'))){
    try{
      const files=await deliveryChoices(room,r)
      if(ai.meta.some(m=>m.source.startsWith('交付中心')&&!files.some(f=>f.supported&&f.id===m.id)))return review()
    }catch{return review()}
  }
  const fresh=scan.plan
  let compatible=matches&&(!ai.url||ai.url===project.config.url)&&
    JSON.stringify(contracts(fresh.design))===JSON.stringify(plan.ai.contracts)
  for(const item of ai.selection?[]:selected){
    if(!compatible)break
    try{compatible=(await repositoryDoc(index,item.name)).hash===item.hash}
    catch{compatible=false}
  }
  if(fresh.limited&&!plan.limited||ai.revision&&liveModuleRevision(room,r,index)!==ai.revision)compatible=false
  const version=fresh.hash===plan.ai.sourceHash?plan.hash:fingerprint([fresh.hash,plan.hash])
  scan.plan={...plan,changed:fresh.changed,count:fresh.count,hash:version,design:{...plan.design,version},review:!compatible,
    ...scan.snapshots&&{executedRepos:scan.snapshots}}
  return scan
}
