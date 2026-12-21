// Narrow reversible adapter for the installed Tencent gateway. Never edit a shared pnpm inode.
import {readFileSync,writeFileSync,renameSync,realpathSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {createHash,randomUUID} from 'node:crypto'
import {pathToFileURL} from 'node:url'
const digest=s=>createHash('sha256').update(s).digest('hex')
const originalHash='eed9545a7f98ec0d20b12274b162ea289c16ed50e3399a80dc22d8410ac29e83'
const before="    setupMiddlewares(bot, config, manager, logger);"
const inbound="        await handleInbound(mCtx, manager, config, logger, qqInputs);"
const outboundAnchor="    const mediaSender = {"
const probe="\n    ctx.on('agent-teams/qq-ready', () => true, { global: true });"
// Use the running gateway's own forward and reverse maps. No second transport,
// event injection, or credentials in the settings client.
const routing=[
 "    const routing = { manager, turnTracker, pending: new Set() };",
 "    ctx.on('agent-teams/qq-routes', collect => { collect(routing); }, { global: true });",
 "    ctx.emit(ctx, 'agent-teams/qq-attached');",
 // A Web turn can still be running when the QQ inactivity timer fires.
 "    const evict = manager.evictor.onEvict;",
 "    manager.evictor.onEvict = (key, record) => {",
 "        const agent = record.agent;",
 "        if (agent.status !== 'idle' || agent.inbox?.nextTurn?.length || agent.inbox?.nextStep?.length || turnTracker.turns.has(record.sessionId)) return;",
 "        evict(key, record);",
 "    };",
 // This SDK loads every bot's keys at startup. Its merge preserves disk-only
 // keys, but a stale cached entry for another account would overwrite a switch.
 "    const routePrefs = manager.modelResolver.prefs;",
 "    for (const [key, id] of routePrefs.sessionIds) if (!manager.parseSessionKey(key)) {",
 "        routePrefs.sessionIds.delete(key);",
 "        if (routePrefs.sessionKeys.get(id) === key) routePrefs.sessionKeys.delete(id);",
 "    }",
 ""].join('\n')
const legacyOutbound="    ctx.on('agent-teams/qq-outbound', () => ({ send: (target, content) => sender.sendMarkdown(target, content) }), { global: true });"
export const outbound="    ctx.on('agent-teams/qq-outbound', () => ({ account: config.appId, send: (target, content) => sender.sendMarkdown(target, content), file: (target, buffer, fileName) => mediaSender.sendFile(target, { buffer }, { fileName }) }), { global: true });"
export const hook=[
 "        // DSH AgentTeams local: offer every message to the plugin; unhandled messages keep the native QQ bot path.",
 "        {",
 "            const command = /^[!！](?:团队|team)(?:\\s|$)/i.test((msg.content || '').trim());",
 "            if (command) {",
 "                const blocked = manager.accountAccess.commandAccessError(msg.senderId);",
 "                if (blocked) return bot.sendText(mCtx.replyTarget, blocked);",
 "            }",
 "            const target = mCtx.replyTarget;",
 "            const handled = await ctx.bail(ctx, 'agent-teams/qq', {",
 "                account: config.appId, message: msg, downloaded: mCtx.state.downloadedFiles,",
 "                send: text => bot.sendText(target, text), command,",
 "            });",
 "            if (command || handled) return;",
 "        }",
 ""].join('\n')
const routedInbound=[
 "        const key = manager.sessionKey(mCtx.replyTarget.scope, mCtx.replyTarget.targetId);",
 "        const token = { key };",
 "        routing.pending.add(token);",
 "        try {",
 hook.trimEnd(),
 inbound,
 "        } finally { routing.pending.delete(token); }"].join('\n')
export function adapt(dir,action='--check') {
  if(!['--check','--install','--remove'].includes(action)) throw Error('使用 --check、--install 或 --remove')
  const pkg=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'))
  if(pkg.name!=='@tencent-connect/dsh-qqbot'||pkg.version!=='0.5.6')throw Error('仅支持 @tencent-connect/dsh-qqbot 0.5.6')
  const target=join(realpathSync(dir),'lib','gateway','bootstrap.js')
  const now=readFileSync(target,'utf8')
  const raw=now
    .replace(routing+before,before)
    .replace(routedInbound, inbound)
    .replace(before+probe, before)
    .replace(legacyOutbound+'\n'+outboundAnchor, outboundAnchor)
    .replace(outbound+'\n'+outboundAnchor, outboundAnchor)
    .replace(hook+inbound, inbound)
  if(digest(raw)!==originalHash||!raw.includes(inbound)||!raw.includes(before)||!raw.includes(outboundAnchor))throw Error('网关代码与已验证版本不一致，未覆盖文件')
  const previous=raw
    .replace(before, before+probe)
    .replace(outboundAnchor, outbound+'\n'+outboundAnchor)
    .replace(inbound, hook+inbound)
  const patched=previous.replace(before,routing+before).replace(hook+inbound,routedInbound)
  const legacy=previous.replace(outbound,legacyOutbound)
  if(![raw,patched,previous,legacy].includes(now))throw Error('发现不完整的转接代码，未覆盖文件')
  if(action==='--check')return now===raw?'未安装':now===patched?'已安装':'需升级'
  const next=action==='--remove'?raw:patched
  if(next!==now){
    const temp=target+'.'+randomUUID()+'.tmp'
    writeFileSync(temp,next,{flag:'wx'})
    if(readFileSync(target,'utf8')!==now)throw Error('安装期间文件已变更')
    renameSync(temp,target)
    if(readFileSync(target,'utf8')!==next)throw Error('写入后校验失败')
  }
  return next===raw?'已恢复原始 QQ 网关':'已安装团队转接'
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const home=process.env.DSH_HOME||join(homedir(),'.dsh')
  const dir=join(home,'profiles','web','node_modules','@tencent-connect','dsh-qqbot')
  console.log(adapt(dir,process.argv[2]))
}
