import {instruction} from './delegation-scope.js'
import {environments,environmentName,publishVerb,publicationClause,publicationOrder,publicationState,
  mergePublication,publicationRule,publicationSummary} from './publication.js'

// These are ceilings on an existing assignment. A matching verb never
// creates work or overrides the team, tool, or host permission checks.
const verbs={
  commit: /提交(?:代码|变更|改动|修改|到(?:本地|仓库))?|签入|\bcommit\b/iu,
  push: /推送|推到(?:远端|远程|仓库)|推代码|\bpush\b/iu,
  publish: publishVerb,
  share: /外发|上传|对外(?:发送|分享|操作|传输)|(?:发送|发给|转发)(?:给)?(?:客户|外部|第三方|他人|其他人|邮箱|群|邮件)|发送邮件|\b(?:upload|send|email|share)\b/iu
}
const labels={repair:'本地修复',commit:'提交',push:'推送',publish:'发布',share:'外发'}
const external=Object.keys(verbs)
const negative=/(?:不要|不用|不可以|不许|不准|不得|不能|不允许|禁止|严禁|别|勿|不|暂停|停止|取消|撤销|撤回)(?:再|去|继续|直接|自动|正式|对外|擅自|进行|执行|任何|向远端|到生产|代码|本地|远端|远程|git)*$|\b(?:do not|don't|never|no)(?:\s+git)?\s*$/iu
const localOnly=/^(?:你|今天|现在|还是|这次|本次|先|就|只需|请)*(?:改|修|修改|修复)(?:完|好)(?:代码|问题)?(?:了|后|以后|之后)?(?:就|先|后|立刻|马上)*(?:停(?:下|手|止)?|到此为止|别继续)(?:吧|了)?$|(?:只|仅)(?:可(?:以)?|允许|能|准|限)?(?:在|做|进行|改)?本地|(?:只|仅)(?:允许)?修复?(?:并(?:验证|测试|自测))?(?=不|$)|\blocal only\b/iu
const repair=/(?:修复|修正|修好|改代码|修改代码|本地(?:修|改)|直接改|\bfix\b)/iu
const indirect=/[？?]|吗$|(?:能否|是否|可否|要不要|需不需要|能不能|可不可以|请问|为何|怎么|如何|解释|例如|举例|假如|假设|转述|引用|建议|讨论|示例|有人说|听说|说过|他说|她说|描述|文案|不同意|不是让|并非|没有让|如果|考虑|模拟|演示)/u
const restricted=/(?:未经|等(?:待)?我|必须经|需要我|先问我|经我|我(?:批准|同意|确认)后|审批后|批准后|确认后|审核后)/u
const report=/(?:检查|查询|确认|查看|分析|核实|排查|审查|审阅|研究|核对|阅读|评估|准备|编写|拟定|验证|显示|说明|列出|审计|历史|查看|记录|报告|已完成|已经|之前|成功|失败|示例|日志|计划|方案|说明|文档|策略|风险|状态|清单|步骤|版本|脚本|命令|流程|权限|问题|原因|测试用例|\b(?:review|inspect|check|report|status|history|log)\b)/iu
const split=text=>text.split(/[，,。；;！!\n]|但(?:是)?/u).map(s=>s.trim()).filter(Boolean)
const compact=s=>s.replace(/\s+/gu,'')
// A diagnostic question about a completed release is not a request
// to deploy. Strip only the past-event verb; a subsequent command in
// the same clause must still pass the target and approval checks.
const priorRelease=/^((?:请|帮我)?(?:解释|说明|分析|排查|核实|查一?下|看看)?(?:一下)?(?:为什么|为何|怎么)(?:上次|刚才|昨天|这次|刚刚)?)(?:发布|部署|上线)(?=(?:了)?(?:之|以)?后)/u
const operational=s=>s.replace(priorRelease,'$1').replace(/提交(?:验收|记录|结果|清单|报告|证据|方案|工单|表单|申请|文档|回执|交付|材料|请求|反馈|作业|时间|历史|说明|摘要)|发布(?:说明|文档|日志|记录|计划|流程|状态|策略|清单|历史|备注)|部署(?:说明|文档|日志|记录|计划|流程|状态|策略|清单|历史)|(?:发布|部署|提交|推送|上传)(?:的)?(?:是否|失败|异常|原因|问题|风险)|\b(?:git log|commit (?:message|history)|release notes?)\b/giu,'')
const grantPrefix=/^(?:(?:请|你|我|现在|可以|允许|同意|批准|授权|确认|执行|进行|直接|立即|帮我|先|再|并且|并|且|然后|最后|随后|接着|同时|自动|本地|远端|远程|代码|正式|对外|完成|修复|修好|修正|验证通过|测试通过|通过|之后|以后|后|再将|把|git|\s))*$/iu
const affirmative=/^(?:请|现在)?(?:我)?(?:同意|批准|授权|允许|确认|可以)(?:了)?(?:继续|开始|恢复|执行|进行)?(?:本地)?(?:修复?|修改|修正|改代码)(?:了|吧)?$/u

// For splitting mixed requirement messages only. Never use a stripped
// clause as evidence of a permission grant.
export function operationClause(text){
  const s=compact(text).replace(/^(?:但(?:是)?|并且|同时|且|请|现在)+|[。！!]$/gu,'')
  return affirmative.test(s)||localOnly.test(s)||publicationClause(s)||/^(?:恢复|继续)(?:本地)?(?:修复|修正|修改)$/u.test(s)||
    external.some(key=>{
      const hit=verbs[key].exec(s)
      return hit&&(negative.test(s.slice(0,hit.index))||grantPrefix.test(s.slice(0,hit.index)))
    })
}

export function operationOrder(raw,allow=true){
  const text=instruction(raw)
  // Trimming quoted or forwarded material is valid for imposing a ceiling,
  // never for extracting an affirmative command from the remainder.
  const grants=allow&&text===raw.trim()&&raw.length<=2000&&!indirect.test(raw)&&
    !/[“”「」『』‘’"'\x60]|(?:同事|负责人|用户|成员|客户|对方|系统)(?:说|要求|回复)|(?:原文|原话|日志|记录|要求是)[：:]/u.test(raw)
  const actions={}
  const clauses=split(text).map(operational).filter(s=>!indirect.test(s))
  for(const s of clauses){
    const body=compact(s)
    if(localOnly.test(body)||/\blocal only\b/iu.test(s))for(const key of external)actions[key]='deny'
    if(grants&&repair.test(s)&&!restricted.test(s)&&!/(?:不|别|勿|禁|暂停|取消|撤销|停止|只读|方案|原因是|为什么|失败|记录|计划|曾经|已修复)/u.test(s))
      actions.repair='allow'
    let forbidden=false
    for(const part of s.split(/、|以及|并且|并|然后|再(?=发|提|推|部|外|上)|或|和|及|且/gu)){
      for(const key of external){
        if(key==='publish')continue
        const hit=verbs[key].exec(part)
        if(!hit)continue
        const prefix=part.slice(0,hit.index)
        if(negative.test(compact(prefix))||negative.test(prefix))forbidden=true
        if(forbidden||/(?:禁止|不允许|不可以|不得|已撤销|先暂停)$/u.test(part))actions[key]='deny'
        else if(restricted.test(s))actions[key]='pending'
        else if(grants&&actions[key]!=='deny'&&(grantPrefix.test(prefix)||/^(?:允许|同意|授权|批准|请|可以)(?:将|把)/u.test(prefix))&&
          !report.test(part.slice(hit.index+hit[0].length)))actions[key]='allow'
      }
    }
  }
  const publication=publicationOrder(clauses,{grants,negative,report})
  if(publication&&actions.publish!=='deny'){
    actions.publish=publicationState(publication)
    actions.publication=publication
  }
  if(Object.keys(actions).length)return actions
}

export function scopeCommand(raw,actions){
  if(!actions||!external.some(k=>actions[k]))return
  const parts=split(raw)
  // A new request with an unrelated objective must not change the active
  // assignment. Only explicit limits or a short approval may amend it.
  const limit=external.some(k=>actions[k]&&actions[k]!=='allow')||actions.publication?.some(r=>
    r.state!=='allow'||r.tests||r.target&&(/(?:仅|只|改为|改到|改成)/u.test(raw)||parts.every(operationClause)))
  if(!limit&&(!parts.every(operationClause)||!/^(?:请)?(?:我)?(?:允许|批准|同意|授权|可以|确认)/u.test(raw)))return
  const first=parts.find(p=>external.some(k=>verbs[k].test(p)))
  const name=first?.match(/^([\p{Script=Han}a-zA-Z0-9_-]{2,40}?)(?:先|暂时)?(?:不要|别|不许|禁止|暂停|取消|撤销|撤回)/u)?.[1]
  const stopTopic=name&&!environments(name).length&&!/^(?:还是|今天|现在|请|你|先|这次|本次|本轮|当前|暂时|代码|后续|原计划|修复后|修复完成后|完成后)+$/u.test(name)?name:undefined
  return {kind:'scope',actions,question:false,...stopTopic&&{stopTopic}}
}

// Keep only explicit decisions on disk. An unspecified external action
// always needs separate authorization on a scoped request.
export function operationScope(changes){
  const directives={}
  let publication
  // A target can temporarily disappear from the active set (a test-only
  // window, local work only, a different deployment). Keep its obligations,
  // never its approval or evidence. Restoring that target must re-check both.
  const gates=new Map()
  for(const {publication:rules,...change} of changes){
    Object.assign(directives,change)
    if(!change.publish)continue
    publication=rules?.length?mergePublication(publication,rules):undefined
    if(!publication)continue
    publication=publication.map(rule=>{
      const gate=gates.get(rule.target)
      if(gate?.tests&&!rule.tests)rule={...rule,tests:true,testTarget:gate.testTarget}
      if(gate?.confirmation&&rule.state==='allow'&&!rule.approved)
        rule={...rule,state:'pending',confirmation:true}
      if(rule.tests||rule.confirmation||gate)gates.set(rule.target,{
        tests:rule.tests,testTarget:rule.testTarget,confirmation:rule.confirmation||gate?.confirmation&&!rule.approved
      })
      return rule
    })
    directives.publish=publicationState(publication)
  }
  if(!Object.keys(directives).length)return
  const actions={...Object.fromEntries(external.map(k=>[k,'pending'])),...directives}
  const parts=[]
  for(const state of ['allow','deny','pending']){
    const keys=Object.keys(labels).filter(k=>directives[k]===state&&!(k==='publish'&&publication&&state!=='deny'))
    if(!keys.length)continue
    const names=keys.map(k=>labels[k]).join('、')
    parts.push(names+({allow:'已允许',deny:'已禁止',pending:'待批准'})[state])
  }
  if(publication&&directives.publish!=='deny')parts.push(publicationSummary(publication))
  return {actions,...publication&&{publication},message:parts.join(' · ')}
}

// Only the task classifier may ignore these descriptive uses. Never
// derive a publication grant from a research topic or a past incident.
const description=s=>s
  // Remove the noun or past-tense modifier alone. Any later action
  // (including in the same clause) must still pass the publication gate.
  .replace(/^((?:请|帮我)?(?:只读)?(?:调研|统计|整理|翻译|汇总|摘录|梳理|搜集|收集|比较|对比|总结|撰写|查询|查看)[^，。；\n]{0,64}?)发布(?=情况|数量|日期|时间|次数|会(?:纪要|的|资料|内容|记录|报道|$)|的(?:公告|通知|新闻|版本|通告|文章|消息))/u,'$1')
  .replace(/((?:产品|新品|手机|新机|汽车|品牌|游戏|软件|技术|新闻))发布(?=会(?:[的上中后前、]|$|现场|纪要|报道|内容|记录|资料)|情况|日期|时间)/gu,'$1')
  .replace(/^((?:请|帮我)?(?:诊断|分析|排查|调查|调研|核查|确认|定位|解释)(?:一下)?(?:昨天|上次|上周|刚才|此前|之前|刚刚|已经))(?:发布|部署|上线)(?=(?:了)?(?:之|以)?后)/u,'$1')

function operationParts(node){
  const body=[node.duty,node.task||node.text,node.replay?.note,...(node.acceptance||node.spec?.acceptance||[]),...(node.tools||[])]
    .filter(Boolean).join('\n')
  const actions=[]
  for(const part of split(operational(body)).map(description)){
    for(const key of external){
      const hit=verbs[key].exec(part)
      if(!hit)continue
      const before=part.slice(0,hit.index)
      if(negative.test(compact(before))||negative.test(before)||/(?:禁止|不要|不得|勿)(?:修改|转派|写入|运行命令)(?:[、或](?:修改|转派|写入|运行命令))*[或、]$/u.test(before))continue
      if(key==='publish'&&/^发布(?:建议|报告|草案)$/u.test(part))continue
      if(/^(?:只读)?(?:核实|核查|排查|查看|查询|检查|分析|评估|审查|复核|核对|调查|阅读|定位|验证|确认)/u.test(before)&&
        !/(?:并|再|然后|后|且|同时|需要|请|执行|进行|直接)$/u.test(before))continue
      actions.push({key,part})
    }
  }
  return actions
}
export function taskOperations(node){
  return [...new Set(operationParts(node).map(a=>a.key))]
}
export function publicationTargets(node){
  return [...new Set(operationParts(node).filter(a=>a.key==='publish').flatMap(a=>environments(a.part)))]
}

export function operationBlock(scope,node,check){
  if(!scope||!node)return
  const operations=taskOperations(node)
  const keys=operations.filter(key=>scope.actions[key]!=='allow')
  const denied=keys.filter(key=>scope.actions[key]==='deny')
  if(denied.length)return {denied:true,message:'用户已禁止'+denied.map(key=>labels[key]).join('、')}
  if(operations.includes('publish')&&scope.publication){
    const targets=publicationTargets(node)
    if(!targets.length&&scope.chosenTarget)targets.push(scope.chosenTarget)
    if(targets.length!==1)return {denied:false,message:'发布目标不明确，请指定唯一的目标环境'}
    const target=targets[0],rule=publicationRule(scope.publication,target)
    if(rule?.state==='deny')return {denied:true,message:'用户已禁止发布到'+environmentName(target)}
    if(!rule)return {denied:false,message:environmentName(target)+'发布尚未获准，请核对目标环境'}
    if(rule.state!=='allow')return {denied:false,message:environmentName(target)+'发布前等待你确认'}
    const reason=check?.(rule,node)
    if(reason)return {denied:false,message:reason}
  }
  if(keys.length)return {denied:false,message:(scope.actions.publish==='deny'?'用户已禁止发布，':'')+keys.map(key=>labels[key]).join('、')+'尚未获准，等待明确授权'}
}
