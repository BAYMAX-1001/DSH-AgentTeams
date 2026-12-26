import {sensitive} from './group-review.js'

// A grant must contain a complete instruction in the human input. Intent
// summaries, quotes and examples are never fed to this parser.
const caution=/不(?:要|用|许|准|必|能|得|修|改|做|可|允许|执行)|先不|暂不|仅|只(?:查|看|排查|分析|读|是|需|要)|[勿别禁]|无需|取消|暂停|停止|撤销|撤回|等我|问我|确认|批准|逐步|手动|方案|计划|示例|举例|例子|引号|引用|转述|原话|假设|如果|假如|是否|能否|可以吗|怎么|怎样|如何|告诉我|为什么|讨论|建议|考虑|比如|例如|如下|这句话|意思|模拟|演示|有人|听说|说过|要求是|生产环境|发布|删除|清空|外发|发送|转发|上传|推送|提交代码|(?:do not|never|stop|example|only|draft|cancel|discuss|suppose|quote)/iu
const diagnosisEnd=/^(?:请)?(?:你)?(?:(?:找到|查到|搞清楚?|查明|查清楚?|定位到?|排查完(?:成)?|查完|弄清楚?|分析完(?:成)?)(?:了)?(?:问题的?)?(?:根因|原因)?(?:(?:之|以)?后|就)|(?:查完|查清楚|排查完)(?=直接))[，,]?\s*(?:请|就)?(?:直接|自动|立即|再|马上|接着|帮我)?(?:修复?|改好|修好)(?:该问题|它|这个问题|一下)?(?:之后|后)?(?:\s*[，,。；;]\s*(?:并且|并|然后|再|接着|同时|顺便)?|\s*(?:并且|并|然后|再|接着|同时|顺便))\s*(.+)$/u
// Keep an explicit self-test on the same branch. A second assignee needs an
// unambiguous request and still goes through the independent review gate.
const localTest=/^(?:进行|做|执行|跑|运行)?(?:一轮|一遍|一次|一下)?(?:回归(?:测试|验证)?|测试|验证|自测|复测)(?:一下)?$/u
const separateTest=/^(?:交给|让|由)(?:另一名成员|另一位成员)(?:进行|做|执行|跑)?(?:一轮|一遍|一次)?回归(?:测试|验证)?$/u
const unsafe=/[“”「」‘’"'〈〉《》？?\r\n]|请问|能不能|可不可以|行不行|要不要|该不该|还是|转达|请教|问一下|据说|例句|不想|不希望|没让|没有让|别动|先等|暂缓|暂时|停一下|等到|审核后|审批|先给我|委派给|让.{1,10}去|亲自|自己来|不要派|先汇报|是否需要|文案|回复|原文|脚本|命令|代码提交|发给|导入|迁移|转存|重置|令牌|secret|token|bearer/iu
const writeOrShare=/写入|运行|执行|更改|修改|变更|修复|修好|改好|处理|重试|重跑|导出到|补单|补齐|更新|操作|调用|启动|安装|下载|转给|转交|同步|提交|联系|直接改|授权|生产库|线上|访问|外部|网站|公网|委派|分派|派给|交给|指派|安排|转派|分配|测试环境|重启|备份|回滚|移除|创建|生成|保存|输出到|新建|写一|编写|清理|清除|发起|打开|联网|网络搜索|浏览器|登录|示范|试想|假定|别人|有人说|[吗呢吧]/u
const topicPattern=/^[\p{Script=Han}a-zA-Z0-9_ -]{2,100}$/u
const reference=/^(?:这|那|该|此|原|上面|前面|上次|刚才|之前)(?:个|件|条|的|个的)?(?:问题|事情|情况|故障|异常|任务|记录)?$/u
const investigate=/^(?:请)?(?:你)?(?:帮我)?(?:先)?(?:排查|调查|定位|查一下|检查|查查|查明|查清楚?|核实|弄清楚?)(?:一下)?(.{2,120})$/u
const postfix=/^(?:请)?(?:你)?(?:先)?(?:帮我)?(?:把|将)?(.{2,100}?)(?:查清楚?|排查清楚|定位清楚|弄清楚|查明原因)(?:(?:之|以)?后)?$/u

const afterCause=/^(?:等)?(?:查完|查明|查清楚?|排查完|定位到?|弄清楚?)(?:(?:问题的?)?(根因|原因)|问题)?(?:之|以)?后$/u
const afterChange=/^(?:如果|要是|若)(?:确认|确定|查明|发现)?(?:问题|原因|根因)?(?:确实)?是(?:由)?(?:之前|上次|此前|先前|最近|刚才)(?:的|那次|那次的)?(?:代码)?(?:修改|改动|变更|调整|提交)(?:引起|导致|引发|造成|带来|引入)的?(?:话)?$/u
const similarCheck=/^(?:请)?(再|然后|接着|同时|另外|也|顺便|之后)?(?:再|也)?(?:帮我)?(?:看看|看一下|核实|核对|检查|排查|确认|查查|查一下|核查)(?:一下)?((?:(?:其他|其它|其余|同类|同类型|类似|相关|其[他它]同类)(?:的)?(?:业务模块|模块|接口|功能|页面|服务|文件|组件|调用点|流程|入口)|[\p{Script=Han}a-zA-Z0-9_ -]{0,30}(?:订单|记录|数据|模块|接口|页面|组件|报表|列表|表单|服务|入口|文件|流程)))(?:是否|有没有|有无|会不会)(?:也)?(?:存在|有|出现|发生)?(?:相同|类似|同样|同类|相似|一样)(?:的)?(?:问题|缺陷|异常|错误|故障)$/u

// Independently recognise each *read-only* step. A conditional "处理" is
// preserved for the reviewer, never converted into an edit permission.
export function impactIntent(raw){
  if(!raw||raw.length>300||sensitive.test(raw)||unsafe.test(raw))return
  const parts=raw.trim().replace(/[。！!]$/u,'').split(/[，,。；;]/u).map(s=>s.trim())
  const conditional=/^(?:有问题|有影响|发现问题|发现异常|有异常|有的话|有影响的话)(?:就)?(?:一并|一起|顺便)?处理(?:一下)?$/u.test(parts.at(-1))
  if(conditional)parts.pop()
  if(!parts.length||parts.length>3)return
  const tail=parts.pop()
  const prior=afterChange.test(parts.at(-1))
  const sequenced=afterCause.exec(parts.at(-1))
  if(prior||sequenced)parts.pop()
  if(parts.length>1)return
  const similar=similarCheck.exec(tail)
  if(similar&&!similar[1]&&!prior&&!sequenced)return
  const match=/^(?:请)?(?:再|然后|接着|同时|另外|也|顺便|之后)(?:再|也)?(?:帮我)?(?:看看|看一下|核实|核对|检查|排查|确认|查查|查一下)(?:一下)?(.{2,80}?)(?:是否|有没有|有无|会不会)(?:也)?(?:会)?(?:受到?|被)?(?:影响|波及)(?:到)?$/u.exec(tail)
  const impact=similar?.[2]||match?.[1].trim()
  if(!impact||!topicPattern.test(impact)||writeOrShare.test(impact)||caution.test(impact))return
  const first=parts[0]
  if(first&&(caution.test(first)||writeOrShare.test(first)||/说|问我/u.test(first)))return
  const topic=first&&(investigate.exec(first)||postfix.exec(first))?.[1].trim()
  if(parts.length&&!topic)return
  if(topic&&(!topicPattern.test(topic)||/^(?:想|假定|请问|我想|要是|请解释|如果|为什么|问|请讨论|用户|他|她|有人)/u.test(topic)))return
  return {kind:'investigate',topic,impact,conditional,...similar&&{similar:true},
    ...prior?{requires:'change'}:sequenced?.[1]?{requires:'cause'}:{}}
}

export const impactTitle=(target,similar)=>'核查'+target+(similar?'是否存在同类问题':'是否受影响')
export const impactReason=gate=>gate==='unmet'?'已排除之前修改导致，按原要求跳过追查':
  gate==='unknown'?'现有证据不足以确认前提，暂停追查并说明缺口':''

// Consult only the original member's actual receipt. An acknowledgement,
// restatement of the condition, speculation or the reviewer's own reason
// must never make a conditional follow-up executable.
export function impactGate(requires,text=''){
  if(!requires)return
  if(!text||sensitive.test(text)||/不确定|无法|不能|不明确|未明确|尚未|暂未|未知|不清楚|不详|不明|未查明|未定位|待(?:核实|确认|验证|查明)|(?:不|未|没(?:有)?)(?:确认|证实|复现|重现|核实|对比|比对)|可能|推测|怀疑|疑似|或许|不排除|未能|缺(?:乏|少)|不足|如果|假设|示例|引用|转述|例如|不成立|不正确|说法|并不|结论有误|证据无效|仅凭|暂时认为|[？?“”「」\x60"]/u.test(text))return 'unknown'
  const basis=/复现|重现|回放|前后对比|对比|比对|逐行核对|日志|堆栈|调用链|差异|[a-f0-9]{7,40}\b|\bdiff\b|[a-z0-9_-]+\.[a-z]{1,8}[:：]\d+/iu.test(text)
  if(!basis)return 'unknown'
  if(requires==='cause'){
    if(/并非|不是|排除|无关|未发现|没有找到|未找到|不相关|并未/u.test(text))return 'unknown'
    return /(?:根因|原因)(?:已)?(?:是|为|在于|确认|查明|定位|[：:])|(?:查明|确认|定位到)(?:了)?(?:根因|原因)|[\p{Script=Han}a-z0-9]{2}(?:导致|造成|引发)[^。；\n]{2}/iu.test(text)?'met':'unknown'
  }
  if(requires!=='change')return 'unknown'
  const prior=/(?:之前|上次|此前|先前|最近|刚才)(?:的|那次|那次的)?(?:代码)?(?:修改|改动|变更|调整|提交)/u
  if(!prior.test(text))return 'unknown'
  const denied=/(?:并非|并不是|不是|非由|排除|无关|不相关|未导致|没有导致|未引发|未造成|并未|未发现)/u.test(text)
  const confirmed=/(?:确认|证实|确定|根因|原因|定位到|查明|确实)(?:了)?(?:问题|问题的根因|[：:])?(?:确实)?(?:是|为|由|系|是由)?(?:之前|上次|此前|先前|最近|刚才)(?:的|那次|那次的)?(?:代码)?(?:修改|改动|变更|调整|提交)(?:引起|导致|引发|造成|引入|带来)/u.test(text)||
    /(?:根因|原因)(?:是|为|系|[：:])(?:之前|上次|此前|先前|最近|刚才)(?:的|那次|那次的)?(?:代码)?(?:修改|改动|变更|调整|提交)(?:[，。；]|$)/u.test(text)
  if(denied&&confirmed)return 'unknown'
  if(denied)return /(?:并非|不是|排除)[^，。；\n]{0,18}(?:修改|改动|变更|调整|提交)|(?:修改|改动|变更|调整|提交)(?:无关|不相关|未导致|没有导致)/u.test(text)?'unmet':'unknown'
  return confirmed?'met':'unknown'
}

// An unambiguous, self-contained inspection can recover from a bare "收到".
// This rule is only consulted at the end of that turn. It never intercepts
// the leader's own assignment or changes a proposed plan into a dispatch.
export function readIntent(raw){
  if(!raw||raw.length>180||sensitive.test(raw)||unsafe.test(raw)||writeOrShare.test(raw)||caution.test(raw.replace('只读',''))||
    /说过|只想|指令|以下|这句|要求|应该|希望|等你|之后|然后|接着|顺便|下一步|先看|派人|管理员|让|帮他|帮她|有无|有没有|会不会|在哪|哪些|哪个|什么|多少|为何|谁|哪里|对不对|别的|等等|暂停|止步|需要我|不需要|也许|可能要|改一下|改成|不要|先不|别动|等会|再说|算了|再决定/u.test(raw))return
  const match=/^(?:请)?(?:你)?(?:帮我)?(?:先)?(?:只读)?(?:核查|核对|排查|调查|定位|检查|查一下|查查|核实|比对|对照|分析)(?:一下)?([\p{Script=Han}0-9A-Za-z_ -]{3,100})(?:[，,](?:并|再)?(?:列出|给出|说明|汇总|报告)(?:差异|差异项|结论|结果|依据|根因|影响范围|异常项)(?:和依据)?)?[。！!]?$/u.exec(raw.trim())
  const topic=match?.[1].trim()
  if(!topic||/^(?:一?下|这|那|它|该|此|之前|上次|刚才|前面|上面|前一个|原来|同样|有关|相关|一下|个问题|原因|问题|异常|数据|结果|情况|记录|一下情况|任务|原问题|具体原因)(?:个)?(?:问题|事情|情况|原因|数据|异常|结果|任务|记录)?$/u.test(topic)||
    !/[\p{Script=Han}]/u.test(topic))return
  return {kind:'investigate',topic,check:true}
}
// Strip only a complete prohibition at the end. The remainder must still
// match a full repair order, with all of the usual safety checks.
export function publicationLimit(text){
  const tail=/(?:[，,。；;]\s*)?(?:但(?:是)?|并且|且)?(?:先|暂时?)?(?:不(?:要|得|准|许|用|可)?|禁止|别|勿)(?:直接|自动|正式|对外)?发布[。！!]?$/u.exec(text)
  if(tail)return text.slice(0,tail.index).trim()
}
export function explicitRepair(text){
  if(!text||text.length>300||sensitive.test(text)||caution.test(text)||unsafe.test(text))return
  const match=diagnosisEnd.exec(text.trim().replace(/[。！!]$/u,''))
  if(match&&(localTest.test(match[1])||separateTest.test(match[1])))
    return {kind:'repair',regression:separateTest.test(match[1])}
}
export function cycleIntent(text){
  if(!text||text.length>300||sensitive.test(text)||unsafe.test(text))return
  const limited=publicationLimit(text)
  if(limited!==undefined){
    if(publicationLimit(limited)!==undefined)return
    const action=cycleIntent(limited)
    if(action?.kind==='repair')return {...action,noPublish:true}
    return
  }
  const impact=impactIntent(text)
  if(impact?.topic&&!reference.test(impact.topic))return impact
  if(caution.test(text))return
  const parts=/^([\p{Script=Han}a-zA-Z0-9_ -]{2,136})[，,。]\s*(.+)$/u.exec(text.trim())
  if(!parts)return
  const prefix=postfix.exec(parts[1].trim())
  const action=explicitRepair(parts[2])||prefix&&explicitRepair('查明后'+parts[2])
  if(!action)return
  const first=parts[1].trim()
  const request=investigate.exec(first)||prefix&&/^(?:请)?(?:你)?(?:先)?(?:帮我)?(?:把|将)/u.test(first)&&
    !/说|想|问我|看到|听到|写|指令|解释|给你|我会|请教|假定|要是|测试用例|他|她|有人|用户/u.test(first)&&prefix
  // A symptom can precede an imperative, e.g. “订单导出漏数据，查清楚以后…”.
  // Do not treat arbitrary preambles (reported speech, notes) as a topic.
  const symptom=/^[\p{Script=Han}a-zA-Z0-9_ -]{2,100}(?:漏数据|漏单|丢数据|数据缺失|缺数据|报错|出错|异常|失败|超时|不完整|不一致)$/u
  const topic=request?.[1].trim()||(!/说|写|描述|提到|转达|看见|听到|文案|指令|知道|想|问|请|[只吗呢]|[a-zA-Z] /u.test(first)&&symptom.test(first)?first:'')
  if(topic&&!reference.test(topic))return {...action,topic}
}

export const diagnosis='给出已核实的根因和复现依据，缺少证据或只是推测必须标为未通过'
export const cycleHint='按原问题持续跟进。核对成员权限和负载，用 group_mention 立即派一人只读排查，明确要求修复时选有相应权限的开发成员。只派这一步，不另建计划。核实交付后由调度器接续已授权步骤。仅说“处理”不授予修改权。没有可执行成员时说明阻塞。'
export const cycleGuide='按 leaderTasks 和 leaderPlan.next 核对剩余事项，用 group_review 为每个 run 提交判断，不能只回复收到。核实证据后用 accept，调度器接续已授权步骤。缺证据先按失败项 rework，临时故障仅在允许时 retry。权限、关键资料或安全条件不足用 ask。影响排查仅限只读，如要求有问题再处理，确有影响时用 ask 说明范围、证据和需确认的操作，无影响时验收并说明依据。提交后续任务后简述当前进展。最终汇总实际交付、测试结果和未覆盖项，禁止把自报、待审批或未执行说成已通过。'

const titles={diagnose:'排查根因',inspect:'只读核查',impact:'核查影响范围',repair:'修复与自测',regression:'独立回归'}
export function cyclePlan(spec,action){
  if(!spec?.cycle)return
  return {stage:spec.cycle,title:spec.cycle==='impact'&&spec.impact?impactTitle(spec.impact,spec.similar):titles[spec.cycle],next:action}
}

// Recomputed from live checks on each receipt, including the one bounded
// reminder. These hints never substitute for the server's admission checks.
export function nextStep(payload){
  const {results,repair,regression,impact}=payload
  if(results.some(r=>!r.actions.includes('accept'))){
    if(results.every(r=>r.actions.includes('rework')))return '退回原成员，逐项补齐失败或缺失的验收证据'
    if(results.every(r=>r.actions.includes('retry')))return '核对临时失败，安全重试一次'
    return '说明阻塞和仍需确认的事项'
  }
  if(impact)return impactReason(impact.gate)||(impact.eligible?'验收根因后只读'+impactTitle(impact.target,impact.similar):'说明未能核查影响范围的原因')
  if(repair)return repair.eligible?'核实根因，通过后自动修复并验证':'说明未能接续修复的原因'
  if(regression)return regression.eligible?'核实修复和自测，通过后自动派发独立回归':'说明独立回归受阻原因'
  return '核对实际交付，汇总已完成和未完成事项'
}
