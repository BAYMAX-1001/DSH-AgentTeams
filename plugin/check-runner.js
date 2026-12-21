import {createHash} from 'node:crypto'
import {spawn} from 'node:child_process'
import {mkdtempSync,mkdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {dirname,join,resolve,sep} from 'node:path'
import {tmpdir} from 'node:os'
import {need} from './store.js'

// Never evaluate a shell command, npm lifecycle hook, or command supplied by a model.
// Select only literal Node entry files already admitted by SourceCopy.plan().
const testPath=/(^|\/)(?:test|tests)\/.*\.[cm]?js$|(?:^|[\/.])test\.[cm]?js$/i
const pathName=/^(?!-)(?:[\p{L}\p{N}_@.-]+\/)*[\p{L}\p{N}_@.-]+\.[cm]?js$/u
const bad='支持 node 路径.js 或 node --test。请在可信环境中自行运行其他命令。'
function entry(value,files,isTest){
  const words=typeof value==='string'?value.trim().split(/\s+/):[]
  const builtin=isTest&&words[1]==='--test'
  if(words[0]!=='node'||!builtin&&words.length!==2)return
  let paths=words.slice(builtin?2:1).map(s=>s.replace(/^\.\//,''))
  if(builtin&&paths.length===1&&/^(?:[\w.-]+\/)*\*\.(?:test\.)?[cm]?js$/.test(paths[0])){
    const [start,end]=paths[0].split('*')
    paths=[...files.keys()].filter(s=>s.startsWith(start)&&s.endsWith(end)&&!s.slice(start.length).includes('/')).sort()
    if(!paths.length)return
  }
  if(builtin&&!paths.length)paths=[...files.keys()].filter(s=>testPath.test(s)).sort()
  if(!paths.length||paths.length>100||paths.join(' ').length>12000||!paths.every(p=>pathName.test(p)&&files.has(p)&&!p.split('/').some(s=>s==='..'||s==='.')))return
  return {name:isTest?'测试':'构建',builtin,paths,command:value.trim().slice(0,500)}
}
export function strategy(files){
  let pkg={}
  if(files.has('package.json')){
    try{pkg=JSON.parse(files.get('package.json').data.toString('utf8').replace(/^\uFEFF/,''))}
    catch{return {error:'package.json 格式无效。'}}
  }
  const scripts=pkg?.scripts||{}
  const steps=[]
  if(['prebuild','postbuild','pretest','posttest'].some(k=>Object.hasOwn(scripts,k)))
    return {error:'项目依赖前置或后置脚本。'+bad}
  if(Object.hasOwn(scripts,'build')){
    const build=entry(scripts.build,files,false)
    if(!build)return {error:'无法识别构建入口。'+bad}
    steps.push(build)
  }
  const test=entry(scripts.test??'node --test',files,true)
  if(test)steps.push(test)
  else if(Object.hasOwn(scripts,'test'))return {error:'无法识别测试入口。'+bad}
  else return {error:'未找到 Node 测试入口。请添加测试文件或配置 scripts.test。'}
  const sealed=new Set(steps.flatMap(s=>s.paths))
  const digest=createHash('sha256')
  for(const path of [...files.keys()].sort()){
    if(sealed.has(path)||testPath.test(path)||/(^|\/)(?:package\.json|.*\.spec\.[cm]?js)$/i.test(path)){
      digest.update(JSON.stringify([path,createHash('sha256').update(files.get(path).data).digest('hex')]))
    }
  }
  return {steps,seal:digest.digest('hex'),commands:steps.map(s=>s.command)}
}
export function snapshot({baseline,delta}){
  const result=new Map(baseline)
  for(const [p,f] of delta)if(f)result.set(p,f);else result.delete(p)
  return result
}
function clean(text,root){
  return text.replaceAll(root,'<check>').replaceAll(root.split(sep).join('/'),'<check>')
    .replace(/\x1b\[[0-9;]*m|[\x00-\x08\x0b-\x1f\u202a-\u202e\u2066-\u2069]/g,'')
    .replace(/^.*(?:password|cookie|token|api[_-]?key|secret|bearer |authorization:|sk-[\w-]{12}|private key).*$/gim,'[已隐藏疑似敏感内容]')
    .slice(-2800)
}
function execute(root,step,signal,timeout){
  return new Promise(resolveResult=>{
    const start=Date.now()
    const writePaths=['dist','build','out','coverage','.tmp'].map(p=>join(root,p))
    const args=['--permission','--allow-fs-read='+root,...writePaths.map(p=>'--allow-fs-write='+p),
      '--max-old-space-size=192','--no-warnings',
      ...step.builtin?['--test','--experimental-test-isolation=none','--test-reporter=tap']:[],
      '--',...step.paths.map(p=>'./'+p)]
    const child=spawn(process.execPath,args,{cwd:root,windowsHide:true,shell:false,stdio:['ignore','pipe','pipe'],
      env:{CI:'1',NO_COLOR:'1',USERPROFILE:root,HOME:root,TMPDIR:join(root,'.tmp'),TEMP:join(root,'.tmp'),TMP:join(root,'.tmp')}})
    let stopped='',output='',size=0
    const stop=why=>{if(!stopped){stopped=why;child.kill('SIGKILL')}}
    const abort=()=>stop('已取消')
    const timer=setTimeout(()=>stop('执行超时'),timeout)
    signal.addEventListener('abort',abort,{once:true})
    if(signal.aborted)abort()
    const read=chunk=>{
      size+=chunk.length
      if(size>256*1024)stop('输出超过 256 KiB')
      else output+=chunk.toString('utf8')
    }
    child.stdout.on('data',read)
    child.stderr.on('data',read)
    child.on('error',()=>{stopped||='无法启动 Node'})
    child.once('close',code=>{
      clearTimeout(timer)
      signal.removeEventListener('abort',abort)
      const total=step.builtin?Number(output.match(/^# tests (\d+)\s*$/m)?.[1]||0):undefined
      const passed=step.builtin?Number(output.match(/^# pass (\d+)\s*$/m)?.[1]||0):undefined
      const issue=stopped||(/ERR_ACCESS_DENIED|ERR_PERMISSION_DENIED/.test(output)&&code!==0?'超出运行权限':
        code!==0?'退出码 '+(code??'未知'):step.builtin&&!passed?'没有实际通过的测试':'')
      const diagnostic=/ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND/.test(output)?'缺少模块':
        /AssertionError|ERR_ASSERTION/.test(output)?'断言未通过':/SyntaxError/.test(output)?'语法错误':''
      resolveResult({name:step.name,command:step.command,ok:!issue,issue,code,total,passed,
        diagnostic,elapsed:Date.now()-start,log:clean(output,root),repairable:!!(code>0&&!stopped&&issue.startsWith('退出码')&&diagnostic!=='缺少模块')})
    })
  })
}

// A fresh materialization from verified bytes. Never copy .git, node_modules,
// inherited environment, absolute source paths or generated outputs back.
export async function runChecks(files,{signal,timeout=30000,validate=()=>{},progress=()=>{}}){
  const plan=strategy(files)
  need(!plan.error,plan.error)
  signal.throwIfAborted()
  const parent=realpathSync.native(tmpdir())
  need(!/[*]/.test(parent),'临时目录无效')
  const root=mkdtempSync(join(parent,'dsh-check-'))
  try{
    for(const [p,f] of files){
      const dest=resolve(root,p)
      need(dest.startsWith(root+sep)&&!p.split(/[\\/]/).some(v=>['.','..',''].includes(v)),'文件路径无效')
      mkdirSync(dirname(dest),{recursive:true})
      writeFileSync(dest,f.data,{flag:'wx',mode:0o600})
    }
    for(const name of ['dist','build','out','coverage','.tmp'])mkdirSync(join(root,name),{recursive:true})
    const results=[]
    for(const step of plan.steps){
      await validate()
      signal.throwIfAborted()
      progress(step.name,results)
      const result=await execute(root,step,signal,timeout)
      results.push(result)
      if(!result.ok)break
    }
    return results
  }finally{
    if(dirname(root)===parent&&root.startsWith(join(parent,'dsh-check-')))rmSync(root,{recursive:true,force:true,maxRetries:3})
  }
}
