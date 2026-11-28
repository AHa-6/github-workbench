import { Params, ToolSpec, Handlers, param, required, bool, pick, enc, remotePath, branchName, repoParam, pagingParams } from "./shared";
import { request, page, repoPath, credentials, settings, header, GitHubError } from "./client";
import { utf8, toBase64, fromBase64, textFromBytes, readBytes, blobSha } from "./codec";

const MAX_FILE_BYTES = 8 * 1024 * 1024;

function optionalText(p: Params, key: string): string | undefined {
  const value = p[key];
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new Error(`${key} 必须是字符串`);
  return value.trim() || undefined;
}

function choice(p: Params, key: string, values: string[], fallback?: string): string | undefined {
  const value = optionalText(p, key) ?? fallback;
  if (value !== undefined && !values.includes(value)) throw new Error(`${key} 仅支持 ${values.join("、")}`);
  return value;
}

function pathValue(p: Params, allowEmpty = false): string {
  // Preserve spaces, # and Unicode in actual repository file names.
  if (typeof p.path !== "string") throw new Error("请提供字符串类型的仓库相对路径 path");
  return remotePath(p.path, allowEmpty);
}

function encodedParts(value: string): string { return value.split("/").map(enc).join("/"); }
function contentsPath(root: string, path: string): string { return root + "/contents" + (path ? "/" + encodedParts(path) : ""); }

async function defaultBranch(root: string, useConfigured: boolean): Promise<string> {
  if (useConfigured) {
    const config = await settings();
    if (config.default_branch) return branchName(String(config.default_branch).trim());
  }
  const repository = (await request("GET", root)).data;
  return branchName(required(repository || {}, "default_branch"));
}

function checkSize(size: unknown): void {
  if (size === undefined) return;
  if (typeof size !== "number" || !Number.isInteger(size) || size < 0) throw new Error("文件大小不是有效的非负字节数");
  if (size > MAX_FILE_BYTES) throw new Error("当前单文件内存处理上限为 8 MiB，请改用外部 Git 客户端处理大文件");
}

function decodeFile(data: Params): {base64: string; bytes: Uint8Array} {
  checkSize(data.size);
  if (data.encoding !== "base64" || typeof data.content !== "string") throw new Error("GitHub 未返回 Base64 文件内容；当前单文件读取上限为 8 MiB");
  const base64 = data.content.replace(/\s/g, "");
  if (base64.length > Math.ceil(MAX_FILE_BYTES / 3) * 4) throw new Error("文件超过 8 MiB 读取上限");
  const bytes = fromBase64(base64);
  checkSize(bytes.length);
  if (typeof data.size === "number" && data.size !== bytes.length) throw new Error("GitHub 文件大小与 Base64 内容不一致，拒绝返回不完整内容");
  return {base64, bytes};
}

function validUtf8(bytes: ArrayLike<number>): boolean {
  for (let i = 0; i < bytes.length;) {
    const first = bytes[i++];
    if (first < 0x80) continue;
    const count = first >= 0xc2 && first <= 0xdf ? 1 : first >= 0xe0 && first <= 0xef ? 2 : first >= 0xf0 && first <= 0xf4 ? 3 : 0;
    if (!count || i + count > bytes.length) return false;
    let codepoint = first & (count === 1 ? 31 : count === 2 ? 15 : 7);
    for (let j = 0; j < count; j++) {
      const next = bytes[i++];
      if ((next & 192) !== 128) return false;
      codepoint = codepoint << 6 | next & 63;
    }
    if (codepoint < (count === 1 ? 128 : count === 2 ? 2048 : 65536) || codepoint > 0x10ffff || (codepoint >= 0xd800 && codepoint <= 0xdfff)) return false;
  }
  return true;
}

async function ensureNewDestination(destination: string): Promise<void> {
  if ((await Tools.Files.exists(destination)).exists) throw new Error("目标文件或目录已存在，拒绝覆盖；请为 destination 选择新路径");
}

