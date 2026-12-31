// 输入 {"files":["报价单.md","采购清单.md","汇总.md"]}
const files=args.params?.files
if(!Array.isArray(files)||!files.length||files.length>12||files.some(x=>typeof x!=='string'||!x.trim()))throw Error('请输入 1 到 12 个文件名')
if(args.members.length<2)throw Error('需要两名不同的复核成员')
phase('逐文件读档与复核')
const results=await pipeline(files.map((file,i)=>({file,i})),
  async ({file,i})=>await agent({id:'read_'+i,member:args.members[i%2],task:'仅读取工作区文件「'+file+'」，列出金额及原文位置。若未能读全，请以“需补充”开头。'}),
  async (summary,{file,i})=>{
    if(summary.includes('需补充'))return {file,review:'需补充',summary}
    const review=await agent({id:'check_'+i,member:args.members[1-i%2],task:'只读复核「'+file+'」。逐项核对以下提取结果和来源，指出差异。'+summary.slice(0,3400)})
    return {file,review}
  })
phase('汇总差异')
return {needsInput:results.filter(r=>r.review==='需补充').map(r=>r.file),results}
