// Only the current owner can initiate a replacement. Keep the verification
// choice tied to the receipt that was inspected, including across refresh.
function RunAlert80({sid,data,p}){
  const [check,setCheck]=useState(null),[busy,lock]=useState(false),[error,report]=useState('')
  const m=p.execution?.monitor,r=p.receipt
  if(!m||p.workStatus?.run===p.run&&p.workStatus?.leaderAction==='retry'||p.execution.task===null||r?.nextRun||p.execution?.leaderReview?.nextRun||['replaced','stopped'].includes(r?.state)||
    !['warning','danger'].includes(m.level)||m.level==='warning'&&p.status==='approval')return null
  const match=check&&check.version===r?.version&&check.run===p.run
  const verify=async()=>{
    if(!match||busy)return
    lock(true);report('')
    try{
      const live=latest(sid),job=live?.projects?.find(x=>x.run===p.run)
      if(!live?.canPost||live.team!==data.team||live.bindingId!==data.bindingId||job?.thread!==p.thread||
        !job?.receipt?.mayVerify||job.receipt.version!==check.version)throw Error('分工已有变化，请重新核对。')
      await api('groupControl',{session:sid,bindingId:data.bindingId,team:data.team,thread:p.thread,run:p.run,member:p.member,
        version:check.version,op:'verify',confirmed:true})
      setCheck(null);await refresh(sid,true)
    }catch(e){report(e.message||'无法启动核对，请刷新分工状态。')}
    finally{lock(false)}
  }
  const recent=Number.isFinite(m.lastProgressAt)&&m.lastProgressAt>0?format(m.lastProgressAt):null
  const warning=m.level==='warning'
  const writer=writerReview154(p)
  return h('section',{className:'at80-alert','data-check-run':p.run,'aria-label':p.name+' 执行提醒'},
    box('at80-row',glyph('clock'),h('b',null,p.name+' · '+(m.title||'执行提醒')),
      m.autoExtensions>0&&span('','已自动加时 '+m.autoExtensions+' 次'),m.manualMinutes>0&&span('','已手动加时 '+m.manualMinutes+' 分钟')),
    m.detail&&m.detail!==m.title&&box('',m.detail),
    recent&&box('','最近进展 '+recent+(!m.checkpoint&&m.lastSuccess?' · '+m.lastSuccess:'')),
    m.checkpoint&&workerCheckpoint(m),
    !warning&&(writer?.advice||m.advice)&&box('',writer?.advice||m.advice),
    warning&&deadlineAction(sid,data,p),
    box('at80-row',
      writer&&writerAction154(sid,data,p),
      r?.recovery?.allowed&&data.canPost&&btn('核对剩余工作',()=>openRun(sid,p),'at9-link at109-open'),
      btn(match?'收起核对':m.checkResults||r?.mayVerify?'核对修改':'查看执行日志',()=>setCheck(match?null:{run:p.run,version:r?.version}),'at9-link'),
      p.sessionId&&btn('查看成员会话',()=>viewRun(sid,p),'at9-link')),
    match&&box('at80-inspect',
      ...[...(m.events||[])].slice(-6).reverse().map((e,i)=>h('div',{key:i},(e.at?tick(e.at)+' · ':'')+e.label+(e.detail?' · '+e.detail:''))),
      r?.mayVerify&&data.canPost&&box('at80-confirm',
        '原成员只读核对本次交付目录的文件快照（最多 12 MB），不重试写入或执行命令。外部操作请另行核实。',
        btn(busy?'正在提交…':'保留修改，启动只读核对',verify,'at9-link',busy)),
      error&&h('div',{className:'at9-error',role:'alert'},error)))
}
