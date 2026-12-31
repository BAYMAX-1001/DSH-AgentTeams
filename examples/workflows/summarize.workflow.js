// 纯计算。不需要启动子智能体。
phase('统计交付')
const remaining=args.items.filter(item=>item.accepted!==true).map(item=>item.id)
log('待验收 '+remaining.length+' 项')
return {total:args.items.length,remaining}
