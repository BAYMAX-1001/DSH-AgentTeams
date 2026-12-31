import {spawnSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {mkdtempSync,mkdirSync,cpSync,writeFileSync,readFileSync,existsSync,readdirSync,copyFileSync,statSync} from 'node:fs'
import {createHash} from 'node:crypto'
// Run from the checkout. A lane owns two loopback ports. Distinct lanes
// may run concurrently. Tests always create disposable DSH profiles.
const here=resolve('.sandbox','stress-host')
const [lane,run,...names]=process.argv.slice(2)
if(!/^[0-7]$/.test(lane)||!/^[-a-zA-Z0-9]+$/.test(run||'')||!names.length)throw Error('lane (0-7) and label required')
const DSH_BIN=resolve(process.env.DSH_BIN||'node_modules/@deepseek-ai/dsh/lib/bin.js')
if(!existsSync(DSH_BIN))throw Error('set DSH_BIN')
const folder=join(here,run)
mkdirSync(folder,{recursive:true})
const dir=mkdtempSync(join(here,'lane-'+lane+'-'))
const port=39340+Number(lane)*2
const cases={
  intent37:'--progress97 --operation30 --env30 --intent37',
  operation30:'--progress97 --operation30',operationReject30:'--progress97 --operation30 --reject30',
  operationPlan30:'--progress97 --operation30 --plan30',operationEnv30:'--progress97 --operation30 --env30',
  archive23:'--progress97 --separate-finish --archive23',
  archiveReply25:'--progress97 --separate-finish --archiveReply25',
  delivery25:'--closure99 --delivery25',
  sidebar25:'--archive144 --sidebar25',
  grant23:'--grant23',
  compact17:'host --picker --compact17',
  branchApproval16:'--branchApproval16',branchDefaults:'--branchApproval16 --branchDefaults',
  mentionRecovery:'--progress97 --writerResume --writerCross --mentionRecovery',
  failedDispatch22:'--progress97 --writerResume --writerCross --failedDispatch22',
  writerOrphan:'--progress97 --writerResume --writerOrphan',
  writerOrphanCross:'--progress97 --writerResume --writerOrphan --writerCross',
  writerCross:'--progress97 --writerResume --writerInspect --writerCross',
  writerInspect:'--progress97 --writerResume --writerInspect',
  writerResume:'--progress97 --writerResume',
  writerFailedRead:'--progress97 --writerResume --writerFailedRead',
  writerBlocked:'--progress97 --writerResume --writerBlocked',
  dual145:'--progress97 --advice144 --nativePlan144 --dual145',
  type145:'--type145',
  direct145:'--direct145',
  delegates145:'--delegates145',
  nativePlan144:'--progress97 --advice144 --nativePlan144',
  decline152:'--progress97 --dispatch152 --decline152',retry152:'--progress97 --dispatch152 --once152 --retry152',
  dispatch152:'--progress97 --dispatch152',dispatchOnce152:'--progress97 --dispatch152 --once152',
  proof144:'--progress97 --proof144',
  archive144:'--archive144',
  continueMany:'--progress97 --continueMany',continue144:'--progress97 --continue144',
  read143:'--read143',
  session143:'--session143',
  advice144:'--progress97 --batch1441 --advice144',batch1441:'--progress97 --batch1441',groups144:'--progress97 --batch1441 --groups144',answers10:'--progress97 --batch1441 --answers10',answers20:'--progress97 --batch1441 --answers20',confirm1441:'--progress97 --confirm1441',step143:'--progress97',timeout143:'--progress97 --timeout143',answer143:'--progress97 --timeout143 --answer143',manual143:'--progress97 --manual143',
  incompatible:'--supplement99 --text-leader',
  cold1000:'--history97 --metrics115 --turns138=1000 --deep142 --cold-samples=30',
  seedSidebar10000:'--history97 --metrics115 --seed-history --turns138=10000 --sidebar-cold --deep142 --cold-samples=3',
  ...Object.fromEntries([1000,3000,5000,10000].map(n=>['seed'+n,'--history97 --metrics115 --seed-history --turns138='+n+' --deep142 --cold-samples='+(n===10000?30:10)])),
  extend:'host --worker-monitor --extend77',
  search:'--delivery-search',versions:'--delivery99',popups:'--popup97',tabs:'--popup97 --tabs1424=12',tabs20:'--popup97 --tabs1424=20',navigation:'--navigation97',
  effective:'--progress97 --change139',combined:'--progress97 --change135',history100:'--history97 --metrics115 --turns138=100',
  deep100:'--history97 --metrics115 --turns138=100 --deep142',deep500:'--history97 --metrics115 --turns138=500 --deep142',deep1000:'--history97 --metrics115 --turns138=1000 --deep142',
  consent:'--progress97 --consent143',unblock:'--progress97 --unblock143',
  approval:'--approval134',field:'--focus77 --field134 --choice134',table:'--measures117 --stores130 --table131',
  pause:'--hold116 --hold130',restrict:'--exclusive130',store:'--measures117 --stores130',isolation:'--focus77 --scope130',
  adoption:'--focus77 --include116',stages:'--focus77',auto:'--progress97 --auto101',
  change:'--progress97 --changes109 --stage121',handoff:'--pause1201 --review127',
  area:'--measures117 --regional125',amount:'--measures117 --evidence122',proof:'--proof124',
  history:'--history97 --metrics115 --long134',review:'--worker-live --compare105 --review130 --baseline134 --review115 --review120 --review127 --estimate110',
  parallel:'resume --parallel105',recovery:'resume --remaining109 --recheck113',retry:'resume --repeat',
  smoke:'smoke',core:'core',restart:'resume',
  picker:'host --picker',settings:'--settings90',model:'--settings95',inbox:'--inbox-layout',
  clipboard:'host --clipboard',draft:'host --agent-draft',repos:'host --repositories',workspace:'host --workspace',
  worker:'host --worker-monitor',leader:'host --leader-progress',defects:'--cycle93',cycle:'--cycle87',
  files:'--delivery96',followup:'--supplement99',closure:'--closure99',points:'--points99',nested:'host --nested',
  graph:'--delivery-search --graph94',plain:'--conversation58',deadline:'resume --deadlines',checkpoints:'resume --checkpoints'
}
if(names.length===1&&names[0]==='all')names.splice(0,1,...Object.keys(cases).filter(k=>!k.startsWith('seed')))
if(names.some(name=>!Object.hasOwn(cases,name)))throw Error('Unknown case. Available: '+Object.keys(cases).join(', '))
let fail=0
for (const name of names) {
 for(const src of ['plugin','examples'])cpSync(src,join(dir,src),{recursive:true})
 // Other test processes create and remove temporary workspaces under
 // tests/. Copy only the harness files, never those transient directories.
 mkdirSync(join(dir,'tests'),{recursive:true})
 for(const file of readdirSync('tests',{withFileTypes:true})){
  if(file.isFile()&&/\.(mjs|yml)$/.test(file.name))copyFileSync(join('tests',file.name),join(dir,'tests',file.name))
 }
 for(const file of ['resume-integration.mjs','integration.mjs','mock.mjs','smoke.mjs','fixture.yml']){
  const path=join(dir,'tests',file)
  writeFileSync(path,readFileSync(path,'utf8').replaceAll('39182',String(port)).replaceAll('39183',String(port+1)))
 }
 const hash=createHash('sha256')
 for(const f of readdirSync(join(dir,'plugin'),{recursive:true}).sort().filter(f=>statSync(join(dir,'plugin',f)).isFile()))hash.update(f).update(readFileSync(join(dir,'plugin',f)))
 const flags=cases[name].split(' '),kind=flags[0]
 const cmd=kind==='smoke'?['tests/smoke.mjs']:kind==='resume'?['tests/resume-integration.mjs',...flags.slice(1)]:
 kind==='core'?['tests/integration.mjs']:['tests/integration.mjs',...kind==='host'?flags.slice(1):
    flags[0].startsWith('--delivery-search')||flags[0]==='--delivery99'||name==='plain'?flags:['--conversation58',...flags],'--screenshots']
 console.log('Started',name)
 const start=Date.now()
 const before=new Map(existsSync(join(dir,'.sandbox'))?readdirSync(join(dir,'.sandbox')).map(f=>[f,statSync(join(dir,'.sandbox',f)).mtimeMs]):[])
 const r=spawnSync(process.execPath,cmd,{windowsHide:true,encoding:'utf8',maxBuffer:2e7,timeout:name.startsWith('seed')?3600000:900000,cwd:dir,env:{...process.env,DSH_BIN}})
 const elapsed=(Date.now()-start)/1000
 const log=('node '+cmd.join(' ')+'\nplugin sha256 '+hash.digest('hex')+'\n'+r.stdout+'\n'+r.stderr+'\n'+(r.error?.message||'')+'\nseconds '+elapsed+' exit '+r.status+'\n').replace(/token=[^\s]+/gi,'token=***').replaceAll(process.env.USERPROFILE||process.env.HOME||'!!!!!','<USER>')
 writeFileSync(join(folder,name+'.log'),log)
 if(existsSync(join(dir,'.sandbox')))for(const f of readdirSync(join(dir,'.sandbox'))){
   const path=join(dir,'.sandbox',f)
   if(f.endsWith('.png')&&statSync(path).mtimeMs!==before.get(f))copyFileSync(path,join(folder,name+'-'+f))
 }
 console.log(name,r.status,elapsed)
 if(r.status!==0)fail++
}
process.exitCode=fail?1:0
