/* METADATA
{
  "name": "github_uploads",
  "api_version": "2.0.0",
  "display_name": {
    "zh": "目录上传",
    "en": "目录上传"
  },
  "description": "本地目录预览与一次提交，二进制与忽略规则",
  "category": "Development",
  "tools": [
    {
      "name": "upload_preview",
      "description": "读取本地目录与目标分支，生成15分钟有效的上传预览。遵守默认排除、嵌套.gitignore和include/exclude，二进制安全、跳过未变化文件。预览不写GitHub。快照匹配文件和.gitignore，提交不全量重扫额外新增文件。镜像只允许非空子目录且保留被忽略及本地符号链接路径/子树。空仓库多文件或可执行文件需先初始化 README。",
      "parameters": [
        {
          "name": "repo",
          "type": "string",
          "description": "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库",
          "required": false
        },
        {
          "name": "local_dir",
          "type": "string",
          "description": "本地VFS目录，可用当前工作区相对路径",
          "required": true
        },
        {
          "name": "remote_dir",
          "type": "string",
          "description": "仓库目标目录，默认根目录",
          "required": false
        },
        {
          "name": "branch",
          "type": "string",
          "description": "默认设置分支或仓库默认分支，必须已存在",
          "required": false
        },
        {
          "name": "include",
          "type": "string",
          "description": "逗号或换行分隔的glob，只上传匹配文件",
          "required": false
        },
        {
          "name": "exclude",
          "type": "string",
          "description": "额外排除glob",
          "required": false
        },
        {
          "name": "mirror",
          "type": "boolean",
          "description": "镜像目标子目录，默认false；预览会列出删除项",
          "required": false
        },
        {
          "name": "max_files",
          "type": "number",
          "description": "最多文件数，默认500，上限2000",
          "required": false
        },
        {
          "name": "max_file_bytes",
          "type": "number",
          "description": "单文件字节上限，默认8MiB，上限32MiB",
          "required": false
        },
        {
          "name": "max_total_bytes",
          "type": "number",
          "description": "合计字节上限，默认32MiB，上限64MiB",
          "required": false
        }
      ]
    },
    {
      "name": "upload_commit",
      "description": "执行已审阅上传计划，先复核所有匹配本地文件、.gitignore和远端HEAD，再通过Git Data API在保留原树基础上合并为一次提交并以force=false更新分支。提交后读回分支引用确认新提交，冲突报错。message必须。计划运行中拒绝重复，完成后重试返回同一结果。",
      "parameters": [
        {
          "name": "plan_id",
          "type": "string",
          "description": "upload_preview返回的plan_id",
          "required": true
        },
        {
          "name": "message",
          "type": "string",
          "description": "提交信息，说明修改目的",
          "required": true
        }
      ]
    }
  ]
}
*/
import { Params } from "../shared";
export async function upload_preview(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "upload_preview", params}); }
export async function upload_commit(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "upload_commit", params}); }
