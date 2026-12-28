import {diagnosisClaim,inquiryAnswered,plainResult} from './summary-measures.js'
import {identifierClaim} from './summary-identifiers.js'
import {causeQuestion,uncertainCause,unconfirmed} from './summary-findings.js'
import {documentCandidate,documentCheck,isDocument,requestedEndpoints,countEndpoints} from './delivery-check.js'

// Guard obvious sensitive instructions before sharing anything with a new
// member. Tool restrictions apply independently of this conservative check.
export const sensitive=/(?:密码|私钥|密钥|口令|验证码|凭据|身份证|银行卡|敏感资料|机密|对外发送|发送邮件|发邮件|发消息给|付款|支付|转账|下单|删除文件|清空目录|正式发布|部署|上线|推送代码|合并代码|\b(?:password|credential|secret|api[_ -]?key|access[_ -]?token|deploy|publish|git\s+(?:push|commit)|send\s+(?:an?\s+)?(?:email|message))\b)/i

// Presentation only. This classifier never grants a tool, launches a job,
// approves a plan, or supplies a missing leader/user verdict.
const manual=/等我|我来(?:确认|核对|验收|审核)|我(?:确认|验收|审核)|(?:人工|手动|用户|本人)(?:确认|验收|审批|核验|审核)|请我|等.{0,6}确认|先.{0,4}确认|待确认|问过我|先问我|逐步|多步计划|审批|批准|审核|评审|验收|别自动|不要自动|\b(?:approval|manual review|wait for me)\b/iu
const restricted=/生产(?:环境|库)|线上(?:环境|服务)|外发|发给|发送|转发给|上传|汇款|清空|删掉|下架|下发|删除|回滚|迁移|重启|授权|开通|提权|令牌|提交|合并代码|推送|发布|付款|支付|部署|上线|下单|安装|启动|执行脚本|运行命令|\b(?:git\s+(?:push|commit|merge)|publish|deploy|delete|install|restart|execute)\b/iu
const change=/开发|修复|修好|修正|实现|改动|改好|改一下|改写代码|改代码|帮我改|修改|更改|改成|更新|新增|重构|编写.{0,8}(?:代码|程序|脚本)|\b(?:implement|fix|modify|update|refactor)\b/iu
const check=/运行|执行(?:命令|脚本|程序|检查|用例)|跑一下|跑一遍|回归|测试|自测|验证|调试|\b(?:run|test|verify|debug)\b/iu
const other=/登录|配置|写文件|写入|保存到|设置|调用|\b(?:login|configure|write)\b/iu
const information=/介绍|解释|讲解|说明(?!书|文档)|科普|怎么看|有什么|为什么|为何|是什么|有何|有哪些|多少|如何|怎样|怎么样|怎么理解|谁是|是谁|优缺点|优势|劣势|优劣|区别|对比|比较|评价|评论|锐评|点评|请问|吗[？?]?$|呢[？?]?$|\b(?:explain|compare|describe|why|what is|how does)\b/iu
const research=/资料查询|资料整理|查找|查询|查一?下|搜一?下|搜集|收集|梳理|调研|分析|整理.{0,30}(?:资料|清单)|研究一下|\b(?:research|look up)\b/iu
const document=/文章|文案|短文|故事|小说|诗歌|撰写|写一(?:篇|首|段|份|封)|写个|写下|写作|创作|润色|翻译|摘要|总结|概括|研究报告|分析报告|(?:写|整理|输出|生成|编制|起草|制作|提供|给出).{0,36}(?:文档|说明|手册|指南|方案|简报|报告|清单|纪要|稿件|教程|表格|文件|\.md\b)|\b(?:summari[sz]e|translate|draft)\b/iu
const investigate=/排查|定位|调查|查明|查清|只读核查|核对.{0,30}(?:依据|差异|原因)|查找.{0,16}(?:根因|原因)|\b(?:diagnose|investigate)\b/iu
const caseDocument=/(?:编写|撰写|写|设计|生成|提供|补交|输出|交付|整理|制定|编制|给出|创建)[^。！？\n]{0,80}?(?:测试|回归)用例/u
const runCase=/(?:执行|启动|跑|运行|验证|调试)(?:一下|一遍|一轮|这些|全部|上述|所有|该)?(?:测试|回归)?用例|(?:用例|并|再|后|然后|接着|同时)(?:直接|自动|立即|一起)?(?:执行|跑)/u
const fileRequested=/(?:生成|写入|保存|交付|提供|输出|导出|创建).{0,45}(?:文件|附件|下载|\.md\b|\.docx?\b|\.pdf\b|\.xlsx?\b|Word\b|PDF\b|Excel\b)|deliverables[\\/]/iu
const unresolved=/待(?:你|您|用户|人工|补充|确认|审批|核实|修复|验证)|需要(?:你|您|用户|人工)|请(?:先|你|您|用户)?(?:确认|补充|提供|选择|批准|授权|决定|验收)|能否提供|无法(?:完成|核实|继续|获取|确认|判断|验证|访问|执行)|证据(?:不足|不完整|缺失|冲突)|缺乏依据|仍需(?:确认|核对|提供|补充|验证)|做不到|已中止|未(?:完成|通过|交付|执行|验证|获授权|能确认)|缺少.{0,8}(?:权限|授权|证据|资料|数据)|权限不足|尚未|结论(?:冲突|不一致)|(?:测试|自测|验证|回归)(?:未通过|失败)|是否(?:继续|同意|批准)|^(?:收到|知道了|明白|好的|已委派|已安排|已记录|记下来了|稍等|完成了?|已完成|已交付|通过|没问题|ok)[。！!…]*$/iu
const claimedAction=/(?:已经?|实际|成功)(?:执行|操作|完成)?(?:了)?(?:修改|变更|修复|写入|提交|发布|部署|推送|登录|删除|外发|付款|发送|重启|运行|执行测试)/u
const reportedTest=/(?:回归|测试|自测|用例|验证|pytest|node --test|npm test).{0,32}(?:通过|成功|一致|\bpassed\b)/iu
const partialTest=/(?:回归|测试|自测|用例|验证).{0,32}(?:部分通过|没(?:有)?(?:全部|完全)?通过|不通过|未通过|[1-9]\d*\s*(?:项|个)?失败|(?<!\d)0\s*(?:项|个)?通过)|\b[1-9]\d*\s+failed\b/iu
const privateValue=/(?:密码|令牌|密钥|口令|验证码|凭据|token|password|secret)\s*(?:为|是|[:=：])\s*[\w@!$.-]+|bearer\s+\S+|sk-[a-zA-Z0-9_-]{8,}/iu

