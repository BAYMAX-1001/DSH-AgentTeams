import {extractDocument,supported,limit} from './document-text.js'
export {extractDocument}
import {field,need} from './store.js'
import {fingerprint} from './workspace-knowledge.js'
import {repository,locations} from './browser-locations.js'
import {scanProject} from './browser-project.js'

const designName=/(设计|需求|规格|原型|架构|接口说明|方案|产品说明|design|requirements?|specification|(?:^|[^a-z])prd\b)/i
const testName=/(测试|用例|回归|test|cases?|regression|\.feature$)/i
function relevance(name,body,scan){
  const sample=body.slice(0,12000)
  const terms=sample.match(/验收标准|接口定义|功能设计|交互设计|数据模型|业务流程|页面设计|测试范围|请求参数|返回字段|功能需求|需求分析|用户故事|产品需求|技术方案|API\s+specification|acceptance criteria|(?:GET|POST|PUT|PATCH|DELETE)\s+\/[a-z]/gi)||[]
  const linked=scan.plan.design.resources.some(r=>sample.includes(r.list))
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
const codeCount=scan=>scan.sources.filter(s=>!s.test&&!s.doc).length
export async function catalog(room,r,repo,requirement='',baseline){
  const root=repository(room,r,repo)
  const [scan,feed]=await Promise.all([scanProject(root,requirement,baseline),room.group.feed(r.session,r.bindingId)])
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
        try{choice.suggested=relevance(f.name,await deliveryText(room,r,choice),scan)}
        catch{choice.unverified=true}
      }
      choices.push(choice)
    }
  }
  const found=choices.some(c=>c.suggested)
  for(const s of scan.sources)if(s.doc||s.test){
    choices.push({name:s.name,id:fingerprint([root,s.name]),group:'代码仓库',test:s.test,
      suggested:!found&&s.doc&&relevance(s.name,s.text,scan)})
  }
  return {choices,scan,root,count:codeCount(scan),limited:scan.plan.limited}
}
export async function collect(room,r,p,requirements,baseline,phase){
  const repo=field(p.repo??locations(room,r).repo,128)
  const {choices,scan,root}=await catalog(room,r,repo,requirements,baseline)
  scan.warnings=[]
  need(codeCount(scan)>0,'所选目录没有识别到项目源码，请选择包含前后端代码的 DSH 工作区')
  phase(30,'核对交付版本和上传文档')
  const refs=[],meta=[]
  let total=0
  for(const kind of ['design','tests']){
    const rows=p[kind]||[]
    need(Array.isArray(rows)&&rows.length<=12,'每类最多选取 12 份资料')
    need(kind!=='design'||rows.length,'请选择交付中心中的设计文档，或上传设计文档')
    for(const [index,row] of rows.entries()){
      const label=(kind==='design'?'设计文档':'原测试用例')+'第 '+(index+1)+' 份'
      phase(30,'读取'+label)
      need(row&&typeof row==='object','所选资料无效，请重新选择')
      let name,text,source
      if(row.id){
        const file=choices.find(x=>x.id===row.id)
        need(file,'所选文件已变更，请刷新并重新选择')
        name=file.name;source=file.group
        phase(30,'读取'+label+' · '+name)
        if(file.ref){
          text=await deliveryText(room,r,file)
          source+=' · 第 '+file.ordinal+' 版'
        }else text=scan.sources.find(s=>s.name===name)?.text
      }else{
        name=field(row.name,160);source='上传'
        need(!/[\\/\x00-\x1f]/.test(name)&&typeof row.data==='string'&&row.data.length<3e6,'上传文档无效')
        phase(30,'读取'+label+' · '+name)
        text=extractDocument(name,Buffer.from(row.data,'base64'))
      }
      need(text?.trim(),'文件为空或已移动，请重新选择')
      total+=Buffer.byteLength(text)
      need(total<=8*1024*1024,'选中的文档合计超过 8 MB，请分批生成')
      if(kind==='design'&&!relevance(name,text,scan))scan.warnings.push('「'+name+'」未找到明确的项目接口或设计特征，请核对关联性。')
      refs.push({name:source+' / '+name,text,doc:kind==='design',test:kind==='tests'})
      meta.push({kind,name,source,id:row.id||'',hash:fingerprint(text)})
    }
  }
  return {refs,meta,repo,root,scan}
}
