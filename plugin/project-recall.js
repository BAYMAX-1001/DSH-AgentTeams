import {queryTerms} from './project-locator.js'

// Strip request verbs and resource types before making Chinese pairs. Otherwise
// “核对退款设计文档” and “登录设计文档” mostly agree on the wrong words.
const boilerplate=/知识库|工作区|历史交付|团队记忆|项目资料|设计文档|设计稿|需求文档|验收说明|项目|设计|原型|文档|文稿|资料|交付|历史|最新|上次|之前|最近|附件|文件|已有|相关|说明|规则|方案|流程|要求|约定|规范|口径|内容|结论|标准|问题|任务|团队|经验|代码|源码|仓库|接口|实现|前端|后端|页面|模块|功能|业务|逻辑|验收|回归|测试|用例|核对|核实|复核|验证|检查|查询|查阅|搜索|检索|看看|参考|查看|读取|查找|找出|比对|比较|梳理|汇总|继续|排查|改造|修复|分析|定位|更新|修改|调整|生成|编写|整理|结合|对照|根据|基于|关于|请问|帮我|帮忙|需要|如何|怎么|是否|一下|本次|本轮|这份|上一份|刚才|刚写|刚生成|你好|谢谢|[请的和与及在从按]/g
const ignore=/^(?:md|txt|docx?|xlsx?|csv|pdf|png|jpeg|jpg|json|yaml|html|ts|js|py|css|design|docs?|document|spec|requirements?|knowledge|history|delivery|please|read|find|search|compare|the|and|for|with|from|this|what|how|check|review|project|repo|code|files?|source|fix|build|frontend|backend|service|controller|api|page|tests?)$/
const normalize=s=>s.normalize('NFKC').replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase()
const design=/设计|原型|规格|需求|design|requirements?|\bprd\b/i
const clip=(s,n)=>s.slice(0,n).replace(/[\uD800-\uDBFF]$/,'')

export function recallRanker(request,memo,allowedKeys){
  const query=normalize(request.slice(0,4000)),subject=query.replace(boilerplate,' ')
  const keys=queryTerms(subject).filter(k=>!ignore.test(k)&&(!allowedKeys||allowedKeys.has(k)))
  const wantsDesign=design.test(query)
  // Aliases come from the same curated bilingual vocabulary as group_project.
  // Match Latin identifiers as whole words (e.g. pay is not payroll).
  function match(value){
    const text=value.normalize('NFKC').toLowerCase()
    const words=new Set(normalize(value).match(/[a-z][a-z0-9]+/g))
    let score=0,at=-1,best=0
    for(const key of keys){
      if(/^[a-z]/.test(key)&&!words.has(key))continue
      const pos=text.indexOf(key)
      if(pos<0)continue
      const weight=query.includes(key)?Math.min(8,key.length)+2:3
      score+=weight
      if(weight>best){best=weight;at=pos}
    }
    return {score,at}
  }
  function rank(title,body='',pinned=false){
    const name=normalize(title),stem=name.replace(/\.[a-z0-9]+$/,'')
    const exact=name.length>=2&&(name===query||name!==stem&&query.includes(name))
    const named=exact||stem.length>=3&&query.includes(stem)
    const heading=match(title),content=match(body)
    const subjectMatch=heading.score||content.score
    if(!pinned&&!exact&&!subjectMatch&&!(named&&!keys.length))return {score:0}
    const score=(pinned?10000:0)+(named?250:0)+heading.score*5+content.score+(wantsDesign&&design.test(name)?12:0)
    const reason=pinned?'手动指定':named?'点名资料':heading.score?'标题匹配':'正文匹配'
    return {score,at:content.at,reason}
  }
  function passage(text,limit){
    if(text.length<=limit)return text
    const {at}=match(text)
    let start=Math.max(0,Math.min(at-Math.floor(limit/4),text.length-limit))
    if(/[\uDC00-\uDFFF]/.test(text[start]))start--
    return clip(text.slice(start),limit)
  }
  return {keys,rank:memo?memo(rank):rank,passage}
}
