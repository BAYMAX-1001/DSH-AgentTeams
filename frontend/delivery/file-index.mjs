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
// Preserve the server ordinal for reads. History and "多版本" are scoped
// to the owning request, even when another request uses the same name.
const archiveCache82=new WeakMap()
function deliveryArchive82(data,index){
  const versions=deliveryIndex46(data),cached=archiveCache82.get(versions)
  if(cached?.index===index)return cached.files
  const folders=new Map()
  for(const [name,list] of versions)for(const edition of list){
    const {item}=edition
    if(index.messages.get(item.key)!==item)continue
    const job=item.run&&index.runs.get(item.run)
    const trusted=!item.run||job&&job.thread===item.thread&&(job.anchor||'r:'+job.run)===item.anchor&&
      (item.kind!=='reply'||job.member===item.agent)
    const owner=trusted&&index.owners.get(item.key)
    const prompt=owner&&!owner.prompt.deleted&&index.messages.get(owner.prompt.key)===owner.prompt?owner.prompt:null
    const plan=trusted&&!prompt&&item.anchor?.startsWith('w:')&&index.plans.get(item.anchor)
    const key=prompt?owner.anchor:plan?plan.anchor:'file:'+item.key
    if(!folders.has(key)){
      const ack=prompt?.delivery80
      const folder={key,prompt,title:prompt?.text||plan?.goal||'',closed:ack?.closed===true,
        pending:ack?.closed===false,time:prompt?.time||item.time,closedAt:ack?.closedAt}
      folders.set(key,{folder,files:new Map(),time:0})
    }
    const group=folders.get(key)
    group.time=Math.max(group.time,item.time||0)
    if(!group.files.has(name))group.files.set(name,[])
    group.files.get(name).push({...edition,folder:group.folder})
  }
  const files=[...folders.values()].sort((a,b)=>b.time-a.time).flatMap(group=>[...group.files])
  archiveCache82.set(versions,{index,files})
  return files
}
// A publication is a view of an immutable attachment. Neither the filename
// nor the ordinal used by DSH to authorise reads is changed here.
const publicationCache97=new WeakMap()
function publication97(name,request){
  const ext=name.match(/\.[^.]+$/)?.[0]||''
  const stem=name.slice(0,name.length-ext.length)
  const suffix=stem.match(/(?:[ _.-]+|(?<=[\u3400-\u9fff])|(?=[（(第]))[（(]?(?:v(?:ersion)?[ ._-]*(\d{1,6}(?:\.\d{1,6}){0,3})|第?\s*(\d{1,6}(?:\.\d{1,6}){0,3})\s*版)[)）]?$/iu)
  const base=suffix?.index?stem.slice(0,suffix.index).trimEnd():stem
  const tag=suffix?.[1]||suffix?.[2]
  const asked=/(?:生成|导出|输出|交付|写出|保存|提供|制作|整理|产出|create|export|generate|deliver|write)/i.test(request)
  const explicit=asked&&request.toLowerCase().includes(name.toLowerCase())
  const artifact=/调试|运行日志|过程记录|原始响应|执行证据|临时文件|(?:^|[-_. ])(?:debug|logs?|trace|evidence|stdout|stderr|snapshot|tmp|temp|raw|dump|cache)(?:[-_. ]|$)/i.test(base)
  if(artifact&&!explicit)return
  const report=/报告|简报|测试结果|验收结果|report/i.test(base)
  const cases=/测试用例|用例集|测试清单|(?:^|[-_. ])(?:test[-_ ]?)?cases?(?:[-_. ]|$)|测试场景|测试方案|用例/i.test(base)||/^\.feature$/i.test(ext)
  const design=/设计|架构|方案|原型|design|architecture/i.test(base)
  const docs=/需求|规格|接口文档|说明|手册|规范|清单|总结|指南|openapi|swagger|readme|requirements?|(?:^|[-_. ])prd$/i.test(base)
  const document=/^\.(?:md|markdown|mdown|mkdn?|docx?|pdf|pptx?|xlsx?|odt|ods|odp|rtf|feature)$/i.test(ext)
  const structured=/^\.(?:txt|html?|csv|tsv|json|ya?ml|xml|drawio|xmind|svg)$/i.test(ext)
  const format=asked&&ext.length>1&&request.toLowerCase().split(/[^a-z0-9]+/).includes(ext.slice(1).toLowerCase())
  if(!explicit&&!document&&!(structured&&(report||cases||design||docs||format)))return
  return {name:base+ext,base,ext,tag,category:report?'报告':cases?'测试用例':design?'设计文档':explicit||format?'指定交付':'文档'}
}
function formalArchive97(archive){
  if(publicationCache97.has(archive))return publicationCache97.get(archive)
  const files=new Map()
  for(const [name,items] of archive){
    const {folder}=items[0]
    const info=publication97(name,folder.title)
    if(!info)continue
    const key=JSON.stringify([folder.key,info.name])
    for(const entry of items){
      if(entry.item.mine)continue
      if(!files.has(key))files.set(key,[info.name,[]])
      files.get(key)[1].push({...entry,category:info.category,tag:info.tag})
    }
  }
  const result=[...files.values()]
  for(const [name,list] of result){
    const ext=name.match(/\.[^.]+$/)?.[0]||'',base=name.slice(0,name.length-ext.length)
    // Distinct filenames can carry explicit revisions. Feed time breaks
    // ties across names. Repeated exports of one revision stay distinct.
    list.sort((a,b)=>a.item.time-b.item.time||a.f.ordinal-b.f.ordinal||a.f.index-b.f.index)
    const reserved=new Set(list.map(v=>v.tag).filter(Boolean)),used=new Map()
    let next=1
    for(const v of list){
      while(reserved.has(String(next)))next++
      const tag=v.tag||String(next++)
      next=Math.max(next,parseInt(tag,10)+1)
      const repeat=(used.get(tag)||0)+1
      used.set(tag,repeat)
      v.displayName=list.length===1?v.f.name:base+'_v'+tag+(repeat>1?'_r'+repeat:'')+ext
    }
    list.reverse()
  }
  publicationCache97.set(archive,result)
  return result
}
const searchFields46={auto:'智能匹配',file:'文件名',author:'成员',message:'原消息',request:'原需求'}
function filterDeliveries46(all,query='',filter='all',field='auto'){
  const byEdition=(groups,test)=>groups.map(([name,list])=>[name,list.filter(test)])
    .filter(([,list])=>list.length)
  // Changing category must only narrow the results, never switch a
  // filename hit to a different file mentioned in the same message.
  const category=rows=>{
    if(filter==='many'){
      const multiple=new Set(all.flatMap(([,list])=>list.length>1?list:[]))
      return rows.filter(([,list])=>multiple.has(list[0]))
    }
    if(filter==='team'||filter==='mine')return byEdition(rows,({item})=>filter==='mine'?item.mine:!item.mine)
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
  for(const key of field==='auto'?['file','author','message','request']:[field]){
    const found=key==='file'?all.flatMap(([name,list])=>{
      const hits=matches(name)?list:list.filter(v=>matches(v.displayName)||matches(v.f.name))
      return hits.length?[[name,hits]]:[]
    }):
      byEdition(all,({item,folder})=>matches(key==='author'?item.name:key==='request'?folder?.title:item.text))
    if(found.length)return {groups:category(found),matched:key}
  }
  return {groups:[]}
}

// Trim the shared ends before computing a bounded longest common
// subsequence. Keep only changed lines, with their original line numbers.
function deliveryDiff82(before,after){
  if(before===after)return {added:0,removed:0,lines:[]}
  const split=text=>text?text.split(/\r\n?|\n/):[]
  const a=split(before),b=split(after)
  let start=0,endA=a.length,endB=b.length
  while(start<endA&&start<endB&&a[start]===b[start])start++
  while(start<endA&&start<endB&&a[endA-1]===b[endB-1]){endA--;endB--}
  const m=endA-start,n=endB-start
  if(m+n>8192||m*n>1000000)return null
  const width=n+1,table=new Uint16Array((m+1)*width)
  for(let i=m-1;i>=0;i--)for(let j=n-1;j>=0;j--){
    const k=i*width+j
    table[k]=a[start+i]===b[start+j]?1+table[k+width+1]:Math.max(table[k+1],table[k+width])
  }
  const lines=[]
  let i=0,j=0
  while((i<m||j<n)&&lines.length<160){
    const k=i*width+j
    if(i<m&&j<n&&a[start+i]===b[start+j]){i++;j++;continue}
    const remove=i<m&&(j===n||table[k+width]>=table[k+1])
    const at=start+(remove?i++:j++)
    lines.push({remove,number:at+1,text:(remove?a:b)[at]})
  }
  return {removed:m-table[0],added:n-table[0],lines}
}

export { edition46, deliveryGroups46, deliveryIndex46, filterDeliveries46, searchFields46, deliveryArchive82, deliveryDiff82, formalArchive97 }
