import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {dispatch41,finishFirst41,supplements99} from './mock.mjs'

export async function checkSupplement99({api,save,a,lead,child,to,send,click,read,until,edit58}){
  const profiles=(await api('list')).profiles
  await save({...profiles.find(p=>p.id===a),name:'报告作者',policy:'read'})
  await save({...profiles.find(p=>p.id===lead),allowDelegate:true,policy:'inherit'})
  const enter=async()=>{
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
  }
  const fill=async(text,file)=>{
    await click(edit58)
    await send('Input.insertText',{text})
    await read(`(()=>{
      const data=new DataTransfer(),canvas=document.createElement('canvas')
      canvas.width=${file?4:5};canvas.height=3
      data.items.add(new File([Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0))],'proof99.png',{type:'image/png'}))
      if(${!!file})data.items.add(new File(['SUP99-FILE-CONTENT'],'cover99.md',{type:'text/markdown'}))
      return document.activeElement.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}))
    })()`)
    await until("document.querySelector('.ati-draft img')!=null")
    await wait(650)
    if(process.argv.includes('--screenshots')){
      const image=await send('Page.captureScreenshot',{format:'png'})
      await writeFile('.sandbox/supplement99-'+(file?'member':'leader')+'.png',Buffer.from(image.data,'base64'))
    }
  }
  const live=()=>api('sessionInfo',{session:to})
  try{
    await api('sessionPost',{session:to,bindingId:child.bindingId,team:child.team,target:lead,
      text:'请让报告作者执行 ASK41-A，核对订单设计与封面。',requestId:'supplement99-info'})
    await until("document.body.innerText.includes('ACK41-A')&&document.querySelector('.at43b-note')!=null")
    // The accepted receipt has a different version from the initial dispatch.
    await until("document.querySelector('.at43b-note')?.closest('[data-at43b-run]')?.querySelector('[data-state=accepted]')!=null")
    for(let i=0;i<60&&!dispatch41.waiting;i++)await wait(100)
    assert.ok(dispatch41.waiting)
    const ticket=(await live()).projects[0]
    assert.ok(ticket.receipt.accepted)
    await click("document.querySelector('.at43b-note')")
    await fill('SUP99-MEMBER 核对图片和文件。',true)
    await enter()
    await until("!document.querySelector('.ati-draft img')&&!"+edit58+".innerText.includes('SUP99-MEMBER')")
    const sent=(await live()).projects.find(p=>p.run===ticket.run)
    assert.equal(sent.receipt.supplements.length,1)
    assert.equal(sent.member,a)
    await click("document.querySelector('.at79-toggle')")
    await click("document.querySelector('.at79-choice')")
    await fill('SUP99-LEADER 主问题补充截图。',false)
    await enter()
    if(process.argv.includes('--text-leader')){
      await until("document.body.innerText.includes('当前模型不支持图片')")
      assert.ok(await read("document.querySelector('.ati-draft img')!=null&&"+edit58+".innerText.includes('SUP99-LEADER')"))
      const room=await live()
      assert.equal(room.projects.length,1)
      assert.equal(room.projects[0].receipt.supplements.length,1)
      assert.ok(!room.group.some(m=>m.mine&&m.text.includes('SUP99-LEADER')))
      assert.ok(!supplements99.some(r=>r.widths.includes(5)))
      console.log('Text-only leader rejected image and retained complete draft without re-sending to member OK')
      return
    }
    await until("!document.querySelector('.ati-draft img')&&!"+edit58+".innerText.includes('SUP99-LEADER')")
    await wait(450)
    const after=await live()
    const added=after.group.filter(m=>m.mine&&m.text.includes('SUP99-LEADER'))
    assert.equal(added.length,1)
    assert.equal(added[0].followup?.anchor,ticket.anchor)
    assert.equal(after.projects.length,1)
    assert.ok(supplements99.some(r=>r.model==='coder'&&r.leader&&r.widths.includes(5)))
    finishFirst41()
    for(let i=0;i<80&&!supplements99.some(r=>r.model==='vision'&&r.fileRead);i++)await wait(150)
    assert.ok(supplements99.some(r=>r.model==='vision'&&r.member&&r.widths.includes(4)&&r.fileRead))
    assert.ok(!supplements99.some(r=>r.model==='vision'&&r.widths.includes(5)||r.model==='coder'&&r.widths.includes(4)))
    console.log('Chrome real DSH original leader / active worker image & document supplement routing OK')
  }catch(e){
    console.log('Mock inputs',supplements99)
    console.log('Draft',await read("document.querySelector('[data-composer-card]')?.innerText"))
    console.log('Latest alerts',await read("[...document.querySelectorAll('[role=alert],.at9-error')].map(n=>n.innerText)"))
    throw e
  }finally{finishFirst41()}
}