async function status(p: Params): Promise<Params> {
  const auth = await credentials();
  if (!auth.token) {
    const rate = await request("GET", "/rate_limit", undefined, {}, {anonymous: true});
    return {authenticated: false, rate_limit: rate.data};
  }
  const user = await request("GET", "/user");
  const rate = await request("GET", "/rate_limit");
  const result: Params = {
    authenticated: true,
    login: user.data.login,
    name: user.data.name ?? null,
    token_source: auth.source,
    expiry: header(user.headers, "github-authentication-token-expiration") || null,
    rate_limit: rate.data
  };
  if (Object.keys(user.headers || {}).some(key => key.toLowerCase() === "x-oauth-scopes")) {
    result.scopes = header(user.headers, "x-oauth-scopes").split(",").map(scope => scope.trim()).filter(Boolean);
  }
  const target = optionalText(p, "repo");
  if (target) {
    const repository = (await request("GET", await repoPath({repo: target}))).data;
    result.repository = {
      full_name: repository.full_name,
      accessible: true,
      private: repository.private,
      permissions: repository.permissions ?? null
    };
  }
  return result;
}

async function search(p: Params): Promise<Params> {
  const kind = choice(p, "kind", ["repositories", "code", "issues", "commits"], "repositories")!;
  const query: Params = {q: required(p, "query"), ...pick(p, ["page", "per_page"])};
  const sort = optionalText(p, "sort"), order = choice(p, "order", ["asc", "desc"]);
  if (sort) query.sort = sort;
  if (order) query.order = order;
  return page("/search/" + kind, query, "items");
}

async function repositories(p: Params): Promise<Params> {
  const owner = optionalText(p, "owner");
  const auth = await credentials();
  if (!auth.token && !owner) throw new Error("未配置令牌时必须提供 owner，才能列出该用户的公开仓库");
  const path = owner ? "/users/" + enc(owner) + "/repos" : "/user/repos";
  const query: Params = pick(p, ["page", "per_page"]);
  const type = choice(p, "type", owner ? ["all", "owner", "member"] : ["all", "owner", "public", "private", "member"]);
  const sort = choice(p, "sort", ["created", "updated", "pushed", "full_name"]);
  const direction = choice(p, "direction", ["asc", "desc"]);
  if (type) query.type = type;
  if (sort) query.sort = sort;
  if (direction) query.direction = direction;
  return page(path, query);
}

async function repository(p: Params): Promise<any> {
  return (await request("GET", await repoPath(p))).data;
}

async function createRepository(p: Params): Promise<any> {
  const name = required(p, "name"), org = optionalText(p, "org");
  if (!/^[A-Za-z0-9_.-]+$/.test(name) || name === "." || name === "..") throw new Error("仓库名仅支持字母、数字、点、下划线和连字符，且不能为 . 或 ..");
  const body: Params = {name, private: bool(p, "private", true), auto_init: bool(p, "auto_init", true)};
  if (p.description !== undefined && p.description !== null) {
    if (typeof p.description !== "string") throw new Error("description 必须是字符串");
    body.description = p.description;
  }
  return (await request("POST", org ? "/orgs/" + enc(org) + "/repos" : "/user/repos", body)).data;
}

async function branches(p: Params): Promise<Params> {
  return page((await repoPath(p)) + "/branches", pick(p, ["page", "per_page"]));
}

async function createBranch(p: Params): Promise<any> {
  const branch = branchName(required(p, "branch"));
  const root = await repoPath(p);
  const from = branchName(optionalText(p, "from") ?? await defaultBranch(root, true));
  // A missing base ref is an error: never retry using another branch after 404.
  const base = (await request("GET", root + "/git/ref/heads/" + encodedParts(from))).data;
  const sha = required(base?.object || {}, "sha");
  if (base.object.type && base.object.type !== "commit") throw new Error("起点分支没有指向 commit，拒绝创建分支");
  return (await request("POST", root + "/git/refs", {ref: "refs/heads/" + branch, sha})).data;
}

async function tree(p: Params): Promise<Params> {
  const root = await repoPath(p);
  const ref = optionalText(p, "ref") ?? await defaultBranch(root, true);
  const recursive = bool(p, "recursive", true);
  // GitHub treats any supplied recursive value, even "0", as enabled.
  const data = (await request("GET", root + "/git/trees/" + enc(ref), undefined, recursive ? {recursive: 1} : {})).data;
  if (!data || !Array.isArray(data.tree)) throw new Error("GitHub 目录树返回结构不符");
  return data.truncated ? {...data, warning: "GitHub 已截断目录树，当前 tree 不是完整清单；请使用子目录的 tree SHA 分段读取，不能将此结果视为完整仓库。"} : data;
}

