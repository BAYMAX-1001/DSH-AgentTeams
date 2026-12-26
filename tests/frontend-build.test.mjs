import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {composeClient} from '../frontend/build.mjs'

test('DSH loads one reproducible client built from every declared source',()=>{
  const {code,parts}=composeClient()
  const onDisk=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8').replaceAll('\r\n','\n')
  assert.ok(code===onDisk,'Rebuild plugin/client.js with node frontend/build.mjs')
  assert.equal(parts.length,new Set(parts).size)
  assert.equal(code.split('window.__ModuleLoader__.load(').length,2)
  assert.ok(!code.includes('// @part '))
})

function sourceTree(t){
  const dir=mkdtempSync(join(tmpdir(),'agentteams-source-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  mkdirSync(join(dir,'ui'))
  const write=(file,text)=>writeFileSync(join(dir,file),text)
  write('entry.js','function start(){\r\n  // @part ui/a.js\r\n}\r\n')
  write('ui/a.js','const a=1\r\n')
  return {write,build:()=>composeClient(dir).code}
}

test('builder normalizes CRLF and rejects missing, repeated and forgotten parts',t=>{
  const {write,build}=sourceTree(t)
  assert.ok(build().endsWith('function start(){\n  const a=1\n}\n'))
  write('entry.js','// @part ui/missing.js')
  assert.throws(build,/Missing or duplicate.+missing\.js/)
  write('entry.js','// @part ui/a.js\n// @part ui/a.js')
  assert.throws(build,/Missing or duplicate.+a\.js/)
  write('entry.js','// @part ui/a.js')
  write('ui/b.css','body{}')
  assert.throws(build,/Unlisted.+b\.css/)
})

test('builder catches syntax and conflicting bindings before replacing the client',t=>{
  const {write,build}=sourceTree(t)
  write('ui/a.js','const a=')
  assert.throws(build,SyntaxError)
  write('ui/a.js','const a=1')
  write('ui/b.mjs','const a=2\n\nexport { a }\n')
  write('entry.js','// @part ui/a.js\n// @part ui/b.mjs')
  assert.throws(build,/already been declared/)
  write('ui/b.mjs','const b=2\n\nexport { b }\n')
  assert.ok(build().endsWith('const a=1\nconst b=2'))
  write('ui/b.mjs','import "unused"\n\nexport { b }')
  assert.throws(build,SyntaxError)
})

test('stylesheet fragments cannot break out of template strings',t=>{
  const {write,build}=sourceTree(t)
  const quote=String.fromCharCode(96)
  write('entry.js','// @part ui/a.js\nconst style='+quote+'\n// @part ui/b.css\n'+quote)
  write('ui/b.css','body { margin: 0 }')
  assert.ok(build().includes('body { margin: 0 }'))
  for(const invalid of [quote,'$'+'{unexpected()}','\\']){
    write('ui/b.css',invalid)
    assert.throws(build,/Unsafe template.+b\.css/)
  }
})
