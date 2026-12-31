import {userSpeech} from './user-instruction.js'

// Drop material before looking for either an assignment or a restriction.
// Apostrophes inside English contractions are not opening quotes.
export function instruction(text){
  const input=String(text||'').split(/\n\n(?:交给负责人|回复|接力|转发) · /u,1)[0]
    .replace(/^[ \t]*\[(?:图片|文件|附件|image|file|attachment)\s[^\n]*\][ \t]*$/gimu,'')
    .replace(/^[ \t]*(?:attachment|quote|example|logs?)\s*[:：]/gimu,'引用：')
  return userSpeech(input)
    .replace(/\x60[^\x60\n]*(?:\x60|$)|“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|‘[^’]*(?:’|$)|"[^"\n]*(?:"|$)|(?<!\w)'[^'\n]*(?:'|$)|https?:\/\/\S+/gmu,' ')
    .trim()
}

const noDispatch=/(?:不要|不用|不需要|无需|不必|(?<!分)别|禁止|不允许|不许|不准|请勿|不得|不能|不再|不)\s*(?:再|继续|向他人)?\s*(?:分工|分给|交给|派给|转给|分配|分派|委派|委托|派发|派单|派活|派人|调度|转派|转交|调用(?:任何|其他|子|成员|团队)|找人|让(?:别人|其他人|(?:其他)?成员))/u
const personal=/(?:你|负责人)(?:自己|亲自|独自|单独)|(?:只|仅)(?:想|要|需要|让|由|请)?你(?:来)?(?:回答|解释|处理|完成|做|查)|(?:仅|只)(?:需|要|需你)?(?:回答|解释)/u
const soloEnglish=/\b(?:(?:do not|don['’]t|no|never|without)\s+(?:delegat\w*|assign\w*|involv\w*|other agents?)|(?:just|only)\s+answer|(?:answer|handle it|do it)\s+yourself)\b/iu
const exclusive=/(?<!不)(?:仅|只)(?:能|可(?:以)?|准)?(?:允许|让|由|找|交给|分给|派给|请|委派给?|指定|安排|指派给?|授权|调用)\s*(?:给|让|由)?\s*[@＠]?\s*/u
const action=/^(?:(?:使用|用)\s*工作流|先|继续|接着|分别|一起|各自|自行|负责|参与|做|核|查|排查|调查|检|搜|阅读|读|看|审|复核|分析|比对|对照|定位|诊断|评估|测试|验证|处理|执行|交付|设计|实现|开发|编|写|修|改|更|整理|解释|说明|回答|汇总|给|来|去|操作|帮|跟进|提交|发布|部署|[。，,；;！!\n]|$)/u
const lookup=/排查|调查|核查|查|核对|核实|阅读|查看|复核|分析|定位|诊断|比对|评估|检查|检索|审查|只读/u
const mutation=/修改|修正|修复|改动|开发|写入|落盘|执行命令|删除|上传|提交|更新|部署|发布|创建|添加|新增|替换/u
const meta=/^(?:请问|讨论|举例|比如|如果|假设|假如|为什么|为何|是否|解释一下|如何|能否|日志|同事说|成员说|用户说|据说)|[?？]|吗[。！!]?$/u
const ambiguous={scope:'choose',members:[],message:'未能唯一确定指定成员，已暂缓委派。请用成员的唯一名称重新指定。'}

export function userInstruction(m){
  if(m?.source?.kind!=='user'||m.role&&m.role!=='user'||!Array.isArray(m.content))return ''
  return instruction(m.content.filter(b=>b?.type==='text'&&!b.attachment&&(!b.role||b.role==='user')&&
    (!b.source||b.source.kind==='user')&&typeof b.text==='string').map(b=>b.text).join('\n'))
}

// An explicit sign-off on assigning work survives both team and session
// defaults. Sign-off on changing files or publishing is handled separately.
export function dispatchConfirmation(input){
  const text=instruction(input).replace(/\s+/gu,'')
  return /(?:委派|派单|分派|派发|分工)(?:之)?前[，,]?(?!(?:不(?:用|必|需要)|无需))[^。！？；]{0,12}(?:我(?:的)?(?:确认|批准|同意|审批|授权|点头)|先(?:确认|审批)|先问我)/u.test(text)||
    /(?:委派|派单|分派|派发|分工)(?:必须|需要|需|要)(?:先)?(?:经|由|等|征得)?我(?:的)?(?:确认|批准|同意|审批|授权|点头)/u.test(text)||
    /(?:等我|经我|我)(?:确认|同意|批准|审批|点头)(?:以|之)?后?[，,]?(?:才(?:能|可)?|再)(?:委派|派单|分派|派发|分工)/u.test(text)
}

// An exclusion only narrows the eligible roster. It cannot grant action
// permissions or turn a negative instruction into an invitation to delegate.
const namedVeto=/(?:不要|不用|不必|别|禁止|不能|不准|不许|不得|请勿)(?:再)?(?:委派|转派|交|派|转|分)给\s*[@＠]?\s*((?!(?:其他|他人|别人|任何|成员|团队|子智能体))[^。]{1,60})$/u
function exclusions(clauses,roster){
  const excluded=new Set()
  for(const clause of clauses){
    const s=clause.replace(/^(?:本轮|这次|本次|此次|这回)?\s*(?:请)?\s*/u,'')
    const hit=namedVeto.exec(s)||/^(?:先|暂时)?(?:不要|不用|不必|别|禁止|不能|不准|不许|不得|请勿)(?:再)?(?:让|叫|安排)\s*[@＠]?\s*(.+?)\s*(?:再)?(?:参与|参加|介入|接手|执行|处理|跟进|做)了?$/u.exec(s)||
      /^[@＠]?\s*(.+?)\s*(?:先|暂时)?(?:不要|不用|不必|别|不能|不得|不许)(?:再)?(?:参与|参加|介入|接手|执行|处理|跟进|做)了?$/u.exec(s)
    if(!hit)continue
    for(const name of hit[1].split(/\s*(?:和|与|、|及)\s*[@＠]?\s*/u)){
      for(const a of roster)if(a.name===name)excluded.add(a.id)
    }
  }
  return excluded
}

// Names are literal, never regular expressions. Resolve the longest match
// on the acting side, then pin its unique profile ID, including on retries.
export function delegation(input,roster=[]){
  const clauses=input.split(/[，,。；;！!\n]/u).map(s=>s.trim()).filter(s=>s&&!meta.test(s))
  const text=clauses.join('。')
    .replace(/(?<!不|不要|不能|别)由([^。]{1,60}?)一人(?=排查|核查|核对|调查|查看|分析|处理|执行|参与|跟进|负责|修复|开发|完成|。|$)/gu,'只让$1')
    .replace(/除了?([^。]{1,60}?)(?:以外|之外|外)(?:其他人|其余人|其他成员)?(?:都|一律)?(?:不要|不能|不得|禁止|别)(?:参与|参加|介入|接手|执行|处理|跟进)(?=。|$)/gu,'只让$1')
  if(!text)return
  const excluded=exclusions(clauses,roster)
  const only=exclusive.exec(text)||(excluded.size&&/(?:^|。)(?:本轮|这次|本次|此次)?(?:请)?(?:让|由|安排|请|交给|指定)\s*[@＠]?\s*/u.exec(text))
  const cleaned=text.split('。').map(s=>s.replace(namedVeto,(clause,names)=>
    !roster.length||names.split(/\s*(?:和|与|、|及)\s*[@＠]?\s*/u).every(name=>roster.some(a=>a.name===name))?'':clause)).join('。')
  const noOthers=only?cleaned.replace(/(?:不要|不用|禁止|不允许|别|不能|不得|不准|不许)\s*(?:再)?(?:委派|交给|派给|转给|转派给?|分给|调用|让)\s*(?:其他人|他人|别人|其他成员|其余成员)/gu,''):cleaned
  if(personal.test(text)||soloEnglish.test(text)||noDispatch.test(noOthers))
    return {scope:'solo',members:[],message:'由负责人本人回答，不转派'}
  if(!only){
    if(!excluded.size)return
    const members=roster.filter(a=>a.enabled!==false&&!excluded.has(a.id)).map(({id,name})=>({id,name}))
    const names=roster.filter(a=>excluded.has(a.id)).map(a=>a.name)
    return {scope:'member',excludeOnly:true,members,message:'本轮不委派给'+names.join('、')}
  }
  const members=[]
  let rest=text.slice(only.index+only[0].length)
  while(rest){
    const hits=roster.filter(a=>a.name&&rest.startsWith(a.name)).sort((a,b)=>b.name.length-a.name.length)
    const first=hits[0]
    if(!excluded.size&&!first&&!members.length&&(action.test(rest)||/^(?:在)?本地(?:修|改|提交|开发|操作|执行|处理)/u.test(rest)))return
    if(!first||excluded.has(first.id)||first.name===hits[1]?.name||first.enabled===false||members.some(a=>a.id===first.id))return ambiguous
    members.push({id:first.id,name:first.name})
    rest=rest.slice(first.name.length).trimStart()
    const and=/^(?:和|与|、|及|以及|还有|[@＠])\s*[@＠]?\s*/u.exec(rest)
    if(!and)break
    rest=rest.slice(and[0].length)
    if(!rest)return ambiguous
  }
  if(!members.length||!action.test(rest)||exclusive.test(rest))return ambiguous
  const activity=text.slice(0,only.index)+rest
  const read=lookup.test(activity)&&!mutation.test(activity.replace(/(?:禁止|不能|不得|不许|请勿|不要|先别|别)(?:再|直接|自行)?(?:修复|修改|写入|落盘)/gu,''))
  const names=members.map(a=>a.name).join('、')
  return {scope:read?'read':'member',members,message:'仅'+names+'可执行'+(read?' · 仅限只读排查':'')}
}
