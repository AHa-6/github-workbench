# GitHub 工作台 · Operit2 插件

> ### 声明
>
> **本仓库的全部内容由 AI 全程编写，仓库主人不懂代码。**
>
> 插件代码、测试、文档、提交记录，包括这份 README，都是 AI 生成的。仓库主人不具备审阅或验证这些代码的技术能力，也无法对其作出任何保证。因此本仓库内容按「现状」（AS IS）提供，不附带任何形式的明示或默示担保；仓库主人不承担因使用本仓库内容而产生的任何直接或间接损失。请自行评估风险后再决定是否使用，尤其当它要接触你的账号、令牌与仓库数据时。
>
> *Everything in this repository was written by an AI. The owner cannot review or verify it. Provided AS IS, without warranty of any kind — use at your own risk.*

> ### 这是测试仓库
>
> **本仓库是插件的测试场，不是正式发行版。** 里面的分支、Issue、PR、Release、以及被反复创建又删掉的临时目录，都是真机验收时真实操作留下的痕迹，会随时被改动、清空或重来。想要插件本体，请看 `github-plugin-dev/artifacts/` 下的 `.toolpkg`。

---

一个 **Operit2 原生**的 GitHub 插件：一个主插件、五个子包、42 个工具，外加一套为人类操作设计的 Compose DSL 界面。

不是把 REST API 平铺成工具列表，而是同时照顾两件事：

- **给 AI 用**：42 个工具，粒度清晰，每个都是可组合的原子操作。
- **给人用**：默认进入「浏览」页，账号横幅 → 一键加载仓库 → 逐层点目录 → 文件内联预览。不用手输路径。
  - 但坦白讲，**现在还不算好用**：仓库列表要手动点「加载」，目录得一层层点进去，没有跨仓库搜索，刷新也要自己触发。它解决的是「不用手输路径」，离「顺手」还有距离。

---

## 为什么做这个

Operit2 里原有两条 GitHub 能力：

| 原有 | 形态 | 问题 |
| --- | --- | --- |
| `GitHub API` | 一代移植的单文件脚本包（`github.js`） | 无界面，全靠 AI 调用；参数是裸路径 |
| `GitHub 上传` | 从市场下载的一代脚本包（`github-upload.js`） | 在其上加了整目录上传，同样无界面 |

共同的问题是**只面向 AI**：人类要用，得自己拼 `owner/repo` 和文件路径，还要记住工具名。这个项目用 Operit2 的 ToolPkg 格式重做，补上界面和人类可用的交互路径。

---

## 包结构

主插件 `com.operit.github_workbench`，ToolPkg API 2.0.0。

| 子包 | 工具数 | 覆盖 |
| --- | ---: | --- |
| `github_repos` | 14 | 身份与配额、搜索、仓库、`create_repository`、分支、目录树、文件读写、补丁、删除、提交、比较 |
| `github_uploads` | 2 | 本地目录预览与整批一次提交（含 glob 包含/排除、二进制、大小限制） |
| `github_collab` | 13 | Issue、PR、评论、审查、条件合并 |
| `github_delivery` | 12 | Release、附件、Actions |
| `github_guide` | 1 | 使用指引 + 两份参考技能原文 |

界面注册为工具箱模块、UI 路由与侧栏入口（图标 `Code`，排序 30）。

---

## 界面：六个页签

默认落在**浏览**页。

- **浏览** — 账号横幅（显示 `@登录名`）、一键加载仓库列表并筛选、逐层点选目录、面包屑胶囊回退、文件内联预览（>200 KB 标注截断，二进制只标注不下载）
- **仓库** — 仓库概览（KPI 数字块）、可点击的分支行（点了直接当上传目标）、仓库搜索
- **上传** — 本地目录 → 预览 → 一次提交；预览展示新增/修改/删除清单与总字节
- **协作** — Issue / PR 列表分页、创建、评论、审查、条件合并
- **发布** — Release、附件、Actions 工作流运行
- **设置** — 账号卡片（区分「未配置」与「令牌被 GitHub 拒绝」）、API 主机、默认仓库/分支、超时

视觉层：Material 图标徽章、圆角卡片（描边 + `elevation`）、胶囊页签（选中填主色）、带 ripple 与箭头的可点击行。

---

## 令牌：结论写在前面

**「让 AI 读不到令牌」在这个宿主上无法实现。** 宿主只提供两条凭据路径：

- `getEnv(key)` → `extensions/{device|space}/plugins/configs/<包>/environment.json`
- `PluginConfig.use()` → 同目录 `settings.json`

