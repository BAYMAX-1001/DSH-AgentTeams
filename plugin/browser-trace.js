import {readFileSync,writeFileSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {field,need} from './store.js'
import {coverage,suiteFor} from './browser-profile.js'

// A step may depend on the rows created earlier in the same resource. Rebuild
// that resource with a new tag; never replay an individual POST or DELETE.
export function scopedSuite(plan,profile,selected){
  const suite=suiteFor(plan,profile)
  if(!suite.length&&plan.ai?.mode&&plan.design.cases.some(c=>c.key==='home'))
    suite.push({root:'/home',list:'/home',home:true,ops:[],entry:[],write:false})
  if(!selected)return {suite,focus:plan}
  const wanted=new Set(selected)
  const scope=suite.filter(r=>wanted.has(r.root))
  need(scope.length&&scope.length===wanted.size,'所选模块已变化，请重新生成用例')
  // An entry guard in another module is mandatory even during a partial
  // retry. Only run its read-only checks, always before the target.
  const gate=suite.find(r=>r.checkPage&&!wanted.has(r.root))
  if(gate){
    const first=suiteFor(plan,{...profile,access:'read'}).find(r=>r.root===gate.root)
    scope.unshift(first)
  }
  const d=plan.design
  const focus={...plan,design:{...d,resources:d.resources.filter(r=>wanted.has(r.root)||r.root===gate?.root),
    cases:d.cases.filter(c=>wanted.has(c.root||'/home'))}}
  return {suite:scope,focus}
}

const ownerSql="scope=? AND json_extract(summary,'$.session')=? AND json_extract(summary,'$.bindingId')=?"
export function traceRow(db,key,r,id){
  const row=db.get('SELECT summary FROM browser_checks WHERE '+ownerSql+' AND id=?',key,r.session,r.bindingId,field(id,50))
  need(row,'本次验收不属于当前会话或记录已失效')
  return JSON.parse(row.summary)
}

const why=(kind,label,hint,repairable=false)=>({kind,label,hint,repairable})
const interrupted=()=>why('interrupted','执行中断','核对最后一条回执和测试数据，再重新执行未完成的模块。')
const cleanup=()=>why('cleanup','清理待确认','按本轮测试标识核实剩余数据并确认清理。未确认前不会重跑。')
const tool=()=>why('tool','浏览器或定位异常','检查截图、浏览器连接及页面控件。确认定位方式或重新配对后复测。')
const access=()=>why('permission','权限或身份异常','检查测试账号、角色、页面入口和当前团队的授权。')
const environment=()=>why('environment','环境或服务异常','核对服务地址、部署版本、网络和接口状态。')
const review=()=>why('review','配置或资料已变化','检查项目范围、代码版本和授权，重新生成并确认用例。')
const unresolved=()=>why('unknown','需要核实','请对照失败步骤的请求、响应和截图核对原因。')
const businessChecks={
  'api-search':['查询未命中本轮数据','无结果查询错误'],
  'api-page':['分页边界错误，末页之后仍有记录或响应格式不正确','相同查询条件下的分页总数与本轮记录数不符','分页结果重复、遗漏或包含无关数据'],
  'api-delete':['删除后仍返回原记录'],
  'api-detail':['详情内容与创建回执不符'],
  'api-edit':['修改后读取的值不一致']
}
function createdHere(round,item,resource){
  const tag=item.batchTag||round?.tag,field=resource.field||'title'
  if(!/^AT-[a-f0-9]{12}$/.test(tag))return false
  for(const prev of round.items){
    if(prev===item)break
    if(prev.root!==item.root||prev.key!=='api-create'||prev.layer!=='API'||!prev.ok||prev.batchTag!==item.batchTag)continue
    return prev.requests?.some(q=>{
      const value=q.input?.[field],row=q.output?.data??q.output
      return q.method==='POST'&&q.path===resource.create&&q.status===201&&
        typeof value==='string'&&value.startsWith(tag+'-')&&/^\d{1,2}-api$/.test(value.slice(tag.length+1))&&
        row?.[field]===value&&row?.id!=null
    })
  }
  return false
}
function classify(item,suite,round){
  const {key,error='',requests=[]}=item
  if(key==='identity'||key==='entry'||requests.some(q=>q.status===401||q.status===403)||/授权|权限|SCOPE_|DENIED|NOT_AUTHORIZED/.test(error))return access()
  if(key==='cleanup'||key==='api-cleanup'||key==='api-reconcile')return cleanup()
  if(/浏览器|截图|控件|取证|Chrome|配对|调试|定位|OUTCOME_UNKNOWN|DISCONNECTED/i.test(error))return tool()
  if(/网络|超时|访问项目首页|未就绪|连接/.test(error)||requests.some(q=>!q.status||[408,429,502,503,504].includes(q.status)))return environment()
  if(requests.some(q=>q.status>=500))return why('service','服务请求失败','检查服务端日志并核实测试环境。仅凭错误状态不会自动修改代码。')
  if(/用例|缺少响应字段|断言|数据格式|不支持|无法安全推断/.test(error)||key==='coverage')
    return why('case','用例或契约待核对','核对预期字段、页面文案和接口定义，必要时调整后重新生成用例。')
  // Only the driver's fixed, data-backed business assertions can authorize
  // rework. Do not send arbitrary browser response/error text to a developer.
  const resource=suite.find(r=>r.root===item.root)
  const path=key==='api-detail'?resource?.detail:key==='api-edit'?resource?.detail||resource?.list:resource?.list
  if(item.layer==='API'&&resource?.write&&businessChecks[key]?.includes(error)&&resource.ops.includes(key.slice(4))&&
      createdHere(round,item,resource)&&requests.every(q=>q.status>=200&&q.status<300)&&
      requests.some(q=>q.method==='GET'&&q.path===path&&q.output!=null&&typeof q.output==='object'&&q.output.success!==false))
    return why('application','业务结果与回读不符','本轮测试数据回读未通过，请核对实现和对应的断言。',true)
  return unresolved()
}
export function diagnose(run,suite=[]){
  const round=run.rounds.at(-1)
  if(run.status==='通过')return null
  if(run.status==='已停止')return interrupted()
  if(run.status==='覆盖不全')return why('coverage','部分场景未验证','核对未执行的断言与人工项，保留已验证的结果。')
  if(run.status==='环境阻塞')return access()
  if(run.review)return review()
  if(round?.uncertain||round?.remaining?.length)return cleanup()
  const failed=round?.items.filter(i=>!i.ok)||[]
  if(failed.length){
    const list=failed.map(i=>classify(i,suite,round))
    const blocked=list.find(d=>!d.repairable)
    if(blocked)return blocked
    if(round.failure!==failed[0].key||round.uncertain!==false||!Array.isArray(round.remaining)||round.remaining.length||round.coverage?.missingGuard)return unresolved()
    return list[0]
  }
  if(/已变化|重新生成|配置|授权/.test(run.note))return review()
  return classify({error:run.note},suite)
}

function view(row,job,project){
  const {session,bindingId,version,open,...data}=row
  data.open=!!open&&job?.id===row.id
  if(open&&job?.id!==row.id){
    Object.assign(data,{stage:'已中断',status:'已中断',note:'服务已中断，已保留最后一次执行记录。',diagnosis:interrupted()})
  }
  const same=project?.version===version||project?.acknowledged===row.id
  data.resumable=!!(same&&!job&&!project?.barrier&&data.retryRoots?.length&&data.hash&&data.status!=='通过'&&!data.review)
  return data
}
export function history(db,key,r,job,project){
  return db.all('SELECT summary FROM browser_checks WHERE '+ownerSql+' AND id<>? ORDER BY rowid DESC LIMIT 10',
    key,r.session,r.bindingId,job?.id||'').map(({summary})=>view(JSON.parse(summary),job,project))
}
export function interruptedRun(db,key,project){
  const previous=db.get('SELECT summary FROM browser_checks WHERE scope=? ORDER BY rowid DESC LIMIT 1',key)
  if(!previous)return false
  const row=JSON.parse(previous.summary)
  return (!!row.open||row.status==='已停止')&&row.version===project.version
}
export function traceDetail(db,key,r,p,job,project){
  const row=traceRow(db,key,r,p.id)
  if(p.op==='evidence'){
    need(Number.isSafeInteger(p.round)&&p.round>=1&&Number.isSafeInteger(p.index)&&p.index>=0,'请指定有效的轮次和步骤')
    const step=db.get('SELECT content FROM browser_trace_steps WHERE run=? AND round=? AND idx=?',row.id,p.round,p.index)
    need(step&&JSON.parse(step.content).screenshot,'此步骤没有截图')
    const file=picture(db,row.id,p.round,p.index),s=lstatSync(file)
    need(s.isFile()&&s.nlink===1&&s.size<=8*1024*1024,'截图不可用')
    return {image:readFileSync(file,'base64')}
  }
  const detail=view(row,job,project)
  if(p.op==='resume'){
    need(detail.resumable&&p.confirmed===true,'请确认重测范围，或重新核对项目版本和数据清理状态')
    const roots=p.root?[field(p.root,200)]:detail.retryRoots
    need(roots.every(root=>detail.retryRoots.includes(root)),'只能重测本次验收未完成的模块')
    return {id:row.id,hash:detail.hash,roots}
  }
  const stages=db.all('SELECT content FROM browser_trace_events WHERE run=? ORDER BY rowid',row.id).map(x=>JSON.parse(x.content))
  const steps=db.all('SELECT content FROM browser_trace_steps WHERE run=? ORDER BY round,idx',row.id).map(x=>JSON.parse(x.content))
  return {...detail,steps,stages}
}

const picture=(db,id,round,index)=>join(db.base,'browser-reports',id,'r'+(round-1)+'-step'+(index+1)+'.jpg')
export function initTraces(db){
  db.db.exec('CREATE TABLE IF NOT EXISTS browser_trace_steps(run TEXT,round INTEGER,idx INTEGER,content TEXT,PRIMARY KEY(run,round,idx));'+
    'CREATE TABLE IF NOT EXISTS browser_trace_events(run TEXT,content TEXT);'+
    'CREATE INDEX IF NOT EXISTS browser_trace_by_run ON browser_trace_events(run);'+
    'CREATE INDEX IF NOT EXISTS browser_checks_by_scope ON browser_checks(scope)')
}
function plannedSteps(suite,profile){
  let total=0
  const homeOnly=!suite.some(r=>!r.apiOnly&&(r.ui||r.entry.length||r.write))
  for(const [i,r] of suite.entries()){
    if(profile.role)total++
    if(r.checkPage)total++
    if(!r.home)total++
    if(r.write)total+=r.ops.length+1
    if(r.home||!i&&homeOnly)total++
    if(!r.apiOnly&&(r.write||r.ui||r.entry.length)){
      total++
      if(r.write){
        total+=r.ops.length
        if(r.ops.includes('search')||r.ops.includes('page'))total++
        if(!r.ops.includes('delete')||r.ops.includes('search')||r.ops.includes('page'))total++
      }
    }
  }
  return total
}
export class BrowserTrace{
  constructor(db,key,run,version){
    this.db=db
    this.key=key
    this.run=run
    this.summary={id:run.id,session:run.session,bindingId:run.bindingId,version,open:true,status:'执行中',
      started:run.started,reason:run.reason,sourceId:run.sourceId,mode:run.mode,rounds:0,completed:0,failed:0,total:0,
      roots:[],retryRoots:[],lastStep:'',stage:'',note:''}
    this.phase('核对项目与用例')
  }
  flush(){
    const s=this.summary
    this.db.sql('INSERT INTO browser_checks(id,scope,summary) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET summary=excluded.summary',
      s.id,this.key,JSON.stringify(s))
  }
  phase(stage,note=''){
    const s=this.summary
    if(s.stage===stage&&!note)return false
    s.stage=stage
    const item={stage,time:new Date().toISOString(),round:s.rounds,note}
    this.db.sql('INSERT INTO browser_trace_events VALUES(?,?)',s.id,JSON.stringify(item))
    this.flush()
    return true
  }
  progress(){return view(this.summary,{id:this.run.id})}
  begin(round,suite,profile){
    const roots=this.run.selected||suite.map(r=>r.root)
    Object.assign(this.summary,{hash:round.hash,roots,retryRoots:roots,rounds:this.run.rounds.length,
      completed:0,failed:0,total:plannedSteps(suite,profile),lastStep:'',diagnosis:null})
    this.phase(this.run.rounds.length>1?'复测':'准备执行',round.tag)
  }
  record(item,index){
    const s=this.summary,{image,...details}=item
    const step={...details,round:s.rounds,index,screenshot:!!image}
    if(image)writeFileSync(picture(this.db,s.id,s.rounds,index),Buffer.from(image,'base64'),{flag:'wx'})
    this.db.tx(()=>{
      this.db.sql('INSERT INTO browser_trace_steps VALUES(?,?,?,?)',s.id,s.rounds,index,JSON.stringify(step))
      s.lastStep=[item.root,item.label].filter(Boolean).join(' · ')
      s.completed++
      if(!item.ok)s.failed++
      s.total=Math.max(s.total,s.completed)
      const stage=item.key?.includes('cleanup')?'清理测试数据':item.layer==='API'?'接口测试':'页面测试'
      if(!this.phase(stage))this.flush()
    })
  }
  assess(round,plan,profile){
    const s=this.summary
    const buckets=new Map(s.roots.map(root=>[root,{cases:[],resources:[],entries:[]}]))
    for(const item of round.items)buckets.get(item.root)?.entries.push(item)
    for(const resource of plan.design.resources)buckets.get(resource.root)?.resources.push(resource)
    for(const c of plan.design.cases)buckets.get(c.root||'/home')?.cases.push(c)
    s.retryRoots=s.roots.filter(root=>{
      const {entries,resources,cases}=buckets.get(root)
      if(!entries.length||entries.some(i=>!i.ok))return true
      return !!coverage({design:{resources,cases}},profile,entries).missing
    })
  }
  finish(){
    const run=this.run,s=this.summary
    if(run.status==='通过')s.total=s.completed
    Object.assign(s,{status:run.status,note:run.note,open:false,rounds:run.rounds.length,review:!!run.review,
      design:!!s.design,diagnosis:run.diagnosis,ended:new Date().toISOString()})
    this.phase(run.status==='通过'?'完成':run.status==='已停止'?'已停止':'待复核',run.note)
  }
}
