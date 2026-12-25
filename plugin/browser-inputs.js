import {createHash} from 'node:crypto'
import {extractDocument,supported,limit} from './document-text.js'
export {extractDocument}
import {field,need,Notice} from './store.js'
import {fingerprint,homeKey} from './workspace-knowledge.js'
import {repository,locations,homepage} from './browser-locations.js'
import {indexProject,readProjectText,projectTextChunks} from './project-index.js'
import {moduleSettings,selectedModules} from './browser-modules.js'
import {deliveryChoices,fileId,isExcluded,knowledgeChoices,readKnowledge,workspaceResourceRevision} from './workspace-resources.js'
import {resourceContext,scanResources} from './browser-resource-scan.js'
import {selectedContext} from './acceptance-materials.js'
import {designEvidence} from './browser-design.js'

const designName=/(设计|需求|规格|原型|架构|接口说明|方案|产品说明|design|requirements?|specification|(?:^|[^a-z])prd\b)/i
function relevance(name,body,scan){
  const sample=body.slice(0,12000)
  const terms=sample.match(/验收标准|接口定义|功能设计|交互设计|数据模型|业务流程|页面设计|测试范围|请求参数|返回字段|功能需求|需求分析|用户故事|产品需求|技术方案|API\s+specification|acceptance criteria|(?:GET|POST|PUT|PATCH|DELETE)\s+\/[a-z]/gi)||[]
  const linked=scan?.plan.design.resources.some(r=>sample.includes(r.list))
  const identified=designName.test(name)||designName.test(sample.slice(0,240))
  return linked||new Set(terms).size>=2||identified&&(terms.length>0||designName.test(name)&&/(设计|需求|接口|架构|方案|design|spec|prd)/i.test(name))
}
async function deliveryText(room,r,file){
  const request={...file.ref,team:r.team,session:r.session,bindingId:r.bindingId}
  const media=room.group.media
  const doc=await (file.shared?media.downloadShared(request):media.download(request))
  need(doc.name===file.name,'交付文件已变更')
  return extractDocument(file.name,Buffer.from(doc.data,'base64'))
}
export async function catalog(room,r,repo,{signal,refresh=false,explicit=false}={}){
  repo??=locations(room,r).repo
  const root=repository(room,r,repo)
  const index=await indexProject(root,{db:room.db,scope:homeKey(r),signal,refresh})
  const context=await resourceContext(room,r,index,repo,signal)
  const {settings,resourceSummary,pinned}=context
  let feed=[],warning=''
  try{feed=await deliveryChoices(room,r)}
  catch{warning='交付中心暂时不可用，仍可使用本地资料或上传文件。'}
  const choices=[],seen=new Set()
  let inspected=0
  const fixed=new Set([...settings.include,...pinned].map(x=>x.id))
  for(const choice of feed){
    if(!choice.supported||isExcluded(settings,choice)||fixed.has(choice.id))continue
    const first=!seen.has(choice.name)
    seen.add(choice.name)
    choice.suggested=false
    if(!explicit&&first&&!choice.test&&inspected++<12){
      try{choice.suggested=relevance(choice.name,await deliveryText(room,r,choice))}
      catch{choice.unverified=true}
    }
    choices.push(choice)
  }
  const found=choices.some(c=>c.suggested)
  for(const s of context.repos[0].index.files)if((s.kind==='doc'||s.kind==='test')&&(!s.binary||supported.test(s.name)&&s.size<=limit)){
    const id=fileId(index.root,s.name)
    if(fixed.has(id))continue
    choices.push({name:s.name,id,group:'代码仓库',test:s.kind==='test',
      suggested:!found&&s.kind==='doc'&&designName.test(s.name)})
  }
  return {choices,index,root,warning,count:context.repos[0].index.files.filter(f=>f.kind==='code').length,
    limited:context.repos.some(x=>!x.index.complete),resourceSummary,context,feed}
}
export async function repositoryDoc(index,name,signal,asTest=false){
  const file=index.files.find(f=>f.name===name&&(asTest||f.kind==='doc'||f.kind==='test'))
  need(file,'所选资料已变更，请重新识别')
  // The scanner collects assertions from the entire local text. Keep a
  // small preview here so many selected documents cannot crowd out code.
  const preview=112*1024
  if(file.size<=limit||file.binary){
    const text=await readProjectText(index.root,file,{signal,maxBytes:limit})
    return {text:text.slice(0,preview),hash:fingerprint(text),partial:text.length>preview}
  }
  let text=''
  for await(const chunk of projectTextChunks(index.root,file,{signal})){
    text+=chunk
    if(text.length>=preview)break
  }
  return {text:text.slice(0,preview),hash:fingerprint([file.version,text]),partial:true}
}
export async function collect(room,r,p,requirements,baseline,phase,signal){
  const repo=field(p.repo??locations(room,r).repo,128)
  const {choices,index,root,warning,context:available,feed}=await catalog(room,r,repo,{signal,explicit:p.selection!==undefined})
  const context=await selectedContext(room,r,available,p.selection,feed)
  const settings=moduleSettings(room,r,index)
  need(p.revision===undefined||p.revision===settings.revision,'模块设置已变化，请重新识别')
  const modules=selectedModules(index,settings.paths)
  const url=homepage(p.url||'',true)
  const warnings=warning?[warning]:[]
  phase(30,'核对交付版本和上传文档')
  const refs=[],meta=[]
  let total=0
  for(const kind of ['design','tests']){
    // Use pinned resources first. Extra suggestions are confined to the
    // selected code repository and never add unrelated chat attachments.
    const automatic=p.autoMaterials&&!context.settings.include.some(x=>!!x.test===(kind==='tests'))
    const priority=new Map((p.focusFiles||[]).map((id,i)=>[id,i]))
    const matches=automatic?choices.filter(c=>c.group==='代码仓库'&&(kind==='tests'?c.test:!c.test&&(c.suggested||priority.has(c.id))))
      .sort((a,b)=>(priority.get(a.id)??Infinity)-(priority.get(b.id)??Infinity)):[]
    if(matches.length>12)warnings.push((kind==='tests'?'原测试用例':'设计文档')+'自动引用前 12 份，可在项目资源中指定优先资料。')
    const rows=p[kind]||matches.slice(0,12).map(({id})=>({id}))
    need(Array.isArray(rows)&&rows.length<=12,'每类最多选取 12 份资料')
    for(const [ordinal,row] of rows.entries()){
      const label=(kind==='design'?'设计文档':'原测试用例')+'第 '+(ordinal+1)+' 份'
      phase(30,'读取'+label)
      need(row&&typeof row==='object','所选资料无效，请重新选择')
      let name,text,source,hash
      if(row.id){
        const file=choices.find(x=>x.id===row.id)
        need(file,'所选文件已变更，请刷新并重新选择')
        name=file.name;source=file.group
        phase(30,'读取'+label+' · '+name)
        if(file.ref){
          text=await deliveryText(room,r,file)
          source+=' · 第 '+file.ordinal+' 版'
        }else{
          const doc=await repositoryDoc(index,name,signal)
          text=doc.text;hash=doc.hash
          if(doc.partial)warnings.push('「'+name+'」较长，使用开头节选。')
        }
      }else{
        name=field(row.name,160);source='上传'
        need(!/[\\/\x00-\x1f]/.test(name)&&typeof row.data==='string'&&row.data.length<3e6,'上传文档无效')
        phase(30,'读取'+label+' · '+name)
        text=extractDocument(name,Buffer.from(row.data,'base64'))
      }
      need(text?.trim(),'文件为空或已移动，请重新选择')
      if(source!=='代码仓库')total+=Buffer.byteLength(text)
      need(total<=8*1024*1024,'上传和交付中心的资料合计超过 8 MB，请分批生成')
      refs.push({name:source+' / '+name,text,doc:kind==='design',test:kind==='tests'})
      meta.push({kind,name,source,id:row.id||'',hash:hash||fingerprint(text)})
    }
  }
  phase(38,'增量分析所选模块、接口与页面')
  const resourceInfo=await resourceMaterials(room,r,context,feed,signal)
  for(const doc of resourceInfo.materials){
    refs.push(doc.ref)
    meta.push(doc.meta)
  }
  if(resourceInfo.materials.length||context.repos.length>1)warnings.push(context.resourceSummary.text)
  if(resourceInfo.skipped)warnings.push(resourceInfo.skipped+' 份自动发现的用例为空、不可读或含敏感信息，未发送。')
  if(resourceInfo.materials.some(x=>x.ref.partial))warnings.push('部分项目资料较长，模型使用节选；请在预览中核对覆盖范围。')
  const includeNames=meta.filter(x=>x.source==='代码仓库').map(x=>x.name)
  const scan=await scanResources(context,requirements,baseline,{signal,modules:modules??index.modules.map(m=>m.path),includeNames})
  const evidence=new Map(scan.sources.filter(s=>s.doc||s.test).map(s=>[s.name,s.evidence]))
  for(const [i,item] of meta.entries())if(item.source==='代码仓库'&&evidence.has(item.name))
    refs[i].evidence=evidence.get(item.name)
  const hasCode=scan.sources.some(s=>!s.test&&!s.doc)
  need(hasCode||refs.length||url||requirements,'请至少选择源码模块、设计文档或用例，或填写需求、项目首页')
  const mode=hasCode?'source':url?'homepage':'manual'
  if(mode==='manual')warnings.push('当前仅有资料或需求，生成供人工核对的场景，不会执行浏览器操作。')
  if(mode==='homepage')warnings.push('未选择可用源码，仅能自动检查首页是否可见，其他场景需人工核对。')
  if(!index.complete)warnings.push('部分目录或文件未能读取，请核对项目索引，当前结果仅覆盖可读内容。')
  for(const [i,ref] of refs.entries())if(ref.doc&&!relevance(meta[i].name,ref.text,scan))
    warnings.push('「'+meta[i].name+'」未找到明确的项目接口或设计特征，请核对关联性。')
  scan.warnings=[...(scan.warnings||[]),...warnings]
  return {refs,meta,repo,root,scan,mode,modules,revision:settings.revision,url,resourceRevision:context.settings.version,
    resourceDigest:resourceInfo.digest,checkResources:context.check}
}

