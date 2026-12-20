# DSH-AgentTeams

在 DeepSeek Harness 的 Web 界面里组建一支固定的智能体团队。给每位成员选好模型和头像，以后可以直接在群聊里 `@成员`，也可以把一项工作分给多人并行处理。

[下载 v0.8.0](https://github.com/BAYMAX-1001/DSH-AgentTeams/releases/tag/v0.8.0) · [使用手册](plugin/README.md) · [反馈问题](https://github.com/BAYMAX-1001/DSH-AgentTeams/issues)

![成员在项目群聊里互相确认字段，右侧展示分工和验收进度](docs/group-chat.png)

*演示截图使用测试团队和本地模拟模型。*

## 快速安装

已在 Windows、DeepSeek Harness 0.3.0-rc.2 Web 和 Node.js 24.24.0 上验证。插件要求 Node.js 22.13 或更高版本。复用 DSH 的模型配置，无需 Docker 或独立数据库服务。

1. 下载并解压发布包，或者克隆此仓库。选择长期保留的目录，安装后请勿移动其中的 `plugin` 文件夹。
2. 在包含 `plugin` 的目录运行以下命令。若未将 `dsh` 加入 PATH，可改用本机 DSH 可执行文件的完整路径。

   ```sh
   dsh plugin --profile web add ./plugin --offline --ignore-scripts
   ```

3. 重载 DSH Web 并刷新页面，在侧栏打开 **智能体与团队**。先创建智能体，分别选择模型，再到 **我的团队** 指定负责人和成员。已有团队可以直接使用。

首次体验可以勾选「人工审批」，让负责人先给出分工。比如输入「请一人整理商品字段，另一人设计查询接口。价格单位不明确时直接互相确认，最后交由负责人验收。」成员间问答需要模型支持工具调用。

## 按场景选择工作方式

| 场景 | 入口 | 执行方式 |
| --- | --- | --- |
| 指定某人看图或答疑 | 团队群聊 | 输入 `@成员名`，该成员用自己的模型回复。也可以单独使用智能体 |
| 多人写代码、改文件 | 协作执行 | 负责人拆解任务，依赖满足后最多三人并行。可运行中补充、暂停、改派、审批和返工 |
| 比较多个观点 | 群聊讨论 | 成员依次发言，负责人汇总 |
| 分层核对资料 | 原生任务树 | 由 DSH 子代理执行，下级先交付，上级逐层汇总 |
| 对一批材料做同样的检查 | 批量任务 | 每行一项，最多 100 项，并发上限可选 1 至 8，失败项可单独重试 |

<details>
<summary>查看任务改派、审批与冲突提示</summary>

![调整分工，检查写入范围冲突并审批](docs/assignment.png)

</details>

<details>
<summary>查看原生任务树和成员用量</summary>

![两层任务树展示成员、上级、交付和 Token 用量](docs/task-tree.png)

</details>

## 使用边界

- 原生任务树和批量任务只读取授权的项目资料，以文字交付。实际并发与委派深度受 DSH 配置约束。超过深度或容量时，任务树由项目根派发并按逻辑层级汇总，界面会显示提示。
- 协作项目会错开写入范围重叠的任务。协调仅覆盖同一项目中声明的路径，外部进程或未声明的写入仍可能冲突。
- 历史记录、成员档案和工作区保存在 `DSH_HOME` 下的 `agent-teams-local`。任务内容和附件可能发往所选模型提供商。请按资料敏感程度分配权限，升级前备份数据。
- QQ 为可选集成，普通安装无需运行转接脚本。启用前请阅读[网关兼容性和维护说明](plugin/README.md#安装与维护)。

## 开发与验证

```sh
node --test tests/*.test.mjs
```

集成测试使用独立的 DSH 测试目录和回环地址上的模拟模型。设置环境变量 `DSH_BIN` 指向 DSH 的 `lib/bin.js`，或使用当前目录下的 `node_modules/@deepseek-ai/dsh/lib/bin.js`。以下命令共用端口 39182 和 39183，需依次执行。

```sh
node tests/smoke.mjs
node tests/integration.mjs
node tests/integration.mjs --nested
```

本项目是独立的社区插件。