// Remove narrowly scoped prohibitions and noun phrases, never a following
// clause. “介绍登录原理，然后登录” still contains an actual login request.
function actions(text){
  // An explanation of something that already happened is not a command.
  // Keep the rest of the sentence so "然后发布" remains restricted.
  text=text.replace(/((?:为什么|为何|分析|解释|讲解|说明|请问)(?:一下)?(?:正式|版本|项目|系统|网站|应用|产品)?)发布(?=后|以后|之后|的?(?:流程|机制|步骤|原理|失败|问题))/gu,'$1')
    .replace(/^(\s*(?:版本|项目|系统|网站|应用|产品)?)发布(?=(?:后|以后|之后)[，, ]*(?:为什么|为何))/u,'$1')
  if(caseDocument.test(text)&&!runCase.test(text))text=text.replace(/(?:回归|单元|集成|自动化)?(?:测试|回归)用例/gu,'用例')
  return text.replace(/(?:不(?:要|得|用|需|许|可|必)?|无需|禁止|勿|别)(?:再|去|进行|实际)?(?:修改|改动|改代码|写入|修复|执行|运行|部署|上线|测试|验证|提交|登录|发布|外发|对外操作)/gu,'')
    .replace(/(?:自动化|单元|集成|端到端|性能|回归)?测试(?=的?(?:原理|方法|优缺点|优劣|优势|劣势|区别|方案|指南|流程|概念|框架|作用|意义|策略|工具|用例设计))|(?:登录|验证|运行|配置|实现|开发|部署|上线|修改|修复)(?=的?(?:原理|方式|机制|过程|流程|思路|建议|方案|指南|方法|失败|问题|异常|报错|历史|原因|风险|步骤|优缺点|优劣|区别))|(?:账号|身份|双重|双因素)验证/gu,'')
}
const risky=t=>manual.test(t)||sensitive.test(t)||restricted.test(t)||privateValue.test(t)
// Used by completion only, never by routing, delegation or authorisation.
// Require one reporting request and reject imperatives in its object.
function resultInquiry(text){
  const s=text.trim().replace(/^(?:麻烦|请问|请)?(?:帮我)?(?:只需|仅需|只)?/u,'').replace(/[。！？?]$/u,'')
  // Statistics must be a single read-only request. Classifying an
  // inquiry does not certify any numbers, group coverage or operations.
  const stats=/^(?:分别|各自)?统计(?:一下)?([\p{L}\p{N}._ -]{1,64})(?:[，,](?:只|仅)(?:给|要|需|列出)(?:数字|结果|数量))?$/u.exec(s)
  if(stats&&!change.test(s)&&!check.test(s)&&!other.test(s)&&!risky(s)&&!document.test(s)&&!fileRequested.test(s)&&
    !/执行|跑|先|并|再|同时|然后|接着|生成|创建|写|保存|制作|导出到|操作|触发|请|重试/u.test(stats[1]))return 'statistics'
  const question=/(?:结果|情况|进度)(?:如何|怎样|怎么样|是什么)$|(?:验证|回归|单测|测试)(?:是否通过|通过了吗)$/u.test(s)
  const report=question?'查询'+s.replace(/(?:如何|怎么样|怎样|是什么)$/u,'').replace(/(?:是否通过|通过了吗)$/u,'结果'):s
  const match=/^(说明|查询|汇报|汇总|列出|描述|查看|统计)(?:一下)?([\p{L}\p{N}._ -]{0,48}?)(测试|回归|单测|验证|修复)?的?(耗时|用时|结果|情况|进度|问题)$/u.exec(report)
  if(!match)return
  const [,,label,target,what]=match
  const object=label.replace(/测试环境/gu,'')
  if(change.test(object)||check.test(object)||other.test(object)||/执行|跑|实测|必测|先|并|再|同时|然后|接着|生成|创建|完成|进行|确保|要求|实际|开始|必须|马上|立刻|给我|导出到|提供|上传|操作|触发|请|去|重试|务必|补测|重测|做一?下/u.test(object))return
  if(!target)return
  if(what==='问题')return
  if(what==='耗时'||what==='用时')return 'elapsed'
  return target==='修复'?'repair':'tests'
}
// Only a single question about an existing result can name production
// without requesting an operation. Never use this exception for delegation.
const completionRisk=(text,inquiry)=>risky(actions(inquiry==='tests'&&resultInquiry(text)==='tests'?
  text.replace(/生产环境|线上环境/gu,''):text))
