function QaApproval({sid,data,id}){
  const [slot,place]=useState(null)
  onLayout(()=>{
    const key=JSON.stringify([sid,id])
    const update=()=>place(qaReviewSlots.get(key)||null)
    update()
    changes.addEventListener('qa-slot',update)
    return ()=>changes.removeEventListener('qa-slot',update)
  },[sid,id])
  const [state,set]=useState(null),[busy,lock]=useState(false),[error,warn]=useState(''),[rev,reload]=useState(0)
  const [advice,write]=useState(''),[focus,target]=useState(null),editor=useRef(null)
  const edit=key=>{
    target(key)
    requestAnimationFrame(()=>{editor.current?.focus({preventScroll:true});editor.current?.scrollIntoView({block:slot?'center':'nearest'})})
  }
  const call=(op,params)=>api('browserCheck',{...scope72(sid,data),id,op,...params})
  useEffect(()=>{
    let dead=false,timer
    const poll=async()=>{
      try{
        const next=await call('generation')
        if(dead)return
        set(next)
        if(next.revisionError){
          target(next.revisionError.focus||'')
          write(next.revisionError.feedback)
        }
        if(!next.error&&(!next.plan||next.proposal?.automatic))timer=setTimeout(poll,1200)
      }catch(e){if(!dead){warn(e.message);refresh(sid,true)}}
    }
    poll()
    return ()=>{dead=true;clearTimeout(timer)}
  },[id,rev])
  const submit=async op=>{
    if(busy)return
    lock(true);warn('')
    try{
      const revising=op==='reviseDraft'
      await call(op,{confirmed:op==='acceptDraft'||op==='finishCases',hash:state?.plan?.hash,...revising&&{feedback:advice.trim(),focus}})
      if(op==='finishCases')changes.dispatchEvent(new CustomEvent('delivery72',{detail:{sid}}))
      if(revising||op==='restoreDraft'){
        target(null);write('')
        set({revising,proposal:state.proposal,message:revising?'正在按意见修订用例…':'正在恢复上一稿…'})
        reload(x=>x+1)
      }else refresh(sid,true)
    }catch(e){warn(e.message)}
    finally{lock(false)}
  }
  const p=state?.proposal,plan=state?.plan,d=plan?.design
  const readOnly=p?.access==='read'
  const review=state?.review,diff=review?.diff
  const rows=d?[...d.cases,...(d.manual||[]).map((c,i)=>({...c,id:'M-'+(i+1),manual:true}))]:[]
  const byId=new Map(rows.map(c=>[c.id,c])),prior=new Map((review?.previous||[]).map(c=>[c.id,c]))
  const title=c=>[c.id,c.manual||!c.key?'人工核对':c.layer,c.label||c.title,c.root||c.target].filter(Boolean).join(' · ')
  const display=(c,kind,allowEdit=false)=>h('div',{key:c.id,className:kind},
    box('at9-row',h('b',{className:'at9-fill'},title(c)),allowEdit&&btn('提意见',()=>edit(c.id),'at9-link',busy)),
    ...(c.steps||[]).map((step,j)=>h('div',{key:j},(j+1)+'. '+step)),
    c.goal&&c.goal!==c.expected&&box('at9-subtle','场景目标 · '+c.goal),
    box('at9-subtle',(c.key?'自动断言 · ':'预期 · ')+(c.expected||c.reason)))
  if(slot&&!d&&!state?.error&&!error)return createPortal(
    box('at9-row',span('at9-fill',''),btn('取消本次准备',()=>submit('dismissDraft'),'at9-link',busy)),slot)
  const reviewCard=h('section',{className:'at73-draft','aria-label':'主会话验收确认'},
    box('at9-row',h('strong',{className:'at9-fill'},(state?.revising?'正在修订用例 · ':'验收用例 · ')+(p?.name||'测试工程师')),
      !d&&!state?.error&&span('at9-subtle',(state?.percent||0)+'%'),
      btn('取消本次准备',()=>submit('dismissDraft'),'at9-link',busy)),
    error&&box('at9-error',error,btn('刷新',()=>{warn('');reload(x=>x+1)},'at9-link',busy)),
    state?.error?h('div',{role:'alert',className:'at9-error'},state.error):
      !d?box('at26-fields',h('progress',{max:100,value:state?.percent||0}),span('at9-subtle',state?.message||'正在读取资料…')):
      h(React.Fragment,null,
        box('at9-subtle',(p.casesOnly?'仅生成文档，不执行测试':p.url+' · '+(p.mode==='paired'?'配对 Chrome':'隔离 Chrome'))+' · '+plan.hash.slice(0,8)),
        p.replace&&box('at9-error','确认后将替换另一主会话的验收授权。历史记录仍在原会话。'),
        !p.casesOnly&&p.mode==='paired'&&box('at9-subtle','启动后请在扩展内核对并允许本次连接。'),
        state.autoError&&box('at9-error',state.autoError),
        box('at76-files',h(QaFile,{sid,data,id,doc:'cases',hash:plan.hash,text:state.cases}),
          h(QaFile,{sid,data,id,doc:'design',hash:plan.hash,text:state.design})),
        d.questions?.length>0&&box('at9-subtle','关联问题 · '+d.questions.join('、')),
        review&&box('at75-advice',
          box('at9-row',h('strong',{className:'at9-fill'},'修订完成 · 等你确认'),
            btn('恢复上一稿',()=>submit('restoreDraft'),'at9-link',busy||focus!==null)),
          h(QaFile,{sid,data,id,doc:'previous',hash:plan.hash,text:review.markdown}),
          box('at9-subtle',(review.focus||'整套用例')+' · '+review.feedback),
          h('details',null,h('summary',null,'对比上一稿 · 新增 '+diff.added.length+' · 修改 '+diff.changed.length+' · 移除 '+diff.removed.length),
            ...diff.changed.map(({from,to})=>box('at52-case','修改前',display(prior.get(from),'at75-prior'),'修改后',display(byId.get(to),'at75-new'))),
            ...diff.added.map(key=>box('at52-case','新增',display(byId.get(key),'at75-new'))),
            ...diff.removed.map(key=>box('at52-case','移除',display(prior.get(key),'at75-prior'))))),
        h('details',null,h('summary',null,'预览用例 · 接口 '+d.cases.filter(c=>c.layer==='API').length+' · 页面 '+d.cases.filter(c=>c.layer==='UI').length+' · 人工 '+(d.manual?.length||0)),
          box('at9-subtle','资料 · '+[...d.docs,...d.tests].map(x=>x.path).join('、')),
          ...d.notes.map((s,i)=>h('p',{key:i},s)),
          ...rows.map(c=>display(c,'at52-case',!p.automatic))),
        !p.automatic&&focus!==null&&box('at75-advice',
          box('at9-row',h('strong',{className:'at9-fill'},focus&&byId.has(focus)?'重点修改 · '+title(byId.get(focus)):'给整套用例提意见'),
            focus&&btn('改为整套反馈',()=>edit(''),'at9-link',busy)),
          state.revisionError&&h('div',{role:'alert',className:'at9-error'},'已保留原稿。'+state.revisionError.message),
          h('textarea',{ref:editor,'aria-label':'用例修改意见',maxLength:2000,disabled:busy,value:advice,rows:3,
            placeholder:'例如，补上空结果和跨页导出的检查，分别写清接口返回值和页面预期。',onChange:e=>write(e.target.value),
            onKeyDown:e=>e.stopPropagation()}),
          box('at9-subtle','测试成员将结合原资料和意见重新生成整套用例。修订后等你确认，暂不执行。'),
          box('at9-row',span('at9-subtle at9-fill',advice.length+' / 2000'),
            btn('取消修改',()=>{write('');target(null)},'at9-link',busy),
            btn('按意见修订',()=>submit('reviseDraft'),'at9-primary',busy||!advice.trim()))),
        p.automatic?box('at9-subtle',p.casesOnly?'正在交付用例文档…':'已获本次执行授权，正在核对版本并交给测试成员…'):focus===null&&h(React.Fragment,null,
          box('at9-subtle',p.casesOnly?'确认后可在交付中心预览用例和设计依据。':d.cases.length?(readOnly?'仅读取，跳过写入用例':'仅创建、修改和清理本轮测试数据')+'，保留脱敏记录与关键截图。':'本次只有人工项，未发起浏览器操作。'),
          box('at9-row at75-buttons',btn('提修改意见',()=>edit(''),'at9-action',busy),
            p.casesOnly?btn('确认并交付用例',()=>submit('finishCases'),'at9-primary',busy):
            d.cases.length>0&&btn('确认并交给测试成员执行',()=>submit('acceptDraft'),'at9-primary',busy)))))
  return slot?createPortal(reviewCard,slot):reviewCard
}
