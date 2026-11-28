/* METADATA
{
  "name": "github_guide",
  "api_version": "2.0.0",
  "display_name": {
    "zh": "使用与排障",
    "en": "使用与排障"
  },
  "description": "认证、使用、故障与来源资料",
  "category": "Development",
  "tools": [
    {
      "name": "guide",
      "description": "GitHub工作台使用、认证、上传与故障处理指引；也可读取随包保留来源的两份参考Skill原文。",
      "parameters": [
        {
          "name": "topic",
          "type": "string",
          "description": "start/auth/upload/errors/sources/reference_onboard/reference_operate，默认start",
          "required": false
        }
      ]
    }
  ]
}
*/
import { Params } from "../shared";
export async function guide(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "guide", params}); }
