import assert from 'node:assert/strict'
import {cpSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {spawnSync} from 'node:child_process'

// Run from the checkout root. Never patch the shared integration runner,
// touch a user profile or send a SQL statement to an interpreter.
const root=resolve('.sandbox/files-stress142')
const dsh=resolve(process.env.DSH_BIN||'node_modules/@deepseek-ai/dsh/lib/bin.js')
const documents=[['demo.sql','-- 只读说明第一版 <script>window.bad=1</script>'],['交易规则和多笔退款对账中文长文件名验证_订单设计说明及调试结果1234567890.SQL','-- 附件二 中文长名'],['对账.csv','列,值\n日期,2026-12-12']]
mkdirSync(root,{recursive:true})
for(const source of ['plugin','tests'])cpSync(source,resolve(root,source),{recursive:true})
for(const name of ['integration.mjs','mock.mjs','fixture.yml']){
  const path=resolve(root,'tests',name)
  let text=readFileSync(path,'utf8').replaceAll('39182','39520').replaceAll('39183','39521')
  if(name==='mock.mjs'){
    const patch=text.replace(/\[\['订单设计\.md'.*?\]\]/, "(input.messages.some(m=>m.role==='user'&&JSON.stringify(m).includes('F142-B'))?"+JSON.stringify([['demo.sql','-- 第二轮独立说明']])+":"+JSON.stringify(documents)+")")
    assert.notEqual(patch,text)
    text=patch.replace("'MISSING41-'+name","'已汇总该轮文件 '+name").replace("includes('VERSIONS99')","includes('F142-')").replace("'WORK41-'+ask41[1]","'F142-'+ask41[1]").replaceAll("member:'报告作者',task","member:'看图',task")
  }
  writeFileSync(path,text)
}
// In this disposable checkout reuse the real host setup, Chrome hooks and
// delivery writer. Only the mock's data and the UI assertions are changed.
const check=resolve(root,'tests/check-delivery99.mjs')
const template=readFileSync(check,'utf8')
const cutoff=template.indexOf("    const job=await api")
assert.ok(cutoff>0)
writeFileSync(check,template.slice(0,cutoff).replace("await save({kind:'team'", "await save({...(await api('list')).profiles.find(p=>p.id===lead),allowDelegate:true,policy:'inherit'})\n  await save({kind:'team'").replace('await wait(1100)',"await wait(3250)") +
  '    const documents='+JSON.stringify(documents)+'\n'+
  '    await ('+checkFiles.toString()+')({documents,api,session,q,read,click,wait,button,send,until,shot})\n  })\n}\n')
const run=spawnSync(process.execPath,['tests/integration.mjs','--delivery99',...process.argv.slice(2).filter(flag=>flag==='--screenshots')],{
  cwd:root,stdio:'inherit',windowsHide:true,env:{...process.env,DSH_BIN:dsh}})
if(run.error)throw run.error
process.exitCode=run.status??1

async function checkFiles({documents,api,session,q,read,click,wait,button,send,until,shot}){
  const post=async tag=>{
    await click(q('[data-composer-card] [contenteditable=true]'))
    await send('Input.insertText',{text:'请让看图执行 ASK41-'+tag})
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
    for(let i=0;i<75;i++){
      const info=await api('sessionInfo',{session})
      const replies=info.group.filter(m=>m.kind==='reply'&&m.media?.length)
      if(replies.length===(tag==='A'?1:2)){
        assert.deepEqual(replies.at(-1).media.map(m=>m.name),tag==='A'?documents.map(d=>d[0]):['demo.sql'])
        return
      }
      await wait(180)
    }
    assert.fail('No delivery '+tag)
  }
  const rows="[...document.querySelectorAll('.at37-file')].filter(n=>n.offsetWidth>0)"
  const menu=button("button,[role=menuitem]","在侧边面板中打开")
  const esc=async()=>{
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
    await until(menu+'==null')
  }
  const showMenu=async(row,button)=>{
    const target=row+'.querySelector('+(button==='right'?"'.at37-name'":"'button[aria-haspopup=menu]'")+')'
    const point=await read("(()=>{const e="+target+";e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,hit:e.contains(document.elementFromPoint(x,y))}})()")
    assert.ok(point.hit,target)
    await read("document.addEventListener('"+(button==='right'?'contextmenu':'click')+"',()=>{window.fileLatency=null;const t=performance.now();const observer=new MutationObserver(()=>{if("+menu+"){window.fileLatency=performance.now()-t;observer.disconnect()}});observer.observe(document.body,{childList:true,subtree:true})},{capture:true,once:true})")
    for(const type of ['mouseMoved','mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x:point.x,y:point.y,button,clickCount:1})
    await until(menu+'!=null')
    const latency=await read("window.fileLatency")
    assert.ok(Number.isFinite(latency)&&latency<500,button+' latency '+latency)
    await until("document.body.innerText.includes('复制相对路径')")
    const visible=await read('document.body.innerText.split("在侧边面板中打开").at(-1).split("复制相对路径")[0].trim().split("\\n")')
    for(const key of ['复制文件名','复制全文','下载原文件','复制路径'])assert.ok(visible.includes(key),key)
    console.log(button,'menu DOM latency ms',latency.toFixed(1),visible.join(','))
    return visible
  }
  await post('A')
  await until(rows+'.length>=3')
  await wait(900)
  await shot('files')
  const exercise=async(id,[name,body])=>{
    const row=rows+'['+id+']'
    assert.equal(await read(row+".querySelector('strong').innerText"),name)
    const right=await showMenu(row,'right')
    if(id===0)await shot('right')
    await esc()
    const left=await showMenu(row,'left')
    assert.deepEqual(left,right)
    if(id===1)await shot('longname')
    await click(menu)
    await until(q('.at37-preview .at37-head strong')+'?.textContent==='+JSON.stringify(name))
    if(name.endsWith('.csv')){
      await until(q('.at37-preview .at38-grid')+'?.innerText.includes("2026-12-12")')
      await click(button('.at37-preview button','纯文本'))
    }
    const text=q('.at37-preview .at38-source')
    await until(text+'?.textContent')
    assert.equal(await read(text+'.textContent'),body)
    assert.equal(await read('window.bad===undefined'),true)
    await shot('preview'+id)
    await click(button('.at37-preview button','关闭'))
    await until(q('.at37-preview')+'==null')
    console.log('PASS preview',id,name)
  }
  for(const [idx,doc] of documents.entries())await exercise(idx,doc)
  await post('B')
  await until(rows+'.length===4')
  await wait(800)
  await exercise(3,['demo.sql','-- 第二轮独立说明'])
  await exercise(0,documents[0])
  console.log('PASS fresh and historical same-name previews')
}