async function file(p: Params): Promise<Params> {
  const path = pathValue(p, true), ref = optionalText(p, "ref");
  const destination = p.destination === undefined || p.destination === null ? undefined : required(p, "destination");
  if (destination) await ensureNewDestination(destination);
  const root = await repoPath(p);
  const data = (await request("GET", contentsPath(root, path), undefined, ref ? {ref} : {})).data;
  const items = Array.isArray(data) ? data : data?.type === "dir" && Array.isArray(data.entries) ? data.entries : undefined;
  if (items) {
    if (destination) throw new Error("path 指向目录；destination 只支持单个文件");
    return {
      type: "dir", path, items,
      ...(items.length >= 1000 ? {warning: "目录列表达到 GitHub Contents API 的 1000 项上限，可能不完整；请使用 tree 查询。"} : {})
    };
  }
  if (!data || typeof data !== "object") throw new Error("GitHub 文件返回结构不符");
  checkSize(data.size);
  let payload = data;
  if (data.encoding !== "base64" || typeof data.content !== "string") {
    if (data.submodule_git_url || (data.type !== "file" && data.encoding !== "none")) {
      if (destination) throw new Error("该路径未返回普通文件内容，不能写入 destination");
      return data;
    }
    // Contents API omits data for files over 1 MiB. Fetch the immutable blob,
    // within the same size cap, rather than returning an apparently empty file.
    const sha = required(data, "sha");
    payload = (await request("GET", root + "/git/blobs/" + enc(sha))).data;
    if (!payload || typeof payload !== "object") throw new Error("GitHub 未返回可读取的 blob 内容，单次读取上限为 8 MiB");
    if (payload.sha !== sha) throw new Error("GitHub blob SHA 与文件元数据不一致，拒绝返回内容");
    if (typeof data.size === "number" && typeof payload.size === "number" && data.size !== payload.size) throw new Error("GitHub blob 大小与文件元数据不一致");
  }
  const {base64, bytes} = decodeFile(payload);
  const isBinary = bytes.includes(0) || !validUtf8(bytes);
  const result: Params = {...data, content: base64, encoding: "base64", size: bytes.length, is_binary: isBinary, text: isBinary ? null : textFromBytes(bytes)};
  if (destination) {
    await ensureNewDestination(destination);
    const written = await Tools.Files.writeBinary(destination, base64);
    if (!written.successful) throw new Error("写入 destination 失败：" + written.details);
    result.destination = destination;
  }
  return result;
}

async function putFile(p: Params): Promise<Params> {
  const path = pathValue(p), message = required(p, "message");
  const hasContent = p.content !== undefined && p.content !== null;
  const hasLocal = p.local_path !== undefined && p.local_path !== null;
  if (hasContent === hasLocal) throw new Error("content 与 local_path 必须且只能提供一个；content 允许空字符串");
  const expectedSha = p.expected_sha === undefined || p.expected_sha === null ? undefined : required(p, "expected_sha");
  let input: {base64: string; size: number; sha: string};
  if (hasContent) {
    if (typeof p.content !== "string") throw new Error("content 必须是 UTF-8 文本字符串；二进制文件请使用 local_path");
    checkSize(p.content.length);
    const bytes = utf8(p.content);
    checkSize(bytes.length);
    const base64 = toBase64(bytes);
    input = {base64, size: bytes.length, sha: blobSha(base64)};
  } else {
    const local = required(p, "local_path"), info = await Tools.Files.exists(local);
    if (!info.exists || info.isDirectory) throw new Error("local_path 必须指向可读文件");
    checkSize(info.size);
    input = await readBytes(local);
    checkSize(input.size);
  }
  const root = await repoPath(p);
  // Resolve the repository's actual default and always send branch explicitly.
  const branch = branchName(optionalText(p, "branch") ?? await defaultBranch(root, false));
  const endpoint = contentsPath(root, path);
  let current: Params | undefined;
  try {
    const data = (await request("GET", endpoint, undefined, {ref: branch})).data;
    if (!data || Array.isArray(data) || typeof data !== "object" || (data.type && data.type !== "file") || data.submodule_git_url) throw new Error("目标路径不是普通文件，拒绝覆盖");
    required(data, "sha");
    current = data;
  } catch (error) {
    // Only a missing contents lookup may mean a new file. Authentication,
    // permission, rate-limit and other failures must stop the write.
    if (!(error instanceof GitHubError) || error.status !== 404) throw error;
  }
  if (expectedSha !== undefined && (!current || String(current.sha).toLowerCase() !== expectedSha.toLowerCase())) throw new Error("expected_sha 与目标分支当前文件 SHA 不一致（或文件不存在）；未执行写入，请重新读取后确认");
  const body: Params = {message, content: input.base64, branch};
  if (current) body.sha = current.sha;
  const data = (await request("PUT", endpoint, body)).data;
  const commitSha = data?.commit?.sha;
  if (typeof commitSha !== "string" || !commitSha || typeof data?.content?.sha !== "string") throw new Error("GitHub 已返回写入响应，但缺少提交或文件 SHA，无法核验；请先查询目标仓库再决定是否重试");
  let verified: any;
  try {
    verified = (await request("GET", endpoint, undefined, {ref: commitSha})).data;
  } catch (error) {
    throw new Error(`GitHub 已返回提交 ${commitSha}，但按该提交读取文件进行核验时失败；请先检查此提交再决定是否重试。${String(error)}`);
  }
  if (!verified || Array.isArray(verified) || verified.sha !== input.sha || data.content.sha !== input.sha) throw new Error(`提交 ${commitSha} 已返回，但文件 blob SHA 核验不一致；请按此提交检查仓库，勿直接重复写入`);
  return {...data, branch, verified: true, verified_commit_sha: commitSha, verified_blob_sha: verified.sha};
}

