# 公开工具参考

此文件由 scripts/generate.cjs 从实际工具声明生成。安装后的实际可执行名称以 Operit 的 package list/show 为准。

## 仓库与文件（github_repos，14 项）

### `github_repos:status`

【只读】检查 GitHub 登录状态与配额；无令牌时仅获取公开 rate_limit，有令牌时读取 /user 验证身份。只在响应头提供时返回 scopes；可检查指定仓库访问及 permissions。不会返回令牌或令牌长度。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | 可选的 owner/repo 或 GitHub 仓库链接；登录后读取该仓库并返回访问状态和 permissions，省略时只检查身份与配额 |

### `github_repos:search`

【只读】分页搜索 GitHub 仓库、代码、议题或提交，返回 items、page、per_page、has_next、next_page；代码搜索等能力可能需要登录。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `query` | string | 是 | GitHub 搜索表达式，可包含 repo:、org:、language: 等限定符 |
| `kind` | string | 否 | 搜索类型：repositories、code、issues、commits；默认 repositories |
| `page` | number | 否 | 页码，默认1 |
| `per_page` | number | 否 | 每页1-100条，默认30 |
| `sort` | string | 否 | 排序字段，必须为对应搜索类型支持的值，如仓库 stars、代码 indexed、议题 updated、提交 author-date；省略使用 GitHub 默认排序 |
| `order` | string | 否 | 排序方向：asc 或 desc；省略使用 GitHub 默认值 |

### `github_repos:repositories`

【只读】分页列出仓库；已登录且省略 owner 时使用 /user/repos，显式指定 owner 时列出该用户的公开仓库；未登录必须提供 owner。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `owner` | string | 否 | 用户登录名；省略时列出已登录用户可访问的仓库，未配置令牌时必填 |
| `type` | string | 否 | 仓库类型；登录用户支持 all、owner、public、private、member，指定 owner 时支持 all、owner、member |
| `sort` | string | 否 | 排序字段：created、updated、pushed、full_name |
| `direction` | string | 否 | 排序方向：asc 或 desc |
| `page` | number | 否 | 页码，默认1 |
| `per_page` | number | 否 | 每页1-100条，默认30 |

### `github_repos:repository`

【只读】读取仓库详情，原样返回 GitHub 仓库数据，包括默认分支、可见性及可用的权限字段。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |

### `github_repos:create_repository`

【写入 GitHub】创建个人或组织仓库，需要令牌及创建权限；默认创建私有仓库并初始化 README。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `name` | string | 是 | 新仓库名称，不能包含 owner/ 前缀 |
| `description` | string | 否 | 仓库描述，允许空字符串 |
| `private` | boolean | 否 | 是否为私有仓库，默认 true |
| `org` | string | 否 | 可选组织登录名；提供时在该组织创建，否则在当前登录用户下创建 |
| `auto_init` | boolean | 否 | 是否初始化 README 并生成初始提交，默认 true |

### `github_repos:branches`

【只读】分页读取仓库分支列表，保留每个分支的提交 SHA 和保护状态。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `page` | number | 否 | 页码，默认1 |
| `per_page` | number | 否 | 每页1-100条，默认30 |

### `github_repos:create_branch`

【写入 GitHub】先读取起点分支的 Git 引用 SHA，再创建 refs/heads/branch；起点不存在或无权限会直接报错，不会在 404 后自动更换起点。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `branch` | string | 是 | 新分支名称，支持 feature/name 等合法 Git 分支名 |
| `from` | string | 否 | 起点分支名称；省略时优先使用工作台 default_branch，否则读取仓库 default_branch；不自动回退 main/master |

### `github_repos:tree`

【只读】读取 Git 目录树，默认递归；保留 truncated，返回被截断时会明确附带 warning，截断结果不能作为完整清单。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `ref` | string | 否 | 分支、标签、提交 SHA 或 tree SHA；省略优先工作台 default_branch，否则读取仓库默认分支；可用子目录 tree SHA 分段查询 |
| `recursive` | boolean | 否 | 是否递归读取，默认 true；false 时仅返回当前树的一层 |

### `github_repos:file`