function classify(text){
  const action=actions(text),doc=document.test(text)||caseDocument.test(text)||
    /(?:交付|补交|创建|编写).{0,40}(?:清单|文档|手册|文件|报告|\.md\b)/iu.test(text)||
    /^(?:请|麻烦|帮我|请帮我)?(?:生成|制作|交付|输出|导出|提供|创建).{0,32}\b(?:pdf|word|docx?|excel|xlsx?|[ct]sv|pptx?)\b/iu.test(text)
  if(change.test(action)||check.test(action))return 'development'
  if(investigate.test(action))return 'diagnosis'
  if(doc)return 'document'
  if(information.test(text))return 'answer'
  if(research.test(text))return 'research'
  return 'unknown'
}

export function informational(request){
  if(!request||request.length>4000||risky(actions(request))||other.test(actions(request)))return false
  return ['answer','research','document'].includes(classify(request))||!!resultInquiry(request)
}

// This permits closing a conceptual explanation only. The raw sensitive
// match still prevents forwarding the response or starting another job.
export function loginExplanation(request,text){
  return /登录(?:的)?(?:原理|流程|机制)/u.test(request)&&informational(request)&&
    !privateValue.test(text)&&!sensitive.test(text.replace(/密码(?:校验|验证)|(?:校验|验证)密码/gu,''))
}

