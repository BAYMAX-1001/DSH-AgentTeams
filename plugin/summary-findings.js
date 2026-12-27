// Directional conclusions only. A matching noun by itself does not imply
// agreement, a diagnosis, or permission to change anything.
const topics=[
  ['分页',/分页|翻页|页码|后续页|第[一1]页|首页|游标/],
  ['缓存',/缓存|cache/i],['去重',/去重|重复过滤/],['过滤',/过滤条件|筛选条件/],
  ['权限',/权限|授权/],['网络',/网络/],['超时',/超时/],['索引',/索引/],
  ['编码',/编码/],['排序',/排序/],['并发',/并发/],['时区',/时区/],
  ['限流',/限流/],['锁',/死锁|锁竞争/],['配置',/配置/]
]
const excluded=/(?:不是(?:因为)?|并非|而非|未发现|没有|不存在|无|排除(?:了)?)$/u
const clear=/^(?:并非|不是|没有(?:问题|异常|错误|影响|导致)|并无|不存在|无(?:问题|异常|错误|关)|已(?:被)?排除|被排除|正常|没问题|未发现问题|不影响|并未导致)/u
const diagnosis=/(?:(?:根因|原因|主因|问题|故障点)(?:在于|来自|是|为|在|出在|:)?|归因于|源于|由于|因为)$/u
const assertion=/(?:确认|确定|证实|查明|查出|定位|认定|断定|确实|判断|认为|就是)(?:了)?(?:为|是|在于|在|:)?$/u
const defect=/^(?:参数|逻辑|查询|处理|机制|条件|设置|实现|功能)?(?:异常|错误|有误|写错|出错|有问题|失败|未刷新|没(?:有)?刷新|失效|过期|导致|造成|引起|引发|是(?:根因|原因|主因))/u
const pagination=/(?:只|仅)(?:查询|读取|获取|读|查|取|加载|返回|导出|显示|处理|拉取)?[了到]{0,2}(?:第一页|第1页|首页)|(?:漏[掉查读取]?|未(?:读取?|查询?|获取)|遗漏(?:了)?)后续页|后续页.{0,4}(?:遗漏|漏掉)|未(?:做|处理|进行)?分页/u
const recommendation=/建议|应当|需要|务必|不要|不动|不改/u
const actions=/(不(?:要|用|应|再|必|需要|建议)?|无需|别|禁止|避免)?(保留|沿用|维持|保持|继续使用|删除|移除|去掉|去除|删掉|取消|废弃|修改|调整|改动|更改|更换|重写|替换)/gu
const keep=/保留|沿用|维持|保持|继续使用/u
const change=/修改|调整|改动|更改|更换|重写|替换/u
const uncertain=/(?:未能?|不能|无法|没有|无须|不可)排除|不能确定|未必|不能认定|不一定|或许|尚未确认|不代表|待确认|可能|假如|例如|示例|猜测|暂不判断|怀疑|尝试|如果|假设|是否|不排除|不能说|无法判断/u

export const independentMarker=/(?:负责人|我的?|本人)(?:的)?(?:独立|另行|另有|个人)?(?:判断|推断|推测|结论|认为|建议)|独立(?:判断|推断|结论|建议)/u
export function independentJudgment(s){
  return independentMarker.test(s)&&
    /(?:依据|根据|新增证据|新证据|复核发现|另查|复查|实测|因为|理由|基于|日志显示|记录显示)\s*[:为]?\s*[^,;。!]{3,}/u.test(s)&&
    !/一致|均认为|均建议|全体|公认|没有分歧|无分歧|没有依据|无依据|缺少依据|依据不足|依据不明|尚无|暂无/u.test(s)
}

