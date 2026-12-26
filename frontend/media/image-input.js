const imageSource='agentteams-image'
const isPicture=o=>o.source===imageSource
const imageLabel=n=>'【附图'+n+'】'
function findPicture(text,from){
  const re=/【附图([1-9]\d{0,2})】/g
  re.lastIndex=from
  const hit=re.exec(text)
  if(hit)return {id:imageSource,start:hit.index,end:re.lastIndex,data:{index:Number(hit[1])}}
}
function imageSpan(field,id){
  const state=field.state.getSnapshot(),p=field.projection
  const at=state.occurrences.find(o=>isPicture(o)&&o.ref===id)
  if(!at||!p||p.clipboardText!==state.draft)return
  const prior=[...state.occurrences,...p.quotes].filter(o=>o.offset<at.offset)
  const cmd=p.command?.token.trimEnd().length||1
  const start=at.offset-(cmd-1)-prior.reduce((n,o)=>n+o.length-1,0)
  if(p.detectText[start]!=='\uFFFC')return
  return {start,end:start+1,draftRev:state.draftRev}
}
function movePicture(field,item){
  // The native caret is retained when clicking an inline control. Remove
  // only the atomic chip, never the surrounding text, quotes or command.
  const range=imageSpan(field,item.ref),cursor=field.caretSpan().end
  if(!range||!field.canInsertReferences()||cursor===range.start||cursor===range.end)return
  if(!field.insertText('',range))return
  const pos=cursor>range.end?cursor-1:cursor
  const span={start:pos,end:pos,draftRev:field.state.getSnapshot().draftRev}
  if(!field.insertReference(item,span))field.addReferences([item])
  field.focus()
}
// Command submissions use the clipboard projection instead of the ordinary
// reference codec. Resolve positions against the current attachment order.
function pictureCommand(text,state,images){
  const chips=state.occurrences.filter(isPicture)
  if(!chips.length)return text
  const base=state.draft.indexOf(text,state.claim?.token.trimEnd().length||0)
  if(base<0)throw Error('图文内容有变动，请检查后再发送。')
  for(const o of [...chips].reverse()){
    const index=images.findIndex(i=>i.id===o.ref),at=o.offset-base
    if(index<0||at<0||text.slice(at,at+o.length)!==o.clipboardText)
      throw Error('草稿图片已失效，请移除后重新粘贴。')
    text=text.slice(0,at)+imageLabel(index+1)+text.slice(at+o.length)
  }
  return text
}
