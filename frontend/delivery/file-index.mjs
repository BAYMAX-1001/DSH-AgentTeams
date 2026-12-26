// Only original attachments receive an ordinal. References in a
// leader summary and later forwarding receipts are not new versions.
function edition46(item,f){
  const ordinal=item.fileVersions?.[f.index]
  if(item.deleted||!Number.isSafeInteger(ordinal)||ordinal<1||!f.name||
    !(item.kind==='reply'||item.mine||item.key.startsWith('a:')))return
  return {...f,key:item.key,version:item.version,run:item.run,author:item.name,ordinal,shared:item.kind!=='reply'}
}
function deliveryGroups46(items){
  const groups=new Map()
  for(let i=items.length-1;i>=0;i--){
    const item=items[i]
    if(item.deleted||!item.media?.length)continue
    for(let j=item.media.length-1;j>=0;j--){
      const f=edition46(item,item.media[j])
      if(!f)continue
      const name=f.name.normalize('NFC')
      if(!groups.has(name))groups.set(name,[])
      const id=JSON.stringify([f.key,f.run,f.index,f.version,f.ordinal])
      groups.get(name).push({id,item,f})
    }
  }
  return [...groups]
}
// Only cache the source versions. Queries, selected files and downloads
// remain local to the user interface and never enter this cache.
const deliveryCache46=new WeakMap()
function deliveryIndex46(data){
  const cached=deliveryCache46.get(data)
  if(cached&&cached.group===data.group&&cached.count===data.group.length)return cached.versions
  const versions=deliveryGroups46(data.group)
  deliveryCache46.set(data,{group:data.group,count:data.group.length,versions})
  return versions
}
const searchFields46={auto:'智能匹配',file:'文件名',author:'成员',message:'原消息'}
function filterDeliveries46(all,query='',filter='all',field='auto'){
  const byEdition=(groups,test)=>groups.map(([name,list])=>[name,list.filter(({item})=>test(item))])
    .filter(([,list])=>list.length)
  // Changing category must only narrow the results, never switch a
  // filename hit to a different file mentioned in the same message.
  const category=rows=>{
    if(filter==='many'){
      const multiple=new Set(all.filter(([,list])=>list.length>1).map(([name])=>name))
      return rows.filter(([name])=>multiple.has(name))
    }
    if(filter==='team'||filter==='mine')return byEdition(rows,item=>filter==='mine'?item.mine:!item.mine)
    return rows
  }
  const normal=s=>(s||'').normalize('NFKC').toLowerCase()
  const words=normal(query).trim().split(/\s+/)
  if(!words[0])return {groups:category(all)}
  const matches=value=>{
    const text=normal(value)
    return words.every(word=>text.includes(word))
  }
  // A single reply may name every file in the batch.
  for(const key of field==='auto'?['file','author','message']:[field]){
    const found=key==='file'?all.filter(([name])=>matches(name)):
      byEdition(all,item=>matches(key==='author'?item.name:item.text))
    if(found.length)return {groups:category(found),matched:key}
  }
  return {groups:[]}
}

export { edition46, deliveryGroups46, deliveryIndex46, filterDeliveries46, searchFields46 }
