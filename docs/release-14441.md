# AgentTeams v0.144.41 · 修正等待时间、重试与改派显示

在 **团队面板 → 任务进度 → 时间线** 点开一个排队步骤，成员首次接单后，详情会继续跟随这次执行。任务结束后，展开「历史任务」即可回看有记录的等待区间。

[Web 安装包](https://github.com/BAYMAX-1001/DSH-AgentTeams/releases/download/v0.144.41/DSH-AgentTeams-0.144.41-web.zip) · [中文使用手册](https://github.com/BAYMAX-1001/DSH-AgentTeams/blob/v0.144.41/README.md#用时间线查找等待原因) · [离线手册](https://github.com/BAYMAX-1001/DSH-AgentTeams/releases/download/v0.144.41/DSH-AgentTeams-v0.144.41.html) · [源码包](https://github.com/BAYMAX-1001/DSH-AgentTeams/releases/download/v0.144.41/DSH-AgentTeams-0.144.41-source.zip) · [SHA-256 清单](https://github.com/BAYMAX-1001/DSH-AgentTeams/releases/download/v0.144.41/SHA256SUMS.txt)

## 这次修复了什么

- **等待时间**　父任务等子任务回复的时间从外层工具的执行色条中分开显示。文件排队在任务完成后仍可查看，包括已登记分工在首次接单前的等待。
- **长任务**　超过 64 条监控事件后，同次尝试中仍然连续的压缩、模型等待和生成区间会继续显示。旧日志中缺失的时间无法补算。
- **重试与改派**　新尝试会标明来源，详情可核对前次分工。原有副本和子任务编号保持稳定。
- **详情保持**　排队步骤首次接单后仍保持选中。筛选暂时隐藏执行中的分工时，点「显示全部」即可继续查看。
- **阻塞原因**　成员既在等待子任务又需要业务确认时，时间线和流程图都保留具体原因。正常等回复时只显示等待。已接单的步骤不再提示「等待成员接单」。

## 升级与核对

核对安装包的 SHA-256，等当前任务结束后正常停止 DSH Web，备份插件和团队数据库，再按[升级步骤](https://github.com/BAYMAX-1001/DSH-AgentTeams/blob/v0.144.41/README.md#升级重启回退和卸载)替换完整插件目录。重启并刷新页面，在「智能体与团队 → 加载检查」确认前端和后台均为 v0.144.41。共用同一后端的多台电脑只需升级一次，独立后端需分别升级。

文件写入协调、冲突检查和重发规则保持不变。遇到「已中断」或「交付待核对」时，先核对文件和工具回执，再决定是否继续。请勿仅凭色条缺失重复提交。

## 验证范围

113 项自动化回归通过。独立 Web 测试覆盖 22 个会话、24 个计划和 54 次逐项回读的文件修改。38 段子任务等待与 41 段文件等待在实时、完成及重启后均核对一致。123 对故障工作流覆盖 3,657 次上下文压缩与 1,422 次重发，未发现重复派单、重复执行或已确认修改丢失。1,000 对冷恢复测试未观察到持续退化。

测试使用本机隔离的 DSH Web、Chrome 和 SMB 回环，模型回复由脚本模拟。突然强停可能留下未闭合的等待记录，终态会标明时间记录不完整。

[工作流复测记录](https://github.com/BAYMAX-1001/DSH-AgentTeams/blob/v0.144.41/docs/workflow-timeline41.md) · [从 v0.144.40 到本版的改动](https://github.com/BAYMAX-1001/DSH-AgentTeams/compare/v0.144.40...v0.144.41)
