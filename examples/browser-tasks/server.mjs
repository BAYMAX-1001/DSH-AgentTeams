// Local disposable acceptance project. Restarting resets the in-memory records.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
export async function demo(port=0,{broken=false,lostReceipt=false}={}){
  const api='/api/tasks',rows=[{id:'1',title:'产品评审'},{id:'2',title:'整理会议纪要'}]
  let seq=2
  const server=createServer(async(req,res)=>{
    const {pathname,searchParams:q}=new URL(req.url,'http://localhost')
    const json=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify({data,token:'mock-private-value'}))}
    if(pathname==='/'){
      res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'})
      return res.end(await readFile(new URL('./index.html',import.meta.url)))
    }
    const index=rows.findIndex(r=>api+'/'+r.id===pathname)
    if(req.method==='GET'){
      if(index!==-1)return json(rows[index])
      if(pathname!==api)return json(null,404)
      const start=(Number(q.get('page')||1)-1)*2
      const filtered=rows.filter(r=>r.title.includes(q.get('q')||''))
      return json({items:filtered.slice(start,start+2),total:filtered.length})
    }
    if(req.method==='DELETE'&&index!==-1)return json(rows.splice(index,1)[0])
    let body=''
    for await(const chunk of req)body+=chunk
    let title
    try{title=JSON.parse(body).title}catch{}
    if(!title||typeof title!=='string'||title.length>80)return json(null,400)
    if(req.method==='POST'&&pathname===api){
      rows.unshift({id:String(++seq),title})
      if(lostReceipt)return json({accepted:true},202)
      return json(rows[0],201)
    }
    if(req.method==='PUT'&&index!==-1){
      if(broken)return json(null,422)
      rows[index].title=title
      return json(rows[index])
    }
    json(null,404)
  })
  await new Promise((ok,no)=>server.once('error',no).listen(port,'127.0.0.1',ok))
  return {rows,server,url:'http://127.0.0.1:'+server.address().port+'/'}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log((await demo(4179)).url)
