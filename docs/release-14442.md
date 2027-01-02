# AgentTeams v0.144.42 · 并发交付、重启核对与智能体头像

本版改进了多个成员同时修改同一文件时的交付核对，区分强制重启后的两种回执状态，并为新建智能体提供 11 款可选的模型头像。已有智能体保留原有头像。

[Web 安装包](https://github.com/BAYMAX-1001/DSH-AgentTeams/releases/download/v0.144.42/DSH-AgentTeams-0.144.42-web.zip) · [中文使用手册](https://github.com/BAYMAX-1001/DSH-AgentTeams/blob/v0.144.42/README.md) · [离线手册](https://github.com/BAYMAX-1001/DSH-AgentTeams/releases/download/v0.144.42/DSH-AgentTeams-v0.144.42.html) · [源码包](https://github.com/BAYMAX-1001/DSH-AgentTeams/releases/download/v0.144.42/DSH-AgentTeams-0.144.42-source.zip) · [SHA-256 清单](https://github.com/BAYMAX-1001/DSH-AgentTeams/releases/download/v0.144.42/SHA256SUMS.txt)

## 更新内容

- **同文件并发交付**　当其他成员刚写完文件，工具仍在登记回执时，系统会在事务外最多等待 10 秒，再核对最新内容。外部改动、缺少证明或业务冲突仍会提示核对。
- **重启后的审计与恢复**　打开「任务进度 → 历史任务 → 时间线」。看到「已交付，宿主回执缺失」时，无需仅为补记录重跑。看到「交付待核对」时，请先对照原会话和实际结果。完整记录可用于收取纯计算工作流的原回复。系统不会补造丢失的宿主事件。[核对步骤](https://github.com/BAYMAX-1001/DSH-AgentTeams/blob/v0.144.42/README.md#重启后核对交付)
- **跨客户端刷新**　同一 DSH 后端的其他客户端发起返工时，当前打开的任务进度会更新，保留选中的历史分工。独立后端之间不会同步进度。
- **智能体头像**　新建智能体可按模型 ID 自动匹配头像。手动选择或上传后，切换模型也会保留所选头像。已有智能体不会因升级而换图。[设置图解](https://github.com/BAYMAX-1001/DSH-AgentTeams/blob/v0.144.42/README.md#设置智能体头像)

模型头像由 [CrossPet](https://github.com/lokicorvus/crosspet) 根据上善无形、ZipZipPipe 及社区作者的设定重绘，随插件按需加载。**这 11 张图片仅限非商业使用**，需保留[来源与署名](https://github.com/BAYMAX-1001/DSH-AgentTeams/blob/v0.144.42/plugin/avatars/README.md)，改编后分享适用 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans)。

## 安装与升级

下载 Web ZIP 并核对 SHA-256。等在途任务结束，正常停止 DSH Web，备份插件和团队数据库，再按[升级步骤](https://github.com/BAYMAX-1001/DSH-AgentTeams/blob/v0.144.42/README.md#升级重启回退和卸载)替换整个插件目录，保留其中的 `avatars` 子目录。重启后刷新各客户端，在「智能体与团队 → 加载检查」确认前后端均为 v0.144.42。独立运行的后端需要分别升级。

## 验证

最终候选包通过 575 项自动化回归，另用隔离 DSH Web 和 Chrome 验证了 11 款头像和 4 种窗口宽度。已安装版本的工作流测试含 28 次请求、9 次文件写入与 2 次隔离重启。压力测试覆盖并发交付、重复压缩、强停与跨端刷新。测试模型由本机脚本模拟。

[测试方法、结果与限制](https://github.com/BAYMAX-1001/DSH-AgentTeams/blob/v0.144.42/docs/workflow-recovery42.md) · [对比 v0.144.41](https://github.com/BAYMAX-1001/DSH-AgentTeams/compare/v0.144.41...v0.144.42)
