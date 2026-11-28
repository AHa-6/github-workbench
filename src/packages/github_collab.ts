/* METADATA
{
  "name": "github_collab",
  "api_version": "2.0.0",
  "display_name": {
    "zh": "Issue 与 PR",
    "en": "Issue 与 PR"
  },
  "description": "Issue、PR、评论、审查与合并",
  "category": "Development",
  "tools": [
    {
      "name": "issues",
      "description": "【只读】分页读取仓库议题；校验 state、sort、direction 和 labels。GitHub 响应中的拉取请求条目会过滤。",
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
          "description": "状态：open、closed 或 all",
          "required": false
        },
        {
          "name": "sort",
          "type": "string",
          "description": "排序：created、updated 或 comments",
          "required": false
        },
        {
          "name": "direction",
          "type": "string",
          "description": "方向：asc 或 desc",
          "required": false
        },
        {
          "name": "labels",
          "type": "array",
          "description": "可选标签字符串数组，也可传 JSON 数组字符串",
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
      "name": "issue",
      "description": "【只读】读取单个议题；issue_number 必填，不会缺失时默认为1。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "issue_number",
          "type": "number",
          "description": "议题编号，必须为正整数",
          "required": true
        }
      ]
    },
    {
      "name": "create_issue",
      "description": "【写入 GitHub】创建议题，成功后 GET 核验；写请求不会自动重试。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "title",
          "type": "string",
          "description": "非空议题标题",
          "required": true
        },
        {
          "name": "body",
          "type": "string",
          "description": "议题正文；允许空字符串或 null",
          "required": false
        },
        {
          "name": "labels",
          "type": "array",
          "description": "标签字符串数组或 JSON 数组字符串",
          "required": false
        },
        {
          "name": "assignees",
          "type": "array",
          "description": "用户登录名数组或 JSON 数组字符串",
          "required": false
        },
        {
          "name": "milestone",
          "type": "number",
          "description": "可选正整数里程碑编号",
          "required": false
        }
      ]
    },
    {
      "name": "update_issue",
      "description": "【写入 GitHub】更新议题；至少传一个字段。body 和 milestone 可传 null 清除，空字符串及空数组会保留；成功后 GET 核验且不重试。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "issue_number",
          "type": "number",
          "description": "议题编号，必须为正整数",
          "required": true
        },
        {
          "name": "title",
          "type": "string",
          "description": "非空标题",
          "required": false
        },
        {
          "name": "body",
          "type": "string",
          "description": "正文；支持空字符串或 null",
          "required": false
        },
        {
          "name": "state",
          "type": "string",
          "description": "open 或 closed",
          "required": false
        },
        {
          "name": "state_reason",
          "type": "string",
          "description": "completed、not_planned、reopened 或 null",
          "required": false
        },
        {
          "name": "labels",
          "type": "array",
          "description": "标签字符串数组；空数组清空标签",
          "required": false
        },
        {
          "name": "assignees",
          "type": "array",
          "description": "用户登录名数组；空数组清空指派",
          "required": false
        },
        {
          "name": "milestone",
          "type": "number",
          "description": "里程碑正整数或 null",
          "required": false
        }
      ]
    },
    {
      "name": "comments",
      "description": "【只读】分页读取议题或拉取请求的讨论评论。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "issue_number",
          "type": "number",
          "description": "议题或拉取请求编号，必须为正整数",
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
      "name": "add_comment",
      "description": "【写入 GitHub】向议题或拉取请求添加通用讨论评论；成功后按评论 ID GET 核验，不重试。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "issue_number",
          "type": "number",
          "description": "议题或拉取请求编号，必须为正整数",
          "required": true
        },
        {
          "name": "body",
          "type": "string",
          "description": "非空评论正文",
          "required": true
        }
      ]
    },
    {
      "name": "pulls",
      "description": "【只读】分页读取拉取请求。",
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
          "description": "状态：open、closed 或 all",
          "required": false
        },
        {
          "name": "head",
          "type": "string",
          "description": "可选 owner:branch 筛选",
          "required": false
        },
        {
          "name": "base",
          "type": "string",
          "description": "可选目标分支筛选",
          "required": false
        },
        {
          "name": "sort",
          "type": "string",
          "description": "created、updated、popularity 或 long-running",
          "required": false
        },
        {
          "name": "direction",
          "type": "string",
          "description": "asc 或 desc",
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
      "name": "pull",
      "description": "【只读】读取单个拉取请求；pull_number 必填，不会缺失时默认为1。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "pull_number",
          "type": "number",
          "description": "拉取请求编号，必须为正整数",
          "required": true
        }
      ]
    },
    {
      "name": "create_pull",
      "description": "【写入 GitHub】创建拉取请求，支持保留 draft=false；成功后 GET 核验，不重试。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "title",
          "type": "string",
          "description": "非空标题",
          "required": true
        },
        {
          "name": "head",
          "type": "string",
          "description": "来源分支或 owner:branch",
          "required": true
        },
        {
          "name": "base",
          "type": "string",
          "description": "目标分支",
          "required": true
        },
        {
          "name": "body",
          "type": "string",
          "description": "正文；允许空字符串或 null",
          "required": false
        },
        {
          "name": "draft",
          "type": "boolean",
          "description": "是否草稿，显式 false 会保留",
          "required": false
        },
        {
          "name": "maintainer_can_modify",
          "type": "boolean",
          "description": "是否允许维护者修改，显式 false 会保留",
          "required": false
        }
      ]
    },
    {
      "name": "update_pull",
      "description": "【写入 GitHub】更新拉取请求；至少传一个字段。body 可传 null，布尔 false 会保留；成功后 GET 核验，不重试。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "pull_number",
          "type": "number",
          "description": "拉取请求编号，必须为正整数",
          "required": true
        },
        {
          "name": "title",
          "type": "string",
          "description": "非空标题",
          "required": false
        },
        {
          "name": "body",
          "type": "string",
          "description": "正文；支持空字符串或 null",
          "required": false
        },
        {
          "name": "state",
          "type": "string",
          "description": "open 或 closed",
          "required": false
        },
        {
          "name": "base",
          "type": "string",
          "description": "目标分支",
          "required": false
        },
        {
          "name": "maintainer_can_modify",
          "type": "boolean",
          "description": "显式 false 会保留",
          "required": false
        }
      ]
    },
    {
      "name": "reviews",
      "description": "【只读】分页读取拉取请求审查，使用 /pulls/{number}/reviews。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "pull_number",
          "type": "number",
          "description": "拉取请求编号，必须为正整数",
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
      "name": "review_pull",
      "description": "【写入 GitHub】提交拉取请求审查及可选行内评论；成功后按审查 ID GET 核验，不重试。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "pull_number",
          "type": "number",
          "description": "拉取请求编号，必须为正整数",
          "required": true
        },
        {
          "name": "event",
          "type": "string",
          "description": "APPROVE、REQUEST_CHANGES 或 COMMENT",
          "required": false
        },
        {
          "name": "body",
          "type": "string",
          "description": "审查正文；允许空字符串或 null",
          "required": false
        },
        {
          "name": "commit_id",
          "type": "string",
          "description": "可选审查提交 SHA",
          "required": false
        },
        {
          "name": "comments",
          "type": "array",
          "description": "行内评论对象数组或 JSON 数组字符串；对象需含 path、body 和 position 或 line",
          "required": false
        }
      ]
    },
    {
      "name": "merge_pull",
      "description": "【写入 GitHub】按 expected_head_sha 条件合并；先 GET 比对 head SHA，PUT merge 携带 sha，再 GET 核验 merged；不重试。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "pull_number",
          "type": "number",
          "description": "拉取请求编号，必须为正整数",
          "required": true
        },
        {
          "name": "expected_head_sha",
          "type": "string",
          "description": "必填当前 head 提交 SHA，用于防止合并已变化的分支",
          "required": true
        },
        {
          "name": "merge_method",
          "type": "string",
          "description": "merge、squash 或 rebase",
          "required": false
        },
        {
          "name": "commit_title",
          "type": "string",
          "description": "可选合并提交标题",
          "required": false
        },
        {
          "name": "commit_message",
          "type": "string",
          "description": "可选合并提交正文",
          "required": false
        }
      ]
    }
  ]
}
*/
import { Params } from "../shared";
export async function issues(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "issues", params}); }
export async function issue(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "issue", params}); }
export async function create_issue(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "create_issue", params}); }
export async function update_issue(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "update_issue", params}); }
export async function comments(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "comments", params}); }
export async function add_comment(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "add_comment", params}); }
export async function pulls(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "pulls", params}); }
export async function pull(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "pull", params}); }
export async function create_pull(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "create_pull", params}); }
export async function update_pull(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "update_pull", params}); }
export async function reviews(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "reviews", params}); }
export async function review_pull(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "review_pull", params}); }
export async function merge_pull(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "merge_pull", params}); }
