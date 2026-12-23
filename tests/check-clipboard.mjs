import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {resolve,sep} from 'node:path'

// Real host, composer, upload, session history and clipboard serialization.
// Replace only the OS clipboard boundary so the user's clipboard is untouched.
export async function checkClipboard({send,read,click,until,home,api,editor}){
  const draft='document.querySelectorAll("[data-composer-card] .ati-draft img")'
  const user='[...document.querySelectorAll("[data-chat-flow-kind=user]")].findLast(r=>r.innerText.includes("CLIP-532"))'
  const button=user+"?.querySelector('[data-clock] button')"
  await click(editor)
  const mockClipboard='('+function(){
    window.testData=null
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      async write(items){
        const [entry]=items
        const data={}
        for(const type of entry.types){
          const value=await entry.getType(type)
          data[type]=type==='image/png'?value:await value.text()
        }
        window.testData=data
      },
      async writeText(text){window.testData={'text/plain':text}}
    }})
  }.toString()+')()'
  await send('Page.enable')
  await send('Page.addScriptToEvaluateOnNewDocument',{source:mockClipboard})
  await read(mockClipboard)
  await read('('+function(){
    const dt=new DataTransfer()
    dt.setData('text/plain','CLIP-532 <b>测试</b> & 说明')
    for(const color of ['red','blue']){
      const canvas=document.createElement('canvas')
      canvas.width=3;canvas.height=2
      const ctx=canvas.getContext('2d')
      ctx.fillStyle=color;ctx.fillRect(0,0,3,2)
      const bytes=Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0))
      dt.items.add(new File([bytes],color+'.png',{type:'image/png'}))
    }
    document.activeElement.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}))
    return true
  }.toString()+')()')
  await until(draft+'.length===2')
  const png=await read("(()=>{const c=document.createElement('canvas');c.width=5;c.height=6;return c.toDataURL().split(',')[1]})()")
  for(const w of (await api('workspaceInfo')).workspaces){
    if(w.path&&resolve(w.path).startsWith(resolve(home)+sep))
      await writeFile(resolve(w.path,'clip-result.png'),Buffer.from(png,'base64'),{flag:'wx'})
  }
  await new Promise(r=>setTimeout(r,700))
  await click(editor)
  for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
  await until(button+'!=null')
  await until(user+'.querySelectorAll("img").length>=2')
  const check=async()=>{
    await until('window.testData!=null')
    const types=await read('Object.keys(window.testData)')
    assert.deepEqual(types.sort(),['image/png','text/html','text/plain'])
    const text=await read('testData["text/plain"]')
    assert.match(text,/CLIP-532/)
    assert.doesNotMatch(text,/【附图/)
    const html=await read('testData["text/html"]')
    assert.equal(html.match(/<img src="data:image\/png;base64,/g)?.length,2)
    assert.doesNotMatch(html,/<b>|blob:/)
    assert.deepEqual(await read('(async()=>{const p=await createImageBitmap(testData["image/png"]);return [p.width,p.height]})()'),[3,4])
  }
  await read(button+'.click()')
  await check()
  console.log('Native DSH copy includes text, embedded images and bitmap')
  const menu=user+"?.querySelector('[data-clock] .at18-more')"
  await until(menu+'!=null')
  await read('window.testData=null;'+menu+'.click()')
  await until('document.querySelector(".at18-copy")!=null')
  await read('document.querySelector(".at18-copy").click()')
  await check()
  console.log('Team menu copy includes two images')
  await send('Page.reload',{ignoreCache:true})
  await new Promise(r=>setTimeout(r,900))
  await until(button+'!=null')
  await until(user+'.querySelectorAll("img").length>=2&&Array.from('+user+'.querySelectorAll("img")).every(i=>i.complete&&i.naturalWidth>0)')
  await read(mockClipboard)
  assert.equal(await read("Object.hasOwn(navigator,'clipboard')"),true)
  await read(button+'.click()')
  await check()
  console.log('Reloaded history copy includes original images')
  const selected=await read('('+function(row){
    window.testData=null
    const range=document.createRange()
    const bubble=row.querySelector('[data-message-bubble]')
    range.selectNodeContents(bubble.querySelectorAll('img').length===2?bubble:row)
    window.getSelection().removeAllRanges()
    window.getSelection().addRange(range)
    const copy=new ClipboardEvent('copy',{bubbles:true,cancelable:true})
    bubble.dispatchEvent(copy)
    window.getSelection().removeAllRanges()
    return copy.defaultPrevented
  }.toString()+')('+user+')')
  assert.equal(selected,true)
  await check()
  console.log('Selected range copy includes text and both images')
  await click(editor)
  await read('('+function(){
    const data=new DataTransfer()
    data.setData('text/html',testData['text/html'])
    data.setData('text/plain',testData['text/plain'])
    data.items.add(new File([testData['image/png']],'clipboard.png',{type:'image/png'}))
    return document.activeElement.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}))
  }.toString()+')()')
  await until(draft+'.length===2')
  await until(draft+'[1].naturalWidth===3')
  assert.match(await read(editor+'.innerText'),/CLIP-532/)
  const colors=await read('Array.from('+draft+',img=>{const c=document.createElement("canvas").getContext("2d");c.drawImage(img,0,0);return Array.from(c.getImageData(0,0,1,1).data)})')
  assert.deepEqual(colors,[[255,0,0,255],[0,0,255,255]])
  console.log('DSH paste restored two separate originals in order with text')
  const reply='document.querySelector(\'[data-chat-flow-kind="assistant-step"] img[alt="示例图"]\')'
  await until(reply+'?.naturalWidth===5')
  const tail='document.querySelector(\'[data-chat-flow-kind="turn-tail"] [data-clock] button\')'
  await read('window.testData=null;'+tail+'.click()')
  await until('window.testData!=null')
  assert.match(await read('testData["text/plain"]'),/图文结果/)
  assert.deepEqual(await read('(async()=>{const p=await createImageBitmap(testData["image/png"]);return [p.width,p.height]})()'),[5,6])
  console.log('Assistant copy includes pixels of the displayed Markdown file')
}
