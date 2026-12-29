import {instruction} from './delegation-scope.js'

// Extract assertions only. Never use a sentence to create work, approve it
// or set a delivery status. A bare "已完成分析" can be the leader's own reply.
const possible=/已|刚|现在|我|派|委|接|正在|开始|开工|执行|完成|交付|完毕|提交|改完|修复|验收|\b(?:dispatched|delegated|assigned)\b/iu
const correction=/更正|说法(?:是)?(?:错误|不准确|不对|不属实)|(?:实际上?|其实|但|却|结果)(?:仍|并|还|尚|根本)?(?:没有|没|未|不曾|无法)(?:成功)?(?:派|提交|委派|交给|接单|完成|交付|修复|通过)|(?:实际上?|其实)(?:仍|还)在(?:等待|执行|处理)/u
const conditional=/^等|如果|假如|假设|若|一旦|只要|比如|例如|举例|是否|能否|有没有|请问|据说|听说|你说|你提到|之前|上次|上轮|此前|上一轮|昨天|曾经|(?:完成|交付|接单|验收).{0,12}(?:后|时|的话)$|\bif\b/iu
const uncertain=/没|未|无法|不(?:会|再|能|可|是|曾|代表|确定|清楚|建议|允许|派|打算)|并非|失败|尚待|待确认|待审批|我会|我将|准备|计划(?:让|安排|派)|稍后|可以|建议|将要|预计|可能|打算|^用户(?:已|说|表示|要求)|\b(?:not|never)\b/iu
const assigned=/(?:(?:已经?|刚刚?|刚才|现在).{0,32}?|我(?:这边)?(?:又|也)?(?:重新)?(?:把.{1,24}?)?)(派发|派单|下发|委派|分派|派给|派出|派下去|分配给|交给|安排给|分给|转给|转交给|让|安排|通知|告诉|发给|转告|联系)/u
const delegated=/(?:派发|派单|下发|委派|分派|派给|派出)(?:了|成功|完毕|下去)|(?:分工|任务)已经?(?:成功)?(?:提交|派发)(?:到|至|给)?后台|\b(?:dispatched|delegated|assigned the task)\b/iu
const workOrder=/(?:补齐|补交|修改|修复|重做|更新|处理|执行|开跑|开始工作|开工|复核|检查|核对)/u
const limit=65536

// Names can contain punctuation or share prefixes. Compare them literally
// against the longest roster names first, then keep the stable member IDs.
function actors(text,roster){
  const members=[]
  let rest=text.replace(/^\s*(?:成员\s*)?[@＠]?\s*/u,'')
  while(rest){
    const worker=roster.find(m=>rest.startsWith(m.name))
    if(!worker)break
    members.push(worker.id)
    rest=rest.slice(worker.name.length).trimStart()
    const join=/^(?:和|与|、|及|以及)\s*[@＠]?\s*/u.exec(rest)
    if(!join)break
    rest=rest.slice(join[0].length)
  }
  return {members,rest}
}

function assignment(text,roster){
  const match=assigned.exec(text)
  if(!match)return delegated.test(text)?{kind:'dispatch',members:[]}:null
  const verb=match[1],tail=text.slice(match.index+match[0].length).trimStart()
  if(/授权|允许|同意|有权|检查派单|查看派单/u.test(match[0])||
    /^(?:记录|请求|功能|流程|权限|操作|按钮|接口|日志|机制|规则|状态|说明|给?你)/u.test(tail))return
  if(/^(?:让|安排|通知|告诉|发给|转告|联系)$/u.test(verb)&&!workOrder.test(tail.slice(0,36)))return
  let {members}=actors(tail.replace(/^(?:了)?(?:给|至|到)?/u,''),roster)
  const to=/(?:向|给)(.{1,64})$/u.exec(match[0].slice(0,-verb.length))
  if(!members.length&&to)members=actors(to[1],roster).members
  if((verb==='转给'||verb==='分给')&&(!members.length||!/(?:分工|任务|工作|订单|需求|问题|修改|处理|执行)/u.test(text)))return
  if(verb==='交给'&&/(?:资料|消息|供参考)/u.test(text)&&!workOrder.test(tail))return
  return {kind:'dispatch',members}
}

const finished=/^(?:已经?|现已|刚刚?|刚才)(?:完成|交付|修复|修好|改好|解决|提交(?:最终)?(?:成果|结果|交付))|^(?:完成了|交付了|提交了(?:最终)?(?:成果|结果|交付))|^(?:已经?|刚刚?)?(?:(?:把|将).{1,40}?)?(?:做|改|修改|处理|修复|执行|写)(?:完|完成|好了)|^(?:已经?)?接单(?:并|且)(?:已)?(?:完成|交付|修复)/u
const accepted=/^(?:已经?|刚刚?)?(?:通过(?:了)?验收|验收通过)/u
const working=/^(?:(?:已经?|刚刚?|刚才|现已)(?:接单|接手|开工|开跑|开始|收到任务)|接到了?.{0,18}(?:任务|分工)|接手|正在(?:执行|修改|处理|修复|工作|检查|核对|复核|开发|测试))/u
function progress(text,roster){
  const passive=/^.{0,24}?已经?由/u.exec(text)
  const body=passive?text.slice(passive[0].length):text.replace(/^(?:本次|本轮|这次|目前|现在|当前)?\s*(?:由)?\s*/u,'')
  const {members,rest}=actors(body,roster)
  const team=/^(?:(?:全体|所有|各位|两位)?(?:团队成员|成员)|分工|团队)/u.exec(body)
  if(!members.length&&!team)return
  const action=(passive?'已':'')+(members.length?rest:body.slice(team[0].length)).replace(/^(?:[:：]\s*)?(?:都|均|全部|分别)?\s*/u,'')
  const kind=accepted.test(action)?'acceptance':finished.test(action)?'delivery':working.test(action)?'execution':null
  if(kind)return {kind,members}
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
    if(correction.test(sentence)||/[？?]|吗\s*$/u.test(sentence))continue
    let previous
    for(const clause of sentence.split(/[，,]/u)){
      const statement=clause.trim()
      if(conditional.test(statement))break
      if(uncertain.test(statement))continue
      let claim=progress(statement,roster)||assignment(statement,roster)
      if(!claim&&previous?.members.length){
        if(finished.test(statement))claim={kind:'delivery',members:previous.members}
        else if(accepted.test(statement))claim={kind:'acceptance',members:previous.members}
      }
      if(claim){
        claims.push(claim)
        previous=claim
      }else previous=null
    }
  }
  return claims
}
