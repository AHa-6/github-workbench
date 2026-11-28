# 旧能力迁移对应关系

本工程整合已安装的 GitHub API（20 项声明工具）与 GitHub 上传 0.1.2（6 项声明工具），使用 Operit2 原生 REST、VFS、ToolPkg main IPC 和 Compose DSL。旧脚本未被覆盖、卸载或启停，旧名字不是新工具的兼容别名。以下为能力对应关系，实际新参数见 [tools.md](tools.md)。

| 原工具 | 新入口或承担方式 | 行为变化 |
| --- | --- | --- |
| `search_repositories` | `github_repos:search`，`kind:repositories` | 也支持代码、议题和提交搜索，保留真实分页 |
| `get_repository` / `ghu_repo_info` | `github_repos:repository` | 读取默认分支、可见性与可用权限字段 |
| `list_issues` | `github_collab:issues` | 当前页过滤 PR，继续分页依据 Link |
| `create_issue` | `github_collab:create_issue` | 写后读取核验 |
| `comment_issue` | `github_collab:add_comment` | 普通 Issue/PR 讨论评论，写后按 ID 核验 |
| `list_issue_comments` | `github_collab:comments` | 真实分页 |
| `list_pull_requests` | `github_collab:pulls` | 保留筛选与分页 |
| `create_pull_request` | `github_collab:create_pull` | 支持 draft 与 maintainer_can_modify |
| `get_pull_request` | `github_collab:pull` | 单个 PR 详情 |
| `merge_pull_request` | `github_collab:merge_pull` | 必须提供 expected_head_sha；核验 merged |
| `get_file_content` | `github_repos:file` | 二进制 Base64 与可选 UTF-8 文本分开；新路径下载最多 8 MiB |
| `create_or_update_file` / `ghu_push_file` | `github_repos:put_file` | 文本或本地字节二选一，支持零字节；按 commit SHA 核验 |
| `patch_file_in_repo` | `github_repos:patch_file` | 仅唯一字面片段替换，需 expected_sha；保留 CRLF 和 `$` 字面内容 |
| `delete_file` | `github_repos:delete_file` | 需 expected_sha、明确提交说明，写后核验 |
| `create_branch` | `github_repos:create_branch` | 起点必须已存在，不静默切换起点或生成孤立历史 |
| `apply_local_replace` / `apply_local_delete` | Operit 内置文件编辑工具 | 使用宿主现有本地编辑能力，修改后再预览/提交；不复制一套本地编辑器 |
| `overwrite_local_file` | Operit 内置文件写入工具 | 不执行旧“先递归删除再写入”的覆盖流程 |
| `terminal_exec` | Operit 当前终端与会话工具 | 遵守当前 Host、cwd、前台等待与后台结果语义 |
| `ghu_check` | `github_repos:status` | 无令牌只读配额；有令牌检查身份，可明确指定仓库验证访问 |
| `ghu_create_repo` | `github_repos:create_repository` | 默认私有并初始化 README；个人/组织均可指定 |
| `ghu_push_dir` | `github_uploads:upload_preview` + `upload_commit` | 整目录一次提交；增加预览、快照、镜像保护、限额和写后引用核验 |
| `ghu_netcheck` | `status` + 错误诊断指引 | 当前诊断检查所配 API，不承诺 raw/uploads 独立连通或写权限已通过；附件能力实际使用时验证 |
| GitHub API 的 `main` | `status` + `guide` | 移除诊断中隐含建仓、评论、合并的写测试 |
| 上传脚本的未声明 `main` | `status` | 不再把环境变量非空当成令牌有效 |

新增的仓库列表、分支与提交列表、比较、Issue 更新、PR 更新和审查、Release/附件与 Actions 集中在同一主插件。当前不提供完整 Git 客户端、Git LFS、进程内中途取消、PR files 专用端点或完整 GitHub 管理面；工具参考中的实际声明为准。

空仓库多文件目录操作需先初始化，再单次提交该目录；不通过先偷偷上传一个占位文件，把两次提交表述成一次。缺目标分支须显式选择起点并创建，只有标签而无分支的仓库不视为全空。

参考资料保留为资源，不会自动安装/替换 `github-onboard`、`github-operate`，也不要求启动 MCP。来源和许可证见 [../NOTICE.md](../NOTICE.md)。