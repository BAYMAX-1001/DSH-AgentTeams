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
const deferred=/(?:改天|推迟|延后|延期|暂缓|下次再|放一放|缓一缓|缓缓|等等|等一等|等一下|先放放|先搁置|先停|暂停|先等|稍后再说|先不急|先别急)/u
const withdrawal=/(?:先|暂时)?(?:别|不要|不许|不得|不准|禁止|不允许|不能|不用|勿|暂停|停止|取消|撤销|撤回|不)(?:再|直接|自动|擅自|继续|往|向|到|上|动|碰|发|发布|部署)*(?:了|吧)?$/u
const elliptical=/^(?:(?:请|你|先|这次|暂时|本次|还是|就))*(?:别|不要|不用|不准|不许|不能|不|暂停|停止|取消)(?:再|直接|自动|继续)?发(?:了|吧)?$/u
const environmentLimit=s=>environments(s).length&&/(?:别|不要|禁止|暂不|不能|不许|不允许|不准)(?:再)?(?:动|碰|上|改|发)|^(?:目标(?:环境)?|这次)?(?:只|仅|改为|改成|改到)(?:允许|能|到|限|改成|在|用)?(?:生产|预发|测试|开发)(?:环境|服)?$/u.test(s)
const compact=s=>s.replace(/\s+/gu,'')

// A follow-up may refer to a release without repeating "deploy". Interpret
// only a self-contained limit, never infer a grant, deadline or new target.
const destination=/^(?:生产|线上|正式环境|正式服|测试环境|测试服|沙箱|开发环境|预发(?:布)?|灰度|预生产|prod(?:uction)?|staging|test|dev)(?:环境|服)?(?:那边|这边|那块|这块|这里|那里|这次|本次|这一步|的话|的事|的)?/iu
const stageCap=/^(?:先|只|仅|最多|暂时|就|限|改为|改到)*(?:到|做到|做至|走到|停在|止步于|限定在|到达|发到|发布到|部署到)(?:测试(?:环境|服)|沙箱|开发环境|预发(?:布)?(?:环境|服)?|灰度(?:环境|服)?|预生产(?:环境|服)?)(?:就好|就行|即可|为止|就停|就够了|吧)?$/u
const takeover=/^(?:先|再|就|交给|让|由|留给|归)*(?:我|本人)(?:亲自|自己|来)*(?:处理|操作|接手|负责|安排|部署|发版|上线|发布|搞定|来|发)(?:了|吧|即可|就好|就行)?$/u
const awaitOwner=/^(?:先|要|得|必须|还是|等到)*(?:等|等待|需|需要|等到)我(?:确认|检查|通知|决定|同意|批准|允许|审核|说|点头|过目|拍板|验收|看过)(?:后|之后|了)?(?:才能|再|再说|再发|再上|再发布|再上线|再部署|吧)?$/u
const later=/(?:明天|明晚|明早|后天|今晚|晚上|稍后|晚点|过几天|下(?:个)?(?:周|星期|礼拜|月|季度|版本)|周[一二三四五六日天]|[0-9一二三四五六七八九十]+(?:月|日|号|点|小时后|天后)|[0-9]{1,2}[:：][0-9]{2}|[0-9]{1,4}[-/][0-9]{1,2}[-/][0-9]{1,2})/u
const releaseNoun=/^(?:发布|部署|上线|投产|发版|上生产)(?:的事|这件事|这一步|这块|环节|操作|工作)?/u
function restriction(input){
  const s=input.replace(/^(?:请|你|还是|就|今天|现在|本次|这次|这回|本轮|目前|暂时|先|暂且)+/u,'')
  if(stageCap.test(s)&&(!publishVerb.test(s)||/^(?:今天|暂时|还是)/u.test(input)))
    return {state:'pending',target:environments(s)[0],ceiling:true}
  if(/^(?:别|不要|不用|不准|不许|不能|不)(?:再|直接|自动|继续)?上(?:了|吧)?$/u.test(s))
    return {state:'deny',target:''}
  const target=destination.exec(s)
  const part=target?s.slice(target[0].length):s
  const action=releaseNoun.exec(part)
  const rest=action?part.slice(action[0].length):part
  if(/^(?:由|让|留给|交给)?我(?:自己|亲自)?(?:来|负责)?(?:发版|发布|上线|部署|投产)(?:到|至)?(?:生产|正式|开发|预发|测试|线上)?(?:环境|服)?(?:吧|了)?$/u.test(s))
    return {state:'deny',target:environments(s)[0]||''}
  if(target||action){
    if(!action&&!/^(?:我|交给|留给|让|由|归|先|再|就|等|需|必须|得|要|改|挪|推|延|暂缓|暂停|缓|明|今|下|周|稍后|晚点)/u.test(rest))return
    const env=environments(s)
    const scope=env.length===1?env[0]:''
    if(takeover.test(rest))return {state:'deny',target:scope,limited:!!scope}
    if(awaitOwner.test(rest)||deferred.test(rest)||later.test(rest)&&/(?:改到|改为|推到|延到|挪到|定在|等到|再发|再上|再部|再说|再投|再做)/u.test(rest))
      return {state:'pending',target:scope,confirmation:true,limited:!!scope,...!awaitOwner.test(rest)&&{deferred:true}}
  }
  if(/^(?:等到|挪到|改为|改到|推到|延到)?(?:明|后|今|下|周|稍后|晚|过几天|[0-9])/u.test(s)&&
      later.test(s)&&/(?:再|才)(?:发|上|发布|部署|上线|投产|发版)(?:到|至)?(?:生产|测试|预发|线上)?(?:环境|服)?(?:吧)?$/u.test(s))
    return {state:'pending',target:environments(s)[0]||'',confirmation:true,deferred:true}
}

