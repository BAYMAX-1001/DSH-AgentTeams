function DeliveryCenter({sid,data}){
  // Opening the host preview unmounts the team pane. Keep only the
  // selection and filters in this live room, never the fetched bytes.
  const view=display43(sid,data),initial=view?.files46
  const [open,toggle]=useState(initial?.open||false),[query,search]=useState(initial?.query||''),[filter,show]=useState(initial?.filter||'all')
  const [picked,select]=useState(initial?.picked||null),[take,more]=useState(initial?.take||8)
  const [field,setField]=useState(initial?.field||'auto')
  onLayout(()=>{if(view)view.files46={open,query,filter,field,picked,take}},[view,open,query,filter,field,picked,take])
  if(!scope43(sid,data))return null
  const all=deliveryIndex46(data)
  const filtered=!!query.trim()||filter!=='all'
  const {groups,matched}=filterDeliveries46(all,query,filter,field)
  const reset=()=>{more(8);select(null)}
  const card=([name,versions])=>{
    const expanded=picked?.name===name
    // Pin a concrete source, independent of list order or new arrivals.
    const choice=expanded&&versions.find(v=>v.id===picked.id)
    const {item,f}=choice||versions[0]
    const pick=id=>select({name,id})
    return h('div',{key:name,className:'at46-file'},
      h('button',{type:'button',className:'at9-link at9-row at46-name','aria-expanded':expanded,title:name,
        onClick:()=>expanded?select(null):pick(versions[0].id)},
        glyph(raster(f)?'image':/\.[ct]sv$/i.test(name)?'sheet':'file'),
        span('at9-fill',h('strong',{className:'at9-ell'},name),
          !expanded&&h('small',{className:'at9-subtle at9-ell'},'第 '+f.ordinal+' 版 · '+item.name+' · '+format(item.time))),
        versions.length>1&&span('at9-count',versions.length+' 版'),glyph(expanded?'down':'chev')),
      expanded&&box('at26-fields at46-selected',
        !choice&&h('div',{className:'at9-subtle',role:'status'},'所选版本已失效，请重新选择。'),
        versions.length>1||!choice?opts([...(!choice?[['','选择版本']]:[]),...versions.map(v=>[v.id,
          '第 '+v.f.ordinal+' 版 · '+v.item.name+' · '+format(v.item.time)])],choice?.id||'',pick,'选择 '+name+' 的版本'):
          box('at9-subtle','第 '+f.ordinal+' 版 · '+item.name+' · '+format(item.time)),
        choice&&box('at9-subtle',bytes(f.bytes)+' · '+roundExcerpt37(messageText(item))),
        choice&&h(DeliveryList,{key:choice.id,sid,team:data.team,bindingId:data.bindingId,owner:item.key,
          revision:item.version,files:[f],tools:h(React.Fragment,null,
            btn('定位来源',()=>locate43(sid,data,item.key),'at9-link at46-locate'),
            h(GroupMenu,{sid,data,item,edition:f}))})))
  }
  return h('section',{className:'at18-board at26-fields at46-center','aria-label':'交付中心'},
    toolHeading('folder','交付中心',open,()=>toggle(!open),'at46-toggle',span('at9-count',filtered?groups.length+' / '+all.length:all.length)),
    open&&box('at26-fields',
      !all.length&&!filtered?box('at9-subtle','本群还没有共享文件。群内上传和成员交付的文件会显示在这里。'):
      h(React.Fragment,null,
        box('at46-search',
          h('input',{type:'search','aria-label':'搜索共享文件',placeholder:field==='auto'?'搜索文件名、成员或原消息':'搜索'+searchFields46[field],value:query,
            onChange:e=>{search(e.target.value);reset()}}),
          opts(Object.entries(searchFields46),field,value=>{setField(value);reset()},'搜索范围')),
        box('at46-filters',...Object.entries({all:'全部',team:'团队交付',mine:'我上传的',many:'多版本'}).map(([id,label])=>
          h('button',{type:'button',className:'at9-link',key:id,'aria-pressed':filter===id,onClick:()=>{show(id);reset()}},label))),
        filtered&&box('at9-row',
          h('span',{className:'at9-subtle at9-fill',role:'status'},!groups.length?'没有匹配的文件。':
            (matched?searchFields46[matched]+'匹配 · ':'')+groups.length+' 个文件'),
          btn('清除筛选',()=>{search('');show('all');setField('auto');reset()},'at9-link'))),
      data.workspaceId&&h(QaDeliveries,{sid,data,hidden:filtered}),
      ...groups.slice(0,take).map(card),
      groups.length>take&&btn('查看更多 · 还有 '+(groups.length-take)+' 个文件',()=>more(take+8),'at9-link')))
}
