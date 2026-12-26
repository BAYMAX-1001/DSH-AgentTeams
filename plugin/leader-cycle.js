import {sensitive} from './group-review.js'

// An ordinary problem report, pasted example or separate request must never
// become a repair grant. Only match the entire original, single-line order.
export function cycleIntent(text){
  if(!text||text.length>300||sensitive.test(text)||/不(?:要|用|许|准|必|能|得|修|改|做|可|允许|执行)|先不|暂不|仅|只(?:查|看|排查|分析|读)|[勿别禁]|无需|取消|暂停|停止|撤销|等我|确认|批准|逐步|手动|方案|计划|示例|举例|例子|引号|假设|如果|是否|能否|可以吗|怎么|怎样|如何|告诉我|为什么|生产环境|发布|删除|清空|外发|发送|转发|上传|推送|提交代码|(?:do not|never|stop|example|only|draft|cancel)/iu.test(text))return
  const match=/^(?:请)?(?:帮我)?(?:先)?(?:排查|调查|定位|查一下|检查)(?:一下)?([\p{Script=Han}a-zA-Z0-9_ -]{2,120})[，,。]\s*((?:找到|查明|查清|定位到?)(?:问题的?)?(?:根因|原因)?(?:之|以)?后[，,]?\s*(?:直接|自动|立即|再)?修复(?:该问题|它)?)(?:[，,]?\s*(?:并且|并|然后|再)(?:进行|做|执行)?(?:回归)?(?:测试|验证)|[，,]?\s*(?:并且|并|然后|再)(?:交给|让|请|委派|安排|由)(测试工程师|测试智能体|测试成员)(?:进行|做|执行|跑一轮|跑)?回归(?:测试|验证)?)\s*[。！!]?$/u.exec(text.trim())
  if(!match||/[\r\n]/.test(text)||!match[1].trim())return
  return {kind:'repair',topic:match[1].trim(),regression:!!match[3]}
}

export const diagnosis='给出已核实的根因和复现依据，缺少证据或只是推测必须标为未通过'
export const cycleHint='本次按原问题持续跟进。先核对成员权限和负载，用 group_mention 将只读排查交给一位能修复的开发成员。只派这一步，不另建计划。核实根因后调度器再派修复和测试。没有可执行成员时说明阻塞。'
export const cycleGuide='本题按原指令分步验收。按 leaderPlan.next 处理，只能用 group_review 为每个 run 提交判断。核实证据后用 accept，调度器负责已授权的下一步。缺证据优先按具体失败项 rework，只有允许时才可 retry。权限、关键资料或安全条件不足用 ask。提交后续任务后简述当前进展。最终汇总根因、实际修改、测试结果和未覆盖项，禁止把自报、待审批或未执行说成已通过。'

const titles={diagnose:'排查根因',repair:'修复与自测',regression:'独立回归'}
export function cyclePlan(spec,action){
  if(!spec?.cycle)return
  return {stage:spec.cycle,title:titles[spec.cycle],next:action}
}

// Recomputed from live checks on each receipt, including the one bounded
// reminder. These hints never substitute for the server's admission checks.
export function nextStep(payload){
  const {results,repair,regression}=payload
  if(results.some(r=>!r.actions.includes('accept'))){
    if(results.every(r=>r.actions.includes('rework')))return '退回原成员，逐项补齐失败或缺失的验收证据'
    if(results.every(r=>r.actions.includes('retry')))return '核对临时失败，安全重试一次'
    return '说明阻塞和仍需确认的事项'
  }
  if(repair)return repair.eligible?'核实根因，通过后自动修复并验证':'说明未能接续修复的原因'
  if(regression)return regression.eligible?'核实修复和自测，通过后自动派发独立回归':'说明独立回归受阻原因'
  return '核对实际交付，汇总已完成和未完成事项'
}
