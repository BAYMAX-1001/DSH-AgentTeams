// Run with node from the unpacked package. Read-only, no imports from
// the installed plugin, no DSH process, no network and no credentials.
import {createHash} from 'node:crypto'
import {existsSync,readFileSync,readdirSync,realpathSync} from 'node:fs'
import {join,resolve,relative} from 'node:path'
import {homedir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {Script} from 'node:vm'

const home=resolve(process.env.DSH_HOME||join(homedir(),'.dsh'))
const web=join(home,'profiles','web')
const id='dsh-agent-teams-local'
const installed=join(web,'node_modules',id)
const source=fileURLToPath(new URL('./plugin/',import.meta.url))
const read=p=>{try{return readFileSync(p,'utf8')}catch{return null}}
const json=p=>{try{return JSON.parse(read(p))}catch{return null}}
const report=message=>{process.exitCode=1;console.log('请检查 · '+message)}
const version=p=>json(join(p,'package.json'))?.version
const digest=s=>createHash('sha256').update(s.replaceAll('\r\n','\n')).digest('hex')
const clean=v=>typeof v==='string'&&/^[0-9.]+$/.test(v)?v:'未知'

function check(){
  const expected=version(source)
  const loaded=json(join(home,'agent-teams-local','last-loaded.json'))?.version
  const config=json(join(web,'package.json'))
  const bundles=config?.dsh?.profile?.bundles
  const count=Array.isArray(bundles)?bundles.filter(b=>(Array.isArray(b)?b[0]:b?.name||b)===id).length:0
  console.log('发行包 '+clean(expected)+' · Web 安装 '+clean(version(installed))+' · 上次成功加载 '+clean(loaded))
  if(!config)return report('找不到 Web 配置，请核对运行 DSH 的账户和 DSH_HOME。')
  if(count!==1)report('Web bundles 登记了 '+count+' 次。请保留一个有效登记。')
  const patch=read(join(web,'cordis.patch.yml'))||''
  if(/^\s*(?:-\s*)?name:\s*['"]?dsh-agent-teams-local['"]?\s*(?:#.*)?$/m.test(patch))
    console.log('用户补丁另含同名配置，请核对是否额外插入了插件。dependencies 和 bundles 各有一项是正常的。')
  if(json(join(installed,'package.json'))?.name!==id)return report('Web 插件目录不存在或指向其他包。')
  if(!expected||version(installed)!==expected||loaded!==expected)report('安装与加载版本不一致，或尚未成功启动。')
  const same=!relative(realpathSync(source),realpathSync(installed))
  if(same)console.log('当前目录就是加载目录。若需对照原始文件，请在另一份全新解压的 Web 包内运行检查。')
  else{
    const files=readdirSync(source).filter(f=>/\.(js|json|yml|svg)$/.test(f))
    if(existsSync(join(source,'TEST_ENGINEER.md')))files.push('TEST_ENGINEER.md')
    for(const f of readdirSync(join(source,'locale')))if(f.endsWith('.json'))files.push(join('locale',f))
    for(const file of files){
      const a=read(join(source,file)),b=read(join(installed,file))
      if(!a||!b||digest(a)!==digest(b))report('缺失或内容不一致 · '+file)
    }
    console.log('已对照 '+files.length+' 个运行文件')
  }
  const client=read(join(installed,'client.js'))||''
  const server=read(join(installed,'index.js'))||''
  if(!client||!server)return report('前端或后台入口文件缺失。')
  for(const [name,text,needle] of [
    ['前端模块',client,'window.__ModuleLoader__.load('],['左侧入口',client,"name:'sidebar.panellist'"],
    ['消息渠道',client,"name:'settings.section',id:'message-channels'"],
    ['团队页面',client,'installTeamRoutes(register,enterNative,workspace)\n'],
    ['主接口',server,"kind:'exact',path,auth:"]]){
    const n=text.replaceAll('\r\n','\n').split(needle).length-1
    if(n!==1)report(name+' 注册语句匹配 '+n+' 次，请对照发行包。')
  }
  try{new Script(client)}catch{report('Node 无法解析前端文件。')}
  if(!process.exitCode)console.log('本地静态检查通过。运行状态请打开「智能体与团队 → 加载检查」。')
}
try{check()}catch{report('无法完成本地检查，请核对目录是否可读。')}
