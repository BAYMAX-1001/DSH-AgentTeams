import {dispatchConfirmation,instruction} from './delegation-scope.js'
import {withoutPublicationControl} from './publication.js'
import {explanatoryQuestion} from './workflow-subject.js'

// Read only the current human instruction. Quoted examples, attachments and
// the text of an earlier forwarded question do not select a task policy.
const planOnly=/(?:先(?:给我?|发我?|出|写|列|看|提|做|拟定?|拿出)|只(?:要|需(?:要)?|做|出|写|生成|给我?)?|仅(?:需(?:要)?|给我?|生成|拟定?|起草)?)(?:看(?:看|一下)?|一?[个份版套])?[^，,。！？；;!\n]{0,16}(?:计划|方案|草案)|(?:计划|方案|草案)(?:先|只)(?:给我|让我|发我|过我)|仅起草|(?:拟定?|起草|制定)(?:一份|一个)?[^。！？\n]{0,12}(?:计划|方案|草案)\s*[。！？! ]*$|\b(?:draft only|plan only|only (?:draft|propose)|(?:give|show) me (?:a |the )?plan first)\b/iu
// Use one expression for both directions so a negated condition cannot
// fall through to a shorter affirmative match inside the same clause.
const eachStep=/(?:(不用|不必|不需要|无需|不要|别)(?:再)?(?:让我|由我|我)?)?(?:逐步|分步|分阶段|每一?个?(?:阶段|步骤?))(?:(?:完成|结束|交付|做完)(?:以|之)?后)?[，,]?请?都?(不用|不必|不需要|无需|不要|别)?[都要需等由让我来先手动人工亲自必须再进行的]{0,12}(?:确认|验收|批准|签收)|\b(?:(do not|don't|never) )?(?:approve|review) each (?:step|stage)\b/iu
const automatic=/(?:^|[，,。；;\n])\s*请?(?:后续)?(?:步骤)?都?(?:按依赖)?(?:直接)?自动推进(?=$|[，,。；;！!\n]|吧|即可)/u
const hold=/(?:不要|不许|不允许|别|暂停|禁止)(?:后续|按依赖)?(?:步骤)?自动推进|(?:后续|按依赖)(?:步骤)?(?:不要|别|禁止)自动推进/u
const tracking=/(?:持续|长期|一直)(?:跟进|跟踪|推进)|(?:转为|转成|新建|制定|拟定|列出|创建)(?:一个|一份)?(?:整体|多步|分步)?计划|\b(?:track this|create a plan)\b/iu
// A new plan can share its title, member and file with a previous one.
// Match a direct request at the start of the user's own, unquoted text.
const createPlan=/^(?:请你?|麻烦你?|帮我|给我|现在|接下来|然后|之后|另外|单独|独立|再|另)*(?:新建|创建|建立|制定|拟定|新开|建|开)(?:一?[个份]|另(?:外)?一[个份]|第[二三四五六七八九十\d]+[个份])?(?:新的?|独立的?|多步|分步)?计划(?=$|[\s，,。；;：:！!]|让|派|安排|委派|修改|更新|把|将|来|并|请)/u
export function startsPlan(text){
  return (createPlan.test(text)||/^新计划\s*[：:]|^(?:please\s+)?create (?:a(?: new)?|another) plan\b/iu.test(text))&&
    !/[?？]|[吗呢][。！!]?$/u.test(text)
}

function policyText(input){
  const text=instruction(input)
  return explanatoryQuestion(text)?'':text
}
function stepRule(text){
  if(hold.test(text))return true
  const step=eachStep.exec(text)
  if(step)return !(step[1]||step[2]||step[3])
  if(automatic.test(text))return false
}

// Requiring approval before launch differs from requiring it before a
// later code change or publication. Gate only the former here.
const beforeStart=/(?:执行|启动|开始|开工|动手)(?:之|以)?前[，,]?请?(?:要|得|需|需要|必须|务必)?先?(?:(?:征得|征求|取得|得到|获得|经过?|等待?|让|由|请)?我的?(?:同意|批准|确认|审批|授权|点头)|问问?我)/u
const afterConsent=/(?:未经(?:过)?|未(?:征得|取得|得到|获得)|没(?:有)?(?:征得|取得|得到|获得)?)我的?(?:同意|批准|确认|审批|授权|点头)(?:之|以)?前?[，,]?(?:请勿|不能|不准|不许|不得|不要|别|禁止)(?:直接|自动|擅自)?(?:执行|启动|开始|开工|动手)|我的?(?:同意|批准|确认|审批|授权|点头)(?:通过)?(?:以|之)?后?[，,]?(?:才(?:能|可(?:以)?)?|再)(?:执行|启动|开始|开工|动手)/u
function launchText(text){
  // A hold on modifications is enforced by GroupWork. It does not require
  // approval of a preceding inspection or of the entire plan. Likewise a
  // checkpoint after each delivery does not hold the first dispatch.
  return text.replace(/((?:排查|核实|分析|查明|定位)[^。！？\n]{0,60}?)(?:未经我(?:同意|批准|确认)不能动手|(?:修复|修改|改代码)等我确认|等我确认(?=再(?:改|修|动手)))/gu,'$1')
    .replace(eachStep,' ')
    .replace(/(?:不用|不必|无需|不需要|不要|别)(?:再)?(?:等待?|征得|取得|得到|获得|经过?)?我的?(?:同意|批准|确认|审批|授权|点头)/gu,' ')
}
function preview(text){
  const body=text.replace(/(?:不要|别|不必|不用|无需|不需要)(?:再)?(?:只|仅)(?:给我?|发我?|出|写|生成|提供)?(?:一?[个份版套])?(?:计划|方案|草案)/gu,'')
  return planOnly.test(body)||/先让我看(?:看|一下)?(?:计划|方案|草案)|(?:计划|方案|草案)(?:发给我|给我|让我)(?:先)?(?:看|审|核对)|(?:给我|让我)看完(?:计划|方案|草案)再/u.test(body)
}
function requiresApproval(text,launch=launchText(text)){
  return preview(text)||beforeStart.test(launch)||afterConsent.test(launch)
}
export function proposalOnly(input){
  return requiresApproval(policyText(input))
}
export function explicitPlan(input){
  const text=policyText(input)
  return preview(text)||stepRule(text)===true||tracking.test(text)||startsPlan(text)
}
export function draftRequest(input){
  if(dispatchConfirmation(input))return true
  const body=policyText(input)
  const launch=launchText(body)
  if(requiresApproval(body,launch))return true
  const text=withoutPublicationControl(launch)
  return /先给我看|(?:暂不|先不|不要|别|禁止|无需|先别|不能)(?:立即|直接|自动|开始|实际)?(?:执行|启动|开工|动手)|等我确认|确认后再|先确认|do not (?:run|execute)/iu.test(text)
}

export function taskPolicy(policy,text){
  const source=policy.local?'session':policy.workspaceOverride?'workspace':'team'
  const selected=stepRule(policyText(text))
  return {mode:policy.mode,autoPlan:policy.autoPlan,stepwise:selected??policy.stepwise===true,
    source,version:policy.version,...selected!==undefined&&{stepwiseSource:'task'}}
}
