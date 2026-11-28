import { Params, Method, required, num, enc, repoName, branchName } from "./shared";
import { fromBase64 } from "./codec";
export interface Settings { token: string; api_base: string; default_repo: string; default_branch: string; timeout_ms: number; }
const defaults: Settings = {token: "", api_base: "https://api.github.com", default_repo: "", default_branch: "", timeout_ms: 20000};
export class GitHubError extends Error {
  constructor(public status: number, message: string, public details: Params = {}) { super(message); this.name = "GitHubError"; }
}
export function baseUrl(value: string): string {
  const s = value.trim().replace(/\/+$/, "");
  const parsed = /^https:\/\/([^/]+)(\/[^?#\s]*)?$/.exec(s);
  if (!parsed || /[\\@%?#\s]/.test(parsed[1]) || /[\x00-\x20\x7f]/.test(s) || s.indexOf(String.fromCharCode(92)) >= 0) throw new Error("API 地址必须为 HTTPS，且不能包含用户名、密码、查询参数或片段");
  const authority = parsed[1].toLowerCase();
  if (!/^(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?|\[[a-f0-9:]+\])(?::[0-9]{1,5})?$/.test(authority)) throw new Error("API 主机名无效");
  const port = /:(\d+)$/.exec(authority);
  if (port && (Number(port[1]) < 1 || Number(port[1]) > 65535)) throw new Error("API 端口无效");
  const path = parsed[2] || "";
  if (path.split("/").some(part => { try { return [".",".."].includes(decodeURIComponent(part)); } catch (_) { return true; } })) throw new Error("API 路径无效");
  return "https://" + authority + path;
}
export async function settings(): Promise<Settings> { return PluginConfig.use("settings", {...defaults}); }
// The workbench settings page is the only token source. An environment variable
// fallback was removed deliberately: it duplicated the token across per-subpackage
// files and made the active credential ambiguous. No code path reads GITHUB_TOKEN.
export async function credentials(): Promise<{config: Settings; token: string; source: string}> {
  const config = await settings();
  const localToken = String(config.token || "").trim();
  return {config, token: localToken, source: localToken ? "workbench" : "none"};
}
/**
 * Resolves the signed-in account for the settings header. Returns only display
 * fields; the token itself is never copied into the result.
 */
async function accountSummary(): Promise<Params> {
  const auth = await credentials();
  if (!auth.token) return {signed_in: false};
  try {
    const response = await request("GET", "/user");
    const user = response.data || {};
    return {
      signed_in: true,
      login: user.login ?? null,
      name: user.name ?? null,
      avatar_url: user.avatar_url ?? null,
      html_url: user.html_url ?? null
    };
  } catch (error) {
    // A stored token that GitHub rejects is a distinct state from "no token".
    if (error instanceof GitHubError && error.status === 401) return {signed_in: false, invalid_token: true};
    throw error;
  }
}
export async function settingsAction(p: Params): Promise<Params> {
  const config = await settings();
  if (p.op === "save") {
    if (p.clear_token !== undefined && typeof p.clear_token !== "boolean") throw new Error("clear_token 必须为布尔值");
    if (p.token !== undefined && typeof p.token !== "string") throw new Error("token 必须为字符串");
    const api = baseUrl(p.api_base || config.api_base);
    const targetRepo = String(p.default_repo ?? config.default_repo).trim();
    if (targetRepo) repoName(targetRepo);
    const timeout = num(p, "timeout_ms", config.timeout_ms, 1000, 120000);
    const newToken = typeof p.token === "string" ? p.token.trim() : "";
    if (api !== config.api_base && !newToken && !p.clear_token) throw new Error("更换 API 主机时请同时填写该主机的令牌，或清除原令牌");
    const targetBranch = String(p.default_branch ?? config.default_branch).trim();
    if (targetBranch) branchName(targetBranch);
    if (p.clear_token === true && typeof p.token === "string" && p.token.trim()) throw new Error("新令牌和清除令牌不能同时设置");
    if (p.clear_token === true) config.token = "";
    if (typeof p.token === "string" && p.token.trim()) {
      if (/\s/.test(p.token.trim())) throw new Error("令牌中不能包含空白字符");
      config.token = p.token.trim();
    }
    config.api_base = api;
    config.default_repo = targetRepo ? repoName(targetRepo) : "";
    config.default_branch = targetBranch;
    config.timeout_ms = timeout;
    await PluginConfig.flush(config);
  } else if (p.op !== "get") throw new Error("设置操作仅支持 get/save");
  const auth = await credentials();
  const account = await accountSummary();
  return {auth_configured: !!auth.token, token_source: auth.source, api_base: config.api_base, default_repo: config.default_repo, default_branch: config.default_branch, timeout_ms: config.timeout_ms, account};
}
export async function repoPath(p: Params): Promise<string> {
  const config = await settings();
  const repo = repoName(String(p.repo || config.default_repo || ""));
  return "/repos/" + repo.split("/").map(enc).join("/");
}
export function header(headers: Record<string, string>, name: string): string {
  for (const key of Object.keys(headers || {})) if (key.toLowerCase() === name.toLowerCase()) return String(headers[key]);
  return "";
}
function redact(message: string, token: string): string { return token ? message.split(token).join("[redacted]") : message; }
export function failure(status: number, data: any, headers: Record<string, string>, token = ""): GitHubError {
  const remote = typeof data === "object" ? String(data?.message || "GitHub 请求失败") : String(data || "GitHub 请求失败").slice(0, 500);
  const permission = header(headers, "x-accepted-github-permissions");
  let hint = "";
  if (status === 401) hint = "令牌缺失、过期或被撤销，请在设置中测试连接。";
  else if (status === 403 && (header(headers, "x-ratelimit-remaining") === "0" || /rate limit/i.test(remote))) hint = "GitHub 配额或次级限流已触发，请按 reset/retry_after 重试。";
  else if (status === 403) hint = "请检查令牌权限、仓库选择、组织审批和 SSO 授权。";
  else if (status === 404) hint = "对象不存在，或令牌没有访问权限；私有仓库也可能返回404。";
  else if (status === 409 || status === 422) hint = "请检查参数或并发修改，重新读取目标后再操作。";
  const details = {status, required_permissions: permission || undefined, rate_reset: header(headers, "x-ratelimit-reset") || undefined, retry_after: header(headers, "retry-after") || undefined, request_id: header(headers, "x-github-request-id") || undefined, documentation_url: data?.documentation_url};
  return new GitHubError(status, redact(`GitHub HTTP ${status}: ${remote} ${hint}${permission ? " 所需权限: " + permission : ""}`, token), details);
}
export async function request(method: Method, path: string, body?: unknown, query: Record<string, unknown> = {}, options: {accept?: string; anonymous?: boolean} = {}): Promise<{data: any; status: number; headers: Record<string, string>}> {
  if (!path.startsWith("/") || path.startsWith("//") || /[?#\x00-\x20]/.test(path) || path.split("/").some(x => x === "..")) throw new Error("API 路径必须以 / 开头且不能包含主机、查询串或 ..");
  const {config, token} = await credentials();
  if (method !== "GET" && method !== "HEAD" && !token) throw new Error("写入 GitHub 前请配置令牌");
  const parts = Object.keys(query).filter(k => query[k] !== undefined && query[k] !== null && query[k] !== "").map(k => enc(k) + "=" + enc(String(query[k])));
  const url = baseUrl(config.api_base) + path + (parts.length ? "?" + parts.join("&") : "");
  const headers: Record<string, string> = {Accept: options.accept || "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "Operit2-GitHubHub/0.1.0"};
  if (token && !options.anonymous) headers.Authorization = "Bearer " + token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  for (let attempt = 0; ; attempt++) {
    let response;
    // Host calls marshal their argument object through JSON: an explicit undefined value
    // fails with "non-JSON value", so the request object is built without such keys.
    const payload: Record<string, unknown> = {url, method, headers, connect_timeout: config.timeout_ms, read_timeout: config.timeout_ms, follow_redirects: false, responseType: "text", validateStatus: false};
    if (body !== undefined) payload.body = JSON.stringify(body);
    try {
      response = await Tools.Net.http(payload as any);
    } catch (e) {
      if ((method === "GET" || method === "HEAD") && attempt < 2) { await Tools.System.sleep((attempt + 1) * 500); continue; }
      throw new Error(redact(`GitHub 网络请求失败${method === "GET" || method === "HEAD" ? "" : "；写入结果未知，先读取目标状态再重试"}: ${String(e)}`, token));
    }
    let data: any = response.content;
    if (!options.accept || options.accept.includes("json")) {
      if (response.content) { try { data = JSON.parse(response.content); } catch (_) { if (response.statusCode >= 200 && response.statusCode < 300) throw new GitHubError(response.statusCode, "GitHub 返回的响应不是 JSON"); data = {message: String(response.content).slice(0,500)}; } }
      else data = null;
    }
    if (response.statusCode >= 200 && response.statusCode < 300) return {data, status: response.statusCode, headers: response.headers};
    if ((method === "GET" || method === "HEAD") && response.statusCode >= 500 && attempt < 2) { await Tools.System.sleep((attempt + 1) * 500); continue; }
    throw failure(response.statusCode, data, response.headers, token);
  }
}
export async function page(path: string, p: Params, field?: string): Promise<Params> {
  const pageNum = num(p, "page", 1), perPage = num(p, "per_page", 30, 1, 100);
  const query: Params = {...p, page: pageNum, per_page: perPage};
  for (const key of ["repo", "workflow_id", "issue_number", "pull_number", "run_id", "section"]) delete query[key];
  const res = await request("GET", path, undefined, query);
  const items = field ? res.data?.[field] : res.data;
  if (!Array.isArray(items)) throw new Error("GitHub 列表返回结构不符");
  const hasNext = /rel="next"/.test(header(res.headers, "link"));
  return {items, page: pageNum, per_page: perPage, has_next: hasNext, next_page: hasNext ? pageNum + 1 : null, ...(typeof res.data?.total_count === "number" ? {total_count: res.data.total_count} : {})};
}
const ASSET_MAX_BYTES = 32 * 1024 * 1024;
function assetBase64(content: unknown, size: number): string {
  const invalid = () => new Error("附件内容不完整或超过32MiB上限");
  if (!Number.isSafeInteger(size) || size < 0 || size > ASSET_MAX_BYTES || typeof content !== "string") throw invalid();
  const base64 = content.replace(/\s/g, "");
  if (base64.length !== Math.ceil(size / 3) * 4) throw invalid();
  try { if (fromBase64(base64).length !== size) throw invalid(); }
  catch (_) { throw invalid(); }
  return base64;
}
async function requireNewAssetTarget(destination: string): Promise<void> {
  if ((await Tools.Files.exists(destination)).exists) throw new Error("目标文件已存在，请选择新路径");
}
export async function binaryUpload(p: Params): Promise<any> {
  const path = await repoPath(p), id = num(p, "release_id", NaN, 1, Number.MAX_SAFE_INTEGER);
  const release = (await request("GET", `${path}/releases/${id}`)).data;
  const local = required(p, "local_path");
  const exists = await Tools.Files.exists(local);
  if (!exists.exists || exists.isDirectory) throw new Error("附件路径必须为可读文件");
  if (exists.size > ASSET_MAX_BYTES) throw new Error("当前内存上传上限32MiB，大文件请使用外部 GitHub 客户端");
  const data = await Tools.Files.readBinary(local);
  const base64 = assetBase64(data.contentBase64, data.size);
  const name = String(p.name || local.replace(/\\/g, "/").split("/").pop());
  if (!name || /[\x00-\x1f]/.test(name)) throw new Error("附件名称无效");
  const {config, token} = await credentials();
  if (!token) throw new Error("上传附件需要令牌");
  const host = baseUrl(config.api_base).match(/^https:\/\/([^/]+)/)![1];
  const upload = baseUrl(String(release.upload_url || "").split("{")[0]);
  const uploadHost = upload.match(/^https:\/\/([^/]+)/)?.[1];
  if (!uploadHost || (host === "api.github.com" ? uploadHost !== "uploads.github.com" : uploadHost !== host)) throw new Error("GitHub 返回的上传地址不在配置的可信主机上");
  if (typeof OkHttp === "undefined" || typeof OkHttp.newBuilder !== "function") throw new Error("当前 Host 尚未提供 SDK 的二进制 HTTP body 能力；仓库目录上传仍可使用");
  const client = OkHttp.newBuilder().connectTimeout(config.timeout_ms).readTimeout(120000).writeTimeout(120000).followRedirects(false).retryOnConnectionFailure(false).build();
  let response;
  try {
    response = await client.newRequest().url(upload + "?name=" + enc(name)).method("POST").headers({Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "User-Agent": "Operit2-GitHubHub/0.1.0", "Content-Type": String(p.content_type || "application/octet-stream"), "X-GitHub-Api-Version": "2022-11-28"}).body(base64, "base64").build().execute();
  } catch(e) { throw new Error(redact("附件上传结果未知，请先查询 Release 附件再重试: " + String(e), token)); }
  let result: any;
  try { result = JSON.parse(response.text()); } catch (_) { throw new Error("上传响应不是JSON；写入结果未知，请先查询 Release 附件"); }
  if (!response.isSuccessful()) throw failure(response.statusCode, result, response.headers, token);
  if (!result || !Number.isSafeInteger(result.id) || result.id < 1 || result.state !== "uploaded") throw new Error("上传响应缺少正安全附件id或uploaded状态；写入结果未知，请先查询 Release 附件");
  const verified = (await request("GET", `${path}/releases/assets/${result.id}`)).data;
  if (!verified || verified.id !== result.id || verified.state !== "uploaded" || verified.size !== data.size || verified.name !== name) throw new Error("上传后的附件身份/状态/元数据校验失败，请读取 Release 状态");
  return verified;
}
export async function downloadAsset(p: Params): Promise<Params> {
  const path = await repoPath(p), id = num(p, "asset_id", NaN, 1, Number.MAX_SAFE_INTEGER), destination = required(p, "destination");
  await requireNewAssetTarget(destination);
  const {config, token} = await credentials();
  const asset = (await request("GET", `${path}/releases/assets/${id}`)).data;
  if (!asset || !Number.isSafeInteger(asset.size) || asset.size < 0 || asset.size > ASSET_MAX_BYTES) throw new Error("当前附件下载大小上限32MiB");
  await requireNewAssetTarget(destination);
  const response = await Tools.Net.http({url: baseUrl(config.api_base) + path + `/releases/assets/${id}`, method: "GET", headers: {Accept: "application/octet-stream", ...(token ? {Authorization: "Bearer " + token} : {}), "User-Agent": "Operit2-GitHubHub/0.1.0"}, follow_redirects: false, responseType: "arraybuffer", connect_timeout: config.timeout_ms, read_timeout: 120000, validateStatus: false});
  let written: FileOperationData;
  if (response.statusCode >= 300 && response.statusCode < 400) {
    const location = header(response.headers, "location");
    if (!/^https:\/\/[^/@\s]+\//.test(location)) throw new Error("附件重定向不是有效HTTPS地址");
    // Signed download URLs carry their own access; never forward the GitHub token.
    await requireNewAssetTarget(destination);
    written = await Tools.Files.download(location, destination);
  } else if (response.statusCode >= 200 && response.statusCode < 300) {
    const base64 = assetBase64(response.contentBase64, asset.size);
    await requireNewAssetTarget(destination);
    written = await Tools.Files.writeBinary(destination, base64);
  } else throw failure(response.statusCode, response.content, response.headers, token);
  // These checks narrow races; the SDK has no atomic exclusive-create operation.
  if (written?.successful !== true) throw new Error("附件下载/写入失败；目标可能留有不完整产物，请人工检查，不自动删除");
  const info = await Tools.Files.exists(destination);
  if (!info.exists || info.isDirectory || info.size !== asset.size) throw new Error("附件下载后的大小校验失败；可能留有不完整产物，请人工检查，不自动删除");
  return {destination, size: info.size};
}