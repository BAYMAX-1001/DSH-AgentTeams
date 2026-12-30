import {numberedWithdrawal,localUndo} from './workflow-current.js'
import {createHash} from 'node:crypto'
import {field,need,Notice} from './store.js'
import {signature,soloRequest,veto} from './policy.js'
import {sensitive} from './group-review.js'
import {userSpeech,distributedWork} from './user-instruction.js'
import {draftRequest} from './workflow-policy.js'
import {operationOrder} from './operation-scope.js'
import {cycleIntent,cyclePlan,explicitRepair,publicationLimit,impactIntent,impactTitle,impactGate,impactReason,nextStep,diagnosis,readIntent} from './leader-cycle.js'

const hash=text=>createHash('sha256').update(text).digest('hex')
const stale='原问题、追加要求或执行进度已变化，请核对当前任务。'
const human=e=>e?.type==='user/message'&&e.data?.source?.kind==='user'&&(!e.data.role||e.data.role==='user')&&e.data.id
export const textOf=m=>m?.content?.filter(b=>b?.type==='text').map(b=>b.text).join('\n').trim()||''
export const requestOf=m=>m.source?.rpcId?.startsWith?.('leader-')?textOf(m).replace(/^@\S+\s+/,''):textOf(m)
const humanInputs=events=>new Map(events.filter(human).map(e=>['u:'+e.data.id,e.data]))
const labels={repair:'查明原因后修复并验证',investigate:'核查影响范围',hold:'暂停后续操作',cancel:'取消后续操作',limit:'禁止发布',question:'跟进追问',note:'补充排查要求'}
const stopping=kind=>kind==='hold'||kind==='cancel'
const affects=(row,anchor)=>row.anchor===anchor||!row.anchor&&row.state==='choose'&&JSON.parse(row.choices).includes(anchor)
// The native editor can submit files and inline images with an explicit
// issue chip. Bind the *admitted* parts, not just the text, to that receipt.
// Never derive write permissions, a repair, or a worker target from files.
const mediaOf=m=>m.content?.filter(b=>b.type==='image'||b.type==='file')||[]
export const digestOf=m=>{
  const refs=mediaOf(m).map(({type,attachment:a})=>[type,a?.attachmentId,a?.name,a?.bytes,a?.mediaType])
  return hash(refs.length?JSON.stringify([textOf(m),refs]):textOf(m))
}
// The editor may interleave images/files and native text. Only the latter
// may impose restrictions. Never promote a file name, OCR or a caption to
// an instruction, or discard material to make an ambiguous grant executable.
export function userInput(m){
  return m?.source?.kind==='user'&&(!m.role||m.role==='user')&&typeof m.id==='string'&&!!m.id&&m.id.length<=240&&
    Array.isArray(m.content)&&m.content.length>0&&m.content.every(b=>b?.type==='image'||b?.type==='file'||
      b?.type==='text'&&typeof b.text==='string'&&!b.attachment&&(!b.role||b.role==='user')&&(!b.source||b.source.kind==='user'))
}
export function messageControl(m){
  if(!userInput(m))return
  const intent=controlIntent(requestOf(m))
  if(intent&&(stopping(intent.kind)||m.content.length===1))return intent
}
const followOf=(m,cmd)=>{
  if(!userInput(m))return
  const intent=(cmd?.intent?.kind!=='scope'&&cmd?.intent)||followIntent(requestOf(m)),media=mediaOf(m)
  if(stopping(intent?.kind))return intent
  if(m.content.length!==1&&['resume','repair','investigate'].includes(intent?.kind)&&!media.length)return
  if(!media.length)return intent
  if(!intent?.pin||media.some(b=>!b.attachment?.attachmentId))return
  return {kind:'question',pin:intent.pin,question:true}
}
const impactFields=i=>i?.impact?{impact:i.impact,conditional:i.conditional,similar:i.similar,requires:i.requires}:{}
const eligibleImpact=i=>!!i&&(!i.requires||i.gate==='met')
const sameImpact=(a,b)=>a?.impact&&a.impact===b?.impact&&a.similar===b.similar&&a.requires===b.requires
function intentOf(row,m){
  if(row.anchor===row.source)return cycleIntent(requestOf(m))||readIntent(requestOf(m))
  const intent=followOf(m)
  if(intent?.kind!=='resume'||!row.resumes)return intent
  return {kind:'repair',resumed:true,regression:!!row.resumeTest,noPublish:!!row.localOnly}
}
// Parse restrictive language separately. Text stripped of quotations or
// examples must never be reused to infer permission to continue or modify.
const newSubject=/^(?:另一个问题|另外(?:一个)?问题|新任务|新问题|另外帮我|换个话题)/u
const issuePin=/^【追加 #([a-f0-9]{10})】\s*/u
const quoted=/“[^”]*”|「[^」]*」|『[^』]*』|‘[^’]*’|"[^"]*"|'[^']*'|《[^》]*》|〈[^〉]*〉|\x60[^\x60]*\x60/gu
const meta=/(?:日志|记录如下|聊天记录|原文|原话|文件(?:正文|内容)|示例|举例|例子|比如|例如|假设|假如|如果|假定|引述|引用|讨论|转述|转达|据说|听说|解释|分析一下|什么意思|这句话|这个词|文案|提示词|说过|写着|曾经|之前说|刚才说|上次说|要求是|(?:他|她|对方|客户|用户|同事|成员|负责人|助理|系统|有人)(?:刚才|之前|曾|在群里)?(?:说|要求|让|发来|回复|提到)|(?:^|[\s\[])(?:log|debug|info|warn|error|assistant|user)\b)/iu
const asking=/[?？]|(?:吗|么|呢|嘛)$|为什么|为何|如何|怎么|是否|能否|什么时候|有没有|是不是|会不会|要不要|可不可以|能不能|该不该|需不需要|已经(?:暂停|停止|取消)|(?:暂停|停止|取消)(?:了|的原因|状态|按钮|功能|失败|成功|后(?!续)|时)|不要(?:暂停|停止|取消)|别(?:暂停|停止|取消)|不用(?:暂停|停止|取消)|不(?:用|必|需要)?等我/u
const negated=/(?:不是|并非|没有|没(?:有)?让|没(?:有)?叫|没(?:有)?说|没(?:有)?要求|无需|不(?:要|必|用|需要|应该|想|该|会|能|许)|别)(?:要|想|请|让|叫|要求|建议|你|大家|成员|先|再|去|暂时|真的|继续|自动|立即|马上|现在|立刻|帮我|直接)*(?:暂停|暂缓|停止|停下|先停|等待|等一等|取消|撤回|撤销|放一放)|(?:不是|并非|没有)(?:让|要|叫|说|要求)?(?:你)?(?:先|暂时)?(?:别|不要|不改|不修|等我|只读)/u
const questionOnly=/^(?:我)?(?:就|只是?|仅仅?)?(?:问问|想问|问一下|了解一下|想了解|想知道)/u
// Preserving the plan or a field is different from stopping its execution.
const keepPlan=/^(?:请|你|先|暂时|就)*(?:别|不要|不用|不必|无需|不需要|不)(?:再)?(?:改[动变]?|修改|更改|调整|变更|动)(?:了|吧|即可)?$/u
const planObject=/(?:之前的?|原来的?|原有的?|原定的?|原|当前的?|现有的?|这个|本次的?)?(?:修复|开发|排查)?计划/u
const keepField=/^(?:请|先)?(?:(?:不用|别|不要|无需)(?:改动?|修改|动)(?:.{1,24}(?:字段|列|号|名称|姓名|金额|日期|时间|单价|数量|人|地址))|.{1,24}(?:字段|列|号|名称|姓名|金额|日期|时间|单价|数量|人|地址)(?:先)?(?:别|不要|不用|无需|不)(?:改动?|修改|动))(?:了)?$/u
const topicOf=subject=>{
  if(subject.length>200)return
  const name=subject.replace(/^(?:请|你|麻烦|关于|对于|针对|把|将|刚才的|之前的|上面那个|刚才那个|那个|这个|该|这次|算了|现在|先|暂时)+/u,'')
    .replace(/(?:先|暂时|都|也|就|的|了|这边|那边|这个|那个|这项|那项|问题|任务|分工|后续|计划|这一步|这步|这部分|自动修复|修复|修正|修改)+$/u,'')
  if(!/^[\p{Script=Han}a-zA-Z0-9_-]{1,60}$/u.test(name)||
    /^(?:我|等|请|希望|注意|算了|还是|目前|现在|只|仅|刚才|刚刚|先前|之前|原来|上次|这|那|上述|当前|本次|本轮|原|查|定位|排查|分析|修复|自动修复|后续|回归|不要|不用|直接|确认|麻烦|任何|所有|全部|整个|代码|文件|修改|改动|操作|执行|工作|流程|指令|要求|一下|接续|自动|独立|结果|原因|报告|结论|方案|下一步|动|碰|改|不|处理|继续|做|等一下|好|行|再|开发|未发|正在|缓一缓)/u.test(name))return
  return name
}
function restriction(text){
  if(text.includes('只读')&&readIntent(text))return
  const speech=userSpeech(text)
    .replace(quoted,s=>{
      const value=s.slice(1,-1)
      // A quoted issue name can narrow a restriction, but a quoted verb
      // is inert, including the future signal in 等我说“开始”再动手.
      return /^[\p{Script=Han}a-zA-Z0-9_-]{1,60}$/u.test(value)&&
        !/暂停|先停|暂缓|停止|撤销|撤回|取消|别|不要|开始|继续|等我|确认|动手|改|修|先|只读/u.test(value)?value:'□'
    })
  const parts=[]
  for(const body of speech.split(/\r?\n/u)){
    for(const sentence of body.match(/[^。！!；;？?]+[？?]?/gu)||[]){
      if(questionOnly.test(sentence.trim()))continue
      for(const clause of sentence.split(/[，,]/u)){
        let part=distributedWork(clause).replace(/\s/g,'').replace(/撤掉|撤下|取消掉/gu,'撤销')
        // Withdrawing a numbered requirement is local to that item. Keep
        // processing any accompanying pause, operation or whole-plan stop.
        if(numberedWithdrawal.test(part)||localUndo.test(part))continue
        if(!part||planObject.test(part)&&keepPlan.test(part.replace(planObject,''))||keepField.test(part))continue
        part=part.replace(/^如果(?:发现|出现|有)(?:了)?(?:问题|异常|错误)(?:的话)?(?=先|请|暂时|别|不要|$)/u,'')
        // A request to see logs does not turn the user's next clause into
        // log output. A quoted speaker or a hypothetical still scopes the rest.
        if(/(?:看|查|核对|给我|发我|调取|读取).{0,16}日志$|日志(?:发给我|发我|给我|贴出来|拿来|传给我)(?:看看?|一下)?$/u.test(part))continue
        if(/^(?:请)?(?:帮我)?分析一下$/u.test(part))continue
        if(meta.test(part)||/转发|转贴|转载/u.test(part))break
        if(!part||asking.test(part)||negated.test(part)||/^(?:请问|假设|可以请问)/u.test(part))continue
        if(/[“”「」『』‘’"'〈〉《》\x60]|^(?:请)?(?:帮我)?(?:排查|调查|核查|分析|定位|检查|查看|查询|复现|解决|测试)(?:一下)?(?:暂停|停止|取消|撤回|撤销)/u.test(part))continue
        // Adverbs in front of an explicit stop are not names of tasks.
        // Keep topic qualifiers intact (including names starting with 并/先).
        part=part.replace(/^(?:请|麻烦|你|帮我|现在|同时|并且|并|然后|顺便|立即|马上|立刻|先|直接)+(?=暂停|停止)/u,'')
        parts.push(part.replace(/^(?:请)?(?:等等|等一下|等一等|稍等一下|稍等)$/u,'先等等'))
      }
    }
  }
  const compact=parts.join('，')
  // Only explicit references to this round may constrain an active plan.
  // A stand-alone named question must not inherit a previous assignment.
  const investigator=/^(?:本轮|本次|这次|此轮)(?:仅|只)(?:能|可)?(?:允许|让|找|由|交给|委派给?)[@＠]?[^，]{1,32}?(?:查询|核对|排查|查明|分析|调查|定位|检查|查看|核查)([^，]{0,60})$/u.exec(compact)
  if(investigator&&!/修复|修改|实现|开发|提交|发布|部署|写入|改动/u.test(compact)){
    const subject=investigator[1].replace(/(?:漏导|异常|故障|缺失)?(?:的?原因|问题)$/u,'')
    const stopTopic=topicOf(subject)
    if(stopTopic||!subject)return {kind:'hold',question:false,repairOnly:true,memberRead:true,...stopTopic&&{stopTopic}}
  }
  const gate=/(?:先|只|仅)(?:需(?:要)?)?(?:要|给我|让我|发(?:给)?我|告诉我|给我发|向我汇报|给我汇报|给我说|说|说明|看)(?:看(?:一下|看)?|过目|一下)?(?:原因|根因|结论|方案|排查结果|结果|分析|计划|报告)|先(?:给我|发(?:给)?我|让我)(?:看(?:看|一下)?|过目)|先(?:汇报|报告|列个方案)|(?:等(?:待)?|待我|先问|先请|需(?:要)?|必须)(?:我|我来|我先|用户)?(?:确认|同意|批准|点头|审核|看过|看完|说(?:□|可以了?|开始|继续|好))|(?:我|用户)?(?:确认|同意|批准|审核|看完)(?:了|之后|以后|后)?(?:你)?(?:才|再|才能)(?:去)?(?:动手|修|改|做|执行|继续|处理)|我(?:还)?没(?:有)?(?:确认|点头|同意|批准)(?:之前|前)/u
  const preview=/(?:先|(?:查完|查明|定位|排查完)(?:原因|问题)?后)(?:把|将|发)?(?:方案|原因|结论|计划|结果)?(?:发|给|发给)我(?:看看?|过目)|先(?:把|将)?(?:方案|原因|结论|计划|结果)(?:发|给|发给)我|(?:先把|先将|(?:把|将)(?=[^，]{0,60}先))(?:[\p{Script=Han}a-zA-Z0-9_-]{1,50}的)?(?:定位|排查|调查|分析)?(?:结果|原因|根因|结论|方案|报告)(?:先)?(?:发给?|同步给|给|告诉)我(?:看看?|过目|再说)?/u
  const halt=/(?:暂停|暂缓|撤销|撤回|取消|停止|停下|先停|停一下|先等等|先缓一缓|放一放|先放放|先搁置|先问我|先确认(?=，|$)|只查|只排查|只分析|仅分析|只读|只定位|(?:别|勿|不(?:要|必|需(?:要)?|用|得|许|准|允许|可|再)?|无需|禁止)(?:你|再|直接|马上|擅自|自动|自行|着急|急着|立刻|继续|先|往下|向下)*(?:动手|动代码|动文件|碰代码|碰文件|动(?=[了，]|$)|改动?|修(?:改|复|正)?|做|执行|操作|提交|写入|推进|处理|回归|后续回归|独立回归|自动接续|继续))/u
  const signoff=/(?:等(?:待)?我(?:明确|亲自|最后|先)?(?:说了?|通知|发话|答复|回复|许可|确认|点头|批准|同意)|(?:我|用户)(?:明确|亲自)?(?:点头|批准|同意|确认|看过|看完|审核通过|说可以|说了)(?:了|之后|以后|后)?(?:你)?(?:才|再|才能)(?:去)?(?:动手|修|改|做|执行|继续|处理|开始)|(?:定位|排查|调查|分析|查)(?:完|好|清楚|明)(?:成)?(?:原因|问题)?(?:之后|后)?(?:发给?|给)我(?:看(?:一眼|一下|看)?|过目))/u
  const approval=/(?<!不)(?:(?:必须|需要?|务必)(?:先)?(?:经(?:过)?|获(?:得)?|征得)?(?:我|用户)(?:的|亲自|明确)?(?:批准|授权|同意|许可|确认|审批|拍板)|(?:等(?:待)?|待)我(?:来|先|亲自)?拍板|(?:未(?:经(?:过)?|获(?:得)?|征得)|没(?:有)?(?:经(?:过)?|获(?:得)?|征得))我(?:的|明确)?(?:批准|授权|同意|许可|确认|审批)|(?:先)?过我这关|(?:我|用户)(?:批准|确认|拍板|同意)(?:了|之后|以后|后)?(?:才[能可]?|再)(?:开始)?(?:动手|修|改|写|落盘|执行))/u
  const explicitGate=/(?<!不|无需|不用|不必|不需|需)(?:(?:接下来的?|之后的?)?(?:代码修改|修改代码|修复|改代码|修改)?(?:都)?要(?:先)?(?:经(?:过)?|获(?:得)?|征得)?我(?:的|明确)?(?:授权|同意|批准|许可)|没(?:有)?收到我(?:的|明确)?(?:同意|批准|授权)(?:之前|前)|修复这(?:一)?步(?:先)?卡一下(?=，我看完.{0,18}再决定)|修复(?:还)?得等我(?:，|$))/u
  const beforeWrite=/(?:改代码|修改代码|修复|修正|改动|修改|动手)(?:之)?前(?:必须|需要?|得|要)?(?:先)?(?:问过?我|请我确认|我确认|我批准)|(?:修复|修改)方案(?:发给?|给)我(?=，我看完再说)/u
  const match=[compact.match(explicitGate),compact.match(gate),compact.match(preview),compact.match(signoff),compact.match(approval),compact.match(beforeWrite)].filter(Boolean).sort((a,b)=>a.index-b.index)[0]
  const stop=compact.match(halt)
  if(!match&&!stop)return
  const start=Math.min(match?.index??Infinity,stop?.index??Infinity)
  const before=compact.slice(0,start).split('，').at(-1)
  const after=compact.slice(start).split('，')[0]
  const previewTopic=/(?:把|将)([\p{Script=Han}a-zA-Z0-9_-]{1,50})的(?:原因|根因|结果|方案|报告)/u.exec(after)?.[1]
  const object=after.slice(stop?.[0].length||0).replace(/^(?:一下)?(?:你|直接|自动|再|继续)?(?:改动?|修改|修复?)?/u,'')
    .replace(/(?:的?(?:自动)?(?:修复|修改)|了)$/u,'')
  const ordinal=/第([一二三四五六七八九十]{1,3}|[1-9]\d?)(?:步|阶段)/u.exec(before+after)?.[1]
  const step=ordinal&&(+ordinal||['','一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四','十五','十六'].indexOf(ordinal))
  const subject=stop?.index===start&&/^(?:只查|只排查|只分析|只定位)/u.test(stop[0])?object.replace(/(?:的?原因|问题)$/u,''):object
  const stopTopic=step>0?undefined:topicOf(before.replace(/(?:必须|务必|需要?|先)$/u,''))||topicOf(previewTopic||'')||(stop?.index===start&&object!==after&&topicOf(subject))
  const cancel=/(?:取消|撤销|撤回|停止|不用|无需|不必|不需要)(?!发布)|(?:别|不要)再做了/u.test(after)||
    parts.some(part=>/(?:取消|撤销|撤回|停止)(?:自动)?(?:修复|修正|修改)/u.test(part))
  const planOnly=/计划/u.test(after+before)&&!/看.{0,3}计划|计划.{0,3}给我/u.test(after+before)
  const repairStep=/(?:修复|修正|修改)(?:的|这个|这项)?(?:分工|任务|工作|步骤|这一步|这步)/u.test(before+after)
  const whole=planOnly||!repairStep&&/(?:整个|全部|所有|本次|这个|这次|当前)(?:分工|任务|工作|流程)|(?:暂停|停止|取消)[\p{Script=Han}a-zA-Z0-9_-]{0,40}(?:分工|任务|工作)(?!流)|(?:别|不要)再做了/u.test(compact)
  return {kind:cancel?'cancel':'hold',question:false,...stopTopic&&{stopTopic},...step>0&&{step,planOnly:true},
    ...match&&!cancel&&{confirmation:true},...planOnly&&{planOnly},...whole&&{whole},
    ...cancel&&(whole||/停止/u.test(compact))&&{halt:true},
    repairOnly:!whole&&(!!match||/修|改|动手|提交|写入|代码|文件|只查|只排查|只分析|只读|只定位|仅定位|不做任何变更/u.test(compact)),
    .../后续操作|后续分工|后续任务|下一步|往下|向下/u.test(compact)&&{continuation:true},
    .../回归/u.test(compact)&&!/修复|别改|不改|动手/u.test(compact)&&!match&&{regressionOnly:true}}
}
function resume(text){
  // A resume never grants permission on its own. Accept one unquoted,
  // imperative command only; revalidate its target and prior grant later.
  const command=text.trim().replace(/[。！!]$/u,'').replace(/^(?:请|你|我确认了[，,]|我同意了[，,]|现在)/u,'')
  if(meta.test(command)||asking.test(command)||/转发|转贴|转载/u.test(command))return
  if(/^(?:我)?(?:已(?:经)?)?(?:同意|批准|确认|允许|可以)(?:了)?[，,]?\s*(?:可以)?(?:开始|继续|恢复|执行|进行)?(?:本地)?(?:修复|修改|修正|修|改代码)(?:了|吧)?$/u.test(command))
    return {kind:'resume',question:false,repairOnly:true}
  const m=/^([\p{Script=Han}a-zA-Z0-9_-]{1,50}?[，,]?)?(继续|恢复|解除暂停)([\p{Script=Han}a-zA-Z0-9_-]{0,50})$/u.exec(command)
  if(!m)return
  const before=(m[1]||'').replace(/[，,]$/u,''),after=m[3]
  if(/别|不|无需|应该|建议|可以|允许|已|需要|希望|确认|等|再说|还|时|后(?!续)|前|如何|还是|说|假如|再|暂|条件|解释|申请|讨论|要|吗|呢|只|且|并|汇报|查|核对|解释|回答|讲解|分析/u.test(before+after))return
  // With a named prefix the suffix must be a single operation. Never
  // discard a second topic, as in 订单导出继续修复发票.
  if(before&&after&&!/^(?:(?:自动)?修复|修改|执行|推进|处理|操作|做|运行|下一步|计划|任务|分工|工作)?(?:吧|了)?$/u.test(after))return
  const target=(before||after).replace(/(?:的?(?:自动)?修复|修改|执行|推进|处理|操作|运行|做|吧|了)+$/u,'')
  const planOnly=/计划/u.test(command),whole=planOnly||/整个|分工|任务|工作/u.test(command)
  const stopTopic=topicOf(target)
  if(!stopTopic&&target&&!/^(?:本次|这次|整个|这个|当前|原|全部)?(?:分工|任务|工作|计划|后续|下一步|流程|自动修复|修复)?$/u.test(target))return
  return {kind:'resume',question:false,...stopTopic&&{stopTopic},...whole&&{whole},...planOnly&&{planOnly},repairOnly:/修复|修改/u.test(command)}
}
export function controlIntent(raw){
  if(!raw)return
  const pin=raw.match(issuePin),text=raw.slice(pin?.[0].length||0).trim()
  if(!text||newSubject.test(text))return
  const limited=raw.length<=2000&&publicationLimit(text)
  const local=limited&&resume(limited)
  if(local?.repairOnly)return {...local,noPublish:true,pin:pin?.[1]}
  const restrictedRepair=raw.length<=2000&&/^([^，,。；;]+)[，,。；;]\s*(?:但(?:是)?)?(?:(?:禁止|不要|不准|不得|别|勿|不)(?:自动|直接)?(?:提交(?:代码)?|发布|部署(?:到生产环境)?|推送|外发|上传)(?:[、和或，,]\s*)?)+[。！!]?$/u.exec(text)
  const approved=restrictedRepair&&resume(restrictedRepair[1])
  if(approved?.repairOnly)return {...approved,pin:pin?.[1],...operationOrder(text,false)?.publish==='deny'&&{noPublish:true}}
  const intent=raw.length<=2000&&resume(text)||restriction(text)
  if(intent)return {...intent,pin:pin?.[1]}
}
// Deliberately narrow. Similar topics, pasted examples and member output never
// authorize a change. Issue IDs are routing hints, not permission tokens.
export function followIntent(raw){
  if(!raw)return
  if(raw.length>2000)return controlIntent(raw)
  const pin=raw.match(issuePin)
  let text=raw.slice(pin?.[0].length||0).trim()
  if(!text||!pin&&newSubject.test(text))return
  const limited=publicationLimit(text)
  if(limited!==undefined){
    if(!limited)return {kind:'limit',noPublish:true,pin:pin?.[1],question:false}
    if(/^(?:请)?只修(?:复)?(?:并(?:验证|测试|自测))?$/u.test(limited))
      return {kind:'repair',noPublish:true,pin:pin?.[1],question:false}
    if(publicationLimit(limited)!==undefined)return
    text=limited
  }
  const restricted=controlIntent(text)
  if(restricted)return {...restricted,pin:pin?.[1],...limited&&{noPublish:true}}
  const impact=impactIntent(text)
  if(impact)return {...impact,pin:pin?.[1]}
  // A question about a similar case is a question for the leader, not
  // authorization for another investigation. Only the full imperative above
  // may request a read-only investigation.
  if(/[?？]$/u.test(text)&&impactIntent(text.slice(0,-1)))return {kind:'question',pin:pin?.[1],question:true}
  // Split follow-up questions only after attempting a full instruction.
  // “查明后修复。再跑一遍测试” is one order, not an unattended second step.
  const direct=explicitRepair(text)
  if(direct)return {kind:'repair',pin:pin?.[1],question:false,...direct.regression&&{regression:true},...limited&&{noPublish:true}}
  const clauses=text.split(/[。！!；;\n]+|[，,](?=顺便|另外还|同时|还有|再确认)/u).map(s=>s.trim()).filter(Boolean)
  const compact=clauses[0]?.replace(/[\s，,]/g,'')||''
  // Only a complete imperative suffix grants a second hand-off. Do not
  // interpret a question, arbitrary assignee, or quoted example as approval.
  const regression=/(?:修复|修好)(?:完成)?(?:后)?(?:并|然后|再|接着|并且)(?:交给|让|由)(?:另一名成员|另一位成员)(?:进行|做|执行|跑一轮|跑)?回归(?:测试|验证)?$/u
  const explicit=explicitRepair(clauses[0])
  const separate=regression.test(compact)||!!explicit?.regression
  const command=separate?compact.replace(regression,'修复'):compact
  const stop=/(?:别|不必|不用|不要|无需|取消|暂停|撤销|撤回|停止|停一下|先停|先不|暂不|等我|确认后|先问我|先确认|禁止|只查|只排查|只分析|不允许|不修|不改)/
  const repair=/^(?:请)?(?:你)?(?:等(?:你|他|她|成员)?|待)?(?:查到|查明|查清楚?|排查完(?:成)?|查完|定位(?:到)?|找到|确认|弄清|分析完(?:成)?)(?:了)?(?:对应的?|具体的?|这个|该|上述|相关的?)?(?:问题|原因|根因|异常|故障|问题原因|问题的原因)?(?:了)?(?:(?:之|以)?后|就)(?:请|就|你|再|直接|立即|马上|自动|帮我|去)*(?:(?:启动|进入|开启|执行|走|运行|开始)(?:自动)?修复(?:工作流|流程)(?:去修复)?|(?:开始|进行)?修复?(?:该问题|这个问题|它|一下)?|修好(?:它)?)$/u
  const question=s=>/^(?:顺便|同时|也请|再确认|还有|另外还|查(?:到|完|明).{0,12}后.{0,4}顺便)/.test(s)&&
    /[？?]|吗$|是否|有没有|受不受|告诉我|影响范围|哪些|多少|什么|怎么|为什么/.test(s)
  let kind
  if((repair.test(command)||explicit)&&clauses.slice(1).every(question)&&
    !sensitive.test(text)&&!stop.test(text)&&!/[“”「」‘’"'〈〉《》\x60]|示例|举例|比如|假设|引用|讨论|是否修复|能否修复|[勿禁]|仅分析|只读|等确认|不许|不可|不得|不能改|不要改/.test(text))kind='repair'
  else if(/^(?:排查时|查的时候|排查的时候|补充要求[：:]|重点(?:查|检查|排查|看)|排查重点)/.test(text)&&!sensitive.test(text))kind='note'
  else if(question(text)||/^(?:追问[：:]|再问一下|这个问题|刚才那个问题|上面那个问题|查到后|查完后|排查完后|查明后|定位后)/.test(text))kind='question'
  else if(pin)kind=/[？?]|吗$|是否|有没有|为什么|怎么|哪些|多少|什么|修复/.test(text)||sensitive.test(text)?'question':'note'
  if(kind)return {kind,pin:pin?.[1],question:kind==='question'||kind==='repair'&&clauses.length>1,
    ...kind==='repair'&&separate?{regression:true}:{},
    ...limited&&{noPublish:true}}
}

export class GroupFollowups{
  constructor(group){
    this.group=group
    this.db=group.db
    this.claims=new WeakMap()
    this.errors=new Map()
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_addenda('+
      'session TEXT NOT NULL,binding TEXT NOT NULL,source TEXT NOT NULL,digest TEXT NOT NULL,kind TEXT NOT NULL,'+
      'anchor TEXT,choices TEXT NOT NULL,state TEXT NOT NULL,nextRun TEXT,note TEXT,PRIMARY KEY(session,binding,source));'+
      'CREATE INDEX IF NOT EXISTS group_addenda_anchor ON group_addenda(session,binding,anchor);')
    // A new user event must own the resumed dispatch. Retain the original
    // authorization and pause by ID, without copying the conversation.
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_repair_resumes('+
      'session TEXT,binding TEXT,source TEXT,grantSource TEXT,holdSource TEXT,regression INTEGER,noPublish INTEGER,'+
      'PRIMARY KEY(session,binding,source));')
    // Audit only identities and state transitions. Keep the user text on its
    // native, withdrawable message. No synthetic dates for pre-upgrade rows.
    this.db.db.exec("CREATE TABLE IF NOT EXISTS group_directive_events("+
      "revision INTEGER PRIMARY KEY,session TEXT,binding TEXT,anchor TEXT,source TEXT,kind TEXT,state TEXT,run TEXT,at INTEGER);"+
      "CREATE INDEX IF NOT EXISTS group_directive_issue ON group_directive_events(session,binding,anchor,revision);")
    for(const [name,op] of [['add','INSERT'],['change','UPDATE OF state,anchor,nextRun']])
      this.db.db.exec('CREATE TRIGGER IF NOT EXISTS group_directive_'+name+' AFTER '+op+' ON group_addenda '+
        "WHEN NEW.kind IN ('repair','investigate','hold','cancel','limit') BEGIN "+
        "INSERT INTO group_directive_events(session,binding,anchor,source,kind,state,run,at) "+
        "VALUES(NEW.session,NEW.binding,NEW.anchor,NEW.source,NEW.kind,NEW.state,NEW.nextRun,CAST(unixepoch('subsec')*1000 AS INTEGER)); END;")
  }
  active(sid,binding){
    // A read-only summary correction keeps the batch in 'sent'. It must
    // never make an accepted assignment eligible for new work again.
    return this.db.all("SELECT DISTINCT d.anchor FROM group_dispatches d WHERE d.session=? AND d.binding=? "+
      "AND d.state IN ('pending','sent') AND NOT (d.state='sent' AND d.attempts>1 AND "+
      "EXISTS (SELECT 1 FROM group_leader_reviews l WHERE l.run=d.run AND l.action='accept') AND "+
      "EXISTS (SELECT 1 FROM group_dispatches b JOIN group_receipt_rechecks c ON c.run=b.run "+
      "WHERE b.session=d.session AND b.message=d.message AND b.anchor=d.anchor))",sid,binding)
      .map(r=>r.anchor).filter(a=>this.group.workflow.replay.unchanged(sid,a)&&!this.group.control.isWorkStopped(sid,a))
  }
  // Whole assignments and plans use GroupWork. A restriction on an
  // ordinary hand-off leaves the investigator free to return evidence.
  controls(sid,binding,anchor,intent){
    if(intent.whole||intent.planOnly)return false
    const rows=this.rows(sid,binding,anchor)
    if(intent.kind==='resume')return rows.some(r=>r.kind==='repair'&&r.state==='held')
    if(intent.repairOnly||intent.regressionOnly||intent.continuation)return true
    return rows.some(r=>['repair','investigate'].includes(r.kind)&&['pending','held','started','regression-cancelled'].includes(r.state))
  }
  pausedRepair(sid,binding,anchor,inputs,exclude,repairOnly){
    if(this.group.control.isWorkPaused(sid,anchor)||this.group.control.isWorkStopped(sid,anchor)||
      this.db.get("SELECT 1 FROM group_dispatches WHERE session=? AND binding=? AND anchor=? AND state='sent'",sid,binding,anchor))return
    const rows=this.rows(sid,binding).filter(r=>r.source!==exclude&&affects(r,anchor))
    if(rows.some(r=>r.state==='choose'&&stopping(r.kind)))return
    const grant=rows.findLast(r=>r.anchor===anchor&&r.kind==='repair')
    const gate=rows.findLast(r=>r.anchor===anchor&&stopping(r.kind)&&
      !(inputs.has(r.source)&&followOf(inputs.get(r.source))?.regressionOnly))
    if(grant?.state!=='held'||grant.nextRun||gate?.kind!=='hold'||gate.ordinal<=grant.ordinal||
      !this.valid(grant,inputs)||!this.valid(gate,inputs))return
    if(!repairOnly&&rows.some(r=>r.ordinal>grant.ordinal&&r.kind==='hold'&&inputs.has(r.source)&&
      followOf(inputs.get(r.source))?.confirmation))return
    const rule=intentOf(grant,inputs.get(grant.source))
    if(rule?.kind!=='repair')return
    const test=rule.regression&&!rows.some(r=>r.ordinal>grant.ordinal&&r.state==='pending'&&
      stopping(r.kind)&&inputs.has(r.source)&&followOf(inputs.get(r.source))?.regressionOnly)
    return {grant:grant.resumes||grant.source,hold:gate.source,test:!!test,noPublish:!!rule.noPublish}
  }
  // Reading the committed user event again avoids granting a repair from
  // tool arguments, the most recent unrelated message or a quoted handoff.
  cycle(session,anchor){
    const input=session.snapshotEvents().find(e=>human(e)&&'u:'+e.data.id===anchor)?.data
    if(!userInput(input)||input.content.length!==1||input.content[0].type!=='text'||session.header?.origin||draftRequest(requestOf(input)))return
    const intent=cycleIntent(requestOf(input))||this.group.scheduler?.readClaim(session,anchor)
    if(intent){
      if(intent.impact&&this.reserved(session.id,this.group.room.workspace.route(session.id)?.bindingId,anchor))return
      return {...intent,digest:hash(textOf(input))}
    }
  }
  automatic(sid,binding,snap){
    const {mode,autoPlan}=this.group.workflow.policy(sid,binding,snap)
    return autoPlan&&mode==='direct'
  }
  stage(from,tasks,intent){
    const {sid,binding,snap,anchor}=from
    if(!intent)return
    need(!this.group.intents?.cancelled(sid,binding,anchor),'这条指令已撤回，请等待新的用户要求。')
    const {mode,autoPlan,stepwise}=this.group.workflow.policy(sid,binding,snap)
    if(!autoPlan)return
    need(mode==='direct','本会话要求委派前确认，请用 group_plan 提交计划草案。')
    need(tasks.length===1&&!tasks[0].source,'只派一位成员只读排查原问题，核实后按授权接续。')
    const [task]=tasks
    // A conditional fix uses a read-only investigation instead of a workflow.
    // Retain the user's sign-off choice on its receipt across policy changes.
    if(stepwise)task.spec.stepwise=true
    if(intent.kind==='repair')need(!veto(task.member,'write',{})||!veto(task.member,'edit',{}),'该成员没有本地修复权限。请选择有权限的开发成员，或向用户说明限制。')
    need(!this.db.get('SELECT 1 FROM group_jobs g JOIN team_session_runs s ON g.run=s.run WHERE g.session=? AND g.anchor=? AND s.request<>?',sid,anchor,task.request),'此问题已登记排查，请等待原分工回执。')
    need(task.spec.acceptance.length<8||task.spec.acceptance.includes(diagnosis),'请为根因验收预留一个条件。')
    if(intent.check){
      task.spec.acceptance.push('给出实际核查依据和结论，无法核实的项目明确标为未通过')
      task.spec.cycle='inspect'
      task.text=field('仅只读核查「'+from.userText+'」。本轮禁止修改、运行命令、转派或对外操作。'+task.text,4000)
      return
    }
    if(!task.spec.acceptance.includes(diagnosis))task.spec.acceptance.push(diagnosis)
    task.spec.cycle='diagnose'
    const cause=intent.requires==='change'?'请明确是否由之前修改导致，并给出修改前后比对或复现依据。':''
    task.text=field('仅只读排查「'+intent.topic+'」，核实根因并报告依据。'+cause+'本轮禁止修改、转派或对外操作。排查范围：'+task.text,4000)
  }
  register({sid,binding,anchor},intent){
    need(this.db.sql("INSERT OR IGNORE INTO group_addenda VALUES(?,?,?,?,?,?,?,'pending',NULL,NULL)",
      sid,binding,anchor,intent.digest,intent.kind,anchor,JSON.stringify([anchor])).changes,stale)
  }
  prepare(session,m,cmd){
    if(!session?.snapshotEvents||session.header?.origin||session.header?.id!==session.id||!userInput(m))return
    const text=textOf(m)
    if(!text)return
    const intent=followOf(m,cmd)
    if(!intent||intent.whole||text.includes('\n\n')&&!stopping(intent.kind))return
    const sid=session.id,source='u:'+m.id,r=this.group.room.workspace.route(sid)
    if(!r?.bindingId||r.kind!=='team'||r.denied||!r.active||r.archived||r.pending)return
    const binding=r.bindingId
    const candidates=this.active(sid,binding)
    if(!candidates.length&&!intent.pin)return
    const inputs=humanInputs(session.snapshotEvents())
    if(inputs.has(source)&&[...inputs.keys()].at(-1)!==source)return
    inputs.delete(source)
    let choices=candidates.filter(a=>inputs.has(a))
    if(!choices.length&&!intent.pin)return
    const previous=[...inputs.keys()].at(-1)
    const prior=this.db.get('SELECT anchor FROM group_addenda WHERE session=? AND binding=? AND source=?',sid,binding,previous)
    const focus=this.group.workflow.focus
    const resuming=intent.kind==='resume'
    if(!intent.pin&&!resuming&&focus.active(sid)&&(focus.refersToStep(text)||!intent.stopTopic&&
      !choices.includes(previous)&&!choices.includes(prior?.anchor)))return
    if(intent.stopTopic){
      choices=choices.filter(a=>userSpeech(textOf(inputs.get(a))).replace(/\s/g,'').includes(intent.stopTopic))
      if(!choices.length&&!intent.pin)return
    }
    if(resuming){
      const held=choices.filter(a=>this.pausedRepair(sid,binding,a,inputs,undefined,intent.repairOnly))
      if(!held.length&&!intent.pin&&!choices.some(a=>this.rows(sid,binding,a).some(r=>stopping(r.kind)||r.kind==='repair'&&r.state==='cancelled')))return
      choices=held
    }else if(!intent.pin&&!intent.stopTopic&&intent.repairOnly&&choices.length>1){
      const repairs=new Set(this.rows(sid,binding).filter(r=>r.kind==='repair'&&
        ['pending','held','started','regression-cancelled'].includes(r.state)).map(r=>r.anchor))
      const conflicts=choices.filter(a=>repairs.has(a))
      if(conflicts.length)choices=conflicts
    }
    const matches=intent.pin?choices.filter(a=>hash(a).startsWith(intent.pin)):choices
    const original=textOf(inputs.get(matches[0])||{})
    const topic=intent.topic?.replace(/^(?:这个|那个|该)/u,'').replace(/的?问题$/u,'')
    // Never silently attach a named independent investigation to whichever
    // job happened to be active. Deictic follow-ups require a unique target.
    if(intent.topic&&!intent.pin&&!/^(?:这个|那个|该)/u.test(intent.topic)&&
      (!topic||!choices.some(a=>textOf(inputs.get(a)).includes(topic))))return
    const safeTopic=(!topic||original.includes(topic))&&(!['repair','investigate'].includes(intent.kind)||
      /查|定位|原因|分析|排除|问题|故障|异常|调查|核实|诊断|漏数据|漏单|缺失|报错|失败/.test(original)||
      intent.kind==='investigate'&&!!readIntent(requestOf(inputs.get(matches[0])||{})))
    const selected=matches.length===1&&!!(intent.pin||intent.stopTopic||stopping(intent.kind)||resuming||
      safeTopic&&(matches[0]===previous||matches[0]===prior?.anchor))
    const anchor=selected?matches[0]:null
    return {sid,binding,source,choices:matches,anchor,kind:resuming?'repair':intent.kind,resuming,digest:digestOf(m),regressionOnly:intent.regressionOnly,
      noPublish:intent.noPublish,confirmation:intent.confirmation,media:mediaOf(m).length>0}
  }
  claim(session,m,cmd){
    // Two human messages can be claimed in one turn before the idle hook.
    // Preserve a previously committed restriction before replacing its claim.
    if(this.claims.has(session))this.flush(session)
    if(!userInput(m))return
    this.group.intents?.claim(session,m,requestOf(m))
    const row=this.prepare(session,m,cmd)
    if(row)this.claims.set(session,row)
    else this.claims.delete(session)
  }
  // DSH builds runtime context before publishing the user event. A claim
  // can guide this turn, but cannot start work until the input is committed.
  hint(session,source){
    const row=this.claims.get(session)
    if(!row||row.source!==source)return ''
    if(!row.choices.length)return '所选原任务已结束或已变更，本次追加未送达。请用户重新选择目标，不能猜测、派单或声称已安排。'
    if(!row.anchor)return '这条追加消息的目标不唯一。请用户在消息下选择原问题，不能猜测、派单或声称已安排。'
    if(row.media&&row.kind==='question')return '用户补充的附件属于 '+row.anchor+'，由你核对本次材料，不要改派或据此自动执行修复。'
    const action=row.kind==='repair'?'已识别查明后直接修复。交付核实后由调度器接续修复和验证，先说明等待排查，不能声称已启动。':
      row.kind==='investigate'?'原分工验收后接续只读影响核查。后续处理范围不明时不得擅自修改。':
      row.regressionOnly?'用户已叫停后续独立回归。已派发的修复保留。':
      row.kind==='note'?'补充将按实际成员接收状态显示。':labels[row.kind]+'。'
    return '本条追加属于 '+row.anchor+'。'+action+(row.noPublish?'禁止发布。':'')+
      (row.confirmation?'先说明现有结论或方案，等待用户明确确认，不得修改。':'')+' 简短回复，不重复新建分工。'
  }
  controlClaim(session,m,cmd){
    let row=this.claims.get(session)
    // Some host paths publish a committed event without a pre-turn claim.
    // Only admit a fresh restriction here, never a grant from history.
    if(!row&&session?.snapshotEvents&&m?.source?.kind==='user'&&stopping(followOf(m,cmd)?.kind)){
      const events=session.snapshotEvents(),latest=events.findLast(human)
      if(latest?.data.id===m.id&&events.lastIndexOf(latest)>events.findLastIndex(e=>e.type==='turn/start'||e.type==='turn/end')){
        row=this.prepare(session,m,cmd)
        if(row)this.claims.set(session,row)
      }
    }
    return row?.source==='u:'+m?.id&&(row.resuming||stopping(row.kind)||row.kind==='limit')
  }
  // A mixed choice (plan or ordinary follow-up) is selected in GroupWork's
  // transaction. Never turn an old selection into a new repair permission.
  applyControl(session,m,anchor){
    const sid=session.id,binding=this.group.room.workspace.route(sid)?.bindingId
    const source='u:'+m.id,rule=followOf(m),inputs=humanInputs(session.snapshotEvents())
    const order=[...inputs.keys()]
    need(binding&&m.source?.kind==='user'&&inputs.has(source)&&digestOf(inputs.get(source))===digestOf(m)&&
      this.active(sid,binding).includes(anchor)&&this.group.workflow.replay.unchanged(sid,source)&&
      (stopping(rule?.kind)||rule?.kind==='resume')&&this.controls(sid,binding,anchor,rule),stale)
    const newer=new Set(order.slice(order.indexOf(source)+1))
    need(!this.rows(sid,binding).some(r=>affects(r,anchor)&&newer.has(r.source)&&
      (stopping(r.kind)||r.kind==='repair'||r.kind==='limit')),stale)
    const kind=rule.kind==='resume'?'repair':rule.kind
    need(this.db.sql("INSERT OR IGNORE INTO group_addenda VALUES(?,?,?,?,?,?,?,'pending',NULL,NULL)",
      sid,binding,source,digestOf(m),kind,anchor,JSON.stringify([anchor])).changes,stale)
    this.attach(session,{sid,binding,anchor,source,kind},m)
  }
  observe(session,m,cmd){
    const row=this.claims.get(session)
    if(!row||row.source!=='u:'+m?.id||!userInput(m)||digestOf(m)!==row.digest)
      return this.group.intents?.observe(session,m)
    const {sid,binding,anchor,choices,kind,source,digest}=row
    if(row.failed)return
    const inputs=humanInputs(session.snapshotEvents())
    if(!userInput(inputs.get(source))||digestOf(inputs.get(source))!==digest)return
    if(['repair','investigate'].includes(kind)&&[...inputs.keys()].at(-1)!==source)return
    if(this.group.intents?.cancelled(sid,binding,source))return
    let inserted
    try{
      inserted=this.db.tx(()=>{
        const route=this.group.room.workspace.route(sid)
        need(route?.bindingId===binding&&route.active&&!route.denied&&!route.archived&&!route.pending&&
          this.group.room.sessions.current(this.group.room.sessions.binding(sid),session)&&
          this.group.workflow.replay.unchanged(sid,source),stale)
        const result=this.db.sql('INSERT OR IGNORE INTO group_addenda VALUES(?,?,?,?,?,?,?,?,NULL,NULL)',
          sid,binding,source,digest,kind,anchor,JSON.stringify(choices),anchor?'pending':'choose')
        if(result.changes&&kind!=='note')this.attach(session,row,m)
        return result.changes
      })
      if(inserted&&this.controlClaim(session,m,cmd))this.errors.delete(sid)
    }catch(error){
      if(!this.controlClaim(session,m,cmd))throw error
      row.failed=true
      const notice={source,anchor,binding,failed:true,message:'操作未生效，请核对原分工后重试，或在团队面板暂停。'}
      this.errors.set(sid,notice)
      return notice
    }
    if(inserted&&kind==='note')this.attach(session,row,m)
    this.group.intents?.observe(session,m)
  }
  flush(session){
    this.group.control?.work?.flush?.(session)
    const row=this.claims.get(session)
    if(row)this.observe(session,session.snapshotEvents().findLast(e=>human(e)&&'u:'+e.data.id===row.source)?.data)
    this.group.intents?.flush(session)
    this.claims.delete(session)
  }
  reserved(sid,binding,source){
    const session=this.group.ctx.agents.get(sid)?.session
    const claimed=this.claims.get(session)
    if(claimed?.source===source&&claimed?.binding===binding)return true
    return this.db.get("SELECT 1 FROM group_addenda WHERE session=? AND binding=? AND source=? AND anchor IS NOT source AND state IN ('pending','choose','held')",sid,binding,source)
  }
  attach(session,{sid,binding,anchor,source,kind,choices},m){
    const db=this.db
    const rule=followOf(m),regressionOnly=rule?.regressionOnly
    // An unresolved stop freezes candidates at admission. Do not mutate
    // their grants until the user identifies the affected original issue.
    if(!anchor)return
    if(rule?.kind==='resume'){
      const inputs=humanInputs(session.snapshotEvents())
      const prior=this.pausedRepair(sid,binding,anchor,inputs,source,rule.repairOnly)
      need(prior,stale)
      db.sql('INSERT INTO group_repair_resumes VALUES(?,?,?,?,?,?,?)',sid,binding,source,prior.grant,prior.hold,+prior.test,+(prior.noPublish||!!rule.noPublish))
    }
    if(rule?.noPublish||kind==='repair'){
      const route=this.group.room.workspace.route(sid)
      need(route?.bindingId===binding,stale)
      const actions={...operationOrder(requestOf(m),false),...kind==='repair'&&{repair:'allow'},...rule?.noPublish&&{publish:'deny'}}
      this.group.instructions.record(sid,binding,route.team,source,anchor,actions)
    }
    if(!regressionOnly&&['repair','cancel','hold'].includes(kind)){
      db.sql("UPDATE group_addenda SET state=? WHERE session=? AND binding=? AND anchor=? "+
        "AND (kind='repair' OR kind='investigate' AND ?!='repair') AND (state IN ('pending','held') OR "+
        "state IN ('started','regression-cancelled') AND NOT EXISTS (SELECT 1 FROM group_deliveries WHERE run=group_addenda.nextRun)) "+
        "AND rowid<(SELECT rowid FROM group_addenda WHERE session=? AND binding=? AND source=?)",
        kind==='hold'?'held':'cancelled',sid,binding,anchor,kind,sid,binding,source)
    }
    if(kind==='investigate'){
      // Repeating an already running check does not create another job.
      const target=followIntent(requestOf(m)),inputs=humanInputs(session.snapshotEvents())
      const prior=this.rows(sid,binding,anchor).find(r=>r.kind==='investigate'&&r.state==='started'&&r.nextRun&&
        this.valid(r,inputs)&&sameImpact(intentOf(r,inputs.get(r.source)),target))
      if(prior)this.started({sid,binding,anchor},source,prior.nextRun)
    }
    if(kind!=='note')return
    const g=this.group,targets=db.all("SELECT run FROM group_dispatches WHERE session=? AND binding=? AND anchor=? AND state='pending'",sid,binding,anchor)
    if(targets.length!==1)return
    const row=g.control.row(sid,targets[0].run)
    if(!row||row.status!=='running'||g.control.isStopped(sid,row.run))return
    const receipt=g.control.receipt(row,db.snapshot(row.team))
    if(!receipt.actions.includes('supplement'))return
    try{
      g.control.intervene({op:'supplement',run:row.run,member:row.member,thread:row.thread,confirmed:true,
        session:sid,team:row.team,bindingId:binding,version:receipt.version,text:requestOf(m).replace(/^【追加 #[a-f0-9]{10}】\s*/u,'')},session,id=>{
        db.sql('UPDATE group_addenda SET note=? WHERE session=? AND binding=? AND source=?',id,sid,binding,source)
      })
    }catch{ /* A finished worker cannot take a note. Keep it in the leader's receipt. */ }
  }
  rows(sid,binding,anchor){
    return this.db.all('SELECT a.rowid AS ordinal,a.*,p.grantSource AS resumes,p.holdSource AS gate,p.regression AS resumeTest,p.noPublish AS localOnly '+
      'FROM group_addenda a LEFT JOIN group_repair_resumes p USING(session,binding,source) WHERE a.session=? AND a.binding=?'+
      (anchor?' AND a.anchor=?':'')+' ORDER BY a.rowid',sid,binding,...anchor?[anchor]:[])
  }
  valid(row,inputs){
    const m=inputs.get(row.source)
    if(row.resumes){
      const prior=this.db.all('SELECT * FROM group_addenda WHERE session=? AND binding=? AND anchor=? AND source IN (?,?)',
        row.session,row.binding,row.anchor,row.resumes,row.gate)
      if(prior.length!==2||!prior.every(r=>this.valid(r,inputs)))return false
    }
    return m&&digestOf(m)===row.digest&&this.group.workflow.replay.unchanged(row.session,row.source)&&
      (!row.anchor||inputs.has(row.anchor)&&this.group.workflow.replay.unchanged(row.session,row.anchor))
  }
  current(sid,binding,anchor,events,includeQuestions=false){
    const inputs=humanInputs(events)
    const valid=this.rows(sid,binding,anchor).filter(r=>this.valid(r,inputs))
    const rows=valid.filter(r=>
      (r.state==='pending'||includeQuestions&&r.kind==='repair'&&['started','regression-cancelled'].includes(r.state)&&
        intentOf(r,inputs.get(r.source))?.question)&&
      (!['repair','investigate'].includes(r.kind)||intentOf(r,inputs.get(r.source))?.kind===r.kind))
    const current=valid.findLast(r=>r.kind==='repair'||stopping(r.kind)&&!followOf(inputs.get(r.source))?.regressionOnly)
    return rows.flatMap(r=>{
      const raw=textOf(inputs.get(r.source)),intent=intentOf(r,inputs.get(r.source))
      const text=stopping(r.kind)?userSpeech(raw):raw
      if(stopping(r.kind)&&!intent?.regressionOnly&&r!==current)return []
      // Starting a fix consumes its authorization, not the accompanying
      // question. Only the question survives into later review notices.
      if(r.state!=='pending')return {source:r.source,kind:'question',text,question:true}
      const attachmentCount=mediaOf(inputs.get(r.source)).length
      return {source:r.source,kind:r.kind,text,...attachmentCount?{attachmentCount}:{},question:intent?.question||undefined,regression:intent?.regression,
        ...intent?.noPublish&&{noPublish:true},...intent?.confirmation&&{confirmation:true},
        ...intent?.regressionOnly?{regressionOnly:true}:{},
        ...impactFields(intent),
        ...intent?.regression&&this.regressionStopped(r)?{regressionCancelled:true}:{}}
    })
  }
  // The original request remains immutable. Only genuine additional inputs
  // from this binding are supplied alongside it, separate from evidence.
  // A request for another reader only routes when both assignments are unambiguous.
  owners(sid,runs,snap,regression){
    const assigned=runs.map(run=>({run,id:this.group.control.row(sid,run)?.member}))
    const writers=assigned.filter(row=>{
      const m=snap.agents.find(a=>a.id===row.id&&a.enabled)
      return m&&(!veto(m,'write',{})||!veto(m,'edit',{}))
    })
    const owner=assigned.length===1?assigned[0]:regression&&writers.length===1?writers[0]:null
    const others=regression&&owner?snap.agents.filter(a=>a.enabled&&a.id!==snap.leader&&a.id!==owner.id&&a.policy!=='none'):[]
    let tester=others.length===1?others[0]:null
    if(tester){
      // Adding a tester or widening their role after the investigation
      // started does not retroactively authorize an independent test.
      const thread=this.group.control.row(sid,owner.run).thread
      const original=JSON.parse(this.db.get('SELECT snapshot FROM threads WHERE id=? AND run=?',thread,owner.run).snapshot)
      const before=original.agents.find(a=>a.id===tester.id)
      if(!before?.enabled||before.revision!==tester.revision||signature(snap,tester)!==signature(original,before))tester=null
    }
    return {owner:owner?.run,tester}
  }
  original(run){
    const spec=this.group.review.spec(run)
    return (spec?.round===0||['diagnose','inspect','impact'].includes(spec?.cycle))&&!spec.stepwise&&!spec.userRepair&&!spec.userRegression&&!spec.reviewOf&&
      !this.db.get("SELECT 1 FROM team_session_runs WHERE run=? AND request LIKE '[\"verify-only\",%' UNION ALL SELECT 1 FROM group_replacements WHERE run=? AND op='verify'",run,run)
  }
  regressionStopped(row){
    // Keep an issued repair intact. A later stop can still prevent the
    // independent test, including while the leader is reviewing the fix.
    return row.state==='regression-cancelled'||this.db.all("SELECT anchor,choices FROM group_addenda WHERE session=? AND binding=? AND rowid>? AND kind IN ('cancel','hold') AND state IN ('pending','choose') AND (anchor=? OR anchor IS NULL)",
      row.session,row.binding,row.ordinal,row.anchor).some(r=>r.anchor||JSON.parse(r.choices).includes(row.anchor))
  }
  regressionStatus(row){
    const fix=row.nextRun&&this.group.review.spec(row.nextRun)
    if(!fix&&row.state==='pending'&&this.regressionStopped(row))return {regressionCancelled:true}
    if(!fix||fix.userRepair!==row.source)return {}
    const review=this.db.get('SELECT nextRun FROM group_leader_reviews WHERE run=?',row.nextRun)
    const next=review?.nextRun
    if(next&&this.group.review.spec(next)?.userRegression===row.source)return {regressionRun:next}
    if(this.regressionStopped(row))return {regressionCancelled:true}
    const blockedReason=!fix.tester?'未找到唯一可独立回归的其他成员，请明确指定分工。':
      fix.cycle&&review&&!next?'独立回归尚未派发，请核对修复验收、权限和执行成员。':undefined
    const active=!review&&this.db.get("SELECT 1 FROM group_dispatches WHERE session=? AND binding=? AND anchor=? AND run=? AND state IN ('pending','sent')",
      row.session,row.binding,row.anchor,row.nextRun)
    return {blockedReason,canCancelRegression:!!(active||blockedReason)}
  }
  regression(sid,binding,anchor,events,run){
    const spec=this.group.review.spec(run)
    if(!spec?.userRepair||!spec.tester)return
    const row=this.rows(sid,binding,anchor).find(r=>r.source===spec.userRepair&&r.state==='started'&&r.nextRun===run)
    const inputs=humanInputs(events)
    if(!row||this.regressionStopped(row)||!this.valid(row,inputs)||!intentOf(row,inputs.get(row.source))?.regression)return
    return {source:row.source,owner:run,testing:true,tester:spec.tester}
  }
  // A later check or revision may itself mention another change. Follow the
  // verified review links back to the diagnosis, never gate on that new text.
  impactEvidence(sid,run,snap){
    const {review,control,plan}=this.group
    for(let depth=0;depth<=3;depth++){
      const spec=review.spec(run),row=control.row(sid,run)
      if(!spec||row?.status!=='done')return
      if(!spec.userImpact){
        const answer=plan.answer(row)
        if(answer&&!answer.deleted&&this.group.workflow.replay.unchanged(sid,'m:'+answer.seq))return answer.text
        return
      }
      try{
        const refs=review.sources({run,parentSession:sid,snap},spec)
        if(refs.length!==1)return
        run=refs[0].id
      }catch(e){if(e instanceof Notice)return;throw e}
    }
  }
  // The notice supplies only a route. Re-read the committed human request
  // on each side of the catalogue lookup and again in the reservation.
  impact(sid,binding,anchor,items,runs,snap){
    const next=items.find(r=>r.kind==='investigate'&&r.impact)
    if(!next||!runs.every(run=>this.original(run)))return
    const workers=runs.filter(run=>{
      const member=this.group.control.row(sid,run)?.member
      return snap.agents.some(m=>m.id===member&&m.enabled&&m.policy!=='none')
    })
    const owner=workers.length===1&&workers[0]
    if(!owner||!this.automatic(sid,binding,snap))return
    const matching=items.filter(r=>sameImpact(r,next))
    const gate=next.requires&&impactGate(next.requires,this.impactEvidence(sid,owner,snap))
    return {source:next.source,owner,target:next.impact,similar:next.similar,requires:next.requires,gate,
      conditional:matching.some(r=>r.conditional),sources:matching.map(r=>r.source)}
  }
  // Consult the same restrictions before a member uses a write tool. No
  // model response or tool arguments can select a different original job.
  restricted(sid,anchor){
    const session=this.group.ctx.agents.get(sid)?.session
    const binding=this.group.room.workspace.route(sid)?.bindingId
    if(!binding||!anchor)return false
    return this.continuationHeld([],sid,binding,anchor,session?.snapshotEvents()||[])
  }
  // A free-form continuation cannot replace a cancelled user instruction.
  // A later explicit repair/check still follows its own source and grant.
  continuationHeld(items,sid,binding,anchor,events){
    // A stop with several possible targets must also hold ordinary review
    // branches. A regression-only cancellation leaves its upstream fix alone.
    const inputs=humanInputs(events)
    const claim=this.claims.get(this.group.ctx.agents.get(sid)?.session)
    if(claim?.binding===binding&&stopping(claim.kind)&&!claim.regressionOnly&&
      (claim.anchor===anchor||!claim.anchor&&claim.choices.includes(anchor))&&!this.db.get(
        'SELECT 1 FROM group_addenda WHERE session=? AND binding=? AND source=?',sid,binding,claim.source))return true
    const rows=this.rows(sid,binding).filter(r=>affects(r,anchor))
    for(const row of rows){
      if(row.state!=='choose'||!stopping(row.kind))continue
      if(this.valid(row,inputs)&&!followOf(inputs.get(row.source))?.regressionOnly)return true
    }
    // Withdrawing the grant also prevents a stale reviewer from replacing
    // the same cancelled repair with a free-form relay or a retry.
    const last=rows.findLast(r=>r.anchor===anchor&&['repair','investigate'].includes(r.kind))
    if(last&&['cancelled','held'].includes(last.state))return true
    // An unrelated question or additional read-only check is not consent
    // to lift a write restriction. A removed grant cannot lift it either.
    const directive=rows.findLast(r=>r.anchor===anchor&&(r.kind==='repair'||
      stopping(r.kind)&&!(inputs.has(r.source)&&followOf(inputs.get(r.source))?.regressionOnly)))
    if(stopping(directive?.kind)||directive&&(['cancelled','held'].includes(directive.state)||!this.valid(directive,inputs)))return true
    return stopping(items.findLast(i=>!i.regressionOnly&&i.kind!=='investigate'&&
      (stopping(i.kind)||i.kind==='repair'))?.kind)
  }
  decorate(payload,sid,binding,events,snap){
    const {anchor,results}=payload
    const valid=!sensitive.test(payload.request)&&results.every(r=>r.status==='done'&&r.actions.includes('relay')&&!r.reviewOf)
    const regression=results.length===1&&this.regression(sid,binding,anchor,events,results[0].run)
    if(regression){
      const member=snap.agents.find(a=>a.id===regression.tester&&a.enabled&&a.policy!=='none')
      payload.regression={source:regression.source,member:member?.name,eligible:valid&&!!member&&this.automatic(sid,binding,snap)}
    }
    const items=this.current(sid,binding,payload.anchor,events,true)
    const extras=items.filter(r=>r.source!==anchor)
    if(extras.length)payload.followups=extras
    const pending=items.find(r=>r.kind==='investigate'&&r.impact)
    const impact=pending&&this.impact(sid,binding,anchor,items,results.map(r=>r.run),snap)
    if(pending&&!regression)payload.impact={source:pending.source,target:pending.impact,similar:pending.similar,gate:impact?.gate,
      conditional:impact?.conditional??pending.conditional,eligible:eligibleImpact(impact)&&valid}
    const repair=items.findLast(r=>r.kind==='repair')
    if(repair&&!regression&&!pending){
      const {owner,tester}=this.owners(sid,results.map(r=>r.run),snap,repair.regression)
      const who=owner&&this.group.control.row(sid,owner)?.member
      const member=snap.agents.find(m=>m.id===who)
      const readOnly=!!member&&!!veto(member,'write',{})&&!!veto(member,'edit',{})
      // A legacy follow-up may request a proposed fix from its original
      // read-only author. It retains that profile. A staged local edit must
      // have a writable developer at admission and again upon review.
      const eligible=valid&&!!member&&(!this.group.review.spec(owner)?.cycle||!readOnly)&&
        this.automatic(sid,binding,snap)&&results.every(r=>this.original(r.run))
      payload.repair={source:repair.source,eligible,owner,
        ...items.some(r=>r.noPublish)&&{noPublish:true},
        ...readOnly?{readOnly:true}:{},
        ...repair.regression&&!repair.regressionCancelled?{regression:true,tester:tester?.name}:{}}
    }
    const spec=this.group.review.spec(results[0].run)
    if(spec?.cycle||payload.impact){
      // A model cannot replace an anchored continuation with a free-form relay.
      for(const result of results)result.actions=result.actions.filter(a=>a!=='relay')
      payload.leaderPlan=cyclePlan(spec?.cycle?spec:{cycle:'diagnose'},nextStep(payload))
      if(spec?.stepwise)payload.leaderPlan.next='本次为逐步验收。只汇总当前排查结果，等待用户确认后再安排后续步骤。'
      if(spec?.conditional&&!payload.impact&&!payload.repair&&results.every(r=>r.actions.includes('accept')))
        payload.leaderPlan.next='未发现影响则验收并说明依据，有影响则说明处理范围并请用户确认，禁止自行修改。'
    }else if(!payload.repair&&!payload.regression&&this.automatic(sid,binding,snap)&&
      results.some(r=>!r.actions.includes('accept')&&r.actions.some(a=>a==='retry'||a==='rework'))){
      // A failed ordinary assignment also needs a decision, even if its
      // siblings passed. Reuse the outbox's one bounded review reminder.
      payload.leaderPlan={stage:'review',title:'核对未完成分工',
        next:'逐项验收，保留已通过交付。缺证据退回原成员补齐，仅符合安全重试条件的临时失败可重试一次。'}
    }
    if(this.continuationHeld(extras,sid,binding,anchor,events)){
      payload.held=true
      for(const result of results)result.actions=result.actions.filter(a=>a==='accept'||a==='ask')
      for(const step of [payload.regression,payload.repair,payload.impact])if(step)step.eligible=false
      if(payload.leaderPlan)payload.leaderPlan.next='用户已暂停或取消后续操作，只核对已有交付。'
    }
  }
  // Same live check for the notice, admission, and the final reservation.
  reviewedImpact({sid,binding,anchor,notice,actor,snap},decisions,session){
    const source=notice.source
    if(!source?.cycle||source.repairSource||source.regressionSource||!session||!decisions.length||!decisions.every(d=>d.action==='accept'))return
    const items=this.current(sid,binding,anchor,session.snapshotEvents())
    const impact=this.impact(sid,binding,anchor,items,decisions.map(d=>d.run),snap)
    if(!impact||impact.sources.some(s=>s!==anchor&&!source.followups?.includes(s)||soloRequest(session,s))||
      veto(actor,'team_dispatch',{})||veto(actor,'group_mention',{}))return
    return impact
  }
  settleImpact(from,decisions){
    const {sid,binding,anchor}=from
    const impact=this.reviewedImpact(from,decisions,this.group.ctx.agents.get(sid)?.session)
    if(!impactReason(impact?.gate))return
    for(const source of impact.sources)need(this.db.sql(
      "UPDATE group_addenda SET state=? WHERE session=? AND binding=? AND anchor=? AND source=? AND state='pending' AND kind='investigate'",
      impact.gate,sid,binding,anchor,source).changes,stale)
  }
  repair(from,decisions){
    if(!decisions.length||!decisions.every(d=>d.action==='accept'))return
    const {sid,anchor,binding,notice,actor,snap}=from
    const session=this.group.ctx.agents.get(sid)?.session
    if(!session)return
    const events=session.snapshotEvents()
    const items=this.current(sid,binding,anchor,events)
    if(this.continuationHeld(items,sid,binding,anchor,events))return
    if(!notice.source?.repairSource&&!notice.source?.regressionSource){
      const impact=this.reviewedImpact(from,decisions,session)
      if(eligibleImpact(impact))return {...impact,impact:true}
      return
    }
    const testing=notice.source.regressionSource
    const row=testing?decisions.length===1&&this.regression(sid,binding,anchor,events,decisions[0].run):
      items.findLast(r=>r.kind==='repair')
    if(!row||row.source!==(testing||notice.source.repairSource))return
    need(this.automatic(sid,binding,snap)&&!soloRequest(session,row.source)&&!veto(actor,'team_dispatch',{})&&!veto(actor,'group_mention',{}),stale)
    if(testing)return row
    const {owner,tester}=this.owners(sid,decisions.map(r=>r.run),snap,row.regression)
    need(owner&&decisions.every(d=>this.original(d.run))&&(!notice.source.repairRun||notice.source.repairRun===owner),stale)
    return {...row,owner,noPublish:items.some(r=>r.noPublish),tester:row.regression?tester?.id:undefined}
  }
  // Recheck the original grant after approval, branch creation and all
  // asynchronous model lookups. Never infer approval from a newer message.
  assertStart(task,spec,session,binding,anchor){
    const {parentSession:sid,run}=task
    const events=session.snapshotEvents(),inputs=humanInputs(events)
    const items=this.current(sid,binding,anchor,events)
    const claim=this.claims.get(session)
    const withheld=claim?.binding===binding&&(stopping(claim.kind)||claim.noPublish&&!spec.noPublish)&&
      (claim.anchor===anchor||!claim.anchor&&claim.choices.includes(anchor))&&
      (!claim.regressionOnly||spec.userRegression)&&!this.db.get(
        'SELECT 1 FROM group_addenda WHERE session=? AND binding=? AND source=?',sid,binding,claim.source)
    need(!withheld&&!this.continuationHeld(items,sid,binding,anchor,events),'用户已暂停或取消后续操作，未向成员发送任务。')
    const source=spec.userRepair||spec.userRegression||spec.userImpact||spec.directiveSource
    if(!source)return
    const row=this.rows(sid,binding,anchor).find(r=>r.source===source)
    need(row&&this.valid(row,inputs)&&this.automatic(sid,binding,task.snap)&&
      !soloRequest(session,anchor)&&!soloRequest(session,source)&&
      (row.state==='started'||row.state==='regression-cancelled'&&!spec.userRegression),stale)
    const intent=intentOf(row,inputs.get(source))
    need(intent?.kind===row.kind&&(!spec.userRepair&&!spec.userImpact||row.nextRun===run)&&
      (!spec.userRegression||intent.regression&&!this.regressionStopped(row)),stale)
    need(!this.laterDirective(row,anchor,inputs),'用户已更改要求，未向成员发送旧任务。')
    if(spec.userRepair&&items.some(r=>r.noPublish))need(spec.noPublish,stale)
  }
  started(from,source,run){
    need(this.db.sql("UPDATE group_addenda SET state='started',nextRun=? WHERE session=? AND binding=? AND source=? AND anchor=? AND state='pending'",
      run,from.sid,from.binding,source,from.anchor).changes===1,stale)
  }
  laterDirective(row,anchor,inputs){
    return this.rows(row.session,row.binding).some(r=>r.ordinal>row.ordinal&&affects(r,anchor)&&
      (r.kind==='repair'&&r.anchor&&row.kind!=='investigate'||stopping(r.kind)&&
        !(inputs?.has(r.source)&&followOf(inputs.get(r.source))?.regressionOnly)))
  }
  awaitingStart(row){
    return row.kind==='repair'&&row.nextRun&&['started','regression-cancelled'].includes(row.state)&&
      !!this.db.get("SELECT 1 FROM group_dispatches WHERE run=? AND state='pending' AND NOT EXISTS "+
        "(SELECT 1 FROM group_deliveries WHERE run=?)",row.nextRun,row.nextRun)
  }
  restorable(row){
    const {session:sid,binding,anchor}=row
    if(row.kind!=='repair'||!anchor||row.nextRun||!['cancelled','held'].includes(row.state))return false
    // A replacement instruction, a stop, or an already-issued receipt may
    // never be bypassed by clicking an old card.
    return this.active(sid,binding).includes(anchor)&&!this.db.get("SELECT 1 FROM group_dispatches WHERE session=? AND binding=? AND anchor=? AND state='sent'",sid,binding,anchor)&&
      !this.laterDirective(row,anchor)
  }
  async act(p){
    const sid=field(p.session,128),binding=field(p.bindingId,128),source=field(p.source,256)
    const {session}=await this.group.room.sessions.check(sid,p.team)
    const r=this.group.current(sid,binding)
    need(r.team===p.team&&r.bindingId===binding&&p.confirmed===true&&this.group.room.sessions.current(this.group.room.sessions.binding(sid),session),stale)
    const row=this.rows(sid,binding).find(x=>x.source===source)
    const inputs=humanInputs(session.snapshotEvents())
    need(row&&this.valid(row,inputs),stale)
    if(p.op==='restore'){
      need(this.restorable(row),stale)
      this.db.sql("UPDATE group_addenda SET state='pending' WHERE session=? AND binding=? AND source=?",sid,binding,source)
    }else if(p.op==='cancelRegression'){
      need(row.state==='started'&&intentOf(row,inputs.get(source))?.regression&&this.regressionStatus(row).canCancelRegression,stale)
      need(this.db.sql("UPDATE group_addenda SET state='regression-cancelled' WHERE session=? AND binding=? AND source=? AND state='started'",
        sid,binding,source).changes===1,stale)
    }else if(p.op==='cancel'){
      need((['pending','held','choose'].includes(row.state)||this.awaitingStart(row))&&!row.note&&
        (row.state==='choose'||!stopping(row.kind)&&row.kind!=='limit'),stale)
      if(row.state==='pending'&&['question','note'].includes(row.kind)){
        // A question already included in the reviewer's notice cannot be
        // withdrawn from that notice by a stale button in another tab.
        const open=this.db.all("SELECT state FROM group_dispatches WHERE session=? AND binding=? AND anchor=? AND state IN ('pending','sent')",sid,binding,row.anchor)
        need(open.length>0&&open.every(d=>d.state==='pending'),stale)
      }
      this.db.sql("UPDATE group_addenda SET state='cancelled' WHERE session=? AND binding=? AND source=?",sid,binding,source)
    }else{
      need(p.op==='select'&&row.state==='choose'&&JSON.parse(row.choices).includes(p.anchor)&&inputs.has(p.anchor)&&
        this.active(sid,binding).includes(p.anchor)&&!this.db.get("SELECT 1 FROM group_dispatches WHERE session=? AND anchor=? AND state='sent'",sid,p.anchor),stale)
      need(!['repair','investigate'].includes(row.kind)||!this.laterDirective(row,p.anchor,inputs),stale)
      this.db.tx(()=>{
        need(this.db.sql("UPDATE group_addenda SET state='pending',anchor=? WHERE session=? AND binding=? AND source=? AND state='choose'",p.anchor,sid,binding,source).changes,stale)
        if(row.kind!=='note')this.attach(session,{...row,sid,anchor:p.anchor},inputs.get(source))
      })
      if(row.kind==='note')this.attach(session,{...row,sid,anchor:p.anchor},inputs.get(source))
    }
    return {ok:true}
  }
  view(data,events){
    this.group.intents?.view(data,events)
    const {sessionId:sid,bindingId:binding}=data
    const messages=new Map(data.group.map(m=>[m.key,m]))
    const inputs=humanInputs(events)
    for(const p of data.projects)if(p.dispatchState&&p.anchor&&messages.has(p.anchor))
      messages.get(p.anchor).issueCode=hash(p.anchor).slice(0,10)
    const rows=this.rows(sid,binding)
    // Keep one visible instruction on the original card even if a later
    // progress question becomes its most recent supplement. The source is
    // the immutable human message, never a generated summary.
    const directives=new Map(),limits=new Set(),held=new Map()
    const notices=[]
    const error=this.errors.get(sid)
    if(error?.binding===binding)notices.push(error)
    for(const row of rows){
      if(!this.valid(row,inputs))continue
      const rule=intentOf(row,inputs.get(row.source))
      if(row.state==='choose'){
        if(stopping(row.kind)&&!rule?.regressionOnly)for(const a of JSON.parse(row.choices))held.set(a,row.source)
        continue
      }
      if(!row.anchor||rule?.regressionOnly)continue
      if(rule?.noPublish&&row.state!=='cancelled')limits.add(row.anchor)
      if(row.kind!=='repair'&&!stopping(row.kind)&&row.kind!=='limit')continue
      if(row.kind==='limit'&&directives.has(row.anchor))continue
      const label=row.kind==='repair'&&row.state==='cancelled'?'已撤销自动修复':
        row.kind==='repair'&&row.state==='held'?'自动修复已暂停':
        rule?.confirmation?'先汇报，等你确认后再改':labels[row.kind]
      directives.set(row.anchor,{source:row.source,label,kind:row.kind})
    }
    for(const [anchor,directive] of directives){
      if(limits.has(anchor)&&directive.kind!=='limit')directive.label+='，禁止发布'
      if(held.has(anchor))directive.label='待选择原问题，后续操作暂缓'
      const root=messages.get(anchor)
      if(root)root.directive=directive
    }
    // Don't offer a stale target that the admission check will refuse.
    const selectable=rows.some(r=>r.state==='choose')?new Set(this.active(sid,binding)):null
    if(selectable)for(const p of data.projects)if(p.dispatchState==='sent')selectable.delete(p.anchor)
    const plans=new Map(rows.filter(r=>r.anchor&&['repair','investigate'].includes(r.kind)).map(r=>[r.anchor,r]))
    for(const p of data.projects){
      const row=plans.get(p.anchor)
      if(!row||!messages.has(p.anchor)||!p.execution||!p.dispatchState||!this.valid(row,inputs))continue
      const spec=this.group.review.spec(p.run)
      if(!spec?.cycle)continue
      const review=p.execution.leaderReview,stopped=['cancelled','held'].includes(row.state)
      const next=review?.nextRun?'已提交后续分工':review?.action==='ask'?(review.answered?'已答复，等待负责人核对':'等待用户确认'):
        stopped?'已暂停或撤销后续操作':p.status==='approval'?'等待用户审批':
        ['running','queued','recovering'].includes(p.status)?'等待成员交付':
        p.status!=='done'?'核对未完成的分工':review?.action!=='accept'?
          (p.dispatchState==='done'?'负责人未提交验收判断，请核对交付':'等待负责人验收'):
        p.dispatchState==='done'?'查看负责人汇总':'等待负责人汇总'
      const plan=p.execution.leaderPlan=cyclePlan(spec,next)
      if(!review?.nextRun&&!p.receipt?.nextRun)messages.get(p.anchor).leaderPlan={...plan,run:p.run,accepted:review?.action==='accept'}
    }
    for(const row of rows){
      const m=messages.get(row.source)
      if(!m||!this.valid(row,inputs))continue
      const note=row.note&&this.db.get('SELECT status FROM group_notes WHERE id=?',row.note)?.status
      const intent=intentOf(row,inputs.get(row.source))
      const effect=directives.get(row.anchor)
      const active=effect?.source===row.source
      const superseded=effect&&!active&&(row.kind==='repair'||stopping(row.kind)&&!intent?.regressionOnly)
      const frozen=held.has(row.anchor)&&['repair','investigate'].includes(row.kind)&&row.state==='pending'
      const state=frozen?'held':row.state==='regression-cancelled'?'started':row.state
      if(active&&stopping(row.kind)&&row.state==='pending'){
        const message=row.kind==='cancel'?'已撤销后续操作，保留已收到的调查结果。':
          intent?.confirmation?'已暂停后续修改，先汇报调查结果，等待你确认。':'已暂停后续操作，允许调查结果返回。'
        notices.push({source:row.source,anchor:row.anchor,message})
      }
      if(active&&intent?.resumed&&row.state==='pending')
        notices.push({source:row.source,anchor:row.anchor,message:'已恢复原修复授权，仍需核实排查结果和成员权限。'})
      if(intent?.kind==='resume'&&row.state==='choose'&&!JSON.parse(row.choices).length)
        notices.push({source:row.source,failed:true,message:'没有可继续的暂停修复。已撤销的操作需要重新授权。'})
      m.followup={anchor:row.anchor,kind:row.kind,label:labels[row.kind],state,nextRun:row.nextRun,note,
        ...active&&{effective:effect.label},...superseded&&{supersededBy:effect.source},
        ...this.awaitingStart(row)&&{awaitingStart:true},
        ...intent?.confirmation&&{confirmation:true},...intent?.noPublish&&{noPublish:true},
        ...intent?.check?{check:true,label:'只读核查'}:{},
        ...impactFields(intent),
        ...intent?.impact&&{label:impactTitle(intent.impact,intent.similar)},
        ...['unmet','unknown'].includes(state)&&{label:impactReason(state)},
        question:intent?.question,regression:intent?.regression,regressionOnly:intent?.regressionOnly,
        ...intent?.regression?this.regressionStatus(row):{},
        restorable:this.restorable(row)||undefined,
        choices:row.state==='choose'?JSON.parse(row.choices).filter(a=>selectable.has(a)&&messages.has(a)&&!messages.get(a).deleted&&!messages.get(a).edited&&
          (!['repair','investigate'].includes(row.kind)||!this.laterDirective(row,a,inputs))):undefined}
    }
    if(notices.length){
      const known=new Set(data.workNotices?.map(n=>n.source))
      data.workNotices=[...(data.workNotices||[]),...notices.filter(n=>!known.has(n.source))]
    }
  }
}
