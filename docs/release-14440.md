# AgentTeams v0.144.40 · 智能体泳道时间线与工作流阻塞定位

打开 **团队面板 → 任务进度 → 时间线**，可以看到每个分工从何时开始、正在做什么，以及它在等哪个步骤。点一行查看执行日志和上下级关系，再点「在流程图中查看」定位对应节点。

[Web 安装包](https://github.com/BAYMAX-1001/DSH-AgentTeams/releases/download/v0.144.40/DSH-AgentTeams-0.144.40-web.zip) · [中文使用手册](https://github.com/BAYMAX-1001/DSH-AgentTeams/blob/v0.144.40/README.md#06-任务进度和任务管理) · [离线手册](https://github.com/BAYMAX-1001/DSH-AgentTeams/releases/download/v0.144.40/DSH-AgentTeams-v0.144.40.html) · [源码包](https://github.com/BAYMAX-1001/DSH-AgentTeams/releases/download/v0.144.40/DSH-AgentTeams-0.144.40-source.zip) · [SHA-256 清单](https://github.com/BAYMAX-1001/DSH-AgentTeams/releases/download/v0.144.40/SHA256SUMS.txt)

## 任务进度

- 同一智能体的并行副本分行显示，子任务缩进排列。时间线可放大，支持筛选「等待或异常」。灰条表示分工跨度，缺失的时间记录不会被当作持续执行。
- 流程图标出阻塞原因和相关依赖。等待文件、前置步骤、模型响应、成员空闲和工具授权可以分别查看。切换视图不会派单或重试。
- 修复同一会话中第二份计划因排队延后派单，完成后仍显示「未查到派单」的问题。若负责人在实际交付前宣称完成，仍会提示核对。

## 从 v0.144.38 升级

本次一并发布 v0.144.39 的共享盘写入与派单提示修复。负责人仍在纠正同一请求时，输入框附近会暂缓显示可恢复的派单错误。明确拒绝、待审批和最终失败仍会提示。

多台 Windows 电脑使用独立 DSH 后端共写同一个 SMB 项目时，请统一升级到本版，并让各端绑定同一个 UNC 目录。原生写入轮流提交，经过核验的独立文本改动可合并。同一位置发生冲突时要重读并协调。外部编辑器、脚本直接写盘和旧客户端不参与协调。请先查看[共享盘配置要求](https://github.com/BAYMAX-1001/DSH-AgentTeams/blob/v0.144.40/README.md#v014439-共享盘写入与派单反馈)。

## 安装与验证

核对 SHA-256，等待现有任务结束，正常停服并备份插件和团队数据库。按[升级步骤](https://github.com/BAYMAX-1001/DSH-AgentTeams/blob/v0.144.40/README.md#升级重启回退和卸载)替换完整插件目录。重启后刷新页面，在「智能体与团队 → 加载检查」确认前端和后台均为 v0.144.40。共用同一 DSH 后端的多台电脑只需升级一次。

150 项回归通过。76 组故障恢复测试覆盖 2,298 次上下文压缩、76 次强制中断和 4,560 次并发恢复，205 次预期写入全部核对一致。1,000 组冷恢复对照未观察到持续退化。测试运行了真实 DSH 工作流，模型回复由脚本模拟，共享盘使用本机 SMB 回环。

[工作流复测记录](https://github.com/BAYMAX-1001/DSH-AgentTeams/blob/v0.144.40/docs/workflow-timeline40.md) · [共享盘验证](https://github.com/BAYMAX-1001/DSH-AgentTeams/blob/v0.144.40/docs/smb-workflows39.md) · [完整改动](https://github.com/BAYMAX-1001/DSH-AgentTeams/compare/v0.144.38...v0.144.40)
