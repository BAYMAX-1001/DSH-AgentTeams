// DSH exports the approval renderer and individual form controls. Its full
// QuestionComposer only accepts requests created by its userQuestions service.
// Keep unanswered local tickets here, outside the host's live request queue.
const TeamInput146=teamUi146.Input||'input'
const TeamButton146=teamUi146.Button&&React.forwardRef?React.forwardRef(function TeamButton146(
  {className='',size='sm',variant,children,...props},ref){
  const style=variant||(/\bat9-primary\b/.test(className)?'primary':
    /\b(?:at9-action|at143-option)\b/.test(className)?'outline':'ghost')
  return h(teamUi146.Button,{...props,ref,className,variant:style,size,'data-team-control':style},children)
}):'button'
function decisionButton146(label,onClick,className='',disabled=false){
  return h(TeamButton146,{type:'button',className,onClick,disabled},label)
}

// Only adapt plain elements that the team is about to portal into the
// composer. Never walk into DSH components, portals, or the transcript.
function decisionContent146(node){
  if(TeamButton146==='button')return node
  if(Array.isArray(node)){
    let next=node
    for(let i=0;i<node.length;i++){
      const child=decisionContent146(node[i])
      if(child===node[i])continue
      if(next===node)next=node.slice()
      next[i]=child
    }
    return next
  }
  if(!React.isValidElement(node))return node
  const {type,props,key}=node
  if(type==='button'){
    const ref=Object.getOwnPropertyDescriptor(props,'ref')?.value??Object.getOwnPropertyDescriptor(node,'ref')?.value
    return h(TeamButton146,{...props,...key!=null&&{key},...ref!=null&&{ref}})
  }
  if((typeof type!=='string'&&type!==React.Fragment)||props.children==null)return node
  const children=decisionContent146(props.children)
  return children===props.children?node:React.cloneElement(node,null,children)
}
