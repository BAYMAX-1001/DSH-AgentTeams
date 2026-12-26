# AgentTeams 前端开发

DSH 从 `plugin/client.js` 同步加载一个插件工厂。开发时按功能编辑本目录中的文件，构建后保留单一入口。用户安装 Web ZIP 时不需要构建工具或额外网络请求。

## 从源码构建

在仓库根目录使用 Node.js 24，无需安装前端依赖。

```sh
node frontend/build.mjs
node frontend/build.mjs --check
node --test tests/frontend-build.test.mjs tests/frontend-index.test.mjs
node --test tests/*.test.mjs
```

第一条命令在语法检查通过后原子替换入口。第二条只读比对，允许 Windows 与 Unix 换行差异。全量测试也会比对源码和入口，避免遗漏构建。完整源码包需要包含 `frontend/` 和 `tests/`。发布 Web 安装包时保留原有 `plugin/` 结构。

## 修改位置

| 功能 | 源码 | 相关样式 |
| --- | --- | --- |
| 会话与宿主接口 | `sessions/`、`shared/` | `native.css`、`layout.css` |
| 主会话、任务卡与追问 | `chat/` | `task-card.css`、`conversation.css`、`followups.css` |
| 输入、草稿与媒体 | `composer/`、`media/` | `composer.css`、`pictures.css` |
| 团队面板与待办 | `panel/` | `team-pane.css`、`inbox.css` |
| 分步计划、轮次与调用链 | `workflow/` | `workflow.css`、`call-tree.css` |
| 任务操作、告警与恢复 | `tasks/` | `worker-log.css`、`task-window.css` |
| 文件版本、搜索与预览 | `delivery/` | `delivery.css` |
| 历史报告与资料引用 | `acceptance/` | `acceptance.css` |
| 仓库、项目资料与知识库 | `projects/`、`knowledge/` | `repository.css`、`knowledge.css` |
| 管理页与渠道 | `manager/` | `management.css`、`channels.css` |

样式统一位于 `styles/`。入口 `entry.js` 中的 `// @part 目录/文件名.js` 指定加载顺序与作用域。新增源码放在一层子目录内，使用小写英文、数字和连字符，并在入口登记一次。构建会拒绝遗漏、重复、缺失或语法错误的源码。

- `.js` 组件保留 DSH 原有的工厂或 `installNative` 闭包。复用宿主提供的 React、状态及事件。共享作用域里的顶层名称必须唯一。
- `.mjs` 数据模块可以直接由 Node 测试导入。保持无外部依赖，末尾留一个空行并用 `export { name, otherName }` 列出公开接口。构建时只去掉末尾的导出行。
- `.css` 样式写入现有模板字符串，保持原有层叠顺序。构建会拒绝反引号、反斜杠和模板插值。

## 数据边界

- `chat/round-index.mjs` 按原问题的 `anchor` 索引消息和任务，`run` 标识一次执行。直接点名使用 `r:` 前缀，独立计划可有记录而没有主会话问题。消息归属仍需核对原问题、执行记录和线程。避免用最近一条消息或成员名推断归属。
- `panel/inbox-model.mjs` 从同一份会话数据和索引派生待办，界面操作保留在 `panel/leader-inbox.js`。
- `delivery/file-index.mjs` 索引交付版本。搜索条件、选择、下载内容和权限校验仍由各自原有流程管理。
- 宿主收到变化后用新快照替换旧对象。相同快照复用索引，列表追加或整体替换也会更新索引。编辑、撤回、状态变化等请提供新快照，避免原地修改同一条记录。缓存只在当前插件实例内存中存在。

## 多人并行修改

1. 每人使用独立的 Git 工作树，认领组件、对应样式和测试文件。先约定共享字段及空值、失效和权限行为。
2. 各自构建临时入口，跑相关单测。分支提交带上源码和测试。新增文件所需的入口登记交由集成人统一核对。
3. 集成人汇总源码、入口与共享接口，重新生成一次 `plugin/client.js` 并随源码提交。遇到生成文件冲突时从合并后的源码重新构建。
4. 运行全量测试后，依次运行 `node tests/integration.mjs --conversation58` 与 `node tests/integration.mjs --delivery-search`。按根目录 README 指定 `DSH_BIN`。两套联调共用本机端口，需错开运行。

运行 `node tests/bench-frontend.mjs` 可以复测长会话数据查找耗时。脚本交替执行逐卡扫描和新建索引后逐卡查询，各预热 3 次，取随后 9 次的中位数。它校验命中数量，耗时只覆盖数据准备，不包含渲染、网络和模型响应。
