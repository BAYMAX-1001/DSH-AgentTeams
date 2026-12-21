import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runChecks,strategy,snapshot} from '../plugin/check-runner.js'

const entry=text=>({data:Buffer.from(text)})
const project=(scripts={},extra={})=>new Map(Object.entries({
  'package.json':JSON.stringify({scripts}),
  'scripts/build.cjs':"require('node:fs').writeFileSync('dist/result','ready')",
  'tests/sample.test.mjs':"import test from 'node:test';import assert from 'node:assert';import fs from 'node:fs';test('ready',()=>assert.equal(fs.readFileSync('dist/result','utf8'),'ready'))",
  ...extra
}).map(([n,s])=>[n,entry(s)]))
const run=(files,extra)=>runChecks(files,{signal:new AbortController().signal,...extra})
const scripts={build:'node scripts/build.cjs',test:'node --test tests/*.test.mjs'}

test('real Node build and test consume the same fresh snapshot, no implicit shell',async()=>{
  const files=project(scripts)
  const steps=await run(files)
  assert.equal(steps.length,2)
  assert.equal(steps[1].passed,1)
  assert.equal(files.has('dist/result'),false)
  assert.ok(steps.every(s=>s.ok))
  assert.equal(strategy(project()).steps.length,1)
})
test('reject hooks, chained shell commands, outside paths, arbitrary flags, missing files or empty suites',async()=>{
  for(const script of ['npm run unit','echo ok','node --test; echo ok','node --test && exit','node ../bad.js','node --require=preload bad.js','node C:/tmp/foo.js','node --test wrong/*.js','node --test --watch']){
    assert.ok(strategy(project({test:script})).error,script)
  }
  assert.ok(strategy(project({prebuild:'echo fail'})).error)
  assert.ok(strategy(project({build:'node -e bad'})).error)
  assert.ok(strategy(new Map()).error)
  const steps=await run(project(scripts,{'tests/sample.test.mjs':"import test from 'node:test';test.skip('none',()=>{})"}))
  assert.equal(steps[1].ok,false)
})
test('Node permission mode rejects out-of-tree reads, writes, spawns and ambient credentials',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'dsh-test-fs-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  writeFileSync(join(dir,'private'),'private')
  const script=[
    "const fs=require('node:fs'),assert=require('node:assert/strict')",
    "assert.ok(process.permission)",
    "assert.equal(process.env.USERPROFILE,process.cwd());assert.equal(process.env.HOME,process.cwd());assert.equal(process.env.NODE_OPTIONS,undefined)",
    "assert.throws(()=>fs.readFileSync("+JSON.stringify(join(dir,'private'))+"),{code:'ERR_ACCESS_DENIED'})",
    "assert.throws(()=>fs.writeFileSync("+JSON.stringify(join(dir,'mark'))+",'x'),{code:'ERR_ACCESS_DENIED'})",
    "assert.throws(()=>fs.writeFileSync('package.json','x'),{code:'ERR_ACCESS_DENIED'})",
    "assert.throws(()=>require('node:child_process').spawn(process.execPath,['--version']),{code:'ERR_ACCESS_DENIED'})",
    "console.log('token=private')"
  ].join('\n')
  const results=await run(project({test:'node test.cjs'},{'test.cjs':script}))
  assert.equal(results[0].ok,true,JSON.stringify(results))
  assert.doesNotMatch(results[0].log,/private/)
  assert.equal(existsSync(join(dir,'mark')),false)
})
test('stop after failed build, limit runtime and output, honour cancellation',async()=>{
  const fail=async (source,extra)=>run(project(scripts,{'scripts/build.cjs':source}),extra)
  const steps=await fail("process.exit(2)")
  assert.equal(steps.length,1)
  assert.equal(steps[0].code,2)
  assert.equal((await fail("setInterval(()=>{},500)",{timeout:150}))[0].issue,'执行超时')
  const loud=(await fail("console.log('a'.repeat(300000))"))[0]
  assert.match(loud.issue,/输出超过/)
  assert.ok(loud.log.length<=2800)
  const controller=new AbortController()
  const pending=fail("setInterval(()=>{},500)",{signal:controller.signal})
  setTimeout(()=>controller.abort(),100)
  assert.equal((await pending)[0].issue,'已取消')
  await assert.rejects(fail("throw Error()",{signal:controller.signal}))
})
test('the verification seal covers configuration, test and build files but accepts implementation changes',()=>{
  const baseline=project(scripts,{'x.js':'let x=1'})
  const seal=strategy(baseline).seal
  for(const name of ['package.json','scripts/build.cjs','tests/sample.test.mjs']){
    assert.notEqual(strategy(snapshot({baseline,delta:new Map([[name,entry(' ') ]])})).seal,seal)
  }
  assert.equal(strategy(snapshot({baseline,delta:new Map([['x.js',entry('let x=2')]])})).seal,seal)
})
