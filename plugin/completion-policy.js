// Guard obvious sensitive instructions before sharing anything with a new
// member. Tool restrictions apply independently of this conservative check.
export const sensitive=/(?:密码|私钥|密钥|口令|验证码|凭据|身份证|银行卡|敏感资料|机密|对外发送|发送邮件|发邮件|发消息给|付款|支付|转账|下单|删除文件|清空目录|正式发布|部署|上线|推送代码|合并代码|\b(?:password|credential|secret|api[_ -]?key|access[_ -]?token|deploy|publish|git\s+(?:push|commit)|send\s+(?:an?\s+)?(?:email|message))\b)/i

// Presentation only. This classifier never grants a tool, launches a job,
// approves a plan, or supplies a missing leader/user verdict.
const manual=/等我|我来(?:确认|核对|验收|审核)|我(?:确认|验收|审核)|(?:人工|手动|用户|本人)(?:确认|验收|审批|核验|审核)|请我|等.{0,6}确认|先.{0,4}确认|待确认|问过我|先问我|逐步|多步计划|审批|审核|评审|验收|别自动|不要自动|\b(?:approval|manual review|wait for me)\b/iu
const restricted=/生产(?:环境|库)|线上(?:环境|服务)|外发|发给|发送|转发给|上传|汇款|清空|删掉|下架|下发|删除|回滚|迁移|重启|授权|开通|提权|令牌|提交|合并代码|推送|发布|付款|支付|部署|上线|下单|安装|启动|执行脚本|运行命令|\b(?:git\s+(?:push|commit|merge)|publish|deploy|delete|install|restart|execute)\b/iu
const change=/开发|修复|修好|修正|实现|改动|改好|改一下|改写代码|改代码|帮我改|修改|更改|改成|更新|新增|重构|编写.{0,8}(?:代码|程序|脚本)|\b(?:implement|fix|modify|update|refactor)\b/iu
const check=/运行|执行(?:命令|脚本|程序|检查|用例)|跑一下|跑一遍|回归|测试|自测|验证|调试|\b(?:run|test|verify|debug)\b/iu
const other=/登录|配置|写文件|写入|保存到|设置|调用|\b(?:login|configure|write)\b/iu
const information=/介绍|解释|讲解|说明一下|科普|怎么看|有什么|为什么|为何|是什么|有何|有哪些|多少|如何|怎样|怎么样|怎么理解|谁是|是谁|优缺点|优势|劣势|优劣|区别|对比|比较|评价|评论|锐评|点评|请问|吗[？?]?$|呢[？?]?$|\b(?:explain|compare|describe|why|what is|how does)\b/iu
const research=/资料查询|资料整理|查找|查询|查一?下|搜一?下|搜集|收集|梳理|调研|分析|整理.{0,30}(?:资料|清单)|研究一下|\b(?:research|look up)\b/iu
const document=/文章|文案|短文|故事|小说|诗歌|撰写|写一(?:篇|首|段|份|封)|写个|写下|写作|创作|润色|翻译|摘要|总结|概括|研究报告|分析报告|(?:写|整理|输出|生成|编制|起草|制作|提供|给出).{0,36}(?:文档|说明|手册|指南|方案|简报|报告|清单|纪要|稿件|教程|表格|文件|\.md\b)|\b(?:summari[sz]e|translate|draft)\b/iu
const investigate=/排查|定位|调查|查明|查清|只读核查|核对.{0,30}(?:依据|差异|原因)|查找.{0,16}(?:根因|原因)|\b(?:diagnose|investigate)\b/iu
const fileRequested=/(?:生成|写入|保存|交付|提供|输出|导出|创建).{0,45}(?:文件|附件|下载|\.md\b|\.docx?\b|\.pdf\b|\.xlsx?\b|Word\b|PDF\b|Excel\b)|deliverables[\\/]/iu
const unresolved=/待(?:你|您|用户|人工|补充|确认|审批|核实|修复|验证)|需要(?:你|您|用户|人工)|请(?:先|你|您|用户)?(?:确认|补充|提供|选择|批准|授权|决定|验收)|能否提供|无法(?:完成|核实|继续|获取|确认|判断|验证|访问|执行)|证据(?:不足|不完整|缺失|冲突)|缺乏依据|仍需(?:确认|核对|提供|补充|验证)|做不到|已中止|未(?:完成|通过|交付|执行|验证|获授权|能确认)|缺少.{0,8}(?:权限|授权|证据|资料|数据)|权限不足|尚未|结论(?:冲突|不一致)|(?:测试|自测|验证|回归)(?:未通过|失败)|是否(?:继续|同意|批准)|^(?:收到|知道了|明白|好的|已委派|已安排|已记录|记下来了|稍等|完成了?|已完成|已交付|通过|没问题|ok)[。！!…]*$/iu
const claimedAction=/(?:已经?|实际|成功)(?:执行|操作|完成)?(?:了)?(?:修改|变更|修复|写入|提交|发布|部署|推送|登录|删除|外发|付款|发送|重启|运行|执行测试)/u
const reportedTest=/(?:回归|测试|自测|用例|验证|pytest|node --test|npm test).{0,32}(?:通过|成功|一致|\bpassed\b)/iu
const partialTest=/(?:回归|测试|自测|用例|验证).{0,16}(?:部分通过|[1-9]\d*\s*(?:项|个)?失败|0\s*(?:项|个)?通过)/u
const privateValue=/(?:密码|令牌|密钥|口令|验证码|凭据|token|password|secret)\s*(?:为|是|[:=：])\s*[\w@!$.-]+|bearer\s+\S+|sk-[a-zA-Z0-9_-]{8,}/iu

