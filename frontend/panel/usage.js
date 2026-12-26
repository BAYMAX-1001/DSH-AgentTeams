function memberTokens(n){
  if(!Number.isFinite(n))return ''
  return (n>0&&n<100?'<0.01':Number((n/10000).toFixed(2)))+' 万 Token'
}
function Usage49({data}){
  const [open,toggle]=useState(false)
  const totals=new Map(),runs=new Set()
  let tokens=0,missing=0
  for(const p of data.projects){
    if(!p.run||!p.receipt||runs.has(p.run))continue
    runs.add(p.run)
    if(!totals.has(p.member))totals.set(p.member,{name:p.name||'原成员',count:0,tokens:0,unknown:0})
    const t=totals.get(p.member)
    t.count++
    const n=p.receipt.tokens
    if(Number.isFinite(n)&&n>=0){t.tokens+=n;tokens+=n}
    else{t.unknown++;missing++}
  }
  const main=data.mainUsage
  const known=Number.isFinite(main?.tokens)&&main.tokens>=0
  if(!runs.size&&!known&&!main?.missing)return null
  if(known)tokens+=main.tokens
  const count=memberTokens
  return h('section',{className:'at18-board at26-fields','aria-label':'本群成员用量'},
    toolHeading('chart','成员用量',open,()=>toggle(!open),'',span('at9-subtle',!known&&missing===runs.size?'待上报':count(tokens))),
    open&&h(React.Fragment,null,
      box('at9-row',span('at9-fill at9-ell','负责人 · 主会话'),span('at9-subtle',known?count(main.tokens):'待上报')),
      ...[...totals].sort((a,b)=>b[1].tokens-a[1].tokens).map(([id,t])=>
        h('div',{key:id,className:'at9-row'},span('at9-fill at9-ell',t.name+' · '+t.count+' 项'),
          span('at9-subtle',t.unknown===t.count?'待上报':count(t.tokens)))),
      box('at9-subtle','合计包含本群主会话和成员分工已上报的用量。',main?.missing?'主会话有 '+main.missing+' 次未上报。':'',
        missing?'另有 '+missing+' 项分工未上报。':'')))
}
