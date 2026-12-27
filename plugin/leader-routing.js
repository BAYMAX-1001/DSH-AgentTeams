// A recommendation for the current native user turn. It cannot authorize
// an assignment, alter a workflow, or infer permission from a quoted example.
export function leaderRoute(text,{policy={},canSend=true,hasWork=false,names=[]}={}){
  const source=String(text||'').replace(/^\s*>.*$/gmu,'').replace(/\x60{3}[\s\S]*?\x60{3}|“[^”]*”|「[^」]*」/gu,'').trim()
  if(!source)return
  if(hasWork)return {mode:'follow',hint:'已有分工。核对原分工和回执，只处理本次追加或追问，已有结果不要重复派发。'}
  if(!canSend||/你(?:自己|亲自)|不要(?:分工|委派|转派|派发)|禁止委派|仅回答|只回答|只解释/u.test(source))
    return {mode:'answer',hint:'由负责人本人回答，不转派。'}
  if(policy.progress==='plan')return {mode:'plan',hint:'本会话按整体计划推进。先核对当前步骤和已有结果，遵守当前阶段与确认条件。'}
  const multi=/分别|并行|协作|共同完成|各自|分工|[两三四五多2-9](?:位|个|名|人)|交叉核对/u.test(source)||
    names.filter(name=>name&&source.includes(name)).length>1
  const staged=/分步计划|分阶段|整体计划|先.{1,60}(?:之后|然后|再)(?:进行|执行|开发|测试|修复|交付|验证)|依赖关系/u.test(source)
  if(staged&&policy.autoPlan&&policy.progress!=='qa')
    return {mode:'plan',hint:'任务有先后依赖。先核对可复用结果，按会话设置拟定有依赖的计划，保留必要审批。'}
  if(multi||staged)return {mode:'collaborate',hint:'复用已启用的指定成员，只分派独立工作。共享写入按顺序安排，未满足的前置条件先等待。'}
  if(!/请让|安排|委派|分派|派给|交给|排查|核查|调查|查明|查一下|查找|查询|核对|检索|定位|复核|检查|@/u.test(source)&&
    !names.some(name=>name&&source.includes(name))&&/是什么|为什么|怎么理解|如何理解|介绍一下|解释|有何区别|区别是什么|是否需要|举个例子/u.test(source))
    return {mode:'answer',hint:'普通问答可直接给出结论，不必建计划或派工。'}
  if(/排查|核查|调查|查明|查一下|查找|查询|核对|检索|定位|复核|检查/u.test(source)&&
    !/更改|编写|修复|更新|实现|写入|执行|发布|提交|修改|开发|创建|部署|删除/u.test(source))
    return {mode:'lookup',hint:'单次调查。能查明就直接答复，若需分工只选一位合适成员，写清问题、允许读取的范围、需要的事实和来源，查到或无法核实时即停止，禁止自行扩大到修复。'}
}
