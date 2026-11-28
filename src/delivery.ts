import { Params, ToolSpec, Handlers, param, required, num, bool, repoParam, pagingParams } from "./shared";
import { request, page, repoPath, binaryUpload, downloadAsset } from "./client";

const workflowStates = ["active", "disabled_all", "disabled_inactivity", "disabled_manually"];
const runStatuses = ["queued", "in_progress", "completed", "requested", "waiting", "pending", "action_required", "cancelled", "failure", "neutral", "success", "skipped", "stale", "timed_out"];

function has(p: Params, key: string): boolean { return Object.prototype.hasOwnProperty.call(p, key); }

function requiredId(p: Params, key: string): number {
  const value = p[key];
  if (value === undefined || value === null || value === "") throw new Error(`请提供 ${key}`);
  if (typeof value !== "number" && typeof value !== "string") throw new Error(`${key} 必须是正安全整数`);
  if (typeof value === "string" && !/^\d+$/.test(value.trim())) throw new Error(`${key} 必须是正安全整数`);
  const id = typeof value === "number" ? value : Number(value.trim());
  if (!Number.isSafeInteger(id) || id < 1) throw new Error(`${key} 必须是正安全整数`);
  return id;
}

function optionalInt(p: Params, key: string, min: number, max: number): number | undefined {
  if (!has(p, key) || p[key] === undefined || p[key] === null || p[key] === "") return undefined;
  const value = p[key];
  if (typeof value !== "number" && typeof value !== "string") throw new Error(`${key} 必须是整数`);
  if (typeof value === "string" && !/^\d+$/.test(value.trim())) throw new Error(`${key} 必须是整数`);
  return num(p, key, Number.NaN, min, max);
}