export async function resourceMaterials(room,r,context,feed,signal){
  const {settings,pinned,locked}=context
  const materials=[]
  if(!settings.version&&!context.explicit)return {materials}
  const notes=settings.include.some(c=>c.kind==='knowledge')?knowledgeChoices(room,r):[]
  const deliveries=settings.include.some(c=>c.kind==='delivery')?(feed??await deliveryChoices(room,r)):[]
  const preview=Math.floor(8*1024*1024/Math.max(1,pinned.length+settings.include.filter(x=>x.kind!=='file').length))
  let skipped=0
  const append=(item,source,text,hash=fingerprint(text),partial=false,evidence)=>{
    need(text?.trim(),'所选项目资料为空，请核对项目资源')
    const kind=item.test?'tests':'design'
    const name=item.name
    const cost=Math.min(preview,text.length,112*1024)
    const ref={name:source+' / '+name,text:text.slice(0,cost),doc:!item.test,test:!!item.test,auto:!!item.auto,partial:partial||text.length>cost}
    if(evidence)ref.evidence=evidence
    else if(text.length>cost){
      const parser=designEvidence(ref)
      parser.visit(text)
      ref.evidence=parser.finish()
    }
    materials.push({ref,meta:{kind,name,source,id:item.id,version:item.version,hash}})
  }
  for(const item of settings.include){
    signal?.throwIfAborted()
    if(item.kind==='knowledge'){
      const note=notes.find(n=>n.id===item.id&&n.version===item.version)
      need(note,'所选知识的版本或可见范围已变化，请在项目资源中重新选择')
      append({...note,test:item.test},note.group,readKnowledge(room,r,note))
    }else if(item.kind==='delivery'){
      const doc=deliveries.find(d=>d.supported&&d.id===item.id&&d.ordinal===item.ordinal)
      need(doc,'所选交付版本已变化，请在项目资源中重新选择')
      append({...doc,test:item.test},doc.group+' · 第 '+doc.ordinal+' 版',await deliveryText(room,r,doc))
    }
  }
  for(const item of pinned){
    signal?.throwIfAborted()
    try{
      const doc=await indexedMaterial(item,signal)
      if(item.auto&&!doc.text.trim()){skipped++;continue}
      append(item,item.group,doc.text,doc.hash,doc.partial,doc.evidence)
    }catch(e){
      signal?.throwIfAborted()
      if(item.auto&&['ESECRET','EBINARY','EACCES','EPERM','EBUSY'].includes(e?.code)){skipped++;continue}
      if(e instanceof Notice)throw new Notice('项目资源「'+item.name+'」读取失败，'+e.message)
      throw e
    }
  }
  need(workspaceResourceRevision(room,r)===settings.version,'项目资源已变化，请重新生成')
  return {materials,skipped,digest:fingerprint([locked,materials.map(x=>x.meta)])}
}

// Extract assertions from the whole document, even when only a short
// excerpt fits the model budget. Never import or run test scripts.
async function indexedMaterial(item,signal){
  const file=item.file
  const parser=designEvidence({name:item.name,test:item.test,doc:!item.test})
  const hash=createHash('sha256'),limitText=112*1024
  let text='',tail='',size=0
  function add(chunk){
    hash.update(chunk)
    size+=chunk.length
    if(text.length<limitText)text+=chunk.slice(0,limitText-text.length)
    const sample=tail+chunk,cut=Math.max(0,sample.length-512)
    parser.visit(sample,cut)
    tail=sample.slice(cut)
  }
  if(file.binary)add(await readProjectText(item.index.root,file,{signal,maxBytes:limit}))
  else for await(const chunk of projectTextChunks(item.index.root,file,{signal}))add(chunk)
  parser.visit(tail)
  return {text,hash:hash.digest('hex'),partial:size>text.length,evidence:parser.finish()}
}
