import {instruction} from './delegation-scope.js'

// Extract assertions only. Never use a sentence to create work, approve it
// or set a delivery status. A bare "已完成分析" can be the leader's own reply.
const possible=/已|刚|现在|我|派|委|接|正在|在处理|开始|开工|执行|完成|交付|完毕|提交|改完|做完|修复|验收|\b(?:dispatched|delegated|assigned)\b/iu
const correction=/更正|说法(?:是)?(?:错误|不准确|不对|不属实)|(?:实际上?|其实|但|却|结果)(?:仍|并|还|尚|根本)?(?:没有|没|未|不曾|无法)(?:成功)?(?:派|提交|委派|交给|接单|完成|交付|修复|通过)|(?:实际上?|其实)(?:(?:仍|还)在(?:等待|执行|处理)|(?:并|还)?(?:没(?:有)?|未)(?:验收|安排|接到|收到派单))/u
const conditional=/^等|^请(?:帮我|你)?(?:确认|核实)|如果|假如|假设|若|一旦|只要|比如|例如|举例|是否|能否|是不是|有没有|请问|据说|听说|你说|你提到|之前|上次|上轮|此前|上一轮|昨天|曾经|(?:完成|交付|接单|验收).{0,12}(?:后|时|的话)$|\bif\b/iu
const uncertain=/没|未|无法|无需|不(?:会|再|能|可|是|曾|代表|确定|清楚|建议|允许|派|打算|要|必)|(?<!分)别(?:再|去|改|处理)|并非|失败|尚待|待确认|待审批|我会|我将|准备|考虑|计划(?:让|安排|派)|稍后|可以|建议|将要|预计|可能|打算|^用户(?:已|说|表示|要求)|\b(?:not|never)\b/iu
const assigned=/(?:(?:已经?|刚刚?|刚才|现在).{0,32}?|我(?:这边)?(?:又|也)?(?:重新)?(?:把.{1,24}?)?)(派发|派单|下发|委派|委托|分派|派给|派出|派下去|分配给|交给|交由|安排给|分给|转给|转交给|让|叫|交代|安排|通知|告诉|发给|转告|联系)/u
const delegated=/(?:派发|派单|下发|委派|分派|派给|派出)(?:了|成功|完毕|下去)|(?:分工|任务)已经?(?:成功)?(?:提交|派发)(?:到|至|给)?后台|\b(?:dispatched|delegated|assigned the task)\b/iu
const workOrder=/(?:补齐|补交|修改|修复|重做|更新|处理|执行|开跑|开始工作|开工|复核|检查|核对|(?:开始|着手|去)改(?:了|动|$))/u
const limit=65536
// Keep negative outcomes and uncertain statements out of the proof check.
// A negative word inside the task's object is not a denial of the action.
const objectQualifier=/(?:未(?:完成|处理|交付|通过|解决|支付|确认|结算)|失败)(?=的?(?:问题|错误|故障|文件|任务|工作|数据|记录|订单|工单|内容|项目|部分|需求|事项|功能|用例|请求))/gu
const question=/[？?]|吗\s*$/u
const followupQuestion=/^(?:请问)?(?:是否|能否|还要|要不要|还需|需要|我(?:可以|还要|是否|需要)|可以|下一步|你(?:要|还要|希望|需要)|要我|接下来)/u
const opinion=/^(?:(?:你|您)(?:看|觉得)(?:这样|这么)?(?:安排)?|这样|这么安排)(?:可以|行|合适|好|如何|怎么样)(?:吗|么|呢|吧)?[？?]?$/u
const verification=/属实|对吗|正确|准确|确定吗|真的吗|真的|为真|有依据|有证据/u
const teamPrefix=/^(?:这)?(?:(两|[一二三四五六七八九十]|[1-9]\d{0,2})\s*(?:人|(?:位|名|个)\s*(?:团队成员|成员|智能体))|(?:全体|所有|全部|各位)?(?:团队成员|成员)|分工|团队)/u
const numbers=['零','一','二','三','四','五','六','七','八','九','十']
function count(text){
  if(text.includes('十')){
    const [tens,ones]=text.split('十')
    return 10*(tens?numbers.indexOf(tens):1)+(ones?numbers.indexOf(ones):0)
  }
  return text==='两'?2:Number(text)||numbers.indexOf(text)
}
// Count explicit assignments only. An order, a file or a test case can be
// one of many objects handled by a single job.
const quantity=/^(?:各自?|分别)?(?:这|那|本轮|上述|其中|共计?|总共|合计)?\s{0,8}(两|[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九]|[1-9]\d{0,2})\s{0,8}(?:[项个笔](?:工作|任务|分工)|项(?:修改|修复|改动|核对|检查|复核|交付|需求|委派)|项(?=都|均|全部|已|了|$))/u
// 单 is a job counter only next to an explicit dispatch verb. Two orders,
// documents or test cases inside a delivery do not imply two assignments.
const tickets=/^(?:各自?|分别)?(?:共计?|总共)?\s{0,8}(两|[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九]|[1-9]\d{0,2})\s{0,8}单(?=了?$|任务|给|至)/u
const ordinal=/^第([一二三四五六七八九十]|[1-9]\d?)\s{0,8}[项个](?:任务|分工|工作)?(?=$|也|都|均|还在|正在|已经?|完成|交付|验收)/u
function jobCount(match){
  if(match)return {jobs:count(match[1]),...match[0].startsWith('各')&&{each:true}}
}
function groupSize(prefix,tail){
  if(prefix?.[1])return {people:count(prefix[1])}
  if(prefix&&(/^(?:这)?(?:团队|全体|所有|全部|各位)/u.test(prefix[0])||/^(?:都|均|全部|分别)/u.test(tail)))return {all:true}
}