【读取 GitHub；可写入本地】读取文件或目录；目录返回 items，文件最多 8 MiB，必要时按 SHA 读取 Git blob，提供 text 和 is_binary，含 NUL 或无效 UTF-8 的二进制内容不会作为文本解码。提供 destination 时按原始字节落盘并拒绝覆盖已有路径；不使用图片 OCR。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `path` | string | 是 | 仓库文件或目录相对路径；空字符串表示仓库根目录，保留空格、# 和中文 |
| `ref` | string | 否 | 可选分支、标签或提交 SHA；省略使用仓库默认分支 |
| `destination` | string | 否 | 可选的本地 VFS 输出文件路径；只支持文件，目标已存在时拒绝覆盖 |

### `github_repos:put_file`

【写入 GitHub】创建或更新单个文件，最多 8 MiB；content 与 local_path 必须二选一，支持空文本与原始二进制文件。显式传递实际目标分支，自动读取现有 blob SHA 防止并发覆盖，并按返回的 commit SHA 再次读取以核验 blob SHA。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `path` | string | 是 | 目标仓库文件相对路径，逐段编码以保留 #、中文和空格 |
| `content` | string | 否 | 可选 UTF-8 文本，允许空字符串文件；与 local_path 互斥 |
| `local_path` | string | 否 | 可选本地 VFS 文件路径，按原始字节读取；与 content 互斥，支持二进制文件 |
| `branch` | string | 否 | 目标分支；省略时读取仓库 default_branch，并在写请求中显式传递 |
| `message` | string | 是 | 非空 Git 提交说明 |
| `expected_sha` | string | 否 | 可选的预期当前文件 blob SHA；提供后必须与目标分支现有文件一致，文件不存在或 SHA 不一致均拒绝写入 |

### `github_repos:delete_file`

【删除 GitHub 文件】仅删除普通文件，expected_sha 必须与目标分支当前 SHA 严格一致；显式分支执行 Contents DELETE。写后须 Contents 404，并按返回 SHA 核对 Git commit 身份，再沿路径逐级读取非递归 tree；每层 SHA 相符、数组完整且未截断，仅完整父 tree 证明目标或祖先缺失才返回 deleted/verified。非 tree 祖先、目标仍在、权限或读取失败均报核验失败，须先核对已返回提交；不会强推或改写历史。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 是 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `path` | string | 是 | 仓库文件相对路径，逐段编码以保留 #、中文和空格 |
| `message` | string | 是 | 非空 Git 提交说明 |
| `expected_sha` | string | 是 | 必填的预期当前文件 blob SHA；不一致或文件不存在时拒绝删除 |
| `branch` | string | 否 | 目标分支；省略读取仓库实际 default_branch，读写均显式使用此分支 |

### `github_repos:patch_file`

【写入 GitHub】对最多 8 MiB 的严格 UTF-8 普通文本作一次 literal 唯一片段替换；含 NUL、无效 UTF-8、未匹配或重复（含重叠）均拒绝。保留 CRLF 和 $& 等原样文本；无变化返回 unchanged。复用 put_file 的 expected_sha 并发保护与提交后核验。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 是 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `path` | string | 是 | 仓库文件相对路径，保留 #、中文和空格 |
| `old_text` | string | 是 | 非空、全文件仅一次出现的原始片段，不去除空白，不支持正则或模糊匹配 |
| `new_text` | string | 是 | 原样插入的替换文本，允许空字符串删除片段；不解释 $& 等替换符 |
| `message` | string | 是 | 非空 Git 提交说明 |
| `expected_sha` | string | 是 | 必填的预期当前文件 blob SHA；读取与写入前均核对，变化即拒绝覆盖 |
| `branch` | string | 否 | 目标分支；省略读取仓库实际 default_branch，读取与 put_file 始终使用同一显式分支 |

### `github_repos:commits`

【只读】分页读取仓库提交记录，将 ref 映射到 GitHub 的 sha 查询参数，可按仓库路径筛选。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `ref` | string | 否 | 起始分支、标签或提交 SHA；省略使用仓库默认分支 |
| `path` | string | 否 | 可选仓库相对路径，仅返回影响该文件或目录的提交 |
| `page` | number | 否 | 页码，默认1 |
| `per_page` | number | 否 | 每页1-100条，默认30 |

### `github_repos:compare`

【只读】比较 base 与 head，原样返回 GitHub 比较结果，包括状态、领先/落后数量、提交与文件差异；条目数量受 GitHub Compare API 限制。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `base` | string | 是 | 基准分支、标签或提交 SHA；跨 fork 可使用 owner:branch |
| `head` | string | 是 | 目标分支、标签或提交 SHA；跨 fork 可使用 owner:branch |

