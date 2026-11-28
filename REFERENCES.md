# 参考来源

本目录记录本项目参考过的全部外部材料，以及每一条「参考了什么、没参考什么」。
目的很简单：让后来的人能判断哪些设计是有依据的，哪些是我们自己定的。

## 一、功能基线：两个一代脚本包

### 1.1 `GitHub API`（`github.js`，20 工具）

Operit 一代的移植脚本包，单文件 `.js`，一个文件同时充当元数据与实现。

**参考的部分**

| 旧能力 | 本项目对应 | 变化 |
| --- | --- | --- |
| 仓库信息读取 | `github_repos:repository` | 保留字段原样透传，补齐权限字段 |
| 文件读取 | `github_repos:file` | 加目录模式（返回 `type`/`size`）、Base64 与文本双返回、8 MiB 上限 |
| 文件写入 | `github_repos:put_file` | 新增 `expected_sha` 并发保护；可选 UTF-8 文本或本地二进制 |
| 创建/更新文件 | `github_repos:patch_file` | 改为「唯一片段替换」，要求 `expected_sha`，避免整文件覆盖 |
| Issue / PR | `github_collab:*` | 拆成列表、创建、评论、审查、合并五个原子操作；合并要求 `expected_head_sha` |
| Release | `github_delivery:*` | 创建后读回核验，明确 `checked_fields` / `unchecked_fields` |

**没照搬的部分**

- 旧的参数是裸字符串路径，没有仓库名与分支的本地校验。本项目在发请求前校验 `owner/name`、分支名、路径，非法输入直接拒绝而不是等 GitHub 返错。
- 旧的错误处理把 GitHub 的 `message` 原样抛出。本项目按状态码补可操作提示（401 撤销、403 配额/SSO、404 权限或不存在、409/422 并发），并把令牌从错误文本里 `redact` 掉。

### 1.2 `GitHub 上传`（`github-upload.js` v0.1.2，6 工具）

市场下载的一代插件，官方描述为「以 GitHub API 为基础，添加了整目录上传等功能」。

**参考的部分**

「一次提交多个文件」的核心思路：读取本地目录 → 建 blob → 建 tree → 建 commit → 更新 ref。

**补齐的部分**

旧实现是「扫描即提交」，中间没有可审阅的停顿。本项目的 `upload_preview` / `upload_commit` 两段式：

- 预览返回 `plan_id` 与文件清单（新增/更新/删除/跳过）及原分支 SHA；
- 任何输入、设置或分支变化都会让旧预览失效；
- 提交双击只发一次；响应丢失时消费预览并提示人工核对，不给你一个能重复点的按钮；
- 单文件大小上限在**建 blob 之前**判定，不会先创建对象再失败；
- 支持嵌套 `.gitignore` 与 `include`/`exclude`，默认保护 `.git`、依赖、构建产物与常见敏感文件，用户的否定规则不能取消默认保护。

## 二、随包保留的技能原文

### `github-onboard` 1.3.0 / `github-operate` 1.3.0

作者：88Lookingupatthestars88；许可：Apache-2.0。

两份原文完整保存在 `resources/references/`：

- `github-onboard.md`（约 13 KB）— 从零到能读一个真实仓库：注册、登录、两步验证、OAuth 与 PAT 之别、MCP 接线、认证失败后的常见错误。
- `github-operate.md`（约 32 KB）— 凭据可用后的操作面：读文件与树、提交、分支、PR、Issue、workflow、Release、仓库设置、社区健康文件、审计暴露面、从历史中移除身份、删除。

**使用方式**：以原文随包保留，**不安装、不替换**用户已装的同名 Skill。通过 `github_guide:guide` 的 `reference_onboard` / `reference_operate` 读取全文。

**参考了什么**：工具的命名与分组方式（`repos` / `collab` / `delivery` 的划分边界）、错误提示的措辞取向（先说结论再说怎么办）、对「未验证能力不得声称通过」的严格态度。

**没做什么**：没有把这两份文档改写成工具描述，也没有把它们变成 AI 的隐含指令。原文就是原文。

许可全文见 `resources/licenses/Apache-2.0.txt`，版权与来源声明见 `NOTICE.md`。

## 三、交互思路参考：RainGit

**[`klcb2010/RainGit`](https://github.com/klcb2010/RainGit)** — Kotlin，描述为「移动版 GitHub，构建发布一体化，感受电脑端丝滑」。README 列出分支切换、本地独立文件夹、强制拉取远端覆盖本地。

**参考了什么**：交互取向。用户的原话是「文件使用的是路径，而不是靠选择」「不能直接读到自己的仓库」。RainGit 提供的启发是**像桌面端那样点选**，于是本项目加了：

- 默认落在「浏览」页；
- 一键加载账号可见的仓库列表（带筛选）；
- 目录逐层点选 + 面包屑胶囊回退；
- 分支列表可点击，点了直接作为上传目标，不用手打分支名。

**没有照搬什么**：架构。RainGit 是完整 Git 客户端——本地克隆、`.git` 目录、合并冲突处理。本项目是纯 REST 工具，**不落地本地仓库**。照搬会带来数 MB 的仓库副本与一整套合并逻辑，超出插件应有的边界，也会让「上传前可审阅」的优势消失。

换句话说：借的是「怎么用起来顺手」，不是「怎么实现」。

## 四、宿主文档与实证对照

- **`uigallery_docs` 随包的《Compose DSL 避坑指南》** 第 3 节（布局）直接指导了两处修复：
  - 3.2「`weight` 只认直系父节点」→ 去掉页头 `Column` 的 `weight`，解决标题压住图标；
  - 3.3「扁平 props 与 `modifier` 是叠加不是覆盖」→ 横向内边距改放在每行的包装 `Box` 上，解决卡片右边缘被裁。
- **已上架插件 `com.operit.change_review`** 的 `LazyColumn` 用法提供了实证对照：它的 `contentPadding` 只用 `vertical`，从不写 `horizontal`。这印证了指南的说法，也是我敢改的依据。

## 五、明确未采用

**`GitHub MCP`**（市场上有条目但无法下载，官方仓库 `what-my-names/github-mcp-server`）

它是把 GitHub 官方 MCP 服务接进 Operit 的配置层，依赖远端 MCP 服务与 PAT 注入。本项目直接用 REST：

- 不需要额外部署 MCP 服务或 Docker；
- 不需要在宿主里配 MCP 连接；
- 工具粒度可以按 Operit 的使用习惯自己定，而不是被 MCP 的 `tools/list` 约束。

## 六、这张表怎么看

如果有人问「这个插件凭什么这么设计」，答案分三类：

1. **有旧包依据** —— 功能覆盖与 API 用法，见第一、二节。
2. **有宿主文档依据** —— 布局与注册约束，见第四节，且每条都写进了测试。
3. **我们自己的判断** —— 预览/提交两段式、令牌收敛策略、不落地本地仓库。这些在 `docs/v0.2.0-changes.md` ~ `docs/v0.4.0-changes.md` 与 `DELIVERY.md` 里有取舍理由。

第三类最多，也最值得质疑。如果发现哪里判断错了，请直接开 Issue。