function ordinaryFile(data: any): asserts data is Params {
  if (!data || Array.isArray(data) || data.type !== "file" || data.submodule_git_url || data.target || (data.mode !== undefined && data.mode !== "100644" && data.mode !== "100755")) throw new Error("目标路径不是普通文件，拒绝修改");
  required(data, "sha");
}

async function deleteFile(p: Params): Promise<Params> {
  const repo = required(p, "repo"), path = pathValue(p), message = required(p, "message"), expectedSha = required(p, "expected_sha");
  const root = await repoPath({repo});
  const branch = branchName(optionalText(p, "branch") ?? await defaultBranch(root, false));
  const endpoint = contentsPath(root, path);
  const current = (await request("GET", endpoint, undefined, {ref: branch})).data;
  ordinaryFile(current);
  if (current.sha !== expectedSha) throw new Error("expected_sha 与目标分支当前文件 SHA 不一致；未执行删除，请重新读取后确认");
  const data = (await request("DELETE", endpoint, {message, sha: current.sha, branch})).data;
  const commitSha = data?.commit?.sha;
  const objectSha = (value: unknown): value is string => typeof value === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(value);
  if (!objectSha(commitSha)) throw new Error("GitHub 已返回删除响应，但缺少提交 SHA 或 SHA 无效，无法核验；请先查询目标仓库再决定是否重试");
  try {
    let contentsMissing = false;
    try {
      await request("GET", endpoint, undefined, {ref: commitSha});
    } catch (error) {
      if (!(error instanceof GitHubError) || error.status !== 404) throw error;
      contentsMissing = true;
    }
    if (!contentsMissing) throw new Error("该路径仍存在，删除核验失败");
    // A Contents 404 alone may reflect lost access. Require accessible,
    // immutable Git objects and prove absence in a complete parent tree.
    const commit = (await request("GET", root + "/git/commits/" + enc(commitSha))).data;
    if (!commit || Array.isArray(commit) || commit.sha !== commitSha || !objectSha(commit.tree?.sha)) throw new Error("Git commit 身份或 tree SHA 不完整/不一致，无法证明删除");
    const rootTreeSha = commit.tree.sha;
    let treeSha = rootTreeSha;
    const parts = path.split("/");
    for (let level = 0; level < parts.length; level++) {
      // No recursive query: read only each directory along the target path.
      const tree = (await request("GET", root + "/git/trees/" + enc(treeSha))).data;
      if (!tree || Array.isArray(tree) || tree.sha !== treeSha || !Array.isArray(tree.tree) || (tree.truncated !== undefined && tree.truncated !== false)) throw new Error("Git tree SHA 不一致、tree 数组不完整或已截断，无法证明删除");
      const names = new Set<string>();
      for (const item of tree.tree) {
        if (!item || Array.isArray(item) || typeof item.path !== "string" || !item.path || item.path.includes("/") || item.path.includes("\0") || item.path === "." || item.path === ".." || names.has(item.path) || !objectSha(item.sha) || !(item.type === "tree" ? item.mode === "040000" : item.type === "blob" ? ["100644", "100755", "120000"].includes(item.mode) : item.type === "commit" && item.mode === "160000")) throw new Error("Git tree 条目结构不完整、无效或重复，无法证明删除");
        names.add(item.path);
      }
      const entry = tree.tree.find((item: Params) => item.path === parts[level]);
      if (!entry) return {...data, branch, deleted: true, deleted_path: path, verified: true, verified_commit_sha: commitSha, verified_root_tree_sha: rootTreeSha, verified_parent_tree_sha: treeSha, missing_path: parts.slice(0, level + 1).join("/")};
      if (level === parts.length - 1) throw new Error("该路径仍存在于提交 tree，删除核验失败");
      if (entry.type !== "tree" || entry.mode !== "040000") throw new Error("路径祖先不是 tree，拒绝将类型变化视为已删除");
      treeSha = entry.sha;
    }
    throw new Error("未能从完整父 tree 证明目标缺失");
  } catch (error) {
    throw new Error(`GitHub 已返回提交 ${commitSha}，但按该提交核验删除时失败；写入可能已成功，请先检查此提交再决定是否重试。${String(error)}`);
  }
}

