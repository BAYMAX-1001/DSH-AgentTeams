import {randomUUID} from 'node:crypto'
import {need,Notice,field} from './store.js'
import {buildDesign,contracts,designMarkdown,casesMarkdown} from './browser-design.js'
import {scanProject} from './browser-project.js'
import {collect} from './browser-inputs.js'
import {repository} from './browser-locations.js'
import {fingerprint} from './workspace-knowledge.js'
import {generateJSON,leader,redact,ResponseFormatError} from './team-generation.js'
import {modules,interpret,applyBatches,PlanFormatError} from './browser-scenarios.js'
import {operations} from './browser-journey.js'

const prompt='AT_QA_PLAN_V2\n结合所选设计文档、实现和原用例独立设计中文回归场景，说明操作和预期。按本批业务模块覆盖正常、异常与边界。'+
  '返回 {"cases":[{"title":"标题","steps":["操作"],"expected":"预期","layer":"API 或 UI"}],"manual":[]}。'+
  '可验证的场景附加 candidates 中唯一的 id，或仅用 target 精确引用已有 GET 路径（例如 GET /api/items）。不重复使用 id。'+
  '仅 API list 可以附加 field（响应顶层字段），仅 UI open 可以附加 visible（页面短文本）。不要填写无关字段。'+
  '超出原有操作的场景可不填 id，放入 manual，格式同 cases。小程序原生操作、自定义业务请求和不能自动断言的场景都应保留为人工用例。'+
  '资料不足时注明待核对。禁止编造接口、权限、凭据或执行代码。每个场景最多三步。'
const stepHint=percent=>percent<=10?'检查所选仓库是否存在、可读，重新识别项目。':
  percent<=30?'核对文档版本、格式和大小，重新选择出错的资料。':
  percent<=45?'检查项目模块、负责人模型和团队绑定。':
  percent<95?'保留当前资料后可重试，或减少资料、缩小需求范围、更换负责人模型。':'核对执行范围和代码版本后重新生成。'
