/* METADATA
{
  "name": "github_repos",
  "api_version": "2.0.0",
  "display_name": {
    "zh": "仓库与文件",
    "en": "仓库与文件"
  },
  "description": "账号、搜索、仓库、文件、分支与提交",
  "category": "Development",
  "tools": [
    {
      "name": "status",
      "description": "【只读】检查 GitHub 登录状态与配额；无令牌时仅获取公开 rate_limit，有令牌时读取 /user 验证身份。只在响应头提供时返回 scopes；可检查指定仓库访问及 permissions。不会返回令牌或令牌长度。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "可选的 owner/repo 或 GitHub 仓库链接；登录后读取该仓库并返回访问状态和 permissions，省略时只检查身份与配额",
          "required": false
        }
      ]
    },
    {
      "name": "search",
      "description": "【只读】分页搜索 GitHub 仓库、代码、议题或提交，返回 items、page、per_page、has_next、next_page；代码搜索等能力可能需要登录。",
      "parameters": [
        {
          "name": "query",
          "type": "string",
          "description": "GitHub 搜索表达式，可包含 repo:、org:、language: 等限定符",
          "required": true
        },
        {
          "name": "kind",
          "type": "string",
          "description": "搜索类型：repositories、code、issues、commits；默认 repositories",
          "required": false
        },
        {
          "name": "page",
          "type": "number",
          "description": "页码，默认1",
          "required": false
        },
        {
          "name": "per_page",
          "type": "number",
          "description": "每页1-100条，默认30",
          "required": false
        },
        {
          "name": "sort",
          "type": "string",
          "description": "排序字段，必须为对应搜索类型支持的值，如仓库 stars、代码 indexed、议题 updated、提交 author-date；省略使用 GitHub 默认排序",
          "required": false
        },
        {
          "name": "order",
          "type": "string",
          "description": "排序方向：asc 或 desc；省略使用 GitHub 默认值",
          "required": false
        }
      ]
    },
    {
      "name": "repositories",
      "description": "【只读】分页列出仓库；已登录且省略 owner 时使用 /user/repos，显式指定 owner 时列出该用户的公开仓库；未登录必须提供 owner。",
      "parameters": [
        {
          "name": "owner",
          "type": "string",
          "description": "用户登录名；省略时列出已登录用户可访问的仓库，未配置令牌时必填",
          "required": false
        },
        {
          "name": "type",
          "type": "string",
          "description": "仓库类型；登录用户支持 all、owner、public、private、member，指定 owner 时支持 all、owner、member",
          "required": false
        },
        {
          "name": "sort",
          "type": "string",
          "description": "排序字段：created、updated、pushed、full_name",
          "required": false
        },
        {
          "name": "direction",
          "type": "string",
          "description": "排序方向：asc 或 desc",
          "required": false
        },
        {
          "name": "page",
          "type": "number",
          "description": "页码，默认1",
          "required": false
        },
        {
          "name": "per_page",
          "type": "number",
          "description": "每页1-100条，默认30",
          "required": false
        }
      ]
    },
    {
      "name": "repository",
      "description": "【只读】读取仓库详情，原样返回 GitHub 仓库数据，包括默认分支、可见性及可用的权限字段。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        }
      ]
    },
    {
      "name": "create_repository",
      "description": "【写入 GitHub】创建个人或组织仓库，需要令牌及创建权限；默认创建私有仓库并初始化 README。",
      "parameters": [
        {
          "name": "name",
          "type": "string",
          "description": "新仓库名称，不能包含 owner/ 前缀",
          "required": true
        },
        {
          "name": "description",
          "type": "string",
          "description": "仓库描述，允许空字符串",
          "required": false
        },
        {
          "name": "private",
          "type": "boolean",
          "description": "是否为私有仓库，默认 true",
          "required": false
        },
        {
          "name": "org",
          "type": "string",
          "description": "可选组织登录名；提供时在该组织创建，否则在当前登录用户下创建",
          "required": false
        },
        {
          "name": "auto_init",
          "type": "boolean",
          "description": "是否初始化 README 并生成初始提交，默认 true",
          "required": false
        }
      ]
    },
    {
      "name": "branches",
      "description": "【只读】分页读取仓库分支列表，保留每个分支的提交 SHA 和保护状态。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "page",
          "type": "number",
          "description": "页码，默认1",
          "required": false
        },
        {
          "name": "per_page",
          "type": "number",
          "description": "每页1-100条，默认30",
          "required": false
        }
      ]
    },
    {
      "name": "create_branch",
      "description": "【写入 GitHub】先读取起点分支的 Git 引用 SHA，再创建 refs/heads/branch；起点不存在或无权限会直接报错，不会在 404 后自动更换起点。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "branch",
          "type": "string",
          "description": "新分支名称，支持 feature/name 等合法 Git 分支名",
          "required": true
        },
        {
          "name": "from",
          "type": "string",
          "description": "起点分支名称；省略时优先使用工作台 default_branch，否则读取仓库 default_branch；不自动回退 main/master",
          "required": false
        }
      ]
    },
    {
      "name": "tree",
      "description": "【只读】读取 Git 目录树，默认递归；保留 truncated，返回被截断时会明确附带 warning，截断结果不能作为完整清单。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "ref",
          "type": "string",
          "description": "分支、标签、提交 SHA 或 tree SHA；省略优先工作台 default_branch，否则读取仓库默认分支；可用子目录 tree SHA 分段查询",
          "required": false
        },
        {
          "name": "recursive",
          "type": "boolean",
          "description": "是否递归读取，默认 true；false 时仅返回当前树的一层",
          "required": false
        }
      ]
    },
    {
      "name": "file",
      "description": "【读取 GitHub；可写入本地】读取文件或目录；目录返回 items，文件最多 8 MiB，必要时按 SHA 读取 Git blob，提供 text 和 is_binary，含 NUL 或无效 UTF-8 的二进制内容不会作为文本解码。提供 destination 时按原始字节落盘并拒绝覆盖已有路径；不使用图片 OCR。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "path",
          "type": "string",
          "description": "仓库文件或目录相对路径；空字符串表示仓库根目录，保留空格、# 和中文",
          "required": true
        },
        {
          "name": "ref",
          "type": "string",
          "description": "可选分支、标签或提交 SHA；省略使用仓库默认分支",
          "required": false
        },
        {
          "name": "destination",
          "type": "string",
          "description": "可选的本地 VFS 输出文件路径；只支持文件，目标已存在时拒绝覆盖",
          "required": false
        }
      ]
    },
    {
      "name": "put_file",
      "description": "【写入 GitHub】创建或更新单个文件，最多 8 MiB；content 与 local_path 必须二选一，支持空文本与原始二进制文件。显式传递实际目标分支，自动读取现有 blob SHA 防止并发覆盖，并按返回的 commit SHA 再次读取以核验 blob SHA。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "path",
          "type": "string",
          "description": "目标仓库文件相对路径，逐段编码以保留 #、中文和空格",
          "required": true
        },
        {
          "name": "content",
          "type": "string",
          "description": "可选 UTF-8 文本，允许空字符串文件；与 local_path 互斥",
          "required": false
        },
        {
          "name": "local_path",
          "type": "string",
          "description": "可选本地 VFS 文件路径，按原始字节读取；与 content 互斥，支持二进制文件",
          "required": false
        },
        {
          "name": "branch",
          "type": "string",
          "description": "目标分支；省略时读取仓库 default_branch，并在写请求中显式传递",
          "required": false
        },
        {
          "name": "message",
          "type": "string",
          "description": "非空 Git 提交说明",
          "required": true
        },
        {
          "name": "expected_sha",
          "type": "string",
          "description": "可选的预期当前文件 blob SHA；提供后必须与目标分支现有文件一致，文件不存在或 SHA 不一致均拒绝写入",
          "required": false
        }
      ]
    },
    {
      "name": "delete_file",
      "description": "【删除 GitHub 文件】仅删除普通文件，expected_sha 必须与目标分支当前 SHA 严格一致；显式分支执行 Contents DELETE。写后须 Contents 404，并按返回 SHA 核对 Git commit 身份，再沿路径逐级读取非递归 tree；每层 SHA 相符、数组完整且未截断，仅完整父 tree 证明目标或祖先缺失才返回 deleted/verified。非 tree 祖先、目标仍在、权限或读取失败均报核验失败，须先核对已返回提交；不会强推或改写历史。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": true
        },
        {
          "name": "path",
          "type": "string",
          "description": "仓库文件相对路径，逐段编码以保留 #、中文和空格",
          "required": true
        },
        {
          "name": "message",
          "type": "string",
          "description": "非空 Git 提交说明",
          "required": true
        },
        {
          "name": "expected_sha",
          "type": "string",
          "description": "必填的预期当前文件 blob SHA；不一致或文件不存在时拒绝删除",
          "required": true
        },
        {
          "name": "branch",
          "type": "string",
          "description": "目标分支；省略读取仓库实际 default_branch，读写均显式使用此分支",
          "required": false
        }
      ]
    },
    {
      "name": "patch_file",
      "description": "【写入 GitHub】对最多 8 MiB 的严格 UTF-8 普通文本作一次 literal 唯一片段替换；含 NUL、无效 UTF-8、未匹配或重复（含重叠）均拒绝。保留 CRLF 和 $& 等原样文本；无变化返回 unchanged。复用 put_file 的 expected_sha 并发保护与提交后核验。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": true
        },
        {
          "name": "path",
          "type": "string",
          "description": "仓库文件相对路径，保留 #、中文和空格",
          "required": true
        },
        {
          "name": "old_text",
          "type": "string",
          "description": "非空、全文件仅一次出现的原始片段，不去除空白，不支持正则或模糊匹配",
          "required": true
        },
        {
          "name": "new_text",
          "type": "string",
          "description": "原样插入的替换文本，允许空字符串删除片段；不解释 $& 等替换符",
          "required": true
        },
        {
          "name": "message",
          "type": "string",
          "description": "非空 Git 提交说明",
          "required": true
        },
        {
          "name": "expected_sha",
          "type": "string",
          "description": "必填的预期当前文件 blob SHA；读取与写入前均核对，变化即拒绝覆盖",
          "required": true
        },
        {
          "name": "branch",
          "type": "string",
          "description": "目标分支；省略读取仓库实际 default_branch，读取与 put_file 始终使用同一显式分支",
          "required": false
        }
      ]
    },
    {
      "name": "commits",
      "description": "【只读】分页读取仓库提交记录，将 ref 映射到 GitHub 的 sha 查询参数，可按仓库路径筛选。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "ref",
          "type": "string",
          "description": "起始分支、标签或提交 SHA；省略使用仓库默认分支",
          "required": false
        },
        {
          "name": "path",
          "type": "string",
          "description": "可选仓库相对路径，仅返回影响该文件或目录的提交",
          "required": false
        },
        {
          "name": "page",
          "type": "number",
          "description": "页码，默认1",
          "required": false
        },
        {
          "name": "per_page",
          "type": "number",
          "description": "每页1-100条，默认30",
          "required": false
        }
      ]
    },
    {
      "name": "compare",
      "description": "【只读】比较 base 与 head，原样返回 GitHub 比较结果，包括状态、领先/落后数量、提交与文件差异；条目数量受 GitHub Compare API 限制。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "base",
          "type": "string",
          "description": "基准分支、标签或提交 SHA；跨 fork 可使用 owner:branch",
          "required": true
        },
        {
          "name": "head",
          "type": "string",
          "description": "目标分支、标签或提交 SHA；跨 fork 可使用 owner:branch",
          "required": true
        }
      ]
    }
  ]
}
*/
import { Params } from "../shared";
export async function status(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "status", params}); }
export async function search(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "search", params}); }
export async function repositories(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "repositories", params}); }
export async function repository(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "repository", params}); }
export async function create_repository(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "create_repository", params}); }
export async function branches(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "branches", params}); }
export async function create_branch(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "create_branch", params}); }
export async function tree(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "tree", params}); }
export async function file(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "file", params}); }
export async function put_file(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "put_file", params}); }
export async function delete_file(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "delete_file", params}); }
export async function patch_file(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "patch_file", params}); }
export async function commits(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "commits", params}); }
export async function compare(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "compare", params}); }