// Names can contain punctuation or share prefixes. Compare them literally
// against the longest roster names first, then keep the stable member IDs.
function actors(text,roster){
  const members=[]
  let rest=text.replace(/^\s*(?:成员\s*)?[@＠]?\s*/u,'')
  while(rest&&members.length<roster.length){
    const worker=roster.find(m=>rest.startsWith(m.name))
    if(!worker)break
    members.push(worker.id)
    rest=rest.slice(worker.name.length).trimStart()
    const join=/^(?:和|与|、|及|以及)\s*[@＠]?\s*/u.exec(rest)
    if(!join){
      // Adjacent names are ambiguous unless a plural marker follows.
      if(members.length===1&&/^.{1,64}(?:都|均|两人|二人|两位|分别)/u.test(rest)){
        const other=roster.find(m=>m.id!==worker.id&&rest.startsWith(m.name)&&/^(?:都|均|两人|二人|两位|分别)/u.test(rest.slice(m.name.length)))
        if(other){members.push(other.id);rest=rest.slice(other.name.length)}
      }
      break
    }
    rest=rest.slice(join[0].length)
  }
  return {members,rest}
}

// Only carry an explicit work object, never a quantity, anaphora, or the
// leader's surrounding prose. This hint is transient and never published.
function topic(value){
  if(!value||value.length>160)return
  const label=value.trim().replace(/了$/u,'').replace(/(?:的?(?:任务|工作|分工|部分))$/u,'')
    .replace(/的?(?:修复|修改|核对|处理|检查)$/u,'').trim()
  if(label.length<2||/^(?:第|这|那|上述|其中|本轮|本次|各|分别|两人|我|他|她|已经?|按照|根据|[0-9一二三四五六七八九十两]+[项个笔单份])/u.test(label)||
    /^(?:订单|文件|结果|成果|交付|报告|问题|最终成果|最终结果|负责|复核|验收|提交|分析|操作|完成|执行|工作|任务|分工|安排|处理|修改|修复)$/u.test(label))return
  return {topic:label}
}
// Use the same work verbs for "让甲做导出" in the request and the reply.
// Only the object is compared with a recorded task.
const taskObject=/^(?:分别|各自|并行|一起|共同|同时)?(?:去|来)?(?:负责|处理|修复|修改|核对|复核|检查|跟进|完成|做)(.{1,160})$/u
function assignment(text,roster){
  const recipient=/^(?:我(?:这边)?)?(?:已经?|刚刚?|刚才|现已)(?:分别)?(?:给|向)\s*/u.exec(text)
  if(recipient){
    const {members,rest}=actors(text.slice(recipient[0].length),roster)
    const sent=/^(各自?|分别)?(?:派(?:发|出)?|下发|分派|委派)了\s*/u.exec(rest)
    if(members.length&&sent){
      const what=rest.slice(sent[0].length)
      const jobs=jobCount(tickets.exec(what)||quantity.exec(what))
      if(jobs||/(?:分工|任务|工作)了?$/u.test(what))
        return {kind:'dispatch',members,...jobs,...!jobs&&topic(what),...sent[1]?.startsWith('各')&&{each:true}}
    }
  }
  const match=assigned.exec(text)
  if(!match)return delegated.test(text)?{kind:'dispatch',members:[]}:null
  const verb=match[1],tail=text.slice(match.index+match[0].length).trimStart()
  if(/授权|允许|同意|有权|检查派单|查看派单|已经?(?:决定|计划|想要?|拟定|准备)/u.test(match[0])||
    /^(?:记录|请求|功能|流程|权限|操作|按钮|接口|日志|机制|规则|状态|说明|给?你)/u.test(tail))return
  let recipients=tail.replace(/^(?:了)?(?:给|至|到)?\s*/u,'')
  if(verb==='安排')recipients=recipients.replace(/^好了?\s*/u,'')
  const leading=quantity.exec(recipients)||tickets.exec(recipients)
  if(leading)recipients=recipients.slice(leading[0].length).replace(/^\s*(?:给|至|到)\s*/u,'')
  let {members,rest}=actors(recipients,roster)
  if(/^(?:让|叫|交代|安排|通知|告诉|发给|转告|联系)$/u.test(verb)&&!workOrder.test(tail.slice(0,36))&&
      !(verb==='安排'&&members.length&&/^的(?:任务|分工|工作)了?$/u.test(rest))&&
      !(/^(?:让|安排|叫)$/u.test(verb)&&members.length&&(/^(?:分别)?负责/u.test(rest)||taskObject.test(rest))))return
  const to=/(?:向|给)(.{1,64})$/u.exec(match[0].slice(0,-verb.length))
  if(!members.length&&to)members=actors(to[1],roster).members
  if(verb==='委托'&&(!members.length||!taskObject.test(rest)))return
  if((verb==='转给'||verb==='分给')&&!(verb==='分给'&&members.length>1)&&(!members.length||!/(?:分工|任务|工作|订单|需求|问题|修改|处理|执行)/u.test(text)))return
  if((verb==='交给'||verb==='交由')&&/(?:资料|消息|供参考)/u.test(text)&&!workOrder.test(tail))return
  const prefix=text.slice(0,match.index+match[0].length-verb.length)
  const before=prefix.replace(/^(?:我)?(?:已经?|刚刚?|刚才|现在)?(?:把|将)?/u,'')
  const jobs=jobCount(leading||quantity.exec(rest)||tickets.exec(rest)||quantity.exec(before.trimStart()))
  const size=!members.length&&groupSize(teamPrefix.exec(recipients),'')
  const subject=/(?:把|将)\s*(.{1,160})$/u.exec(prefix)?.[1]||text.slice(0,match.index).replace(/^我(?:这边)?$/u,'')
  const object=subject.replace(/(?:均|都|全部|分别|也|我(?:这边)?)$/u,'')||
    taskObject.exec(rest)?.[1]||
    /^(.{1,160}?(?:任务|工作|分工))了?$/u.exec(rest)?.[1]
  const listed=!members.length&&object&&/(?:以及|和|与|、)/u.test(object)&&/^(?:派发|派出|下发|分派|委派)$/u.test(verb)
  return {kind:'dispatch',members,...size,...jobs,...(members.length||listed)&&!jobs&&topic(object)}
}