// Remove narrowly scoped prohibitions and noun phrases, never a following
// clause. “介绍登录原理，然后登录” still contains an actual login request.
function actions(text){
  return text.replace(/(?:不(?:要|得|用|需|许|可|必)?|无需|禁止|勿|别)(?:再|去|进行|实际)?(?:修改|改动|改代码|写入|修复|执行|运行|部署|上线|测试|验证|提交|登录|发布|外发|对外操作)/gu,'')
    .replace(/(?:自动化|单元|集成|端到端|性能|回归)?测试(?=的?(?:原理|方法|优缺点|优劣|优势|劣势|区别|方案|指南|流程|概念|框架|作用|意义|策略|工具|用例设计))|(?:登录|验证|运行|配置|实现|开发|部署|上线|修改|修复)(?=的?(?:原理|方式|机制|过程|流程|思路|建议|方案|指南|方法|失败|问题|异常|报错|历史|原因|风险|步骤|优缺点|优劣|区别))|(?:账号|身份|双重|双因素)验证/gu,'')
}
const risky=t=>manual.test(t)||sensitive.test(t)||restricted.test(t)||privateValue.test(t)
function classify(text){
  const action=actions(text),doc=document.test(text)
  if(change.test(action)||check.test(action))return 'development'
  if(investigate.test(action))return 'diagnosis'
  if(doc)return 'document'
  if(information.test(text))return 'answer'
  if(research.test(text))return 'research'
  return 'unknown'
}

export function informational(request){
  if(!request||request.length>4000||risky(actions(request))||other.test(actions(request)))return false
  return ['answer','research','document'].includes(classify(request))
}

// This permits closing a conceptual explanation only. The raw sensitive
// match still prevents forwarding the response or starting another job.
export function loginExplanation(request,text){
  return /登录(?:的)?(?:原理|流程|机制)/u.test(request)&&informational(request)&&
    !privateValue.test(text)&&!sensitive.test(text.replace(/密码(?:校验|验证)|(?:校验|验证)密码/gu,''))
}

const documentFile=m=>m.media?.some(f=>f.bytes>0&&m.fileVersions?.[f.index]&&
  /\.(?:md|mdx|txt|rst|docx?|pdf|rtf|odt|pptx?|xlsx?|csv|tsv)$/iu.test(f.name))
const incomplete=m=>!m?.text?.trim()||m.edited||m.deleted||privateValue.test(m.text)||unresolved.test(m.text.trim())
const waiting=m=>m.intent?.requiresConfirmation||['confirm','held','cancelled','expired'].includes(m.intent?.state)||
  m.scheduler?.state==='blocked'||m.followup?.blockedReason||m.followup?.restorable||m.followup?.canCancelRegression
const evidence=/验收\s*[1-9]\d?\s*[:：]\s*通过\s*[|｜]\s*.{5}|(?:日志|样本|复现|对比|比对|实测|代码|依据|返回|接口).{0,36}\d|[\w.-]+\.[a-z]{1,8}:\d+/iu
const reasons={
  answer:'成员已回答，负责人已汇总。',research:'成员已交付分析结果，负责人已汇总。',
  document:'已交付文稿，负责人已汇总。',diagnosis:'已提交定位依据，负责人已核对。',
  development:'有本地操作回执、验证报告和负责人核对记录。'
}

