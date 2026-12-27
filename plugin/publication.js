// User grants, assignment targets and tool arguments share a small vocabulary.
// Never turn an unknown environment or a mention in prose into production.
const names={production:'生产环境',staging:'预发环境',test:'测试环境',development:'开发环境'}
const aliases={
  production:/生产(?:环境|服)?|正式(?:环境|服)|线上|投产|\b(?:prod|production|live)\b/iu,
  staging:/预发(?:布)?(?:环境|服)?|预生产(?:环境|服)?|灰度(?:环境|服)?|\b(?:staging|stage|preprod|pre-production)\b/iu,
  test:/测试(?:环境|服|区)|沙箱|(?:部署|发布|上线|发到|发往)(?:到|至)?测试$|\b(?:test|testing|qa|sandbox)\b/iu,
  development:/开发(?:环境|服)|\b(?:dev|development)\b/iu
}
export function environments(input){
  const text=input.replace(/预生产|pre-production/giu,'staging')
  return Object.keys(aliases).filter(key=>aliases[key].test(text))
}
export const environmentName=target=>names[target]||'未明确的环境'
export const publishVerb=/(?<!预)发布|部署|上线|投产|上生产|发版|发(?:到|至|往)(?=生产|测试环境|预发|线上)|\b(?:deploy|publish|release)\b/iu
const tests=/(?:测试|验证|回归|自测|验收)(?:全部|均|都|已|全)?(?:通过|合格|成功|没问题|无误)|(?:通过|完成并通过)(?:测试|验证|回归|验收)|\btests? pass(?:ed)?\b/iu
const approval=/(?:未经|等(?:待)?我|必须经|需要我|先问我|经我|让我|请我|由我|给我|要我|先通知我|我来|我(?:批准|同意|确认|点头)(?:之|以)?后|(?:审批|批准|确认|审核)(?:之|以)?后|(?:之)?前.{0,8}(?:批准|同意|确认|审核|通知|过目|看一))/u
const deferred=/(?:放一放|缓一缓|缓缓|暂缓|等等|等一等|等一下|先放放|先搁置|先停|暂停|先等|稍后再说|先不急|先别急)/u
const withdrawal=/(?:先|暂时)?(?:别|不要|不许|不得|不准|禁止|不允许|不能|不用|勿|暂停|停止|取消|撤销|撤回|不)(?:再|直接|自动|擅自|继续|往|向|到|上|动|碰|发|发布|部署)*(?:了|吧)?$/u
const elliptical=/^(?:(?:请|你|先|这次|暂时|本次|还是|就))*(?:别|不要|不用|不准|不许|不能|不|暂停|停止|取消)(?:再|直接|自动|继续)?发(?:了|吧)?$/u
const environmentLimit=s=>environments(s).length&&/(?:别|不要|禁止|暂不|不能|不许|不允许|不准)(?:再)?(?:动|碰|上|改|发)|^(?:目标(?:环境)?|这次)?(?:只|仅|改为|改成|改到)(?:允许|能|到|限|改成|在|用)?(?:生产|预发|测试|开发)(?:环境|服)?$/u.test(s)
const compact=s=>s.replace(/\s+/gu,'')

export function publicationClause(input){
  const s=compact(input)
  return !!(elliptical.test(s)||environmentLimit(s)||publishVerb.test(input)&&
    (approval.test(s)||deferred.test(s)||tests.test(s)||environments(input).length))
}

// A condition on the release does not suspend inspection or a local fix.
// Preserve simultaneous restrictions on the plan, repair or delegation.
export function withoutPublicationControl(text){
  return text.split(/([，,。；;！!\n])/u).map(part=>
    publicationClause(part)&&!/计划|分工|任务|修复前|改代码|动手|先别改|不要改|不修|只查|只读|不执行|不要执行/u.test(part)?'':part
  ).join('')
}

