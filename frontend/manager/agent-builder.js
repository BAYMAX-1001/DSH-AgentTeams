const agentExamples=[
  ['代码审查','帮我创建一个代码审查助手，专注发现可能影响上线的缺陷，按严重程度列出证据和修复建议。'],
  ['产品设计','我想要一个产品经理，帮我把零散想法整理成开发团队能直接执行的需求。'],
  ['写作编辑','我需要一位中文编辑，保留我的语气，帮我修改文章并说明重要改动。']
]
const draftSteps=step=>box('at54-steps',...['描述需求','确认细节','预览并保存'].map((s,i)=>
  h('span',{key:s,'aria-current':i===step?'step':undefined},s)))
function AgentBuilder({models,value,update,preview,cancel}){
  const [error,report]=useState(''),[busy,wait]=useState(false)
  const pending=useRef(null),heading=useRef(null)
  const {requirement,modelKey,questions,choices,extra,previous}=value
  const asking=questions.length>0
  const model=models.find(m=>route(m)===modelKey)
  useEffect(()=>()=>pending.current?.abort(),[])
  useEffect(()=>{heading.current?.focus()},[asking])
  const change=patch=>{report('');update({...value,...patch})}
  const stop=()=>{
    pending.current?.abort()
    pending.current=null;wait(false)
  }
  const pick=(i,fields)=>change({choices:choices.map((c,j)=>j===i?{...c,...fields}:c)})
  const answers=questions.map(({question,options},i)=>{
    const choice=choices[i]
    return {question,answer:choice.index===-1?choice.custom.trim():options[choice.index]||''}
  })
  const ready=!!model&&!!requirement.trim()&&answers.every(a=>a.answer)
  const manual=()=>{
    const role=[requirement.trim(),...answers.map(a=>a.question+'\n'+a.answer),extra.trim()].filter(Boolean).join('\n\n')
    preview({...value,previous:null,manual:true,needsImages:false,advice:''},
      {kind:'agent',name:'',role,provider:model.provider,model:model.model,enabled:true,policy:'none',allowDelegate:false,channel:'web'})
  }
  async function generate(){
    if(!ready||pending.current)return
    const task=pending.current=new AbortController()
    wait(true);report('')
    try{
      const result=await api('generateAgent',{requirement,provider:model.provider,model:model.model,answers,supplement:extra},task.signal)
      if(task.signal.aborted)return
      if(!asking&&result.questions?.length){
        change({questions:result.questions,choices:result.questions.map(()=>({index:null,custom:''}))})
      }else if(result.profile?.name&&result.profile.role){
        preview({...value,previous:null,manual:false,advice:result.advice,needsImages:result.needsImages},result.profile)
      }else throw Error('未收到智能体草稿，请确认前端和服务版本一致。')
    }catch(e){
      if(!task.signal.aborted)report(e.message||'生成失败，请稍后重试。')
    }finally{
      if(pending.current===task){pending.current=null;wait(false)}
    }
  }
  const editRequest=()=>change({questions:[],choices:[]})
  const option=(i,label,index)=>h('label',{key:index,className:'at54-choice'},
    h('input',{type:'radio',name:'answer-'+i,value:index,checked:choices[i].index===index,
      disabled:busy,onChange:()=>pick(i,{index})}),h('span',{className:'at-fill'},label),index===0&&tag('推荐',true))
  return h('section',{className:'at-form at54-form','aria-label':'AI 创建智能体'},
    line(h('h1',{tabIndex:-1,ref:heading},asking?'确认工作要求':'AI 创建智能体'),
      btn('取消',()=>{stop();cancel()},'border')),
    draftSteps(asking?1:0),
    asking?h(React.Fragment,null,
      box('at54-summary',line(h('strong',null,'你的需求'),btn('修改需求',editRequest,'',busy)),h('p',null,requirement)),
      line(h('strong',null,'有 '+questions.length+' 个问题需要确认'),btn('全部采用推荐',()=>change({
        choices:choices.map(c=>({...c,index:0}))}),'at-green',busy)),
      questions.map(({question,options},i)=>h('fieldset',{key:i,className:'at54-question',disabled:busy},
        h('legend',null,(i+1)+'. '+question),
        ...options.map((s,j)=>option(i,s,j)),option(i,'自己填写',-1),
        choices[i].index===-1&&h('textarea',{'aria-label':'第 '+(i+1)+' 题自定义回答',rows:2,autoFocus:true,
          maxLength:1000,placeholder:'写下你希望它怎么做',value:choices[i].custom,onChange:e=>pick(i,{custom:e.target.value})}))),
      field('补充要求（可选）',h('textarea',{value:extra,rows:3,maxLength:2000,disabled:busy,
        placeholder:'还可以补充示例、语气、限制或交付格式',onChange:e=>change({extra:e.target.value})}))):
      box('at-stack',
        field('你希望智能体做什么？',h('textarea',{className:'at54-request',rows:6,maxLength:4000,value:requirement,
          disabled:busy,placeholder:'例如，做一个能读设计文档和源码的测试工程师，帮我找出遗漏的测试场景。',
          onChange:e=>change({requirement:e.target.value})})),
        line(requirement.trim()?hint('可以描述工作目标、限制和希望得到的结果。'):row(hint('试试这些示例'),...agentExamples.map(([name,prompt])=>
          btn(name,()=>change({requirement:prompt}),'border',busy))),hint(requirement.length+' / 4000')),
        extra&&field('补充要求',h('textarea',{value:extra,maxLength:2000,disabled:busy,onChange:e=>change({extra:e.target.value})})),
        hint('如果需求明确，将直接生成草稿。需要确认时会给出推荐答案，也可以自己填写。')),
    field('生成模型',h('select',{'aria-label':'生成模型',disabled:busy||!models.length,value:modelKey,onChange:e=>change({modelKey:e.target.value})},
      h('option',{value:''},models.length?'选择 DSH 模型':'暂无可用模型'),
      ...models.map(m=>h('option',{key:route(m),value:route(m)},m.providerName+' / '+m.name+(m.image?' · 支持图片':''))))),
    hint(models.length?'需求和回答将发给所选模型。它也是新智能体的初始模型，保存前可以更换。':'请在 DSH 设置里启用模型后重新打开此页。'),
    error&&h('div',{role:'alert',className:'at-error at-stack'},error,
      ready&&row(btn('用已有要求手动填写',manual,'border',busy))),
    busy?h('div',{role:'status',className:'at-row at-between'},
      h('span',null,asking?'正在整理工作要求并生成草稿…':'正在分析需求…'),btn('停止生成',stop,'border')):
    line(previous?btn('返回原草稿',()=>preview(previous.state,previous.draft),'border'):
      hint(asking?'每题选择一项或填写自己的答案。':'预览后由你决定是否保存。'),
      btn(asking?'生成智能体草稿':'分析需求',generate,'primary',!ready)))
}