// Keep the actual object of the verb for project-specific rules. Treat
// a report and its negation alike only after isolating the same predicate.
function namedConclusion(s,verbs){
  if(verbs.length===1&&!s.includes('被')){
    const verb=verbs[0]
    const target=s.slice(verb.index+verb[0].length).replace(/^(?:现有|原有|原来|已有)的?/u,'').replace(/(?:即可|不变|为宜|吧)$/u,'')
    if(/^[\p{L}\p{N}._-]{2,32}$/u.test(target)&&
      (recommendation.test(s)||!verb.index||/(?:应|要|请|主张|认为|提议|决定|:)$/.test(s.slice(0,verb.index))))
      return {topic:target,type:'advice'}
    return
  }
  if(recommendation.test(s))return
  const marker=/(?:根因|主因|原因)(?:在于|来自|是|为|:|(?=不(?:是|在于)|并非))|问题出在|归因于|源于|(?:确认|确定|证实|查明|查出|定位|认定|断定|确实)(?:了)?(?:为|是|在于|在|到|:)/u.exec(s)
  let target=marker?s.slice(marker.index+marker[0].length):s
  const negative=/^(?:并非|不是|不在于)/u.test(target)
  target=target.replace(/^(?:并非|不是|不在于|而是|是)/u,'').replace(/(?:引起|造成|导致)的$/u,'')
  const passive=/^([\p{L}\p{N}._-]{2,18}?)(?:并|其实|尚)?(未|没有|没|不曾)?被(?:错误地?|误|意外|异常地?)?([\p{L}\p{N}._-]{2,12}?)了?$/u.exec(target)
  if(passive)return {type:'cause',topic:passive[1]+'被'+passive[3],direction:negative||passive[2]?-1:1}
  if((marker||negative||/(?:引起|造成|导致)的$/u.test(s))&&/^[\p{L}\p{N}._-]{2,32}$/u.test(target))
    return {type:'cause',topic:target,direction:negative?-1:1}
}

// A tentative diagnosis can be quoted, but does not prove a root cause.
// Preserve these observations separately from firm opinions or votes.
export const tentative=/怀疑|疑似|推测|猜测|可能(?:是|为|由|与|因|导致)|初步(?:认为|判断|推断)|(?:看起来|看上去|目前看)?像是|看起来是|大概率|很可能|或许是|大概是|推断是/u
const notReproduced=/(?:未能?|没(?:有)?|无法|不能)(?:稳定|成功|再次)?复现/u
export const causeQuestion=/原因|根因|为何|为什么|怎么回事|什么导致/u
export const unconfirmed=/(?:尚?未能?|还?没(?:有)?|无法|不能|难以)(?:确认|确定|证实|查明|找到|定位)(?:根因|原因)?|未获证实|(?:仍需|还需|尚需|有待|待)(?:验证|核实|核对|确认|证实)|(?:证据|依据)不足/u
export const uncertainCause=s=>tentative.test(s)||unconfirmed.test(s)||notReproduced.test(s)
export const fileFailure=f=>f.direction===-1&&['文件生成','文件内容'].includes(f.topic)
const status=(topic,direction,metric)=>({kind:'finding',type:'status',topic,direction,metric,unit:''})
export function observations(clause,diagnostic=false){
  const s=clause.replace(/\s+/gu,'')
  if(/例如|示例|假设|假如|建议|如果|不代表|不要|无需|计划|预计|将要|[?]/u.test(s))return []
  const out=[]
  if(diagnostic&&unconfirmed.test(s))out.push(status('原因',-1,'原因尚未证实'))
  if(/是否|待确认/u.test(s))return out
  if(notReproduced.test(s))out.push(status('复现',-1,'未复现'))
  else if(/(?:已(?:经)?|成功|稳定)复现(?!用例|脚本|步骤)/u.test(s))out.push(status('复现',1,'已复现'))
  if(/(?:尚?未|没(?:有)?|还没)(?:启动|开始|完成|进行|做)?修复|(?:代码|源码)(?:还|尚)?(?:没(?:有)?|未)(?:改动|修改|变更)|(?:修复|改动)(?:尚|还)?(?:没有|没|未)(?:启动|开始|完成)/u.test(s))
    out.push(status('修复',-1,'修复未完成'))
  else if(/(?:已经?|完成|成功)(?:完成)?修复(?!方案|计划|用例|步骤)|(?:代码|源码)(?:已经?|完成)(?:修改|改动|变更)|修复(?:已)?完成/u.test(s))
    out.push(status('修复',1,'已修复'))
  if(/(?:还没(?:有)?|没(?:有)?|未)(?:正式)?(?:上线|发布|部署)/u.test(s))
    out.push(status('上线',-1,'未上线'))
  else if(/(?:已(?:经)?|成功)(?:在|到)?(?:生产环境|线上)?(?:正式)?(?:上线|发布|部署)/u.test(s))
    out.push(status('上线',1,'已上线'))
  if(/(?:没(?:有)?|尚?未)(?:完成)?合并/u.test(s))out.push(status('合并',-1,'未合并'))
  else if(/(?:已经?|成功|完成)合并/u.test(s))out.push(status('合并',1,'已合并'))
  if(/文件(?:还没(?:有)?|尚?未|没有)生成|(?:等待?|等候)文件生成/u.test(s))out.push(status('文件生成',-1,'文件未生成'))
  else if(/文件(?:已经?|成功)生成|(?:已经?|成功)生成(?:导出)?文件/u.test(s))out.push(status('文件生成',1,'文件已生成'))
  if(/文件(?:的)?内容(?:为?空|缺失)|文件(?:是|为)?空的?$/u.test(s))out.push(status('文件内容',-1,'文件内容为空'))
  else if(/文件(?:的)?内容(?:正常|完整|非空|不为空)/u.test(s))out.push(status('文件内容',1,'文件内容正常'))
  return out
}

