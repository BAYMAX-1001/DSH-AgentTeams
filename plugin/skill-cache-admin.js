// Local operator utility. No model-facing tool imports this module.
import {homedir} from 'node:os'
import {join} from 'node:path'
import {storageRoots} from './storage.js'
import {cacheRules} from './skill-cache.js'
import {Notice,need} from './notice.js'

try{
  const [op,name,revision,...rest]=process.argv.slice(2)
  need(!rest.length&&['status','accept','invalidate'].includes(op)&&name&&
    (op==='status'?!revision:/^[a-f0-9]{64}$/.test(revision)),
    '用法：node skill-cache-admin.js status 登记名，或 accept / invalidate 登记名 核对码')
  const {files}=storageRoots(process.env.DSH_HOME||join(homedir(),'.dsh'))
  const target=cacheRules(files).byName.get(name)
  need(target,'没有此登记名。')
  if(op!=='status')await target.slot.reconcile(revision,op==='accept')
  console.log(JSON.stringify(await target.slot.status()))
}catch(e){
  console.error(e instanceof Notice?e.message:'无法核对本机缓存登记或状态。请检查配置文件、目录和本机权限。')
  process.exitCode=1
}
