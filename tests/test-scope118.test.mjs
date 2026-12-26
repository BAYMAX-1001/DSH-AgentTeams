import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture,item} from './dispatch-fixture.mjs'
import {agentPresetId} from '../plugin/presets.js'
import {prepare} from '../plugin/files.js'
import {testScope} from '../plugin/test-scope.js'

test('118 test observations allow only known runner names and broad component labels',()=>{
  for(const [cmd,runner,area] of [
    ['npm --prefix frontend test','npm','前端'],['mvn -f 后端/pom.xml test','Maven','后端'],
    ['pnpm --dir web test','pnpm','前端'],['gradle -p server test','Gradle','后端'],
    ['python3 -m unittest backend/test_orders.py','unittest','后端'],['go test ./...','Go',''],
    ['node --test tests/special.test.js','Node','']
  ])assert.deepEqual(testScope(cmd),{runner,area},cmd)
  for(const cmd of ['npm test && publish','mvn -f ../pom.xml test','npm test | other','npm --prefix /tmp test','node --test $(cmd)','go test\nother','python3 test.py','git test','mvntest'])
    assert.equal(testScope(cmd),undefined,cmd)
})

test('118 same authorized task records separate frontend and backend receipts but no unverified automatic match',async t=>{
  const f=fixture(t)
  f.user('A','核对前后端测试结果')
  const [job]=await f.send([item('核对测试结果')])
  await f.pending(1)
  await f.end('已委派')
  const {task,member,branch,signal}=f.calls[0]
  const cwd=prepare(f.db,task)
  f.ctx.workingDirectory={get:()=>cwd}
  const session={id:branch,header:{id:branch,cwd,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)}}
  const head=join(cwd,'.git','HEAD')
  mkdirSync(join(cwd,'.git'),{recursive:true})
  writeFileSync(head,'a'.repeat(40))
  function run(command,change){
    const exec={name:'pwsh',arguments:{command},agent:{session},signal}
    assert.equal(f.hooks.guard(exec),undefined)
    change?.()
    f.hooks['tools/result'](exec,{isError:false})
  }
  run('npm --prefix frontend test')
  run('mvn -f backend/private/pom.xml test',()=>writeFileSync(head,'b'.repeat(40)))
  const scopes=f.db.all('SELECT runner,area,base,inputs FROM workspace_test_scopes ORDER BY event')
  assert.deepEqual(scopes.map(s=>[s.runner,s.area,s.base,s.inputs]),[['npm','前端','a'.repeat(40),null],['Maven','后端',null,null]])
  assert.doesNotMatch(JSON.stringify(scopes),/private|frontend|backend|pom\.xml/)
  await f.deliver(job,'两次测试命令均已运行，业务范围待核对。')
  await f.end('已核对命令回执。')
  const result=(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:A')?.delivery80
  assert.equal(result?.state,'review')
  assert.deepEqual(result.tests[0].suites,['前端 npm','后端 Maven'])
  assert.equal(result.tests[0].matched,false)
  assert.equal(result.tests[0].base,null)
})
