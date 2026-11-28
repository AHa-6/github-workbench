# 真实宿主验收记录

包：`com.operit.github_workbench` v0.1.0，ToolPkg API 2.0.0。

宿主：Android aarch64，Operit `2.0.0-preview.46`。测试时间 2026-11-26 至 2026-11-27。

## 安装状态

| 项目 | 结果 |
| --- | --- |
| `package import` | 成功，`Format: toolpkg`，`Stored` 于设备包目录 |
| `package enable` + `package show` | 容器及 5 个子包全部 `enabled`，42 项工具 |
| `registerToolPkg` | 工具箱模块、UI 路由与侧栏导航入口均注册成功 |
| `package issues` | 无本包相关失败记录 |

## 实际执行的工具

以下均在真实网络与真实 VFS 下调用，未使用模拟。

| 工具 | 参数要点 | 结果 |
| --- | --- | --- |
| `github_repos:status` | 无令牌 | 成功，读到公开配额 60/60 |
| `github_repos:repository` | `AAswordman/Operit` | 成功，返回完整仓库对象 |
| `github_repos:tree` | `what-my-names/github-mcp-server`，非递归 | 成功，4 个 blob，`truncated:false` |
| `github_repos:file` | 同仓库 `mcp_config.json` | 成功，同时返回 `content`（Base64）与 `text` |
| `github_repos:search` | `operit topic:android`，`per_page:3` | 成功，`total_count:13`，`has_next:true`，`next_page:2` |
| `github_collab:issues` | 同仓库，`per_page:5` | 成功，`has_next:false` |
| `github_delivery:releases` | `AAswordman/Operit`，`per_page:2` | 成功，分页字段与附件元数据完整 |
| `github_uploads:upload_preview` | 本地 `PackageBuilder/references` | 成功，列出 3 个 `add`、`total_bytes:100720`，未写入远端 |
| `github_guide:guide` | `start` | 成功，返回内置指引 |
| `github_guide:guide` | `reference_onboard` | 成功，`ToolPkg.readResource` 读出随包原文全文 |

## 已确认生效的保护

- 目录预览在命中单文件上限时直接报错并中止：以 `packages` 目录预览时，8 MiB 上限先于任何远端写入拒绝 `apk_reverse_toolkit_v1.0.3.toolpkg`。未创建 blob、tree 或 commit。
- `local_dir` 指向文件而非目录时返回“必须指向可读目录”，不做半途扫描。
- 无令牌时写操作在客户端即被拦截，不会发出请求。

## 真实远端写入（2026-11-27 补充）

在 `AHa-6/Legado_Max-yuedu`（测试者自有仓库，admin 权限）执行，全部成功并已清理。

| 步骤 | 工具 | 结果 |
| --- | --- | --- |
| 令牌与权限 | `github_repos:status` | `login: AHa-6`，`scopes: repo, workflow`，`admin/push: true` |
| 新建文件 | `put_file` | commit `b8ffbfb`，blob `747c4c7`，`verified: true` |
| 过期 SHA 写入 | `put_file` + 全零 `expected_sha` | 被拒绝，未产生写入 |
| 唯一片段补丁 | `patch_file` | commit `ff9c3a5`，blob `19b821d`，`verified: true` |
| 补丁结果核对 | `file` | `text: "Operit GitHub Workbench patch test\n"`，`write test` 已被替换 |
| 目录一次提交 | `upload_preview` + `upload_commit` | 3 文件 → commit `a696298`，`verified: true` |
| 重复提交同一计划 | `upload_commit` | `replayed: true`，返回同一 commit，未产生第二次提交 |
| 镜像删除预览 | `upload_preview` + `mirror:true`（空本地目录） | 逐项列出 3 个 `delete`，均在 `operit-upload-probe/` 内 |
| 镜像删除提交 | `upload_commit` | commit `8d55484`，`verified: true` |
| 删除单文件 | `delete_file` | commit `1ae52fe`，`deleted: true`，逐级 tree 核验通过 |
| 清理核对 | `file`（根目录） | 测试文件与探针目录均已不存在 |

## 一次误判记录

早期对无写权限的仓库（`what-my-names/github-mcp-server`）调用 `put_file`/`create_branch` 时收到 404。当时怀疑是缺陷，实际原因是：

- 用户随后配置了 `GITHUB_TOKEN`，而该令牌对那个仓库没有写权限。
- GitHub 对无权限对象返回 404 而不是 403，这是设计行为。
- 换到有权限的 `AHa-6/Legado_Max-yuedu` 后，同样的代码路径写入成功。

结论：404 的提示文本本身正确。若要更早暴露问题，应在写操作前提示先跑 `status --repo`；当前 `status` 已能返回 `repository.accessible` 与 `permissions`，属于正确的排查入口，本轮未改动代码。

## 仍未在真实宿主验证

- Issue/PR 创建、评论、审查、合并。
- Release 创建与附件上传下载（`OkHttp` 二进制 body 与 `arraybuffer` 分支）。
- Actions 调度与日志。
- Compose DSL 界面的实际渲染与交互回调。
- GitHub Enterprise Server。
- 其他平台（桌面、Web）。

以上项目的状态仍为“仅离线模拟”，不得据本文件宣称已通过。

## 本轮发现并修复的宿主适配问题

1. **双扩展名模块无法解析**：`require("./ui/hub.ui")` 在宿主报 `Cannot resolve module`。已改名 `src/ui/hub.ts`，产物为 `dist/ui/hub.js`。
2. **工具箱模块与 UI 路由不可同 ID**：同用 `github_workbench` 时报 `Duplicate toolpkg ui route id`。已拆为 `github_workbench_panel` 与 `github_workbench_main`，并加入断言防止回归。
3. **宿主调用参数按 JSON 编组**：`Tools.Net.http` 的入参里出现值为 `undefined` 的键时报 `Tool request contains a non-JSON value`。已改为只组装实际存在的键。
4. **包名冲突**：早期归档以 `com.operit.github_hub` 导入失败，宿主保留该失败记录。成品改用 `com.operit.github_workbench` 交付。