export function publicationClause(input){
  const s=compact(input)
  return !!(restriction(s)||elliptical.test(s)||environmentLimit(s)||publishVerb.test(input)&&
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
  // Adjacent tokens such as 请+先, 并+且 and 再+将 must not also occur
  // as combined alternatives in this repeated group. Otherwise a malformed
  // prefix creates exponentially many partitions before a failed match.
  return /^(?:请|你|我|现在|可以|允许|同意|批准|授权|确认|执行|进行|直接|立即|帮我|先|再|并|且|然后|最后|随后|接着|同时|自动|正式|对外|完成|修复|修好|修正|通过|之后|以后|后|才|把|将|只|仅|限|能|在|到|向|往|改为|改成|改到|这次|本次|当前|继续|恢复|的|\s)*$/u.test(s)
}

// Keep only normalized decision fields. Each clause binds its own target.
// A separate "测试通过后" clause qualifies the next action in the sentence.
export function publicationOrder(clauses,{grants,negative,report}){
  const decisions=[]
  let condition
  for(const [i,part] of clauses.entries()){
    const s=compact(part),verb=publishVerb.exec(part)
    const limit=restriction(s)
    if(limit){
      decisions.push(limit)
      condition=undefined
      continue
    }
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
    const decision={state,target,...needs,...pending&&{confirmation:true},...deferred.test(s)&&{deferred:true}}
    if(state==='allow'&&/(?:我)?(?:确认|批准|允许|同意|授权|可以)/u.test(prefix))decision.approved=true
    if(targets.length>1)decision.ambiguous=true
    decisions.push(decision)
  }
  // A stage ceiling never promotes a test/staging mention into an
  // approval. A matching, explicit grant in this message is still required.
  const cap=decisions.find(r=>r.ceiling)
  if(cap){
    // Never let an unqualified "继续发布" inherit a previous, broader
    // target when it appears beside a ceiling in the same instruction.
    if(decisions.some(r=>r.ceiling&&r.target!==cap.target))
      return [{state:'pending',target:'',ambiguous:true,confirmation:true}]
    const selected=decisions.filter(r=>!r.ceiling&&(r.target===cap.target||!r.target&&r.state!=='allow'))
    if(!selected.length)return [cap]
    return selected
  }
  if(decisions.length)return decisions
}

// Use the same precedence for the visible state and actual authorization.
// A long message can restate a destination many times, so resolve each once.
const effectiveRules=rules=>[...new Set(rules.map(r=>r.target))].map(t=>publicationRule(rules,t))
export function publicationState(rules){
  const effective=effectiveRules(rules)
  return effective.some(r=>r.state==='allow')?'allow':effective.some(r=>r.state==='pending')?'pending':'deny'
}

export function publicationSummary(rules){
  return [...new Set(effectiveRules(rules))].map(r=>{
    const target=r.target?environmentName(r.target):''
    const test=r.tests?'，须先通过'+(r.testTarget?environmentName(r.testTarget)+'的':'')+'测试':''
    if(r.state==='deny')return target+'禁止发布'
    if(r.ceiling)return '仅限'+target+'，尚未批准发布'
    if(r.state==='pending')return target+'发布待确认'+test
    return (target?target+'允许发布':'发布目标待确认')+test
  }).join(' · ')
}

// A later approval can satisfy sign-off, but never silently waive testing
// or switch a narrowed target back to the plan's original destination.
export function mergePublication(previous=[],next){
  // Taking over or delaying one named destination leaves another explicitly
  // authorized step intact. A global stop or a ceiling replaces the set.
  const retained=next.length&&next.every(r=>r.limited&&r.target&&r.state!=='allow')?
    previous.filter(r=>r.target&&!next.some(n=>n.target===r.target)):[]
  return retained.concat(next.map(rule=>{
    const pending=previous.filter(r=>r.state!=='deny')
    const prior=rule.target?previous.find(r=>r.target===rule.target)||previous.find(r=>!r.target):
      pending.length===1?pending[0]:previous.length===1?previous[0]:null
    if(!prior||rule.ambiguous)return rule
    if(rule.ceiling&&prior.target===rule.target)return prior
    return {...rule,target:rule.target||prior.target,
      ...prior.tests&&{tests:true,testTarget:rule.testTarget||prior.testTarget},
      ...prior.confirmation&&rule.state==='allow'&&!rule.approved&&{state:'pending',confirmation:true}}
  }))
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
  // A generic success line cannot override outstanding cases elsewhere
  // in the same report. Ignore explicit zero errors, including English.
  if(/(?:未完成(?:全部|所有)?(?:测试|回归|验证|验收|用例)|(?:测试|回归|验证|验收|用例)(?:尚未|未)完成|[1-9]\d*\s*(?:个|处|项|条)?\s*(?:错误|报错|异常|未跑|未测|未执行|errors?\b)|(?:错误数?|报错|errors?)\s*[：:]\s*[1-9]|(?:尚未|未|没有|未能|没)(?:跑完|测完|全部通过)|\b(?:partial|pending|incomplete|not run)\b)/iu.test(result))return false
  if([...result.matchAll(/(?:用例|场景|测试|验证|验收|回归|通过|cases?|tests?)\s*[：:]?\s*(\d+)\s*\/\s*(\d+)(?![\d/])/giu)].some(([,n,total])=>n!==total||!Number(n)))return false
  return text.split(/[。！!\n；;]/u).some(line=>{
    if(/[？?“”「」\x60"]|^\s*>|假如|如果|示例|要求|预计|待|需要|计划|应当|预期|以前|上次|之前|旧版|历史|(?:通过|成功)(?:之|以)?后|才可|再发布/u.test(line))return false
    if([...line.matchAll(/(\d+)\s*\/\s*(\d+)/gu)].some(([,n,total])=>n!==total||!Number(n)))return false
    const env=environments(line)
    if(target&&(env.length!==1||env[0]!==target))return false
    return tests.test(line)||/(?:测试|回归|验证|用例).{0,20}(?:\d+\s*\/\s*\d+\s*)?(?:全部|均|全)?通过/u.test(line)||
      verification&&/(?:验收\s*\d+|结论|结果)\s*[：:|]\s*通过\s*[|，,]\s*\S/u.test(line)
  })
}
