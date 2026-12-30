import {WorkflowStage,affectedPhases,changeLimit,changeTextLimit} from './workflow-stage.js'
import {bindStepText,stepSource,stepClauses,excerpts} from './workflow-text.js'
import {startsPlan} from './workflow-policy.js'
import {addressedPlan,fieldEdit,stepSubject,constrainsOutput,explanatoryQuestion,progressQuestion} from './workflow-subject.js'
import {taskSnapshot} from './task-snapshot.js'
import {instruction} from './delegation-scope.js'
import {operationClause} from './operation-scope.js'
import {WorkflowRequirements} from './workflow-requirements.js'
import {currentItems,itemTargets,requirementAction,numberedWithdrawal} from './workflow-current.js'
import {userInput,textOf,requestOf} from './group-followups.js'
import {createHash} from 'node:crypto'
import {field,need,Notice} from './store.js'

const phase=t=>t.phase||t.stageId||t.id
const stages=w=>[...new Set(w.tasks.map(phase))]
const title=t=>t.phaseTitle||t.task
const latest=session=>session?.snapshotEvents?.().findLast(e=>e.type==='user/message'&&e.data?.source?.kind==='user'&&e.data.id)
// Only a complete imperative can advance. The optional acknowledgement is
// never a sign-off, a resume, or permission to skip an approval.
const acknowledged=/^(?:这个(?:步骤|阶段)?|这一?步|本步|本阶段|当前(?:步骤|阶段)|我)?(?:已经?(?:确认|验收)(?:通过)?|(?:确认|验收)通过)了?$/u
function command(text){
  const parts=text.trim().replace(/[。！!]$/u,'').split(/[，,。；;！!]\s*/u)
  const ack=acknowledged.test(parts[0])||/^刚(?:刚)?(?:确认|验收)完(?:字段|表头|需求|交付物?)了?$/u.test(parts[0])
  if(parts.length===1&&ack)return {review:true}
  if(parts.length>2||parts.length===2&&!ack&&parts[0]!=='请继续')return
  if(/^(?:可以(?:开发|测试|修复)了|(?:请|继续)?(?:下一步|下一阶段)吧?|(?:请)?(?:开始|进入|执行)(?:下一步|下一阶段|开发|测试|修复)吧)$/u.test(parts.at(-1)))return {review:true}
  // Keep an explicit action after “下一步” so “下一步开发” cannot
  // accidentally start testing when development is no longer available.
  const verb=parts.at(-1).replace(/^现在请/u,'请现在').replace(/^(请)?(现在)?直接(?=开始|进入|执行)/u,'$1$2')
    .replace(/^(请)?(现在)?(开始|进入|执行)下一步(?=开发|修复|测试|验收|归档)/u,'$1$2$3')
  const match=/^(?:请)?(?:现在)?(可以)?(?:开始|进入|执行|进行|推进到|转入)(?:(下一步|下(?:一?个|一)阶段|需求确认|开发|修复|测试|验收|归档)|步骤\s*([A-Za-z0-9_-]{1,32}))(了)?$/u.exec(verb)
  if(!match)return
  // A statement of possibility or completion alone needs a deliberate click.
  if(match[1]&&!ack||match[4]&&!match[1])return {review:true}
  return {to:match[2]?.startsWith('下')?'下一步':match[2]||match[3],byId:!!match[3]}
}
const kinds={开发:'develop',修复:'fix',测试:'verify',验收:'review'}
const stale='当前步骤或交付已经变化，请刷新后核对。'
const unresolved='本步还有未确认的变更，请先选择新要求或沿用已验收版本。'
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const scope=w=>[w.session,w.binding,w.team]
const done=t=>t.status==='done'&&!t.reason&&(!t.quality||t.quality.status==='passed'||t.supersededBy)
const stampOf=m=>[m.key,m.version,m.text,m.deleted,(m.media||[]).map(f=>[f.name,f.digest,f.bytes])]

const independent=/^【追加 #|^(?:另一个问题|另外(?:一(?:个|件))?问题|新问题|新任务|换个话题|题外话|另问|另有一事|顺便问|另(?:外)?问|(?:我)?想问.*另外一件事)/u
const excluded=/(?:与|跟|和).{1,40}(?:无关|没(?:有)?关系|不相关|不相干)|(?:不要|不用|别|不)(?:算在|计入|归入|纳入|并入|属于)(?:这一步|本步|当前|这个|原)/u
const stepRef=/(?:这一步|这步|本步|当前步骤|这个步骤|该步骤|当前阶段|本阶段|这个阶段|该阶段|当前计划|这个计划)/u
const proposalGuide='当前计划保持原范围。只回答可行性，用户可点「纳入本步」登记变更。本轮不派单或推进。'
const discussionGuide='本轮仅解释当前步骤。不修改计划、交付或验收条件，不派单或推进。'
const progressGuide='本轮只读任务进度，仅依据已有回执回答，不派单或推进。'
// The hint and the tool guard must see the same plans, including a draft
// whose owner has not approved any work yet.
const progressFrom=` FROM group_workflows w LEFT JOIN group_workflow_focus f
  ON f.workflow=w.id AND f.session=w.session AND f.binding=w.binding AND f.team=w.team
  WHERE w.session=? AND w.binding=? AND w.team=? AND
  (w.state IN ('active','draft') OR w.state='done' AND f.workflow IS NOT NULL AND coalesce(f.notice,'')!='已归档')`
