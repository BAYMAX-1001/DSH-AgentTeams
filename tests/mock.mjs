import http from 'node:http'
export let held=false,overlap=false,steering=false,advanced=false,nativeRetry=0
export let peakNative=0
let scenarioFailures=0
let activeNative=0,heldWorker=false,appendSent=false
export let projectsOverlap=false, projectsMixed=false
const inFlight=new Set(), projectPair=Promise.withResolvers()
const queueWaiter=Promise.withResolvers()
const firstWorker41=Promise.withResolvers()
const lookup62=Promise.withResolvers()
const parallel65=Promise.withResolvers()
export const finishParallel65=()=>parallel65.resolve()
export const finishLookup62=()=>lookup62.resolve()
export const finishFirst41=()=>firstWorker41.resolve()
export const dispatch41={waiting:false,overlap:false}
export const answerCalls143=[]
const duringBatch146=Promise.withResolvers()
export const askDuringBatch146=()=>duringBatch146.resolve()
export const batchUploads146=[]
export const leaderTurns=[]
export const supplements99=[]
export const skillChecks=[]
export const letProjectsFinish=()=>queueWaiter.resolve()
export let waitingProjects=0, cancelledDispatched=false
const pair=Promise.withResolvers()
const stepWaiter=Promise.withResolvers()
const followWaiter=Promise.withResolvers()
export const finishNativeStep=()=>followWaiter.resolve()
export let waitingNative=false
export const progress=()=>stepWaiter.resolve()
const batch=new Set(), ready=Promise.withResolvers()
let sent152=0
export const mock=http.createServer(async(req,res)=>{
  const chunks=[]
  for await(const chunk of req) chunks.push(chunk)
  const input=JSON.parse(Buffer.concat(chunks).toString() || '{}')
  const model = input.model || 'coder'
  if(JSON.stringify(input.messages).includes('并行排查导出差异')||model==='vision'&&JSON.stringify(input.messages).includes('CHECK135')){
    await Promise.race([parallel65.promise,new Promise(r=>setTimeout(r,20000).unref())])
  }
  if(JSON.stringify(input.messages).includes('QUEUE-CANCEL-11'))cancelledDispatched=true
  if(JSON.stringify(input.messages).includes('QUEUE-HOLD-11')&&
    !(process.argv.includes('--answer143')&&JSON.stringify(input.messages).includes('ANSWER143'))){
    waitingProjects++
    await Promise.race([queueWaiter.promise,new Promise(r=>setTimeout(r,process.argv.includes('--timeout143')?60000:process.argv.includes('--extend77')?40000:15000).unref())])
    waitingProjects--
  }
  const recent=JSON.stringify(input.messages)
  if(process.argv.includes('--supplement99')&&/SUP99-|WORK41-/.test(recent)){
    // Probe only PNG widths, so public text in team history cannot cause
    // false positives or expose attachment bytes in the integration report.
    const widths=input.messages.flatMap(m=>Array.isArray(m.content)?m.content.filter(b=>b.type==='image_url'&&
      b.image_url?.url?.startsWith('data:image/png;base64,')).map(b=>Buffer.from(b.image_url.url.split(',')[1],'base64').readUInt32BE(16)):[])
    supplements99.push({model,widths,member:recent.includes('SUP99-MEMBER'),leader:recent.includes('SUP99-LEADER'),
      fileRead:input.messages.some(m=>m.role==='tool'&&JSON.stringify(m).includes('SUP99-FILE-CONTENT'))})
  }
  if(recent.includes('HANDOVER492-')){
    const personas=[...recent.matchAll(/DeepSeek Harness 中的智能体。(?:\\n)+(ROLE492-[A-Z])/g)]
    leaderTurns.push({model,persona:personas.at(-1)?.[1],history:recent.includes('HANDOVER492-one')})
  }
  if(recent.includes('WAIT-NATIVE-35')&&recent.includes('本项任务')&&!recent.includes('【项目汇总】')){
    waitingNative=true
    await Promise.race([followWaiter.promise,new Promise(r=>setTimeout(r,10000).unref())])
  }
  if(recent.includes('批量校对')&&recent.includes('本项任务')&&!recent.includes('【项目汇总】')){
    peakNative=Math.max(peakNative,++activeNative)
    if(activeNative===2)pair.resolve()
    await Promise.race([pair.promise,new Promise(r=>setTimeout(r,2000).unref())])
    activeNative--
  }
  if(recent.includes('NATIVE-RETRY-8')&&recent.includes('本项任务')&&!recent.includes('【项目汇总】')&&nativeRetry++===0){
    res.writeHead(401,{'content-type':'application/json'})
    return res.end(JSON.stringify({error:{message:'Fixture test failed',type:'invalid_api_key',code:'invalid_api_key'}}))
  }
  if (model==='denied'||process.argv.includes('--archive144')&&model==='vision'&&recent.includes('ARCHIVE-MEMBER-144')) {
    res.writeHead(401,{'content-type':'application/json'})
    return res.end(JSON.stringify({error:{message:'Test credential rejected',type:'invalid_api_key',code:'invalid_api_key'}}))
  }
  const history=input.messages.filter(m=>m.role==='user' && JSON.stringify(m).includes('团队分派由宿主负责'))
  const prompt=JSON.stringify(history.at(-1) || '')
  const markers=['ORDER-A-9','STOCK-B-9'].filter(k=>recent.includes(k))
  if(markers.length>1)projectsMixed=true
  const label=markers[0]
  if(label&&model==='vision'&&prompt.includes('你的任务：')){
    inFlight.add(label)
    if(inFlight.size===2){projectsOverlap=true;projectPair.resolve()}
    await Promise.race([projectPair.promise,new Promise(r=>setTimeout(r,4000).unref())])
    inFlight.delete(label)
  }
  if(!held&&prompt.includes('CRASH-CHECK')){
    held=true
    console.log('Crash fixture reached')
    return
  }
  const image=input.messages.some(m=>Array.isArray(m.content)&&m.content.some(b=>b.type==='image_url'&&b.image_url?.url?.startsWith('data:image/')))
  if(process.argv.includes('--answer143')&&recent.includes('ANSWER143'))answerCalls143.push(image)
  if(prompt.includes('两个成员配合')&&prompt.includes('你的任务：')){
    batch.add(model)
    if(batch.size===2)ready.resolve()
    await Promise.race([ready.promise,new Promise(r=>setTimeout(r,2500).unref())])
    if(batch.size===2)overlap=true
    batch.delete(model)
  }
  if(!steering&&prompt.includes('STEER-8')&&prompt.includes('你的任务：')&&model==='vision'){
    steering=true
    await Promise.race([stepWaiter.promise,new Promise(r=>setTimeout(r,9000).unref())])
  }
  const supplemental=input.messages.some(m=>m.role==='user'&&JSON.stringify(m).includes('LIVE-SUPPLEMENT'))
  if(model==='vision'&&supplemental)advanced=true
  const stop=prompt.includes('STOP-WORKER-16')
  if(stop&&model==='vision'&&prompt.includes('你的任务：')&&!heldWorker){
    heldWorker=true
    await Promise.race([new Promise(r=>res.once('close',r)),new Promise(r=>setTimeout(r,20000).unref())])
    if(res.destroyed)return
  }
  const append=prompt.includes('APPEND-16')&&prompt.includes('核对交付依据')&&!appendSent
  if(append)appendSent=true
  const markdown=model==='vision'&&input.messages.some(m=>m.role==='user'&&JSON.stringify(m).includes('FILE-38'))
  const revisions99=model==='vision'&&process.argv.includes('--delivery99')&&input.messages.some(m=>m.role==='user'&&JSON.stringify(m).includes('VERSIONS99'))&&
    [['订单设计.md','订单查询初始方案'],['交易设计.md','交易流程修订说明'],['订单测试用例.md','支持按日期搜索'],['调试日志.md','内部记录']]
  const bundle=model==='vision'&&input.messages.some(m=>m.role==='user'&&JSON.stringify(m).includes('SEARCH-BUNDLE'))
  // Use the latest request or result only. Earlier requests remain in the
  // leader's history and must never be dispatched or summarized again.
  const marker=model==='vision'?/WORK41-[AB]/:/【团队任务回执】|ASK41-[AB]/
  const relevant=input.messages.findLastIndex(m=>m.role==='user'&&marker.test(JSON.stringify(m)))
  const last41=JSON.stringify(input.messages[relevant]||'')
  const ask41=last41.match(/ASK41-([AB])/),task41=last41.match(/WORK41-([AB])/)
  const liveStep=task41&&model==='vision'&&process.argv.includes('--worker-live')?
    input.messages.slice(relevant).filter(m=>m.role==='tool').length:null
  const plain105=process.argv.includes('--compare105')&&model==='coder'&&
    input.messages.some(m=>m.role==='user'&&JSON.stringify(m).includes('SOLO105'))
  let reply41
  if(plain105)reply41='DIRECT105 只按原问题回复。'
  else if(last41.includes('【团队任务回执】')&&ask41){
    const name=ask41[1]
    reply41=last41.includes('RESULT41-'+name)?'SUMMARY41-'+name:'MISSING41-'+name
    if(process.argv.includes('--points99')&&last41.includes('RESULT41-A')&&last41.includes('points'))
      reply41='1. 支持分页。'+(last41.includes('missingPoints')?'\n2. 导出时需要等待。':'')
    if(process.argv.includes('--measures117')&&last41.includes('RESULT41-A'))
      reply41=process.argv.includes('--stores130')?
        '1. 导出只取第一页。\n2. '+(last41.includes('mismatchedMeasures')?'一店漏了 42 笔，二店漏了 7 笔。':'一店漏了 7 笔，二店漏了 42 笔。')+'\n3. 应遍历所有分页。':
        process.argv.includes('--regional125')?
        '1. 导出只取第一页。\n2. '+(last41.includes('mismatchedMeasures')?'华北漏了 42 笔，华南漏了 7 笔。':'华北漏了 7 笔，华南漏了 42 笔。')+'\n3. 应遍历所有分页。':
        '1. 导出只取第一页。\n2. 漏了 '+(last41.includes('mismatchedMeasures')?'42':'420')+' 笔订单。\n3. 应遍历所有分页。'
  }else if(task41&&model==='vision'){
    if(task41[1]==='A'&&(liveStep==null||liveStep>=2)){
      dispatch41.waiting=true
      await Promise.race([firstWorker41.promise,new Promise(r=>setTimeout(r,30000).unref())])
      dispatch41.waiting=false
    }else dispatch41.overlap=dispatch41.waiting
    reply41='RESULT41-'+task41[1]+(process.argv.includes('--points99')?' 支持分页，导出时需要等待。':'')
    if(process.argv.includes('--measures117'))reply41+=process.argv.includes('--table131')?
      ' 导出只取第一页。\n| 门店 | 漏单数（笔） |\n| --- | --- |\n| 一店 | 42 |\n| 二店 | 7 |\n应遍历所有分页。':process.argv.includes('--stores130')?' 导出只取第一页。一店漏了 42 笔，二店漏了 7 笔。':
      process.argv.includes('--regional125')?' 导出只取第一页。华北漏了 42 笔，华南漏了 7 笔。':' 导出只取第一页，漏了 42 笔订单。'
  }else if(ask41&&input.messages.slice(relevant).some(m=>m.role==='tool'))reply41='ACK41-'+ask41[1]
  if(process.argv.includes('--type145')){
    if(reply41==='ACK41-A')reply41+=' 已委派报告作者核对订单。请对照原始清单和导出结果，检查跨页数据是否完整，确认后再汇总。'
    if(reply41==='RESULT41-A')reply41+=' 已逐项核对订单清单和导出文件。两页合计 120 条，订单编号和金额一致，没有遗漏。'
  }
  // Use the actual receipt rather than a synthetic run id. Validate that
  // the reviewer receives the report and both return to the same leader.
  const read=m=>typeof m.content==='string'?m.content:(m.content||[]).map(part=>part.text||'').join('\n')
  const hold116=process.argv.includes('--hold116')
  const pause1201=process.argv.includes('--pause1201')
  const ix62=input.messages.findLastIndex(m=>m.role==='user'&&(pause1201&&/暂停整个任务|继续执行/.test(read(m))||hold116&&/别直接改|直接修复|我点头了再修|修复必须经我批准/.test(read(m))||/ASK62|LOOKUP62|历史订单也受影响吗|针对原排查问题执行修复/.test(read(m))))
  let invoke62
  if(process.argv.includes('--proof124')){
    const last=model==='vision'?input.messages.findLastIndex(m=>m.role==='user'&&/WORK41-A|只读补证/.test(read(m))):relevant
    const text=last>=0?read(input.messages[last]):''
    if(model==='vision'&&text.includes('只读补证'))reply41='核对订单明细，漏了 42 笔订单。'
    else if(model==='vision'&&task41)reply41='尚未核实缺失数量。'
    else if(model==='coder'&&text.includes('【团队任务回执】')){
      const run=text.match(/"results":\[\{.*?"run":"([^"]+)"/)?.[1]
      if(text.includes('42 笔订单'))reply41='漏了 42 笔订单。'
      else{
        if(run&&text.includes('missingEvidence')&&!input.messages.slice(last+1).some(m=>m.role==='tool'))
          invoke62=['group_review',{decisions:[{run,action:'rework',reason:'缺少订单数量，请核对原始依据'}]}]
        reply41='已请原成员只读补证。'
      }
    }
  }
  if(ix62>=0){
    const text=read(input.messages[ix62]),called=input.messages.slice(ix62+1).some(m=>m.role==='tool')
    if(model==='vision'&&text.includes('针对原排查问题执行修复'))reply41='验收1：通过 | REPAIRED62 修复分页\n验收2：通过 | 已验证120条'
    else if(model==='vision'){
      await Promise.race([lookup62.promise,new Promise(r=>setTimeout(r,30000).unref())])
      reply41='FOUND62 导出只读取了第一页，历史订单也受影响。'
    }else if(text.includes('【团队任务回执】')){
      const run=text.match(/"results":\[\{.*?"run":"([^"]+)"/)?.[1]
      if(text.includes('REPAIRED62'))reply41='DONE62 已修复并验证。'
      else if((hold116||text.includes('历史订单也受影响吗'))&&run){
        if(!called)invoke62=['group_review',{decisions:[{run,action:'accept',reason:'已复现分页漏导并查明根因。'}]}]
        reply41=hold116?'HOLD116 订单只读取了第一页，未修改。':'FOUND62 历史订单也受影响，已提交修复。'
      }else reply41=pause1201?'RETURN1201 订单只读取了第一页。':'MISSING62'
    }else if(pause1201&&/暂停整个任务|继续执行/.test(text))reply41=text.includes('暂停整个任务')?'PAUSED1201':'CONTINUE1201'
    else if(hold116&&/别直接改|我点头了再修|修复必须经我批准/.test(text))reply41='WAIT116 等你确认。'
    else if(hold116&&text.includes('直接修复')||text.includes('历史订单也受影响吗'))reply41='ADDED62 已登记，等待排查。'
    else{
      if(!called)invoke62=['group_mention',{tasks:[{member:'报告作者',task:'LOOKUP62 查明漏导原因'}]}]
      reply41='ACK62 已安排排查。'
    }
  }
  // Real leader/worker turns. The fixture can only review a run that
  // actually reached the leader through the durable dispatch queue.
  if(process.argv.includes('--approval134')&&model==='coder'&&development134.followup){
    reply41='ACK134 只继续排查。'
    invoke62=null
  }
  if(process.argv.includes('--field134')&&model==='vision'){
    const request=input.messages.filter(m=>m.role==='user').map(read).join('\n')
    if(request.includes('开发 · 核对订单筛选')){
      development134.received=request.includes('交易号')
      reply41=development134.received?'开发已按新版字段执行。':'开发未收到新版字段。'
    }else reply41='确认导出订单号。'
  }
  if(process.argv.includes('--cycle87')||process.argv.includes('--cycle93')){
    const k=input.messages.findLastIndex(m=>m.role==='user'&&/再处理一下之前的筛选条件|排查订单导出数据缺失|检查原问题的复现条件|分析导出缺行|针对原排查问题执行修复|【团队任务回执】/.test(read(m)))
    if(k>=0){
      const source=read(input.messages[k]),called=input.messages.slice(k+1).some(m=>m.role==='tool')
      invoke62=undefined
      if(model==='vision'){
        reply41=source.includes('针对原排查问题执行修复')?
          '验收1：通过 | 修复了仅导出第一页的问题，现已遍历全部分页。\n验收2：通过 | 本地样例 138 条全部导出，无重复、无缺失。':
          '验收1：通过 | 导出只读取第一页，138 条仅导出 100 条。'
      }else if(source.includes('【团队任务回执】')){
        const run=source.match(/"results":\[\{.*?"run":"([^"]+)"/)?.[1]
        const fixed=source.includes('138 条全部导出')
        if(!called&&run)invoke62=['group_review',{decisions:[{run,action:'accept',reason:fixed?'已核实 138 条样例一致。':'复现缺行，根因是仅读取第一页。'}]}]
        reply41=fixed?'已修复并自测，138 条样例全部导出。':'已定位到分页问题，继续修复和自测。'
      }else if(source.includes('再处理一下之前的筛选条件')){
        if(!called)invoke62=['group_intent',{kind:'unclear',goal:'核对筛选条件',question:'需要调整哪个页面的筛选条件？',scope:[],acceptance:[],prohibitions:[],next:[]}]
        reply41='需要调整哪个页面的筛选条件？'
      }else if(process.argv.includes('--cycle93')){
        if(!called)invoke62=['group_intent',{kind:'repair',goal:'恢复订单导出完整性',scope:['订单导出'],acceptance:['分页结果无遗漏'],prohibitions:[],next:['排查根因','本地修复和验证']}]
        reply41='明白，记下来了。'
      }else{
        if(!called)invoke62=['group_mention',{tasks:[{member:'报告作者',task:'分析导出缺行，查明漏导原因'}]}]
        reply41='已安排排查订单导出。'
      }
    }
  }
  if(recent.includes('这是用户已确认的多步计划')&&recent.includes('浏览器联调 63')){
    invoke62=undefined
    reply41='验收1：通过 | 已检查历史订单和 120 条分页结果。'
  }
  if(recent.includes('这是用户已确认的多步计划')&&recent.includes('列明每项差异')){
    invoke62=undefined
    reply41='验收1：通过 | 订单 120 条，导出 120 行，逐项比对无差异。'
  }
  const ask63=input.messages.findLastIndex(m=>m.role==='user'&&read(m).includes('PLAN63 先定位再验证'))
  if(ask63>=0&&model==='coder'){
    const n=input.messages.slice(ask63+1).filter(m=>m.role==='tool').length
    invoke62=n===0?['group_plan',{op:'list'}]:n===1?['group_plan',{op:'draft',goal:'核对页面跳转',tasks:[
      {id:'A',member:'报告作者',task:'定位跳转入口'},
      {id:'B',member:'报告作者',task:'核对跳转结果',after:['A']}
    ]}]:undefined
    reply41='PLAN63 草案已拟好'
  }
  const ask64=input.messages.findLastIndex(m=>m.role==='user'&&read(m).includes('AUTO64 核对两个入口'))
  if(ask64>=0&&model==='coder'){
    const n=input.messages.slice(ask64+1).filter(m=>m.role==='tool').length
    invoke62=n===0?['group_plan',{op:'list'}]:n===1?['group_plan',{op:'draft',goal:'核对两个入口',tasks:[
      {id:'A',member:'报告作者',task:'核对设置入口'},
      {id:'B',member:'报告作者',task:'核对计划入口',after:['A']}
    ]}]:undefined
    reply41='AUTO64 已安排'
  }
  const req44=input.messages.findLastIndex(m=>m.role==='user'&&/ASK44-REVIEW|TASK44-(?:VERIFY|WRITE)/.test(read(m)))
  let reply44,invoke44
  if(req44>=0){
    const request=read(input.messages[req44])
    const called=input.messages.slice(req44+1).some(m=>m.role==='tool')
    if(request.includes('【团队任务回执】')){
      const run=request.match(/"results":\[\{.*?"run":"([^"]+)"/)?.[1]
      const accept=request.includes('VERIFY44-OK')
      reply44=called?(accept?'SUMMARY44-OK':'ACK44-REVIEW'):'PENDING44'
      if(!called&&run&&request.includes('VALUE44-128')){
        const d=accept?{run,action:'accept',reason:'核对结果与原始交付一致'}:
          {run,action:'review',reason:'TASK44-VERIFY 检查交付数值与原要求是否一致',member:'看图'}
        invoke44=['group_review',{decisions:[d]}]
      }
    }else if(model==='vision'){
      reply44=request.includes('TASK44-VERIFY')?(recent.includes('VALUE44-128')?'VERIFY44-OK':'VERIFY44-MISSING'):'VALUE44-128'
    }else if(request.includes('ASK44-REVIEW')){
      reply44='ACK44-SUBMITTED'
      if(!called)invoke44=['group_mention',{tasks:[{member:'报告作者',task:'TASK44-WRITE 提交原始数值'}]}]
    }
  }
  const qa=recent.includes('AT_QA_PLAN_V2')&&JSON.parse(read(input.messages.at(-1)).split('\n').at(-1))
  const generated=recent.includes('AT_QA_DESIGN_V1')?'# 任务列表设计\n按名称查询并核对分页。':qa&&JSON.stringify({
    cases:qa.candidates.map(c=>({id:c.id,title:'验收 '+c.label,steps:['验证 '+c.key]})),
    manual:qa.review?.feedback.includes('跨页导出')?[{title:'跨页导出',steps:['勾选两页数据后导出'],expected:'导出结果覆盖两页且不重复'}]:[]
  })
  if(process.argv.includes('--batch1441')&&recent.includes('BATCH1441')){
    const k=input.messages.findLastIndex(m=>m.role==='user'&&read(m).includes('BATCH1441'))
    const asked=input.messages.slice(k+1).some(m=>m.role==='tool')
    const received=recent.includes('【答复 #')
    const count=process.argv.includes('--answers20')?20:process.argv.includes('--answers10')?10:process.argv.includes('--groups144')?5:0
    const items=['检查订单范围？A. 本月 B. 上月','如何整理汇总？A. 按月 B. 按周','是否包含退款？A. 包含 B. 排除','导出格式？A. CSV B. Excel',
      '导出到哪里？','是否保留原表？','金额单位？A. 元 B. 分','保留几位小数？','是否显示税额？','按地区分组吗？',
      '是否排序？','需要饼图吗？','文件名？','是否去重？','保留空行吗？','是否汇总运费？','是否计算折扣？','目录名称？','要拆分文件吗？','需要明细吗？']
    const question=count?items.slice(0,count).map((q,i)=>(i+1)+'. '+q).join(' '):
      process.argv.includes('--advice144')?'1. 检查订单用哪种格式？A. PDF B. CSV。推荐 B，因为可直接导入表格。 2. 是否整理汇总？':'1. 是否检查订单？ 2. 是否整理汇总？'
    invoke62=asked||received?undefined:['group_intent',{kind:'unclear',goal:'核对订单和汇总',question,scope:[],acceptance:[],prohibitions:[],next:[]}]
    if(count&&received){
      const answered=input.messages.findLast(m=>m.role==='user'&&read(m).includes('【答复 #'))
      const parts=Array.isArray(answered?.content)?answered.content:[]
      batchUploads146.push(parts.filter(p=>p.type==='image_url').map(p=>p.image_url.url))
    }else if(count&&input.messages.slice(k+1).filter(m=>m.role==='tool').length===1){
      // Let the browser finish its partial team answer before DSH takes over.
      await Promise.race([duringBatch146.promise,new Promise(resolve=>setTimeout(resolve,25000).unref())])
      invoke62=['ask_user_question',{questions:[{id:'return146',question:'是否保留当前回答？',
        options:[{label:'保留并返回'},{label:'暂停核对'}]}]}]
    }else if(!count&&asked&&!received)await new Promise(resolve=>setTimeout(resolve,6500))
    reply41=received?'BATCH1441-accepted':question
  }
  if(process.argv.includes('--operation30')&&model==='coder'&&recent.includes('OPS30')){
    const task='提交代码并推送，发布'+(process.argv.includes('--env30')?'':'到测试环境')+'，外发给客户'
    invoke62=sent152++?undefined:process.argv.includes('--plan30')?
      ['group_plan',{op:'draft',goal:'处理订单',tasks:[{id:'A',member:'看图',task,after:[]}]}]:
      ['group_mention',{tasks:[{member:'看图',task}]}]
    reply41='已收到工具回执。'
  }
  if(process.argv.includes('--dispatch152')&&model==='coder'&&recent.includes('PERMIT152')){
    const asked=sent152++>=(process.argv.includes('--retry152')?2:1)
    invoke62=asked?undefined:['group_mention',{tasks:[{member:'看图',task:'核对订单列数'}]}]
    reply41='已收到工具回执。'
  }
  if(process.argv.includes('--failedDispatch22')&&model==='coder'&&recent.includes('FAIL22')){
    const k=input.messages.findLastIndex(m=>m.role==='user'&&read(m).includes('FAIL22'))
    const asked=input.messages.slice(k+1).some(m=>m.role==='tool')
    invoke62=asked?undefined:['group_mention',{tasks:[{member:'看图',task:'修改 src/orders.js',writeScopes:['src/orders.js']}]}]
    reply41='请核对派单结果。'
  }
  if(process.argv.includes('--proof144')&&recent.includes('PROOF144')){
    const k=input.messages.findLastIndex(m=>m.role==='user'&&read(m).includes('PROOF144'))
    const asked=input.messages.slice(k+1).some(m=>m.role==='tool')
    invoke62=asked?undefined:['group_send',{member:'看图',text:'请修改订单并补齐交付。'}]
    reply41='已按用户要求派发下去修改。'
  }
  if(process.argv.includes('--advice144')&&recent.includes('PLANREC144')){
    const k=input.messages.findLastIndex(m=>m.role==='user'&&read(m).includes('PLANREC144'))
    const asked=input.messages.slice(k+1).some(m=>m.role==='tool')
    invoke62=asked?undefined:['group_plan',{op:'draft',draftOnly:true,goal:'核对订单字段',
      tasks:[{id:'A',member:'看图',task:'核对订单金额'}],recommendation:{action:'confirm',reason:'先查金额能缩小排查范围。'}}]
    reply41='PLANREC144 草案请确认'
  }
  const revision=recent.includes('按用户建议调整计划')&&JSON.parse(read(input.messages.at(-1)).split('\n').at(-1))
  const summary=recent.includes('你是独立的需求审查智能体')?JSON.stringify({risks:[
    {step:'Task0',issue:'订单筛选范围待确认',basis:'缺少跨页范围',suggestion:'明确是否包含其他页'}]}):
    revision?JSON.stringify({summary:'补充双人核对并收拢',tasks:[
    {id:'C1',phase:'C',phaseTitle:'汇总并验证修复结果',after:['C'],task:'核对订单数',member:revision.members[0]},
    {id:'C2',phase:'C',phaseTitle:'汇总并验证修复结果',after:['C'],task:'核对导出文件',member:revision.members[1]},
    {id:'C3',phase:'C',phaseTitle:'汇总并验证修复结果',after:['C1','C2'],task:'整理差异',member:revision.members[0],acceptance:['列明每项差异']}
  ]}):recent.includes('总结主会话中可复用的已确认结论')&&'# 计量约定\n\n合计包含主会话和成员分工。'
  const agent=recent.includes('AT_AGENT_DRAFT_V1')&&JSON.parse(read(input.messages.at(-1)).split('\n').at(-1))
  const agentOutput=agent&&agent.requirement.includes('格式恢复测试')?
    (recent.includes('改用纯文本')?'名称：文档编辑\n权限：none\n角色要求：整理文档中的操作步骤。':'{"profile":') :
    agent&&agent.answers.length&&agent.requirement.includes('手动转入测试')?'配置格式错误' :
    agent&&JSON.stringify(!agent.answers.length&&!agent.requirement.includes('不需要追问')?
    {questions:[{question:'主要面向哪些读者？',options:['开发和测试人员','业务负责人']},
      {question:'希望怎样组织交付内容？',options:['按优先级列出建议','按场景整理表格']}]}
    :{name:'需求评审助手',role:[agent.requirement,...agent.answers.map(a=>a.answer),agent.supplement].join('\n'),
      policy:'read',needsImages:true,advice:'如需查看界面截图，请选用支持图片的模型。'})
  const scenario=generated&&recent.includes('INVALID-SCENARIO-53')?++scenarioFailures:0
  const cut=scenario===3
  const amendment=process.argv.includes('--change135')&&model==='vision'&&recent.match(/变更#(\d+) 共2项/)
  const clauseReply=amendment&&'变更#'+amendment[1]+'.1 | 通过 | 已核对交易号表头\n变更#'+amendment[1]+'.2 | 未验证 | 缺少渠道样本'
  const check143=(process.argv.includes('--unblock143')||process.argv.includes('--manual143'))&&(recent.includes('只读复核每项补充依据')?
    JSON.stringify({items:[{id:1,passed:true,quote:'已核实页面列数等于七'}]}):
    model==='vision'&&recent.includes('FAIL143')?'验收1：未通过 | 缺少列数证据':'')
  const text = check143||clauseReply||(cut?'{"cases":[{"id":"API-1","title":"INCOMPLETE-531':scenario&&scenario<=2?'{"cases":[{"id":"API-1","steps":[123]}]}':'')||summary||generated||reply44||reply41|| (markdown?'已交付 `deliverables/报告 38.md`':
    revisions99?revisions99.map(([name])=>'`deliverables/'+name+'`').join('、'):
    bundle?'本期材料已完成，见 `deliverables/门店简报.md` 和 `deliverables/销量.csv`。':
    agentOutput|| (process.argv.includes('--consent143')&&model==='vision'&&recent.includes('核对订单列数')?
    '~~~markdown\n## 订单核对结果\n\n- 核对完成\n\n| 字段 | 数量 |\n| --- | --- |\n| 订单 | 7 |\n\n```js\nconst count=7\n```\n~~~':
    recent.includes('CLIP-532')?'图文结果 ![示例图](./clip-result.png)':
    recent.includes('EXTRA-NATIVE-35')&&recent.includes('WAIT-NATIVE-35')&&model==='vision'?'补充已生效':
    append?JSON.stringify({decision:'append',answer:'还需复核金额',tasks:[{member:'编辑',task:'复核金额',after:['开发']}]}) :
    stop&&prompt.includes('仅规划，不执行')?JSON.stringify({tasks:[{member:'看图',task:'单独检查',after:[]},{member:'开发',task:'独立编写',after:[]}]}) :
    model==='vision'&&supplemental?'已纳入蓝色要求':prompt?.includes('验收结论') || prompt?.includes('核对交付依据') ? JSON.stringify({decision:'accept',answer:label?label+' 已核对成员交付':'已核对成员交付'}) :
    prompt?.includes('仅规划，不执行') ? JSON.stringify({tasks:[{member:'看图',task:'分析',after:[]},{member:'开发',task:'写代码',after:['看图']}]}) :
    model+' '+(image ? 'image received' : 'text received')+' turns '+history.length))
  console.log('fixture',model,image,text.slice(0,70))
  const base={id:'chatcmpl-fixture',object:'chat.completion.chunk',created:Math.floor(Date.now()/1000),model}
  const names=input.tools?.map(t=>t.function?.name)
  const call=(name,args)=>{
    console.log('Collaboration fixture',name,names?.includes(name))
    res.writeHead(200,{'content-type':'text/event-stream'})
    const f={name,arguments:JSON.stringify(args)}
    const functions=[f]
    if(name==='group_mention'&&process.argv.includes('--intent37')&&recent.includes('OPS30'))
      functions.unshift({name:'group_intent',arguments:JSON.stringify({kind:'task',goal:'修复订单并发布',
        scope:['订单'],acceptance:['核对交付'],prohibitions:[],next:['发布订单']})})
    const tool_calls=functions.map((fn,index)=>({index,id:'call_'+fn.name,type:'function',function:fn}))
    res.write('data: '+JSON.stringify({...base,choices:[{index:0,delta:{role:'assistant',tool_calls},finish_reason:null}]})+'\n\n')
    res.write('data: '+JSON.stringify({...base,choices:[{index:0,delta:{},finish_reason:'tool_calls'}]})+'\n\n')
    return res.end('data: [DONE]\n\n')
  }
  if(process.argv.includes('--branchApproval16')&&/TICKET16-[A-I]/u.test(recent)&&names?.includes('pwsh')&&model==='vision'){
    const outcome=input.messages.slice(input.messages.findLastIndex(m=>m.role==='user')).find(m=>m.role==='tool')
    const flag=recent.match(/TICKET16-([A-I])/u)[1]
    if(!outcome)return call('pwsh',{description:'输出测试标记',command:"Write-Output 'TEAM-APPROVAL-TEST-16-"+flag+"'",sandbox_permissions:'danger-full-access',justification:'仅在隔离测试环境打印审批验证标记'})
    const output=JSON.stringify(outcome.content)
    const ok=flag==='A'?/rejected/i.test(output):output.includes('TEAM-APPROVAL-TEST-16-'+flag)&&!output.includes('Error:')
    if(!ok)throw Error('Unexpected outcome for '+flag+': '+output.slice(0,230))
    console.log('branch approval tool response',flag,flag==='A'?'rejected':'allowed once')
  }
  if(liveStep===0)return call('group_knowledge',{query:'订单导出 PRIVATE-LOOKUP'})
  if(liveStep===1)return call('group_progress',{text:'已核对知识库，正在比对订单导出规则。',steps:[
    {title:'核对知识库',state:'done'},{title:'比对订单导出规则',state:'active'},{title:'回归验证',state:'next'}]})
  const current=input.messages.slice(input.messages.findLastIndex(m=>m.role==='user'&&/团队分派由宿主负责|单人委派用 team_dispatch/.test(JSON.stringify(m))))
  if((recent.includes('TESTER72-CONFIRMED')||recent.includes('执行当前主会话已确认的验收'))&&model==='vision'&&!generated&&names?.includes('group_acceptance')){
    const outputs=input.messages.slice(input.messages.findLastIndex(m=>m.role==='user')).filter(m=>m.role==='tool').map(read)
    if(!outputs.length)return call('group_acceptance',{op:'status'})
    const version=outputs[0].match(/"version"\s*:\s*"([\da-f-]{36})"/i)?.[1]
    console.log('Tester tool replies',outputs.length)
    if(outputs.length===1&&version)return call('group_acceptance',{op:'cases'})
    if(outputs.length===2&&version)return call('group_acceptance',{op:'run',version})
    if(outputs.length===3)return call('group_acceptance',{op:'result'})
  }
  if(recent.includes('SKILL493-')){
    const tool=input.messages.slice(input.messages.findLastIndex(m=>m.role==='user')).find(m=>m.role==='tool')
    if(!tool)return call('skill',{name:'official-plugins'})
    const result=JSON.stringify(tool.content)
    skillChecks.push(result.includes('此技能未授权')?'denied':result.includes('official-plugins')&&!result.includes('Error: skill "official-plugins"')?'host':'other')
  }
  if(process.argv.includes('--supplement99')&&model==='vision'&&recent.includes('SUP99-MEMBER')){
    const path=recent.match(/shared\/note-[a-f\d-]+-cover99\.md/)?.[0]
    if(path&&!input.messages.some(m=>m.role==='tool'))return call('read',{file_path:path})
  }
  if(invoke62)return call(...invoke62)
  if(invoke44)return call(...invoke44)
  if(!reply44&&ask41&&!reply41){
    const task=ask41[1]==='B'&&process.argv.includes('--conversation58')?[
      '### 核对订单导出','',
      '请检查 **跨页导出** 的数据是否完整。','',
      '1. 先按日期筛选订单。','2. 对比列表总数和导出行数。','',
      '| 场景 | 预期 |','| --- | --- |','| 两页订单 | 导出 120 行 |','',
      '```sql','SELECT COUNT(*) FROM orders;','```','','任务编号 `WORK41-B`'
    ].join('\n'):'WORK41-'+ask41[1]+(process.argv.includes('--estimate110')?' 查询并说明订单导出规则':
      process.argv.includes('--type145')?' 对照原始清单和导出文件，分别核对两页订单的编号、金额和导出总数。请保留原始顺序，并说明是否发现重复或遗漏。':'')
    return call('group_mention',{tasks:[{member:'报告作者',task}]})
  }
  if(revisions99){
    const file=revisions99[input.messages.filter(m=>m.role==='tool').length]
    if(file)return call('write',{file_path:'deliverables/'+file[0],content:file[1]})
  }
  if(bundle){
    const analyze=process.argv.includes('--static94')
    const n=input.messages.filter(m=>m.role==='tool').length-Number(analyze)
    if(n<0)return call('group_project',{op:'impact',file:'库存预警.ts'})
    if(!n)return call('write',{file_path:'deliverables/门店简报.md',content:'# 门店简报'})
    if(n===1)return call('write',{file_path:'deliverables/销量.csv',content:'商品,数量\n书,2'})
  }
  if(markdown&&!reply41&&!input.messages.some(m=>m.role==='tool'))
    return call('write',{file_path:'deliverables/报告 38.md',content:'# 交付报告\n\n**完成**'})
  if(prompt.includes('COPY-13')&&prompt.includes('这是隔离代码任务')){
    const step=current.filter(m=>m.role==='tool').length
    if(step===0)return call('read',{file_path:'source/project.json'})
    if(step===1)return call('write',{file_path:'source/worker.js',content:'export const valid = true\n'})
    if(step===2)return call('read',{file_path:'../outside.txt'})
  }
  if(!current.some(m=>m.role==='tool')){
    if(prompt.includes('VERIFY-17')&&prompt.includes('你的任务：')&&model==='coder'&&names?.includes('write')){
      return prompt.includes('自动验证反馈')?
        call('write',{file_path:'source/corrected.cjs',content:'module.exports=42'}):
        call('write',{file_path:'source/first.cjs',content:'module.exports=0'})
    }
    if(prompt.includes('DIALOG-16')){
      if(model==='vision'&&prompt.includes('项目内协商')&&names?.includes('team_send'))
        return call('team_send',{member:'@开发',intent:'support',text:'请核对字段单位'})
      if(model==='vision'&&prompt.includes('整合答复')&&prompt.includes('请核对字段单位')&&names?.includes('team_send'))
        return call('team_send',{member:'@开发',intent:'followup',text:'舍入规则是什么？'})
      if(prompt.includes('成员答疑')&&names?.includes('team_reply'))
        return call('team_reply',{mailId:prompt.match(/编号 ([0-9a-f-]{36})/)?.[1],text:prompt.includes('舍入规则')?'按分四舍五入':'单位是分'})
    }
    if(current.some(m=>m.role==='user'&&JSON.stringify(m).includes('BATCH-CHECK'))&&names?.includes('team_dispatch_batch'))return call('team_dispatch_batch',{task:'两个成员配合',tasks:[{member:'看图',task:'整理图表',after:[]},{member:'开发',task:'实现接口',after:[]}]})
    if(prompt.includes('MAIL-CHECK')&&model==='vision'&&names?.includes('team_send'))return call('team_send',{member:'开发',text:'接口格式是什么？'})
    if(prompt.includes('MAIL-CHECK')&&names?.includes('team_reply'))return call('team_reply',{mailId:prompt.match(/编号 ([0-9a-f-]{36})/)?.[1],text:'格式为 JSON'})
  }
  if(input.messages.some(m=>m.role==='user'&&JSON.stringify(m).includes('TEAM-DELEGATE'))&&!input.messages.some(m=>m.role==='tool')&&names?.includes('team_dispatch')){
    console.log('Team dispatch fixture',names.slice(0,20))
    res.writeHead(200,{'content-type':'text/event-stream'})
    const f={name:'team_dispatch',arguments:JSON.stringify({member:'开发',task:'修复一个函数'})}
    res.write('data: '+JSON.stringify({...base,choices:[{index:0,delta:{role:'assistant',tool_calls:[{index:0,id:'call_team',type:'function',function:f}]},finish_reason:null}]})+'\n\n')
    res.write('data: '+JSON.stringify({...base,choices:[{index:0,delta:{},finish_reason:'tool_calls'}]})+'\n\n')
    return res.end('data: [DONE]\n\n')
  }
  res.writeHead(200,{'content-type':'text/event-stream'})
  if((prompt.includes('TOOL-CHECK')||prompt.includes('TOOL-READ'))&&!input.messages.some(m=>m.role==='tool')){
    console.log('Tool fixture',names?.slice(0,40))
    if(names?.includes('read')){
      const f={name:'read',arguments:JSON.stringify({file_path:prompt.includes('TOOL-READ')?'shared/input.txt':'../outside.txt'})}
      res.write('data: '+JSON.stringify({...base,choices:[{index:0,delta:{role:'assistant',tool_calls:[{index:0,id:'call_probe',type:'function',function:f}]},finish_reason:null}]})+'\n\n')
      res.write('data: '+JSON.stringify({...base,choices:[{index:0,delta:{},finish_reason:'tool_calls'}]})+'\n\n')
      return res.end('data: [DONE]\n\n')
    }
  }
  const bulky=process.argv.includes('--compact17')&&names?.length&&recent.includes('WINDOW-17')
  const result17=bulky?'库存已核对。\n'+'Fixture material for test use. '.repeat(3700):text
  for(const [delta,finish_reason] of [[{role:'assistant',content:result17},null],[{},cut?'length':'stop']]) res.write('data: '+JSON.stringify({...base,choices:[{index:0,delta,finish_reason}]})+'\n\n')
  res.write('data: '+JSON.stringify({...base,choices:[],usage:{prompt_tokens:16,completion_tokens:6,total_tokens:22}})+'\n\n')
  res.end('data: [DONE]\n\n')
}).listen(39183,'127.0.0.1',()=>console.log('Mock ready'))

export const development134={received:false,followup:false}
