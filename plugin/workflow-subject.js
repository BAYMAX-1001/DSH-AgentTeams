// Only a complete status question is read-only. Do not swallow a second
// clause that contains a real amendment or an instruction to delegate.
const statusTail=/(?:进度|进展|进展得|进行得|修得|做得|处理得|现在的?情况|目前的?情况|当前状态)(?:到哪(?:一步|个阶段|里|儿)?|如何|怎么样|怎样|多少|是什么|百分之几|正常|有更新)?$|(?:修复?|改|做|查|执行|处理|开发|测试|进行|推进|进展|完成|跑)到哪(?:一步|个阶段|里|儿)?$|(?:还(?:有|剩|要|需|得)多久|什么时候(?:能|可以)?(?:完成|交付|做好|修好)|卡在哪(?:一步|里|儿)?|完成了多少)$|^(?:what(?:'s| is) (?:the )?(?:current )?)?(?:progress|status)(?: update)?$/iu
export function progressQuestion(text){
  const body=text.trim().replace(/[。！!？?]+$/u,'').trim()
  if(!body||body.length>160||/[，,。；;！!？?\n]|(?:进度条|什么是|的区别|是什么意|怎么(?:改|写|做|查|加|设计)|如何(?:改|写|做|查|加|设计)|改成|改为|新增|删除|去掉|增加|追加|修改为|暂停|停止|取消|派给|委派|@)/u.test(body))return false
  return statusTail.test(body.replace(/(?:了|呢|吗|么|吧)+$/u,''))||
    /(?:修复?|改|做|执行|处理|开发|测试|查)(?:完|好|完毕)(?:了没|没有|了?[吗么])$/u.test(body)
}

// Generic explanatory questions are independent of the data being produced.
// A shared word like "导出" does not make them a change to the live export.
export function explanatoryQuestion(text){
  return !/[，,。；;！!\n].+\S|^(?:让|请让|委派|安排|@)/u.test(text)&&
    /(?:有什么区别|有何区别|区别是什么|有什么不同|哪个更好|各有什么优缺点|是什么意思|是怎么回事|是什么原理|^什么是|^解释一下|\bwhat(?:'s| is) the difference\b)/iu.test(text)
}

// Exact names may narrow a route. Substrings, recency and a shared step
// title must never pick a winner. Preserve suffix offsets for excerpts().
export function addressedPlan(text){
  const match=/^(?:关于|针对)?(?:计划|任务)\s*(?:「([^」\n]+)」|“([^”\n]+)”|#([0-9a-f-]{36}))\s*[：:，,]\s*(\S[\s\S]*)$/u.exec(text)
  if(match)return {name:match[1]||match[2],id:match[3],text:match[4]}
}

// Match the object being changed, never the proposed replacement. A new
// value can name an item in a completely different project.
const prefix=/^(?:第[一二三四五六七八九十\d]+[条项][：:]\s*|另外|同时|并且|顺便|请你?|帮我|麻烦你?|先|现在|再|把|将|之前的|原来的|原有的|现有的|当前的|本次|这次|这一?步|本步骤?|(?:这个|该|当前)(?:步骤|阶段)|本阶段)+/u
const column=/(?:的?(?:这一?列|这项|这个字段|字段|列名|一列)|的名字|的名称|的?表头)$/u
const clean=value=>value.trim().replace(/^[“「『‘"'`]|[”」』’"'`]$/gu,'').trim()
const name=value=>clean(value.trim().replace(prefix,'').replace(column,''))
// Qualifiers are deliberately anchored. An unrelated project's name cannot
// be discarded just because it ends in the name of a known field.
const label=/^(?:字段(?:名称|名)?|列名|表头)(?:调整|修改|变更|改名)(?:一下)?[：:]\s*/u
const added=/^(?:另加|增加|添加|新增|加上|加|补上|多加)(?:一(?:个)?|个)?(?:列|字段)[：:]?\s*(.{1,60})$/u
const rename=/^(.{1,80}?)(?:(?:替换|更换|换|改名|重命名|更名|改)(?:为|成)|改叫|统一(?:改)?叫)(.+)$/u
const hide=/(?:隐藏(?:掉|起来)?|不再显示|不要显示)(?:吧)?$/u
const remove=/(?:去掉|移除|删掉|删了|删去|删除|拿掉|去除|不要了|不用了|不需要了)(?:吧)?$/u
const otherEdit=/^(?:修改|调整|更新|改一下|改掉|删除|去掉|删掉|移除|拿掉|去除|(?:不要|不再|别)(?:导出|显示|展示|列出|包含|保留)|隐藏掉?)(?:一下)?/u
// A constraint edits the scope or representation of an existing output.
// Match its subject before the verb. Identifiers after it are new values.
const constraint=/^(.*?)(?:需要|应该|必须|务必|要|须)?(?:挪到|放在|放到|移到|排在|调整到|改用|增加限制|脱敏|去重|去掉重复行|分批|保留前导零|以.{1,16}格式(?:导出|输出|显示)|(?:只能|仅可|只要|仅限|只)(?:导出|输出|保留|显示))/u
const constraintSubject=raw=>constraint.exec(raw.trim().replace(prefix,''))?.[1]?.replace(/(?:还|也|同时)$/u,'')
export const constrainsOutput=raw=>constraintSubject(raw)!==undefined

// Derive values from the still-visible excerpt instead of
// saving a second copy of a field name or changing an old sign-off digest.
export function fieldEdit(raw){
  const body=raw.trim().replace(/[。！!]$/u,'').replace(prefix,'')
  const target=body.replace(label,'')
  const match=rename.exec(target)||(target!==body&&/^(.{1,80}?)(?:→|->)(.+)$/u.exec(target))
  if(match)return {before:name(match[1]),after:clean(match[2])}
  const extra=added.exec(body)
  if(extra)return {before:'新增列',after:clean(extra[1])}
  if(hide.test(body))return {before:name(body.replace(hide,'')),after:'隐藏'}
  if(remove.test(body))return {before:name(body.replace(remove,'')),after:'移除'}
  if(/^(?:隐藏|不再显示|不要显示)/u.test(body))return {before:name(body.replace(otherEdit,'')),after:'隐藏'}
  if(/^(?:删除|去掉|删掉|移除|拿掉|去除|不要导出)/u.test(body))return {before:name(body.replace(otherEdit,'')),after:'移除'}
}

export function stepSubject(w,id,evidence){
  const tasks=w.tasks.filter(t=>(t.phase||t.stageId||t.id)===id)
  const titles=tasks.flatMap(t=>[t.phaseTitle,t.task,t.task.replace(/^(?:核对|检查|确认)/u,'')])
    .filter(t=>t&&t.length>=3)
  const local=[...titles,...tasks.flatMap(t=>[t.duty,...(t.acceptance||[])])].filter(Boolean).join('\n')
  const context=[w.goal,local].filter(Boolean).join('\n')
  const table=/(?:导出|表格|清单|字段|列名|报表)/u.test(context)
  let delivered
  const known=value=>value.length>=2&&value.length<=80&&(context.includes(value)||(delivered??=evidence()).includes(value))
  return {
    known,table,localTable:/(?:导出|表格|清单|字段|列名|报表)/u.test(local),
    // A generic step title may have a concrete table only in the current
    // member's delivery. It can warrant a choice, never an automatic edit.
    tableEvidence:()=>table||/字段|列名|表头|导出.{0,24}(?:号|金额|日期|数量|名称|地址)/u.test(delivered??=evidence()),
    named:part=>titles.some(title=>part.includes(title)),
    owns(raw,fromFile){
      if(fromFile)return true
      const edit=fieldEdit(raw)
      if(edit){
        if(added.test(raw.trim().replace(prefix,'')))return table
        if(known(edit.before))return true
        const bare=edit.before.replace(/^导出的/u,'')
        return table&&bare!==edit.before&&known(bare)
      }
      const body=raw.trim().replace(prefix,'')
      const scope=constraintSubject(raw)
      if(scope!=null){
        if(!scope)return table
        const object=name(scope.replace(/^按/u,'').split(/(?:里|中|内)的?/u,1)[0])
        if(known(object)||table&&/^(?:导出文件|导出结果|导出|结果文件)$/u.test(object))return true
      }
      if(otherEdit.test(body)&&known(name(body.replace(otherEdit,''))))return true
      // Additions need not already exist in the delivery. Keep explicit
      // continuations and additions to the kind of output under review.
      if(/^(?:补充(?:核对|检查|复核|说明|字段|要求|测试|交付)|验收新增条件|需求改|改需求)/u.test(body))return true
      if(table){
        if(/^(?:改为|改成|改用)\s*(?:csv|xlsx?|pdf|json|表格)/iu.test(body))return true
        if(/^(?:增加|添加|新增|加|补上|多加).{0,32}(?:列|字段)(?:吧)?$/u.test(body))return true
        if(/^(?:还要|只|也|一并|同时)(?:导出|显示|包含|保留)|^.{1,24}(?:也|一并|同时)(?:带出来|带上|导出|显示|展示|列出|包含)$/u.test(body))return true
        if(/^(?:改掉|调整|更新|修改)(?:一下)?导出(?:格式|范围|字段|内容)/u.test(body))return true
      }
      return false
    }
  }
}
