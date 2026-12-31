// 成员名称可在编辑器按团队实际分工修改。
const [orders,stock]=args.members
if(!stock)throw Error('请先启用两名执行成员')
phase('分别核对订单与库存')
const [a,b]=await parallel([
  ()=>agent({id:'A',member:orders,task:'核对订单行数 ORDER32，返回订单总数。范围 '+args.input}),
  ()=>agent({id:'B',member:stock,task:'核对库存行数 STOCK32，返回库存总数。范围 '+args.input})
])
const text=[a,b].join('\n')
if(/未核实|缺少回执|无法读取/u.test(text))return {status:'待核对',evidence:text}
phase('交叉检查')
const result=await agent({id:'C',member:orders,task:'汇总两份核对结果 JOIN32。核对数字和差异，缺少证据时标出待核对项。\n'+text.slice(0,3500)})
return {status:'已汇总',result}
