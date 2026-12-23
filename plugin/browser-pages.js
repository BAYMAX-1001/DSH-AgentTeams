import {GenerationLimit,ResponseFormatError} from './team-generation.js'
import {interpret,PlanFormatError} from './browser-scenarios.js'

// A page is an independent request, not a fragment of JSON. Keep the global
// candidate IDs intact and validate each page against its own scope.
const size=p=>p.cases.length+p.custom.length+p.miniPages.length
function partition(page,n){
  const slice=(items,i)=>items.slice(Math.ceil(i*items.length/n),Math.ceil((i+1)*items.length/n))
  const parts=Array.from({length:n},(_,i)=>({
    cases:slice(page.cases,i),custom:slice(page.custom,i),miniPages:slice(page.miniPages,i)
  }))
  // Singletons in different lists can otherwise all land on the left.
  if(n===2&&!size(parts[1])&&size(page)>1){
    const key=Object.keys(parts[0]).find(k=>parts[0][k].length)
    parts[1][key].push(parts[0][key].pop())
  }
  return parts
}

function review(page,names){
  // No executable permissions or assertions are inferred from an incomplete
  // answer. These source-backed drafts only appear under manual review.
  const reason='模型未给出完整场景，已按源码保留草稿，需人工核对'
  const manual=[
    ...page.cases.map(c=>({layer:c.layer,target:c.root||'首页',title:c.label,expected:c.expected,steps:[c.label],reason})),
    ...page.custom.map(c=>({layer:'API',target:c.root,title:'核对接口约定',steps:c.methods,expected:'核对请求参数与业务响应',reason})),
    ...page.miniPages.map(name=>({layer:'小程序',target:name,title:'核对小程序页面',steps:['在小程序环境打开页面'],expected:'按设计资料核对控件与交互',reason}))
  ]
  if(!manual.length)manual.push({layer:'业务',title:names.join('、'),steps:['对照设计文档检查实现'],expected:'核对业务要求',reason})
  return {automatic:new Map(),manual,duplicates:0,notes:[],drafts:manual.length}
}

export async function generatePages({page,names,request,verify,phase}){
  const parts=partition(page,Math.max(1,Math.ceil(page.cases.length/8),Math.ceil(page.custom.length/12),Math.ceil(page.miniPages.length/16)))
  const results=[]
  let splits=0,misses=0
  async function visit(part,path,start,end,depth=0,brief=false){
    verify()
    const prefix='分段 '+path
    const done=result=>{
      misses=result.drafts?misses+1:0
      results.push(result)
    }
    // Bound recursive retries on a permanently exhausted provider. Still
    // attempt every new top-level page, even within the same module.
    if(depth&&misses>=2)return done(review(part,names))
    const progress=(fraction,message,attempt)=>phase(start+(end-start)*fraction,message,prefix,attempt)
    let correction=''
    for(let attempt=1;attempt<=2;attempt++){
      verify()
      const label=correction?'模型正在纠正格式':brief?'正在生成单项精简用例':depth?'正在分段生成用例':'负责人模型正在设计测试场景'
      progress(correction?0.6:0,label,attempt)
      try{
        let receiving=false
        const reply=await request(part,{depth,brief,correction},()=>{
          if(!receiving)progress(correction?0.74:0.24,'接收模型返回的用例',attempt)
          receiving=true
        })
        verify()
        progress(correction?0.9:0.48,'校验用例字段和执行范围',attempt)
        const result=interpret(part,reply)
        if(correction)result.notes.unshift(prefix+' · '+correction+'，已自动纠正。')
        return done(result)
      }catch(e){
        verify()
        if(e instanceof GenerationLimit){
          if(brief)return done(review(part,names))
          splits++
          progress(0.25,'正在自动细分，已完成的用例会保留',attempt)
          if(size(part)<=1)return visit(part,path,start,end,depth+1,true)
          const [left,right]=partition(part,2),middle=(start+end)/2
          await visit(left,path+'.1',start,middle,depth+1)
          return visit(right,path+'.2',middle,end,depth+1)
        }
        if(!(e instanceof PlanFormatError||e instanceof ResponseFormatError)||attempt===2)throw e
        correction=e.message
      }
    }
  }
  for(const [i,part] of parts.entries())await visit(part,String(i+1),i/parts.length,(i+1)/parts.length)
  return {results,splits}
}