## 目录上传（github_uploads，2 项）

### `github_uploads:upload_preview`

读取本地目录与目标分支，生成15分钟有效的上传预览。遵守默认排除、嵌套.gitignore和include/exclude，二进制安全、跳过未变化文件。预览不写GitHub。快照匹配文件和.gitignore，提交不全量重扫额外新增文件。镜像只允许非空子目录且保留被忽略及本地符号链接路径/子树。空仓库多文件或可执行文件需先初始化 README。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `local_dir` | string | 是 | 本地VFS目录，可用当前工作区相对路径 |
| `remote_dir` | string | 否 | 仓库目标目录，默认根目录 |
| `branch` | string | 否 | 默认设置分支或仓库默认分支，必须已存在 |
| `include` | string | 否 | 逗号或换行分隔的glob，只上传匹配文件 |
| `exclude` | string | 否 | 额外排除glob |
| `mirror` | boolean | 否 | 镜像目标子目录，默认false；预览会列出删除项 |
| `max_files` | number | 否 | 最多文件数，默认500，上限2000 |
| `max_file_bytes` | number | 否 | 单文件字节上限，默认8MiB，上限32MiB |
| `max_total_bytes` | number | 否 | 合计字节上限，默认32MiB，上限64MiB |

### `github_uploads:upload_commit`

执行已审阅上传计划，先复核所有匹配本地文件、.gitignore和远端HEAD，再通过Git Data API在保留原树基础上合并为一次提交并以force=false更新分支。提交后读回分支引用确认新提交，冲突报错。message必须。计划运行中拒绝重复，完成后重试返回同一结果。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `plan_id` | string | 是 | upload_preview返回的plan_id |
| `message` | string | 是 | 提交信息，说明修改目的 |

## Issue 与 PR（github_collab，13 项）

### `github_collab:issues`

【只读】分页读取仓库议题；校验 state、sort、direction 和 labels。GitHub 响应中的拉取请求条目会过滤。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `state` | string | 否 | 状态：open、closed 或 all |
| `sort` | string | 否 | 排序：created、updated 或 comments |
| `direction` | string | 否 | 方向：asc 或 desc |
| `labels` | array | 否 | 可选标签字符串数组，也可传 JSON 数组字符串 |
| `page` | number | 否 | 页码，默认1 |
| `per_page` | number | 否 | 每页1-100条，默认30 |

### `github_collab:issue`

【只读】读取单个议题；issue_number 必填，不会缺失时默认为1。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `issue_number` | number | 是 | 议题编号，必须为正整数 |

### `github_collab:create_issue`

【写入 GitHub】创建议题，成功后 GET 核验；写请求不会自动重试。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `title` | string | 是 | 非空议题标题 |
| `body` | string | 否 | 议题正文；允许空字符串或 null |
| `labels` | array | 否 | 标签字符串数组或 JSON 数组字符串 |
| `assignees` | array | 否 | 用户登录名数组或 JSON 数组字符串 |
| `milestone` | number | 否 | 可选正整数里程碑编号 |

### `github_collab:update_issue`

【写入 GitHub】更新议题；至少传一个字段。body 和 milestone 可传 null 清除，空字符串及空数组会保留；成功后 GET 核验且不重试。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `issue_number` | number | 是 | 议题编号，必须为正整数 |
| `title` | string | 否 | 非空标题 |
| `body` | string | 否 | 正文；支持空字符串或 null |
| `state` | string | 否 | open 或 closed |
| `state_reason` | string | 否 | completed、not_planned、reopened 或 null |
| `labels` | array | 否 | 标签字符串数组；空数组清空标签 |
| `assignees` | array | 否 | 用户登录名数组；空数组清空指派 |
| `milestone` | number | 否 | 里程碑正整数或 null |

### `github_collab:comments`

【只读】分页读取议题或拉取请求的讨论评论。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `issue_number` | number | 是 | 议题或拉取请求编号，必须为正整数 |
| `page` | number | 否 | 页码，默认1 |
| `per_page` | number | 否 | 每页1-100条，默认30 |

### `github_collab:add_comment`

【写入 GitHub】向议题或拉取请求添加通用讨论评论；成功后按评论 ID GET 核验，不重试。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `issue_number` | number | 是 | 议题或拉取请求编号，必须为正整数 |
| `body` | string | 是 | 非空评论正文 |

### `github_collab:pulls`