const ambiguousGuide='还有其他计划正在进行，请在对应计划中选择下一步。'
const missingGuide='未找到正在跟进的对应计划。请核对计划名称或编号，未执行任何变更。'
const matches=(w,target)=>!target||(target.id?w.id===target.id:w.goal===target.name)
const query=/(?:[?？]|吗|么$|呢$|几号|几点|几天|几个|多久|几时|何时|何处|何种|哪|请问|想问|问一?下|为什么|为何|如何|怎么|怎样|什么|多少|有没有|是否|行不行|好不好|看起来|解释|说明一下)/u
const possibility=/(?:能否|能不能|可否|可不可以|可以|(?<![不功性只])能(?=换|把|再|加|也|增加|导出|支持|将|改|处理|显示|提供|带|在|补|删|给|看)|要不要|建议|考虑|如果|假如|希望|可行|支持.*[?？吗])/u
const change=/(?:改为|修改|改成|改动|调整|改一下|添加|改下|改掉|更新|补充|必须|务必|新增|增加|删除|删掉|删去|去掉|拿掉|移除|去除|只要|改需求|需求改|(?:替|更)?换(?:成|为)|替换|改名为|重命名为|改用|补上|加上|改[下成到为]|再[加做写补]|加一|多加|还要(?:导出|显示|保留|包含|加|补)|只(?:导出|显示|保留|包含|要|允许|核对)|\b(?:add|update|change|delete)\b)/iu
const includeField=/(?:也|一并|同时|还要)(?:带出来|带上|导出|显示|展示|列出|包含)/u
const reviseFromFile=/(?:按(?:照)?|根据|照着|参照).{0,18}(?:图|附件|文件).{0,6}(?:改|调|重做|重画|重排)/u
const addition=/(?:包含|带上|包括|导出|输出|显示|展示|提供|生成|统计|支持|列出|保留|覆盖|加进|放进|加个|加上|加点|加.{1,18}(?:列|字段))/u
const progress=/(?:进度|进展|卡在哪|卡住|做到哪|进行到|什么时候(?:能|可以)?(?:好|结束|交付|完成|做完)|还(?:要|需|得|剩|有)多久|还剩多少|做完了|做好了|执行完|完成了|现在(?:的)?情况|目前(?:的)?情况|看起来如何|有什么(?:问题|风险)|材料发我|(?:上一轮|上次|本轮).*(?:结果|交付|文件)|(?:发我|给我)(?:看|看看|看下|看一下)(?:.*(?:材料|文件|结果|交付))?)/u
const supplemental=/^(?:请|麻烦|帮我|再|还要|继续|另外|然后|同时|顺便|也|先|现在|直接|我需要|我要求)*(?:还需要(?:再)?(?:看|查|核对|检查|确认)|补查|核对|再查|核实|检查一下|处理一下|补上|复核|修复一下|补一|只查|确认一下)/u
const control=/^(?:现在|请|麻烦|先|暂时|这一步|本步|当前计划)*(?:暂停|撤销|取消|停止|继续|恢复|别再做|先别|先不|不要|不必|等我|暂不|不用改|不改|别改|别修|别动|停一下|停下)/u
const reported=/(?:举例|示例|例如|比如|假设|原文|原话|日志|文件内容|转述|转发|引用|写着|(?:有人|用户|客户|他|她|负责人|成员|同事|对方|你)(?:说|要求|提到|写的|之前说))/u
const recalled=/(?:上次|上回|上一轮|之前|此前|先前|刚才|刚刚|前面|原来)(?:我|我们|你|你们)?(?:曾经?|有|已经|还|不是|的)?(?:说|提|讲|要求|让|约定|讨论|确认|建议)|(?:我|我们)(?:曾经?|已经)?(?:说过|提过|要求过)/u
const readOnly=/(?:[只仅]是?想?(?:问|讨论|咨询|了解)|就问|问问|(?:不(?:用|要|需要|必|是让你|是要)?|无需|别|勿)(?:再|按.{0,12}图)?(?:改|调|修|新增|增|加|删|去掉|更新|执行|动手)|先讨论|不做改动|分析一下|仅供参考|只作参考)/u
const progressOnly=/(?:汇报|说说|更新|看一下|看看|同步|告知|问问).{0,18}(?:进度|进展|情况|状态)[了呢吗么?？]*$|^(?:现在|目前|当前)?(?:改动|修改|更新|新增|删除|调整)(?:进展|进度|情况|状态|完成了|好了吗|了吗)/u
const advancing=/(?:开始|进入|执行|进行|推进到|转入)(?:下一步|下(?:一?个|一)阶段|需求确认|开发|修复|测试|验收|归档|步骤)/u
const keep=/(?:保留|保持|照旧|不变|不动|照原|维持|沿用|仍然用|继续用|别动|不要动|别改|不改|不用改|不要改|不要删|别删)/u
const deny=/(?:不是(?:说|要求|让)?|并非|没有(?:说|让|要求)?|没让|(?<![可能要])不(?:用|要|需要|必|是要|可以|应该|能|许|准|得)?|无需|别|勿|禁止)(?:你|再|去|先|继续|直接)*(?:[把将].{1,36}?)?(?:换|替换|更换|改|更名|重命名|隐藏|调|修|删|移除|去掉|拿掉|去除|添加|增加|新增|补充|更新)/u
const omitField=/(?:不(?:用|要|需要)?|别)再?(?:导出|显示|展示|列出|包含|保留|带上|带出)/u
const removeField=/(?:去掉|移除|删掉|删了|删去|删除|拿掉|去除)吧?$|(?:字段|列|这项|号|金额|日期|数量|名称|□)(?:就|先|都|也)?(?:不要了|不用了|不需要了)$/u
const uncertain=/^(?:请|麻烦|把|将|这一步|先)*(?:它|这一?列|那一?列|这项|那项|这个(?:字段)?|那个(?:字段)?|该字段|该列|此列|此字段)(?:就|也|都)?(?:不要了|不需要了|不用了|删除|删掉|去掉|拿掉|换为|换成|改为|改成)|^(?:请|先|把|将)*(?:删除|删掉|去掉|拿掉)(?:它|这[个项列]|那[个项列]|这一列|那一列|这个字段|那个字段)$/u
const past=/(?:已经|曾经|并未|尚未|没有|没改|有无|无需|不必|发生了|了没|了吗|已(?:改|更名|重命名|隐藏|删|换|替换|去掉|增加|移除|添加|更新)|改过|删过|换过)/u
const discussOnly=/(?:[只仅]是?想?(?:问|讨论|咨询|了解)|就问|问问|先讨论|先不做改动)/u
const feasibility=/^(?:可(?:以|行)吗|行吗|好吗|怎么样|能做到吗|有没有影响|会影响什么|会有影响吗|有什么影响|会怎样|行不行|好不好)[?？]?$/u
const asksImpact=part=>query.test(part)&&/(?:工作量|成本|工时|风险|耗时|需要多久)|(?:会|有|造成|带来).{0,4}(?:影响|风险|后果)|(?:影响|波及)(?:哪|什么)/u.test(part)
const explicitAddition=/^(?:请|在|给|为|对|本步骤?|这一步|当前步骤|这个步骤|这次|本次)*(?:补充|追加)(?:本次|这次|当前)?(?:要求|需求|条件)[：:]?/u
const referential=/^(?:另外|同时|并且|还有)?(?:请|先|把|将|这一步)*(?:它|这一?列|那一?列|这项|那项|这个(?:字段)?|那个(?:字段)?|该字段|该列|此列|此字段)/u
function turnIntent(text,w,focus,media,evidence,items){
  if(independent.test(text)||/^[@/#]|【追加/u.test(text))return {kind:'independent'}
  const {clauses:all,split}=stepClauses(text)
  const clauses=split<0?all:all.slice(0,split)
  const plain=clauses.map(c=>c.plain).join('，')
  if(split===0||excluded.test(plain))return {kind:'independent'}
  if(!plain)return {kind:media?'discussion':'independent'}
  if(independent.test(plain)||startsPlan(plain))return {kind:'independent'}
  const current=stepRef.test(plain)||/(?:本次|这次|上面|刚才|这份|刚刚|这里|上述|上一步|上一轮|本轮|第.{1,4}步)/u.test(plain)
  if(progressQuestion(plain))return {kind:'discussion'}
  if(!current&&!media&&explanatoryQuestion(plain))return {kind:'independent'}
  const subject=stepSubject(w,focus.phase,evidence)
  const related=current||subject.named(plain)||media
  if(discussOnly.test(clauses[0].plain))return {kind:related||query.test(plain)||progress.test(plain)?'discussion':'independent'}
  let kind=media?'discussion':'independent'
  const changed=[],proposed=[],kept=[],decisions=[]
  const choices=new Map()
  const unresolved=(i,targets)=>{
    decisions.push(i)
    proposed.push(i)
    for(const item of targets)choices.set(item.id,item.version)
  }
  const discussing=related||query.test(plain)||progress.test(plain)
  let quoted=false,aside=false,consulting=false
  for(const [i,{plain:part,raw,continuation}] of clauses.entries()){
    if(/^(?:另外|再说个|还有件事)/u.test(part))aside=true
    quoted=reported.test(part)||quoted&&continuation&&!/^(?:我的要求|我要求|我现在|实际要求)/u.test(part)
    consulting=discussOnly.test(part)||/^(?:如果|假如|假设)/u.test(part)||consulting&&continuation
    if(operationClause(part)||/^(?:其他|其它|其余|别的)(?:都|的|的都)?(?:照旧|不动|不变|保持原样)$/u.test(part))continue
    if(quoted||consulting||progressOnly.test(part)||recalled.test(part)&&!numberedWithdrawal.test(part.replace(/\s/gu,''))||media&&/^补充(?:发|一|个|张|份|下|附件|截图|图|文件)/u.test(part)){
      if(discussing||progressOnly.test(part))kind='discussion'
      continue
    }
    const next=clauses[i+1]?.continuation?clauses[i+1].plain:''
    const tentative=feasibility.test(next)
    const impactQuery=asksImpact(part)||asksImpact(next)
    const amendment=requirementAction(raw)
    const limit=amendment.kind==='limit'
    const ask=impactQuery||tentative||query.test(part)||possibility.test(part)&&
      !(limit&&amendment.role&&!/(?:能否|可否|如果|假如|是否|建议|希望|考虑|能不能|要不要)/u.test(part))
    const removal=removeField.test(part)||omitField.test(part)
    const ambiguous=uncertain.test(part.replace(/^(?:另外|同时|并且|还有)/u,''))||referential.test(part)&&constrainsOutput(part)
    const header=explicitAddition.exec(part)
    if(header?.[0]===part&&next)continue
    // Only a direct amendment can refer to earlier items. Questions,
    // quoted text, external operations and separate topics never bind.
    if(!ask&&!past.test(part)&&!(aside&&/报表|项目|页面/u.test(part))){
      const named=amendment.id||amendment.order!==undefined||amendment.pointer||amendment.rename
      const previous=changed.at(-1)===i-1||decisions.at(-1)===i-1
      if(limit&&previous&&!amendment.name&&!/(?:报表|另一个项目)/u.test(part)){
        clauses[i].attached=true
        ;(changed.at(-1)===i-1?changed:decisions).push(i)
        continue
      }
      const targets=['range','cancel','rename','limit'].includes(amendment.kind)?itemTargets(amendment,items()):[]
      if(targets.length>1||named&&!targets.length&&!amendment.pointer&&!amendment.rename&&amendment.kind!=='keep'){
        unresolved(i,targets.length?targets:items())
        continue
      }
      const field=subject.table&&amendment.kind==='add'&&
        /^(?:(?:同时|另外|再|本次|顺手|请|导出(?:中|里)?)+)?(?:加一列|新增|增加|添加|加上|带上|另加|补上)/u.test(part)&&
        /(?:列|字段|方式|渠道|编号|金额|名称|日期|号码|地址|时间|状态)/u.test(part)
      if(targets.length===1||field||subject.table&&(
        amendment.kind==='range'&&amendment.explicit||
        amendment.kind==='format'&&subject.known(amendment.name)||
        limit&&amendment.role&&amendment.name)){
        changed.push(i)
        continue
      }
      if(limit&&!amendment.name&&subject.table&&!aside){
        unresolved(i,[])
        continue
      }
    }
    const action=removal||ambiguous||change.test(part)||constrainsOutput(part)||!!header||/(?:统一(?:改)?叫|另加一?列|改叫|改名成|更名为|重命名成|隐藏)/u.test(part)||includeField.test(part)||reviseFromFile.test(part)||
      /^(?:请|再|帮我|这一步)*(?:加|补).{1,18}(?:列|字段|一份表)/u.test(part)
    // A negative edit protects its object. It must not erase an independent
    // positive instruction in a different clause, or become one by itself.
    if(readOnly.test(part)||deny.test(part)||!removal&&(control.test(part)||/(?:必须|务必)?(?:等我|我先|先让我|先由我)(?:确认|同意|点头|批准)/u.test(part))){
      if(!ask&&!aside&&(keep.test(part)||/^不要\s*(?:csv|xlsx?|excel|pdf|json)$/iu.test(part)))kept.push(i)
      if(related||query.test(part))kind='discussion'
      continue
    }
    if(action&&!ask&&!past.test(part)&&(ambiguous||removal||!/(?:^之前|不需要|不用|了$)/u.test(part))){
      const object=fieldEdit(part)?.before||part
      const explicit=stepRef.test(part)||subject.named(object)||!!header||
        i>0&&continuation&&(/^(?:这一步|本步|当前步骤|这个阶段)$/u.test(clauses[i-1].plain)||explicitAddition.test(clauses[i-1].plain))
      const continuationEdit=subject.table&&changed.length&&/^(?:同时|并且|另外)(?:加上|新增|增加|添加).{1,32}$/u.test(part)
      if(!ambiguous&&(explicit||continuationEdit||subject.owns(raw,media&&reviseFromFile.test(part))))changed.push(i)
      else if(!aside){
        proposed.push(i)
        // Only an imperative that points back to this step needs a choice.
        // An unknown named item, an impact question or a quote stays optional.
        if(ambiguous&&(explicit||/(?:列|字段)/u.test(part)&&subject.tableEvidence()))decisions.push(i)
      }
      continue
    }
    if(!ask&&!aside&&(keep.test(part)||/^(?:上一条|刚才那条)作废$/u.test(part))&&!past.test(part))kept.push(i)
    if(aside&&!stepRef.test(part)&&!subject.named(part))continue
    if(!ask&&!media&&supplemental.test(part)){
      if(related||/^(?:请|帮我|麻烦)?(?:补查|再|还需要|继续)/u.test(part)||subject.known(part.replace(supplemental,'')))kind='input'
      else proposed.push(i)
    }
    else if(ask&&!impactQuery&&(possibility.test(part)||action&&(tentative||/[?？]$/u.test(part)))&&(addition.test(part)||action)&&
      !/(?:为什么|为何|怎么|如何|(?<!能)不能|(?<!可)不可以|不支持|已经|是否已|有没有|了[吗么]|过[吗么]|还没|没有|没能|做过|之前)/u.test(part)&&
      (related||removal||/换为|换成|改成|替换/u.test(part)||/^(?:请问|我们|建议|考虑|能否|能不能|可否|可不可以|要不要|可以|是否可以|如果|假如|再加|新增|添加|增加)/u.test(part)))proposed.push(i)
    else if(progress.test(part)||related||advancing.test(part)||action&&ask||/^(?:怎么了|还有什么问题|怎么样了|什么时候完成|还要多久|做得如何|是否完成|结束了吗|完成了吗|好了没|还有多久|目前状态|现在状态|状态如何|有新消息|有结果|情况如何|只看结果)/u.test(part))kind='discussion'
  }
  if(!changed.length&&!proposed.length)return {kind:split>=0||aside&&!current?'independent':kind}
  // Keep a separate reference for each unresolved clause. A concrete edit
  // never promotes a neighbouring suggestion, question or unrelated topic.
  const selected=new Set([...kept,...(changed.length?changed:decisions.length?decisions:proposed)])
  const parts=clauses.filter((_,i)=>selected.has(i))
  return {kind:changed.length?'change':'proposal',parts,decision:decisions.length>0,choices:[...choices],
    pending:decisions.map(i=>clauses[i]),localTable:subject.localTable}
}
// Exactly one acceptance gate per workflow. Suspending collection never
// releases a gate or cancels work. The scheduler still checks each dependency.
export class WorkflowFocus{
  constructor(flow){
    this.flow=flow
    this.stage=new WorkflowStage(flow)
    this.requirements=new WorkflowRequirements(flow)
    this.db=flow.db
    this.db.db.exec(`CREATE TABLE IF NOT EXISTS group_workflow_focus(
      workflow TEXT PRIMARY KEY,session TEXT,binding TEXT,team TEXT,phase TEXT,following INTEGER,
      accepted TEXT,notice TEXT,revision INTEGER);
      CREATE INDEX IF NOT EXISTS focus_by_binding ON group_workflow_focus(session,binding,team) WHERE following=1;
      CREATE TABLE IF NOT EXISTS group_step_commands(session TEXT,binding TEXT,team TEXT,source TEXT,notice TEXT,
        PRIMARY KEY(session,binding,team,source));
      CREATE TABLE IF NOT EXISTS group_step_feedback(workflow TEXT PRIMARY KEY,source TEXT,receipt TEXT,target TEXT);
      CREATE TABLE IF NOT EXISTS group_step_returns(workflow TEXT,phase TEXT,PRIMARY KEY(workflow,phase));
      CREATE TABLE IF NOT EXISTS group_step_cursor(workflow TEXT PRIMARY KEY,source TEXT);
      CREATE TABLE IF NOT EXISTS group_step_handoffs(workflow TEXT,phase TEXT,source TEXT,stamp TEXT,refs TEXT,
        PRIMARY KEY(workflow,phase))`)
    // Keep the index name so a rollback doesn't attempt to recreate the old
    // unique constraint on a binding that now has two independent reviews.
    if(this.db.all('PRAGMA index_list(group_workflow_focus)').some(i=>i.name==='focus_by_binding'&&i.unique))
      this.db.tx(()=>this.db.db.exec('DROP INDEX focus_by_binding; CREATE INDEX focus_by_binding ON group_workflow_focus(session,binding,team) WHERE following=1'))
  }
  get(w){return this.db.get('SELECT * FROM group_workflow_focus WHERE workflow=? AND session=? AND binding=? AND team=?',w.id,...scope(w))}
  refersToStep(text){return stepRef.test(text)&&!independent.test(text)}
  intent(text,w,focus,media,events){
    let items,changes
    const current=group=>changes??=this.stage.current(w,focus.phase,group)
    return turnIntent(text,w,focus,media,()=>{
      const nodes=new Set(w.tasks.filter(t=>phase(t)===focus.phase&&!t.supersededBy).map(t=>t.id))
      const runs=this.flow.runs(w.id).filter(r=>r.current&&nodes.has(r.node)).map(r=>r.run)
      const group=this.flow.group.timeline(w.session,this.db.snapshot(w.team),events,runs)
      const replies=group.filter(m=>runs.includes(m.run)&&m.kind==='reply'&&!m.deleted&&!m.edited)
      const original=group.find(m=>m.key===w.anchor&&m.mine&&!m.deleted&&!m.edited)
      return [original?.text,...replies.map(m=>m.text),...current(group).map(c=>c.note)].join('\n')
    },()=>items??=currentItems(current()))
  }
  proposal(w,id,m,revision){
    const {text,mediaDigest}=stepSource(m)
    return digest([w.id,w.version,id,m.key,text,...revision==null?[]:[revision],...mediaDigest?[mediaDigest]:[]])
  }
  // A delayed copy of the last user event must not run against a new
  // sign-off, a resumed collection, or a phase reached via rollback.
  pin(w,session){
    const ctx=this.flow.group.ctx
    const event=latest(session||ctx.agents?.get?.(w.session)?.session||ctx.sessions?.get?.(w.session))
    if(event)this.db.sql('INSERT OR REPLACE INTO group_step_cursor VALUES(?,?)',w.id,'u:'+event.data.id)
  }
  otherTask(w,key){
    return this.flow.group.control?.work?.reserved?.(w.session,key)||this.flow.group.followups.reserved(w.session,w.binding,key)||
      this.db.get('SELECT 1 FROM group_addenda WHERE session=? AND binding=? AND source=?',w.session,w.binding,key)
  }
  following(sid){
    const r=this.flow.room.workspace.route(sid)
    if(r?.kind!=='team'||!r.active||r.pending||r.denied||r.archived)return []
    const rows=this.db.all('SELECT * FROM group_workflow_focus WHERE session=? AND binding=? AND team=? AND following=1',sid,r.bindingId,r.team)
    return rows.flatMap(focus=>{
      const w=this.flow.read(focus.workflow)
      if(!w||w.session!==sid||w.binding!==r.bindingId||w.team!==r.team||w.state==='discarded'||
        this.flow.hold(w)==='本次工作已停止'||!stages(w).includes(focus.phase))return []
      return [{w,focus}]
    })
  }
  active(sid){return this.following(sid).length>0}
  start(w,id){
    need(stages(w).includes(id)&&!this.flow.hold(w),stale)
    this.pin(w)
    this.db.sql(`INSERT INTO group_workflow_focus VALUES(?,?,?,?,?,1,NULL,'',1) ON CONFLICT(workflow)
      DO UPDATE SET phase=excluded.phase,following=1,accepted=NULL,notice='',revision=revision+1`,w.id,...scope(w),id)
  }
  initial(w){
    if(!w.tasks.length||this.get(w))return false
    const first=w.tasks.find(t=>!t.after.length)
    if(first)this.start(w,phase(first))
    return !!first
  }
  targets(w,focus){
    const completed=new Set(w.tasks.filter(done).map(t=>t.id))
    const actions=w.tasks.filter(t=>!t.run&&phase(t)!==focus.phase&&t.status!=='cancelled')
    return [...new Set(actions.map(phase))].filter(id=>actions.filter(t=>phase(t)===id).every(t=>t.after.every(dep=>
      completed.has(dep)||w.tasks.some(row=>row.id===dep&&phase(row)===id))))
  }
  // Keep this index local to one synchronous read. A reply can match via
  // both its run and a linked turn. Deduplicate by position, not by key,
  // and restore feed order so existing acceptance stamps remain valid.
  messageIndex(group){
    const originals=new Map(),inputs=new Map(),byAnchor=new Map(),replies=new Map()
    const add=(map,key,value)=>{
      if(!map.has(key))map.set(key,[])
      map.get(key).push(value)
    }
    for(let i=0;i<group.length;i++){
      const m=group[i]
      if(m.run&&m.anchor)add(byAnchor,m.anchor,m.run)
      if(m.deleted)continue
      if(m.run&&m.kind==='reply')add(replies,m.run,i)
      if(m.mine&&!m.edited){
        if(!originals.has(m.key))originals.set(m.key,m)
        inputs.set(m.key,m)
      }
    }
    let linked
    const messages=(runs,anchors)=>{
      // Most plans have no linked turns. Only those with links need an
      // index of all the native questions and answers in a long session.
      if(anchors.size&&!linked){
        linked=new Map()
        for(let i=0;i<group.length;i++){
          const m=group[i]
          if(m.deleted)continue
          add(linked,m.key,i)
          if(m.originKey)add(linked,m.originKey,i)
          if(m.replyTo)add(linked,m.replyTo,i)
        }
      }
      const selected=new Set()
      for(const key of anchors){
        for(const run of byAnchor.get(key)||[])runs.add(run)
        for(const i of linked.get(key)||[])selected.add(i)
      }
      for(const run of runs)for(const i of replies.get(run)||[])selected.add(i)
      return [...selected].sort((a,b)=>a-b).map(i=>group[i])
    }
    return {group,originals,inputs,messages}
  }
  // All document contents are projected from the current public timeline.
  // Save only the approval digest, not a copy of private text or attachments.
  snapshot(plan,focus,group,index=this.messageIndex(group)){
    const tasks=plan.tasks.filter(t=>phase(t)===focus.phase)
    const inputs=this.db.all('SELECT source FROM group_workflow_turns WHERE workflow=? AND phase=? ORDER BY rowid',plan.id,focus.phase)
    const anchors=new Set(inputs.map(t=>t.source))
    const runs=new Set(tasks.map(t=>t.run).filter(Boolean))
    const messages=index.messages(runs,anchors)
    const visible=messages.map(stampOf)
    // A clarification may itself have a running plan. Its workers are stored
    // in group_workflow_runs, not in the ordinary group_jobs collection.
    const related=inputs.length?this.db.all(`SELECT r.run,t.status FROM group_workflow_turns l
      JOIN group_workflows w ON w.session=l.session AND w.binding=l.binding AND w.team=l.team AND w.anchor=l.source
      JOIN group_workflow_runs r ON r.workflow=w.id AND r.current=1
      JOIN team_session_runs s ON s.run=r.run JOIN threads t ON t.id=s.thread AND t.run=s.run
      WHERE l.workflow=? AND l.phase=? AND w.state!='discarded' ORDER BY r.run`,plan.id,focus.phase):[]
    const inflight=related.some(r=>['running','approval','queued','recovering'].includes(r.status))||inputs.length&&
      this.db.get(`SELECT 1 FROM group_workflow_turns l JOIN group_jobs g ON g.session=l.session AND g.anchor=l.source
      JOIN team_session_runs s ON s.run=g.run JOIN threads t ON t.id=s.thread AND t.run=s.run
      WHERE l.workflow=? AND l.phase=? AND t.status IN ('running','approval','queued','recovering') LIMIT 1`,plan.id,focus.phase)
    const changes=this.stage.changes(plan,focus.phase,group)
    const changeImpact=this.stage.impact(plan,changes)
    // The complete plan version is still required on every action. Changes
    // to an independent branch or a control revision are not new evidence.
    const evidence=[focus.phase,...changes,...changeImpact.filter(t=>t.state!=='unaffected'),
      tasks.map(t=>[t.id,t.run,t.status,t.quality?.status]),visible,...related]
    const local=digest([plan.id,tasks.map(t=>[t.task,t.after,t.kind,t.member,t.acceptance,t.phaseTitle,t.duty]),...evidence])
    const legacy=focus.accepted&&focus.accepted!==local&&digest([plan.id,plan.version,...evidence])
    const stamp=legacy&&focus.accepted===legacy?legacy:local
    const blocked=inflight||!tasks.length||!tasks.every(done)||changeImpact.some(t=>t.state==='adjust'||t.staleProof)||
      plan.progress?.issues?.some(row=>tasks.some(t=>t.id===row.node)&&['未通过','未验证','需核对'].includes(row.state))
    const stage=tasks[0]&&title(tasks[0])||focus.phase
    const label=id=>({id,name:title(plan.tasks.find(t=>phase(t)===id))})
    const ids=stages(plan)
    // A sibling may have been reviewed most recently, but rollback only
    // follows a dependency of the current phase.
    const prior=this.db.all('SELECT phase FROM group_step_handoffs WHERE workflow=? ORDER BY rowid DESC',plan.id)
      .find(p=>p.phase!==focus.phase&&ids.includes(p.phase)&&affectedPhases(plan.tasks,p.phase).some(t=>t.id===focus.phase))
    const resume=this.db.get('SELECT phase FROM group_step_returns WHERE workflow=? ORDER BY rowid DESC LIMIT 1',plan.id)
    const next=(resume?[resume.phase]:this.targets(plan,focus)).filter(id=>ids.includes(id)&&id!==focus.phase).map(label)
    const previous=prior?label(prior.phase):null
    const canBack=!!previous&&!inflight&&!plan.held&&!plan.draft.length&&
      !plan.tasks.some(t=>t.run&&['running','approval','queued','recovering'].includes(t.status))
    const accepted=!blocked&&focus.accepted===stamp,ready=!blocked&&!plan.draft.length&&!plan.held
    const saved=focus.following&&focus.notice&&this.db.get('SELECT * FROM group_step_feedback WHERE workflow=?',plan.id)
    const msg=saved&&index.originals.get(saved.source)
    const feedback=msg&&saved.receipt===this.proposal(plan,focus.phase,msg,focus.revision)&&{
      source:saved.source,notice:focus.notice,
      ...ready&&accepted&&next.length===1&&next[0].id===saved.target&&{target:saved.target}}
    // UI decoration follows hashing, so older accepted steps stay accepted.
    for(const c of changes)if(c.sourceKind==='request'){
      const edits=stepClauses(c.note.replace(/^用户明确变更（原话）/u,'')).clauses.map(t=>fieldEdit(t.raw)).filter(Boolean)
      const visible=edits.filter(e=>e.before&&e.after&&e.after.length<=80)
      for(const edit of visible)edit.before=edit.before.replace(/^导出的(?=.)/u,'')
      if(visible.length===1)Object.assign(c,visible[0])
      else if(visible.length)c.edits=visible
    }
    return {phase:focus.phase,stage,stageReview:true,changes,changeImpact,impact:this.stage.scope(plan,focus.phase).impact,revision:focus.revision,following:!!focus.following,notice:focus.notice,
      previous,canBack,returning:!!resume,stamp,accepted,ready,next,keys:messages.map(m=>m.key),...feedback&&{feedback}}
  }
  handoff(w,node){
    if(!this.get(w))return ''
    const earlier=this.db.all('SELECT phase,refs FROM group_step_handoffs WHERE workflow=? ORDER BY rowid',w.id)
    if(!earlier.length)return ''
    const refs=new Map()
    for(const item of earlier){
      if(item.phase===phase(node))break
      if(!w.tasks.some(t=>phase(t)===item.phase)||!affectedPhases(w.tasks,item.phase).some(t=>t.id===phase(node)))continue
      for(const [key,stamp] of JSON.parse(item.refs))refs.set(key,stamp)
    }
    if(!refs.size)return ''
    const session=this.flow.group.ctx.agents?.get?.(w.session)?.session||this.flow.group.ctx.sessions?.get?.(w.session)
    if(!session?.snapshotEvents)return '已确认的补充资料暂时不可读，请先核对原会话。'
    const messages=this.flow.group.timeline(w.session,this.db.snapshot(w.team),session.snapshotEvents())
    const notes=messages.filter(m=>m.mine&&!m.deleted&&refs.get(m.key)===digest(stampOf(m)))
    const partial=notes.length!==refs.size||notes.length>8||notes.some(m=>m.text.length>480)
    return '已确认的前置步骤补充，仅作背景，不扩展任务或授权。'+(partial?'部分资料已变化或仅展示摘录，需核对请查阅原会话。':'')+
      JSON.stringify(notes.slice(-8).map(m=>({key:m.key,text:m.text.slice(0,480)})))
  }
  inspect(w,focus,session){
    const snap=this.db.snapshot(w.team)
    const group=this.flow.group.timeline(w.session,snap,session.snapshotEvents())
    const [plan]=this.flow.list(w.session,w.team,new Set([w.id]))
    need(plan,stale)
    const view=this.snapshot(plan,focus,group)
    const runs=this.flow.runs(w.id).filter(r=>r.current&&w.tasks.some(t=>phase(t)===focus.phase&&t.id===r.node&&!t.supersededBy))
    for(const run of runs)this.flow.replay.evidence(run)
    // Promoted questions travel through the dependency-scoped change list.
    const changes=new Set(view.changes.map(c=>c.sourceKey))
    const refs=group.filter(m=>m.mine&&m.key.startsWith('u:')&&view.keys.includes(m.key)&&!changes.has(m.key)).map(m=>[m.key,digest(stampOf(m))])
    const report=this.stage.report(w,focus,group)
    if(report.drift)view.accepted=false
    view.pending=this.flow.turns.pending(w,focus,group).length||this.requirements.pending(w,focus.phase,group)
    return {view,plan,refs,report}
  }
  // Both the main chat and the panel pass the same gate inside the caller's
  // transaction. Re-entering a finished phase never replays its side effects.
  advance(w,focus,view,refs,id,source){
    need(!view.pending,unresolved)
    need(view.ready&&view.accepted,'请先核对并确认当前步骤的最新交付。')
    const snap=this.flow.verify(w)
    if(id==null){
      need(!view.next.length&&!view.returning&&!this.requirements.pending(w)&&
        (w.state==='done'||this.flow.complete(w)),'还有步骤未完成，暂不能归档。')
      this.db.sql("UPDATE group_workflow_focus SET following=0,notice='已归档',revision=revision+1 WHERE workflow=?",w.id)
    }else{
      need(view.next.some(n=>n.id===id),'目标步骤暂不能推进，请核对依赖和当前进度。')
      const rows=this.flow.runs(w.id)
      const claimed=new Set(rows.filter(r=>r.current).map(r=>r.node))
      const excluded=this.flow.excluded(w,rows.filter(r=>r.current))
      for(const node of w.tasks.filter(t=>phase(t)===id&&!claimed.has(t.id)&&!excluded.has(t.id))){
        need(snap.agents.some(a=>(!node.replay||node.replay.member===a.id)&&this.flow.canRunAs(snap,a,node)),
          '目标步骤的成员或权限已变化，请重新核对。')
        if(node.after.every(parent=>claimed.has(parent))){
          this.flow.results(w,node,rows,false)
          this.flow.materials.check(w,node,rows)
        }
      }
      this.start(w,id)
      this.db.sql('DELETE FROM group_step_returns WHERE workflow=? AND phase=?',w.id,id)
    }
    this.db.sql('INSERT OR REPLACE INTO group_step_handoffs VALUES(?,?,?,?,?)',w.id,focus.phase,source,view.stamp,JSON.stringify(refs))
  }
  act(w,p,session){
    const focus=this.get(w)
    need(p.confirmed===true&&(focus?.revision||0)===p.revision,stale)
    need(p.afterAccept===undefined||p.op==='acceptStep'&&['advance','finish'].includes(p.afterAccept),stale)
    need(focus?.notice!=='已归档','计划已归档，请查看历史轮次。')
    if(['stageReport','stageChange','stageCheck','includeStepQuestion'].includes(p.op)){
      need(focus&&focus.phase===p.phase,stale)
      const [plan]=this.flow.list(w.session,w.team,new Set([w.id]))
      const group=this.flow.group.timeline(w.session,this.db.snapshot(w.team),session.snapshotEvents())
      const view=this.snapshot(plan,focus,group)
      need(view.stamp===p.stamp,stale)
      if(p.op==='stageReport')return this.stage.report(w,focus,group)
      if(p.op==='includeStepQuestion'){
        const source=field(p.source,180)
        const msg=group.find(m=>m.key===source&&m.mine&&!m.deleted&&!m.edited)
        const q=this.db.get('SELECT q.proposal,q.needsReview FROM group_step_questions q LEFT JOIN group_workflow_turns l USING(session,binding,team,source) '+
          'WHERE q.session=? AND q.binding=? AND q.team=? AND q.source=? AND q.workflow=? AND q.phase=? AND l.source IS NULL',
          ...scope(w),source,w.id,focus.phase)
        need(msg&&q?.proposal===this.proposal(w,focus.phase,msg,focus.revision)&&this.flow.turns.actionable(w,source)&&
          focus.following&&this.flow.hold(w)!=='本次工作已停止',stale)
        // The click promotes the original question. Client-supplied details
        // and the leader's answer are never treated as user requirements.
        const {text,request,mediaDigest}=stepSource(msg)
        const target=addressedPlan(request??text)
        need(matches(w,target),stale)
        const body=target?.text??request??text
        const intent=this.intent(body,w,focus,!!mediaDigest,session.snapshotEvents())
        const selection=intent.kind==='proposal'&&excerpts(text,intent.parts,body)
        need(selection,stale)
        if(p.decision!=null){
          need(q.needsReview&&intent.decision&&!plan.held&&!plan.draft.length&&['keep','new'].includes(p.decision),stale)
          if(p.decision==='keep'){
            this.db.sql('UPDATE group_step_questions SET needsReview=0,proposal=NULL WHERE workflow=? AND phase=? AND source=?',w.id,focus.phase,source)
            this.db.sql("UPDATE group_workflow_focus SET notice='' WHERE workflow=? AND notice=?",w.id,unresolved)
            return {id:w.id,version:w.version}
          }
        }
        // A sibling pending choice must not disappear when adopting one
        // increments the revision. Rebind only the still-exact messages here.
        const siblings=this.flow.turns.pending(w,focus,group).filter(m=>m.key!==source)
        this.stage.record(w,focus,selection,plan,source)
        for(const other of siblings)this.db.sql('UPDATE group_step_questions SET proposal=? WHERE workflow=? AND phase=? AND source=?',
          this.proposal(w,focus.phase,other,this.get(w).revision),w.id,focus.phase,other.key)
        // Keep the original receipt until unlink so a later edit or manual
        // relink cannot grant this change to a different message or step.
        this.db.sql('INSERT INTO group_workflow_turns SELECT session,binding,team,source,workflow,phase,executionRound,position,proposal '+
          'FROM group_step_questions WHERE session=? AND binding=? AND team=? AND source=?',...scope(w),source)
      }else if(p.op==='stageCheck'){
        need(!plan.held&&!plan.draft.length,stale)
        this.stage.decide(w,focus,p,view)
      }else this.stage.record(w,focus,p,plan)
    }else if(p.op==='followStep'){
      const id=field(p.phase,32)
      need(!focus||focus.phase===id,'请先确认当前步骤交付，再推进到其他步骤。')
      const [plan]=this.flow.list(w.session,w.team,new Set([w.id]))
      need(plan&&plan.tasks.some(t=>phase(t)===id)&&(focus||plan.tasks.some(t=>t.run&&phase(t)===id)||
        this.targets(plan,{phase:null}).includes(id)),stale)
      if(focus){
        need(!focus.following,stale)
        this.db.sql("UPDATE group_workflow_focus SET following=1,revision=revision+1 WHERE workflow=?",w.id)
      }
      else this.start(w,id)
    }else{
      need(focus?.phase===p.phase,stale)
      if(p.op==='pauseStep')this.db.sql("UPDATE group_workflow_focus SET following=0,revision=revision+1,notice='' WHERE workflow=?",w.id)
      else{
        need(focus.following,stale)
        const {view,refs,report,plan:viewPlan}=this.inspect(w,focus,session)
        need(view.stamp===p.stamp,stale)
        if(p.op==='backStep'){
          need(!view.pending,unresolved)
          need(view.canBack&&view.previous.id===p.target,'请先处理进行中的任务、审批或计划调整，再回退。')
          this.db.sql('INSERT OR REPLACE INTO group_step_returns VALUES(?,?)',w.id,focus.phase)
          this.db.sql('DELETE FROM group_step_handoffs WHERE workflow=? AND phase=?',w.id,p.target)
          this.start(w,p.target)
        }else if(p.op==='advanceStep'||p.op==='finishStep'){
          if(p.op==='advanceStep'&&p.source!=null)
            need(view.feedback?.source===field(p.source,180)&&view.feedback.target===p.target,stale)
          if(report.drift){
            this.db.sql("UPDATE group_workflow_focus SET accepted=NULL,revision=revision+1,notice='阶段资料版本有变化，请重新核对资料并确认交付。' WHERE workflow=?",w.id)
            return {id:w.id,version:w.version}
          }
          this.advance(w,focus,view,refs,p.op==='finishStep'?null:field(p.target,32),'panel:'+focus.revision)
          return {id:w.id,version:w.version,state:w.state}
        }else{
          need(!view.pending,unresolved)
          need(p.op==='acceptStep'&&view.ready&&!view.accepted,stale)
          need(p.afterAccept!=='finish'||p.target==null,stale)
          need(!report.stamp&&!p.materialStamp||report.stamp===p.materialStamp,'阶段资料版本有变化，请重新核对阶段资料。')
          this.stage.sign(w,focus,viewPlan,view)
          this.flow.progress.sign(w,focus.phase)
          this.db.sql('INSERT OR REPLACE INTO group_stage_review VALUES(?,?,?)',w.id,focus.phase,report.stamp)
          this.db.sql("UPDATE group_workflow_focus SET accepted=?,revision=revision+1,notice='' WHERE workflow=?",view.stamp,w.id)
          if(p.afterAccept){
            // GroupWorkflow.act commits both records in its existing write
            // transaction. Only the normal post-commit wake may dispatch.
            const target=p.afterAccept==='advance'?field(p.target,32):null
            this.advance(w,focus,{...view,accepted:true},refs,target,'panel:'+focus.revision)
            return {id:w.id,version:w.version,state:w.state}
          }
        }
      }
    }
    this.pin(w,session)
    return {id:w.id,version:w.version}
  }
  commandNotice(sid,binding,team,key){
    return this.db.get('SELECT notice FROM group_step_commands WHERE session=? AND binding=? AND team=? AND source=?',sid,binding,team,key)?.notice
  }
  notice(sid,binding,team,key,text){
    if(this.requirements.has(sid,binding,team,key))return this.commandNotice(sid,binding,team,key)||'变更还有待确认的部分，等待用户在原消息下选择。'
    const saved=this.db.get('SELECT proposal FROM group_step_questions WHERE session=? AND binding=? AND team=? AND source=?',sid,binding,team,key)
    const claimed=this.db.get('SELECT 1 FROM group_workflow_turns WHERE session=? AND binding=? AND team=? AND source=? AND receipt IS NOT NULL',sid,binding,team,key)
    const input=text&&instruction(addressedPlan(text)?.text??text)
    // A draft only restricts progress queries. Leave unrelated questions and
    // explicit new work on the normal delegation path.
    const query=input&&(progressQuestion(input)&&!independent.test(input)?progressGuide:
      explanatoryQuestion(input)?'本轮仅回答问题，不派单或推进。':undefined)
    const guard=query&&this.db.get('SELECT 1'+progressFrom+(query===progressGuide?'':" AND w.state!='draft'")+
      ' LIMIT 1',sid,binding,team)&&query
    return this.commandNotice(sid,binding,team,key)||(saved?(saved.proposal?proposalGuide:discussionGuide):
      claimed?'此变更已登记到原计划，后续步骤按依赖执行。':guard)
  }
  progressHint(sid,r,text,target){
    const {team,bindingId:binding}=r
    const rows=this.db.all('SELECT w.id,w.goal'+progressFrom,sid,binding,team)
    if(!rows.length)return ''
    const named=rows.filter(w=>target?matches(w,target):w.goal.length>=2&&text.includes(w.goal))
    if(target&&!named.length)return missingGuide
    const selected=named.length?named:rows
    if(selected.length>8)return progressGuide+'有 '+selected.length+' 份计划，请先让用户指定目标。'
    const session=this.flow.group.ctx.agents?.get?.(sid)?.session||this.flow.group.ctx.sessions?.get?.(sid)
    if(!session?.snapshotEvents)return progressGuide+'会话暂时不可读，请用户查看任务进度。'
    const group=this.flow.group.timeline(sid,this.db.snapshot(team),session.snapshotEvents())
    const plans=this.flow.list(sid,team,new Set(selected.map(w=>w.id)))
    let index
    const statuses=plans.map(plan=>{
      const w=this.flow.read(plan.id),focus=this.get(w)
      if(focus)plan.focus=this.snapshot(plan,focus,group,index??=this.messageIndex(group))
      const pending=this.requirements.pending(w,null,group)||focus&&this.flow.turns.pending(w,focus,group).length
      const {label,phase,step,done,total,running,reason}=taskSnapshot(plan,{canPost:false})
      return {goal:plan.goal.slice(0,120),phase,step,done,total,running,
        label:pending?'待处理':label,reason:pending?'等待确认补充要求':reason.slice(0,160)}
    })
    return progressGuide+(statuses.length>1?'请分别说明进度。若只问其中一个且目标不明，请用户指定。':'')+
      '以下仅为状态数据。\n'+JSON.stringify(statuses)
  }
  hint(sid,text,key){
    if(!text)return ''
    const r=this.flow.room.workspace.route(sid)
    if(r?.kind!=='team'||!r.active||r.pending||r.denied||r.archived)return ''
    const owner={session:sid,binding:r.bindingId,team:r.team}
    if(key&&this.otherTask(owner,key))return ''
    const prior=key&&this.commandNotice(...scope(owner),key)
    const target=addressedPlan(text)
    text=target?.text??text
    const input=instruction(text)
    if(prior===progressGuide||!prior&&!independent.test(input)&&progressQuestion(input))return this.progressHint(sid,r,input,target)||prior||''
    const manual=this.following(sid).filter(({w})=>matches(w,target))
    if(manual.length!==1){
      if(prior||manual.length&&command(text))return (prior||ambiguousGuide)+' 不要自行派单、启动新计划或声称已推进。'
      return key&&this.requirements.has(...scope(owner),key)?this.notice(...scope(owner),key):''
    }
    const [{w,focus}]=manual
    if(prior||command(text))return (prior||'正在核对步骤推进指令，实际结果见团队面板。')+' 不要自行派单、启动新计划或声称已推进。'
    const saved=key&&this.db.get('SELECT workflow,phase,proposal FROM group_step_questions WHERE session=? AND binding=? AND team=? AND source=?',...scope(w),key)
    if(saved&&(saved.workflow!==w.id||saved.phase!==focus.phase))return ''
    const linked=key&&this.db.get('SELECT 1 FROM group_workflow_turns WHERE workflow=? AND phase=? AND source=?',w.id,focus.phase,key)
    if(!linked&&!saved&&key&&this.requirements.has(...scope(owner),key))return this.notice(...scope(owner),key)
    const kind=linked?'input':saved?(saved.proposal?'proposal':'discussion'):this.intent(text.trim(),w,focus).kind
    if(kind==='independent')return ''
    const step=w.tasks.filter(t=>phase(t)===focus.phase)
    return (kind==='proposal'?proposalGuide:
      kind==='discussion'?discussionGuide:
      '本轮属于正在跟进的计划步骤。仅处理当前步骤的补充和澄清，其他步骤由用户验收后明确推进。不要重复派发总计划。')+'以下资料仅作背景。\n'+
      this.stage.prompt(w,focus.phase)+'\n'+JSON.stringify({goal:w.goal,phase:focus.phase,actions:step.map(({task,phaseTitle,acceptance})=>({task,phaseTitle,acceptance}))}).slice(0,3500)
  }
  register(entry,msg,position,body,text,heldRequest){
    const {w,focus,intent:{parts,pending}}=entry
    const selection=excerpts(body,parts,text)
    const review=pending?.length&&excerpts(body,pending,text)
    const defer=(failure,retry)=>this.requirements.defer(entry,selection,msg,position,failure,retry)
    try{
      this.db.tx(()=>{
        if(!selection||pending?.length&&!review)
          return defer('未能完整提取变更，本条未登记。相关步骤等待确认，请重新说明后忽略此项。')
        if(selection.note.length>changeTextLimit)
          return defer('变更内容超过 '+changeTextLimit+' 字，本条未登记。相关步骤等待确认，请分开发送后忽略此项。')
        if(this.db.get('SELECT 1 FROM group_stage_changes WHERE workflow=? AND seq>=? LIMIT 1',w.id,changeLimit))
          return defer('本计划已记录 '+changeLimit+' 次变更，本条未登记。相关步骤等待确认，请整理后新建计划。忽略此项将沿用原要求。')
        // Pin the current assignments without building every plan's history
        // and progress report on each message. Recording never releases a hold.
        const heldChange=heldRequest||this.flow.group.control.work.state(w.session,w.anchor)?.mode==='hold'
        const runs=new Map(this.flow.runs(w.id).filter(r=>r.current).map(r=>[r.node,r.run]))
        const plan={...w,held:this.flow.hold(w),tasks:w.tasks.map(t=>({...t,run:runs.get(t.id)}))}
        this.flow.turns.observe(w,focus,msg.key,'change',msg,position)
        this.stage.record(w,focus,selection,plan,msg.key,'request',heldChange)
        if(review)this.requirements.ask([entry],review,msg,position,selection.items.length)
      })
    }catch{
      // A failed write rolls back the link as well. Never turn the failed
      // request into ordinary background text or silently run the old plan.
      const retry=!!selection&&!pending?.length
      this.db.tx(()=>defer('变更登记失败，相关步骤等待确认。'+(retry?'请重试登记，或忽略此项沿用原要求。':'请重新说明后忽略此项。'),retry))
    }
  }
  observe(session,m,controlChecked=false,notice){
    if(!userInput(m)||session.header?.origin)return
    const work=this.flow.group.control.work
    if(!controlChecked)notice=work.observe(session,m)
    if(notice&&(notice.failed||!notice.anchor||!['hold','release','scope'].includes(notice.mode)))return
    const all=this.requirements.candidates(session,this.following(session.id),notice)
    if(!all.length)return
    const source='u:'+m.id,owner=all[0].w
    const events=session.snapshotEvents(),sessions=this.flow.room.sessions
    const position=events.findLastIndex(e=>e.type==='user/message'&&e.data?.source?.kind==='user'&&e.data.id)
    const event=events[position]
    if(event?.data.id!==m.id||event.data!==m&&digest(event.data)!==digest(m)||
      position<events.findLastIndex(e=>e.type==='turn/end'||e.type==='turn/start')||
      !sessions.current(sessions.binding(session.id),session)||!this.flow.replay.unchanged(session.id,source)||
      this.db.get('SELECT 1 FROM group_step_cursor c JOIN group_workflows w ON c.workflow=w.id WHERE w.session=? AND w.binding=? AND w.team=? AND c.source=?',
        ...scope(owner),source)||this.requirements.has(...scope(owner),source))return
    const body=textOf(m),request=requestOf(m)
    const target=addressedPlan(request),text=target?.text??request
    const candidates=target?all.filter(({w})=>matches(w,target)):all
    const manual=candidates.filter(c=>!c.focus.automatic)
    const media=m.content.some(b=>b.type!=='text')
    // Only an already committed control on this exact plan can coexist
    // with a change. No clause extracted here can grant a permission.
    if(notice){
      const saved=work.event(owner.session,owner.binding,source)
      if(notice.anchor!==owner.anchor||notice.source!==source||saved?.state!=='applied'||
         saved.op!==notice.mode||saved.anchor!==owner.anchor||saved.revision!==notice.revision)return
    }else if(this.otherTask(owner,source))return
    if(!text&&!media||all.some(c=>source===c.w.anchor)||independent.test(text))return
    const heldRequest=!!notice
    const advance=manual.length&&!heldRequest&&command(text)
    const msg=bindStepText({key:source,text:body},m)
    const fields=scope(owner)
    if(this.db.get('SELECT 1 FROM group_workflow_turns WHERE session=? AND binding=? AND team=? AND source=?',...fields,source)||
      this.commandNotice(...fields,source)||this.db.get('SELECT 1 FROM group_step_questions WHERE session=? AND binding=? AND team=? AND source=?',...fields,source))return
    // An unowned question or command cannot change any individual plan's
    // notice, revision, digest or stage. Keep only the read-only guard.
    const commandOnly=advance&&manual.length>1
    const queryOnly=!notice&&(manual.length!==1||candidates.length!==1)&&progressQuestion(instruction(text))
    if(!candidates.length||commandOnly||queryOnly){
      this.db.sql('INSERT OR IGNORE INTO group_step_commands VALUES(?,?,?,?,?)',...fields,source,
        !candidates.length?missingGuide:commandOnly?ambiguousGuide:progressGuide)
      return
    }
    const entry=advance?manual[0]:this.db.tx(()=>this.requirements.route(candidates,text,media,events,msg,event.seq??position))
    if(!entry)return
    const {w,focus}=entry
    const {kind,decision}=advance?{kind:'command'}:entry.intent
    if(kind==='independent'||notice&&kind!=='change')return
    if(kind==='change')return this.register(entry,msg,event.seq??position,body,text,heldRequest)
    const ambiguous=advance&&candidates.length>1
    let wake=false
    this.db.tx(()=>{
      let id=focus.phase,notice=''
      if(advance){
        let checking=false,target
        try{
          need(!media,'本条消息带有附件，未推进步骤。请单独发送推进指令。')
          need(m.content.length===1,'请单独发送一条完整的推进指令。')
          need(!ambiguous,ambiguousGuide)
          need(!this.flow.hold(w),'计划已暂停，请先恢复计划。')
          need(!w.draft.length,'计划有待确认的草案，请先处理草案。')
          need(focus.accepted,'请先查看并确认本步骤的验收文件，再发出推进指令。')
          checking=true
          const {view,plan,refs,report}=this.inspect(w,focus,session)
          need(view.accepted,report.drift?'阶段资料版本有变化。':'步骤内容有变化。')
          checking=false
          need(!view.pending,unresolved)
          if(view.next.length===1)target=view.next[0].id
          need(!advance.review,'本步已验收，仍停在「'+view.stage+'」。')
          const {to,byId}=advance
          const candidates=view.next.filter(n=>byId?n.id===to:to==='下一步'||n.id===to||n.name.includes(to)||
            kinds[to]&&plan.tasks.some(t=>phase(t)===n.id&&t.kind===kinds[to]))
          if(!candidates.length&&to==='归档'&&w.state==='done'){
            this.advance(w,focus,view,refs,null,source)
            notice='已归档'
          }else{
            need(candidates.length,view.next.length===1?'目标与可推进步骤不符。如要进入「'+view.next[0].name+'」，请发送「进入步骤 '+view.next[0].id+'」。':
              '没有匹配的可推进步骤，请核对目标和前置依赖。')
            need(candidates.length===1,'有多个可推进步骤，请使用「进入步骤 编号」指定目标。')
            id=candidates[0].id
            this.advance(w,focus,view,refs,id,source)
            notice='已进入步骤 '+id+' · '+candidates[0].name
            wake=true
          }
        }catch(e){
          notice=e instanceof Notice?e.message:'暂时无法核对交付，请刷新后重试。'
          if(checking){
            notice+=' 原确认已失效，请核对交付文件并重新验收。'
            this.db.sql('UPDATE group_workflow_focus SET accepted=NULL,revision=revision+1 WHERE workflow=?',w.id)
          }
          this.db.sql('UPDATE group_workflow_focus SET notice=? WHERE workflow=?',notice,w.id)
          const receipt=this.proposal(w,focus.phase,bindStepText({key:source,text:body},m),this.get(w).revision)
          this.db.sql('INSERT OR REPLACE INTO group_step_feedback VALUES(?,?,?,?)',w.id,source,receipt,target||null)
        }
        this.db.sql('INSERT INTO group_step_commands VALUES(?,?,?,?,?)',...fields,source,notice)
        // A control message does not also create an empty clarification round.
        return
      }
      this.flow.turns.observe(w,focus,source,kind,msg,event.seq??position,decision)
      if(kind!=='discussion'&&kind!=='proposal')this.stage.invalidate(w)
    })
    if(wake)this.flow.wake(session.id).catch(()=>this.flow.group.ctx?.logger?.warn?.('步骤已切换，请重新检查待办'))
  }
}
