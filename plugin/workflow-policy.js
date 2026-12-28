import {dispatchConfirmation,instruction} from './delegation-scope.js'
import {withoutPublicationControl} from './publication.js'

// Read only the current human instruction. Quoted examples, attachments and
// the text of an earlier forwarded question do not select a task policy.
const planOnly=/(?:先(?:给我?|发我?|出|写|列|看|提|做|拟定?|拿出)|只(?:要|需(?:要)?|做|出|写|生成|给我?)?|仅(?:需(?:要)?|给我?|生成|拟定?|起草)?)(?:看(?:看|一下)?|一?[个份版套])?[^，,。！？；;!\n]{0,16}(?:计划|方案|草案)|(?:计划|方案|草案)(?:先|只)(?:给我|让我|发我|过我)|仅起草|(?:拟定?|起草|制定)(?:一份|一个)?[^。！？\n]{0,12}(?:计划|方案|草案)\s*[。！？! ]*$|\b(?:draft only|plan only|only (?:draft|propose)|(?:give|show) me (?:a |the )?plan first)\b/iu
const manual=/(?:逐步|分步|分阶段|每(?:一)?(?:个)?(?:阶段|步))(?:[都要需等由让我来先手动人工]{0,9})(?:确认|验收|批准|签收)|\b(?:approve|review) each (?:step|stage)\b/iu
const automatic=/(?:不(?:用|必|需要)|无需|不要|别)(?:我)?(?:逐步|分步|分阶段|每一步|每步)(?:都)?(?:确认|验收|批准)|(?:^|[，,。；;\n])\s*(?:请)?(?:后续|按依赖)(?:步骤)?(?:都)?自动推进/u
const hold=/(?:不要|不许|不允许|别|暂停|禁止)(?:后续|按依赖)?(?:步骤)?自动推进|(?:后续|按依赖)(?:步骤)?(?:不要|别|禁止)自动推进/u
const tracking=/(?:持续|长期|一直)(?:跟进|跟踪|推进)|(?:转为|转成|新建|制定|拟定|列出|创建)(?:一个|一份)?(?:整体|多步|分步)?计划|\b(?:track this|create a plan)\b/iu

export function proposalOnly(input){
  return planOnly.test(instruction(input))
}
export function explicitPlan(input){
  const text=instruction(input)
  return planOnly.test(text)||hold.test(text)||manual.test(text)&&!automatic.test(text)||tracking.test(text)
}
export function draftRequest(input){
  if(dispatchConfirmation(input)||proposalOnly(input))return true
  const text=withoutPublicationControl(instruction(input))
    .replace(/(?:不(?:用|必|需要)|无需)等我确认/gu,'')
    // A hold on modifications is enforced by GroupWork. It does not require
    // approval of a preceding inspection or of the entire plan.
    .replace(/((?:排查|核实|分析|查明|定位)[^。！？\n]{0,60}?)(?:未经我(?:同意|批准|确认)不能动手|(?:修复|修改|改代码)等我确认|等我确认(?=再(?:改|修|动手)))/gu,'$1')
  return /先给我看|(?:暂不|先不|不要|别|禁止|无需|先别|不能)(?:立即|直接|自动|开始|实际)?(?:执行|启动|开工|动手)|等我确认|确认后再|先确认|do not (?:run|execute)/iu.test(text)
}

export function taskPolicy(policy,text){
  const source=policy.local?'session':policy.workspaceOverride?'workspace':'team'
  const body=instruction(text)
  const selected=hold.test(body)?true:automatic.test(body)?false:manual.test(body)?true:undefined
  return {mode:policy.mode,autoPlan:policy.autoPlan,stepwise:selected??policy.stepwise===true,
    source,version:policy.version,...selected!==undefined&&{stepwiseSource:'task'}}
}
