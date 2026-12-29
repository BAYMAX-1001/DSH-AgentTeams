import assert from 'node:assert/strict'
import {cpSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {spawnSync} from 'node:child_process'

// Dedicated DSH profile, loopback model, and headless browser. Leave the source
// checkout and the user's live DSH installation untouched.
const baseline=process.argv[2]==='baseline'
const dsh=resolve(process.env.DSH_BIN||'node_modules/@deepseek-ai/dsh/lib/bin.js')
const root=resolve('.sandbox','layout145-'+(baseline?'baseline':'current'))
mkdirSync(root,{recursive:true})
const documents=[
  ['订单设计.md','# 订单设计\n\n按交易时间排序。'],
  ['退款对账设计说明及复测报告_订单状态追踪与重复付款处理归档导出_20261229_025814.sql','-- 退款对账'],
  ['交易.csv','列,值\n数量,21'],
  ['库存说明.md','# 库存说明\n\n旧订单仍能复查。']
]
for(const src of ['plugin','tests'])cpSync(resolve(baseline?'.sandbox/baseline-ui145':'.',src),resolve(root,src),{recursive:true})
if(!baseline){
  cpSync(resolve('frontend'),resolve(root,'frontend'),{recursive:true})
  const build=spawnSync(process.execPath,['frontend/build.mjs'],{cwd:root,stdio:'inherit',windowsHide:true})
  assert.equal(build.status,0)
}
for(const name of ['integration.mjs','mock.mjs','fixture.yml']){
  const path=resolve(root,'tests',name)
  let text=readFileSync(path,'utf8').replaceAll('39182','39344').replaceAll('39183','39345')
  if(name==='mock.mjs'){
    text=text.replace(/\[\['订单设计\.md'.*?\]\]/,JSON.stringify(documents))
      .replace("'MISSING41-'+name",JSON.stringify('已汇总该轮文件。\n\n'+documents.map(([n])=>'['+n+'](deliverables/'+n+')').join(' · '))).replace("'WORK41-'+ask41[1]","'VERSIONS99'").replaceAll("member:'报告作者',task","member:'看图',task")
      .replace("  if(liveStep===0)",[
        "  const ix=input.messages.findLastIndex(m=>m.role==='user'&&/(LEAD|PLAIN)-DIFF145/.test(read(m)))",
        "  if(ix>=0&&model==='coder'&&names?.includes('write')){",
        "    const calls=input.messages.slice(ix+1).filter(m=>m.role==='tool').length",
        "    const plain=read(input.messages[ix]).includes('PLAIN-DIFF145')",
        "    if(calls<(plain?1:3))return call('write',{file_path:(plain?'plain-':'layout-')+'145-'+calls+'.md',content:'# revised'+calls})",
        "    if(!plain&&calls===3&&names.includes('present'))return call('present',{files:[0,1,2].map(i=>({path:'layout-145-'+i+'.md'}))})",
        "  }",
        "  if(liveStep===0)"].join('\n'))
  }
  writeFileSync(path,text)
}
const check=resolve(root,'tests/check-delivery99.mjs')
const template=readFileSync(check,'utf8')
const cutoff=template.indexOf('    const job=await api')
assert.ok(cutoff>0)
writeFileSync(check,template.slice(0,cutoff).replace("await save({kind:'team'", "await save({...(await api('list')).profiles.find(p=>p.id===lead),allowDelegate:true,policy:'inherit'})\n  await save({kind:'team'") +
  '    const documents='+JSON.stringify(documents)+',baseline='+baseline+'\n'+
  '    await ('+verify.toString()+')({baseline,documents,api,session,lead,team,bindingId,q,read,click,wait,button,send,until,shot,downloads})\n  })\n}\n')
const run=spawnSync(process.execPath,['tests/integration.mjs','--delivery99','--screenshots'],{
  cwd:root,stdio:'inherit',windowsHide:true,env:{...process.env,DSH_BIN:dsh}})
if(run.error)throw run.error
process.exitCode=run.status??1

async function verify({baseline,documents,api,session,lead,team,bindingId,q,read,click,wait,button,send,until,shot,downloads}){
  const scope={session,bindingId,team}
  async function resize(width){
    await send('Emulation.setDeviceMetricsOverride',{width,height:980,mobile:false,deviceScaleFactor:1})
    await wait(500)
  }
  const clip=async(name,selector,end=selector)=>{
    const box=await read("(()=>{const r="+q(selector)+".getBoundingClientRect(),b="+q(end)+".getBoundingClientRect();return {x:Math.floor(r.x)-10,y:Math.floor(r.y)-10,width:Math.ceil(r.width)+20,height:Math.ceil(b.bottom-r.y)+20,scale:1}})()")
    if(box.x<0||box.y<0)return
    await writeFile('.sandbox/layout145-'+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png',clip:box})).data,'base64'))
  }
  const post=async text=>{
    await click(q('[data-composer-card] [contenteditable=true]'))
    await send('Input.insertText',{text})
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
  }
  await resize(2300)
  await api('sessionPost',{...scope,target:lead,text:'LEAD-DIFF145 请在工作区写入三份演示说明并交付',requestId:'leader145'})
  await until(q('[data-changed-files]')+'?.clientWidth>0')
  await until(q('[data-chat-flow-kind=assistant-step]>.at-native-sender')+'?.clientWidth>0')
  await wait(850)
  await shot('diff')
  await clip('diff','[data-chat-flow-kind=assistant-step]:has(>.at-native-sender)','[data-chat-flow-kind=turn-tail]')
  await until(q('[data-presented-files-row]')+'?.childElementCount===3')
  await post('请让看图执行 ASK41-A')
  const list=q('[data-chat-flow-kind=turn-tail]>.at37-files')
  await until(list+"?.querySelectorAll('.at37-file').length===4")
  await wait(650)
  await shot('cards')
  const geometry=async()=>read("("+function measure(){
    const box=e=>e&&[e.getBoundingClientRect().left,e.getBoundingClientRect().right,e.clientWidth,e.scrollWidth]
    const grid=document.querySelector('[data-chat-flow-kind=turn-tail]>.at37-files')
    const cards=[...grid.querySelectorAll('.at37-file')]
    const cols=cards.filter(c=>c.offsetTop===cards[0].offsetTop).length
    const diff=document.querySelector('[data-changed-files]')
    const sender=document.querySelector('[data-chat-flow-kind=assistant-step]>.at-native-sender')
    const presented=document.querySelector('[data-presented-files-row]')
    const parent=sender.parentElement
    const tail=diff.closest('[data-chat-flow-kind=turn-tail]')
    const nativeCols=[...presented.children].filter(c=>c.offsetTop===presented.firstElementChild.offsetTop).length
    return {cols,nativeCols,diff:box(diff),native:!!tail.querySelector('.at18-native[data-group-message]'),
      presented:box(presented),sender:box(sender),parent:box(parent),list:box(grid),files:cards.map(box)}
  }.toString()+")()")
  for(const width of [2300,1620,1380,1160]){
    await resize(width)
    const g=await geometry()
    console.log('Geometry',width,JSON.stringify(g))
    await shot('screen-'+width)
    await clip('grid-'+width,'[data-chat-flow-kind=turn-tail]>.at37-files')
    assert.equal(g.files.length,4)
    if(baseline)continue
    assert.equal(g.native,true)
    assert.equal(g.nativeCols,g.cols)
    assert.deepEqual(g.presented.slice(0,2),g.diff.slice(0,2))
    assert.equal(g.diff[0],g.sender[0])
    assert.equal(g.diff[1],g.parent[1])
    assert.equal(g.list[0],g.sender[0])
    assert.equal(g.list[1],g.parent[1])
    assert.equal(g.cols,width===2300?3:width===1620?2:1)
    for(const [left,right,w,scroll] of [g.diff,g.list,g.presented,...g.files]){
      assert.ok(left>=g.sender[0]&&right<=g.parent[1]+1)
      assert.ok(w>0&&scroll<=w+1)
    }
  }
  if(baseline)return
  const file=name=>list+'.querySelector('+JSON.stringify('[aria-label="文件操作 '+name+'"]')+')'
  const long=documents[1][0]
  assert.equal(await read(file(long)+".closest('.at37-file').querySelector('strong').title"),long)
  const menu=button('button,[role=menuitem]','在侧边面板中打开')
  await click(file(long))
  await until(menu+'!=null')
  await shot('menu')
  await click(menu)
  await until(q('.at37-preview .at37-head strong')+'?.textContent==='+JSON.stringify(long))
  await until(q('.at37-preview .at38-source')+'?.textContent==='+JSON.stringify(documents[1][1]))
  await click(button('.at37-preview button','关闭'))
  await until(q('.at37-preview')+'==null')
  await resize(2300)
  const trigger=file('交易.csv')+".closest('.at37-file').querySelector('.at37-name')"
  const point=await read("(()=>{const e="+trigger+";e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()")
  for(const type of ['mouseMoved','mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,...point,button:'right',clickCount:1})
  await until(menu+'!=null')
  for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
  await until(menu+'==null')
  await click(list+'.querySelector(\'[aria-label="下载 交易.csv"]\')')
  for(let i=0;i<50;i++){
    if((await readdir(downloads)).includes('交易.csv'))break
    await wait(120)
  }
  assert.equal(await readFile(resolve(downloads,'交易.csv'),'utf8'),documents[2][1])
  console.log('PASS: native diff, 3/2/1 file columns, long names, menu, SQL preview, CSV download')
  // A separate, standard DSH session has no team avatar and keeps the host's
  // original full-width changes card.
  await click(button('button','新会话'))
  await until(q('button[aria-label=选择工作区]')+'?.innerText')
  const preset=button('button','团队 · ')
  if(await read(preset+'!=null')){
    await click(preset)
    await click(button('[role=menuitem],[role=option],[role=menuitemradio]','标准模式'))
  }
  await until(button('button','标准模式')+'!=null')
  await wait(500)
  await post('PLAIN-DIFF145 请在工作区写一份说明')
  await until(q('[data-changed-files]')+'?.clientWidth>0')
  await wait(500)
  await shot('ordinary')
  const plain=await read("("+function inspectPlain(){
    const card=document.querySelector('[data-changed-files]')
    const row=card.closest('[data-chat-flow-kind=turn-tail]')
    return {team:!!row.querySelector('.at18-native'),left:card.getBoundingClientRect().left-row.getBoundingClientRect().left,width:card.offsetWidth,row:row.clientWidth}
  }.toString()+")()")
  assert.equal(plain.team,false)
  assert.equal(plain.left,0)
  assert.equal(plain.width,plain.row)
  console.log('PASS ordinary session',plain)
}
