// 缺少写入回执时只核对，不能再次写入。
phase('检查交付证据')
if(!args.received){
  const checked=await agent(args.inspect,{label:'核对已有记录'})
  return {status:checked==='ok'?'review':'blocked'}
}
if(!args.approved)return {status:'waiting'}
phase('验收交付')
return {status:await agent(args.accept,{label:'核验交付'})==='ok'?'verified':'blocked'}
