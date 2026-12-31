// 输入 {"file":"说明.md","first":"安装","second":"使用"}
const {file,first,second}=args.params||{}
if(!file||!first||!second||first===second||args.members.length<2)throw Error('请指定一个文件和两个不同的章节，并启用至少两名成员')
phase('只读检查')
const check=await agent({id:'inspect',member:args.members[0],task:'仅读取「'+file+'」，确认「'+first+'」与「'+second+'」是互不重叠且唯一的章节。确认时只回复“可分区”，否则说明原因。'})
if(check.trim()!=='可分区')return {status:'停止修改',check}
phase('分区编辑')
const edits=await parallel([first,second].map((title,i)=>()=>agent({
  id:'edit_'+i,member:args.members[i],task:'先完整读取「'+file+'」，只在「'+title+'」章节内校对错别字。使用局部编辑并列出变更与回执，未确认时请回复“待核对”。'
})))
if(edits.some(x=>/待核对|未确认|冲突/.test(x)))return {status:'待核对',edits}
phase('验证合并结果')
return await agent({id:'verify',member:args.members[2]||args.members[0],task:'只读核验「'+file+'」两个章节的改动是否都保留、是否存在矛盾或其他章节误改，列出证据。'+edits.join('\n').slice(0,3000)})
