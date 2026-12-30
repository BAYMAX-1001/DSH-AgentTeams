import {constants,lstatSync} from 'node:fs'
import {open} from 'node:fs/promises'

export const fileStamp=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':')
export const syncProofLimit=2*1024*1024

// Stream a single, pinned local file. The caller supplies the path and
// permission checks for its operation. The buffer is never retained.
export async function streamVersion({path,stamp,size},validate,visit,{signal,buffer=Buffer.allocUnsafe(64*1024),progress}={}){
  const end=performance.now()+30000
  const check=()=>{
    progress?.()
    signal?.throwIfAborted()
    if(performance.now()>end)throw Error()
  }
  const matches=s=>s.isFile()&&s.nlink===1n&&fileStamp(s)===stamp&&Number(s.size)===size
  const verify=()=>{
    check()
    validate()
    if(!matches(lstatSync(path,{bigint:true})))throw Error()
  }
  if(!Number.isSafeInteger(size)||size<0)throw Error()
  verify()
  const handle=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0))
  try{
    if(!matches(await handle.stat({bigint:true})))throw Error()
    verify()
    for(let at=0;at<size;){
      check()
      const {bytesRead:n}=await handle.read(buffer,0,Math.min(buffer.length,size-at),at)
      if(!n)throw Error()
      at+=n
      visit(buffer.subarray(0,n),at===size)
    }
    if(!matches(await handle.stat({bigint:true})))throw Error()
    verify()
  }finally{await handle.close()}
}