function workflowIdentifier(p: Params, key: string, requiredField: boolean): {segment: string; value: string | number} | undefined {
  const raw = p[key];
  if (raw === undefined || raw === null || raw === "") {
    if (requiredField) throw new Error(`请提供 ${key}`);
    return undefined;
  }
  if (typeof raw === "number") {
    if (!Number.isSafeInteger(raw) || raw < 1) throw new Error(`${key} 必须是正安全整数或工作流文件名`);
    return {segment: String(raw), value: raw};
  }
  if (typeof raw !== "string") throw new Error(`${key} 必须是正安全整数或工作流文件名`);
  const value = raw.trim();
  if (!value) {
    if (requiredField) throw new Error(`请提供 ${key}`);
    return undefined;
  }
  if (/^\d+$/.test(value)) {
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id < 1) throw new Error(`${key} 必须是正安全整数或工作流文件名`);
    return {segment: String(id), value: id};
  }
  if (/[\x00-\x1f\x7f?#]/.test(value)) throw new Error(`${key} 工作流文件名不能包含控制字符、? 或 #`);
  return {segment: encodeURIComponent(value), value};
}

function paging(p: Params): Params {
  const out: Params = {};
  const pageNum = optionalInt(p, "page", 1, 2147483647);
  const perPage = optionalInt(p, "per_page", 1, 100);
  if (pageNum !== undefined) out.page = pageNum;
  if (perPage !== undefined) out.per_page = perPage;
  return out;
}

function optionalString(p: Params, key: string): string | undefined {
  if (!has(p, key) || p[key] === undefined || p[key] === null) return undefined;
  if (typeof p[key] !== "string") throw new Error(`${key} 必须是字符串`);
  return p[key];
}

function optionalQueryText(p: Params, key: string): string | undefined {
  const value = optionalString(p, key);
  if (value === undefined || !value.trim()) return undefined;
  return value.trim();
}

function enumValue(p: Params, key: string, values: string[]): string | undefined {
  const value = optionalQueryText(p, key);
  if (value === undefined) return undefined;
  if (!values.includes(value)) throw new Error(`${key} 仅支持 ${values.join("、")}`);
  return value;
}

function optionalBoolean(p: Params, key: string): boolean | undefined {
  if (!has(p, key) || p[key] === undefined || p[key] === null || p[key] === "") return undefined;
  return bool(p, key);
}

function jsonObject(value: unknown, key: string): Params {
  let parsed: any = value;
  if (typeof parsed === "string") {
    try { parsed = JSON.parse(parsed); }
    catch (_) { throw new Error(`${key} 必须是 JSON 对象`); }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`${key} 必须是 JSON 对象`);
  try { parsed = JSON.parse(JSON.stringify(parsed)); }
  catch (_) { throw new Error(`${key} 必须是可序列化的 JSON 对象`); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`${key} 必须是 JSON 对象`);
  return parsed;
}

function responseObject(data: any, label: string): Params {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(`${label}返回结构不符`);
  return data;
}

function releaseFields(p: Params, includeTag: boolean): Params {
  const body: Params = {};
  if (includeTag) body.tag_name = required(p, "tag_name");
  else {
    const tagName = optionalString(p, "tag_name");
    if (tagName !== undefined) {
      if (!tagName.trim()) throw new Error("tag_name 不能为空");
      body.tag_name = tagName.trim();
    }
  }
  for (const key of ["target_commitish", "name", "body"]) {
    const value = optionalString(p, key);
    if (value !== undefined) body[key] = value;
  }
  for (const key of ["draft", "prerelease"]) {
    const value = optionalBoolean(p, key);
    if (value !== undefined) body[key] = value;
  }
  return body;
}

async function verifyRelease(path: string, id: number, expected: Params, operation: string): Promise<Params> {
  const release = responseObject((await request("GET", `${path}/releases/${id}`)).data, "Release读回");
  if (!Number.isSafeInteger(release.id) || release.id !== id) throw new Error("Release读回编号不匹配，写入结果需人工核对");
  const checkedFields = Object.keys(expected).filter(key => key !== "target_commitish");
  for (const key of checkedFields) {
    if (release[key] !== expected[key]) throw new Error(`Release ${operation}后 ${key} 读回核验失败，请先读取目标状态`);
  }
  const uncheckedFields = Object.keys(expected).filter(key => key === "target_commitish");
  return {release, verified: true, operation, verification: {release_id: true, checked_fields: checkedFields, unchecked_fields: uncheckedFields}};
}

async function releases(p: Params): Promise<Params> {
  const path = await repoPath(p);
  return page(`${path}/releases`, paging(p));
}

async function release(p: Params): Promise<Params> {
  const id = requiredId(p, "release_id"), path = await repoPath(p);
  return responseObject((await request("GET", `${path}/releases/${id}`)).data, "Release");
}

async function createRelease(p: Params): Promise<Params> {
  const path = await repoPath(p), body = releaseFields(p, true);
  const created = responseObject((await request("POST", `${path}/releases`, body)).data, "Release创建");
  const id = created.id;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) throw new Error("Release创建响应缺少有效编号，写入结果需人工核对");
  return verifyRelease(path, id, body, "create");
}

async function updateRelease(p: Params): Promise<Params> {
  const id = requiredId(p, "release_id"), path = await repoPath(p), body = releaseFields(p, false);
  if (!Object.keys(body).length) throw new Error("请至少提供一个 Release 更新字段");
  await request("PATCH", `${path}/releases/${id}`, body);
  return verifyRelease(path, id, body, "update");
}

async function releaseAssets(p: Params): Promise<Params> {
  const id = requiredId(p, "release_id"), path = await repoPath(p);
  return page(`${path}/releases/${id}/assets`, paging(p));
}

async function uploadAsset(p: Params): Promise<any> {
  requiredId(p, "release_id");
  required(p, "local_path");
  optionalString(p, "name");
  optionalString(p, "content_type");
  return binaryUpload(p);
}

async function downloadAssetFile(p: Params): Promise<any> {
  requiredId(p, "asset_id");
  required(p, "destination");
  return downloadAsset(p);
}

