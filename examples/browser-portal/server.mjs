import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'

export async function demo(port=0){
  let seq=20
  const state={rename:false}
  const rows=[{id:'20',name:'已有事项'}]
  const routes=[]
  // Each verb uses a different URL. The page itself is not the application entry point.
  const app=Object.fromEntries(['get','post','patch','delete'].map(method=>[method,(path,fn)=>routes.push({
    method:method.toUpperCase(),pattern:new RegExp('^'+path.replace(':id','([0-9]+)')+'$'),fn
  })]))
  app.get('/api/overview',()=>({count:rows.length}))
  app.get('/api/issues/list',({params})=>{
    const keyword=params.get('keyword')||'',pageNum=Number(params.get('pageNum')||1)
    const pageSize=3
    const found=rows.filter(x=>x.name.includes(keyword))
    return {items:found.slice((pageNum-1)*pageSize,pageNum*pageSize),pageSize,total:found.length}
  })
  app.get('/api/issues/detail/:id',({row})=>row)
  app.post('/api/issues/add',({body})=>{
    if(!body.name)return
    const row={id:String(++seq),name:body.name}
    rows.unshift(row)
    return row
  })
  app.patch('/api/issues/update/:id',({row,body})=>{
    if(!row||!body.name)return
    row.name=body.name
    return row
  })
  app.delete('/api/issues/remove/:id',({row})=>row&&rows.splice(rows.indexOf(row),1)[0])
  const server=createServer(async(req,res)=>{
    const {pathname,searchParams:params}=new URL(req.url,'http://localhost')
    if(['/', '/work', '/work/issues'].includes(pathname)){
      const file=pathname==='/'?'index':pathname==='/work'?'work':'issues'
      res.writeHead(200,{'content-type':'text/html;charset=utf-8'})
      const html=await readFile(new URL('./'+file+'.html',import.meta.url),'utf8')
      if(state.home&&file==='index')return res.end(state.home(html))
      return res.end(state.rename?html.replaceAll('#store','#save-item').replace('id="store">保存','id="save-item">提交'):html)
    }
    const found=routes.find(r=>r.method===req.method&&r.pattern.test(pathname))
    if(!found){res.writeHead(404);return res.end()}
    const id=pathname.match(found.pattern)[1],row=rows.find(x=>x.id===id)
    let input='',body={}
    for await(const chunk of req)input+=chunk
    if(input)try{body=JSON.parse(input)}catch{}
    const data=found.fn({row,params,body})
    res.writeHead(!data?422:req.method==='POST'?201:200,{'content-type':'application/json'})
    res.end(JSON.stringify({data,secret:'do-not-store'}))
  })
  await new Promise((ok,no)=>server.once('error',no).listen(port,'127.0.0.1',ok))
  return {server,rows,state,url:'http://127.0.0.1:'+server.address().port+'/'}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log((await demo(4181)).url)