export const documentFiles=(m,includeEmpty=false)=>m&&!m.deleted&&!m.edited?
  m.media?.filter(f=>Number.isSafeInteger(m.fileVersions?.[f.index])&&m.fileVersions[f.index]>0&&
    (includeEmpty?documentCandidate(f):isDocument(f)))||[]:[]
function incomplete(m,inquiry){
  if(!m?.text?.trim()||m.edited||m.deleted||m.partial||privateValue.test(m.text))return true
  let text=m.text.trim()
  if(inquiry&&/(?:缺(?:少)?|无|没(?:有)?|未获(?:得)?|需要|申请)(?:访问|查看|读取|操作|测试)?权限|权限(?:不足|不够|待批)|等待(?:你|我|用户|人工)(?:确认|批准|授权|验收)/u.test(text))return true
  if(inquiry==='tests'||inquiry==='repair'){
    if(/环境未就绪|环境不可用|无法|待批准|待授权|尚需|仍需|请批准|缺少|必须|证据不足|待补充/u.test(text))return true
    // Excuse just the reported outcome. Pending authorisations, blockers
    // or a request for clarification elsewhere in the text remain active.
    text=inquiry==='tests'?text.replace(/(?:测试|验证|回归)(?:未通过|失败)|(?:尚?未)(?:执行|运行|通过|验证|回归|测试)|文件尚未生成/gu,''):
      text.replace(/尚未(?:开始|启动|完成)?修复/gu,'')
  }
  if(inquiry==='diagnostic'){
    if(/批准|授权|确认(?:范围|口径|需求)|(?:范围|口径|需求)待确认|待我|请你|请您/u.test(text))return true
    text=text.replace(/尚未复现/gu,'未复现').split(/([，,。；;\n])/u).map(s=>s.replace(unconfirmed,'')).join('')
  }
  return unresolved.test(text)
}
const waiting=m=>m.intent?.requiresConfirmation||['confirm','held','cancelled','expired'].includes(m.intent?.state)||
  m.scheduler?.state==='blocked'||m.followup?.blockedReason||m.followup?.restorable||m.followup?.canCancelRegression
const evidence=/验收\s*[1-9]\d?\s*[:：]\s*通过\s*[|｜]\s*.{5}|(?:日志|样本|复现|对比|比对|实测|代码|依据|返回|接口).{0,36}\d|[\w.-]+\.[a-z]{1,8}:\d+/iu
const reasons={
  answer:'成员已回答，负责人已汇总。',research:'成员已交付分析结果，负责人已汇总。',
  document:'已交付文稿，负责人已汇总。',diagnosis:'已提交定位依据，负责人已核对。',
  development:'有本地操作回执、验证报告和负责人核对记录。'
}
// Only the generic "unclassified delivery" reminder can become read-only.
// Keep the original completion decision and require the remaining evidence
// checks too. A question mark on a request to do something is insufficient.
const questionText=/(?:[?？]|哪(?:里|儿|个|些|种|天|年|位)|何时|多久|多大|多长|多高|几(?:点|年|月|天|个|次)|几[。！!]?\s*$|怎么|可否|能否|是否|说说|聊聊|讲讲|解答|回答|问答|\b(?:who|where|when|how|what|why|which)\b)/iu
const requiresAction=/(?:确认|审批|授权|许可|权限|验收|选择|补充|决定|同意|失败|报错|异常|中断|阻塞|待办|待处理|还需要|无法|不能|未能|请(?:您|你)|等(?:你|您)|执行|操作|制作|生成|创建|导出|交付|下载|保存|文件|附件|\b(?:approve|authorize|confirm|permission|choose|failed|error|pending|blocked)\b)/iu