async function workflows(p: Params): Promise<Params> {
  const path = await repoPath(p), state = enumValue(p, "state", workflowStates);
  const result = await page(`${path}/actions/workflows`, paging(p), "workflows");
  if (state === undefined) return result;
  return {
    ...result,
    items: result.items.filter((item: Params) => item?.state === state),
    state_filter: state,
    filter_scope: "current_page",
    note: "state 仅在当前页 items 上本地过滤；has_next 表示未过滤的 GitHub 分页仍有后续页。"
  };
}

async function runs(p: Params): Promise<Params> {
  const path = await repoPath(p), query: Params = paging(p);
  const workflowId = workflowIdentifier(p, "workflow_id", false);
  const status = enumValue(p, "status", runStatuses);
  const excludePullRequests = optionalBoolean(p, "exclude_pull_requests");
  for (const key of ["actor", "branch", "event", "created", "head_sha"]) {
    const value = optionalQueryText(p, key);
    if (value !== undefined) query[key] = value;
  }
  if (status !== undefined) query.status = status;
  if (excludePullRequests !== undefined) query.exclude_pull_requests = excludePullRequests;
  const endpoint = workflowId === undefined ? `${path}/actions/runs` : `${path}/actions/workflows/${workflowId.segment}/runs`;
  return page(endpoint, query, "workflow_runs");
}

async function jobs(p: Params): Promise<Params> {
  const runId = requiredId(p, "run_id"), path = await repoPath(p), query = paging(p);
  const filter = enumValue(p, "filter", ["latest", "all"]) || "latest";
  query.filter = filter;
  return page(`${path}/actions/runs/${runId}/jobs`, query, "jobs");
}

async function dispatchWorkflow(p: Params): Promise<Params> {
  const workflowId = workflowIdentifier(p, "workflow_id", true)!;
  const ref = required(p, "ref");
  if (/[\x00-\x20\x7f]/.test(ref)) throw new Error("ref 不能包含空白或控制字符");
  const inputs = p.inputs === undefined ? {} : jsonObject(p.inputs, "inputs");
  const path = await repoPath(p);
  const result = await request("POST", `${path}/actions/workflows/${workflowId.segment}/dispatches`, {ref, inputs});
  return {
    accepted: true,
    http_status: result.status,
    workflow_id: workflowId.value,
    ref,
    message: "GitHub 已接受 dispatch 请求；此响应不确认是否已创建运行或运行结果。"
  };
}

async function runAction(p: Params): Promise<Params> {
  const runId = requiredId(p, "run_id"), action = required(p, "action");
  const routes: Record<string, string> = {
    rerun: "rerun",
    rerun_failed: "rerun-failed-jobs",
    cancel: "cancel"
  };
  if (!Object.prototype.hasOwnProperty.call(routes, action)) throw new Error("action 仅支持 rerun、rerun_failed、cancel");
  const path = await repoPath(p);
  const result = await request("POST", `${path}/actions/runs/${runId}/${routes[action]}`);
  return {
    accepted: true,
    http_status: result.status,
    run_id: runId,
    action,
    message: "GitHub 已接受该操作请求；此响应不确认运行已开始、已停止或最终成功。"
  };
}

