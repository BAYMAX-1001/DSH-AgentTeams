import {taskOperations} from './operation-scope.js'

// A report is scoped to one public reply. Reject examples, duplicate claims,
// placeholder proofs and evidence which contradicts a positive verdict.
const empty=/^(?:无|略|未知|无依据|没有|暂无|未验证|待核实|待确认|无证据|通过|已完成|完成|正常|成功|是|ok|n\/a|[-—…]+)[。.]?$/iu
const unknown=/(?:未|没有|尚未|无法|未能|不能)(?:能|做|做过|进行|进行过|执行|执行过|实际|任何|完成|提供|充分|得到|全部)*(?:验证|核实|确认|核对|测试|复现|检查|自测|回归|证据|依据)|(?:暂无|缺乏|缺少|不足以)(?:足够|具体)?(?:依据|证据|样本|数据|测试|验证)|待(?:验证|测试|核实)|未测|未跑|not\s+(?:tested|verified|checked)|unverified/iu
const negative=/未通过|不通过|不符合|不满足|仍(?:然)?(?:有|缺少|可见|可以看到|能看到)|测试失败|实际(?:为|变成).{0,30}(?:不符|错误)|\bfailed\b/iu
export function evidenceState(proof){
  return !proof||empty.test(proof)||unknown.test(proof)?'未验证':negative.test(proof)?'需核对':'通过'
}

export function clauseVerdicts(text){
  const rows=new Map()
  let fence=''
  for(const line of text.split(/\r?\n/)){
    const marker=/^\s*(\x60{3,}|~{3,})/.exec(line)?.[1]
    if(marker){
      if(!fence)fence=marker
      else if(marker.startsWith(fence)&&line.trim()===marker)fence=''
      continue
    }
    if(fence)continue
    const match=/^ {0,3}(?:[-*] )?变更\s*#(\d+\.\d+)\s*[|｜]\s*(通过|未通过|未验证)\s*[|｜]\s*(.*?)\s*$/u.exec(line)
    if(!match)continue
    const [,id,status,proof]=match
    const state=status==='通过'?evidenceState(proof):status
    rows.set(id,rows.has(id)?{state:'需核对',proof:'同一项有多条回报'}:{state,proof:proof.slice(0,600)||'缺少具体依据'})
  }
  return rows
}

export const phase=node=>node.phase||node.stageId||node.id
export const optional=text=>/^(?:同时|另外|其中|还)?\s*[【（(]?(?:可选|选做|非必需|非必须|optional\b)|(?:可选项|非必需项|非必须项|有余力再|有时间再|可以不做|不作为验收条件|[【（(]可选[】）)])/iu.test(text)
export function ancestors(w,node){
  const ids=new Set(node.after)
  for(const id of ids)for(const parent of w.tasks.find(t=>t.id===id)?.after||[])ids.add(parent)
  return ids
}

// A verification or repair may inspect incomplete output. Neither a kind
// label nor a "check first" prefix can exempt a subsequent use or release.
export function purpose(node){
  const task=[node.duty,node.task].filter(Boolean).join(' ')
  if(taskOperations(node).length||/交付给|发送给|计算|汇总金额|生成(?:月报|报表)|对账|导入|入库|(?:据此|根据|使用|利用|基于).{0,30}(?:生成|制作|统计|结算|编制|输出)|\b(?:consume|calculate|deploy|publish|release)\b/iu.test(task))return 'consume'
  if(node.kind==='fix'||/补(?:齐|充)(?:缺失|缺少|遗漏|依据|证据|验证|测试)|补证|补测|修复|修正|返工|补救|\b(?:fix|repair)\b/iu.test(task))return 'fix'
  if(node.kind==='develop'||/开发|实现|编写代码|\b(?:develop|implement)\b/iu.test(task))return 'develop'
  if(['review','verify'].includes(node.kind)||/验证|核验|核对|核查|检查|测试|自测|复验|复核|回归|评审|审查|排查|核实|比对|\b(?:review|verify|test|check)\b/iu.test(task))return 'verify'
  return 'consume'
}
export function canResolve(node,source){
  const role=purpose(node)
  return role==='verify'||role==='fix'||role==='develop'&&purpose(source)==='verify'&&!source.after.length
}
