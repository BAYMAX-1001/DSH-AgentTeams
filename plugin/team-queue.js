// Each workspace project holds one team slot while it schedules work. A paused
// project releases it after the last model call drains. Approval ends a launch
// and obtains a fresh slot on resume. Queue membership is rebuilt from jobs.
export class TeamQueue {
  constructor(limit=2){
    this.limit=limit
    this.teams=new Map()
    this.projects=new Map()
  }
  create(team,id,signal){
    if(this.projects.has(id))throw Error('Duplicate live project')
    const pool=this.teams.get(team)||{active:new Set(),waiting:[],tickets:new Set()}
    this.teams.set(team,pool)
    const ticket={id,paused:false}
    pool.tickets.add(ticket)
    this.projects.set(id,{ticket,pool})
    const admit=()=>{
      while(pool.waiting.length&&pool.active.size<this.limit){
        const next=pool.waiting.shift()
        pool.active.add(next)
        next.resolve()
        next.resolve=next.reject=null
      }
    }
    const close=()=>{
      if(!pool.tickets.delete(ticket))return
      signal.removeEventListener('abort',closeQueued)
      this.projects.delete(id)
      pool.active.delete(ticket)
      const index=pool.waiting.indexOf(ticket)
      if(index>=0){
        pool.waiting.splice(index,1)
        ticket.reject(signal.reason||new Error('项目已结束'))
      }
      admit()
      if(!pool.tickets.size)this.teams.delete(team)
    }
    // A cancelled, already executing job must drain before admitting a successor.
    const closeQueued=()=>{if(!pool.active.has(ticket))close()}
    signal.addEventListener('abort',closeQueued,{once:true})
    return {
      enter(){
        if(signal.aborted){close();return Promise.reject(signal.reason)}
        if(!pool.tickets.has(ticket))return Promise.reject(new Error('项目已关闭'))
        if(pool.active.has(ticket))return Promise.resolve()
        if(ticket.resolve)return ticket.promise
        ticket.paused=false
        ticket.promise=new Promise((resolve,reject)=>{ticket.resolve=resolve;ticket.reject=reject})
        pool.waiting.push(ticket)
        admit()
        return ticket.promise
      },
      park(){
        if(pool.active.delete(ticket)){ticket.paused=true;admit()}
      },
      get paused(){return ticket.paused},
      close
    }
  }
  state(id){
    const item=this.projects.get(id)
    const position=item?item.pool.waiting.indexOf(item.ticket)+1:0
    return {queued:position>0,position,limit:this.limit,paused:!!item?.ticket.paused}
  }
}
