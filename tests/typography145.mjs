import {mkdir,writeFile} from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'

function sample(){
  const block=document.querySelector('[data-at58-anchor]')
  const body=block.querySelector('.at58-result .at9-answer')
  const trail=block.querySelector('[data-at78-trail]')
  const order=trail.querySelector('.at18-order')
  const reply=trail.querySelector('.at9-answer')
  const elts={leader:body.querySelector('p')||body,order:order.querySelector('p')||order,
    mention:order.querySelector('.at18-tag'),accepted:trail.querySelector('.at37-accepted .at37-receipt'),
    finished:trail.querySelector('.at37-delivery .at37-receipt'),reply:reply.querySelector('p')||reply}
  const type=Object.fromEntries(Object.entries(elts).map(([key,el])=>{
    const css=getComputedStyle(el)
    return [key,[css.fontSize,css.lineHeight,css.fontFamily]]
  }))
  block.scrollIntoView({block:'center',behavior:'instant'})
  const b=block.getBoundingClientRect()
  return {type,overflow:trail.scrollWidth-trail.clientWidth,clip:{x:b.x,y:b.y,width:b.width,height:b.height,scale:1.25}}
}
export async function checkTypography({read,click,send,until,turns}){
  const first=turns+'[0]'
  await click(first+".querySelector('.at78-person')")
  await until(first+".querySelector('[data-at78-trail] .at9-answer')?.innerText.includes('RESULT41-A')")
  await mkdir('.sandbox',{recursive:true})
  for(const [width,size] of [[1850,14],[1180,14],[1850,18],[1180,22],[1180,10]]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:1600,deviceScaleFactor:1,mobile:false})
    if(size!==14)await read("document.body.style.setProperty('--dsh-content-font-size','"+size+"px')")
    await delay(300)
    const {type,overflow,clip}=await read('('+sample.toString()+')()')
    console.log('Typography',width,JSON.stringify(Object.fromEntries(Object.entries(type).map(([k,v])=>[k,v.slice(0,2)]))),overflow)
    const shot=await send('Page.captureScreenshot',{format:'png',clip})
    await writeFile('.sandbox/typography-'+width+'-'+size+'.png',Buffer.from(shot.data,'base64'))
    assert.equal(type.leader[0],size+'px')
    for(const [key,val] of Object.entries(type))assert.deepEqual(val,type.leader,key+' must use the main reply typography')
    assert.ok(overflow<=1)
  }
}
