// 纯计算示例。输入 {"rows":[{"id":"A","amount":12},{"id":"A","amount":9},{"id":"B","amount":-1}]}
const rows=args.params?.rows
if(!Array.isArray(rows))throw Error('请传入含 rows 数组的 JSON')
phase('并行校验')
const [invalid,counts]=await parallel([
  ()=>rows.flatMap((r,i)=>!r?.id||!Number.isFinite(r.amount)||r.amount<0?[i+1]:[]),
  ()=>rows.reduce((m,r)=>m.set(r?.id,1+(m.get(r?.id)||0)),new Map())
])
phase('去重汇总')
const duplicates=[...counts].filter(([,n])=>n>1).map(([id])=>id)
return {rows:rows.length,invalid,duplicates,total:rows.reduce((s,r,i)=>s+(invalid.includes(i+1)||duplicates.includes(r.id)?0:r.amount),0)}
