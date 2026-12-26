// Guard obvious sensitive instructions before sharing anything with a new
// member. Tool restrictions apply independently of this conservative check.
export const sensitive=/(?:密码|私钥|密钥|口令|验证码|凭据|身份证|银行卡|敏感资料|机密|对外发送|发送邮件|发邮件|发消息给|付款|支付|转账|下单|删除文件|清空目录|正式发布|部署|上线|推送代码|合并代码|\b(?:password|credential|secret|api[_ -]?key|access[_ -]?token|deploy|publish|git\s+(?:push|commit)|send\s+(?:an?\s+)?(?:email|message))\b)/i

// Decides how to display completed ordinary work. This is not a permission,
// review verdict or user acceptance. Only positive informational intent
// qualifies: unknown tasks keep the explicit confirmation flow.
const manual=/验收|审批|审核|评审|等我|我来确认|我确认|请我确认|人工确认|等.{0,6}确认|先.{0,4}确认|待确认|逐步|多步计划|开发|修复|排查|调试|实现|改动|帮我改|改好|改一下|改写代码|改代码|修改|更改|运行|执行脚本|测试|回归|验证|更新|安装|启动|保存到|写入|提交|发布|推送|部署|上线|发送|登录|外发|汇款|清空|删掉|下架|下发|写文件|删除|新增|配置|迁移|重启|下单|授权|付款|支付|生产环境|密码|密钥|凭据|令牌|口令|验证码|私钥|\b(?:api[_ -]?key|access[_ -]?token|password|secret|git|commit|deploy|publish|install|test|login|approval|execute|delete|update)\b/iu
const information=/介绍|解释|讲解|说明一下|科普|怎么看|有什么|为什么|是什么|有何|有哪些|多少|如何看|怎么样|怎么理解|谁是|是谁|优缺点|优势|劣势|优劣|区别|对比|比较|评价|评论|锐评|点评|文章|文案|短文|故事|小说|诗歌|撰写|写一(?:篇|首|段|份|封)|写个|写下|写作|创作|润色|翻译|摘要|总结|概括|资料查询|资料整理|查找|查询|查一?下|搜一?下|搜集|收集|梳理|调研|分析|研究报告|整理.{0,30}(?:资料|文档|剧情|清单)|请问|吗[？?]?$|呢[？?]?$|\b(?:summari[sz]e|explain|translate|compare|describe)\b/iu
const unresolved=/待(?:你|您|用户|人工|补充|确认|审批)|需要(?:你|您|用户|人工)|请(?:先|你|您|用户)?(?:确认|补充|提供|选择|批准|授权|决定)|能否提供|无法(?:完成|核实|继续|获取|确认|判断)|证据(?:不足|不完整)|缺乏依据|仍需(?:确认|核对|提供|补充)|做不到|已中止|未(?:完成|通过|交付)|缺少.{0,8}(?:权限|证据|资料)|尚未|是否(?:继续|同意|批准)|^(?:收到|知道了|明白|好的|已委派|已安排|已记录|记下来了|稍等)[。！!…]*$/u

const needsConfirmation=text=>sensitive.test(text)||manual.test(text)

export function informational(request){
  return !!request&&request.length<=4000&&!needsConfirmation(request)&&information.test(request)
}

export function finishWithoutReview(prompt,answer,live,byRun,additions=[]){
  if(!informational(prompt.text)||additions.some(m=>m.edited||needsConfirmation(m.text))||
    answer.edited||sensitive.test(answer.text)||answer.formerLeader||unresolved.test(answer.text.trim())||
    prompt.intent?.requiresConfirmation||prompt.intent?.explicitRepair||prompt.leaderPlan||
    prompt.leaderTasks?.items.some(i=>!['done','cancelled'].includes(i.state)))return false
  for(const p of live){
    const x=p.execution,review=x?.leaderReview,record=byRun.get(p.run)
    if(!record?.input||record.input.edited||record.input.deleted||needsConfirmation(record.input.text)||
      !record.reply||record.reply.edited||sensitive.test(record.reply.text)||unresolved.test(record.reply.text.trim())||!x||x.task===null||
      x.leaderPlan||review&&review.action!=='accept'||p.quality&&p.quality.status!=='passed')return false
  }
  return true
}
