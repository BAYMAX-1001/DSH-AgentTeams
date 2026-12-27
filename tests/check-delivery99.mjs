import assert from 'node:assert/strict'
import {mkdir,readdir,readFile,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {withChrome} from './chrome.mjs'

// Exercise the real host file menu, authorized reads and downloaded bytes.
export async function checkDelivery99({api,save,a,lead,host,cookie,home}){
  await save({kind:'team',name:'交付验证组',leader:lead,members:[lead,a].map(id=>({id}))})
  const downloads=resolve(home,'downloads99')
  await mkdir(downloads,{recursive:true})
  await withChrome(async({send})=>{
    await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads},null)
    for(const part of cookie.split('; '))await send('Network.setCookie',{url:host,name:part.split('=')[0],value:part.slice(part.indexOf('=')+1)})
    await send('Page.navigate',{url:host})
    const read=async expression=>{
      const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
      if(result.exceptionDetails)throw Error(result.exceptionDetails.exception.description)
      return result.result.value
    }
    const until=async expr=>{
      for(let i=0;i<120;i++){
        if(await read(expr))return
        await wait(100)
      }
      console.log(await read('document.body.innerText.slice(-900)'))
      throw Error('Not visible '+expr)
    }
    const q=sel=>'document.querySelector('+JSON.stringify(sel)+')'
    const button=(sel,label)=>"[...document.querySelectorAll("+JSON.stringify(sel)+")].find(b=>b.clientWidth&&b.innerText.includes("+JSON.stringify(label)+"))"
    const click=async expr=>{
      await until(expr+'?.clientWidth>0')
      await until("(async()=>{const e="+expr+";if(!e)return false;e.scrollIntoView({block:'nearest',behavior:'instant'});const a=e.getBoundingClientRect();await new Promise(ok=>setTimeout(ok,120));const b=e.getBoundingClientRect();return e.isConnected&&a.x===b.x&&a.y===b.y&&e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))})()")
      const point=await read("(()=>{const e="+expr+",r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,hit:e.contains(document.elementFromPoint(x,y))}})()")
      assert.ok(point.hit,expr)
      for(const type of ['mouseMoved','mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x:point.x,y:point.y,button:'left',clickCount:1})
      await wait(230)
    }
    const choose=async(expr,part)=>{
      await until(expr+'?.clientWidth>0')
      await read("(()=>{const e="+expr+",o=[...e.options].find(row=>row.text.includes("+JSON.stringify(part)+"));if(!o)throw Error(e.innerText);e.value=o.value;e.dispatchEvent(new Event('change',{bubbles:true}))})()")
      await wait(140)
    }
    const names="[...document.querySelectorAll('.at46-name')].map(b=>b.title).sort()"
    const shot=async name=>{
      if(!process.argv.includes('--screenshots'))return
      await writeFile('.sandbox/delivery99-'+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    }
    const files=q('.at88-quick [data-action=files]')
    const open=async()=>{
      await until("window[Symbol.for('dsh.agent-teams-local.ui')]?.picker==='ready'")
      if(!await read(files+'?.clientWidth'))await click(q('button[aria-label=团队面板]'))
      await click(files)
      await until(q('.at46-center')+'?.clientWidth>0')
    }
    await until("window[Symbol.for('dsh.agent-teams-local.ui')]?.picker==='ready'")
    await until("document.querySelector('button[aria-label=选择工作区]')?.innerText")
    // In a new disposable DSH profile the first-run modal may mount
    // after the picker. Do not click a similarly named chat action.
    const notice='document.body.innerText.includes("预览版说明")'
    const proceed="[...document.querySelectorAll('button')].find(b=>b.clientWidth&&b.innerText.trim()==='继续')"
    for(let i=0;i<50;i++){
      if(await read(notice+'&&'+proceed+'!=null')){
        await click(proceed)
        await until('!'+notice)
        console.log('First-run notice confirmed before accessing the team panel')
        break
      }
      await wait(100)
    }
    await open()
    const session=await read(q('[data-conversation-session]')+'.dataset.conversationSession')
    const {team,bindingId}=await api('sessionInfo',{session})
    const job=await api('sessionPost',{session,team,bindingId,target:a,text:'VERSIONS99 交付两份设计文档和测试用例',requestId:'delivery99'})
    for(let i=0;i<60;i++){
      const info=await api('sessionInfo',{session})
      if(info.group.some(m=>m.run===job.run&&m.kind==='reply'))break
      await wait(240)
    }
    const info=await api('sessionInfo',{session})
    assert.equal(info.group.find(m=>m.run===job.run&&m.kind==='reply')?.media?.length,4)
    await click(q('.at88-quick [data-action=tools]'))
    await click(files)
    await until(names+'.length===3')
    assert.equal(await read(q('.at46-toggle')+'==null'),true)
    assert.equal(await read(q('.at97-file-mode .at9-count')+'.innerText'),'3')
    assert.equal(await read(q('.at97-file-mode strong')+'.innerText'),'正式交付')
    const all=await read(names)
    assert.deepEqual(all,['订单设计.md','交易设计.md','订单测试用例.md'].sort())
    const field=q('.at46-search select'),input=q('.at46-search input')
    await choose(field,'交付类型')
    await click(input)
    await send('Input.insertText',{text:'设计文档'})
    await until(names+'.length===2')
    assert.deepEqual(await read(names),['订单设计.md','交易设计.md'].sort())
    await shot('category')
    await click(button('.at46-center button','清除筛选'))
    await click(button('.at46-name','交易设计'))
    await click(q('.at98-links summary'))
    await choose(q('.at98-links select'),'订单设计')
    await click(button('.at98-links button','并入'))
    await until(names+'.length===2')
    const origin=q('.at98-origin')
    await until(origin+"?.innerText.includes('交易设计.md')")
    assert.equal(await read(q('.at46-selected')+".scrollWidth<="+q('.at46-selected')+'.clientWidth+1'),true)
    await click(q('.at82-compare'))
    await until(q('.at82-diff')+"?.innerText.includes('交易流程修订说明')")
    assert.ok(await read(q('.at82-diff')+".innerText.includes('订单查询初始方案')"))
    await read(q('.at82-diff')+'.scrollIntoView({block:"end",behavior:"instant"})')
    await shot('compare')
    const target=q('.at46-selected > select')
    const download=async expected=>{
      assert.equal(await read("document.querySelectorAll('.at46-selected > .at46-actions').length"),1)
      const name=await read(target+'.selectedOptions[0].text.split(" · ")[0]')
      assert.match(name,/^订单设计_v[12]\.md$/)
      await click(q('.at46-selected > .at46-actions .at46-download'))
      for(let i=0;i<50;i++){
        if((await readdir(downloads)).includes(name))break
        await wait(120)
      }
      assert.equal(await readFile(resolve(downloads,name),'utf8'),expected)
      return name
    }
    const first=await download('交易流程修订说明')
    assert.equal(first,'订单设计_v2.md')
    await choose(target,'_v1')
    const second=await download('订单查询初始方案')
    assert.equal(second,'订单设计_v1.md')
    console.log('Delivery category, manual link, text comparison and both downloaded versions OK',first,second)
    await send('Page.reload',{ignoreCache:true})
    await wait(1400)
    await open()
    await until(names+'.length===2')
    await click(button('.at46-name','订单设计'))
    await click(q('.at98-links summary'))
    await click(button('.at98-links button','解除关联'))
    await until(names+'.length===3')
    assert.deepEqual(await read(names),all)
    await click(q('.at97-file-switch'))
    await until(names+'.length===4')
    assert.deepEqual(await read(names),[...all,'调试日志.md'].sort())
    const final=await api('sessionInfo',{session})
    assert.deepEqual(final.group.find(m=>m.run===job.run&&m.kind==='reply').media.map(f=>f.name).sort(),[...all,'调试日志.md'].sort())
    console.log('Delivery link persisted across reload, unlinked and restored original filenames and evidence OK')
  })
}