async function patchFile(p: Params): Promise<Params> {
  const repo = required(p, "repo"), path = pathValue(p), message = required(p, "message"), expectedSha = required(p, "expected_sha");
  if (typeof p.old_text !== "string" || p.old_text.length === 0) throw new Error("old_text 必须是非空字符串，按原样匹配且不去除空白");
  if (typeof p.new_text !== "string") throw new Error("new_text 必须是字符串，允许空字符串删除片段");
  const oldText = p.old_text, newText = p.new_text;
  checkSize(oldText.length);
  checkSize(newText.length);
  // Reject unpaired UTF-16 surrogates instead of silently encoding U+FFFD.
  for (const value of [oldText, newText]) {
    for (let i = 0; i < value.length; i++) {
      const unit = value.charCodeAt(i);
      if (unit >= 0xd800 && unit <= 0xdbff) {
        const next = value.charCodeAt(++i);
        if (!(next >= 0xdc00 && next <= 0xdfff)) throw new Error("替换片段必须是有效 UTF-8 文本，不能包含孤立代理字符");
      } else if (unit >= 0xdc00 && unit <= 0xdfff) throw new Error("替换片段必须是有效 UTF-8 文本，不能包含孤立代理字符");
    }
  }
  const root = await repoPath({repo});
  const branch = branchName(optionalText(p, "branch") ?? await defaultBranch(root, false));
  const current = await file({repo, path, ref: branch});
  ordinaryFile(current);
  if (current.sha !== expectedSha) throw new Error("expected_sha 与目标分支当前文件 SHA 不一致；未执行替换，请重新读取后确认");
  if (current.is_binary || typeof current.text !== "string" || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(current.text)) throw new Error("目标文件不是有效 UTF-8 文本或含二进制控制字符，拒绝对二进制内容进行替换");
  const at = current.text.indexOf(oldText);
  if (at < 0) throw new Error("old_text 在目标文件中未匹配，未执行写入");
  // Start one code unit later so overlapping occurrences are also ambiguous.
  if (current.text.indexOf(oldText, at + 1) !== -1) throw new Error("old_text 在目标文件中匹配多次（含重叠），拒绝替换");
  const content = current.text.slice(0, at) + newText + current.text.slice(at + oldText.length);
  if (content === current.text) return {unchanged: true, branch, path, sha: current.sha};
  return putFile({repo, path, message, branch, expected_sha: expectedSha, content});
}

async function commits(p: Params): Promise<Params> {
  const root = await repoPath(p), ref = optionalText(p, "ref");
  const query: Params = pick(p, ["page", "per_page"]);
  if (ref) query.sha = ref;
  if (p.path !== undefined && p.path !== null) query.path = pathValue(p, true);
  return page(root + "/commits", query);
}

async function compare(p: Params): Promise<any> {
  const root = await repoPath(p), base = required(p, "base"), head = required(p, "head");
  return (await request("GET", root + "/compare/" + enc(base) + "..." + enc(head))).data;
}

