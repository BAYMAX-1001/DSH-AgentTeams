// DSH loads the plugin as a classic script with a synchronous factory.
// Compose at build time so installing the Web ZIP needs no bundler or extra requests.
import {readFileSync, readdirSync, writeFileSync, renameSync, rmSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Script} from 'node:vm'

const here = fileURLToPath(new URL('.', import.meta.url))
const output = resolve(here, '../plugin/client.js')
const read = path => readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
const banner = '// Generated from frontend/entry.js by node frontend/build.mjs. Edit the source files, not this bundle.\n'
const directive = /^( *)\/\/ @part ([a-z][a-z0-9-]*\/[a-z][a-z0-9-]*\.(?:js|mjs|css))$/gm

export function composeClient(root = here) {
  const sources = new Set(readdirSync(root, {recursive:true})
    .map(path => path.replaceAll('\\', '/'))
    .filter(path => path.includes('/') && /\.(?:m?js|css)$/.test(path)))
  const parts = []
  const body = read(resolve(root, 'entry.js')).replace(directive, (_, indent, path) => {
    if (!sources.delete(path)) throw Error('Missing or duplicate frontend part: '+path)
    parts.push(path)
    let source = read(resolve(root, path)).replace(/\n$/, '')
    // Inline only audited, dependency-free modules. Do not resolve imports
    // from arbitrary frontend files or introduce a runtime module loader.
    if (path === 'panel/inbox-model.mjs' && root === here) {
      if (!source.endsWith("export { leaderInbox80 } from '../../plugin/inbox-model.js'")) throw Error('Invalid inbox entry')
      source = read(resolve(here, '../plugin/inbox-model.js')).trimEnd()
    }
    if (path === 'shared/model-portraits.mjs' && root === here) {
      if (source !== "export { modelPortraits, modelPortrait, fixedPortrait } from '../../plugin/model-portraits.js'") throw Error('Invalid portrait entry')
      source = read(resolve(here, '../plugin/model-portraits.js')).trimEnd()
    }
    if (path.endsWith('.css')) {
      // These styles live inside existing template literals. Fail on interpolation.
      if (source.includes('`') || source.includes('${') || source.includes('\\'))
        throw Error('Unsafe template character in '+path)
    } else {
      if (path.endsWith('.mjs')) {
        // Pure helpers are also importable by tests. Only strip a final named
        // export list. Imports and other module syntax fail the script check.
        const footer = /\n\nexport \{ [\w, ]+ \}$/
        if (!footer.test(source)) throw Error('Expected final named exports in '+path)
        source = source.replace(footer, '')
      }
      new Script(source, {filename:path})
    }
    return source.split('\n').map(line => line ? indent+line : '').join('\n')
  })
  if (sources.size) throw Error('Unlisted frontend sources: '+[...sources].join(', '))
  if (body.includes('// @part')) throw Error('Invalid @part in frontend/entry.js')
  const code = banner + body
  new Script(code, {filename:'client.js'})
  return {code, parts}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const {code, parts} = composeClient()
  const check = process.argv.includes('--check')
  if (check) {
    if (read(output) !== code) throw Error('plugin/client.js is stale. Run node frontend/build.mjs')
  } else {
    const temp = output+'.'+process.pid+'.tmp'
    try {
      writeFileSync(temp, code, {flag:'wx'})
      renameSync(temp, output)
    } finally {
      rmSync(temp, {force:true})
    }
  }
  console.log(check ? 'Verified' : 'Built', 'plugin/client.js from', parts.length, 'parts')
}
