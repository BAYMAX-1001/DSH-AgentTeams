// Match the object being changed, never the proposed replacement. A new
// value can name an item in a completely different project.
const prefix=/^(?:另外|请你?|帮我|麻烦你?|先|现在|再|把|将|之前的|原来的|原有的|现有的|当前的|这一?步|本步|(?:这个|该|当前)(?:步骤|阶段)|本阶段)+/u
const column=/(?:的?(?:这一?列|这项|这个字段|字段|列名|一列)|的名字|的名称)$/u
const clean=value=>value.trim().replace(/^[“「『‘"'`]|[”」』’"'`]$/gu,'').trim()
const name=value=>clean(value.trim().replace(prefix,'').replace(column,''))
const rename=/^(.{1,80}?)(?:(?:替换|更换|换|改名|重命名|更名|改)(?:为|成)|改叫)(.+)$/u
const hide=/(?:隐藏(?:掉|起来)?|不再显示|不要显示)(?:吧)?$/u
const remove=/(?:去掉|移除|删掉|删了|删去|删除|拿掉|去除|不要了|不用了|不需要了)(?:吧)?$/u
const otherEdit=/^(?:修改|调整|更新|改一下|改掉|删除|去掉|删掉|移除|拿掉|去除|(?:不要|不再|别)(?:导出|显示|展示|列出|包含|保留)|隐藏掉?)(?:一下)?/u

// Derive values from the still-visible excerpt instead of
// saving a second copy of a field name or changing an old sign-off digest.
export function fieldEdit(raw){
  const body=raw.trim().replace(/[。！!]$/u,'').replace(prefix,'')
  const match=rename.exec(body)
  if(match)return {before:name(match[1]),after:clean(match[2])}
  if(hide.test(body))return {before:name(body.replace(hide,'')),after:'隐藏'}
  if(remove.test(body))return {before:name(body.replace(remove,'')),after:'移除'}
  if(/^(?:隐藏|不再显示|不要显示)/u.test(body))return {before:name(body.replace(otherEdit,'')),after:'隐藏'}
  if(/^(?:删除|去掉|删掉|移除|拿掉|去除|不要导出)/u.test(body))return {before:name(body.replace(otherEdit,'')),after:'移除'}
}

export function stepSubject(w,id,evidence){
  const tasks=w.tasks.filter(t=>(t.phase||t.stageId||t.id)===id)
  const titles=tasks.flatMap(t=>[t.phaseTitle,t.task,t.task.replace(/^(?:核对|检查|确认)/u,'')])
    .filter(t=>t&&t.length>=3)
  const context=[w.goal,...titles,...tasks.flatMap(t=>[t.duty,...(t.acceptance||[])])].filter(Boolean).join('\n')
  let delivered
  const known=value=>value.length>=2&&value.length<=80&&(context.includes(value)||(delivered??=evidence()).includes(value))
  return {
    known,
    named:part=>titles.some(title=>part.includes(title)),
    owns(raw,fromFile){
      if(fromFile)return true
      const edit=fieldEdit(raw)
      if(edit)return known(edit.before)
      const body=raw.trim().replace(prefix,'')
      if(otherEdit.test(body)&&known(name(body.replace(otherEdit,''))))return true
      // Additions need not already exist in the delivery. Keep explicit
      // continuations and additions to the kind of output under review.
      if(/^(?:补充(?:核对|检查|复核|说明|字段|要求|测试|交付)|需求改|改需求)/u.test(body))return true
      if(/(?:导出|表格|清单|字段|列名|报表)/u.test(context)){
        if(/^(?:改为|改成|改用)\s*(?:csv|xlsx?|pdf|json|表格)/iu.test(body))return true
        if(/^(?:增加|添加|新增|加|补上|多加).{0,32}(?:列|字段)(?:吧)?$/u.test(body))return true
        if(/^(?:还要|只|也|一并|同时)(?:导出|显示|包含|保留)|^.{1,24}(?:也|一并|同时)(?:带出来|带上|导出|显示|展示|列出|包含)$/u.test(body))return true
        if(/^(?:改掉|调整|更新|修改)(?:一下)?导出(?:格式|范围|字段|内容)/u.test(body))return true
      }
      return false
    }
  }
}
