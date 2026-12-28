// A second window has its own SQLite connection and checks the same live
// session. Its scheduler stays closed until the primary recovers the launch.
import {workerData,parentPort} from 'node:worker_threads'
import {TeamRoom} from '../plugin/teamroom.js'
import {Store} from '../plugin/store.js'

const {path,models,command,header,barrier}=workerData
const session={id:header.id,header,snapshotEvents:()=>[]}
const agent={id:header.id,status:'idle',session,model:{current:()=>models[0]}}
const workspace={id:'work',path,sessionIds:[session.id,'other']}
const ctx={agents:new Map([[session.id,agent]]),sessions:{get:id=>id===session.id?session:null},
  workspaceRegistry:{get:()=>workspace,list:()=>[workspace],archivedSessionIds:[]}}
const db=new Store(path)
const room=new TeamRoom(db,{ctx,catalog:async()=>models},{},ctx)
room.flow={closing:true}
try{
  const sync=new Int32Array(barrier)
  parentPort.postMessage({ready:true})
  if(Atomics.wait(sync,0,0,30000)==='timed-out')throw Error('Window synchronization timed out')
  const result=await room.group.workflow.act(command)
  parentPort.postMessage({result})
}catch(error){
  parentPort.postMessage({error:error.message})
}finally{
  await room.close()
  db.close()
}
