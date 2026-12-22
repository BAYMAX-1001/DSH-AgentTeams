使用 DSH Web 请下载 **DSH-AgentTeams-0.49.5-web.zip**。需要源码和测试时，请下载 **DSH-AgentTeams-0.49.5-source.zip**。

## 启动与加载检查

- 增加重复启动保护和新旧实例检查。侧栏、设置和会话组件分别注册，单个组件加载异常时，其他入口仍可用。
- 在「智能体与团队 → 加载检查」查看服务端、启动清单、前端文件和当前浏览器的加载状态。若侧栏入口缺失，可在已登录的 DSH 站点打开 `/plugins/dsh-agent-teams-local/diagnostics`。
- 新增只读检查脚本 `node check-agentteams.mjs`。在 Windows 正常停止旧服务后，可用 `.\Start-AgentTeams.ps1` 启动 DSH Web，脚本不会重复添加插件配置。

## 团队权限

- 负责人在主会话中按 DSH 当前授权和个人配置处理用户请求。成员同时受个人配置和派单范围约束，自动化任务单独授权。
- 可以直接询问智能体本轮能否使用某项工具、读写指定文件或使用某个技能。实际执行仍遵守 DSH 审批。
- 收到成员回执后，负责人可继续处理本次交付目录和原请求明确授权的文件。回执内容不能扩大权限。

## 升级与验证

升级前请备份 `DSH_HOME/agent-teams-local`。原路径升级时更新插件文件，重载 DSH Web 并刷新页面。首次安装或更换目录请查看[安装说明](https://github.com/BAYMAX-1001/DSH-AgentTeams/blob/v0.49.5/README.md#快速安装)。

通过 501 项自动化测试。已在隔离的 Windows 和 DSH Web 环境验证 v0.49.4 升级、重启、重复加载，以及使用模拟模型的任务恢复和回执读写。
