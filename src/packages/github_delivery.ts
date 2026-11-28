/* METADATA
{
  "name": "github_delivery",
  "api_version": "2.0.0",
  "display_name": {
    "zh": "发布与 Actions",
    "en": "发布与 Actions"
  },
  "description": "Release、附件与工作流",
  "category": "Development",
  "tools": [
    {
      "name": "releases",
      "description": "【只读】分页读取仓库 Release 列表，返回 items 与 has_next 等分页信息。",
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
      "name": "release",
      "description": "【只读】读取指定 Release 详情。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "release_id",
          "type": "number",
          "description": "Release 正安全整数编号",
          "required": true
        }
      ]
    },
    {
      "name": "create_release",
      "description": "【写入 GitHub】创建 Release 后读回；核验编号及可回显元数据。target_commitish 不作严格读回比较。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "tag_name",
          "type": "string",
          "description": "关联的 Git 标签名",
          "required": true
        },
        {
          "name": "target_commitish",
          "type": "string",
          "description": "可选目标分支或提交；省略时由 GitHub 使用默认分支，提交后不严格核验回显值",
          "required": false
        },
        {
          "name": "name",
          "type": "string",
          "description": "Release 标题",
          "required": false
        },
        {
          "name": "body",
          "type": "string",
          "description": "Release 说明",
          "required": false
        },
        {
          "name": "draft",
          "type": "boolean",
          "description": "是否创建为草稿",
          "required": false
        },
        {
          "name": "prerelease",
          "type": "boolean",
          "description": "是否标记为预发布",
          "required": false
        }
      ]
    },
    {
      "name": "update_release",
      "description": "【写入 GitHub】更新指定 Release；至少提供一个字段，读回核验编号及可回显元数据，target_commitish 不作严格比较。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "release_id",
          "type": "number",
          "description": "Release 正安全整数编号",
          "required": true
        },
        {
          "name": "tag_name",
          "type": "string",
          "description": "关联的 Git 标签名",
          "required": false
        },
        {
          "name": "target_commitish",
          "type": "string",
          "description": "目标分支或提交；提交后不严格核验回显值",
          "required": false
        },
        {
          "name": "name",
          "type": "string",
          "description": "Release 标题；可传空字符串清除",
          "required": false
        },
        {
          "name": "body",
          "type": "string",
          "description": "Release 说明；可传空字符串清除",
          "required": false
        },
        {
          "name": "draft",
          "type": "boolean",
          "description": "是否为草稿",
          "required": false
        },
        {
          "name": "prerelease",
          "type": "boolean",
          "description": "是否为预发布",
          "required": false
        }
      ]
    },
    {
      "name": "release_assets",
      "description": "【只读】分页读取指定 Release 的附件列表。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "release_id",
          "type": "number",
          "description": "Release 数字编号",
          "required": true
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
      "name": "upload_asset",
      "description": "【写入 GitHub】复用客户端二进制上传并核验附件元数据。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "release_id",
          "type": "number",
          "description": "目标 Release 数字编号",
          "required": true
        },
        {
          "name": "local_path",
          "type": "string",
          "description": "本地 VFS 附件路径",
          "required": true
        },
        {
          "name": "name",
          "type": "string",
          "description": "可选的 GitHub 附件文件名",
          "required": false
        },
        {
          "name": "content_type",
          "type": "string",
          "description": "可选 MIME 类型，默认 application/octet-stream",
          "required": false
        }
      ]
    },
    {
      "name": "download_asset",
      "description": "【只读远端；写入本地】复用客户端二进制下载并校验大小，拒绝覆盖已有目标。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "asset_id",
          "type": "number",
          "description": "Release 附件数字编号",
          "required": true
        },
        {
          "name": "destination",
          "type": "string",
          "description": "本地新文件路径",
          "required": true
        }
      ]
    },
    {
      "name": "workflows",
      "description": "【只读】分页读取仓库工作流；state 在当前页本地过滤，has_next 仍表示原始分页状态。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "state",
          "type": "string",
          "description": "可选工作流状态；仅过滤当前页，不会跨页汇总：active、disabled_all、disabled_inactivity、disabled_manually",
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
      "name": "runs",
      "description": "【只读】分页读取工作流运行，响应使用 workflow_runs 字段；workflow_id 支持正整数或工作流文件名/路径。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "workflow_id",
          "type": "string",
          "description": "可选的正整数工作流编号或工作流文件名/路径；路径会编码",
          "required": false
        },
        {
          "name": "actor",
          "type": "string",
          "description": "按触发用户名筛选",
          "required": false
        },
        {
          "name": "branch",
          "type": "string",
          "description": "按分支筛选",
          "required": false
        },
        {
          "name": "event",
          "type": "string",
          "description": "按触发事件筛选",
          "required": false
        },
        {
          "name": "status",
          "type": "string",
          "description": "运行状态或结论：queued、in_progress、completed、requested、waiting、pending、success、failure、cancelled 等",
          "required": false
        },
        {
          "name": "created",
          "type": "string",
          "description": "GitHub created 时间筛选表达式",
          "required": false
        },
        {
          "name": "head_sha",
          "type": "string",
          "description": "按 head commit SHA 筛选",
          "required": false
        },
        {
          "name": "exclude_pull_requests",
          "type": "boolean",
          "description": "是否排除由 pull_request 事件触发的运行",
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
      "name": "jobs",
      "description": "【只读】分页读取指定运行的 jobs 字段；可按 latest 或 all 筛选，默认 latest。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "run_id",
          "type": "number",
          "description": "工作流运行数字编号",
          "required": true
        },
        {
          "name": "filter",
          "type": "string",
          "description": "筛选 latest 或 all，默认 latest",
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
      "name": "dispatch_workflow",
      "description": "【写入 GitHub】提交 workflow_dispatch 请求；ref 必填，inputs 为 JSON 对象。workflow_id 支持正整数或工作流文件名/路径。返回 accepted，不代表运行已启动。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "workflow_id",
          "type": "string",
          "description": "正整数工作流编号或工作流文件名/路径",
          "required": true
        },
        {
          "name": "ref",
          "type": "string",
          "description": "要运行的分支、标签或提交引用",
          "required": true
        },
        {
          "name": "inputs",
          "type": "object",
          "description": "可选的 JSON 对象；也可传 JSON 对象字符串",
          "required": false
        }
      ]
    },
    {
      "name": "run_action",
      "description": "【写入 GitHub】请求 rerun、rerun_failed 或 cancel；只报告 accepted 与 HTTP 状态，不伪报最终运行结果。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "run_id",
          "type": "number",
          "description": "工作流运行数字编号",
          "required": true
        },
        {
          "name": "action",
          "type": "string",
          "description": "操作枚举：rerun、rerun_failed、cancel",
          "required": true
        }
      ]
    }
  ]
}
*/
import { Params } from "../shared";
export async function releases(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "releases", params}); }
export async function release(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "release", params}); }
export async function create_release(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "create_release", params}); }
export async function update_release(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "update_release", params}); }
export async function release_assets(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "release_assets", params}); }
export async function upload_asset(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "upload_asset", params}); }
export async function download_asset(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "download_asset", params}); }
export async function workflows(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "workflows", params}); }
export async function runs(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "runs", params}); }
export async function jobs(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "jobs", params}); }
export async function dispatch_workflow(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "dispatch_workflow", params}); }
export async function run_action(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "run_action", params}); }