两者都是 `-rw-------` 的**明文 JSON**，属主与 AI 工具权限相同，没有钥匙串 / 安全存储 API。所以本项目的做法是**收敛与不外泄**，而不是假装安全：

1. 五个子包里的 `env` 声明**全部删除**，环境变量填写框归零（此前会有 5 个重复的 token 输入框）。
2. 令牌只来自设置页 `PluginConfig`；`credentials()` **不再读 `getEnv`**，并有测试注入假的环境变量、断言请求头不含 `Authorization`。
3. 令牌不进入任何返回值、错误信息与界面文本（`redact()` + 只返回 `signed_in` / `login` 等展示字段）。

请把令牌当作「设备上的明文」对待：只用细粒度 PAT，用完可撤销。

---

## 安全相关的实现取舍

- **写操作预览后提交**：整目录上传先生成 `plan_id` + 快照，任何输入变化都会作废旧预览；提交双点只发一次；响应丢失时消费预览并提示人工核对，避免重复提交。
- **并发保护**：`put_file` / `patch_file` 支持 `expected_sha`，过期即拒。
- **大小限制前置于网络**：单文件上限在生成 blob 之前判定，不会先建 blob 再失败。
- **参数校验**：路径、仓库名、分支名、主机名均在本地校验；API 地址强制 HTTPS 且禁止内嵌凭据。

---

## 开发

```bash
npm install        # 只装 TypeScript，23.6 MB
npm run build      # tsc 编译到 dist/
npm run check      # 控制字节扫描 + 构建 + 320 项离线测试，记录哈希
npm run package    # 复核哈希并生成确定性 .toolpkg（固定时间戳与权限）
```

`npm run check` 会写出 `docs/offline-results.json`（退出码、Node/TS 版本、TAP 统计、日志哈希、全部源码与产物 SHA-256）。`npm run package` 复核这些哈希后才出包，并逐项校验 CRC、字节内容、根 manifest、运行时 `require` 可解析性、42 工具导出。

**为什么用 TypeScript 而不是直接写 `.js`**：编译不是必需，是对「不被下一个人改坏」的投资。成品 `.toolpkg` 约 260 KB，不含 `node_modules`。

---

## 本项目确认的宿主约束

踩过的坑，都写进了代码注释与测试：

1. UI 模块文件名**不能带双扩展名**（`hub.ui.ts` → `hub.ui.js` 后宿主无法解析 `require("./ui/hub.ui")`）。
2. `registerToolboxUiModule` 与 `registerUiRoute` 必须使用**不同 id**。
3. 宿主调用参数按 JSON 编组，任何值为 `undefined` 的键会触发 `Tool request contains a non-JSON value`。
4. 导入失败的包会在宿主留下失败记录，同名重导仍受影响——所以成品换了新 ID。
5. `ComposeColorScheme` 类型上是开放字典，但主题未必实现新角色，取不到要兜底，否则描边色为 `undefined`。
6. `ButtonProps` 同时有 `text` 和 `content`，并存时无法确定是否重复渲染文字——要「图标 + 文字」用 `Surface` 组合子节点。
7. `weight` 只认**直系父节点**；`Row` 里套一层 `Box` 会让 `weight` 静默失效。
8. `LazyColumn` 的**横向 `contentPadding` 不会收窄子项**，`fillMaxWidth` 的卡片会溢出右边缘被裁。横向内边距应放在每行的包装 `Box` 上。

---

## 验证状态

**已验证**

- 离线：320 项测试全绿，覆盖参数校验、令牌不外泄、上传预览失效、双击去重、响应丢失、分页游标等。
- 真机（真实网络）：`status`（配额 5000）、`repositories`（登录态 `/user/repos`）、`file`（目录列表）、`search`、`issues`、`releases`、匿名与登录两种路径。
- 真机（真实写入）：建仓、单文件提交、过期 SHA 拒绝、补丁、整目录提交、重放去重、镜像删除、单文件删除、建分支、创建议题、评论、创建 PR、审查、squash 合并、创建 Release。
- **Release 附件二进制传输**：上传 267,696 字节，GitHub 返回的 `digest` 与本地 SHA-256 完全一致。
- 整目录上传的边界：单文件 8 MiB 默认上限、`max_total_bytes`、`max_files` 上限与范围校验、`exclude`、嵌套 `.gitignore`、否定规则无法绕过默认保护、`mirror` 真实删除远端文件——逐项真机实测，共 7 项。
- 完整逐项记录见 [`tests/ACCEPTANCE.md`](tests/ACCEPTANCE.md)。