【只读】分页读取拉取请求。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `state` | string | 否 | 状态：open、closed 或 all |
| `head` | string | 否 | 可选 owner:branch 筛选 |
| `base` | string | 否 | 可选目标分支筛选 |
| `sort` | string | 否 | created、updated、popularity 或 long-running |
| `direction` | string | 否 | asc 或 desc |
| `page` | number | 否 | 页码，默认1 |
| `per_page` | number | 否 | 每页1-100条，默认30 |

### `github_collab:pull`

【只读】读取单个拉取请求；pull_number 必填，不会缺失时默认为1。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `pull_number` | number | 是 | 拉取请求编号，必须为正整数 |

### `github_collab:create_pull`

【写入 GitHub】创建拉取请求，支持保留 draft=false；成功后 GET 核验，不重试。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `title` | string | 是 | 非空标题 |
| `head` | string | 是 | 来源分支或 owner:branch |
| `base` | string | 是 | 目标分支 |
| `body` | string | 否 | 正文；允许空字符串或 null |
| `draft` | boolean | 否 | 是否草稿，显式 false 会保留 |
| `maintainer_can_modify` | boolean | 否 | 是否允许维护者修改，显式 false 会保留 |

### `github_collab:update_pull`

【写入 GitHub】更新拉取请求；至少传一个字段。body 可传 null，布尔 false 会保留；成功后 GET 核验，不重试。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `pull_number` | number | 是 | 拉取请求编号，必须为正整数 |
| `title` | string | 否 | 非空标题 |
| `body` | string | 否 | 正文；支持空字符串或 null |
| `state` | string | 否 | open 或 closed |
| `base` | string | 否 | 目标分支 |
| `maintainer_can_modify` | boolean | 否 | 显式 false 会保留 |

### `github_collab:reviews`

【只读】分页读取拉取请求审查，使用 /pulls/{number}/reviews。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `pull_number` | number | 是 | 拉取请求编号，必须为正整数 |
| `page` | number | 否 | 页码，默认1 |
| `per_page` | number | 否 | 每页1-100条，默认30 |

### `github_collab:review_pull`

【写入 GitHub】提交拉取请求审查及可选行内评论；成功后按审查 ID GET 核验，不重试。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `pull_number` | number | 是 | 拉取请求编号，必须为正整数 |
| `event` | string | 否 | APPROVE、REQUEST_CHANGES 或 COMMENT |
| `body` | string | 否 | 审查正文；允许空字符串或 null |
| `commit_id` | string | 否 | 可选审查提交 SHA |
| `comments` | array | 否 | 行内评论对象数组或 JSON 数组字符串；对象需含 path、body 和 position 或 line |

### `github_collab:merge_pull`

【写入 GitHub】按 expected_head_sha 条件合并；先 GET 比对 head SHA，PUT merge 携带 sha，再 GET 核验 merged；不重试。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `pull_number` | number | 是 | 拉取请求编号，必须为正整数 |
| `expected_head_sha` | string | 是 | 必填当前 head 提交 SHA，用于防止合并已变化的分支 |
| `merge_method` | string | 否 | merge、squash 或 rebase |
| `commit_title` | string | 否 | 可选合并提交标题 |
| `commit_message` | string | 否 | 可选合并提交正文 |

## 发布与 Actions（github_delivery，12 项）

### `github_delivery:releases`

【只读】分页读取仓库 Release 列表，返回 items 与 has_next 等分页信息。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `page` | number | 否 | 页码，默认1 |
| `per_page` | number | 否 | 每页1-100条，默认30 |

### `github_delivery:release`

【只读】读取指定 Release 详情。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `release_id` | number | 是 | Release 正安全整数编号 |

### `github_delivery:create_release`

【写入 GitHub】创建 Release 后读回；核验编号及可回显元数据。target_commitish 不作严格读回比较。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `tag_name` | string | 是 | 关联的 Git 标签名 |
| `target_commitish` | string | 否 | 可选目标分支或提交；省略时由 GitHub 使用默认分支，提交后不严格核验回显值 |
| `name` | string | 否 | Release 标题 |
| `body` | string | 否 | Release 说明 |
| `draft` | boolean | 否 | 是否创建为草稿 |
| `prerelease` | boolean | 否 | 是否标记为预发布 |

### `github_delivery:update_release`

