import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {withChrome} from './chrome.mjs'

// Layout-only harness for the repeated rows. Load the shipped stylesheet
// rules in a fresh browser, independent of any live DSH session.
const css=['native','composer','rounds','task-card','call-tree','settings-center']
  .map(name=>readFileSync('frontend/styles/'+name+'.css','utf8')).join('\n')
const names=['甲','大白和阿狸小分队','DataEngineer_Test_456789_ABCDEFGHIJKL','前端 UI 工程师']
const rows=render=>names.map(render).join('')
const task='核对订单导出字段和项目资料'.repeat(3)
const body=`<div class="at9">
 <div class="at-native-dock"><div class="at43b"><div class="at43b-list">${rows(name=>
  `<div class="at43b-row"><button class="at9-taskTitle"><span class="at43b-face">人</span><b class="at9-ell">${name}</b>
  <span class="at43b-task at9-ell at9-fill">${task}</span><span class="at9-state">已接单</span><span class="at43b-time">2 分</span></button>
  <button class="at9-link at43b-note">补充</button></div>`)}</div></div></div>
 <section class="at78-card"><div class="at78-workers">${rows(name=>
  `<div class="at78-member"><button class="at78-person at86-run"><span style="width:23px">人</span><strong>${name}</strong>
   <span class="at78-label">${task}</span><small>2 分 1 秒</small></button></div>`)}</div></section>
 <section class="at101-stage">${rows(name=>`<div class="at101-result"><strong>${name}</strong><span>${task}</span></div>`)}</section>
 <div class="at76-flow"><div class="at76-rounds">${rows((name,i)=>
  `<button class="at9-taskTitle at76-round"><span class="at76-ordinal">第 ${i+9} 轮</span><span class="at76-about">
    <span class="at76-assignment"><strong>${name}</strong><span class="at76-brief">${task}</span></span>
  </span><span class="at76-tone">执行中</span><span>›</span></button>`)}</div></div>
 ${rows(name=>`<span class="at37-person"><span style="width:24px">人</span><strong>${name}</strong><span>${task}</span></span>`)}
</div>`
await withChrome(async({send})=>{
  const read=async expression=>{
    const out=await send('Runtime.evaluate',{expression,returnByValue:true})
    assert.ok(!out.exceptionDetails,out.exceptionDetails?.exception?.description)
    return out.result.value
  }
  await read('document.head.appendChild(document.createElement("style")).textContent='+JSON.stringify(css)+
    ';document.body.innerHTML='+JSON.stringify(body)+';true')
  for(const width of [250,300,340,380,425,520,580,581,650,980,1420]){
    const geometry=await read(`document.body.style.width="${width}px";
      ['.at43b-task','.at78-label','.at101-result>span','.at76-assignment>.at76-brief','.at37-person>span:last-child']
        .map(s=>[s,Array.from(document.querySelectorAll(s),el=>{const b=el.getBoundingClientRect()
          return [b.x,b.width,el.parentElement.scrollWidth-el.parentElement.clientWidth]})])`)
    for(const [selector,rects] of geometry){
      const x=rects.map(r=>r[0])
      const why=width+' '+selector+' '+JSON.stringify(rects)
      assert.equal(rects.length,names.length)
      assert.ok(Math.max(...x)-Math.min(...x)<1,why)
      assert.ok(rects.every(([,w,overflow])=>w>=30&&overflow<=1),why)
    }
  }
  console.log('11 widths × 5 surfaces × 4 member names aligned')
})
