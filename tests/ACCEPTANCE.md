# 真机验收记录

仓库：[`AHa-6/github-workbench`](https://github.com/AHa-6/github-workbench)
时间：2026-11-28
环境：Operit `2.0.0-preview.46` / Android aarch64 / 真实 GitHub API（`api.github.com`）
令牌：细粒度 PAT，scopes `repo`、`workflow`、`project`、`delete:packages`、`write:packages`

本记录由插件自己的工具写入，包括这份文件本身。

## 一、结果总览

| 子包 | 已实测 | 结果 |
| --- | ---: | --- |
| `github_repos` | 12 / 14 | 通过 |
| `github_uploads` | 2 / 2 | 通过 |
| `github_collab` | 6 / 13 | 通过（含一次真实缺陷修复） |
| `github_delivery` | 4 / 12 | 通过（含附件二进制传输） |
| `github_guide` | 1 / 1 | 通过 |

未逐条实测的项多为同族只读接口（`issue` 单条、`pull` 单条、`jobs` 等），
其代码路径与已测项共享，但不能因此宣称已验证。

## 二、逐项明细

### 只读

| 工具 | 结果 | 观察 |
| --- | --- | --- |
| `status` | 通过 | `authenticated:true`、`login:AHa-6`、配额 5000、`token_source:workbench` |
| `repository` | 通过 | 返回 `permissions.admin:true`、`visibility`、`default_branch` |
| `tree` | 通过 | 非递归根目录 10 项，`truncated:false` |
| `file` | 通过 | 同时返回 Base64 与 `text`，`is_binary:false`，中文完好 |
| `branches` | 通过 | `main` 的 `protection.enabled:false` |
| `commits` | 通过 | 含 GitHub 网页端签名的 `Initial commit` |
| `compare` | 通过 | `ahead_by:2`、`changed_files:1`、`additions:3`，diff 内容准确 |
| `search`（repositories） | 通过 | `total_count:1`，GitHub 自动识别 `language:TypeScript` |
| `search`（code） | 空结果 | 新仓库索引有延迟，非缺陷 |
| `releases` | 通过 | 读回 `v0.1.0` |
| `release_assets` | 通过 | 1 个附件，`state:uploaded` |
| `workflows` | 空结果 | 仓库无常驻工作流，非缺陷 |
| `guide` | 通过 | `start` 主题返回引导文本 |

### 写入

| 工具 | 结果 | 观察 |
| --- | --- | --- |
| `create_repository` | 通过 | 建公开仓库并 `auto_init:true`，返回 `default_branch:main` |
| `create_branch` | 通过 | `refs/heads/test/features` 指向 `afed7e4` |
| `put_file` | 通过 | 新文件 80 字节，`verified:true`，blob SHA 与返回一致 |
| `patch_file` | 通过 | 唯一片段替换，80 → 104 字节，`verified:true` |
| `patch_file`（过期 SHA） | 正确拒绝 | 返回「expected_sha 不一致；未执行替换」 |
| `create_issue` | 通过 | Issue #1，多行 Markdown body 完整 |
| `add_comment` | 通过（**修复后**） | 评论 ID `7231196307` |
| `create_pull` | 通过 | PR #2，`changed_files:1`，`verified:true` |
| `review_pull` | 通过（**修复后**） | 审查 ID `6094738496`，`state:COMMENTED` |
| `review_pull`（APPROVE 自建 PR） | 正确拒绝 | GitHub 返回 422，平台规则而非插件缺陷 |
| `merge_pull` | 通过 | squash 合并，merge commit `e0c8e44` |
| `create_release` | 通过 | Release `v0.1.0`，`checked_fields` 与 `unchecked_fields` 划分正确 |
| `upload_asset` | 通过（**首次验证**） | 267,696 字节，`state:uploaded` |
| `upload_preview` | 通过 | 43 个 add + 1 个 update，570,633 字节 |
| `upload_commit` | 通过 | commit `afed7e4`，43 个文件，`verified:true` |

## 三、这一轮查出的真实缺陷

### 全局 ID 被 int32 上限误拒

`add_comment` 与 `review_pull` 在写入后用返回的 ID 做 GET 核验，但校验函数是给
**议题/PR 编号**用的，上限 `2147483647`。而评论与审查的 ID 是**全局数据库 ID**：

- 评论 `7231196307`
- 审查 `6094738496`

两者都超过 21 亿，于是写成功、核验前抛错，表现为「评论创建失败」。

修复：新增 `objectId()` 只要求正的安全整数，与 `client.ts` 里附件 ID 的既有做法
（`Number.MAX_SAFE_INTEGER`）保持一致。

**为什么测试没抓到**：测试桩把评论 ID 从 `70` 开始自增，硬编码断言查
`/comments/71`。要暴露这个 bug，测试桩的 ID 必须达到真实量级。已改为
`6656807518` 起，并断言 `id > 2147483647`、不再硬编码小数字。

## 四、解除的「未验证」项

此前 README 把 **Release 附件二进制传输**列为未验证，理由是它依赖宿主
`OkHttp` 的二进制 body 与 `arraybuffer` 返回。本轮实测通过：

- 上传 267,696 字节的 `.toolpkg`，`state:uploaded`
- GitHub 返回的 `digest` 为 `sha256:b98914ec71ba0e2163ce574cb0145dee66f776a32c3ec7e295c5ad62cf85ddec`
- 与本地打包产物的 SHA-256 **完全一致**，说明字节未被改写或截断

## 五、仍未验证

- Issue / PR 的标签、指派、里程碑字段
- 行内审查评论（`review_pull` 的 `comments` 数组，需要 diff 位置）
- Actions 的 dispatch / rerun / cancel（仓库无常驻工作流可触发）
- `download_asset` 的落盘与重定向处理
- GitHub Enterprise Server 与其他平台
- 界面视觉层的实际像素（圆角、阴影、图标解析、窄屏换行、深色对比度）
