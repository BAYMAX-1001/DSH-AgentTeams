function BrowserPanel({sid,data,setQa}){
  const view=display43(sid,data)
  const [open,toggle]=useState(!!view?.qaOpen),[info,set]=useState(null),[busy,lock]=useState(false)
  const [details,expand]=useState(false),[checkIssue,failCheck]=useState('')
  onLayout(()=>{if(view)view.qaOpen=open},[view,open])
  const [error,warn]=useState(''),[note,tell]=useState(''),[rev,reload]=useState(0)
  const seq=useRef(0),sending=useRef(false)
  const call=(op,params)=>api('browserCheck',{...scope72(sid,data),op,...params})
  const refreshChecks=()=>reload(v=>v+1)
  useEffect(()=>{
    const update=e=>{if(e.detail?.workspaceId===data.workspaceId)refreshChecks()}
    changes.addEventListener('repository56',update)
    changes.addEventListener('resources68',update)
    return ()=>{changes.removeEventListener('repository56',update);changes.removeEventListener('resources68',update)}
  },[data.workspaceId])
  useEffect(()=>{
    let dead=false,timer
    const load=async()=>{
      const n=++seq.current
      let active=false
      try{
        const value=await call(open?'readiness':'status')
        if(dead||seq.current!==n)return
        active=!!value.running
        if(open){set(value);failCheck('')}
        const row=value.progress||value.history?.[0]
        setQa({sid,binding:data.bindingId,row})
        if(row&&!row.open&&row.id!==last.current){
          last.current=row.id
          changes.dispatchEvent(new CustomEvent('delivery72',{detail:{sid,id:row.id}}))
        }
      }catch(e){if(!dead&&n===seq.current&&open){failCheck(e.message);set(null)}}
      finally{if(!dead)timer=setTimeout(load,active?2600:open?5500:16000)}
    }
    if(!busy)load()
    return ()=>{dead=true;clearTimeout(timer)}
  },[open,rev,busy,data.qaDraft?.id,data.qaDiscovery?.id,data.qaProgress?.phase])
  const last=useRef(null)
  const act=async(op,params={})=>{
    if(sending.current||!info)return
    sending.current=true;lock(true);warn('');tell('');seq.current++
    try{
      if(op==='settings'){
        const settings=await api('acceptanceSettings',{...scope72(sid,data),op:'save',version:info.settings.version,patch:params})
        set(v=>v&&{...v,settings})
        tell('已保存至当前工作区')
      }else{
        await call(op,{version:info.version,...params})
        refresh(sid,true)
      }
    }catch(e){warn(e.message)}
    finally{sending.current=false;lock(false);refreshChecks()}
  }
  const reviewing=!!data.qaDraft&&!data.qaDraft.failed&&!info?.running,choosing=!!(data.qaDiscovery||info?.choosing)
  const current=data.qaProgress
  const task=choosing?'主会话待确认':info?.running?(info.progress?.stage||'验收执行中'):
    reviewing?(current?.label||'用例待审核'):current?.active||current?.label==='分工待审批'?current.label:''
  const rows=(info?.items||[]).filter(i=>!task||i.name!=='任务冲突').sort((a,b)=>Number(b.level==='block')-Number(a.level==='block'))
  const block=rows.filter(i=>i.level==='block').length
  const label=task||(!open?'配置与报告':block?block+' 项需处理':info?'检测完成':checkIssue?'检测失败':'正在检测')
  return h('section',{className:'at18-board at26-fields','aria-label':'测试与验收'},
    toolHeading('panel','测试与验收',open,()=>{if(!open){set(null);warn('');tell('');failCheck('')}toggle(!open)},'',span('at9-subtle',label)),
    open&&box('at26-fields at-qa',
      task?box('at75-guide',box('at9-row',h('strong',{className:'at9-fill'},'当前验收任务'),task),
        reviewing&&data.qaDraft.percent<100&&h('progress',{'aria-label':'用例进度',max:100,value:data.qaDraft.percent}),
        choosing?'请在主会话确认范围和项目资料。':current?.detail&&box('at9-subtle',current.detail),
        info?.progress&&h(QaTrace,{key:info.progress.id,sid,data,row:info.progress}),
        info?.running&&!info.foreign&&btn('停止验收',()=>act('stop'),'at9-action',busy)):
        info?.target&&box('at9-subtle','在主会话 @'+info.target.name+'，说明想要测试的功能或需要生成的用例。'),
      box('at9-row',h('strong',{className:'at9-fill'},'环境检测'),
        info&&h('button',{type:'button',className:'at9-link','aria-expanded':details,onClick:()=>expand(!details)},details?'收起详情':'查看全部 · '+rows.length),
        btn('重新检查',()=>{warn('');tell('');failCheck('');set(null);refreshChecks()},'at9-link',busy)),
      (checkIssue||error)&&h('div',{role:'alert',className:'at9-error'},checkIssue||error),
      info&&box('at73-checks',...rows.map(i=>h('div',{className:'at73-check '+i.level,key:i.name,
        hidden:!details&&i.level!=='block'&&!['测试成员','浏览器助手','执行浏览器','代码仓库','目标环境'].includes(i.name)},
        h('span',{'aria-label':({ok:'通过',note:'提示',block:'未就绪'})[i.level]},i.level==='ok'?'✓':i.level==='note'?'·':'!'),
        h('b',null,i.name),h('span',null,i.detail)))),
      info?.services?.length>0&&!info.running&&btn('停止本次启动的服务 · '+info.services.length,()=>act('stopServices'),'at9-link',busy),
      info?.barrier&&btn('已人工核实无遗留，解除阻塞',()=>{
        if(window.confirm('确认已核对 '+info.barrier.tag+' 的所有测试记录并清理干净？'))act('acknowledge',{tag:info.barrier.tag,confirmed:true})
      },'at9-link',busy),
      info?.settings&&h(QaPreferences,{value:info.settings,save:patch=>act('settings',patch),disabled:busy||choosing||reviewing||!!info.running}),
      (choosing||reviewing)&&box('at9-subtle','本次验收准备结束后可修改工作区默认设置。'),
      note&&h('div',{role:'status',className:'at-qa-good'},note),
      box('at77-links',h(QaDeliveries,{sid,data,sidebar:true}),h(QaKnowledge,{sid,data})),
      info?.version&&!info.foreign&&!info.running&&!info.barrier&&btn('撤销当前验收授权',()=>{
        if(window.confirm('撤销本会话验收授权并停止自动重跑？已交付的报告将保留。'))act('disable')
      },'at9-link',busy)))
}