function grantPrefix(prefix){
  const s=prefix.replace(/(?:测试环境|预发(?:布)?环境|生产环境|正式环境|开发环境|线上|生产|预发|测试服|生产服)/gu,'')
    .replace(/(?:单元|回归|集成|自动化|全部|所有|本地|各项|用例|均|都)*(?:测试|自测|验证|回归|验收)(?:都|全部|均)?(?:通过|合格|成功|无误|没问题)/gu,'')
    .replace(/\b(?:to|in|production|prod|staging|stage|test|qa|dev)\b/giu,'')
  return /^(?:请|你|我|现在|可以|允许|同意|批准|授权|确认|执行|进行|直接|立即|帮我|先|再|并且|并|且|然后|最后|随后|接着|同时|自动|正式|对外|完成|修复|修好|修正|通过|之后|以后|后|才|才能|再将|把|将|只|仅|限|能|在|到|向|往|改为|改成|改到|这次|本次|当前|继续|恢复|的|请先|\s)*$/u.test(s)
}

// Keep only normalized decision fields. Each clause binds its own target.
// A separate "测试通过后" clause qualifies the next action in the sentence.
export function publicationOrder(clauses,{grants,negative,report}){
  const decisions=[]
  let condition
  for(const [i,part] of clauses.entries()){
    const s=compact(part),verb=publishVerb.exec(part)
    if(!verb&&!elliptical.test(s)&&!environmentLimit(s)){
      if(tests.test(s)||/在?(?:测试|预发|开发)环境(?:做|进行)?(?:验证|回归|测试)/u.test(s))
        condition={tests:true,testTarget:environments(part)[0]}
      else condition=undefined
      continue
    }
    const prefix=verb?part.slice(0,verb.index):''
    const suffix=verb?part.slice(verb.index+verb[0].length):''
    const gate=tests.exec(part)
    const before=gate?part.slice(0,gate.index):''
    const targetText=gate?part.slice(gate.index+gate[0].length):part
    const targets=environments(targetText)
    const needs=gate?{tests:true,testTarget:environments(before)[0]}:condition
    condition=undefined
    const pending=approval.test(s)||deferred.test(s)||!verb&&environmentLimit(s)||/^(?:等(?:待)?我|(?:我)?确认(?:以|之)?后才)/u.test(clauses[i+1]||'')
    const veto=elliptical.test(s)||!verb&&environmentLimit(s)&&withdrawal.test(s)||
      negative.test(prefix)||negative.test(compact(prefix))||/(?:已撤销|禁止|不允许|不可以|不得|不发了)$/u.test(suffix)
    const direct=grants&&verb&&grantPrefix(prefix)&&!report.test(suffix)&&
      !/(?:前|时|以后|之后|后|了|过|完|中|取消|回滚|暂缓|暂不|先不|暂停|尚未|还没|不要|不准|禁止|不用|待确认|确认后|再说)/u.test(suffix)
    const state=veto?'deny':pending||targets.length>1?'pending':direct?'allow':null
    if(!state)continue
    const target=targets.length===1?targets[0]:''
    const decision={state,target,...needs,...pending&&{confirmation:true}}
    if(state==='allow'&&/(?:我)?(?:确认|批准|允许|同意|授权|可以)/u.test(prefix))decision.approved=true
    if(targets.length>1)decision.ambiguous=true
    decisions.push(decision)
  }
  if(decisions.length)return decisions
}

export const publicationState=rules=>rules.some(r=>r.state==='allow')?'allow':rules.some(r=>r.state==='pending')?'pending':'deny'

export function publicationSummary(rules){
  return rules.map(r=>{
    const target=r.target?environmentName(r.target):''
    const test=r.tests?'，须先通过'+(r.testTarget?environmentName(r.testTarget)+'的':'')+'测试':''
    if(r.state==='deny')return target+'禁止发布'
    if(r.state==='pending')return target+'发布待确认'+test
    return (target?target+'允许发布':'发布目标待确认')+test
  }).join(' · ')
}

