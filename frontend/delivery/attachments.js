// Only server-confirmed attachments carry download identities. A link
// can select one unique attachment, but never supplies a path to the API.
function DeliveryFiles({sid,data,item,row}){
  const files=deliveryEntries(item)
  if(item.deleted||!files?.length||!data.bindingId||data.sessionId!==sid)return null
  return h(DeliveryList,{sid,team:data.team,bindingId:data.bindingId,files,row,owner:item.key,revision:item.version,
    key:JSON.stringify([sid,data.team,data.bindingId,item.key,item.version,files])})
}
const deliveryKind='agentteams-delivery',deliveryId='local-agent-teams.delivery'
const deliveryTargets=new WeakMap()
let fileActions,deliveryMenus,desktopFiles,dismissDrawer,pendingActions55
const deliveryEntries=item=>item.kind==='reply'?
  item.media?.map(f=>({...f,key:item.key,run:item.run,version:item.version})):item.deliveries
