// Only for extracting restrictions and discussing requirements. Never use
// the remainder to authorize a resume, a hand-off, or a phase transition.
const author=/^\s*(?:我的(?:要求|指令|意见|补充)|我现在要求|我本人|本人(?:要求|指令)?)[：:]\s*/u
const material=/(?:^|[，,。；;！!？?]\s*)(?:[-—]+\s*)?(?:以下(?:是|为)?|这是|附件中|原始|完整)?(?:日志|报错日志|错误日志|运行日志|记录|聊天记录|原文|原话|(?:附件|文件)(?:正文|内容)?|示例|举例|例子|引用|引述|转述|转达|转发(?:的)?(?:消息|内容|记录)?|模型(?:输出|回复)|助手(?:输出|回复)|(?:同事|客户|对方|用户|成员|负责人)(?:说|要求|回复)|forwarded message|log)(?:片段|内容|原文|如下)?\s*[：:]/iu
const header=/^\s*(?:[-—]+\s*(?:转发|forwarded message)|【(?:转发(?:消息)?|引用|日志|聊天记录)】|(?:\[?\d{4}[-/]\d\d?[-/]\d\d?[T ]\d\d?:\d\d|\[?(?:info|debug|trace|error|warn(?:ing)?|fatal)\b)|(?:assistant|system|user)\s*[:：])/iu
const quotedLine=/^\s*(?:[>＞]|(?:“[^”]*”|「[^」]*」|『[^』]*』|‘[^’]*’|"[^"]*"|'[^']*')\s*[。！!？?]?\s*$)/u
const endMaterial=/^\s*(?:[-—]+\s*)?(?:(?:以上|上面)(?:均|都)?(?:是|为)(?:上述|全部|完整)?(?:日志|记录|原文|示例|引用|转述|聊天记录|附件|文件)|(?:日志|引用|转发|原文|示例)(?:原文)?结束)/u

// Disambiguate the adverb in “请分别修改” before stripping spaces.
// Keep “这部分别改”, “评分 别改” and negative instructions intact. This
// is only for detecting holds and write intent, never for granting access.
export function distributedWork(clause){
  if(!clause.includes('分别'))return clause
  return clause.replace(/分别(?=\s*(?:直接|先|再|继续|马上|立刻|自行|同时)?\s*(?:修改|修复|修正|改|写入|做|执行|处理|操作|推进|回归|动手|编辑|更新|删除|补齐))/gu,
    (word,index)=>{
      const before=clause.slice(0,index).trimEnd()
      if(/不|禁止|请勿|无需|别|暂停|停止/u.test(before))return word
      return !before||/(?:请|麻烦|帮我|需要|务必|你们|大家|各位|成员|智能体|两人|两位|甲|乙|丙|丁|先|再|各自|同时|并且|并|然后|接下来|[：:])$/u.test(before)?'各自':word
    })
}

export function userSpeech(text,spans){
  const body=[]
  let pasted=false
  // Keep the original offsets when a stage needs to bind individual clauses.
  // Searching the cleaned string in the message can hit a quoted duplicate.
  const blocks=[]
  const cleaned=text.split(/\n\n(?:交给负责人|回复|接力|转发) · /u,1)[0]
    .replace(/`{3}[\s\S]*?(?:`{3}|$)|~~~[\s\S]*?(?:~~~|$)/gu,(block,start)=>{
      blocks.push([start,block.length-1])
      return '\n'
    })
  const lines=cleaned.split(/\r?\n/u)
  let original=0,offset=0,blockIndex=0,output=0
  function append(input,start){
    if(Array.isArray(spans)&&input)spans.push({offset:output,start})
    body.push(input)
    output+=input.length+1
  }
  // A marked transcript can contain multiple paragraphs. With no closing
  // marker, keep the ordinary blank-line boundary for a new user instruction.
  const end=lines.findLastIndex(line=>endMaterial.test(line))
  for(const [i,line] of lines.entries()){
    const at=original
    const length=line.length+(cleaned[offset+line.length]==='\r'?2:1)
    offset+=length
    original+=length
    if(blockIndex<blocks.length&&original>blocks[blockIndex][0])original+=blocks[blockIndex++][1]
    if(endMaterial.test(line)){pasted=false;continue}
    if(!line.trim()){if(i>end)pasted=false;append('');continue}
    const input=line.replace(author,'')
    const start=at+line.length-input.length
    if(input!==line)pasted=false
    if(pasted||quotedLine.test(input))continue
    const block=material.exec(input)
    if(block||header.test(input)){
      if(block?.index)append(input.slice(0,block.index+1),start)
      pasted=true
    }else append(input,start)
  }
  const result=body.join('\n')
  if(Array.isArray(spans)){
    const trim=result.length-result.trimStart().length
    for(const span of spans)span.offset-=trim
  }
  return result.trim()
}
