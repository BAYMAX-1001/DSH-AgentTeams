import {fieldEdit} from './workflow-subject.js'

// The log stores item identifiers and operations, never inferred field names
// or copies of user text. Replay only after the original receipts are checked.
const header=/^(?:(?:在|对)?(?:当前步骤|本步骤?|这一步|本阶段|本次|这次)?(?:补充|追加)(?:要求|需求|条件)?[：:]\s*|在?本步骤?|同时|另外|并且|还有|顺便|请你?|麻烦|再|把|将|本次|这次|之前的|(?:刚才|刚刚)(?:说的|提的|的)?)+/u
const clean=value=>value.trim().replace(/^(?:导出的|新增的|添加的|加的)/u,'')
  .replace(/(?:的?(?:[这那]一?列|这项|这个字段|字段|列名|一列|列)|了|吧)$/u,'').replace(/^[“「『‘"'\x60]|[”」』’"'\x60]$/gu,'').trim()
const numeral='零一二三四五六七八九十'
const ordinal=/^第\s*(\d{1,8}|[一二三四五六七八九十]{1,3})\s*(?:个(?:要求|字段)?|项|条|列)/u
function order(raw){
  if(/^\d+$/u.test(raw))return Number(raw)
  if(!raw.includes('十'))return numeral.indexOf(raw)
  const [tens,ones]=raw.split('十')
  return (tens?numeral.indexOf(tens):1)*10+numeral.indexOf(ones)
}
const pointer=/^(?:它|这一?列|那一?列|这项|那项|这个(?:字段|要求)?|那个(?:字段|要求)?|该字段|该列|此列|此字段|刚才那条|上一条|上一个要求)$/u
const period=/(?:最近|近|过去)?\s*(?:\d+|[一二三四五六七八九十百两]+)\s*(?:天|日|周|个?月|年|小时)/gu
const windowPrefix=/^(?:只(?:能)?|仅(?:限|可)?)?(?:(?:订单|数据|记录|报表|文件)?(?:导出|输出|查询|统计))?(?:(?:时间|日期)?范围|时间|日期|周期)?(?:只能|仅可|只|仅|限制为|限制在)?(?:导出|输出|查询|统计)?(?:从|由|为|调整为|调整到|缩短到|改为|改成|换成|改到|改用|改回|只要|改)?$/u
// Keep the subject separate from a change verb ("渠道列改成仅财务可见").
// Explicit replacement and additive access use different operations.
const fieldAudience=/^(.{1,40}?)(?:改成|改为|调整为|变更为|设为|设置为)?((?:只有|仅限|仅|只)(?:允许|对|供|让|给)?([\p{L}\d、_-]{1,50}?)(?:可见|能看|能查看|可以查看|查看))$/u
const audience=/(只有|仅限|仅|只)(允许|对|供|让|给)?([\p{L}\d、_-]{1,50}?)(可见|能看|能查看|可以查看|查看)/u
const access=/^(?:(?:只(?:有|允许|限)?|仅(?:限|允许)?)(?:对|让|供|给)?(.{1,18}?)(?:才能|能|可以|可|允许|有权)(?:查?看|访问|见|使用)(.*)|(.{1,24}?)(?:仅|只)(?:对|允许|让|给|供)?(.{1,18}?)(?:可见|能看|可以查看))$/u
const exception=/^(?:(?:但(?:是)?|其中|除非|对|对于)?(?:.{1,24}?)(?:不(?:再|得|可|能|要)?(?:显示|展示|可见|查看|看见|导出|包含|适用|计入)|隐藏|不可见|除外|例外)(?:这(?:一?列|个字段|项)|此列|该列|它)?|(?:仅限|只限|只适用|仅适用|不适用|例外|验收(?:标准|要求|条件)[：:为]|以.{1,32}为准|别把.{0,18}零.{0,6}(?:吃掉|去掉|删掉)).*)$/u
const cancelPrefix=/^(?:撤销|撤回|取消|砍掉|去掉|删掉|删去|删除|移除|不用再?加|不要再?加|别加)(?:刚才|之前|上一条)?(?:说的|提的|的)?(.+?)了?$/u
const cancelSuffix=/^(.+?)(?:暂时|暂且|先|就)?(?:砍掉|算了|不做|不用做|不再做|不再加|不加|不用加|不需要加|不要加|不要了|不用了|撤销|撤回|取消|删除|去掉|删掉|作废)(?:了|吧)?$/u
// A withdrawal scoped to a numbered requirement must not cancel the
// whole plan. Keep this grammar identical in both command classifiers.
export const numberedWithdrawal=/^(?:请|先|把|将)?(?:(?:撤销|撤回|取消|砍掉)(?:刚才|之前)?(?:说|提)?的?(?:第(?:[一二三四五六七八九十]{1,3}|\d{1,8})[条项列]|R\d+)(?:要求|需求)?|(?:刚才|之前|刚刚)?(?:说|提)?的?(?:第(?:[一二三四五六七八九十]{1,3}|\d{1,8})[条项列个]|R\d+)(?:要求|需求)?(?:暂时|暂且|先|就)?(?:砍掉|算了|不用做|不做|不再做|撤销|撤回|取消|删掉|去掉|不加|作废))(?:了|吧)?$/iu
// Match a complete clause only. Do not consume a request to stop work,
// withdraw authorization, or pause a separate clause in the same message.
export const localUndo=/^(?:(?:不用|不要|不必|无需|不再|不)改名|(?:请|先|把|将)*(?:撤销|撤回|取消)(?:(?:刚才|刚刚|上一条|上一次|本次|这次)(?:的)?(?:修改|改动|变更|改名|重命名)|上一条|刚才那条|改名|重命名))(?:了|吧)?$/u
// A short reply is only actionable with an existing range in this phase.
// Keep months as months. There is no fixed conversion to a number of days.
const shortWindow=/^(?:(?:范围|时间范围|日期范围|导出范围)(?:缩小到|缩短到|扩大到|放宽到)|(?:还是|就)?(?:按|用|恢复到)(?:原来|之前|最初)的?|就(?:按|用|要|留)?|改回)(?:最近|近|过去)?\s*(\d+|[一二三四五六七八九十百两]+)\s*(天|日|周|个?月|年|小时)(?:来|即可|就行|就好|好了|吧)?$/u
const dayCount=/^天数(?:就)?(?:按|改成|调整为|设为)\s*(\d{1,6}|[一二三四五六七八九十百两]+)\s*天?(?:来|即可|就行|就好|吧)?$/u
const alsoVisible=/^([\p{L}\d_-]{1,18})也(?:能看|能查看|可以看|可以查看|可见)(?:这|那|该|此)(?:一?列|个字段|字段)$/u
const fieldAdd=/^(?:导出(?:里|中)?|顺手)?(?:再|也)?(?:新增|增加|添加|加上|另加|补上|加|带上|多加)(?:一(?:个)?|个)?(?:列|字段)?[：:]?\s*(.{1,60}?)$/u
const stable=/^R\d+(?:\.\d+)?$/iu
function reference(value){
  const name=clean(value)
  const count=ordinal.exec(value)||ordinal.exec(name)
  if(count)return {order:order(count[1])}
  if(stable.test(name))return {id:name.toUpperCase()}
  if(pointer.test(value)||pointer.test(name))return {pointer:true,last:/上|刚才/u.test(value)}
  return {name}
}

// Conservative recognition of amendments. Ownership, questions, topic
// boundaries, operation scopes and quotes are checked separately in focus.
export function requirementAction(raw){
  const text=raw.trim().replace(/[。！!]$/u,'')
  const body=text.replace(header,'')
  const first=body.split(/[，,。；;！!\n（(]/u,1)[0]
  const tail=body.slice(first.length)
  if(localUndo.test(first.replace(/\s/gu,'')))return {kind:'cancel',last:true,rename:/改名|重命名/u.test(first)}
  const short=shortWindow.exec(first)||dayCount.exec(first)
  const scope=first.match(/导出|输出|查询|统计/u)?.[0]
  if(short)return {kind:'range',scope,range:short[1]+(short[2]||'天'),explicit:false,tail}
  const more=alsoVisible.exec(first)
  if(more)return {kind:'limit',role:true,additional:more[1],tail}
  const ranges=[...first.matchAll(period)]
  if(ranges.length&&windowPrefix.test(first.slice(0,ranges[0].index).trim())){
    const range=ranges.at(-1)[0].trim()
    const explicit=!!scope||/(?:范围|时间|日期|周期)/u.test(first)
    if(explicit||ranges.length>1||/^(?:从|由|改为|改成|改用|改到|调整为|换成|改回)/u.test(first))
      return {kind:'range',scope,range,explicit,tail,from:ranges.length>1}
  }
  const restricted=!/^(?:只|仅|新增|增加|添加|加一列)/u.test(first)&&fieldAudience.exec(first)
  if(restricted)return {kind:'limit',name:clean(restricted[1]),role:true,audience:restricted[2],tail}
  const policy=access.exec(first)
  if(policy)return {kind:'limit',name:clean(policy[2]||policy[3]||''),role:true,audience:first.match(audience)?.[0],tail}
  if(exception.test(first)&&!/(?:列|字段)(?:隐藏|不再显示)$/u.test(first))return {kind:'limit'}
  const cancel=cancelPrefix.exec(first)||cancelSuffix.exec(first)
  if(cancel)return {kind:'cancel',...reference(cancel[1]),recent:/刚才|刚刚/u.test(text),column:/[这那]一?列/u.test(first)}
  const omit=/^(?:不要|别|不再)(?:导出|显示|列出|包含)(.+)$/u.exec(first)
  if(omit)return {kind:'omit',name:clean(omit[1])}
  const keep=/^(.+?)(?:保持|维持)?(?:不变|照旧|不动|保留)$|^保留(.+)$/u.exec(first)
  if(keep)return {kind:'keep',...reference(keep[1]||keep[2])}
  const added=fieldAdd.exec(first)
  if(added)return {kind:'add',name:clean(added[1].replace(/^(?:只(?:有)?|仅(?:对)?).{1,16}(?:能看|可见|可以查看)的/u,'')),tail}
  const referred=/^(.{1,30}?)(?:改为|改成|改叫|换成|换为|替换为|替换成)(.+)$/u.exec(first)
  if(referred&&pointer.test(referred[1]))return {kind:'rename',pointer:true,value:clean(referred[2]),tail}
  const edit=fieldEdit(first)
  if(edit&&!['隐藏','移除','新增列'].includes(edit.after))
    return {kind:'rename',...reference(edit.before),value:clean(edit.after),tail}
  const format=/^(.{1,32}?)(?:这一?列|字段)?(?:要|须|必须)?(?:保留前导零|当成字符串|以.{1,12}格式(?:导出|输出|显示))$/u.exec(first)
  if(format)return {kind:'format',name:clean(format[1]),tail}
  return {kind:'other'}
}

const norm=text=>text.replace(header,'').replace(/[\s。！!]/gu,'')
const isField=item=>['add','rename','format'].includes(item.action.kind)
const number=item=>Number(item.id.slice(1))
// Revision cursors belong only to this projection. Do not serialize deleted
// text, old revisions or undo metadata into the prompt or the public ledger.
const edits=new WeakMap()
export function currentItems(current,choices=false){
  const items=current.flatMap(c=>c.items||[]).map(item=>({...item,action:requirementAction(item.text)}))
    .sort((a,b)=>number(a)-number(b))
  const history=edits.get(current)
  if(history){
    edits.set(items,history)
    if(choices)for(const item of history)if(item.withdrawn)items.push(item)
  }
  return items
}

export function itemTargets(action,items){
  if(action.id)return items.filter(item=>item.id===action.id)
  if(action.order!==undefined){
    if(action.recent){
      const latest=Math.max(...items.map(item=>item.version))
      const recent=items.filter(item=>item.version===latest&&item.index===action.order)
      if(recent.length)return recent
    }
    // A numbered list keeps its positions even after one item is withdrawn.
    const same=items.filter(item=>item.id==='R'+action.order)
    return same.length?same:items.filter(item=>item.id.includes('.')&&item.index===action.order)
  }
  // Stable R numbers denote identity, not edit order. Let the existing
  // chooser disambiguate a last turn that amended several items.
  if(action.last){
    const history=edits.get(items)??items
    const position=item=>action.rename?item.renameAt??(item.action.kind==='rename'?item.version:0):item.edit??item.version
    const latest=history.reduce((v,item)=>Math.max(v,position(item)),0)
    return latest?history.filter(item=>position(item)===latest):[]
  }
  if(action.pointer)return items.filter(isField)
  if(action.rename)return items.filter(item=>item.action.kind==='rename')
  if(action.kind==='range'){
    const ranges=items.filter(item=>item.action.kind==='range')
    if(!action.scope)return ranges
    const exact=ranges.filter(item=>item.action.scope===action.scope)
    return exact.length?exact:ranges.filter(item=>!item.action.scope)
  }
  if(action.kind==='limit'&&!action.name)return items.filter(isField)
  if(!action.name)return []
  const matched=items.filter(({action:a})=>[a.name,a.value].includes(action.name))
  // A column shorthand must not match arbitrary words from other tasks.
  // Keep multiple suffix matches visible for disambiguation.
  if(action.kind==='cancel'&&action.column&&action.name.length>=2&&!matched.length)
    return items.filter(item=>isField(item)&&(item.action.value||item.action.name)?.endsWith(action.name))
  if(action.kind==='add')return matched.filter(item=>['add','limit'].includes(item.action.kind))
  if(action.kind==='format')return matched.filter(item=>item.action.kind==='format')
  if(action.kind==='rename')return matched.filter(item=>['add','rename','limit'].includes(item.action.kind))
  if(action.kind==='keep'&&!matched.length)return items.filter(item=>item.text.includes(action.name))
  return matched
}

function revisedText(text,action,prior){
  const old=prior?.action
  if(action.kind==='range'){
    // Never include an obsolete “from” value in the execution input.
    if(action.from||!action.explicit||!action.scope&&old?.scope)
      return (action.scope||old?.scope||'导出')+'范围为'+action.range+action.tail
  }
  if(!prior)return text
  if(action.kind==='rename'){
    const tail=(old.tail||'').replaceAll(old.name||old.value||action.value,action.value)
    if(old.kind==='add'&&old.name)return prior.text.replaceAll(old.name,()=>action.value)+action.tail
    if(old.kind==='rename')return old.name+'改叫'+action.value+tail+action.tail
    if(old.kind==='range')return '导出范围改为'+action.value+action.tail
    return (old.name||prior.text)+'改为'+action.value+action.tail
  }
  if(action.kind==='limit'){
    if(action.additional){
      // A business field's readers are a requirement, not a tool grant.
      // Preserve all unrelated constraints when widening a named audience.
      if(audience.test(prior.text))return prior.text.replace(audience,(_,prefix,prep,roles,verb)=>
        prefix+(prep||'')+roles+(roles.split('、').includes(action.additional)?'':'、'+action.additional)+verb)
    }
    if(action.audience&&audience.test(prior.text))
      return prior.text.replace(audience,()=>action.audience)+action.tail
    if(old.kind==='limit')return text
    return prior.text+'，'+text
  }
  if(action.kind==='add'&&old.kind==='limit')return text+'，'+prior.text
  if(action.kind==='add'&&old.kind==='add'&&old.tail&&!action.tail)return prior.text
  return text
}

// Bind an ordinal or pronoun once, while the effective set is known. A
// subsequent unlink or edit must never redirect it to another object.
export function bindItems(parts,current,last,selected){
  const items=currentItems(current)
  const operations=[]
  for(const text of parts){
    const action=requirementAction(text)
    const repeat=/重新(?:执行|做|跑)|再(?:执行|做|跑)一[次遍]/u.test(text)
    const same=!repeat&&items.find(item=>norm(item.text)===norm(text))
    const candidates=itemTargets(action,items)
    const matches=selected===undefined?candidates:(action.last?candidates:items).filter(item=>item.id===selected)
    const prior=same||(matches.length===1?matches[0]:null)
    const id=prior?.id||'R'+(++last)
    let op='add'
    if(same||prior&&!repeat&&(action.kind==='keep'||revisedText(text,action,prior)===prior.text))op='duplicate'
    else if(prior&&action.kind==='cancel')op='revoke'
    else if(prior&&action.kind!=='other')op=action.kind==='limit'?'extend':'replace'
    // Pin undo to a revision. If its source becomes unavailable the
    // command must never revoke another revision with the same stable id.
    const undo=op==='revoke'&&action.last&&prior.version
    operations.push(undo?{id,op:'undo',version:undo,...action.rename&&prior.renameAt&&{renameAt:prior.renameAt}}:{id,op})
    if(op==='duplicate')continue
    if(prior){
      const index=items.findIndex(item=>item.id===prior.id)
      if(index>=0)items.splice(index,1)
    }
    if(op==='revoke')continue
    const effective=revisedText(text,action,prior)
    items.push({id,text:effective,action:requirementAction(effective)})
  }
  return {operations,last}
}

// Rebase later restrictions on the pre-rename revision. These are private
// projection entries only, never rewrite the original ledger or its spans.
function withoutRename(prior,seq){
  const pending=[]
  let edit=prior
  while(edit&&edit.edit!==seq){
    pending.push(edit)
    edit=edit.previous
  }
  let base=edit?.previous
  if(!edit||!base)return base
  for(const row of pending.reverse()){
    const source=row.amendment
    const from=edit.action.name||edit.action.value
    const to=base.action.name||base.action.value
    const raw=from&&to?source.replaceAll(from,()=>to):source
    const text=revisedText(raw,requirementAction(raw),base)
    base={...row,text,amendment:raw,action:requirementAction(text),previous:base,renameAt:base.renameAt}
  }
  return base
}

// Reconstruct the execution view without changing the original note, spans,
// order or historical #seq.index used to interpret older deliveries.
export function effectiveChanges(changes,decorate=false){
  const active=new Map(),rows=[]
  for(const change of changes){
    const {operations,last,...row}=change
    if(!row.items?.length){
      rows.push(row)
      continue
    }
    const parts=[]
    for(const [i,source] of row.items.entries()){
      const index=i+1
      const operation=operations?.[i]||{id:'R'+row.seq+'.'+index,op:'add'}
      const {id}=operation,prior=active.get(id)
      let {op}=operation
      let restored
      const undo=op==='undo'
      if(undo){
        if(prior?.version!==operation.version)continue
        if(operation.renameAt&&prior.renameAt!==operation.renameAt)continue
        restored=operation.renameAt?withoutRename(prior,operation.renameAt):prior.previous
        op=restored?'replace':'revoke'
      }
      const duplicate=op==='duplicate'&&prior
      const state=duplicate?'duplicate':op==='revoke'?'revoke':'current'
      const version=duplicate?prior.version:row.seq
      const item={...source,id,index,version,state}
      if(decorate)Object.assign(source,{id,index,version,state})
      if(duplicate)continue
      if(prior&&decorate)Object.assign(prior.source,{state:op==='revoke'?'revoked':'replaced',supersededBy:row.seq})
      const action=requirementAction(source.text)
      if(op!=='revoke')item.text=restored?.text??revisedText(source.text,action,prior)
      const entry={id,item,source,version,op,text:item.text,action:item.text===source.text?action:requirementAction(item.text)}
      // Undo consumes a revision. Move the cursor back to the restored
      // edit, not to the just-undone value. The visible receipt retains
      // its own sequence so source edits cannot redirect a later undo.
      entry.previous=undo?restored?.previous:prior?.op==='revoke'?undefined:prior
      entry.edit=undo?restored?.edit:version
      entry.amendment=undo?restored?.amendment:source.text
      entry.renameAt=undo?restored?.renameAt:action.kind==='rename'?version:op==='extend'?prior?.renameAt:undefined
      active.set(id,entry)
      parts.push(entry)
    }
    rows.push({...row,parts})
  }
  const result=rows.flatMap(({parts,...row})=>{
    if(!parts)return [row]
    const latest=parts.filter(part=>active.get(part.id)===part)
    if(!latest.length)return []
    const items=latest.filter(p=>p.op!=='revoke').map(p=>p.item)
    const revoked=latest.filter(p=>p.op==='revoke').map(p=>p.id)
    const note=[...items.map(i=>i.text),revoked.length&&'撤销要求 '+revoked.join('、')].filter(Boolean).join('；')
    return [{...row,note,items,...revoked.length&&{revoked}}]
  })
  const history=[]
  for(const entry of active.values()){
    const withdrawn=entry.op==='revoke'
    if(!entry.edit||withdrawn&&!entry.previous)continue
    const source=withdrawn?entry.previous:entry
    history.push({...entry.item,text:source.text,action:source.action,withdrawn,
      edit:entry.edit,renameAt:entry.renameAt})
  }
  edits.set(result,history)
  return result
}