export function findings(clause,pending=false,diagnostic=false){
  const s=clause.replace(/\s+/gu,'')
  const tentativeCause=(pending&&!/已经?|排除|并非|不是|不存在/u.test(s)||tentative.test(s))&&!/假设|假如|例如|示例|如果|是否|建议|不能排除|不排除|不能说|不代表/u.test(s)
  if(!tentativeCause&&uncertain.test(s))return []
  const matches=topics.flatMap(([topic,re])=>{
    const m=re.exec(s)
    return m?[{topic,start:m.index,end:m.index+m[0].length}]:[]
  })
  // Multiple objects in one phrase need an explicit boundary. Do not
  // apply a negation, action, or exclusion to every noun in the sentence.
  if(matches.length>1){
    const ordered=matches.sort((a,b)=>a.start-b.start)
    const prefix=s.slice(0,ordered[0].start)
    if(!diagnostic||!(tentativeCause||diagnosis.test(prefix)||assertion.test(prefix))||
      !ordered.slice(1).every((m,i)=>/^(?:和|及|与|以及)$/u.test(s.slice(ordered[i].end,m.start))))return []
    return ordered.map(({topic})=>({kind:'finding',type:'cause',topic,direction:tentativeCause?0:1,
      metric:tentativeCause?'尚未证实'+topic:topic+'问题',unit:''}))
  }
  const verbs=[...s.matchAll(actions)]
  const object=tentativeCause?s.split(tentative).at(-1).replace(/^(?:是|为|由|和|与)/u,'').replace(/有关$/u,''):s
  const named=namedConclusion(tentativeCause&&tentative.test(s)?'根因是'+object:s,verbs)
  const match=matches[0]||named
  if(!match)return []
  const {topic,start,end}=match
  const left=s.slice(0,start),right=s.slice(end)
  const result=[]
  const add=(type,direction,metric)=>result.push({kind:'finding',type,topic,direction,metric,unit:''})
  if(tentativeCause)add('cause',0,'尚未证实'+topic)
  else if(match.type==='cause')add('cause',named.direction,(named.direction<0?'已排除':'根因是')+topic)
  else if(verbs.length||recommendation.test(s)){
    if(verbs.length===1){
      const [,neg,verb]=verbs[0]
      const direction=change.test(verb)?neg?'keep':'change':(keep.test(verb)!==!!neg)?'keep':'remove'
      add('advice',direction,({keep:'保留',change:'修改',remove:'删除'})[direction]+topic)
    }else if(/不动|不改|保持不变/u.test(s))add('advice','keep','保留'+topic)
  }else if(excluded.test(left)||clear.test(right.replace(/^(?:逻辑|查询|机制|条件|问题|故障|错误|因素|的影响)/u,'')))
    add('cause',-1,'已排除'+topic)
  else if(topic==='分页'&&pagination.test(s)||defect.test(right)||diagnosis.test(left)||assertion.test(left)||
    diagnostic&&/^(?:是|由)?$/u.test(left)&&/^(?:参数|逻辑|机制|配置)?问题$/u.test(right)||
    /(?:发现|存在|确认)$/u.test(left)&&/^问题/u.test(right)||/导致|造成|引起|引发/u.test(right))
    add('cause',1,topic+'问题')
  else if(named?.type==='cause')add('cause',named.direction,(named.direction<0?'已排除':'根因是')+topic)
  return result
}