// Only a preceding dispatch in this sentence can supply the missing 已.
// A future step or a request to assign something is not a second dispatch.
function continuedAssignment(text,roster){
  const body=text.replace(/^(?:也|并且?|还|同时|另(?:外)?|又)\s*/u,'')
  if(/^(?:请|等|待|要|想|希望|先|再|拟|需|应|将会|后续|接下来|之后|考虑)|(?:以后|之后|再|准备|想|请|待|要|拟|将|应|需)(?:交给|交由|派给|分配给)/u.test(body))return
  if(/^(?:让|叫|安排|给|向|派给|交给|交由|分配给)/u.test(body)){
    const claim=assignment('已'+body,roster)
    if(claim?.members.length)return claim
  }
  const to=/^(?:把|将)?(.{2,160}?)(?:也)?(交给|交由|派给|分配给|安排给)了?(.+)$/u.exec(body)
  if(to&&actors(to[3],roster).members.length)return assignment(to[1]+'已'+to[2]+to[3],roster)
  const {members,rest}=actors(body,roster)
  if(members.length&&(/^(?:分别)?(?:负责|两人|二人|两位)/u.test(rest)||taskObject.test(rest)))
    return {kind:'dispatch',members,...topic(taskObject.exec(rest)?.[1])}
}

const finished=/^(?:已经?|现已|刚刚?|刚才)(?:完成|交付|修复|修好|改好|解决|提交(?:最终)?(?:成果|结果|交付))|^(?:完成了|交付了|提交了(?:最终)?(?:成果|结果|交付))|^(?:已经?|刚刚?)?(?:(?:把|将).{1,40}?)?(?:做|改|修改|处理|修复|执行|写)(?:完|完成|好了)|^(?:已经?)?接单(?:并|且)(?:已)?(?:完成|交付|修复)/u
const accepted=/^(?:已经?|刚刚?)?(?:(?:接单|交付|完成)(?:并且?|且)(?:由?我)?(?:也)?(?:已(?:经)?)?)?(?:通过(?:了)?验收|验收(?:已经?)?通过|完成了?验收(?:了|工作)?$)|^(?:已经?|刚刚?)验收(?:了|完毕|完成)?$/u
const working=/^(?:(?:已经?|刚刚?|刚才|现已)(?:确认接单|接单|接手|开工|开跑|开始|在后台(?:执行|处理|修改|修复|工作|核对)|收到(?=任务|.{0,18}(?:任务|分工|派单)了?$))|(?:已经?)?接到了?(?=.{0,18}(?:任务|分工)了?$)|收到我(?:派|发)的(?:任务|分工)了$|接手|(?:正在|还在|仍在)(?:执行|运行|修改|处理|修复|工作|检查|核对|复核|开发|测试)|在(?:处理|修改|执行|核对)(?:了|中))/u
const actions=[['acceptance',accepted],['delivery',finished],['execution',working]]
function progress(text,roster,previous){
  const review=/^(?:我(?:这边)?)?(?:已经?|刚刚?|现已)验收了?\s*/u.exec(text)
  if(review){
    const named=actors(text.slice(review[0].length),roster)
    if(named.members.length&&/^(?:提交的|的)(?:交付(?:件|成果|物)?|成果|结果|工作|任务|分工)了?$/u.test(named.rest))
      return {kind:'acceptance',members:named.members}
    const reviewed=named.rest.startsWith('的')&&quantity.exec(named.rest.slice(1))
    if(named.members.length&&reviewed&&/^(?:件|成果|物)?了?$/u.test(named.rest.slice(1+reviewed[0].length)))
      return {kind:'acceptance',members:named.members,...jobCount(reviewed)}
    const label=/^(?:提交的|的)(.{1,80}?)(?:交付|成果|结果|任务|分工)了?$/u.exec(named.rest)
    if(named.members.length&&label)return {kind:'acceptance',members:named.members,...topic(label[1])}
  }
  const passive=/^.{0,24}?已经?由/u.exec(text)
  const body=passive?text.slice(passive[0].length):text.replace(/^(?:本次|本轮|这次|目前|现在|当前)?\s*(?:由)?\s*/u,'')
  const {members,rest}=actors(body,roster)
  const team=teamPrefix.exec(body)
  const inherited=!members.length&&!team&&previous&&(previous.members.length||previous.people||previous.all||previous.unnamed)
  const unnamed=!members.length&&!team&&!inherited&&quantity.exec(body)
  if(!members.length&&!team&&!inherited&&(!unnamed||!/(任务|分工)$/u.test(unnamed[0])))return
  let tail=members.length?rest:team?body.slice(team[0].length):body
  let object=passive&&topic(passive[0].replace(/已经?由$/u,''))
  if(members.length){
    if(/^那边已经?跑起来了?$/u.test(tail))return {kind:'execution',members}
    if(tail.startsWith('的')&&quantity.test(tail.slice(1)))tail=tail.slice(1)
    else{
      const label=/^的(.{0,80}?)(任务|分工|部分|修改|交付|成果)?(?=(?:也|都|均)?(?:我?已|正在|还在))/u.exec(tail)
      if(label){
        object=topic(label[1])
        tail=tail.slice(label[0].length)
        if(/^(?:交付|成果)$/u.test(label[2])&&/^我已经?确认通过了?$/u.test(tail))
          return {kind:'acceptance',members,...object}
      }else if(previous&&/^的也(?:完成|交付)了/u.test(tail))tail=tail.slice(1)
    }
    if(/^(?:也|都|均)?已经?(?:派出|派发|下发|分派|委派)了?$/u.test(tail))return {kind:'dispatch',members,...object}
  }
  // Inherit an assignee for "我也已验收". The leader's own completed
  // analysis has no bearing on the member's delivery.
  const leader=inherited&&/^我(?:这边)?/u.exec(tail)
  const subject=(leader?tail.slice(leader[0].length):tail).replace(/^\s*(?:[:：]\s*)?(?:两人|二人|两位)?(?:也|同样)?/u,'').trimStart()
  const leading=quantity.exec(subject),numbered=ordinal.exec(subject)
  const remaining=inherited&&previous.ordinal?/^(?:剩下|另外)(?:的)?(?:那|一)项(?:任务|分工)?/u.exec(subject):null
  const action=((passive?'已':'')+subject.slice((leading||numbered||remaining)?.[0].length||0).trimStart()
    .replace(/^(?:都|均|全部|分别|也)\s*/u,'')).replace(/^(已经?)(?:分别|各自|均|都|全部)/u,'$1')
  for(const [kind,pattern] of actions){
    if(leader&&kind!=='acceptance')continue
    const match=pattern.exec(action)
    if(!match)continue
    const after=action.slice(match[0].length).replace(/^了/u,'').trimStart()
    let jobs=jobCount(leading||quantity.exec(after))
    const index=numbered||ordinal.exec(after)
    // Only a consecutive list, starting at the first job, implies multiple
    // receipts. "完成第二个文件" and a lone "第二项已完成" cannot do so.
    if(index&&!jobs){
      const n=count(index[1])
      if(n===1)jobs={ordinal:n}
      else if(inherited&&previous.ordinal===n-1&&(previous.kind===kind||
          previous.kind==='delivery'&&kind==='execution'))jobs={ordinal:n,jobs:n}
    }
    if(remaining&&previous.kind===kind)jobs={jobs:previous.ordinal+1}
    if(!jobs&&!object&&kind!=='acceptance'&&!/^(?:并|且|也|都)/u.test(after))object=topic(after)
    if(!inherited)return {kind,members,...!members.length&&groupSize(team,tail),...unnamed&&{unnamed:true},...jobs,...object}
    const prior=previous.jobs&&(kind==='acceptance'||/^(?:都|均|全部)/u.test(subject))?
      {jobs:previous.jobs,...previous.each&&{each:true}}:null
    if(!jobs&&!object&&previous.topic)object={topic:previous.topic,respective:previous.respective}
    return {kind,members:previous.members,...previous.people&&{people:previous.people},
      ...previous.all&&{all:true},...previous.unnamed&&{unnamed:true},...(jobs||prior),...object}
  }
}

