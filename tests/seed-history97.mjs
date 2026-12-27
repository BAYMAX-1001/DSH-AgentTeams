import assert from 'node:assert/strict'
import {appendFile,readFile,readdir,realpath} from 'node:fs/promises'
import {basename,dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {constants,zstdCompressSync,zstdDecompressSync} from 'node:zlib'

// Called only after the disposable fixture host has exited. Keep the original
// delegation, real attachment and first round intact. Clone its completed DSH
// events in fresh, checksummed frames. The original plugin is never patched.
export async function seedHistory97(home,session,turns){
  assert.ok([100,500,1000,3000,5000,10000].includes(turns))
  assert.match(session,/^session-[a-f0-9-]+$/i)
  assert.equal(dirname(await realpath(home)),await realpath(tmpdir()))
  assert.match(basename(home),/^dsh-agent-teams-test-[a-z0-9]{6}$/i)
  const root=join(home,'sessions')
  const matches=(await readdir(root,{recursive:true})).filter(f=>
    basename(f)==='session.v4.jsonl.zstd'&&basename(dirname(f))===session)
  assert.equal(matches.length,1)
  const file=join(root,matches[0])
  assert.equal(await realpath(file),file)
  const raw=zstdDecompressSync(await readFile(file)).toString('utf8')
  assert.ok(raw.endsWith('\n'))
  const [header,...events]=raw.trimEnd().split('\n').map(line=>JSON.parse(line))
  assert.equal(header.id,session)
  assert.equal(header.version,4)
  // A model turn can contain a second, runtime-injected context message.
  // It is unrelated to the user question and must not duplicate an ID.
  const template=events.slice(events.findLastIndex(e=>e.type==='turn/start')-1)
    .filter(e=>e.type!=='user/message'||e.data.source?.kind==='user')
  assert.deepEqual(template.map(e=>e.type),['agent/inbox/spliced','turn/start','agent/inbox/spliced','step/start',
    'user/message','assistant/message','step/end','turn/end'])
  assert.equal(template.at(-1).data.reason.kind,'completed')
  const original=template[4].data
  assert.match(original.content[0].text,/核对第 1 份验收资料，不需要再委派/)
  assert.equal(template[0].data.inserted[0].id,original.id)
  let seq=events.at(-1).seq,turn=events.at(-1).data.turn
  const start=events.at(-1).time
  let lines=''
  for(let i=2;i<=turns;i++){
    turn++
    const prompt={...original,id:randomUUID(),source:{...original.source,rpcId:'history-'+randomUUID()},
      content:[{type:'text',text:original.content[0].text.replace('核对第 1 份','核对第 '+i+' 份')}]}
    for(const [j,event] of template.entries()){
      const time=start+i
      let data={...event.data}
      if('turn' in data)data.turn=turn
      if(j===0)data.inserted=[prompt]
      if(j===4)data=prompt
      if(j===5){
        data.message={...data.message,id:randomUUID()}
        data.stream=data.stream?.map(chunk=>({...chunk,...('time0' in chunk?{time0:time}:{time})}))
      }
      lines+=JSON.stringify({...event,seq:++seq,time,data})+'\n'
    }
    if(i%128===0||i===turns){
      await appendFile(file,zstdCompressSync(lines,{params:{[constants.ZSTD_c_checksumFlag]:1}}))
      lines=''
    }
  }
}