export const specs: ToolSpec[] = [
  {
    name: "status",
    description: "【只读】检查 GitHub 登录状态与配额；无令牌时仅获取公开 rate_limit，有令牌时读取 /user 验证身份。只在响应头提供时返回 scopes；可检查指定仓库访问及 permissions。不会返回令牌或令牌长度。",
    parameters: [param("repo", "string", "可选的 owner/repo 或 GitHub 仓库链接；登录后读取该仓库并返回访问状态和 permissions，省略时只检查身份与配额")]
  },
  {
    name: "search",
    description: "【只读】分页搜索 GitHub 仓库、代码、议题或提交，返回 items、page、per_page、has_next、next_page；代码搜索等能力可能需要登录。",
    parameters: [param("query", "string", "GitHub 搜索表达式，可包含 repo:、org:、language: 等限定符", true), param("kind", "string", "搜索类型：repositories、code、issues、commits；默认 repositories"), ...pagingParams, param("sort", "string", "排序字段，必须为对应搜索类型支持的值，如仓库 stars、代码 indexed、议题 updated、提交 author-date；省略使用 GitHub 默认排序"), param("order", "string", "排序方向：asc 或 desc；省略使用 GitHub 默认值")]
  },
  {
    name: "repositories",
    description: "【只读】分页列出仓库；已登录且省略 owner 时使用 /user/repos，显式指定 owner 时列出该用户的公开仓库；未登录必须提供 owner。",
    parameters: [param("owner", "string", "用户登录名；省略时列出已登录用户可访问的仓库，未配置令牌时必填"), param("type", "string", "仓库类型；登录用户支持 all、owner、public、private、member，指定 owner 时支持 all、owner、member"), param("sort", "string", "排序字段：created、updated、pushed、full_name"), param("direction", "string", "排序方向：asc 或 desc"), ...pagingParams]
  },
  {
    name: "repository",
    description: "【只读】读取仓库详情，原样返回 GitHub 仓库数据，包括默认分支、可见性及可用的权限字段。",
    parameters: [repoParam]
  },
  {
    name: "create_repository",
    description: "【写入 GitHub】创建个人或组织仓库，需要令牌及创建权限；默认创建私有仓库并初始化 README。",
    parameters: [param("name", "string", "新仓库名称，不能包含 owner/ 前缀", true), param("description", "string", "仓库描述，允许空字符串"), param("private", "boolean", "是否为私有仓库，默认 true"), param("org", "string", "可选组织登录名；提供时在该组织创建，否则在当前登录用户下创建"), param("auto_init", "boolean", "是否初始化 README 并生成初始提交，默认 true")]
  },
  {
    name: "branches",
    description: "【只读】分页读取仓库分支列表，保留每个分支的提交 SHA 和保护状态。",
    parameters: [repoParam, ...pagingParams]
  },
  {
    name: "create_branch",
    description: "【写入 GitHub】先读取起点分支的 Git 引用 SHA，再创建 refs/heads/branch；起点不存在或无权限会直接报错，不会在 404 后自动更换起点。",
    parameters: [repoParam, param("branch", "string", "新分支名称，支持 feature/name 等合法 Git 分支名", true), param("from", "string", "起点分支名称；省略时优先使用工作台 default_branch，否则读取仓库 default_branch；不自动回退 main/master")]
  },
  {
    name: "tree",
    description: "【只读】读取 Git 目录树，默认递归；保留 truncated，返回被截断时会明确附带 warning，截断结果不能作为完整清单。",
    parameters: [repoParam, param("ref", "string", "分支、标签、提交 SHA 或 tree SHA；省略优先工作台 default_branch，否则读取仓库默认分支；可用子目录 tree SHA 分段查询"), param("recursive", "boolean", "是否递归读取，默认 true；false 时仅返回当前树的一层")]
  },
  {
    name: "file",
    description: "【读取 GitHub；可写入本地】读取文件或目录；目录返回 items，文件最多 8 MiB，必要时按 SHA 读取 Git blob，提供 text 和 is_binary，含 NUL 或无效 UTF-8 的二进制内容不会作为文本解码。提供 destination 时按原始字节落盘并拒绝覆盖已有路径；不使用图片 OCR。",
    parameters: [repoParam, param("path", "string", "仓库文件或目录相对路径；空字符串表示仓库根目录，保留空格、# 和中文", true), param("ref", "string", "可选分支、标签或提交 SHA；省略使用仓库默认分支"), param("destination", "string", "可选的本地 VFS 输出文件路径；只支持文件，目标已存在时拒绝覆盖")]
  },
  {
    name: "put_file",
    description: "【写入 GitHub】创建或更新单个文件，最多 8 MiB；content 与 local_path 必须二选一，支持空文本与原始二进制文件。显式传递实际目标分支，自动读取现有 blob SHA 防止并发覆盖，并按返回的 commit SHA 再次读取以核验 blob SHA。",
    parameters: [repoParam, param("path", "string", "目标仓库文件相对路径，逐段编码以保留 #、中文和空格", true), param("content", "string", "可选 UTF-8 文本，允许空字符串文件；与 local_path 互斥"), param("local_path", "string", "可选本地 VFS 文件路径，按原始字节读取；与 content 互斥，支持二进制文件"), param("branch", "string", "目标分支；省略时读取仓库 default_branch，并在写请求中显式传递"), param("message", "string", "非空 Git 提交说明", true), param("expected_sha", "string", "可选的预期当前文件 blob SHA；提供后必须与目标分支现有文件一致，文件不存在或 SHA 不一致均拒绝写入")]
  },
  {
    name: "delete_file",
    description: "【删除 GitHub 文件】仅删除普通文件，expected_sha 必须与目标分支当前 SHA 严格一致；显式分支执行 Contents DELETE。写后须 Contents 404，并按返回 SHA 核对 Git commit 身份，再沿路径逐级读取非递归 tree；每层 SHA 相符、数组完整且未截断，仅完整父 tree 证明目标或祖先缺失才返回 deleted/verified。非 tree 祖先、目标仍在、权限或读取失败均报核验失败，须先核对已返回提交；不会强推或改写历史。",
    parameters: [{...repoParam, required: true}, param("path", "string", "仓库文件相对路径，逐段编码以保留 #、中文和空格", true), param("message", "string", "非空 Git 提交说明", true), param("expected_sha", "string", "必填的预期当前文件 blob SHA；不一致或文件不存在时拒绝删除", true), param("branch", "string", "目标分支；省略读取仓库实际 default_branch，读写均显式使用此分支")]
  },
  {
    name: "patch_file",
    description: "【写入 GitHub】对最多 8 MiB 的严格 UTF-8 普通文本作一次 literal 唯一片段替换；含 NUL、无效 UTF-8、未匹配或重复（含重叠）均拒绝。保留 CRLF 和 $& 等原样文本；无变化返回 unchanged。复用 put_file 的 expected_sha 并发保护与提交后核验。",
    parameters: [{...repoParam, required: true}, param("path", "string", "仓库文件相对路径，保留 #、中文和空格", true), param("old_text", "string", "非空、全文件仅一次出现的原始片段，不去除空白，不支持正则或模糊匹配", true), param("new_text", "string", "原样插入的替换文本，允许空字符串删除片段；不解释 $& 等替换符", true), param("message", "string", "非空 Git 提交说明", true), param("expected_sha", "string", "必填的预期当前文件 blob SHA；读取与写入前均核对，变化即拒绝覆盖", true), param("branch", "string", "目标分支；省略读取仓库实际 default_branch，读取与 put_file 始终使用同一显式分支")]
  },
  {
    name: "commits",
    description: "【只读】分页读取仓库提交记录，将 ref 映射到 GitHub 的 sha 查询参数，可按仓库路径筛选。",
    parameters: [repoParam, param("ref", "string", "起始分支、标签或提交 SHA；省略使用仓库默认分支"), param("path", "string", "可选仓库相对路径，仅返回影响该文件或目录的提交"), ...pagingParams]
  },
  {
    name: "compare",
    description: "【只读】比较 base 与 head，原样返回 GitHub 比较结果，包括状态、领先/落后数量、提交与文件差异；条目数量受 GitHub Compare API 限制。",
    parameters: [repoParam, param("base", "string", "基准分支、标签或提交 SHA；跨 fork 可使用 owner:branch", true), param("head", "string", "目标分支、标签或提交 SHA；跨 fork 可使用 owner:branch", true)]
  }
];

export const handlers: Handlers = {
  status,
  search,
  repositories,
  repository,
  create_repository: createRepository,
  branches,
  create_branch: createBranch,
  tree,
  file,
  put_file: putFile,
  delete_file: deleteFile,
  patch_file: patchFile,
  commits,
  compare
};