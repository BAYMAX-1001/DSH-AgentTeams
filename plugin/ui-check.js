import {randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import manifest from './package.json' with {type:'json'}

export const checkPath='/plugins/dsh-agent-teams-local/diagnostics'

export function hostVersion(){
  if(!process.argv[1])return '未知'
  let dir=dirname(process.argv[1])
  for(let i=0;i<5&&dir!==dirname(dir);i++,dir=dirname(dir)){
    try{
      const p=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'))
      if(p.name==='@deepseek-ai/dsh'&&/^\d[\w.+-]{0,50}$/.test(p.version))return p.version
    }catch{}
  }
  return '未知'
}

// Served by the owner-only API independently of client.js. Never load or
// evaluate scripts from the page under test or copy its boot configuration.
function checkUI(){
  const get=id=>document.getElementById(id)
  const mark=(id,text,ok)=>{
    get(id).textContent=text
    get(id).dataset.result=ok?'ok':'check'
  }
  const version=get('version').textContent
  const plugin='dsh-agent-teams-local'
  const ua=globalThis.navigator?.userAgent||''
  const browser=['Edg','Chrome','Firefox','Version'].map(k=>ua.match(new RegExp(k+'/([0-9.]{1,40})'))).find(Boolean)
  get('browser').textContent=browser?browser[0].replace('Version/','Safari/').replace('Edg/','Edge/'):'未知'
  let count=0,channel,stale=0,problem=false
  try{
    channel=new BroadcastChannel(plugin+':ui-check')
    channel.onmessage=({data:d})=>{
      if(typeof d?.sidebar!=='boolean'||typeof d.settings!=='boolean')return
      if(d.version!==version){
        stale++
        const other=/^\d[\w.+-]{0,50}$/.test(d.version)?'v'+d.version:'未知'
        mark('versions','另有 '+stale+' 个页面需要更新，最近响应版本为 '+other+'。请刷新对应标签页。',false)
        return
      }
      count++
      const parts=[d.sidebar?'左侧入口已注册':'左侧入口未注册',d.manager?'团队页面已注册':'团队页面未注册',
        d.settings?'设置已注册':'设置未注册',d.workspace?'工作区就绪':'等待工作区',
        d.native==='ready'?'会话增强就绪':d.native==='error'?'会话增强出错':'等待会话依赖',
        d.pictures==='ready'?'图片功能就绪':d.pictures==='error'?'图片功能出错':'等待图片依赖']
      const li=document.createElement('li')
      li.textContent='前端 v'+version+' · '+parts.join(' · ')
      const p=d.parts||{}
      const row=(label,ok,fallback,note)=>{
        const item=document.createElement('div')
        const result=ok?'正常':d.native==='waiting'?'等待检测':fallback?'已降级':'需要更新'
        item.textContent=label+' · '+result+(ok?'':' · '+note)
        item.dataset.result=ok?'ok':'check'
        li.append(item)
        if(!ok)problem=true
      }
      row('输入框',p.editor&&p.dock&&p.bar&&p.mention&&p.supplement&&d.picker==='ready',p.editor,
        '请核对点名、补充要求和切换草稿。')
      row('消息操作',p.user&&p.assistant&&p.command&&p.timeline!==false,p.user||p.assistant,
        '请在原始时间线核对消息，使用前检查分支入口。')
      row('会话导航',d.workspace&&p.navigate,d.sidebar,'可从会话列表打开已有对话。')
      row('团队面板',p.tab&&p.pane&&p.paneTitle&&p.header,p.dock,'请检查输入区的团队入口。')
      row('交付预览',p.delivery&&p.filePane&&p.fileTitle,p.dock,'仍可从交付中心下载。')
      row('图文增强',d.pictures==='ready',true,'请使用原生附件栏。')
      get('answers').append(li)
      problem=problem||!d.sidebar||!d.manager||!d.settings||d.native!=='ready'||!d.workspace||d.pictures!=='ready'
      mark('runtime','已收到 '+count+' 个同版本页面的响应',!problem)
      if(problem)mark('tip','部分组件未就绪。请对照上方状态检查 DSH 版本和浏览器控制台中的插件加载错误。',false)
      else mark('tip','请查看左侧「更多」并固定「智能体与团队」。在团队主会话中检查右上角「团队面板」。',true)
    }
    channel.postMessage('check')
    setTimeout(()=>{
      channel.close()
      if(!count)mark('runtime','未收到同版本页面的响应。保留另一个同地址的 DSH 标签页并刷新本页。',false)
    },2200)
  }catch{
    channel?.close()
    mark('runtime','当前浏览器无法检测其他标签页。',false)
  }
  async function inspect(){
    const options={cache:'no-store',credentials:'same-origin',redirect:'error'}
    try{
      const page=await fetch('/',options)
      if(!page.ok)throw Error()
      const html=await page.text()
      const path=html.match(/"id"\s*:\s*"dsh-agent-teams-local"\s*,\s*"url"\s*:\s*"(plugins\/\?\?dsh-agent-teams-local\/client\.js&rev=[a-zA-Z0-9._-]+)"/)?.[1]
      if(!path){
        mark('boot',html.includes(plugin+'/client.js')?'有插件记录，未识别此版本的加载地址。':'启动清单未找到团队脚本。请检查 Web 配置及 DSH 版本。',false)
        mark('asset','未检查',false)
        return
      }
      mark('boot','已登记团队脚本',true)
      const asset=await fetch('/'+path,options)
      if(!asset.ok)return mark('asset','请求失败，HTTP '+asset.status,false)
      const text=await asset.text()
      const ok=text.includes('dsh-agent-teams-local:ui-check')&&text.includes("version:'"+version+"'")&&text.includes('sidebar.panellist')
      mark('asset',ok?'已取得同版本前端脚本':'前端脚本内容或版本不匹配，请检查更新目录。',ok)
    }catch{
      for(const id of ['boot','asset'])if(!get(id).dataset.result)mark(id,'请求失败。请检查 DSH 登录状态和站点地址。',false)
    }
  }
  inspect()
}

export function uiCheck(req,res,peer){
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'}
  if(peer?.principal?.kind!=='owner'||req.method!=='GET'){
    res.writeHead(peer?.principal?.kind!=='owner'?403:405,headers)
    return res.end()
  }
  const key=randomBytes(18).toString('base64')
  const nonce="'nonce-"+key+"'"
  res.writeHead(200,{...headers,'Content-Type':'text/html; charset=utf-8',
    'Content-Security-Policy':"default-src 'none'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; style-src "+nonce+"; script-src "+nonce})
  res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>团队插件加载检查</title><style nonce="${key}">
body{margin:0;background:#f6f8fa;color:#182b35;font:15px/1.65 system-ui,sans-serif}
main{max-width:680px;margin:6vh auto;padding:24px}h1{font-size:26px;margin:0}p{color:#506471}
dl{background:white;border:1px solid #d8e1e5;border-radius:12px;padding:6px 20px}
div{padding:14px 0;border-bottom:1px solid #e6ebed}div:last-of-type{border:0}dt{font-weight:600}dd{margin:3px 0 0}
[data-result=ok]{color:#07695c}[data-result=check]{color:#995209}ul{padding-left:20px;font-size:14px}
a{color:#08685d}footer{font-size:13px;color:#627380}
</style><main><h1>团队插件加载检查</h1>
<p>请保持<a href="/" target="_blank" rel="noopener">本机 DSH</a> 在另一个同地址的标签页中打开。重新检查时刷新本页。</p>
<dl aria-live="polite"><div><dt>服务端</dt><dd data-result="ok">已运行 · v<span id="version">${manifest.version}</span></dd></div>
<div><dt>运行环境</dt><dd>DSH CLI · ${hostVersion()}　浏览器 · <span id="browser">未知</span></dd></div>
<div><dt>DSH 启动清单</dt><dd id="boot">检查中…</dd></div>
<div><dt>前端文件</dt><dd id="asset">检查中…</dd><dd id="versions"></dd></div>
<div><dt>浏览器中的插件</dt><dd id="runtime">等待同版本标签页…</dd><dd><ul id="answers"></ul></dd></div></dl>
<p id="tip">如果脚本正常且主页面已打开，但一直没有响应，请检查浏览器控制台中最早的插件加载错误。</p>
<footer>仅检查组件注册与接口可用性，实际交互请在会话中验证。不读取聊天记录，不更改团队或设置。</footer>
</main><script nonce="${key}">(${checkUI.toString()})()</script></html>`)
}
