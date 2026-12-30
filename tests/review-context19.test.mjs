import test from 'node:test'
import assert from 'node:assert/strict'
import {host,workerHost} from './compaction-host.mjs'
import {fixture,item} from './dispatch-fixture.mjs'
import {mergeHost,hostOptions} from './merge-host-fixture.mjs'
import {handoff} from '../plugin/compaction-memory.js'
const reduce=async(h,n=2)=>{for(let i=0;i<n;i++){if(i)h.chunks();assert.ok(await h.compact())}}
for(const n of [1,2,4,6,8])for(const count of [3,20,40,60])test('corrections after '+n+' compactions, history '+count,async t=>{
 const f=fixture(t)
 const text='处理东区报表。交付格式改为 CSV，以此为准。'+Array.from({length:count},(_,i)=>'更正：第'+i+'组订单改用最新的对照表，'+('补充样本'+i+'，').repeat(1)+'区'.repeat(55)+'。').join('')+'最终更正：交付格式改为 JSON，禁止提交 CSV。'+'其他说明。'.repeat(150)
 f.user('req',text)
 const h=await host(t,{f})
 await reduce(h,n);h.sync()
 const output=f.room.group.leaderContext(f.main.session)
 const cut=handoff([{key:'u:req',kind:'原问题',human:true,text}])
 assert.match(output,/改为 JSON/)
 assert.match(output,/禁止提交 CSV/)
 assert.match(cut,/改为 JSON/)
})
for(const [label,variant] of [['same','核对东区导出'],['polite','请帮我核对东区导出。'],['punct','核对东区导出；'],['markdown','**核对东区导出**'],['spaces','核对 东区导出']])test('dispatch '+label,async t=>{
 const f=fixture(t)
 f.user('q','交给甲核对东区导出。')
 const h=await host(t,{f})
 const [job]=await f.send([item('核对东区导出')],'first')
 await f.pending(1)
 await f.deliver(job,'已核对。')
 await reduce(h,6);h.sync()
 await f.restart()
 const res=await Promise.allSettled([f.send([item(variant)],'second')])
 await new Promise(r=>setTimeout(r,60))
 assert.equal(f.calls.length,1)
 assert.equal(f.db.get('select count(*) n from group_dispatches').n,1)
 assert.equal(res[0].status,'rejected')
 assert.match(res[0].reason.message,/已提交相同分工/)
})
for (const [label,patch] of [['same',{}],['relative',{file_path:'relative'}],['case',{file_path:'case'}],['default',{replace_all:false}],['caseAndDefault',{file_path:'case',replace_all:false}]]){
 test('same edit after compression '+label,{...hostOptions,skip:hostOptions.skip||label.startsWith('case')&&process.platform!=='win32'},async t=>{
 const f=await mergeHost(t,{base:'result=A\n',file:'src/orders.txt'})
 const [j]=await f.send([{...item('修改 '+f.file),writeScopes:[f.file]}])
 await f.pending(1)
 const a=f.agent(j),h=await workerHost(t,f,f.calls[0])
 a.session.snapshotEvents=()=>h.session.snapshotEvents()
 const args={old_string:'result=',new_string:'result=1+'}
 await f.ok(a,'read')
 await f.ok(a,'edit',args)
 assert.equal(f.text(),'result=1+A\n')
 await reduce(h,6)
 const p=patch.file_path==='case'?{...patch,file_path:f.pathname.replace('orders.txt','Orders.TXT')}:patch.file_path==='relative'?{file_path:f.pathname.replace('orders.txt','.\\orders.txt')}:patch
 await f.ok(a,'read',p.file_path?{file_path:p.file_path}:{})
 const r=await f.run(a,'edit',{...args,...p})
 assert.equal(r.isError,true);assert.match(JSON.stringify(r),/重复执行/);assert.equal(f.text().trim(),'result=1+A');console.log('REEDIT',label,r.isError,f.text().trim(),r.error?.message)
 h.dispose()
 })
}

test('large draft digest retains JSON escaping and Unicode at chunk boundaries, cleanup isolates live turns',async t=>{
 const {actionGuard}=await import('../plugin/compaction-actions.js')
 const {createHash}=await import('node:crypto')
 const {resolve}=await import('node:path')
 const f=fixture(t),guard=actionGuard(f.db)
 const link={scope:'ws-team',agent:f.leader,owner:f.team,workspace:f.room.group.current('main')}
 f.user('a','写入订单')
 const content=('订'.repeat(32767)+'📦\n"\\').repeat(4)
 const exec={agent:f.main,name:'write',callId:'one',arguments:{file_path:'orders.txt',content}}
 assert.equal(guard.check(link,exec),undefined)
 guard.execute(exec,()=>{})
 guard.finish(exec,{isError:false})
 const file=resolve(f.main.session.header.cwd,'orders.txt')
 const expected=createHash('sha256').update(JSON.stringify(['write',{content,file_path:process.platform==='win32'?file.toLowerCase():file}])).digest('hex')
 assert.equal(f.db.get('SELECT operation FROM compact_actions').operation,expected)
 const clean=(session,seq)=>f.hooks['session/event'](session,{seq,type:'turn/end'})
 clean({id:'unrelated'},100)
 clean(f.main.session,0)
 assert.equal(f.db.get('SELECT count(*) n FROM compact_actions').n,1)
 await f.end('完成')
 clean(f.main.session,f.events.at(-1).seq)
 assert.equal(f.db.get('SELECT count(*) n FROM compact_actions').n,0)
 assert.equal(f.db.get('SELECT count(*) n FROM compact_scopes').n,0)
})