export function completionDecision(prompt,answer,live,byRun,additions=[],operations=new Map(),originals,verifyPeer){
  const category=classify(prompt.text)
  let inquiry=resultInquiry(prompt.text)
  if(!inquiry&&['answer','research'].includes(category)){
    const reported=check=>check(answer?.text)||live.some(p=>check(byRun.get(p.run)?.reply?.text))
    if(causeQuestion.test(prompt.text)&&(reported(uncertainCause)||diagnosisClaim(answer?.text)))
      inquiry='diagnostic'
    else if(/结果|情况|编号|单号|前导[零0]|流水号/u.test(prompt.text)&&reported(identifierClaim))inquiry='identifier'
  }
  // Word choice ("结果如何", "核对一下结果") must not skip numerical
  // and scoped evidence checks. Keep execution, documents and independent
  // review requests on their original paths.
  if((!inquiry||inquiry==='statistics')&&plainResult(prompt.text)&&
    (inquiry==='statistics'||category==='answer'||category==='research'||category==='unknown'&&/^(?:请|帮我|请帮我)?(?:核对|查看|汇总|汇报|列出|描述)/u.test(prompt.text))&&
    !/执行|操作|实测|必测|重试|独立|另行|复核|交叉检查|并|然后|接着|先|再次/u.test(prompt.text))
    inquiry='report'
  const kind=inquiry&&inquiry!=='diagnostic'?'answer':category
  let documents
  const hold=reason=>({kind,automatic:false,reason,...documents&&{documents}})
  const requests=[prompt,...additions.filter(m=>m!==prompt)]
  if(requests.some(m=>m.edited||m.deleted||!m.text||m.text.length>4000||waiting(m)||completionRisk(m.text,inquiry)))
    return hold('要求中有人工确认、受限操作或尚未解决的事项。')
  const outputs=originals||[...documentFiles(answer),...live.flatMap(p=>documentFiles(byRun.get(p.run)?.reply))]
  const requiredTexts=requests.filter(m=>m===prompt||m.followup?.kind!=='question').map(m=>m.text)
  documents=documentCheck(requiredTexts,outputs)
  if(documents?.missing.length)return hold(documents.reason)
  if(!outputs.length){
    const needed=Math.max(0,...requiredTexts.map(requestedEndpoints))
    if(needed){
      const found=countEndpoints([answer?.text,...live.map(p=>byRun.get(p.run)?.reply?.text)].join('\n'))
      if(found<needed)return hold(found?'本次仅核对到 '+found+' / '+needed+' 个独立接口，请补齐方法和路由。':
        '未能核实接口数量，请查看原文中的请求方法和路由。')
    }
  }
  const unknown='需核对原要求和交付范围。'
  if(kind==='unknown'&&(!questionText.test(prompt.text)||outputs.length||additions.length||
    requiresAction.test(prompt.text)||requiresAction.test(answer?.text)||/[?？]\s*$/u.test(answer?.text)))return hold(unknown)
  if(prompt.leaderTasks?.items.some(i=>!['done','cancelled'].includes(i.state))||
    prompt.leaderPlan&&!prompt.leaderPlan.accepted)return hold('还有未完成的步骤或待核对的依据。')
  const dev=kind==='development',doc=kind==='document',edits=dev&&change.test(actions(prompt.text))
  const file=doc&&(documents||requests.some(m=>fileRequested.test(m.text)))
  if(requests.some(m=>other.test(actions(m.text))&&!(file&&!other.test(actions(m.text).replace(/写文件|写入|保存到/gu,'')))||
    !dev&&(m.intent?.explicitRepair||m!==prompt&&classify(m.text)==='development')))
    return hold('请核对实际操作范围和授权。')
  const outputRisk=m=>privateValue.test(m.text)||sensitive.test(m.text)&&!loginExplanation(prompt.text,m.text)||
    !dev&&claimedAction.test(inquiry==='tests'?m.text.replace(/请求已提交(?=[，,。；;\s]|$)/gu,''):m.text)
  if(incomplete(answer,inquiry)||answer.formerLeader||outputRisk(answer))return hold('汇总中仍有疑问、受限内容或缺少明确结论。')
  let tested=false,changed=false,peer=false
  for(const p of live){
    const x=p.execution,review=x?.leaderReview,record=byRun.get(p.run)
    const task=record?.input,reply=record?.reply,ops=operations.get(p.run)
    if(kind==='unknown'&&(requiresAction.test(task?.text)||requiresAction.test(reply?.text)))return hold(unknown)
    if(!task?.text||task.edited||task.deleted||!x||x.task===null||x.run!==p.run||
      p.partial||p.receipt?.partial||p.status&&p.status!=='done'||p.receipt?.state&&p.receipt.state!=='done'||
      p.receipt?.accepted===false||p.receipt?.paused||p.dispatchState&&p.dispatchState!=='done'||
      review&&review.action!=='accept'||p.quality&&p.quality.status!=='passed'||p.summaryGap||
      p.progress?.at(-1)?.blocker||p.receipt?.supplements?.some(s=>!['done','delivered'].includes(s.status)||risky(actions(s.text))))
      return hold('分工已变化或仍有阻塞项。')
    if(completionRisk(task.text,inquiry)||!dev&&classify(task.text)==='development'&&!(inquiry&&resultInquiry(task.text)===inquiry)||
      other.test(actions(task.text))&&!(doc&&fileRequested.test(task.text))||
      incomplete(reply,inquiry)||outputRisk(reply)||review?.reason&&incomplete({text:review.reason},inquiry))
      return hold('请核对分工范围、成员回复和负责人判断。')
    if(ops?.unknown||(p.receipt?.toolCount||0)>(ops?.total||0)||ops?.documents&&!doc||
      !edits&&ops?.written!=null||!dev&&ops?.tested!=null)
      return hold('有受限、未证实或超出本次要求的操作。')
    if(ops?.documents&&!documentFiles(reply).length)return hold('尚未收到对应的文档附件。')
    if(kind==='diagnosis'&&(!(ops?.reads||evidence.test(reply.text))||review?.action!=='accept'))
      return hold('缺少定位依据或负责人核对记录。')
    if(dev){
      if(review?.action!=='accept')return hold('缺少负责人对修改和验证结果的核对。')
      if(ops?.written!=null){
        if(!ops.changes)return hold('没有可核对的实际改动。')
        if(!(ops.lastTest>ops.lastWrite&&ops.tested>=ops.written)){
          if(!verifyPeer?.(p))return hold('修改后缺少本分工的测试回执，或其他成员测试的交付版本无法核实。')
          peer=true
        }
        changed=true
      }
      if(ops?.tested!=null){
        if(!reportedTest.test(reply.text)||partialTest.test(reply.text)||partialTest.test(answer.text))
          return hold('缺少完整的验证报告。')
        tested=true
      }
    }
  }
  if(inquiry){
    const reports=live.map(p=>({status:'done',source:byRun.get(p.run).reply.key??p.run,run:p.run,result:byRun.get(p.run).reply.text}))
    if(!inquiryAnswered(inquiry,reports,prompt.text,answer.text))return hold('缺少与汇总对应的本次结果依据。')
  }
  if(file&&!outputs.length)return hold('要求交付文件，尚未收到可核对的文档附件。')
  if(dev&&(!tested||edits&&!changed))return hold('缺少实际改动或验证证据。')
  if(kind==='unknown')return {...hold(unknown),ordinaryQuestion:true}
  const reason=peer?'另一位成员已测试同一交付版本，负责人已核对双方结果。':
    inquiry==='diagnostic'&&uncertainCause(answer.text)?'已答复，原因待验证。':reasons[kind]
  return {kind,automatic:true,reason,...documents&&{documents}}
}

export function finishWithoutReview(...args){
  return completionDecision(...args).automatic
}
