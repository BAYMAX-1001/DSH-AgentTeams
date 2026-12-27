import {userSpeech} from './user-instruction.js'

// Drop material before looking for either an assignment or a restriction.
// Apostrophes inside English contractions are not opening quotes.
function instruction(text){
  const input=String(text||'').split(/\n\n(?:交给负责人|回复|接力|转发) · /u,1)[0]
    .replace(/^[ \t]*\[(?:图片|文件|附件|image|file|attachment)\s[^\n]*\][ \t]*$/gimu,'')
    .replace(/^[ \t]*(?:attachment|quote|example|logs?)\s*[:：]/gimu,'引用：')
  return userSpeech(input)
    .replace(/\x60[^\x60\n]*(?:\x60|$)|“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|‘[^’]*(?:’|$)|"[^"\n]*(?:"|$)|(?<!\w)'[^'\n]*(?:'|$)|https?:\/\/\S+/gmu,' ')
    .trim()
}

const noDispatch=/(?:不要|不用|不需要|无需|不必|(?<!分)别|禁止|不许|不准|请勿|不得|不能|不再|不)\s*(?:再|继续|向他人)?\s*(?:分工|分给|交给|派给|转给|分配|分派|委派|委托|派发|派单|派活|派人|调度|转派|转交|调用(?:其他|子|成员|团队)|找人|让(?:别人|其他人|(?:其他)?成员))/u
const personal=/(?:你|负责人)(?:自己|亲自|独自|单独)|(?:只|仅)(?:想|要|需要|让|由|请)?你(?:来)?(?:回答|解释|处理|完成|做|查)|(?:仅|只)(?:需|要|需你)?(?:回答|解释)/u
const soloEnglish=/\b(?:(?:do not|don['’]t|no|never|without)\s+(?:delegat\w*|assign\w*|involv\w*|other agents?)|(?:just|only)\s+answer|(?:answer|handle it|do it)\s+yourself)\b/iu
const denied=/不要|不用|不必|无需|不许|不能|不得|禁止|先别|暂不|请勿|(?<!分)别(?:让|修|改|动)|不让|不允许|不需要|不准|\b(?:do not|don['’]t|never|without)\b/iu
const read=/排查|核查|调查|核实|查明|查一下|查查|查找|查阅|查看|查询|核对|检索|定位|复核|检查|审查|阅读|诊断|比对|查(?:资料|日志|数据|原因)|\b(?:investigate|checks?|inspect|verify|reviews?|look up|search|find|research|audit|diagnose|read)\b/iu
const change=/(?:更改|编写|修复|更新|实现|写入|执行|发布|提交|修改|开发|创建|部署|删除|修正|修好)(?!的)|\b(?:write|fix|implement|modify|change|edit|update|create|deploy|release|delete|commit|build)\b/iu
const work=s=>read.test(s)||change.test(s)||/测试|回归|验证|开发|设计|分析|评审|交付|验收|汇总|撰写|整理|负责|处理|\b(?:test|validate|design|analy[sz]e|deliver|summari[sz]e|prepare)\b/iu.test(s)
const discuss=/^(?:请|麻烦|帮我|你|给我|先|分别|直接|想知道|我想知道)*(?:介绍|解释|说明一下|讲讲|说说|告诉我|举个例子|比较|对比|请问|为什么|如何|怎么|什么是|是否需要|要不要)|^(?:please )?(?:what|why|how|which|when|who|should|explain|describe|compare|tell me)\b/iu
const question=/什么|怎么|怎样|有何|有啥|如何|哪个|哪些|哪种|谁|是否需要|[吗呢？?]/u
const imperative=/^(?:请|帮我|麻烦|让|由|安排|指派|交给|派给|@|＠|只|先|分别|查|排查|调查|核|检查|读取|阅读|检索|复核|分析|\b(?:please|ask|let|have|assign|check|investigate|review|verify|read)\b)/iu
const compare=/区别|差异|优缺点|介绍|解释|比较|对比|\b(?:differences?|compare|pros and cons|explain)\b/iu
const team=/(?:分头|分工|协作|共同完成|交叉核对|交叉复核|并行(?:排查|核对|检查|调查|分析|处理|开发|工作|执行|完成))|\b(?:collaborate|split the work|work together|in parallel|cross-check)\b/iu
const workers=/(?:[两二三四五六七八九十几多2-9]|\d{2})\s*(?:(?:个|名|位)?(?:成员|同事|助手|智能体|工程师|代理|人)|位)(?=\s*(?:分别|各自|一起|共同|并行|负责|分析|核对|排查|调查|检查|复核|处理|开发|修复|测试|完成|协作|分工))/u
const workersEnglish=/\b(?:two|three|four|several|multiple|[2-9]|\d{2,})\s+(?:agents|members|people|reviewers|teammates|engineers)\s+(?:to |should )?(?:each|work|check|investigate|review|analy[sz]e|compare|handle|verify|test|inspect|fix)\b/iu

// Only count names on the acting side of a task. Longest first keeps a
// single custom name from also matching a shorter member's name.
function namedTeam(source,names){
  const roster=[...new Set(names.filter(Boolean))].sort((a,b)=>b.length-a.length)
  if(!roster.length)return /(?:请|让|由|安排|委派|交给)(?!对|把|将|检查|排查|核对|分析)[^，。；\n]{1,20}(?:和|与|、)[^，。；\n]{1,20}(?:分别|各自|一起|共同)|\b(?:ask|have|let|assign)\s+@?[\w-]+\s+and\s+@?[\w-]+\b/iu.test(source)
  const actors=new Set()
  for(const clause of source.split(/[，。；;！!\n]/u)){
    if(!work(clause)&&!/(?:让|请|安排|委派|交给|派给|@|＠|\b(?:ask|have|let|assign)\b)/iu.test(clause))continue
    let part=clause
    for(const name of roster){
      if(!part.includes(name))continue
      let afterAction=false
      part=part.replaceAll(name,(match,index)=>{
        const before=part.slice(0,index)
        if(/^\w/u.test(name)&&/\w$/u.test(before)||/\w$/u.test(name)&&/\w/u.test(part[index+name.length]||''))return match
        afterAction||=work(before)
        if(!afterAction||/(?:让|交给|派给|@|＠|\bto)\s*$/iu.test(before.slice(-40)))actors.add(name)
        return '□'
      })
      if(actors.size>1)return true
    }
  }
  return false
}

function depends(source){
  if(/分步计划|分阶段|整体计划|按依赖|依赖关系|依赖于|前置任务|\b(?:DAG|phased plan|depends on|workflow plan)\b/iu.test(source))return true
  const steps=source.split(/然后|之后|接着|随后|再|(?<=完成|完|通过|排查|修复|开发|测试|验收|确认|核对)后(?!端|台)|→|->|\b(?:then|afterwards|before|followed by|once complete)\b/iu)
  return steps.filter(work).length>1
}

// A recommendation for the current native user turn. It cannot authorize
// an assignment, alter a workflow, or infer permission from a quoted example.
export function leaderRoute(text,{policy={},canSend=true,hasWork=false,names=[]}={}){
  const input=instruction(text)
  if(!input)return
  const solo=!canSend||noDispatch.test(input)||personal.test(input)||soloEnglish.test(input)
  if(hasWork)return {mode:'follow',hint:'已有分工。核对原分工和回执，只处理本次追加或追问，已有结果不要重复派发。'+(solo?'本次由负责人回答，不转派。':'')}
  if(solo)return {mode:'answer',hint:'由负责人本人回答，不转派。'}
  // A prohibition on one step or actor is not an instruction to assign it.
  const source=input.split(/[，,。；;\n]|但是?|\bbut\b/iu).map(s=>s.trim()).filter(s=>s&&!denied.test(s)).join('，')
  if(!source)return {mode:'answer',hint:'遵守本次限制，不新增分工。'}
  if(policy.progress==='plan')return {mode:'plan',hint:'本会话按整体计划推进。先核对当前步骤和已有结果，遵守当前阶段与确认条件。'}
  const answer={mode:'answer',hint:'普通问答可直接给出结论，不必建计划或派工。'}
  if(discuss.test(source)||question.test(source)&&!imperative.test(source))return answer
  const staged=depends(source)
  if(staged&&policy.autoPlan&&policy.progress!=='qa')
    return {mode:'plan',hint:'先核对已有结果，按依赖关系拟定计划。独立步骤可并行，前置交付全部验收后再推进下游。遵守指定成员、范围和确认条件。'}
  const explicit=workers.test(source)||workersEnglish.test(source)||namedTeam(source,names)
  if(!staged&&!explicit&&!read.test(source)&&(question.test(source)||compare.test(source)))return answer
  if(staged||explicit||team.test(source))
    return {mode:'collaborate',hint:'仅在允许的范围内复用已启用的指定成员。独立工作可并行，共享写入按顺序安排，未满足的前置条件先等待。'}
  if(read.test(source)&&!change.test(source))
    return {mode:'lookup',hint:'单次调查。遵守点名和读取范围，能查明就直接答复，若需分工只选一位合适成员，写清问题、事实和来源。查到或无法核实时即停止，禁止自行扩大到修复。'}
}
