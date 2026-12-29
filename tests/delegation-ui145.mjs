import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {withChrome} from './chrome.mjs'

// Render the actual worker rows and a standalone mention in an isolated page.
// The host supplies the theme, avatars, navigation and Markdown renderer.
const styles=['native','layout','conversation','composer','group-feed','rounds','task-card']
const css=styles.map(name=>readFileSync('frontend/styles/'+name+'.css','utf8')).join('\n')
const source=['group-feed','task-card'].map(name=>readFileSync('frontend/chat/'+name+'.js','utf8')).join('\n')
const escape=v=>String(v).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
const html=v=>Array.isArray(v)?v.map(html).join(''):v?.markup??(typeof v==='string'||typeof v==='number'?escape(v):'')
const h=(tag,props,...children)=>{
  if(!tag)return children
  const attrs=Object.entries(props??{}).flatMap(([k,v])=>v==null||k==='key'||typeof v==='function'||k==='open'&&!v?[]:
    [(k==='className'?'class':k)+'="'+escape(v)+'"'])
  return {props,markup:'<'+tag+' '+attrs.join(' ')+'>'+html(children)+'</'+tag+'>'}
}
const box=(className,...children)=>h('div',{className},children)
const span=(className,...children)=>h('span',{className},children)
const {GroupFeed,TaskBody78}=runInNewContext(source+';({GroupFeed,TaskBody78})',{
  h,box,span,btn:(text,onClick,className)=>h('button',{className},text),
  glyph:key=>span('mock-glyph',({check:'✓',chev:'›',down:'⌄'})[key]||''),
  face:a=>span('portrait',a.name[0]),React:{},GroupMenu:null,DeliveryFiles:null,MarkdownText:null,TeamRound37:null,
  WorkControls:null,DeliveryClose80:null,RunAlert80:null,useState:v=>[v,()=>{}],tick:()=>'10:50',dutyOf:()=>'执行成员',
  useDisplay43:()=>({}),collapsed43:r=>r?.complete,teamRounds37:data=>({
    feeds:new Map([['r:r0',{items:data.group,projects:data.projects}]]),
    rounds:new Map([['r:r0',{complete:true,prompt:{key:'m:1'},projects:data.projects}]]),
    owners:new Map(),messages:new Map()
  }),flowIndex75:()=>({byRun:new Map()}),
  pendingResults86:()=>[],elapsed:()=> '2 分 38 秒',roundExcerpt37:t=>t.slice(0,85),format:()=>''
})
const names=['大肥鱼','小白','开发工程师 · 长名字','DataEngineer_Test_456789_ABCDEFGHIJKL']
const projects=names.map((name,i)=>({
  run:'r'+i,thread:'t'+i,name,member:'a'+i,kind:'group',status:'done',
  receipt:{state:'done',label:'已交付',accepted:true,elapsedMs:158000},
  execution:{task:'检查订单和导出文件'},
  workStatus:{run:'r'+i,goal:['独立复核订单导出结果，比对附件、导出文件和字段说明，整理所有缺失项及变更记录。'.repeat(3),
    '核对导出列数及明细','根据订单明细生成财务报表','检查重复记录'][i],evidence:{label:'负责人已验收本次交付'}}
}))
const reply='已核对订单，导出的列数与明细一致。'
const feed=GroupFeed({sid:'s',direct:'r0',anchor:'r:r0',data:{members:[],
  projects:[{...projects[0],kind:'mention',receipt:{state:'done',accepted:true,acceptedAt:2,replySeq:2}}],
  group:[{key:'m:1',kind:'user',time:1,mine:true,anchor:'r:r0',run:'r0',text:'请核对订单导出列数'},
    {key:'m:2',kind:'reply',time:3,agent:'a0',name:'大肥鱼',anchor:'r:r0',run:'r0',text:reply}]}})
const render=open=>{
  const rows=TaskBody78({sid:'s',data:{members:[]},projects:projects.slice(0,2),finals:[{}],
    round:{anchor:'u:order',prompt:{},projects},trails:new Map(projects.map(p=>[p.run,[]])),
    display:{openRuns:new Set(open?[JSON.stringify(['u:order','r0','t0'])]:[])}})
  return html(box('at9 at9-message',box('at78-card',box('at78-head',h('strong',null,'已完成 · 订单核对')),rows),feed))
}
const before=process.argv.includes('--before')
await withChrome(async({send})=>{
  const read=async expression=>{
    const out=await send('Runtime.evaluate',{expression,returnByValue:true})
    assert.ok(!out.exceptionDetails,out.exceptionDetails?.exception?.description)
    return out.result.value
  }
  await send('Emulation.setDeviceMetricsOverride',{width:1600,height:1400,deviceScaleFactor:1,mobile:false})
  await read('document.head.appendChild(document.createElement("style")).textContent='+JSON.stringify(css+
    'body{color:#181a1e;margin:16px}button{font:inherit}.portrait{background:#d8efe5;color:#096f5c;display:grid;place-items:center;flex:none;width:23px;height:23px;border-radius:7px;font-size:12px}.mock-glyph{line-height:1;display:grid;place-items:center;width:15px;text-align:center;flex:none}')+
    ';document.body.innerHTML='+JSON.stringify(render(false))+';true')
  for(const width of [1180,300,250,340,380,425,520,580,581,650,980,1420]){
    const result=await read(`document.body.style.width="${width}px";
      (()=>{
        const rows=Array.from(document.querySelectorAll('.at78-person'))
        const answer=document.querySelector('.at9-answer')
        return {answer:!!answer.offsetHeight&&answer.innerText===${JSON.stringify(reply)},
          rows:rows.map(el=>({height:el.offsetHeight,overflow:el.scrollWidth-el.clientWidth,
            left:el.querySelector('.at78-label').getBoundingClientRect().left})),
          height:Math.ceil(document.querySelector(".at18-feed").getBoundingClientRect().bottom)+16}
      })()`)
    assert.equal(result.rows.length,names.length)
    if(width===1180||width===300){
      console.log({width,...result})
      mkdirSync('.sandbox',{recursive:true})
      const clip={x:0,y:0,width:width+32,height:result.height,scale:1.25}
      const shot=await send('Page.captureScreenshot',{format:'png',clip})
      writeFileSync('.sandbox/delegate-'+(before?'before':'after')+'-'+width+'.png',Buffer.from(shot.data,'base64'))
    }
    if(!before){
      assert.ok(result.answer)
      assert.ok(result.rows.every(r=>r.overflow<=1&&Math.abs(r.left-result.rows[0].left)<1),JSON.stringify(result))
      assert.ok(result.rows.every(r=>r.height<=(width>=600?46:76)))
    }
  }
  if(before)return
  const closedHeight=await read('document.querySelector(".at78-person").offsetHeight')
  await read('document.body.innerHTML='+JSON.stringify(render(true))+';true')
  assert.equal(await read('document.querySelector(".at78-person").offsetHeight'),closedHeight)
  assert.ok(await read('document.querySelector(".at78-context").innerText.includes("负责人已验收本次交付")'))
  assert.ok(await read('!document.querySelector(".at78-person").innerText.includes("最近依据")'))
})