function failure(e,state){
  const code=({ENOENT:'文件已移动或不存在',EACCES:'没有读取权限',EPERM:'没有访问权限',EBUSY:'文件正在被占用'})[e?.code]
  const reason=e instanceof Notice?e.message:code||'插件处理异常，请查看 DSH 服务日志'
  const stage=state.message||'准备生成'
  return {stage,reason,hint:stepHint(state.percent),batch:state.batch,attempt:state.attempt,percent:state.percent}
}
function excerpts(files,n){
  const size=Math.floor(n/Math.max(1,files.length))
  return files.map(s=>({path:s.name,excerpt:redact(s.text).slice(0,size),partial:s.text.length>size}))
}
export function applyCases(plan,reply){
  applyBatches(plan,[interpret(plan.design,reply)])
}
async function prepare(room,r,p,baseline,job){
  const requirement=field(p.requirement||'',1200,true)
  const phase=(percent,message,extra={})=>{
    job.ctrl.signal.throwIfAborted()
    job.state={id:job.id,percent,message,...extra}
  }
  phase(10,'扫描仓库和交付中心')
  const {scan,refs,meta,repo,root}=await collect(room,r,p,requirement,baseline,phase)
  phase(45,'识别接口、页面和已有用例')
  const {plan,sources}=scan,main=sources.filter(x=>!x.doc&&!x.test)
  const inputs=refs.concat(main)
  plan.steps=operations
  const d=plan.design=buildDesign(inputs,plan,requirement)
  const originalContracts=contracts(d)
  const batches=modules(d),results=[],recoveries=[]
  const agent=leader(room,r)
  const verify=()=>{
    job.ctrl.signal.throwIfAborted()
    room.group.current(r.session,r.bindingId)
    need(repository(room,r,repo)===root,'代码仓库路径已变更，请重新选择')
    const now=leader(room,r)
    need(now.id===agent.id&&now.provider===agent.provider&&now.model===agent.model,'负责人模型已更改，请重新生成')
  }
  const documents=excerpts(refs,18000)
  const changed=new Set(plan.changed)
  for(const [index,b] of batches.entries()){
    const files=new Set(b.resources.flatMap(r=>r.sources))
    const score=s=>Number(files.has(s.name))*8+Number(s.service||s.ui||s.mini)*2+Number(changed.has(s.name))
    const source=main.slice().sort((a,b)=>score(b)-score(a)).slice(0,16)
    const candidates=b.cases.map(({id,layer,key,root,label,expected})=>({id,layer,key,root,label,expected}))
    const context={goal:redact(requirement),documents,code:excerpts(source,14000),modules:b.names,candidates,
      custom:index?[]:d.pending,miniPages:index?[]:d.miniPages}
    const batch='第 '+(index+1)+' / '+batches.length+' 批 · '+b.names.join('、')
    const progress=n=>50+Math.floor(44*(index+n)/batches.length)
    let correction=''
    for(let attempt=1;attempt<=2;attempt++){
      verify()
      const info={batch,attempt}
      const msg=attempt===1?'负责人模型正在设计测试场景':'模型正在纠正格式'
      phase(progress(attempt===1?0:0.6),msg,info)
      try{
        const reply=await generateJSON(room,r,prompt+correction,context,job.ctrl.signal,()=>{
          if(job.state.message===msg)phase(progress(attempt===1?0.3:0.75),'接收模型返回的用例',info)
        })
        phase(progress(attempt===1?0.5:0.9),'校验用例字段和执行范围',info)
        results.push(interpret(b,reply))
        break
      }catch(e){
        if(!(e instanceof PlanFormatError||e instanceof ResponseFormatError)||attempt===2)throw e
        recoveries.push(batch+' · '+e.message+'，已自动纠正。')
        correction='\n上一次输出未通过校验。'+e.message+'。请重新输出完整、简洁的 JSON，不确定的场景保留为人工检查。'
      }
    }
  }
  phase(95,'合并用例并检查执行范围')
  verify()
  applyBatches(plan,results)
  d.notes.unshift(...recoveries,...(scan.warnings||[]))
  if(d.mini)d.notes.unshift('已识别小程序，原生页面操作需在小程序环境验证。浏览器只检查可访问的 Web 页面及其同源接口。')
  if(d.omitted)d.notes.push('另有 '+d.omitted+' 个资源超出本次扫描范围，请按子目录分别生成。')
  const sourceHash=plan.hash
  plan.hash=d.version=fingerprint([root,sourceHash,meta,d.cases,d.manual])
  plan.ai={model:agent.model,repo,meta,sourceHash,rootHash:fingerprint(root),contracts:originalContracts}
  job.plan=plan
  job.requirement=requirement
  phase(100,'测试用例集已生成')
}
export const preview=plan=>({plan,design:designMarkdown(plan),cases:casesMarkdown(plan)})
export class Generation{
  constructor(room){this.room=room;this.jobs=new Map()}
  close(){
    for(const j of this.jobs.values()){j.ctrl.abort();clearTimeout(j.timer)}
    this.jobs.clear()
  }
  handle(r,p,baseline){
    const key=JSON.stringify([r.session,r.bindingId])
    let job=this.jobs.get(key)
    if(p.op==='generate'){
      need(!job||job.state.percent===100||job.state.error,'已有生成任务，请等待或取消')
      if(job)clearTimeout(job.timer)
      job={id:randomUUID(),ctrl:new AbortController(),state:{}}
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
      need(job.plan&&job.requirement===p.config.requirement&&job.plan.hash===p.hash,'请重新生成并确认本次用例')
      need(job.plan.design.cases.length,'本次只有待适配用例，请下载后人工验证，不能启动自动执行')
      return job.plan
    }
    return {...job.state,...job.plan&&preview(job.plan)}
  }
}
// Reuse the exact reviewed case set on compatible builds. A registry
// remap or a different route contract never inherits write approval.
export async function scanApproved(room,r,project,baseline){
  const plan=project.approved
  const root=repository(room,r,plan?.ai.repo)
  need(!plan||plan.ai.rootHash===fingerprint(root),'代码仓库路径已变更，请重新生成用例')
  const scan=await scanProject(root,project.config.requirement,baseline)
  if(!plan)return scan
  const fresh=scan.plan
  const compatible=JSON.stringify(contracts(fresh.design))===JSON.stringify(plan.ai.contracts)&&
    plan.ai.meta.filter(x=>x.source==='代码仓库').every(x=>fingerprint(scan.sources.find(s=>s.name===x.name)?.text??null)===x.hash)
  const version=fresh.hash===plan.ai.sourceHash?plan.hash:fingerprint([fresh.hash,plan.hash])
  scan.plan={...plan,changed:fresh.changed,count:fresh.count,hash:version,design:{...plan.design,version},review:!compatible}
  return scan
}
