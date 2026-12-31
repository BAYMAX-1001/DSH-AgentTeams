// Real DSH Web and Chrome, temporary home, random ports. The calculation
// must never call the leader's model, even for a main-conversation command.
import {execFileSync,spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {withChrome} from './chrome.mjs'
const root=resolve(import.meta.dirname,'..')
const cli=resolve(process.env.DSH_BIN||'node_modules/@deepseek-ai/dsh/lib/bin.js')
const example=resolve(root,'examples/team-workflows/数据质量统计.workflow.js')
const file=readFileSync(example,'utf8').replace(/\r\n/g,'\n')
const sandbox=resolve(root,'.sandbox')
mkdirSync(sandbox,{recursive:true})
const tmp=realpathSync.native(mkdtempSync(resolve(sandbox,'browser33-')))
const home=resolve(tmp,'home'),cwd=resolve(tmp,'room')
const env={DSH_HOME:home,DSH_AGENTS_HOME:resolve(home,'agents'),AGENT_TEAMS_FIXTURE_KEY:'test-only',
  NO_PROXY:'localhost,127.0.0.1',no_proxy:'localhost,127.0.0.1',HOME:home,USERPROFILE:home,
  npm_config_offline:'true',npm_config_cache:resolve(tmp,'npm-cache')}
for(const key of ['PATH','SystemRoot','ComSpec','PATHEXT','TEMP','TMP','TMPDIR','LANG'])if(process.env[key])env[key]=process.env[key]
const calls=[]
const mock=createServer((req,res)=>{
  if(req.method==='POST')calls.push(req.url)
  res.writeHead(400,{'Content-Type':'application/json'})
  res.end(JSON.stringify({error:'Unexpected model invocation'}))
})
async function listen(s){
  s.listen(0,'127.0.0.1')
  await once(s,'listening')
  return s.address().port
}
let web,output=''
async function until(label,cb,ms=16000){
  const end=Date.now()+ms
  do{
    if(web&&(web.exitCode!=null||web.signalCode!=null))throw Error('DSH exited')
    const result=await cb()
    if(result)return result
    await delay(100)
  }while(Date.now()<end)
  throw Error('UI did not reach '+label)
}
try{
  mkdirSync(home)
  mkdirSync(cwd)
  const modelPort=await listen(mock)
  const patch=resolve(tmp,'fixture.yml')
  writeFileSync(patch,readFileSync(resolve(root,'tests/fixture.yml'),'utf8').replace(':39183/v1',':'+modelPort+'/v1'))
  const plugin=process.argv.includes('--installed')?resolve(process.env.USERPROFILE??process.env.HOME,'Documents/DSH-AgentTeams/plugin'):resolve(root,'plugin')
  execFileSync(process.execPath,[cli,'plugin','--profile','web','add',plugin,'--offline','--ignore-scripts'],{env,cwd,windowsHide:true,timeout:45000})
  const reserve=createServer(),port=await listen(reserve)
  await new Promise(done=>reserve.close(done))
  const origin='http://127.0.0.1:'+port
  web=spawn(process.execPath,[cli,'web','--patch',patch,'--no-open','--host','127.0.0.1','--port',String(port)],{env,cwd,windowsHide:true})
  for(const stream of [web.stdout,web.stderr])stream.on('data',chunk=>{output+=chunk})
  const token=await until('DSH web',()=>output.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[\w.%-]+/)?.[0],60000)
  assert.equal(new URL(token).origin,origin)
  const response=await fetch(token,{redirect:'manual'})
  const cookie=response.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ')
  assert.ok(cookie)
  async function api(action,p={}){
    const r=await fetch(origin+'/plugins/dsh-agent-teams-local/api',{method:'POST',redirect:'error',
      headers:{cookie,origin,'x-dsh-teams':'1','content-type':'application/json'},
      body:JSON.stringify({action,...p}),signal:AbortSignal.timeout(15000)})
    const body=await r.json()
    assert.ok(r.ok,action+' '+JSON.stringify(body).slice(0,300))
    return body
  }
  const save=async profile=>(await api('save',{profile})).id
  const member=(name,allowDelegate=false)=>save({kind:'agent',name,model:'coder',provider:'lab',allowDelegate,policy:'inherit'})
  const leader=await member('负责人',true),a=await member('执行甲'),b=await member('执行乙')
  const team=await save({kind:'team',name:'工作流测试团队',leader,dispatchMode:'direct',members:[leader,a,b].map(id=>({id}))})
  assert.ok((await api('workspacePairs')).pairs.some(p=>p.preset==='agentteams-team-'+team))
  await withChrome(async({send,listen})=>{
    await send('Runtime.enable')
    const exceptions=[]
    listen((name,msg)=>{if(name==='Runtime.exceptionThrown')exceptions.push(msg.exceptionDetails.exception?.description?.slice(0,160))})
    for(const p of cookie.split('; '))await send('Network.setCookie',{url:origin,name:p.split('=')[0],value:p.slice(p.indexOf('=')+1)})
    await send('Page.navigate',{url:origin})
    const read=async expression=>{
      const res=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
      if(res.exceptionDetails)throw Error(res.exceptionDetails.exception.description)
      return res.result?.value
    }
    const expect=(expr,ms)=>until(expr,()=>read(expr),ms)
    const el=css=>'document.querySelector('+JSON.stringify(css)+')'
    const dialog='dialog.at33-workflows[open]'
    const button=(text,scope=dialog)=>'[...document.querySelectorAll('+JSON.stringify(scope+' button')+')].find(e=>e.clientWidth&&!e.disabled&&e.innerText.trim()==='+JSON.stringify(text)+')'
    const click=async expr=>{
      const point=await until(expr,()=>read("(()=>{const e="+expr+";if(!e||!e.clientWidth||e.disabled)return;e.scrollIntoView({block:'center',behavior:'instant'});const b=e.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;return e.contains(document.elementFromPoint(x,y))&&{x,y}})()"))
      for(const type of ['mouseMoved','mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1})
      await delay(180)
    }
    const shot=async name=>{
      if(process.argv.includes('--screenshots'))writeFileSync(resolve(sandbox,'external33-'+name+'.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    }
    try{
      await expect("window[Symbol.for('dsh.agent-teams-local.ui')]?.picker==='ready'")
      await delay(1700)
      if(await read(button('继续','body')+'!=null'))await click(button('继续','body'))
      await expect(el('.at-native-dock[data-at37-team]')+'!=null')
      const session=await read(el('[data-conversation-session]')+'?.dataset.conversationSession')
      const snapshot=await api('sessionInfo',{session})
      assert.equal(snapshot.team,team)
      const list=()=>api('externalWorkflow',{session,team,bindingId:snapshot.bindingId,op:'list'})
      if(!await read(el('.at9-side .at88-quick')+'?.clientWidth>0'))await click(el('button[aria-label=团队面板]'))
      await click(el('.at9-side [data-action=tools]'))
      await click(el('.at33-open'))
      await expect(button('导入文件')+'!=null')
      const {root:doc}=await send('DOM.getDocument')
      const {nodeId}=await send('DOM.querySelector',{nodeId:doc.nodeId,selector:dialog+' input[type=file]'})
      await send('DOM.setFileInputFiles',{nodeId,files:[example]})
      const source=el(dialog+' .at33-source')
      await expect(source+'?.value.length>40')
      assert.equal(await read(source+'.value'),file)
      await shot('editor')
      await click(button('保存'))
      await click(button('编辑'))
      await click(source)
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Home',code:'Home',windowsVirtualKeyCode:36,modifiers:2})
      await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Home',code:'Home',windowsVirtualKeyCode:36,modifiers:2})
      await send('Input.insertText',{text:'// 浏览器编辑验证\n'})
      await click(button('保存'))
      await click(button('查看并启用'))
      await expect(source+'?.value.startsWith("// 浏览器编辑验证")')
      await click(button('确认启用'))
      await click(button('运行'))
      await click(el(dialog+' textarea'))
      await send('Input.insertText',{text:'{"rows":[{"id":"A","amount":11},{"id":"B","amount":-1}]}'})
      await click(button('开始运行'))
      await expect(el('.at33-history')+'?.innerText.includes(\'"total":11\')')
      assert.ok(!(await read(el('.at33-history')+'.innerText')).split('\n').some(s=>s.trim()==='0'),'unexpected standalone zero in workflow history')
      const first=await list()
      assert.equal(first.items.length,1)
      assert.ok(first.items[0].enabled)
      assert.equal(first.runs.length,1)
      assert.deepEqual(JSON.parse(first.runs[0].message),{rows:2,invalid:[2],duplicates:[],total:11})
      console.log('Import, edit, review, enable and execute passed')
      await shot('result')
      await click(el(dialog+' [aria-label=关闭工作流]'))
      const editor=el('[data-composer-card] [contenteditable=true]')
      await click(editor)
      await send('Input.insertText',{text:'使用「数据质量统计」工作流，{"rows":[{"id":"A","amount":12}]}'})
      await delay(200)
      for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
      await expect(el('.at33-progress .at33-output')+'?.innerText.includes(\'"total":12\')',24000)
      await delay(700)
      await shot('main')
      const final=await list()
      assert.equal(final.runs.length,2)
      assert.deepEqual(final.runs.map(r=>r.status),['done','done'])
      assert.deepEqual(JSON.parse(final.runs[0].message),{rows:1,invalid:[],duplicates:[],total:12})
      assert.equal((await read(editor+'.innerText')).trim(),'')
      assert.deepEqual(calls,[])
      assert.deepEqual(exceptions,[])
      console.log('Main conversation direct execution passed. Two unique requests, zero model calls, zero browser errors.')
      // A disabled command must neither forward the draft to a model nor
      // create a hidden third run. Deletion retains the existing audit rows.
      await click(el('.at33-open'))
      await click(button('停用'))
      await expect(button('查看并启用')+'!=null')
      assert.equal((await list()).items[0].enabled,false)
      await click(el(dialog+' [aria-label=关闭工作流]'))
      await click(editor)
      const disabled='使用「数据质量统计」工作流，{"rows":[{"id":"B","amount":25}]}'
      await send('Input.insertText',{text:disabled})
      for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
      await expect(el('.at96-problem')+'?.innerText.includes("尚未启用")')
      assert.equal((await read(editor+'.innerText')).trim(),disabled)
      await click(el('.at33-open'))
      await click(button('编辑'))
      await click(button('删除'))
      await click(button('取消'))
      assert.equal((await list()).items.length,1)
      await click(button('删除'))
      await click(button('确认删除'))
      await expect(el(dialog)+'?.innerText.includes("暂无工作流")')
      await click(button('运行记录'))
      await expect('document.querySelectorAll(".at33-history").length===2')
      const removed=await list()
      assert.deepEqual(removed.items,[])
      assert.deepEqual(removed.runs.map(r=>r.id),final.runs.map(r=>r.id))
      assert.deepEqual(calls,[])
      assert.deepEqual(exceptions,[])
      console.log('Disable, rejected draft preservation, cancelled deletion, removal and retained history passed.')
    }catch(error){
      console.error('Visible text',await read('document.body.innerText.slice(-900)'),exceptions,calls)
      await shot('failure')
      throw error
    }
  })
} catch(error){
  console.error(output.replace(/token=\S+/g,'token=***').slice(-800))
  throw error
} finally{
  if(web&&web.exitCode==null&&web.signalCode==null){
    const exited=once(web,'exit')
    web.kill()
    await exited
  }
  mock.close()
  mock.closeAllConnections()
  rmSync(tmp,{recursive:true,force:true,maxRetries:5})
}
