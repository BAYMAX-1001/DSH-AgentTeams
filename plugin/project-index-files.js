import {constants,lstatSync} from 'node:fs'
import {lstat,open,realpath} from 'node:fs/promises'
import {dirname,join,parse,relative,resolve} from 'node:path'
import {Notice} from './store.js'
import {skipProjectName} from './source-copy.js'
import {extractDocument,limit as officeLimit} from './document-text.js'

export const issue=(code,message)=>Object.assign(new Notice(message),{code})
const unsafe=()=>issue('EUNSAFE','索引路径不安全或包含链接')
const stale=()=>issue('ESTALE','文件已变化，请刷新项目索引')
const binary=()=>issue('EBINARY','不支持的二进制文件或非 UTF-8 文本')
const large=()=>issue('EFBIG','文件超过本次读取指定的大小')
const refuse=/^(?:obj|bin|deriveddata|pods|carthage|__generated__|__snapshots__|bower_components|jspm_packages|web_modules|unpackage|deliverables|logs?|temp|tmp|cache|caches|artifacts|test-results|playwright-report|htmlcov|site-packages|dist-[\w-]+|cmake-build-[\w-]+|third[_-]?party|external|node_modules|typings|__pypackages__|wheels|eggs|packages\.lock\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|composer\.lock|go\.sum|cargo\.lock|poetry\.lock)$/i
const sensitive=/(?:^|[_.-])(?:credentials?|secrets?|private[-_]?keys?|api[-_]?keys?|access[-_]?tokens?|service[-_]?accounts?|passwords?|passwords?[-_]?file|kubeconfig|keystore|passwd|密钥|密码|凭据)(?:[_.-]|$)|\.(?:crt|cer|asc|gpg|p7b|p8|p12|keychain|mobileprovision|sops)(?:\.|$)/i
const invalid=/[<>:"/\\|?*\x00-\x1f\x7f]|[. ]$|~\d+(?:\.|$)|^(?:con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³])(?:$|\.)/i
export const excluded=name=>!name||invalid.test(name)||skipProjectName(name)||refuse.test(name)||sensitive.test(name)||/^browser-reports$/i.test(name)
export const binaryDocument=/\.(?:docx?|xlsx?|pptx?|pdf|od[tsp]|vsdx?|xmind|fig)$/i
const documents=/\.(?:mdx?|markdown|rst|adoc|asciidoc|txt|csv|tsv|rtf|mermaid|mmd|puml|plantuml|drawio|apib|raml|http|rest|har|bpmn|uxf|org)$/i
const database=/\.(?:sql|plsql|psql|ddl|dml|cql|dbml|prisma|hql|pgsql|mysql|sqlproj)$/i
const config=/\.(?:json[5c]?|ya?ml|toml|ini|config|properties|xml|gradle(?:\.kts)?|sln|[fc]sproj|vbproj|props|iml|mod|work|gemspec|podspec|tf|graphqls?|gql|proto|thrift|conf|cfg|plist|xcconfig|xcworkspacedata)$/i
const source=/\.(?:[cm]?[jt]sx?|vue|nvue|uvue|svelte|astro|wxml|wxs|wxss|axml|acss|swan|ttml|ttss|qml|ux|uts|ets|dart|html?|xhtml|css|less|s[ac]ss|styl|stylus|jspx?|ftl|vm|hbs|pug|ejs|twig|erb|razor|cshtml|vbhtml|as[cp]x?|php\d*|phtml|java|kts?|groovy|scala|clj[sc]?|py[iw]?|pyx|rb|rake|go|rs|[cf]sx?|vb|c|cc|cpp|cxx|c\+\+|h|hh|hpp|hxx|m|mm|swift|pas|d|lua|pl|pm|r|jl|exs?|erl|hrl|hs|ml|mli|elm|sol|coffee|sh|bash|zsh|ps1|psm1|bat|cmd|tcl|vhdl?|v|sv|zig|f90|vuex)$/i
const testDir=/^(?:tests?|__tests__|specs?|e2e|cypress|playwright|integration[-_]?tests?|unittests?|androidTest|测试|测试用例|测试文档|测试资料|自动化测试|单元测试|集成测试|验收用例)$/i
const docDir=/^(?:docs?|documentation|designs?|specifications?|文档|设计|设计文档|需求|需求文档|产品文档|原型|资料|说明文档|设计稿|接口文档|技术文档)$/i
const testName=name=>/(?:^|[._-])(?:tests?|specs?|cy|e2e)(?:[._-]|$)|\.feature$|测试用例|验收用例|回归测试|自动化测试/i.test(name)||
  /(?:Tests?|Spec)(?:\.[^.]+)$|^Test[A-Z]/.test(name)

// A directory named test_项目 and a class named Latest are both ordinary source.
// Only test directory components, delimited file tokens or case-sensitive Test count.
export function projectFileKind(path){
  if(typeof path!=='string')return null
  const parts=path.split('/')
  if(parts.some(excluded))return null
  const name=parts.pop()
  if(/(?:^|\.)(?:min|bundle|chunk|generated|g)\.[^.]+$|\.d\.ts\.map$/i.test(name))return null
  let kind
  if(binaryDocument.test(name)||documents.test(name)||/^(?:readme|changelog|license|authors|contributing)$/i.test(name))kind='doc'
  else if(database.test(name))kind='database'
  else if(config.test(name)||/^(?:dockerfile(?:\..*)?|makefile|gemfile|podfile|pipfile|procfile|cmakelists\.txt)$/i.test(name))kind='config'
  else if(source.test(name)||/\.feature$/i.test(name))kind='code'
  else return null
  if(testName(name)||parts.some(part=>testDir.test(part)))return 'test'
  if(kind==='code'&&parts.some(part=>docDir.test(part)))return 'doc'
  return kind
}

export const projectModuleTypes=Object.freeze(['frontend','backend','miniapp','mobile','database','docs','test','mixed','library','unknown'])
export const manifest=/^(?:package\.json|angular\.json|deno\.jsonc?|project\.config\.json|pubspec\.yaml|pom\.xml|(?:build|settings)\.gradle(?:\.kts)?|go\.(?:mod|work)|cargo\.toml|pyproject\.toml|setup\.py|requirements\.txt|manage\.py|composer\.json|gemfile|mix\.exs|package\.swift|.+\.(?:sln|[fc]sproj|vbproj))$/i
export function directoryType(name){
  if(/(?:小程序|小程式|(?:^|[._ -])(?:mini[-_]?program|mini[-_]?app|weapp|mp-weixin|uni[-_]?app|taro)(?:$|[._ -]))/i.test(name))return 'miniapp'
  if(/(?:移动端|安卓|手机客户端|(?:^|[._ -])(?:mobile|android|ios|flutter|app-ios|app-android|react-native)(?:$|[._ -]))/i.test(name))return 'mobile'
  if(/(?:后端|后台服务|服务端|微服务|接口服务|(?:^|[._ -])(?:back[-_]?end|server|api-server|services?|api|springboot|gateway)(?:$|[._ -]))/i.test(name))return 'backend'
  if(/(?:前端|客户端|管理端|管理后台|网页端|(?:^|[._ -])(?:front[-_]?end|web(?:app)?|client|ui|h5|admin|portal)(?:$|[._ -]))/i.test(name))return 'frontend'
  if(docDir.test(name)||/需求文档|设计文档|技术资料|项目文档|设计资料|业务文档|产品设计|原型设计/.test(name))return 'docs'
  if(testDir.test(name))return 'test'
  if(/^(?:sql|database|db|migrations?|schemas?|数据库|数据表|建表脚本|数据库脚本)$/i.test(name))return 'database'
}
export function stackHint(name){
  if(/\.(?:wxml|wxss|wxs|axml|ttml|swan|nvue|uvue)$|^project\.config\.json$/i.test(name))return 'miniapp'
  if(/\.(?:swift|dart|mm)$|^(?:androidmanifest\.xml|pubspec\.yaml)$/i.test(name))return 'mobile'
  if(/\.(?:[jt]sx|vue|svelte|astro|html?|ejs|pug|less|scss)$|^(?:vite|vue|next|nuxt|svelte|webpack)\.config\.|^angular\.json$/i.test(name))return 'frontend'
  if(/\.(?:java|php|go|py|rb|cs|kt|rs|scala|ex)$|^(?:pom\.xml|composer\.json|go\.mod|pyproject\.toml|gemfile|requirements\.txt|(?:api|server|routes?)\.[cm]?[jt]s)$/i.test(name))return 'backend'
}

// Windows TEMP often contains an 8.3 component such as ADMINI~1. Resolve
// that spelling only after ruling out every junction in the supplied path.
export function sameRoot(path,root){
  if(!relative(path,root))return true
  if(process.platform!=='win32'||!/~\d+(?:\.|\\|$)/.test(path))return false
  for(let part=path;dirname(part)!==part;part=dirname(part)){
    if(!lstatSync(part).isDirectory())return false
  }
  const left=lstatSync(path,{bigint:true}),right=lstatSync(root,{bigint:true})
  return left.dev===right.dev&&left.ino===right.ino&&left.birthtimeNs===right.birthtimeNs
}

export async function canonicalRoot(input){
  if(typeof input!=='string'||!input.trim())throw unsafe()
  const path=resolve(input)
  if(path===parse(path).root||process.platform==='win32'&&!/^[a-z]:\\[^:]*$/i.test(path))throw unsafe()
  if(!(await lstat(path)).isDirectory())throw unsafe()
  const root=await realpath(path)
  if(root===parse(root).root||!sameRoot(path,root))throw unsafe()
  return root
}

export async function checkDirectory(path){
  if(!(await lstat(path)).isDirectory()||relative(path,await realpath(path)))throw unsafe()
}

export const regular=info=>info.isFile()&&info.nlink===1n
export const version=info=>[info.size,info.mtimeNs,info.ctimeNs,info.dev,info.ino,info.birthtimeNs].join(':')
function verify(info,file){
  if(!regular(info))throw unsafe()
  if(version(info)!==file.version||Number(info.size)!==file.size)throw stale()
}

// The path is rechecked even for a cached index. Read via this one descriptor
// only, guarding against a file, directory or hard-link swap after traversal.
async function* fileChunks(root,file,{signal,chunkSize=65536,maxBytes=Infinity}={}){
  signal?.throwIfAborted()
  if(!projectFileKind(file?.name)||!file.version)throw unsafe()
  if(!Number.isSafeInteger(chunkSize)||chunkSize<1||!(maxBytes>=0))throw new RangeError('读取参数无效')
  if(file.size>maxBytes)throw large()
  root=await canonicalRoot(root)
  const path=join(root,file.name)
  await checkDirectory(dirname(path))
  verify(await lstat(path,{bigint:true}),file)
  const handle=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0))
  try{
    verify(await handle.stat({bigint:true}),file)
    if(relative(path,await realpath(path)))throw unsafe()
    let offset=0
    while(offset<file.size){
      signal?.throwIfAborted()
      const buffer=Buffer.allocUnsafe(Math.min(chunkSize,file.size-offset))
      const {bytesRead}=await handle.read(buffer,0,buffer.length,offset)
      if(!bytesRead)throw stale()
      offset+=bytesRead
      yield buffer.subarray(0,bytesRead)
    }
  }finally{
    try{
      // Check on early return as well, e.g. a caller only needs an excerpt.
      signal?.throwIfAborted()
      verify(await handle.stat({bigint:true}),file)
      verify(await lstat(path,{bigint:true}),file)
      await checkDirectory(dirname(path))
    }finally{await handle.close()}
  }
}