// A later approval can satisfy sign-off, but never silently waive testing
// or switch a narrowed target back to the plan's original destination.
export function mergePublication(previous=[],next){
  return next.map(rule=>{
    const pending=previous.filter(r=>r.state!=='deny')
    const prior=rule.target?previous.find(r=>r.target===rule.target)||previous.find(r=>!r.target):
      pending.length===1?pending[0]:previous.length===1?previous[0]:null
    if(!prior||rule.ambiguous)return rule
    return {...rule,target:rule.target||prior.target,
      ...prior.tests&&{tests:true,testTarget:rule.testTarget||prior.testTarget},
      ...prior.confirmation&&rule.state==='allow'&&!rule.approved&&{state:'pending',confirmation:true}}
  })
}

export function publicationRule(rules,target){
  // An explicit veto always wins over a grant in the same message.
  return rules?.find(r=>r.state==='deny'&&(!r.target||r.target===target))||
    rules?.find(r=>r.state==='pending'&&(!r.target||r.target===target))||
    rules?.find(r=>r.target===target)
}

// Accept a single named destination. Unknown flags, nested payloads and
// compound commands are not evidence for a scoped deployment. The existing
// production default applies only inside an assigned production step.
export function toolEnvironment(args={},command,assigned){
  const entries=Object.entries(args).filter(([,value])=>value!=null)
  let target
  if(command){
    if(entries.some(([key])=>key!=='command'))return
    const match=/^(?:deploy|publish|release|npm publish)(?: (?:(?:--(?:env|environment|target|stage)|-e)[= ])?([A-Za-z-]+))?$/u.exec(command)
    if(!match)return
    target=match[1]
  }else if(entries.length){
    if(entries.length!==1||!/^(?:env|environment|stage|target|destination)$/u.test(entries[0][0]))return
    target=entries[0][1]
  }
  if(target==null)return assigned==='production'?assigned:undefined
  if(typeof target!=='string'||!/^(?:prod|production|live|stage|staging|preprod|pre-production|test|testing|qa|sandbox|dev|development|(?:生产|测试|预发|开发|正式)(?:环境|服)?|线上|沙箱)$/iu.test(target))return
  return environments(target+'环境')[0]
}

// Recognize only a concrete result. Instructions, future tests, quoted
// reports, and contradictory evidence cannot satisfy the condition.
export function passedTests(text,target,verification=false){
  if(!text||/\x60{3}|~~~|(?:部分|少数|仅部分)通过/u.test(text))return false
  const result=text.replace(/(?<!\d)0\s*(?:个|项)?\s*(?:失败|failed|failures)|失败\s*[：:]?\s*0(?!\d)/giu,'')
  if(/(?:未(?:能|做|进行|开展|执行|跑|通过|验证|测试|核实|覆盖)|没(?:有)?(?:做|跑|测|验证|通过)|不通过|失败|未达标|无法(?:验证|核实|确认)|待验证|待测试|无依据|未填|尚未|缺少证据|不能确认|跳过|\b(?:fail(?:ed|ure)?|not tested|unverified|skipped)\b)/iu.test(result))return false
  return text.split(/[。！!\n；;]/u).some(line=>{
    if(/[？?“”「」\x60"]|^\s*>|假如|如果|示例|要求|预计|待|需要|计划|应当|预期|以前|上次|之前|旧版|历史|(?:通过|成功)(?:之|以)?后|才可|再发布/u.test(line))return false
    if([...line.matchAll(/(\d+)\s*\/\s*(\d+)/gu)].some(([,n,total])=>n!==total||!Number(n)))return false
    const env=environments(line)
    if(target&&(env.length!==1||env[0]!==target))return false
    return tests.test(line)||/(?:测试|回归|验证|用例).{0,20}(?:\d+\s*\/\s*\d+\s*)?(?:全部|均|全)?通过/u.test(line)||
      verification&&/(?:验收\s*\d+|结论|结果)\s*[：:|]\s*通过\s*[|，,]\s*\S/u.test(line)
  })
}
