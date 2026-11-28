import { Params, ToolSpec, Handlers, param } from "./shared";
const guides: Record<string, string> = {
  start: "在工具箱或侧栏打开 GitHub 工作台。公开仓库可直接读取；写操作需要在设置里填写 PAT，并测试账号和目标仓库权限。先用 repository/file/tree 阅读，再修改。目录上传先 upload_preview 展示变更，随后用返回的 plan_id 和 message 调用 upload_commit。分页结果有 has_next，不能把单页数量当作总数。",
  auth: "账号登录在 https://github.com/login 完成；创建细粒度令牌：https://github.com/settings/personal-access-tokens/new 。只选择任务涉及仓库；读取/提交文件用 Contents，Issue用Issues，PR用Pull requests，工作流用Actions，具体权限以GitHub实时文档为准。工作台不包含注册好的OAuth应用，采用PAT；无需安装MCP。令牌只通过工作台设置页的原生密码框输入，保存在本插件设置中；不要写进仓库、URL或提交信息。本插件不读取任何环境变量，因此只有设置页这一处令牌来源。设置留空保留已有令牌；可显式清除。status 可验证登录、配额和目标仓库权限；Fine-grained PAT的完整权限清单无法通过一个API列出，缺少x-oauth-scopes不表示无权限。",
  upload: "默认上传为增量合并：新增和覆盖本地存在且符合规则的文件，远端其他路径保留。遵守嵌套.gitignore与include/exclude，默认排除.git、.operit、node_modules、build、dist、缓存、.env、私钥等。二进制读取避免OCR、文本转换和编码损坏；Git blob SHA判断文件是否变化。镜像只允许指定非空子目录，预览会逐项列出删除；被忽略或未匹配include的远端文件保留。计划15分钟有效，重启Host后失效。提交前会复核本地内容和远端分支HEAD；创建新树时保留原base_tree，完整核对新树，再生成一个提交并非强制推进分支。默认最多500文件、单文件8MiB、总32MiB，可在工具参数内提高限额。空仓库多文件上传先用put_file初始化README，或create_repository使用默认auto_init=true，再生成预览。目录符号链接不跟随。",
  errors: "401通常是令牌缺失、过期或撤销。403检查返回的required_permissions、组织审批和SSO；配额耗尽按rate_reset/retry_after等待。404也可能表示令牌无访问权限，不能直接判定私有仓库不存在。409/422需检查内容SHA、分支是否更新或参数是否正确。只读网络/5xx最多自动重试两次；写操作不盲目重试，超时先读取目标状态。目录提交遇到分支更新需重新预览；工具不会force push。API重定向不携带令牌自动跳转，仓库改名时请更新仓库名称。",
  sources: "参考：已安装 GitHub API（github.js）、GitHub 上传0.1.2、what-my-names/github-mcp-server接入配置，以及github-onboard/github-operate 1.3.0。两个技能作者为88Lookingupatthestars88，项目agent-github-fieldguide，Apache-2.0。原文作为参考资源保留，不自动替代用户现有Skill；其中认证、权限和产品限制可能随GitHub变化，以实际官方文档和响应为准。新插件可独立通过REST运行，不依赖旧脚本或MCP服务器。"
};
export const specs: ToolSpec[] = [{name:"guide",description:"GitHub工作台使用、认证、上传与故障处理指引；也可读取随包保留来源的两份参考Skill原文。",parameters:[param("topic","string","start/auth/upload/errors/sources/reference_onboard/reference_operate，默认start")]}];
export const handlers: Handlers = {guide: async (p: Params) => {
  const topic = String(p.topic || "start");
  if (topic === "reference_onboard" || topic === "reference_operate") {
    const key = topic === "reference_onboard" ? "reference_onboard" : "reference_operate";
    const file = await ToolPkg.readResource(key);
    return {topic, source:"https://github.com/88Lookingupatthestars88/agent-github-fieldguide",version:"1.3.0",license:"Apache-2.0",reference_only:true,content:(await Tools.Files.read(file)).content};
  }
  if (!guides[topic]) throw new Error("未知指引主题，可用: "+Object.keys(guides).join(", "));
  return {topic,content:guides[topic]};
}};