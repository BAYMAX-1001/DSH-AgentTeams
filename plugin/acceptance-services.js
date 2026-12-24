import {spawn,execFile} from 'node:child_process'
import {lstat,realpath} from 'node:fs/promises'
import {join,relative} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {createConnection} from 'node:net'
import {need,Notice} from './store.js'

export function loopback(url){
  if(!url)return false
  const u=new URL(url)
  return ['127.0.0.1','localhost','[::1]'].includes(u.hostname)
}
function listening(url){
  const u=new URL(url)
  return new Promise(resolve=>{
    const socket=createConnection({host:u.hostname.replace(/[\[\]]/g,''),port:Number(u.port)||(u.protocol==='https:'?443:80)})
    const end=ok=>{socket.destroy();resolve(ok)}
    socket.setTimeout(650,()=>end(false))
    socket.once('connect',()=>end(true)).once('error',()=>end(false))
  })
}
export async function siteReady(url){
  if(!loopback(url))return true
  try{
    const res=await fetch(url,{signal:AbortSignal.timeout(2000),redirect:'manual',credentials:'omit'})
    await res.body?.cancel()
    return res.ok||[301,302,303,307,308].includes(res.status)
  }catch{return false}
}
function kill(child){
  if(child.exitCode!==null||child.signalCode!==null||!child.pid)return
  if(process.platform==='win32'){
    execFile(join(process.env.SystemRoot,'System32','taskkill.exe'),['/T','/F','/PID',String(child.pid)],
      {windowsHide:true,timeout:5000},err=>{if(err&&child.exitCode===null)child.kill()})
  }else{
    try{process.kill(-child.pid,'SIGTERM')}catch{child.kill()}
    setTimeout(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL')},2000).unref()
  }
}
export const serviceKey=r=>JSON.stringify([r.session,r.bindingId])
export function stopServices(browser,key){
  const lease=browser.services.get(key)
  if(!lease)return
  browser.services.delete(key)
  clearTimeout(lease.timer)
  for(const child of lease.children)kill(child)
}
async function validateEntry(s){
  const path=join(s.cwd,s.args[0])
  try{
    const stat=await lstat(path)
    need(stat.isFile()&&stat.nlink===1&&!relative(path,await realpath(path))&&!relative(s.cwd,await realpath(s.cwd)),'入口已变化')
  }catch{throw new Notice(s.command+' 的入口不存在或是链接，请核对本机依赖和仓库后重新识别')}
}
function environment(){
  const allowed=/^(?:path|pathext|home|userprofile|appdata|localappdata|temp|tmp|tmpdir|windir|systemroot|lang|lc_all|comspec)$/i
  return {...Object.fromEntries(Object.entries(process.env).filter(([k])=>allowed.test(k))),HOST:'127.0.0.1',BROWSER:'none'}
}
// Only owner-confirmed, freshly re-derived Node/Vite entrypoints. This executes
// trusted repository code, not a sandbox. No shell, install, or lifecycle hook.
export async function startServices(browser,r,services,url,check){
  const key=serviceKey(r)
  need(!browser.closed&&!browser.services.has(key),'本会话已有临时服务，请先停止')
  need(loopback(url)&&services.length>0&&services.length<=4&&services.every(s=>s.args.length&&s.url)&&
    new Set(services.map(s=>s.url)).size===services.length,'仅支持不同本地端口的已识别服务')
  const lease={children:[],team:r.team,commands:services.map(s=>s.command)}
  browser.services.set(key,lease)
  const valid=()=>{
    need(!browser.closed&&browser.services.get(key)===lease,'本次启动已终止')
    check()
  }
  try{
    for(const s of services){
      await validateEntry(s)
      need(!await listening(s.url),s.url+' 端口已有服务，请取消勾选此项后复用，或核对占用端口')
    }
    for(const s of [...services].sort((a,b)=>Number(b.backend)-Number(a.backend))){
      valid()
      const child=spawn(process.execPath,[join(s.cwd,s.args[0]),...s.args.slice(1)],{cwd:s.cwd,shell:false,windowsHide:true,stdio:'ignore',
        detached:process.platform!=='win32',env:environment()})
      child.on('error',()=>{child.failed=true})
      lease.children.push(child)
      const until=Date.now()+18000
      for(;;){
        await delay(200)
        valid()
        need(!child.failed&&child.exitCode===null&&child.signalCode===null,s.command+' 已提前退出，请检查端口、依赖和项目环境变量')
        if(await listening(s.url))break
        need(Date.now()<until,s.command+' 未能监听 '+s.url+'，请核对端口或手动启动')
      }
    }
    need(await siteReady(url),'服务已启动但首页不可用，请核对入口、端口和依赖服务')
    valid()
    lease.timer=setTimeout(()=>stopServices(browser,key),60*60*1000)
    lease.timer.unref()
  }catch(e){
    if(browser.services.get(key)===lease)stopServices(browser,key)
    throw e
  }
}