export function completionDecision(prompt,answer,live,byRun,additions=[],operations=new Map()){
  const kind=classify(prompt.text)
  const hold=reason=>({kind,automatic:false,reason})
  const requests=[prompt,...additions.filter(m=>m!==prompt)]
  if(requests.some(m=>m.edited||m.deleted||!m.text||m.text.length>4000||waiting(m)||risky(actions(m.text))))
    return hold('要求中有人工确认、受限操作或尚未解决的事项。')
  if(kind==='unknown')return hold('需核对原要求和交付范围。')
  if(prompt.leaderTasks?.items.some(i=>!['done','cancelled'].includes(i.state))||
    prompt.leaderPlan&&!prompt.leaderPlan.accepted)return hold('还有未完成的步骤或待核对的依据。')
  const dev=kind==='development',doc=kind==='document',edits=dev&&change.test(actions(prompt.text))
  const file=doc&&requests.some(m=>fileRequested.test(m.text))
  if(requests.some(m=>other.test(actions(m.text))&&!(file&&!other.test(actions(m.text).replace(/写文件|写入|保存到/gu,'')))||
    !dev&&(m.intent?.explicitRepair||classify(m.text)==='development')))
    return hold('请核对实际操作范围和授权。')
  const outputRisk=m=>privateValue.test(m.text)||sensitive.test(m.text)&&!loginExplanation(prompt.text,m.text)||
    !dev&&claimedAction.test(m.text)
  if(incomplete(answer)||answer.formerLeader||outputRisk(answer))return hold('汇总中仍有疑问、受限内容或缺少明确结论。')
  let published=documentFile(answer),tested=false,changed=false
  for(const p of live){
    const x=p.execution,review=x?.leaderReview,record=byRun.get(p.run)
    const task=record?.input,reply=record?.reply,ops=operations.get(p.run)
    if(!task?.text||task.edited||task.deleted||!x||x.task===null||x.run!==p.run||
      review&&review.action!=='accept'||p.quality&&p.quality.status!=='passed'||p.summaryGap||
      p.progress?.at(-1)?.blocker||p.receipt?.supplements?.some(s=>!['done','delivered'].includes(s.status)||risky(actions(s.text))))
      return hold('分工已变化或仍有阻塞项。')
    if(risky(actions(task.text))||!dev&&classify(task.text)==='development'||
      other.test(actions(task.text))&&!(doc&&fileRequested.test(task.text))||
      incomplete(reply)||outputRisk(reply)||review&&unresolved.test(review.reason||''))
      return hold('请核对分工范围、成员回复和负责人判断。')
    if(ops?.unknown||(p.receipt?.toolCount||0)>(ops?.total||0)||ops?.documents&&!doc||
      !edits&&ops?.written!=null||!dev&&ops?.tested!=null)
      return hold('有受限、未证实或超出本次要求的操作。')
    const attached=documentFile(reply)
    if(ops?.documents&&!attached)return hold('尚未收到对应的文档附件。')
    published||=attached
    if(kind==='diagnosis'&&(!(ops?.reads||evidence.test(reply.text))||review?.action!=='accept'))
      return hold('缺少定位依据或负责人核对记录。')
    if(dev){
      if(review?.action!=='accept')return hold('缺少负责人对修改和验证结果的核对。')
      if(ops?.written!=null){
        if(!ops.changes||!(ops.lastTest>ops.lastWrite&&ops.tested>=ops.written))
          return hold('修改后没有同一分工的有效测试回执。')
        changed=true
      }
      if(ops?.tested!=null){
        if(!reportedTest.test(reply.text)||partialTest.test(reply.text)||partialTest.test(answer.text))
          return hold('缺少完整的验证报告。')
        tested=true
      }
    }
  }
  if(file&&!published)return hold('要求交付文件，尚未收到可核对的文档附件。')
  if(dev&&(!tested||edits&&!changed))return hold('缺少实际改动或验证证据。')
  return {kind,automatic:true,reason:reasons[kind]}
}

export function finishWithoutReview(...args){
  return completionDecision(...args).automatic
}
