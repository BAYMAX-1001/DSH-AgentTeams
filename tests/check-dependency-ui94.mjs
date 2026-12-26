import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'

export async function checkGraph({note,refs,send,read,click,until}){
  const {nodes,edges}=refs.graph
  console.log('Graph inputs',nodes.map(n=>n.name),edges.map(e=>e.kind))
  assert.ok(nodes.some(n=>n.name==='库存预警.ts'))
  assert.ok(edges.some(e=>e.kind==='topic'&&e.confidence==='low'))
  const analysis=process.argv.includes('--static94')
  if(analysis){
    for(const kind of ['http','type','sql'])assert.ok(edges.some(e=>e.kind===kind),kind)
  }
  const graph=note+".querySelector('.at94-graph')"
  await until(graph+"?.querySelector('summary')!=null")
  await click(graph+".querySelector('summary')")
  await until(graph+"?.querySelector('.at94-picker')!=null")
  const picker=graph+".querySelector('.at94-picker')"
  const target=nodes.find(n=>n.name==='库存预警.ts')
  await read("(()=>{const e="+picker+"; e.value="+JSON.stringify(target.id)+";e.dispatchEvent(new Event('change',{bubbles:true}))})()")
  await until(graph+"?.querySelector('.at94-focus')?.dataset.id==="+JSON.stringify(target.id))
  await until(graph+"?.querySelector('.at94-node')!=null")
  assert.ok(await read(graph+".innerText.includes('名称')"))
  if(analysis)await until(graph+"?.querySelector('.at94-edge[data-kind=http]')!=null")
  assert.ok(await read(graph+".scrollWidth<="+graph+".clientWidth+2"))
  if(process.argv.includes('--screenshots')){
    await read(graph+".scrollIntoView({block:'center',behavior:'instant'})")
    await wait(420)
    await writeFile(analysis?'.sandbox/static94.png':'.sandbox/graph94.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  const neighbor=graph+".querySelector('.at94-node')"
  const id=await read(neighbor+".dataset.id")
  await click(neighbor)
  await until(graph+"?.querySelector('.at94-focus')?.dataset.id==="+JSON.stringify(id))
  await click(graph+".querySelector('.at94-jump')")
  await until(note+"?.querySelector('.at72-reference[data-id=\""+id+"\"]')!=null")
  console.log('Project graph, change of focus and source link OK')
}
