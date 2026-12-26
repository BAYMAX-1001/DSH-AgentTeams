const codeHint='Git 从 HEAD 创建副本，不含未提交的更改。非 Git 目录使用受限副本。成员仅能用授权的文件工具和队内通信。请先授权 edit 或 write。可自行运行测试，检查差异后手动合入。'
const trustHint='只对可信项目启用。本机会在临时目录运行含成员改动的 Node 代码，可能访问网络。不会安装依赖。启用后仅验证通过的版本可合入。'
const repairHint='失败时自动返工并复测一次'
const option17=(label,on,change,busy,cls,aria=label)=>h('label',null,h('input',{type:'checkbox',className:cls,'aria-label':aria,
  checked:!!on,disabled:busy,onChange:e=>change(e.target.checked)}),label)
const changeNames={added:'新增',modified:'修改',deleted:'删除'}
const sourceStates={ready:'待合入',applied:'已合入',rolledback:'已撤销'}
// A preview is valid in this task and run only. Rendering a diff must
// never invoke the host markdown renderer, link handlers or HTML.
function SourceReview({sid,data,busy,act}){
  const t=data.currentTask,d=data.detail
  const [preview,setPreview]=useState(null),[intent,ask]=useState(''),[issue,report]=useState('')
  const [note,write]=useState(''),[loading,wait]=useState(''),[reviewed,mark]=useState(false)
  const files=preview?.files||[],checks=preview?.checks||[],conflicts=preview?.conflicts||[]
  const conflict=conflicts.length>0||files.some(f=>f.conflict)
  const failed=checks.some(c=>c.ok!==true)
  const rollback=preview?.state==='applied'
  const ready=preview?.state==='ready'||preview?.state==='rolledback'
  const action=rollback?'sourceRollback':'sourceApply'
  const label=rollback?'撤销合入':'合入工作区'
  const canRead=!data.denied&&!t.archived&&!data.pending&&data.active!==false&&!t.queued&&
    !['running','recovering'].includes(t.status)
  const allowed=!!(canRead&&mayPost(data)&&t.status==='done'&&
    d.status==='done'&&!t.queued&&!t.paused&&!d.waiting)
  const validation=t.validation||preview?.validation
  const checking=validation?.state==='running'
  const accepted=!validation||validation.current&&validation.state==='passed'&&validation.revision===preview?.revision
  const [repair,allowRepair]=useState(false)
  const [used,consume]=useState(null)
  const canVerify=allowed&&!rollback&&ready&&reviewed&&!conflict&&!preview.truncated&&!!preview.verify?.ticket&&used!==preview.verify.ticket
  const validate=cancel=>act(async()=>{
    if(cancel?!checking:!canVerify||intent!=='verify')return
    ask('');report('')
    try{
      const scope={session:sid,thread:t.thread,run:t.run,windowRevision:archiveVersion(t),confirmed:true}
      if(cancel)await api('sourceCancel',{...scope,checkId:validation.id})
      else{
        consume(preview.verify.ticket)
        await api('sourceVerify',{...scope,mode:repair?'repair':'once',ticket:preview.verify.ticket,revision:preview.revision})
      }
    }catch(e){report((e.message||'验证未启动')+' 请刷新差异。')}
  })
  const reports=d.verifications||[]
  const tone=v=>v.state==='passed'?'at17-ok':v.state==='running'||v.state==='pending'?'at9-subtle':'at9-error'
  const reportBlock=(v,i)=>h('details',{key:v.id,className:'at17-record',open:i===0},
    h('summary',null,'第 '+v.round+' 轮 · 记录 #'+v.id+(i?' · '+v.summary:'')+(v.ended?' · '+format(v.ended):'')),
    ...v.steps.map((s,k)=>h('div',{key:k,className:'at17-step'},
      box('at9-row',h('strong',null,s.name),span(s.ok?'at17-ok':'at9-error',s.ok?'通过':s.issue),
        span('at9-subtle',s.elapsed!=null?s.elapsed+' ms':'',s.total!=null?' · '+s.passed+' / '+s.total+' 通过':'')),
      h('code',null,s.command),
      s.log&&h('details',null,h('summary',null,'查看输出'),h('pre',{className:'at12-diff'},s.log)))))
  const validationBox=(validation||reports.length>0||preview?.verify&&!rollback)&&box('at17-results',
    box('at9-row',h('strong',null,'构建与测试'),
      validation&&span(tone(validation),validation.current?validation.summary:'旧版本记录'),
      checking&&btn('取消验证',()=>validate(true),'at9-link at17-cancel',busy)),
    ...reports.map(reportBlock),
    validation&&preview&&ready&&!checking&&!accepted&&box('at9-subtle','当前版本还没有通过验证，合入已锁定。'),
    ready&&!checking&&preview.verify?.issue&&box('at9-subtle',preview.verify.issue),
    canVerify&&!checking&&preview.verify?.commands&&box('at9-subtle',...preview.verify.commands.map((cmd,k)=>h('code',{key:k},cmd))),
    canVerify&&!checking&&(intent==='verify'?
      box('at9-approval',trustHint,
        d.collab?.canRework&&option17(repairHint,repair,allowRepair,busy,'at17-again'),
        repair&&box('at9-subtle','将提交一次局部返工，产生额外模型调用。'),
        box('at9-links',btn('确认运行',()=>validate(false),'at9-primary at17-confirm',busy),btn('取消',()=>ask(''),'at9-link',busy))):
      btn('构建与测试',()=>{allowRepair(false);ask('verify')},'at9-action at17-verify',busy)),
    ready&&!checking&&used&&used===preview.verify?.ticket&&box('at9-subtle','再次运行前请刷新差异。'))
  const canCommit=allowed&&reviewed&&!!preview?.revision&&files.length>0&&!conflict&&!preview.truncated&&
    (rollback||ready&&!failed&&accepted&&!checking&&!usedPending())
  function usedPending(){return used&&used===preview?.verify?.ticket&&(!validation||validation.id===preview.validation?.id)}
  const request=name=>act(async()=>{
    const read=name==='sourcePreview'
    if(!canRead||!read&&(!canCommit||intent!==name||name!==action))return
    ask('');wait(name);report('');mark(false)
    try{
      const result=await api(name,{session:sid,thread:t.thread,run:t.run,
        ...read?{}:{revision:preview.revision,confirmed:true}})
      if(!['git','copy'].includes(result?.kind)||!Object.hasOwn(sourceStates,result.state)||
        !Array.isArray(result.files)||!Array.isArray(result.conflicts)||!Array.isArray(result.checks)||
        !result.revision||!read&&result.state!==(rollback?'rolledback':'applied'))
        throw Error('无法核对此次操作的状态。')
      setPreview(result);mark(read)
    }catch(e){setPreview(null);report((e.message||'操作未完成。')+' 请重新预览差异，核对工作区状态。')}
    finally{wait('')}
  })
  const tests=(d.stages||[]).filter(s=>typeof s.result==='string'&&s.result.trim()&&(!s.run||s.run===t.run))
  const fileRow=(f,i)=>h('details',{key:f.path,className:'at12-file',open:!!f.conflict||i===0&&files.length===1},
    h('summary',null,span('at9-role',changeNames[f.status]||'变更'),f.path,f.conflict&&span('at9-error',' · 冲突')),
    f.conflict&&box('at9-error',f.conflict),
    f.diff?h('pre',{className:'at12-diff',tabIndex:0,'aria-label':f.path+' 的差异'},f.diff):box('at9-subtle','此文件没有可显示的文本差异。'))
  return h('section',{className:'at12-source','aria-label':'代码任务'},
    box('at9-row',h('strong',null,'代码副本',preview&&' · '+sourceStates[preview.state]),
      btn(loading==='sourcePreview'?'读取中…':preview?'刷新差异':'预览差异',()=>request('sourcePreview'),'at9-action at12-preview',busy||!!loading||!canRead||checking)),
    !preview&&validationBox,
    !canRead&&box('at9-subtle',t.archived?'请先恢复归档任务。':t.queued||currentRun(t.status)?'执行结束后可预览差异。':'请回到当前工作区查看。'),
    !preview&&box('at9-subtle',codeHint),
    issue&&h('div',{className:'at9-error',role:'alert'},issue),
    preview&&h(React.Fragment,null,
      box('at9-subtle',(preview.kind==='git'?'Git · HEAD':'受限副本')+(preview.base?' · '+preview.base.slice(0,12):'')+' · '+files.length+' 个文件'),
      preview.source&&h('details',{className:'at9-subtle'},h('summary',null,'查看副本目录与基线'),box('at9-plain',preview.source),preview.base&&h('code',null,preview.base)),
      conflict&&box('at9-error','存在冲突，请先核对工作区中的更改。',...conflicts.map((v,i)=>h('div',{key:i},v))),
      preview.truncated&&box('at9-error','差异未完整显示，请缩小改动范围后重新预览。'),
      files.length?box('at12-files',...files.map(fileRow)):box('at9-subtle','当前没有文件变更。'),
      box('at12-checks',
        h('strong',null,'JS / JSON 静态语法检查'),
        !checks.length&&box('at9-subtle','没有可用的语法检查结果。'),
        ...checks.map((c,i)=>h('div',{key:i,className:c.ok===true?'at9-subtle':'at9-error'},
          c.ok===true?'通过 · ':'未通过 · ',c.path,c.message&&' · '+c.message)),
        failed&&!rollback&&box('at9-error','修复语法错误并重新预览后才能合入。')),
      validationBox||box('at9-subtle','语法检查不包含项目测试。可自行在副本中运行测试。'),
      tests.length>0&&h('details',{className:'at9-result'},h('summary',null,'成员报告 · '+tests.length+' 条'),
        ...tests.map((s,i)=>h('details',{key:s.slot||i,className:'at9-result'},
          h('summary',null,[s.name,s.phase].filter(Boolean).join(' · ')||'步骤 '+(i+1)),box('at9-plain',s.result)))),
      box('at9-form at12-note',h('label',null,'测试记录（仅本窗口）',
        h('textarea',{rows:2,maxLength:4000,'aria-label':'测试记录',placeholder:'尚未记录。可填写测试命令及实际结果。',value:note,onChange:e=>write(e.target.value)}))),
      !allowed&&box('at9-subtle',t.archived?'此任务已归档。恢复任务后才可操作。':
        t.status==='done'?'当前任务只可查看。':'任务完成后才能合入工作区。'),
      rollback&&box('at9-subtle','继续开发前，请先撤销合入，或另建代码任务。'),
      !reviewed&&box('at9-subtle','再次操作前，请刷新差异。'),
      allowed&&(ready||rollback)&&files.length>0&&(intent===action&&canCommit?
        box('at9-approval',
          h('strong',null,rollback?'确认撤销这次合入？':'确认将这些更改写入工作区？'),
          box('at9-small',directoryName(data)+' · '+files.length+' 个文件'),
          box('at9-subtle',rollback?'将恢复合入前的文件。':'将按预览新增、修改或删除原目录中的文件。'),
          box('at9-links',btn(rollback?'确认撤销':'确认合入',()=>request(action),'at9-primary at12-confirm',busy||!!loading),
            btn('取消',()=>ask(''),'at9-action at12-cancel',busy||!!loading))):
        btn(loading?'处理中…':label,()=>ask(action),'at9-action at9-wide '+(rollback?'at12-rollback':'at12-apply'),busy||!!loading||!canCommit))))
}
