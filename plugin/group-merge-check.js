import {extname} from 'node:path'
import vm from 'node:vm'
import {spawnSync} from 'node:child_process'
import {Worker,parentPort,workerData} from 'node:worker_threads'

const limit=1024*1024
const ok=()=>({ok:true})
const fail=reason=>({ok:false,reason})
const unavailable=()=>fail('合并检查暂时不可用，请重新读取文件后核对。')
const invalid=/[\u0000-\u0008\u000b\u000e-\u001f\ufffd]/
const markers=/^[\t ]*(?:<{7,}|>{7,}|\|{7,})(?:[ \t]|$)/m
const syntax=new Set(['.js','.mjs','.cjs','.json'])

function inspect(file,text,base){
  if(typeof file!=='string'||!file||file.length>4096||typeof text!=='string'||typeof base!=='string')
    return fail('合并缺少可核对的文本或文件名。')
  for(const value of [text,base]){
    if(value.length>limit||Buffer.byteLength(value)>limit)return fail('文本超过 1 MiB，请人工核对。')
    if(!value.isWellFormed()||invalid.test(value))return fail('内容包含二进制字节或无法识别的字符，请核对编码。')
  }
  if(text.startsWith('\ufeff')!==base.startsWith('\ufeff'))return fail('合并改变了文件的字节顺序标记，请核对编码。')
  if(!text.trim()&&base.trim())return fail('合并会清空文件，请核对变更。')
  const source=text.replace(/^\ufeff/,'')
  if(markers.test(source))return fail('合并内容含有未解决的冲突标记。')
  const ext=extname(file).toLowerCase()
  return syntax.has(ext)?{ext,source}:ok()
}

// JSON.parse silently keeps the last value of a repeated name. Scan only
// syntactically valid input and compare decoded names per object, including
// names written with escapes. Never evaluate a property or follow a URL.
function checkJson(source){
  try{JSON.parse(source)}catch{return fail('合并后的 JSON 语法无效。')}
  const stack=[]
  for(let i=0;i<source.length;i++){
    if(source[i]==='{'){
      if(stack.length>=512)return fail('合并后的 JSON 对象嵌套过深，请人工核对。')
      stack.push(new Set())
    }
    else if(source[i]==='}')stack.pop()
    else if(source[i]==='"'){
      const start=i
      while(source[++i]!=='"')if(source[i]==='\\')i++
      let j=i+1
      while(j<source.length&&source.charCodeAt(j)<=32)j++
      if(source[j]!==':')continue
      const key=JSON.parse(source.slice(start,i+1))
      const names=stack.at(-1)
      if(names.has(key))return fail('合并后的 JSON 存在同名字段，可能覆盖已有值。')
      names.add(key)
    }
  }
  return ok()
}

function parse({ext,source}){
  if(ext==='.json')return checkJson(source)
  // Parse only. No invoke, module linking, dependency resolution or preloads.
  if(ext!=='.mjs'){
    try{
      vm.compileFunction(source,['exports','require','module','__filename','__dirname'])
      return ok()
    }catch{
      if(ext==='.cjs')return fail('合并后的 CommonJS 语法无效。')
    }
  }
  if(vm.SourceTextModule){
    try{new vm.SourceTextModule(source);return ok()}catch{}
  }else{
    // Synchronous callers outside the DSH hot path may lack vm modules.
    const result=spawnSync(process.execPath,['--check','--input-type=module'],{
      input:source,stdio:['pipe','ignore','ignore'],windowsHide:true,env:{},timeout:2000})
    if(result.status===0)return ok()
    if(result.status!==1||result.error)return unavailable()
  }
  return fail('合并后的 JavaScript 语法无效。')
}

export function validateMergedText(file,text,base){
  const check=inspect(file,text,base)
  return check.ext?parse(check):check
}

// DSH pre-execution must not block the event loop while parsing modules.
// Share one bounded, short-lived parser across concurrent file checks.
if(workerData?.agentTeamsMergeParser===true&&parentPort){
  parentPort.on('message',request=>parentPort.postMessage(parse(request)))
}
let parser
function startParser(){
  const thread=new Worker(new URL(import.meta.url),{
    workerData:{agentTeamsMergeParser:true},env:{},execArgv:['--experimental-vm-modules','--no-warnings'],
    resourceLimits:{maxOldGenerationSizeMb:64}})
  const state={thread,jobs:[],bytes:0}
  const close=()=>{
    if(parser!==state)return
    parser=undefined
    clearTimeout(state.idle)
    for(const job of state.jobs){clearTimeout(job.timer);job.resolve(unavailable())}
    state.jobs.length=0
    thread.terminate().catch(()=>{})
  }
  state.close=close
  thread.on('error',close)
  thread.on('exit',close)
  thread.on('message',result=>{
    if(parser!==state)return
    const job=state.jobs.shift()
    clearTimeout(job.timer)
    state.bytes-=job.bytes
    job.resolve(result)
    if(!state.jobs.length){
      state.idle=setTimeout(close,1000)
      state.idle.unref()
      thread.unref()
    }
  })
  return state
}

export async function validateMergedTextAsync(file,text,base){
  const check=inspect(file,text,base)
  if(!check.ext)return check
  const bytes=Buffer.byteLength(check.source)
  let state
  try{state=parser??=startParser()}catch{return unavailable()}
  if(state.jobs.length>=1024||state.bytes+bytes>8*limit)return unavailable()
  return new Promise(resolve=>{
    clearTimeout(state.idle)
    state.thread.ref()
    state.jobs.push({resolve,bytes,timer:setTimeout(state.close,4000)})
    state.bytes+=bytes
    try{state.thread.postMessage(check)}catch{state.close()}
  })
}
