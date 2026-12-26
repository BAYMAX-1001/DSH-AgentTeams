import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {workspaceResources,resourcesFor} from '../plugin/workspace-resources.js'
import {homeKey} from '../plugin/workspace-knowledge.js'

const url='http://localhost:4179/'
function setup(t){
  const f=fixture(t),r=f.room.group.current('main')
  const base={session:r.session,bindingId:r.bindingId,team:r.team}
  const root=mkdtempSync(join(tmpdir(),'resources68-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const api=(op,p={})=>workspaceResources(f.room,{...base,op,...p})
  const put=(name,text)=>{const path=join(root,name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,text)}
  const register=async(name,role)=>{
    const {locationVersion}=await api('catalog')
    const {repo}=await api('register',{confirmed:true,path:join(root,name),locationVersion})
    return {id:repo,role}
  }
  const save=async value=>api('save',{...await api('status'),...value,confirmed:true})
  return {f,r,root,api,put,save,register}
}
test('workspace resource selection retains multiple mixed folders independently of a browser plugin',async t=>{
  const {api,put,register,save}=setup(t)
  put('前端/src/page.js','export default 1')
  put('后端/src/api.js','export default 2')
  const front=await register('前端','frontend'),back=await register('后端','backend')
  assert.notEqual(front.id,back.id)
  const config=await save({repos:[front,back]})
  assert.equal((await api('status')).version,config.version)
})