【写入 GitHub】更新指定 Release；至少提供一个字段，读回核验编号及可回显元数据，target_commitish 不作严格比较。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `release_id` | number | 是 | Release 正安全整数编号 |
| `tag_name` | string | 否 | 关联的 Git 标签名 |
| `target_commitish` | string | 否 | 目标分支或提交；提交后不严格核验回显值 |
| `name` | string | 否 | Release 标题；可传空字符串清除 |
| `body` | string | 否 | Release 说明；可传空字符串清除 |
| `draft` | boolean | 否 | 是否为草稿 |
| `prerelease` | boolean | 否 | 是否为预发布 |

### `github_delivery:release_assets`

【只读】分页读取指定 Release 的附件列表。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `release_id` | number | 是 | Release 数字编号 |
| `page` | number | 否 | 页码，默认1 |
| `per_page` | number | 否 | 每页1-100条，默认30 |

### `github_delivery:upload_asset`

【写入 GitHub】复用客户端二进制上传并核验附件元数据。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `release_id` | number | 是 | 目标 Release 数字编号 |
| `local_path` | string | 是 | 本地 VFS 附件路径 |
| `name` | string | 否 | 可选的 GitHub 附件文件名 |
| `content_type` | string | 否 | 可选 MIME 类型，默认 application/octet-stream |

### `github_delivery:download_asset`

【只读远端；写入本地】复用客户端二进制下载并校验大小，拒绝覆盖已有目标。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `asset_id` | number | 是 | Release 附件数字编号 |
| `destination` | string | 是 | 本地新文件路径 |

### `github_delivery:workflows`

【只读】分页读取仓库工作流；state 在当前页本地过滤，has_next 仍表示原始分页状态。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `state` | string | 否 | 可选工作流状态；仅过滤当前页，不会跨页汇总：active、disabled_all、disabled_inactivity、disabled_manually |
| `page` | number | 否 | 页码，默认1 |
| `per_page` | number | 否 | 每页1-100条，默认30 |

### `github_delivery:runs`

【只读】分页读取工作流运行，响应使用 workflow_runs 字段；workflow_id 支持正整数或工作流文件名/路径。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `workflow_id` | string | 否 | 可选的正整数工作流编号或工作流文件名/路径；路径会编码 |
| `actor` | string | 否 | 按触发用户名筛选 |
| `branch` | string | 否 | 按分支筛选 |
| `event` | string | 否 | 按触发事件筛选 |
| `status` | string | 否 | 运行状态或结论：queued、in_progress、completed、requested、waiting、pending、success、failure、cancelled 等 |
| `created` | string | 否 | GitHub created 时间筛选表达式 |
| `head_sha` | string | 否 | 按 head commit SHA 筛选 |
| `exclude_pull_requests` | boolean | 否 | 是否排除由 pull_request 事件触发的运行 |
| `page` | number | 否 | 页码，默认1 |
| `per_page` | number | 否 | 每页1-100条，默认30 |

### `github_delivery:jobs`

【只读】分页读取指定运行的 jobs 字段；可按 latest 或 all 筛选，默认 latest。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `run_id` | number | 是 | 工作流运行数字编号 |
| `filter` | string | 否 | 筛选 latest 或 all，默认 latest |
| `page` | number | 否 | 页码，默认1 |
| `per_page` | number | 否 | 每页1-100条，默认30 |

### `github_delivery:dispatch_workflow`

【写入 GitHub】提交 workflow_dispatch 请求；ref 必填，inputs 为 JSON 对象。workflow_id 支持正整数或工作流文件名/路径。返回 accepted，不代表运行已启动。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `workflow_id` | string | 是 | 正整数工作流编号或工作流文件名/路径 |
| `ref` | string | 是 | 要运行的分支、标签或提交引用 |
| `inputs` | object | 否 | 可选的 JSON 对象；也可传 JSON 对象字符串 |

### `github_delivery:run_action`

【写入 GitHub】请求 rerun、rerun_failed 或 cancel；只报告 accepted 与 HTTP 状态，不伪报最终运行结果。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repo` | string | 否 | owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库 |
| `run_id` | number | 是 | 工作流运行数字编号 |
| `action` | string | 是 | 操作枚举：rerun、rerun_failed、cancel |

## 使用与排障（github_guide，1 项）

### `github_guide:guide`

GitHub工作台使用、认证、上传与故障处理指引；也可读取随包保留来源的两份参考Skill原文。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `topic` | string | 否 | start/auth/upload/errors/sources/reference_onboard/reference_operate，默认start |