export const disagreement=(facts,metric=facts[0].metric)=>({
  kind:'disagreement',sources:[...new Set(facts.map(f=>f.source))],metric,unit:facts[0].unit
})
export const unanimous=s=>/一致(?:认为|判断|建议|同意|确认|主张|通过)|(?:成员|大家|各方|所有人|双方|两人|二人|三方|全体)(?:均|都|全都)|没有分歧|无分歧|达成共识/u.test(s)

export function findingMismatch(facts,claims,body,sameRange,trace){
  const reports=facts.filter(f=>f.kind==='finding')
  if(!reports.length)return
  const assertions=claims.filter(f=>f.kind==='finding')
  const consensus=unanimous(body)
  const cited=f=>assertions.some(a=>!a.independent&&a.type===f.type&&a.topic===f.topic&&
    sameRange(f,a)&&a.direction===f.direction)
  for(const m of assertions){
    const related=reports.filter(f=>f.type===m.type&&sameRange(f,m)&&(!m.env||f.env===m.env))
    const sameTopic=related.filter(f=>f.topic===m.topic)
    if(!sameTopic.length&&m.env&&m.type!=='advice'){
      const other=reports.filter(f=>f.type===m.type&&f.topic===m.topic&&sameRange({...f,env:''},m))
      if(other.length)return {kind:'finding',metric:m.env+' · '+m.topic+'未核实',unit:'',
        ...other.length===1?{source:other[0].source}:{sources:[...new Set(other.map(f=>f.source))]}}
    }
    if(!sameTopic.length&&m.type==='status'&&m.topic==='复现'&&m.direction===1){
      const missing=reports.find(f=>(f.type==='cause'||f.topic==='原因')&&sameRange(f,m))
      if(missing)return {kind:'finding',source:missing.source,metric:'缺少复现依据',unit:''}
    }
    if(m.direction===0){
      for(const f of sameTopic)trace.sources.add(f.source)
      continue
    }
    const established=sameTopic.filter(f=>f.direction!==0)
    const group=established.length&&!consensus?established:sameTopic
    const different=group.filter(f=>f.direction!==m.direction)
    const supports=group.filter(f=>f.direction===m.direction)
    const cite=rows=>rows.forEach(f=>trace.sources.add(f.source))
    cite(supports)
    if(new Set(group.map(f=>f.direction)).size>1&&(consensus||!group.every(cited)))
      return disagreement(group,m.topic+({cause:'原因',advice:'建议',status:'状态'})[m.type])
    if(m.type==='cause'&&m.direction===1&&consensus){
      const diagnoses=related.filter(f=>f.direction===1)
      if(new Set(diagnoses.map(f=>f.topic)).size>1&&new Set(diagnoses.map(f=>f.source)).size>1)
        return disagreement(diagnoses,'原因')
    }
    if(!consensus&&m.independent){
      trace.independent=true
      cite(group)
      // An attributed recommendation may differ. An independent label
      // cannot promote a suspicion or reverse an observed state by itself.
      if(m.type==='advice')continue
    }
    if(m.type==='cause'&&m.direction===1&&!group.length){
      const other=related.filter(f=>f.direction===1||f.direction===0)
      if(other.length){
        if(new Set(other.map(f=>f.topic)).size>1)return disagreement(other,'原因')
        const {source,metric,unit,kind}=other[0]
        return {source,metric,unit,kind}
      }
    }
    if(m.type==='cause'&&m.direction===1&&!supports.length){
      const missing=reports.find(f=>f.type==='status'&&['复现','原因'].includes(f.topic)&&f.direction===-1&&sameRange(f,m))
      if(missing)return {kind:missing.kind,source:missing.source,metric:missing.metric,unit:''}
    }
    if(!different.length||supports.length)continue
    const {source,metric,unit,kind}=different[0]
    return {source,metric,unit,kind}
  }
}
