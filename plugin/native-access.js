import {agentPresetId} from './presets.js'

const reads=['read','read_image','glob','grep']

// Reserved child ids are recorded before the first DSH step. Credentials never
// come from browser parameters, a display name, or a model-generated message.
export function nativeAccess(ctx,db,session){
  if(!session?.id)return
  const link=db.get("SELECT * FROM bindings WHERE session=? AND scope IN ('native-child','native-root')",session.id)
  if(!link)return
  const row=db.get('SELECT snapshot,owner,run,status FROM threads WHERE id=?',link.thread)
  const snap=row&&JSON.parse(row.snapshot)
  const a=snap?.agents.find(m=>m.id===link.agent)
  const profiles=db.profiles()
  const current=profiles.find(m=>m.id===link.agent)
  const owner=profiles.find(m=>m.id===link.owner)
  const {parent,run,slot}=JSON.parse(link.signature)
  const child=link.scope==='native-child'
  const header=session.header
  const valid=row?.owner===link.owner&&row.run===run&&row.status==='running'&&
    a&&current?.enabled&&owner?.leader===snap.leader&&owner.members?.some(m=>m.id===a.id)&&
    header?.id===session.id&&header.cwd===link.root&&
    header.agentPreset===agentPresetId(a.id)&&header.parentSession===parent&&
    header.origin===(child?'subagent':'side')&&!header.isSeeded&&
    (child?db.get("SELECT 1 FROM stages WHERE run=? AND slot=? AND agent=? AND request=? AND state='running'",run,slot,a.id,session.id):
      a.id===snap.leader&&db.get('SELECT 1 FROM links WHERE thread=? AND agent=? AND session=?',link.thread,a.id,session.id))
  const permits=(p,name)=>p?.policy==='inherit'||p?.policy==='read'||p?.policy==='custom'&&p.tools?.includes(name)
  const who={...current,policy:'custom',tools:reads.filter(n=>permits(current,n)&&permits(a,n)),skills:[],mcp:[],skillMode:'selected',mcpMode:'selected',allowDelegate:false}
  return {...link,native:true,who,snap,a,denied:valid?null:'原生任务身份已失效或本次任务已结束'}
}