**未验证**（不得当作已通过）

- Issue / PR 的标签、指派、里程碑字段
- 行内审查评论（需要 diff 位置）
- Actions 的 dispatch / rerun / cancel
- `download_asset` 的落盘与重定向处理
- GitHub Enterprise Server 与其他平台
- 视觉层的实际像素效果（圆角裁剪、阴影深浅、图标名能否被宿主图标注册表解析、窄屏胶囊换行、深色主题对比度）

---

## 真机测出的一个真实缺陷（已修）

写这一节是因为它说明了一个通用教训：**测试桩的数值量级也要贴近现实**。

`add_comment` 与 `review_pull` 在写入后用返回 ID 做 GET 核验，但复用了给议题编号用的
校验函数，上限 `2147483647`。而评论与审查的 ID 是**全局数据库 ID**：

- 评论 `7231196307`
- 审查 `6094738496`

都超过 21 亿，于是写成功、核验前抛错，对外表现为「评论创建失败」。修复是新增
`objectId()` 只要求正的安全整数。

**测试为什么没抓到**：测试桩把评论 ID 从 `70` 开始自增，断言硬编码查 `/comments/71`。
ID 太小，永远碰不到上限。现在测试桩从 `6656807518` 起，并显式断言 `id > 2147483647`。

如果你的项目也有「用测试桩造 ID」的测试，建议检查一下量级——这类 bug 只会在真实数据上出现。

---

## 参考来源

本项目不是从零凭空设计，参考了三类材料。原文见 `resources/references/`，第三方许可见 `resources/licenses/`。

### 1. 原作与功能基线

**`GitHub API`（一代移植脚本包，`github.js`）** — 提供 20 个工具的能力基线：仓库信息、文件读写、Issue/PR、Release 等。本项目的 42 个工具在粒度与校验上做了拆分与补强（例如把「读文件」与「按 SHA 校验写文件」分开，把预览与提交分成两步）。

**`GitHub 上传`（市场插件，`github-upload.js` v0.1.2，6 工具）** — 在上一者基础上加了整目录上传。本项目吸收其「一次提交多个文件」的思路，并补齐了预览快照、失效判定、双击去重、大小前置限制、glob 包含/排除。

### 2. 随包保留的技能原文（Apache-2.0，1.3.0）

- `resources/references/github-onboard.md` — 从零到能读一个真实仓库：注册、登录、两步验证、OAuth 与 PAT 之别、MCP 接线、认证失败后的常见错误。
- `resources/references/github-operate.md` — 凭据可用之后的操作面：读文件与树、提交、分支、PR、Issue、workflow 运行、Release、仓库设置、社区健康文件、审计暴露面、从历史中移除身份、删除。

这两份**以原文随包保留，不安装、不替换**用户已装的同名 Skill，通过 `github_guide:guide` 的 `reference_onboard` / `reference_operate` 读取。版权与许可声明见 `NOTICE.md`，全文见 `resources/licenses/Apache-2.0.txt`。

### 3. 交互思路参考（未采用其架构）

**[`klcb2010/RainGit`](https://github.com/klcb2010/RainGit)** — Kotlin 写的「移动版 GitHub，构建发布一体化，感受电脑端丝滑」。

借鉴的是**交互取向**：像桌面端那样点选而不是记忆路径。**没有**照搬架构——它是完整 Git 客户端（本地 clone、`.git` 目录、合并逻辑），本项目是纯 REST 工具，不落地本地仓库。引入前者会让插件膨胀到数 MB 并背上合并冲突处理，超出边界。

### 4. 附带的宿主文档

`uigallery_docs` 随包的《Compose DSL 避坑指南》第 3 节（布局）直接指导了 `weight` 与 `contentPadding` 两处修复；已上架插件 `com.operit.change_review` 的 `LazyColumn` 用法提供了实证对照。

### 未采用

**`GitHub MCP`** — 依赖远端 MCP 服务与 PAT 注入。本项目直接走 REST，不需要额外服务、Docker 或 MCP 配置。

---

## 许可

原创部分尚未选定许可证。随包保留的第三方内容为 Apache-2.0，声明见 `NOTICE.md`。

## 相关文档

- `docs/tools.md` — 42 个工具的参数与返回说明
- `docs/migration.md` — 旧包 26 项能力的逐条去向
- `docs/host-acceptance.md` — 真机验收记录
- `docs/v0.2.0-changes.md` ~ `docs/v0.4.0-changes.md` — 三次迭代的变更与缺陷复盘