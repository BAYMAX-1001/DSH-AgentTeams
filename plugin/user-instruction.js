// Only for extracting restrictions and discussing requirements. Never use
// the remainder to authorize a resume, a hand-off, or a phase transition.
const author=/^\s*(?:我的(?:要求|指令|意见|补充)|我现在要求|我本人|本人(?:要求|指令)?)[：:]\s*/u
const material=/(?:^|[，,。；;！!？?]\s*)(?:[-—]+\s*)?(?:以下(?:是|为)?|这是|附件中|原始|完整)?(?:日志|报错日志|错误日志|运行日志|记录|聊天记录|原文|原话|(?:附件|文件)(?:正文|内容)?|示例|举例|例子|引用|引述|转述|转达|转发(?:的)?(?:消息|内容|记录)?|模型(?:输出|回复)|助手(?:输出|回复)|(?:同事|客户|对方|用户|成员|负责人)(?:说|要求|回复)|forwarded message|log)(?:片段|内容|原文|如下)?\s*[：:]/iu
const header=/^\s*(?:[-—]+\s*(?:转发|forwarded message)|【(?:转发(?:消息)?|引用|日志|聊天记录)】|(?:\[?\d{4}[-/]\d\d?[-/]\d\d?[T ]\d\d?:\d\d|\[?(?:info|debug|trace|error|warn(?:ing)?|fatal)\b)|(?:assistant|system|user)\s*[:：])/iu
const quotedLine=/^\s*(?:[>＞]|(?:“[^”]*”|「[^」]*」|『[^』]*』|‘[^’]*’|"[^"]*"|'[^']*')\s*[。！!？?]?\s*$)/u
const endMaterial=/^\s*(?:[-—]+\s*)?(?:(?:以上|上面)(?:均|都)?(?:是|为)(?:上述|全部|完整)?(?:日志|记录|原文|示例|引用|转述|聊天记录|附件|文件)|(?:日志|引用|转发|原文|示例)(?:原文)?结束)/u

export function userSpeech(text){
  const body=[]
  let pasted=false
  const lines=text.split(/\n\n(?:交给负责人|回复|接力|转发) · /u,1)[0]
    .replace(/`{3}[\s\S]*?(?:`{3}|$)|~~~[\s\S]*?(?:~~~|$)/gu,'\n').split(/\r?\n/u)
  // A marked transcript can contain multiple paragraphs. With no closing
  // marker, keep the ordinary blank-line boundary for a new user instruction.
  const end=lines.findLastIndex(line=>endMaterial.test(line))
  for(const [i,line] of lines.entries()){
    if(endMaterial.test(line)){pasted=false;continue}
    if(!line.trim()){if(i>end)pasted=false;body.push('');continue}
    const input=line.replace(author,'')
    if(input!==line)pasted=false
    if(pasted||quotedLine.test(input))continue
    const block=material.exec(input)
    if(block||header.test(input)){
      if(block?.index)body.push(input.slice(0,block.index+1))
      pasted=true
    }else body.push(input)
  }
  return body.join('\n').trim()
}
