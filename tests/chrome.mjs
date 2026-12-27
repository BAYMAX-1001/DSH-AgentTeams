import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import {setTimeout as sleep} from 'node:timers/promises'

export function chromePath(){
  return [process.env.CHROME_BIN,...[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA]
    .filter(Boolean).flatMap(d=>['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe'].map(f=>join(d,f))),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>p&&existsSync(p))
}
// No open debugging port or user profile. Only the child process gets the pipe.
export async function withChrome(test,visible=false){
  const exe=chromePath()
  if(!exe)throw Error('未找到 Chrome，请设置 CHROME_BIN')
  const profile=await mkdtemp(join(tmpdir(),'dsh-browser-test-'))
  let child,recv='',seq=0,session,notify
  const pending=new Map()
  const largeHistory=process.argv.includes('--deep142')&&process.argv.some(v=>/^--turns138=(3000|5000|10000)$/.test(v))
  const close=()=>{
    for(const p of pending.values())p.reject(Error('测试浏览器已退出'))
    pending.clear()
  }
  const send=(method,params={},sid=session)=>new Promise((resolve,reject)=>{
    const id=++seq
    const timer=setTimeout(()=>{pending.delete(id);reject(Error('浏览器操作超时 · '+method))},largeHistory?150000:method==='Runtime.evaluate'&&process.argv.includes('--deep142')?30000:12000)
    pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}})
    child.stdio[3].write(JSON.stringify({id,method,params,sessionId:sid||undefined})+'\0')
  })
  try{
    child=spawn(exe,[...(visible?[]:['--headless=new']),'--user-data-dir='+profile,'--remote-debugging-pipe','--no-first-run','--no-default-browser-check',
      '--disable-background-networking','--disable-sync','--window-size=1280,900','about:blank'],
      {windowsHide:!visible,stdio:['ignore','ignore','ignore','pipe','pipe']})
    child.on('error',close).on('exit',close)
    child.stdio[3].on('error',close)
    child.stdio[4].on('error',close).setEncoding('utf8').on('data',chunk=>{
      recv+=chunk
      let end
      while((end=recv.indexOf('\0'))!==-1){
        const line=recv.slice(0,end);recv=recv.slice(end+1)
        if(!line)continue
        const m=JSON.parse(line),p=pending.get(m.id)
        if(p){
          pending.delete(m.id)
          if(m.error)p.reject(Error('浏览器拒绝操作 · '+m.error.code))
          else p.resolve(m.result)
        }else if(m.sessionId===session)notify?.(m.method,m.params)
      }
    })
    const {targetId}=await send('Target.createTarget',{url:'about:blank'})
    session=(await send('Target.attachToTarget',{targetId,flatten:true})).sessionId
    return await test({send,listen:cb=>{notify=cb;return ()=>{notify=null}}})
  }finally{
    if(child?.pid&&child.exitCode==null&&!child.signalCode){
      const done=once(child,'exit').catch(()=>{})
      await Promise.race([send('Browser.close',{},null).catch(()=>{}),done,new Promise(r=>setTimeout(r,600).unref())])
      await Promise.race([done,new Promise(r=>setTimeout(r,1200).unref())])
      if(child.exitCode==null&&!child.signalCode)child.kill()
    }
    close()
    await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:150}).catch(()=>{})
  }
}
