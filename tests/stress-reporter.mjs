// Optional second reporter. One NDJSON record per Node test, not per loop iteration.
// node --test --test-reporter=spec --test-reporter-destination=stdout --test-reporter=./tests/stress-reporter.mjs --test-reporter-destination=cases.ndjson "tests/*.test.mjs"
import {relative} from 'node:path'
export default async function* results(stream){
  for await(const {type,data} of stream){
    if(type!=='test:pass'&&type!=='test:fail')continue
    const {name,file,line,nesting,details,skip,todo}=data
    const status=skip?'skip':todo?'todo':type==='test:pass'?'pass':'fail'
    yield JSON.stringify({file:file&&relative(process.cwd(),file).replaceAll('\\','/'),line,name,nesting,
      status,ms:Math.round(details.duration_ms*1000)/1000})+'\n'
  }
}
