// DSH 工作流脚本体。宿主传入已批准的两项复核及后续汇总票据。
phase('并行核对')
const results=await parallel([
  ()=>agent(args.orders,{label:'核对订单'}),
  ()=>agent(args.stock,{label:'核对库存'})
])
if(results.some(value=>value!=='ok'))throw Error('有成员未完成核对，停止汇总')
phase('汇总')
if(await agent(args.summary,{label:'汇总核对结果'})!=='ok')throw Error('汇总失败')
return {reviewed:results.length,summarized:true}
