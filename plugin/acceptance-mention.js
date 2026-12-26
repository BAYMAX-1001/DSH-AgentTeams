import {launchAction} from './acceptance-launch.js'
import {field,need} from './store.js'
import {fingerprint} from './workspace-knowledge.js'

// This classifier only offers a form. A positive match cannot grant access to
// a site, generate cases, run a command or re-use approval on its own.
export function acceptanceIntent(text){
  const task=text.replace(/^[ \t]*>[^\n]*|```[\s\S]*?(?:```|$)|`[^`\n]*`|“[^”]*”|「[^」]*」|"[^"\n]*"|https?:\/\/\S+/gm,' ')
    .toLowerCase().replace(/\s+/g,' ').trim()
  if(!task)return
  // Questions about results, examples, capabilities and procedures stay in
  // chat, even when the quoted subject is an explicit testing instruction.
  if(/为什么|为何|怎么|如何|什么原因|有哪些|多少|你认为|你觉得|你会不会|解释|举例|讨论|介绍|\b(?:why|when|how|what|explain)\b/.test(task))return
  if(/^(?:是否|请问|我想知道)|分析.{0,18}(?:报告|结果|原因|失败)|(?:方案|设计).{0,15}(?:合理|可行)/.test(task))return
  if(/[吗呢么?？]\s*[?？。！!]*$/.test(task)&&!/^(?:请|能否|能不能|可以|帮我|能帮我|麻烦|can you|could you|please)/.test(task))return
  if(/^(?:请|麻烦|帮我|请帮我)?(?:查看|查下|查询|看下|看一下|汇总|总结|给我看看|说说|告诉我|讲讲)/.test(task))return
  if(/^(?:上次|之前|刚才|昨天).{0,25}(?:报告|记录|结果|进度|失败原因)|(?:复测|重跑|重测)(?:报告|结果|记录|进度)/.test(task))return
  const cases=/(?:生成|写|拟|列出|整理|制定|补充|设计|更新|完善|输出|产出|准备|做).{0,48}?用例|(?:generate|draft|write|prepare)\b.{0,40}?\btest cases?\b/.exec(task)
  const noRun=/(?:不用|不要|先不|不必|暂不|无需|不需要|别|禁止|勿|停止|暂停|取消).{0,14}(?:测试|用例|验收|复测|重跑|跑|执行|运行)|\b(?:do not|don't|skip|cancel|stop)\b/.test(task)
  if(/(?:不用|不要|先不|不必|暂不|无需|不需要|别|禁止|勿|停止|暂停|取消).{0,4}(?:生成|写|设计|整理|输出|准备)|\b(?:do not|don't) (?:generate|write|prepare)\b/.test(task))return
  if(cases){
    // "为后台生成测试用例" contains 后 + 测试, not an instruction to run.
    const tail=task.slice(cases.index+cases[0].length)
    const execute=/(?:并|然后|随后|再|接着|后|直接|[，,。]).{0,10}(?:执行|启动|跑|测试|验收)|\b(?:run|execute)\b/.test(tail)
    const only=noRun||/(?:只|仅).{0,12}(?:生成|写|列|整理|设计|输出|准备|做)|\bonly\b/.test(task)
    return !only&&(execute||/生成并执行|generate and run/.test(cases[0]))?'run':'cases'
  }
  if(noRun)return
  if(/复测|重跑|重测|再(?:跑|测)一(?:下|次|遍|轮)|(?:重新|再次).{0,12}(?:测|执行|验收|跑)|\b(?:retest|re-run|rerun)\b/.test(task))return 'rerun'
  if(/(?:执行|启动|进行|发起|跑|做|开始|安排|完成|运行).{0,60}(?:测试|验收|用例|回归|e2e|自动化)/.test(task))return 'run'
  if(/(?:测|测试|验收|回归)一(?:下|遍|轮)|(?:帮我|麻烦|请|帮忙|先|给我|去)测(?:下|个)/.test(task))return 'run'
  if(/(?:测试|验收)(?:报告|结果|经验|方法|原理|记录|工程师|方案|范围|环境|失败|通过|历史|状态|能力|进度|工具|计划)|用例(?:报告|结果|数量|详情|状态)/.test(task))return
  if(/(?:^|[，,。 ])(?:请|麻烦|帮我|帮忙|给我|请你|帮我把|请帮我|去|开始|直接){0,3}(?:测试(?!用例)|验收|测下)/.test(task))return 'run'
  if(/(?:浏览器|接口|自动化|页面|功能|完整|回归|冒烟|端到端|全面|api|e2e)(?:测试|验收)(?:吧|一下)?[。!！ ]*$/.test(task))return 'run'
  if(/\b(?:(?:run|execute|start)\b.{0,40}\b(?:tests?|qa|acceptance)|test (?:the |this ))\b/.test(task))return 'run'
}

const receipts=new WeakMap()
// Only DSH's user command path supplies an invocation. In particular a
// synthetic tester instruction posted by launchAction cannot enter this path.
export function requestAcceptance(room,route,actor,text,p,invocation,intent){
  need(!invocation.attachments.length,'请先发送验收需求，再在确认窗口上传资料。附件尚未提交。')
  need(text.length<=1200,'验收需求最多 1200 字，请将详细要求作为文档在确认窗口上传。')
  need(room.browser,'测试与验收组件尚未就绪，请检查启动状态')
  const commandId=field(invocation.commandId,180)
  const requestId=field(p.requestId??commandId,180)
  const {session,bindingId,team}=route
  const check=()=>{
    invocation.signal?.throwIfAborted()
    const current=room.group.current(session,bindingId)
    const member=room.db.snapshot(team).agents.find(a=>a.id===actor.id)
    need(current.team===team&&current.bindingRevision===route.bindingRevision&&member?.enabled&&
      member.acceptance&&member.policy!=='none'&&member.revision===actor.revision&&member.name===actor.name,
      '测试成员、授权或工作区绑定已变化，请重新点名')
    return current
  }
  const r=check(),anchor='c:'+commandId
  // A disconnected UI retries the same request with a new host command id.
  // Reuse the first result without opening a second form or storing the text.
  // Match the entire addressed payload, never the classifier's cleaned text.
  // The local owner's live submit callback still has to redeem the receipt.
  const quick=invocation.userCommand===true&&route.kind==='team'&&!!p.requestId&&!p.approval&&!p.quote&&!p.image&&!p.file&&
    intent==='rerun'&&text==='按上次已批准的用例复测'
  const key=JSON.stringify([session,requestId]),digest=fingerprint([team,bindingId,actor.id,text,quick])
  if(!receipts.has(room))receipts.set(room,new Map())
  const cache=receipts.get(room),old=cache.get(key)
  if(old){
    need(old.digest===digest,'相同的发送编号对应不同内容，请重新点名')
    return old.promise
  }
  const promise=launchAction(room.browser,r,{op:'launch'},{id:actor.id,anchor,check,quick,
    mention:{requestId,requirement:text,intent}}).then(result=>{
    need(result?.action==='choose'&&result.id,'验收资料窗口未能打开，请检查测试与验收设置。')
    return {team,target:actor.id,name:actor.name,qaAnchor:anchor,qaId:result.id,qaIntent:intent,requestId,
      ...result.qaQuick&&{qaQuick:result.qaQuick}}
  }).catch(error=>{
    cache.delete(key)
    throw error
  })
  if(cache.size>=256)cache.delete(cache.keys().next().value)
  cache.set(key,{digest,promise})
  return promise
}
