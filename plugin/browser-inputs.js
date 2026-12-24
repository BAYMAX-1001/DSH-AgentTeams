import {extractDocument,supported,limit} from './document-text.js'
export {extractDocument}
import {field,need} from './store.js'
import {fingerprint,homeKey} from './workspace-knowledge.js'
import {repository,locations,homepage} from './browser-locations.js'
import {indexProject,readProjectText,projectTextChunks} from './project-index.js'
import {moduleSettings,selectedModules} from './browser-modules.js'
import {scanProject} from './browser-project.js'

const designName=/(设计|需求|规格|原型|架构|接口说明|方案|产品说明|design|requirements?|specification|(?:^|[^a-z])prd\b)/i
const testName=/(测试|用例|回归|test|cases?|regression|\.feature$)/i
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
export async function catalog(room,r,repo,{signal,refresh=false}={}){
  const root=repository(room,r,repo)
  const index=await indexProject(root,{db:room.db,scope:homeKey(r),signal,refresh})
  let feed=[],warning=''
  try{feed=await room.group.feed(r.session,r.bindingId)}
  catch{warning='交付中心暂时不可用，仍可使用本地资料或上传文件。'}
  const choices=[],seen=new Set()
  let inspected=0
  for(const m of feed.reverse()){
    if(m.deleted||!(m.kind==='reply'||m.mine||m.key.startsWith('a:')))continue
    for(const f of m.media||[]){
      const ordinal=m.fileVersions?.[f.index]
      if(!ordinal||!supported.test(f.name)||f.bytes>limit)continue
      const ref={key:m.key,run:m.run,version:m.version,index:f.index,ordinal}
      const test=testName.test(f.name)
      const first=!seen.has(f.name)
      seen.add(f.name)
      const choice={name:f.name,id:fingerprint(ref),ref,shared:m.kind!=='reply',group:'交付中心',ordinal,test,suggested:false}
      if(first&&!test&&inspected++<12){
        try{choice.suggested=relevance(f.name,await deliveryText(room,r,choice))}
        catch{choice.unverified=true}
      }
      choices.push(choice)
    }
  }
  const found=choices.some(c=>c.suggested)
  for(const s of index.files)if((s.kind==='doc'||s.kind==='test')&&(!s.binary||supported.test(s.name)&&s.size<=limit)){
    choices.push({name:s.name,id:fingerprint([root,s.name]),group:'代码仓库',test:s.kind==='test',
      suggested:!found&&s.kind==='doc'&&designName.test(s.name)})
  }
  return {choices,index,root,warning,count:index.stats.kinds.code||0,limited:!index.complete}
}
export async function repositoryDoc(index,name,signal){
  const file=index.files.find(f=>f.name===name&&(f.kind==='doc'||f.kind==='test'))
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
  const {choices,index,root,warning}=await catalog(room,r,repo,{signal})
  const settings=moduleSettings(room,r,index)
  need(p.revision===undefined||p.revision===settings.revision,'模块设置已变化，请重新识别')
  const modules=selectedModules(index,settings.paths)
  const url=homepage(p.url||'',true)
  const warnings=warning?[warning]:[]
  phase(30,'核对交付版本和上传文档')
  const refs=[],meta=[]
  let total=0
  for(const kind of ['design','tests']){
    const rows=p[kind]||[]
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
  const includeNames=meta.filter(x=>x.source==='代码仓库').map(x=>x.name)
  const scan=await scanProject(root,requirements,baseline,{index,signal,modules:modules??index.modules.map(m=>m.path),includeNames})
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
  return {refs,meta,repo,root,scan,mode,modules,revision:settings.revision,url}
}
