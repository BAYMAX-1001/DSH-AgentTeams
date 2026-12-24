import {safeForRecall} from './group-memory.js'
import {excluded,projectFileKind,stackHint} from './project-index-files.js'

// Pure metadata lookup shared by the synchronous prompt hook and browser
// planning. A filename is a hint, never evidence that a feature works.
const words=s=>s.normalize('NFKC').replace(/([A-Z])([A-Z][a-z])/g,'$1 $2')
  .replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase()
const stop=new Set(('the and for with check review project repo code file files source fix debug build implement change update '+
  'frontend backend front back end service controller api web ui page test tests spec sql docs doc js ts tsx jsx vue java py md '+
  '项目 代码 仓库 源码 定位 查询 文件 资料 查看 分析 相关 需求 改造 优化 修改 检查 验证 测试 用例 文档 功能 模块 前端 后端 接口 '+
  '实现 业务 逻辑 页面 服务 影响 依赖 范围 变更 数据 库表 开发 修复 问题 处理 排查').split(' '))
const concepts=[
  ['订单','order','orders'],['支付','pay','payment'],['退款','refund','refunds'],['结算','settlement'],
  ['商品','product','products'],['库存','stock','inventory'],['购物车','cart'],['发票','invoice'],
  ['账号','账户','account'],['用户','user','users'],['登录','登陆','login','signin'],['注册','register','signup'],
  ['权限','permission'],['角色','role'],['部门','department'],['客户','customer'],['会员','member'],
  ['搜索','search'],['列表','list'],['详情','detail'],['分页','pagination'],['报表','report'],['导出','export'],
  ['导入','import'],['上传','upload'],['下载','download'],['审核','审计','audit'],['审批','approval'],
  ['日志','log'],['通知','notification'],['消息','message'],['任务','task'],['设置','settings'],['首页','home']
]
export function queryTerms(query){
  const normalized=words(query.slice(0,4000)),keys=new Set()
  const chunks=normalized.match(/[\p{Script=Han}]{2,}|[a-z][a-z0-9]+/gu)||[]
  for(const key of chunks)if(!stop.has(key)&&key.length<=80&&!/^\p{Script=Han}{7,}/u.test(key))keys.add(key)
  for(const group of concepts)if(group.some(key=>keys.has(key)||/^\p{Script=Han}/u.test(key)&&normalized.includes(key)))
    for(const key of group)keys.add(key)
  for(const word of chunks)if(/^\p{Script=Han}/u.test(word))
    for(let i=1;i<word.length&&keys.size<48;i++){
      const key=word.slice(i-1,i+1)
      if(!stop.has(key))keys.add(key)
    }
  return [...keys].slice(0,48)
}

export function projectPath(name){
  return typeof name==='string'&&name.length>0&&name.length<=500&&
    name.split('/').every(p=>!excluded(p)&&!/^(?:shared|backups?)$/i.test(p))&&safeForRecall(name)
}
export function projectLayer({name,kind=projectFileKind(name)},moduleType){
  if(kind==='test'||kind==='doc')return kind
  if(kind==='database'||/\.(?:sql|prisma)$|(?:mapper|repository|dao)\.\w+$|(?:^|\/)(?:migrations?|schema|database|db|mappers?|dao|repositories)\//i.test(name))return 'database'
  if(kind==='config')return 'config'
  if(/\.(?:jsx|tsx|vue|svelte|html?|css|less|scss|wxml|wxss)$|(?:^|\/)(?:frontend|web|client|ui|pages?|views?|components?|miniprogram)\//i.test(name))return 'frontend'
  if(/(?:service(?:impl)?|usecase|logic|manager|domain|model)\.\w+$|(?:^|\/)(?:services?|business|domain|logic|models?|usecases?)\//i.test(name))return 'business'
  if(/(?:controller|handler|resource|routes?|router|api|endpoint)\.\w+$|(?:^|\/)(?:backend|server|api|controllers?|routes?|handlers?)\//i.test(name))return 'backend'
  const type=moduleType||stackHint(name.slice(name.lastIndexOf('/')+1))
  return ['frontend','mobile','miniapp'].includes(type)?'frontend':type==='backend'?'backend':'code'
}
const intents={
  frontend:/前端|界面|页面|组件|小程序|\b(?:ui|web|frontend|vue|react)\b/i,
  backend:/后端|接口|控制器|服务端|\b(?:api|backend|server|controller)\b/i,
  business:/业务|逻辑|规则|服务层|\b(?:service|business|logic|domain)\b/i,
  database:/数据库|建表|表结构|迁移|持久化|数据层|\b(?:sql|database|dao|mapper|db)\b/i,
  test:/测试|单测|回归|验收|用例|\b(?:tests?|qa|e2e|spec)\b/i,
  doc:/文档|说明书|设计稿|设计资料|需求说明|\b(?:docs?|readme)\b/i,
  config:/配置|部署|构建|\b(?:config|build)\b/i
}
const layers=text=>Object.keys(intents).filter(k=>intents[k].test(text))
export function locateProject(index,query,{limit=12,role='',fallback=false}={}){
  const keys=queryTerms(query),request=query.toLowerCase().replaceAll('\\','/')
  const wanted=layers(query),preferred=layers(role),hits=[]
  const byLayer=wanted.length&&!query.replace(/(?:定位|查找|查看|相关|前端|后端|业务|逻辑|接口|页面|数据库|测试|文档|项目|文件|代码|配置|模块|的|[，、和与\s])/g,'')
  const types=new Map(index.modules?.map(m=>[m.path,m.type]))
  for(const {name,kind,module} of index.files){
    if(!projectPath(name))continue
    const layer=projectLayer({name,kind},types.get(module)),base=name.slice(name.lastIndexOf('/')+1)
    const normalized=words(name),tokens=new Set(normalized.split(/[^\p{L}\p{N}]+/u))
    const lower=name.toLowerCase(),tail=words(base)
    const exact=request.includes(lower)?200:request.includes(base.toLowerCase())?120:0
    let score=exact
    for(const key of keys){
      const part=/^\p{Script=Han}/u.test(key)||key.length>=4
      if(tokens.has(key)||part&&lower.includes(key))
        score+=(tokens.has(key)?7:3)+(tail.includes(key)?5:0)
    }
    const topic=score>0
    if(!topic&&!fallback&&(keys.length&&!byLayer||wanted.length&&!wanted.includes(layer)))continue
    if(wanted.includes(layer))score+=7
    if(preferred.includes(layer))score+=4
    if(layer==='frontend'&&/页面|视图|组件/.test(query)&&/\/(?:views?|pages?|components?)\/|\.(?:vue|jsx|tsx|wxml|html?)$/i.test(name))score+=5
    if(!topic&&!score&&/^(?:readme\.md|main\.\w+|app\.\w+|index\.\w+)$/i.test(base))score=1
    if(score)hits.push({name,kind,module:module==='.'||projectPath(module)?module:undefined,layer,score,topic})
  }
  hits.sort((a,b)=>Number(b.topic)-Number(a.topic)||b.score-a.score||a.name.length-b.name.length||a.name.localeCompare(b.name))
  // Cover related layers before filling the remaining slots with near-duplicates.
  const seen=new Set(),first=[],rest=[]
  for(const {topic,...row} of hits){
    if(hits[0].topic&&!topic)break
    if(!seen.has(row.layer)){first.push(row);seen.add(row.layer)}
    else rest.push(row)
  }
  return {matches:first.concat(rest).slice(0,limit),total:first.length+rest.length}
}