// A collective claim can refer to named assignees who never got a run.
// Read only an explicit acting list, not every name or the full roster.
export function requestedWork(text,roster){
  const requests=[]
  for(const clause of text.slice(0,limit).split(/[，,。；;！!\n]/u)){
    const request=/^\s*(?:请|麻烦)?(?:你)?(?:让|安排|委派给?|派给|交给|由)\s*(.+)$/u.exec(clause)
    if(!request||question.test(clause)||uncertain.test(clause))continue
    const {members,rest}=actors(request[1],roster)
    if(members.length&&/^(?:分别|一起|各自|共同|同时|都|负责|修改|处理|核对|检查|复核|修复|完成|分析|执行|做|跟进|$)/u.test(rest))
      requests.push({members,...topic(taskObject.exec(rest)?.[1]),respective:rest.startsWith('分别')})
  }
  return requests
}

export function dispatchClaims(text,roster){
  const claims=[]
  const sample=text?.slice(0,limit)
  if(!sample||!possible.test(sample))return claims
  // Reuse the existing quotation, transcript and fenced-code filter. Keep
  // question marks until after we have decided whether this is an assertion.
  const plain=instruction(sample).replace(/\*\*|__|^[ \t]*(?:[-*]|\d+[.、])[ \t]+/gmu,'')
  const sentences=plain.split(/[。！!\n；;]|(?<=[？?])/u)
  // A truncated sentence may end in a denial. Do not scan a disconnected
  // suffix either, since it may belong to a quote or a code block.
  if(text.length>limit)sentences.pop()
  for(const sentence of sentences){
    // Acknowledging receipt while denying delivery still asserts receipt.
    if(correction.test(sentence)&&!/(?:已确认|已经?)接单了?[，,]但还?(?:没有|没|未)(?:交付|完成)[。！!]?$/u.test(sentence))continue
    const clauses=sentence.split(/[，,]/u)
    if(question.test(sentence)){
      // "已派给甲，是否继续？" contains an independent claim. Keep
      // "已派给甲，对吗？" and "如果已派给甲，是否继续？" as questions.
      const last=clauses.pop().trim()
      if(!clauses.length||!followupQuestion.test(last)&&!opinion.test(last)||verification.test(last))continue
    }
    // A final affirmative can refer to a list of named assignments.
    // Expand only a wholly affirmative list, never a proposal or a question.
    const rosterList=clauses.length>2&&/^(?:都|均|全部)已经?(?:派单|派发|委派)了?$/u.test(clauses.at(-1).trim())
    if(rosterList&&!conditional.test(sentence)&&!uncertain.test(sentence)){
      const named=clauses.slice(0,-1).map(c=>continuedAssignment(c.trim(),roster))
      if(named.every(c=>c?.members.length&&c.topic)){claims.push(...named);continue}
    }
    let previous
    for(const clause of clauses){
      const statement=clause.trim()
      if(conditional.test(statement))break
      const assertion=statement.replace(objectQualifier,'').replace(/(已经?(?:修复|解决)[^但却仍又]{1,24})失败$/u,'$1')
      if(question.test(statement)||uncertain.test(assertion)){previous=null;continue}
      let claim=progress(statement,roster,previous)||assignment(statement,roster)
      if(!claim&&previous?.kind==='dispatch'){
        const split=previous.members.length>1&&/^分别/u.test(statement)&&topic(taskObject.exec(statement)?.[1])
        if(split){Object.assign(previous,split,{respective:true});continue}
        claim=continuedAssignment(statement,roster)
      }
      if(claim?.kind==='dispatch'&&statement.includes('分别委托')&&claim.members.length===1){
        const parts=claim.topic?.split(/和|与|、/u)
        if(parts?.length===2){
          const second=continuedAssignment(parts[1],roster)
          if(second?.members.length&&second.topic){
            claims.push({...claim,topic:parts[0]})
            claim=second
          }
        }
      }
      if(!claim){
        // An object on its own may describe the leader's own work. Require
        // an explicit assignment of this topic in the current user message.
        const label=topic(/^(.{2,160}?)(?:也|都|均)(?:已经?)?(?:做完|完成|交付)了?$/u.exec(statement)?.[1])
        if(label)claim={kind:'delivery',members:[],...label,implicit:true}
      }
      if(claim){
        if(claim.topic&&statement.includes('分别'))claim.respective=true
        claims.push(claim)
        previous=claim
      }else previous=null
    }
  }
  return claims
}
