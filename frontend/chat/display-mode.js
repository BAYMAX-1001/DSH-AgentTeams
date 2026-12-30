function compressionText17(m){
  const text=['历史整理成功 '+m.completed+'/'+m.attempts+' 次']
  if(!m.success)text.push('最近一次失败，请核对历史与模型设置')
  else if(m.beforeTokens!=null&&m.afterTokens!=null)
    text.push('最近一次估算 '+m.beforeTokens.toLocaleString()+' → '+m.afterTokens.toLocaleString()+' Token')
  if(m.summaryTokens!=null)text.push('摘要调用 '+m.summaryTokens.toLocaleString()+' Token')
  if(m.elapsed!=null)text.push((m.elapsed/1000).toFixed(1)+' 秒')
  return text.join(' · ')
}
function AnswerMode55({sid,data}){
  const [pending,setPending]=useState(false),[issue,report]=useState('')
  const [ask,confirm]=useState(null),[notice,tell]=useState('')
  const metrics=data.mainContext
  const policy=metrics?.policy
  const [saving,save]=useState(false)
  async function setThreshold(percent){
    if(pending||saving||!policy)return
    save(true);report('');tell('')
    try{
      await api('groupCompactPolicy',{...policy,session:sid,team:data.team,bindingId:data.bindingId,
        leader:data.leader,percent,confirmed:true})
      tell('已保存 '+percent+'%。重启 DSH 后生效。')
      await refresh(sid,true)
    }catch(e){report(e.message||'压缩设置未保存。')}
    finally{save(false)}
  }
  async function compact(){
    if(pending||ask==null||ask!==metrics?.seq)return
    setPending(true);report('');tell('')
    try{
      const r=await api('groupCompactMain',{session:sid,team:data.team,bindingId:data.bindingId,
        leader:data.leader,confirmed:true,seq:ask})
      tell(r.count?'已整理 '+r.count+' 项历史。':'暂无需要整理的历史。')
      await refresh(sid,true)
    }catch(e){report(e.message||'未能整理主会话。')}
    finally{confirm(null);setPending(false)}
  }
  const value=data.answerMode
  if(!value)return null
  const choices=[['fast','快速','优先直接回答，减少不必要的检索与委派'],
    ['auto','智能','沿用当前负责人，按任务需要决定是否分工'],
    ['deep','深度','核实依赖、风险和证据后给出结论']]
  async function choose(mode){
    if(pending||mode===value.mode)return
    setPending(true);report('')
    try{
      await api('groupAnswerMode',{session:sid,team:data.team,bindingId:data.bindingId,leader:data.leader,mode})
      await refresh(sid,true)
    }catch(e){report(e.message||'未能切换回答模式。')}
    finally{setPending(false)}
  }
  return box('at55-answers',
    box('at43c-display',span('','回答模式'),
      h('div',{className:'at43c-modes',role:'group','aria-label':'负责人回答模式'},
        ...choices.map(([mode,label,title])=>h('button',{type:'button',key:mode,title,
          className:'at9-link',disabled:pending,'aria-pressed':value.mode===mode,onClick:()=>choose(mode)},label)))),
    box('at9-subtle',pending?(ask==null?'正在切换…':'正在整理历史…'):value.mode==='auto'?'仅影响当前会话。快速和深度会优先使用模型支持的相应推理档位。':
      (choices.find(x=>x[0]===value.mode)?.[2]||'')+'。'+(value.effort?'已选档位 '+value.effort+'，以当前模型菜单为准。':'沿用当前推理档位。')),
    metrics?.tokens>0&&box('at9-subtle','上次输入 '+metrics.tokens.toLocaleString()+' Token'+
      (metrics.capacity?' · 占窗口 '+Math.round(metrics.tokens/metrics.capacity*100)+'%':'')+
      (metrics.cache!=null?' · 缓存读取 '+Math.round(metrics.cache/metrics.tokens*100)+'%':'')),
    metrics?.compression&&box(metrics.compression.success?'at9-subtle':'at9-error',compressionText17(metrics.compression)),
    policy&&h('details',null,h('summary',{className:'at9-subtle'},'自动整理 · 已设 '+policy.percent+'%'),
      box('at9-subtle',policy.provider+' / '+policy.model+' · 对使用此模型的团队和智能体预设生效。点击保存，重启 DSH 后应用。预留输出空间可能使整理提前。'),
      box('at9-links',...[60,70,80,85].map(n=>btn(n+'%'+(n===80?' 默认':''),()=>setThreshold(n),'at9-link',pending||saving||n===policy.percent)))),
    ask==null&&metrics?.seq!=null&&btn('整理主会话历史',()=>{confirm(metrics.seq);tell('');report('')},'at9-link',pending),
    ask!=null&&box('at9-subtle',ask!==metrics?.seq&&!pending?'会话已更新，请取消后重新确认。':
      '由 DSH 把部分旧消息整理为摘要，可能消耗模型用量并丢失细节。仅建议在长会话空闲时使用。',
      box('at9-links',btn('确认整理',compact,'at9-link',pending||ask!==metrics?.seq),
        btn('取消',()=>confirm(null),'at9-link',pending))),
    notice&&box('at9-subtle',notice),
    issue&&box('at9-error',issue))
}
