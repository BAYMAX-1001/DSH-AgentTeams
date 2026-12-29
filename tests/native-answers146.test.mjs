import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const sources=['evidence-images','recovery'].map(name=>
  readFileSync(new URL('../frontend/composer/'+name+'.js',import.meta.url),'utf8')).join('\n')
const h=(type,props,...children)=>({type,props:props||{},children})
const find=(node,type)=>node?.type===type?node:node?.children?.map(v=>find(v,type)).find(Boolean)
const ui={Pill:Symbol('Pill'),Tag:Symbol('Tag'),InlineEditor:Symbol('InlineEditor'),DisclosureRow:Symbol('DisclosureRow')}
function mount(){
  const calls=[],effects=[],editor={}
  const api=runInNewContext(sources+';({replyFields144,AnswerEditor146,AnswerRow144,AnswerThumbnail146,replyQuestions144})',{
    teamUi146:ui,TeamButton146:'HostButton',h,React:{useMemo:fn=>fn(),Fragment:Symbol('fragment')},
    box:(className,...children)=>h('div',{className},...children),ResizeObserver:class {},
    useState:value=>[value,next=>calls.push(['enable',next])],
    useRef:()=>({current:{querySelector:selector=>selector==='textarea'?editor:null}}),
    onLayout:fn=>effects.push(fn)
  })
  const [q]=api.replyQuestions144([{ask:{reason:'选择格式？A. PDF B. CSV。推荐 B，因为便于导入。'}}])
  const actions=Object.fromEntries(['locate','advance','edit','change'].map(k=>[k,(...args)=>calls.push([k,...args])]))
  return {api,editor,effects,calls,row:{i:2,q,batch:true,actions,put:answer=>calls.push(['send',answer])}}
}

test('native pills preserve question identity and recommendation metadata without preselecting or granting approval',()=>{
  const {api,row,calls}=mount()
  const {options}=api.replyFields144(row)
  const [pdf,csv]=options.children
  assert.ok([pdf,csv].every(item=>item.type===ui.Pill&&!item.props.active))
  assert.equal(find(pdf,ui.Tag),undefined)
  assert.equal(find(csv,ui.Tag).props.tone,'success')
  assert.equal(csv.props['aria-description'],'便于导入。')
  csv.props.onClick()
  assert.equal(calls.length,1)
  const [action,index,value,fold]=calls[0]
  assert.equal(action,'change')
  assert.equal(index,2)
  assert.equal(value.selected[0],'我选择 B「CSV」。')
  assert.equal(fold,true)
  const summary=find(api.AnswerRow144({...row,value}),ui.DisclosureRow)
  assert.equal(summary.props.open,false)
  summary.props.onToggle()
  assert.deepEqual(calls.at(-1),['locate',2])
  assert.ok(api.replyFields144({...row,value}).options.children[1].props.active)
  const single=api.replyFields144({...row,batch:false})
  assert.equal(single.options.children[0].type,'HostButton')
  single.options.children[0].props.onClick()
  assert.deepEqual(calls.at(-1),['send','我选择 A「PDF」。'])
})

test('native inline editor mounts without claiming focus and only advances its own answer on save',()=>{
  const {api,row,calls,effects,editor}=mount()
  const field={current:null}
  const props=find(api.replyFields144({...row,field}).input,api.AnswerEditor146).props
  const group=api.AnswerEditor146(props)
  assert.equal(group.props.disabled,true)
  const cleanup=effects[0]()
  assert.equal(field.current,editor)
  assert.equal(editor.placeholder,'请输入第 3 题的回答')
  assert.equal(editor.maxLength,4000)
  assert.deepEqual(calls,[['enable',true]])
  const host=find(group,ui.InlineEditor)
  host.props.onChange('只写说明\n保留下一行')
  host.props.onSave()
  assert.equal(calls[1][2].text,'只写说明\n保留下一行')
  assert.deepEqual(calls[2],['advance',2])
  cleanup()
  assert.equal(field.current,null)
})

test('each image preview uses the DSH gallery with only local bytes and has an inline fallback',async()=>{
  const {api}=mount()
  const picture={data:'YWJj'},url='data:image/jpeg;base64,YWJj'
  const props={picture,index:1,expand:()=>{}}
  const fallback=api.AnswerThumbnail146(props)
  assert.equal(find(fallback,'img').props.src,url)
  for(const renderFactorySlot of [()=>null,()=>{throw Error('gallery unavailable')}]){
    let expanded
    const backup=api.AnswerThumbnail146({...props,renderFactorySlot,expand:value=>{expanded=value}})
    assert.equal(find(backup,'img').props.src,url)
    backup.props.onClick()
    assert.equal(expanded,picture)
  }
  const gallery=api.AnswerThumbnail146({...props,renderFactorySlot:(slot,input,options)=>({slot,input,options})})
  assert.equal(gallery.slot,'conversation.images.content')
  assert.equal(gallery.input.thumbnail,true)
  assert.equal(gallery.input.images.length,1)
  assert.equal(gallery.input.images[0].preview.name,'回答图片 2')
  assert.equal(gallery.input.images[0].preview.url,url)
  assert.equal(await gallery.input.loadImage(),url)
  assert.equal(find(gallery.options.fallback,'img').props.src,url)
})