export const specs: ToolSpec[] = [
  {name: "releases", description: "【只读】分页读取仓库 Release 列表，返回 items 与 has_next 等分页信息。", parameters: [repoParam, ...pagingParams]},
  {name: "release", description: "【只读】读取指定 Release 详情。", parameters: [repoParam, param("release_id", "number", "Release 正安全整数编号", true)]},
  {name: "create_release", description: "【写入 GitHub】创建 Release 后读回；核验编号及可回显元数据。target_commitish 不作严格读回比较。", parameters: [repoParam, param("tag_name", "string", "关联的 Git 标签名", true), param("target_commitish", "string", "可选目标分支或提交；省略时由 GitHub 使用默认分支，提交后不严格核验回显值"), param("name", "string", "Release 标题"), param("body", "string", "Release 说明"), param("draft", "boolean", "是否创建为草稿"), param("prerelease", "boolean", "是否标记为预发布")]},
  {name: "update_release", description: "【写入 GitHub】更新指定 Release；至少提供一个字段，读回核验编号及可回显元数据，target_commitish 不作严格比较。", parameters: [repoParam, param("release_id", "number", "Release 正安全整数编号", true), param("tag_name", "string", "关联的 Git 标签名"), param("target_commitish", "string", "目标分支或提交；提交后不严格核验回显值"), param("name", "string", "Release 标题；可传空字符串清除"), param("body", "string", "Release 说明；可传空字符串清除"), param("draft", "boolean", "是否为草稿"), param("prerelease", "boolean", "是否为预发布")]},
  {name: "release_assets", description: "【只读】分页读取指定 Release 的附件列表。", parameters: [repoParam, param("release_id", "number", "Release 数字编号", true), ...pagingParams]},
  {name: "upload_asset", description: "【写入 GitHub】复用客户端二进制上传并核验附件元数据。", parameters: [repoParam, param("release_id", "number", "目标 Release 数字编号", true), param("local_path", "string", "本地 VFS 附件路径", true), param("name", "string", "可选的 GitHub 附件文件名"), param("content_type", "string", "可选 MIME 类型，默认 application/octet-stream")]},
  {name: "download_asset", description: "【只读远端；写入本地】复用客户端二进制下载并校验大小，拒绝覆盖已有目标。", parameters: [repoParam, param("asset_id", "number", "Release 附件数字编号", true), param("destination", "string", "本地新文件路径", true)]},
  {name: "workflows", description: "【只读】分页读取仓库工作流；state 在当前页本地过滤，has_next 仍表示原始分页状态。", parameters: [repoParam, param("state", "string", "可选工作流状态；仅过滤当前页，不会跨页汇总：active、disabled_all、disabled_inactivity、disabled_manually"), ...pagingParams]},
  {name: "runs", description: "【只读】分页读取工作流运行，响应使用 workflow_runs 字段；workflow_id 支持正整数或工作流文件名/路径。", parameters: [repoParam, param("workflow_id", "string", "可选的正整数工作流编号或工作流文件名/路径；路径会编码", false), param("actor", "string", "按触发用户名筛选"), param("branch", "string", "按分支筛选"), param("event", "string", "按触发事件筛选"), param("status", "string", "运行状态或结论：queued、in_progress、completed、requested、waiting、pending、success、failure、cancelled 等"), param("created", "string", "GitHub created 时间筛选表达式"), param("head_sha", "string", "按 head commit SHA 筛选"), param("exclude_pull_requests", "boolean", "是否排除由 pull_request 事件触发的运行"), ...pagingParams]},
  {name: "jobs", description: "【只读】分页读取指定运行的 jobs 字段；可按 latest 或 all 筛选，默认 latest。", parameters: [repoParam, param("run_id", "number", "工作流运行数字编号", true), param("filter", "string", "筛选 latest 或 all，默认 latest"), ...pagingParams]},
  {name: "dispatch_workflow", description: "【写入 GitHub】提交 workflow_dispatch 请求；ref 必填，inputs 为 JSON 对象。workflow_id 支持正整数或工作流文件名/路径。返回 accepted，不代表运行已启动。", parameters: [repoParam, param("workflow_id", "string", "正整数工作流编号或工作流文件名/路径", true), param("ref", "string", "要运行的分支、标签或提交引用", true), param("inputs", "object", "可选的 JSON 对象；也可传 JSON 对象字符串") ]},
  {name: "run_action", description: "【写入 GitHub】请求 rerun、rerun_failed 或 cancel；只报告 accepted 与 HTTP 状态，不伪报最终运行结果。", parameters: [repoParam, param("run_id", "number", "工作流运行数字编号", true), param("action", "string", "操作枚举：rerun、rerun_failed、cancel", true)]}
];

export const handlers: Handlers = {
  releases,
  release,
  create_release: createRelease,
  update_release: updateRelease,
  release_assets: releaseAssets,
  upload_asset: uploadAsset,
  download_asset: downloadAssetFile,
  workflows,
  runs,
  jobs,
  dispatch_workflow: dispatchWorkflow,
  run_action: runAction
};