const credential=/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|\b(?:gh[pousr]_|github_pat_|sk-(?:proj-)?)[a-zA-Z0-9_-]{20,}|(?:^|[\n,{])[ \t]{0,64}["']?(?:api[_-]?key|(?:access|auth|refresh)[_-]?token|client[_-]?secret|password)["']?[ \t]{0,32}[:=][ \t]{0,32}["']?[A-Za-z0-9_+./=-]{8,}/i
function checked(text){
  if(text.includes('\0'))throw binary()
  if(credential.test(text)||/\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password)\s{0,32}=\s{0,32}["'\x60][A-Za-z0-9_+./=-]{8,}/i.test(text))
    throw issue('ESECRET','文件可能含有凭据，已跳过')
  return text
}
export {checked as checkedProjectText}
export async function* projectTextChunks(root,file,options={}){
  if(binaryDocument.test(file?.name))throw binary()
  const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
  let tail=''
  function decode(chunk,stream){
    try{return decoder.decode(chunk,{stream})}catch{throw binary()}
  }
  for await(const bytes of fileChunks(root,file,options)){
    const text=checked(tail+decode(bytes,true))
    // Delay the overlap until a credential split across reads can be detected.
    let end=text.length-256
    if(end>0&&/[\uD800-\uDBFF]/.test(text[end-1]))end--
    if(end>0){yield text.slice(0,end);tail=text.slice(end)}
    else tail=text
  }
  const rest=checked(tail+decode(undefined,false))
  if(rest)yield rest
}

export async function readProjectBytes(root,file,options={}){
  const bytes=[]
  for await(const part of fileChunks(root,file,options))bytes.push(part)
  return Buffer.concat(bytes)
}
export async function readProjectText(root,file,options={}){
  if(/\.(docx|xlsx)$/i.test(file?.name)){
    const maxBytes=Math.min(options.maxBytes??Infinity,officeLimit)
    return checked(extractDocument(file.name,await readProjectBytes(root,file,{...options,maxBytes})))
  }
  let value=''
  for await(const part of projectTextChunks(root,file,options))value+=part
  return value
}
