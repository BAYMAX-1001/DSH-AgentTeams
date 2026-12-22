# 为 DSH AgentTeams 接入一个消息渠道

请先确认目标平台、现有网关项目目录和 DSH Web 安装位置。检查网关如何鉴权、接收消息、选择会话和回传结果，再按下面的约定实现适配器、测试和使用说明。缺少网关时先说明需要补齐哪些平台能力。不要索取或打印明文密钥，不要用真实群聊做自动测试。

## 目标

同一来源的普通消息进入用户选定的 DSH 主会话，和电脑端共用历史。绑定团队主会话后沿用该会话已有的负责人和团队权限。保留原有平台登录、许可名单、群聊提及规则及发送限制。不要在 AgentTeams 中再维护一套聊天记录。

## 1. 让设置页发现插件

使用现有网关的 DSH Web 服务端插件，或编写一个与它通信的适配器。把它作为 Web profile 的直接依赖安装，保留已有的 DSH 入口和 bundle 声明，在 package.json 的 dsh 中增加以下字段。

```json
{ "dsh": { "channel": { "type": "example-chat" } } }
```

把 example-chat 替换为稳定的小写渠道名，例如 wechat、feishu 或自定义名称。类型以字母开头，只用小写字母、数字和连字符，最多 41 个字符。qq 留给已有腾讯转接。仅声明清单代表已发现，不能据此判定已登录、支持换绑或能够收发。

## 2. 在 DSH Web 进程中注册会话接口

在插件 apply(ctx) 中创建网关后调用下面的 installRoutes。此处 gateway 和它的方法是需要由你实现的示例接口。不要把示例直接当作 DSH SDK 内置服务。每个账号单独注册。插件停用时随 Cordis 上下文注销，避免重复监听。

```js
function installRoutes(ctx, gateway) {
  ctx.on('agent-teams/channel-routes', collect => {
    const adapter = {
      version: 1,
      type: 'example-chat',
      account: gateway.stableAccountId,
      connected: gateway.isConnected(),
      sources: () => gateway.listAuthorizedChats().map(chat => ({
        id: chat.stableId,
        scope: chat.isGroup ? 'group' : 'private',
        session: chat.sessionId ?? '',
        busy: chat.isBusy
      }))
    }
    if (gateway.canSwitchAtomically) {
      adapter.switchSession = ({ id, scope, previous, session }) =>
        gateway.switchIfCurrent({ id, scope, previous, session })
    }
    collect(adapter)
  }, { global: true })
}
```

- 每次收到事件都读取实时快照，同步调用 collect。account 和 id 必须是非空稳定字符串。来源由渠道、账号、群聊或私聊、来源 ID 四项共同确定。群聊用群 ID，不能用当次发言人的 ID。
- connected 和 busy 必须为布尔值。已授权但尚未绑定的来源用空字符串表示 session。已绑定时提供完整的 DSH 会话 ID，最多 128 个字符。包括离线账号已绑定的来源，防止重复占用。
- sources() 必须同步返回数组。switchSession 必须同步提交并在成功后返回严格的 true。两者均不能返回 Promise。尚不能保证本地同步更新时省略 switchSession，设置页将只读。远程网关可以把权威路由放在 Web 侧，由收发端每次查询。切勿先返回成功再异步保存。

## 3. 换绑必须对下一条消息立即生效

1. 在同一个事务或锁内，核对来源授权、previous 与现值一致、来源和目标空闲、目标没有被其他来源占用。已有任务、排队消息或待审批期间拒绝换绑。
2. 原子更新来源到会话的映射和回传反向索引，移除旧索引。同步刷新实际收信进程的缓存，释放旧的空闲会话引用。不要销毁 DSH 主会话、迁移历史、改写已安排任务的投递目标，或调用会新建会话的重置命令。
3. 回读持久化值和运行时快照，二者均命中新目标才返回 true。写入失败应回滚并返回 false。AgentTeams 会再次查询 sources()。不要把原始账号、群号、密钥或文件路径传给设置页面。
4. 收信时先通过平台权限检查和消息去重，再取当前绑定，通过网关已有 DSH 用户消息入口打开对应主会话。向智能体提交前核对实际会话 ID。缓存失效时重新获取，仍不一致则明确失败，绝不能静默投递旧会话。按消息和回合记录回复归属，防止旧回复发到新来源。
5. 只有群聊授权已获确认的来源才可读取目标会话。控制台设置和平台自身的访问控制都必须保留。不要把工具日志、内部推理、其他任务内容或完整历史推送给外部来源。

## 4. 在隔离环境中验收

在「设置 → 消息渠道 → 重新扫描」核对渠道、账号尾号、来源和当前主会话。分别测试以下场景，并报告每条测试消息实际进入的会话。

- 同一进程先向 A 发消息，保持 A 已打开，通过页面切到 B。下一条只进入 B，再切回 A 验证。刻意留下旧缓存，验证不会串话。
- 私聊和群聊分别绑定。群聊确认前不可切换，同一目标不可被重复占用。切换一个来源不得影响另一个。
- 覆盖离线、忙碌、旧页面提交、存储写失败、无权限、重复事件和新旧会话共享同一团队。失败后核对真实映射。
- 重新加载网关后绑定保持，回复只回到原消息的授权来源。验证时使用模拟账号和临时工作区。

服务端接口见插件内 channels.js。QQ 的缓存校验可参考 qq-sessions.js。先交付测试结果和安装方式，未经用户明确授权不要发送真实消息。
