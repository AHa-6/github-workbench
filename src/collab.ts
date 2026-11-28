import { Params, ToolSpec, Handlers, param, required, arr, repoParam, pagingParams, branchName } from "./shared";
import { request, page, repoPath } from "./client";

function present(p: Params, key: string): boolean { return p[key] !== undefined; }

function positiveNumber(p: Params, key: string): number {
  if (!present(p, key) || p[key] === null || p[key] === "") throw new Error(`请提供 ${key}`);
  const value = Number(p[key]);
  if (!Number.isSafeInteger(value) || value < 1 || value > 2147483647) throw new Error(`${key} 必须是 1 到 2147483647 的整数`);
  return value;
}

// Global object ids (comments, releases, assets) are not per-repo numbers and are
// already larger than int32, so they must be validated against the safe-integer
// range instead of the issue/PR number ceiling.
function objectId(p: Params, key: string): number {
  if (!present(p, key) || p[key] === null || p[key] === "") throw new Error(`响应缺少 ${key}`);
  const value = Number(p[key]);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`响应中的 ${key} 不是正的安全整数`);
  return value;
}

function optionalNumber(p: Params, key: string, nullable = false): number | null | undefined {
  if (!present(p, key)) return undefined;
  if (p[key] === null && nullable) return null;
  if (p[key] === null || p[key] === "") throw new Error(`${key} 必须是正整数${nullable ? "或 null" : ""}`);
  const value = Number(p[key]);
  if (!Number.isSafeInteger(value) || value < 1 || value > 2147483647) throw new Error(`${key} 必须是 1 到 2147483647 的整数`);
  return value;
}

function textValue(p: Params, key: string, options: {nullable?: boolean; nonempty?: boolean; trim?: boolean} = {}): string | null | undefined {
  if (!present(p, key)) return undefined;
  const value = p[key];
  if (value === null && options.nullable) return null;
  if (typeof value !== "string") throw new Error(`${key} 必须是字符串${options.nullable ? "或 null" : ""}`);
  if (options.nonempty && !value.trim()) throw new Error(`${key} 不能为空`);
  return options.trim ? value.trim() : value;
}

function choice(p: Params, key: string, values: string[], nullable = false): string | null | undefined {
  const value = textValue(p, key, {nullable, nonempty: true, trim: true});
  if (value !== undefined && value !== null && !values.includes(value)) throw new Error(`${key} 仅支持 ${values.join("、")}`);
  return value;
}

function optionalBoolean(p: Params, key: string): boolean | undefined {
  if (!present(p, key)) return undefined;
  const value = p[key];
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  throw new Error(`${key} 必须为 true 或 false`);
}

function arrayValue(p: Params, key: string): any[] | undefined {
  if (!present(p, key)) return undefined;
  if (p[key] === null || p[key] === "") throw new Error(`${key} 必须是数组或 JSON 数组`);
  return arr(p, key);
}

function stringArray(p: Params, key: string): string[] | undefined {
  const values = arrayValue(p, key);
  if (values === undefined) return undefined;
  return values.map((value, index) => {
    if (typeof value !== "string" || !value.trim()) throw new Error(`${key}[${index}] 必须是非空字符串`);
    return value.trim();
  });
}

function requiredTitle(p: Params): string { return required(p, "title"); }

function expectObject(data: any, label: string): Params {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(`${label}返回结构不符`);
  return data;
}

function returnedNumber(data: any, label: string): number {
  const number = data?.number;
  if (!Number.isSafeInteger(number) || number < 1) throw new Error(`${label}已返回写入响应，但缺少编号；请先读取目标状态再决定是否重试`);
  return number;
}

function assertVerified(actual: Params, expected: Params, label: string): void {
  for (const key of Object.keys(expected)) {
    let value = actual[key];
    let expectedValue = expected[key];
    if (key === "labels" || key === "assignees") {
      const entries = Array.isArray(value) ? value : [];
      value = entries.map(item => typeof item === "string" ? item : item?.name ?? item?.login).filter((item: any) => typeof item === "string").sort();
      if (JSON.stringify(value) !== JSON.stringify([...expectedValue].sort())) throw new Error(`${label}写入后 ${key} 核验失败；请读取目标状态，不要直接重试`);
      continue;
    }
    if (key === "milestone") value = value && typeof value === "object" ? value.number : value;
    if (key === "head") {
      value = actual.head?.ref;
      expectedValue = String(expectedValue).split(":").pop();
    }
    if (key === "base") value = actual.base?.ref;
    if (value !== expectedValue) throw new Error(`${label}写入后 ${key} 核验失败；请读取目标状态，不要直接重试`);
  }
}

function issueFields(p: Params, create: boolean): Params {
  const body: Params = {};
  if (create) body.title = requiredTitle(p);
  else {
    const title = textValue(p, "title", {nonempty: true, trim: true});
    if (title !== undefined) body.title = title;
  }

  const description = textValue(p, "body", {nullable: true});
  if (description !== undefined) body.body = description;
  if (!create) {
    const state = choice(p, "state", ["open", "closed"]);
    if (state !== undefined) body.state = state;
    const stateReason = choice(p, "state_reason", ["completed", "not_planned", "reopened"], true);
    if (stateReason !== undefined) body.state_reason = stateReason;
  }
  const labels = stringArray(p, "labels");
  if (labels !== undefined) body.labels = labels;
  const assignees = stringArray(p, "assignees");
  if (assignees !== undefined) body.assignees = assignees;
  const milestone = optionalNumber(p, "milestone", true);
  if (milestone !== undefined) body.milestone = milestone;

  if (!create && Object.keys(body).length === 0) throw new Error("至少提供一个要更新的议题字段");
  return body;
}

function pullHead(value: string): string {
  const parts = value.trim().split(":");
  if (parts.length === 1) return branchName(parts[0]);
  if (parts.length !== 2 || !/^[A-Za-z0-9_.-]+$/.test(parts[0])) throw new Error("head 应为分支名或 owner:branch");
  return parts[0] + ":" + branchName(parts[1]);
}

function pullFields(p: Params, create: boolean): Params {
  const body: Params = {};
  if (create) {
    body.title = requiredTitle(p);
    const head = textValue(p, "head", {nonempty: true, trim: true});
    const base = textValue(p, "base", {nonempty: true, trim: true});
    if (!head || !base) throw new Error("请提供 head 和 base");
    body.head = pullHead(head);
    body.base = branchName(base);
  } else {
    const title = textValue(p, "title", {nonempty: true, trim: true});
    if (title !== undefined) body.title = title;
    const base = textValue(p, "base", {nonempty: true, trim: true});
    if (base !== undefined && base !== null) body.base = branchName(base);
    const state = choice(p, "state", ["open", "closed"]);
    if (state !== undefined) body.state = state;
    const maintainer = optionalBoolean(p, "maintainer_can_modify");
    if (maintainer !== undefined) body.maintainer_can_modify = maintainer;
  }

  const description = textValue(p, "body", {nullable: true});
  if (description !== undefined) body.body = description;
  if (create) {
    const draft = optionalBoolean(p, "draft");
    if (draft !== undefined) body.draft = draft;
    const maintainer = optionalBoolean(p, "maintainer_can_modify");
    if (maintainer !== undefined) body.maintainer_can_modify = maintainer;
  }
  if (!create && Object.keys(body).length === 0) throw new Error("至少提供一个要更新的拉取请求字段");
  return body;
}

function reviewComments(p: Params): Params[] | undefined {
  const comments = arrayValue(p, "comments");
  if (comments === undefined) return undefined;
  return comments.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`comments[${index}] 必须是对象`);
    if (typeof item.path !== "string" || !item.path.trim()) throw new Error(`comments[${index}].path 必填`);
    if (typeof item.body !== "string" || !item.body.trim()) throw new Error(`comments[${index}].body 必填`);
    const result: Params = {path: item.path, body: item.body};
    for (const key of ["position", "line", "start_line"]) {
      if (item[key] === undefined) continue;
      const value = Number(item[key]);
      if (!Number.isSafeInteger(value) || value < 1) throw new Error(`comments[${index}].${key} 必须是正整数`);
      result[key] = value;
    }
    for (const key of ["side", "start_side"]) {
      if (item[key] === undefined) continue;
      if (item[key] !== "LEFT" && item[key] !== "RIGHT") throw new Error(`comments[${index}].${key} 仅支持 LEFT 或 RIGHT`);
      result[key] = item[key];
    }
    if (item.subject_type !== undefined) {
      if (item.subject_type !== "file" && item.subject_type !== "line") throw new Error(`comments[${index}].subject_type 仅支持 file 或 line`);
      result.subject_type = item.subject_type;
    }
    if (result.position === undefined && result.line === undefined) throw new Error(`comments[${index}] 必须提供 position 或 line`);
    return result;
  });
}

function listQuery(p: Params, fields: {state?: string[]; sort?: string[]; direction?: string[]} = {}): Params {
  const query: Params = {};
  if (fields.state) {
    const value = choice(p, "state", fields.state);
    if (value !== undefined) query.state = value;
  }
  if (fields.sort) {
    const value = choice(p, "sort", fields.sort);
    if (value !== undefined) query.sort = value;
  }
  if (fields.direction) {
    const value = choice(p, "direction", fields.direction);
    if (value !== undefined) query.direction = value;
  }
  for (const key of ["since", "creator", "assignee", "mentioned", "head", "base"]) {
    if (p[key] === undefined) continue;
    const value = textValue(p, key, {nonempty: true, trim: true});
    if (value !== undefined) query[key] = value;
  }
  const labels = stringArray(p, "labels");
  if (labels !== undefined) query.labels = labels.join(",");
  if (p.page !== undefined) query.page = p.page;
  if (p.per_page !== undefined) query.per_page = p.per_page;
  return query;
}

async function issues(p: Params): Promise<Params> {
  const query = listQuery(p, {state: ["open", "closed", "all"], sort: ["created", "updated", "comments"], direction: ["asc", "desc"]});
  const result = await page((await repoPath(p)) + "/issues", query);
  // GitHub's /issues endpoint also includes pull requests.
  result.items = result.items.filter((item: Params) => !item?.pull_request);
  return result;
}

async function issue(p: Params): Promise<any> {
  const number = positiveNumber(p, "issue_number");
  return (await request("GET", (await repoPath(p)) + `/issues/${number}`)).data;
}

async function createIssue(p: Params): Promise<any> {
  const body = issueFields(p, true), root = await repoPath(p);
  const written = expectObject((await request("POST", root + "/issues", body)).data, "议题创建");
  const number = returnedNumber(written, "议题创建");
  const verified = expectObject((await request("GET", `${root}/issues/${number}`)).data, "议题核验");
  if (verified.number !== number) throw new Error("议题创建后编号核验失败；请读取列表，不要直接重试");
  assertVerified(verified, body, "议题");
  return {...verified, verified: true};
}

async function updateIssue(p: Params): Promise<any> {
  const number = positiveNumber(p, "issue_number"), body = issueFields(p, false), root = await repoPath(p);
  await request("PATCH", `${root}/issues/${number}`, body);
  const verified = expectObject((await request("GET", `${root}/issues/${number}`)).data, "议题核验");
  if (verified.number !== number) throw new Error("议题更新后编号核验失败；请读取目标状态，不要直接重试");
  assertVerified(verified, body, "议题");
  return {...verified, verified: true};
}

async function comments(p: Params): Promise<Params> {
  const number = positiveNumber(p, "issue_number");
  return page((await repoPath(p)) + `/issues/${number}/comments`, listQuery(p));
}

async function addComment(p: Params): Promise<any> {
  const number = positiveNumber(p, "issue_number"), body = textValue(p, "body", {nonempty: true});
  if (body === undefined || body === null) throw new Error("请提供 body");
  const root = await repoPath(p);
  const written = expectObject((await request("POST", `${root}/issues/${number}/comments`, {body})).data, "评论创建");
  // Comment ids are global database ids, not per-repo numbers, and they already
  // exceed the int32 ceiling used for issue/PR numbers (e.g. 6656807519), so the
  // positiveNumber() bound would reject valid responses. Use a safe-integer check.
  const id = objectId(written, "id");
  const verified = expectObject((await request("GET", `${root}/issues/comments/${id}`)).data, "评论核验");
  if (verified.id !== id || verified.body !== body) throw new Error("评论创建后核验失败；请读取讨论，不要直接重试");
  return {...verified, verified: true};
}

async function pulls(p: Params): Promise<Params> {
  const query = listQuery(p, {state: ["open", "closed", "all"], sort: ["created", "updated", "popularity", "long-running"], direction: ["asc", "desc"]});
  return page((await repoPath(p)) + "/pulls", query);
}

async function pull(p: Params): Promise<any> {
  const number = positiveNumber(p, "pull_number");
  return (await request("GET", (await repoPath(p)) + `/pulls/${number}`)).data;
}

async function createPull(p: Params): Promise<any> {
  const body = pullFields(p, true), root = await repoPath(p);
  const written = expectObject((await request("POST", root + "/pulls", body)).data, "拉取请求创建");
  const number = returnedNumber(written, "拉取请求创建");
  const verified = expectObject((await request("GET", `${root}/pulls/${number}`)).data, "拉取请求核验");
  if (verified.number !== number) throw new Error("拉取请求创建后编号核验失败；请读取列表，不要直接重试");
  assertVerified(verified, body, "拉取请求");
  return {...verified, verified: true};
}

async function updatePull(p: Params): Promise<any> {
  const number = positiveNumber(p, "pull_number"), body = pullFields(p, false), root = await repoPath(p);
  await request("PATCH", `${root}/pulls/${number}`, body);
  const verified = expectObject((await request("GET", `${root}/pulls/${number}`)).data, "拉取请求核验");
  if (verified.number !== number) throw new Error("拉取请求更新后编号核验失败；请读取目标状态，不要直接重试");
  assertVerified(verified, body, "拉取请求");
  return {...verified, verified: true};
}

async function reviews(p: Params): Promise<Params> {
  const number = positiveNumber(p, "pull_number");
  return page((await repoPath(p)) + `/pulls/${number}/reviews`, listQuery(p));
}

async function reviewPull(p: Params): Promise<any> {
  const number = positiveNumber(p, "pull_number"), body: Params = {};
  const text = textValue(p, "body", {nullable: true});
  if (text !== undefined) body.body = text;
  const event = choice(p, "event", ["APPROVE", "REQUEST_CHANGES", "COMMENT"]);
  if (event !== undefined) body.event = event;
  const commit = textValue(p, "commit_id", {nonempty: true, trim: true});
  if (commit !== undefined) body.commit_id = commit;
  const inline = reviewComments(p);
  if (inline !== undefined) body.comments = inline;
  if (body.event === undefined && body.body === undefined && (!body.comments || body.comments.length === 0)) {
    throw new Error("请至少提供 event、body 或非空 comments");
  }
  const root = await repoPath(p), endpoint = `${root}/pulls/${number}/reviews`;
  const written = expectObject((await request("POST", endpoint, body)).data, "审查提交");
  // Review ids are global ids as well; int32 bounds would reject valid values.
  const id = objectId(written, "id");
  const verified = expectObject((await request("GET", `${endpoint}/${id}`)).data, "审查核验");
  if (verified.id !== id || (verified.pull_request_url && !String(verified.pull_request_url).endsWith(`/pulls/${number}`))) {
    throw new Error("审查提交后核验失败；请读取审查列表，不要直接重试");
  }
  return {...verified, verified: true};
}

async function mergePull(p: Params): Promise<any> {
  const number = positiveNumber(p, "pull_number"), expected = required(p, "expected_head_sha"), root = await repoPath(p);
  const body: Params = {sha: expected};
  const method = choice(p, "merge_method", ["merge", "squash", "rebase"]);
  if (method !== undefined) body.merge_method = method;
  const title = textValue(p, "commit_title", {nonempty: true});
  if (title !== undefined) body.commit_title = title;
  const message = textValue(p, "commit_message");
  if (message !== undefined) body.commit_message = message;
  const readPath = `${root}/pulls/${number}`;
  const before = expectObject((await request("GET", readPath)).data, "拉取请求");
  if (typeof before.head?.sha !== "string" || before.head.sha.toLowerCase() !== expected.toLowerCase()) {
    throw new Error("expected_head_sha 与拉取请求当前 head SHA 不一致；未执行合并，请重新读取并确认");
  }
  const written = expectObject((await request("PUT", `${root}/pulls/${number}/merge`, body)).data, "合并");
  if (written.merged !== true) throw new Error("GitHub 未确认合并成功；请读取拉取请求状态，不要直接重试");
  const verified = expectObject((await request("GET", readPath)).data, "合并核验");
  if (verified.merged !== true) throw new Error("合并响应成功但 GET 核验未显示 merged；请读取目标状态，不要直接重试");
  return {...written, pull: verified, verified: true};
}

export const specs: ToolSpec[] = [
  {name: "issues", description: "【只读】分页读取仓库议题；校验 state、sort、direction 和 labels。GitHub 响应中的拉取请求条目会过滤。", parameters: [repoParam, param("state", "string", "状态：open、closed 或 all"), param("sort", "string", "排序：created、updated 或 comments"), param("direction", "string", "方向：asc 或 desc"), param("labels", "array", "可选标签字符串数组，也可传 JSON 数组字符串"), ...pagingParams]},
  {name: "issue", description: "【只读】读取单个议题；issue_number 必填，不会缺失时默认为1。", parameters: [repoParam, param("issue_number", "number", "议题编号，必须为正整数", true)]},
  {name: "create_issue", description: "【写入 GitHub】创建议题，成功后 GET 核验；写请求不会自动重试。", parameters: [repoParam, param("title", "string", "非空议题标题", true), param("body", "string", "议题正文；允许空字符串或 null"), param("labels", "array", "标签字符串数组或 JSON 数组字符串"), param("assignees", "array", "用户登录名数组或 JSON 数组字符串"), param("milestone", "number", "可选正整数里程碑编号")]},
  {name: "update_issue", description: "【写入 GitHub】更新议题；至少传一个字段。body 和 milestone 可传 null 清除，空字符串及空数组会保留；成功后 GET 核验且不重试。", parameters: [repoParam, param("issue_number", "number", "议题编号，必须为正整数", true), param("title", "string", "非空标题"), param("body", "string", "正文；支持空字符串或 null"), param("state", "string", "open 或 closed"), param("state_reason", "string", "completed、not_planned、reopened 或 null"), param("labels", "array", "标签字符串数组；空数组清空标签"), param("assignees", "array", "用户登录名数组；空数组清空指派"), param("milestone", "number", "里程碑正整数或 null")]},
  {name: "comments", description: "【只读】分页读取议题或拉取请求的讨论评论。", parameters: [repoParam, param("issue_number", "number", "议题或拉取请求编号，必须为正整数", true), ...pagingParams]},
  {name: "add_comment", description: "【写入 GitHub】向议题或拉取请求添加通用讨论评论；成功后按评论 ID GET 核验，不重试。", parameters: [repoParam, param("issue_number", "number", "议题或拉取请求编号，必须为正整数", true), param("body", "string", "非空评论正文", true)]},
  {name: "pulls", description: "【只读】分页读取拉取请求。", parameters: [repoParam, param("state", "string", "状态：open、closed 或 all"), param("head", "string", "可选 owner:branch 筛选"), param("base", "string", "可选目标分支筛选"), param("sort", "string", "created、updated、popularity 或 long-running"), param("direction", "string", "asc 或 desc"), ...pagingParams]},
  {name: "pull", description: "【只读】读取单个拉取请求；pull_number 必填，不会缺失时默认为1。", parameters: [repoParam, param("pull_number", "number", "拉取请求编号，必须为正整数", true)]},
  {name: "create_pull", description: "【写入 GitHub】创建拉取请求，支持保留 draft=false；成功后 GET 核验，不重试。", parameters: [repoParam, param("title", "string", "非空标题", true), param("head", "string", "来源分支或 owner:branch", true), param("base", "string", "目标分支", true), param("body", "string", "正文；允许空字符串或 null"), param("draft", "boolean", "是否草稿，显式 false 会保留"), param("maintainer_can_modify", "boolean", "是否允许维护者修改，显式 false 会保留")]},
  {name: "update_pull", description: "【写入 GitHub】更新拉取请求；至少传一个字段。body 可传 null，布尔 false 会保留；成功后 GET 核验，不重试。", parameters: [repoParam, param("pull_number", "number", "拉取请求编号，必须为正整数", true), param("title", "string", "非空标题"), param("body", "string", "正文；支持空字符串或 null"), param("state", "string", "open 或 closed"), param("base", "string", "目标分支"), param("maintainer_can_modify", "boolean", "显式 false 会保留")]},
  {name: "reviews", description: "【只读】分页读取拉取请求审查，使用 /pulls/{number}/reviews。", parameters: [repoParam, param("pull_number", "number", "拉取请求编号，必须为正整数", true), ...pagingParams]},
  {name: "review_pull", description: "【写入 GitHub】提交拉取请求审查及可选行内评论；成功后按审查 ID GET 核验，不重试。", parameters: [repoParam, param("pull_number", "number", "拉取请求编号，必须为正整数", true), param("event", "string", "APPROVE、REQUEST_CHANGES 或 COMMENT"), param("body", "string", "审查正文；允许空字符串或 null"), param("commit_id", "string", "可选审查提交 SHA"), param("comments", "array", "行内评论对象数组或 JSON 数组字符串；对象需含 path、body 和 position 或 line")]},
  {name: "merge_pull", description: "【写入 GitHub】按 expected_head_sha 条件合并；先 GET 比对 head SHA，PUT merge 携带 sha，再 GET 核验 merged；不重试。", parameters: [repoParam, param("pull_number", "number", "拉取请求编号，必须为正整数", true), param("expected_head_sha", "string", "必填当前 head 提交 SHA，用于防止合并已变化的分支", true), param("merge_method", "string", "merge、squash 或 rebase"), param("commit_title", "string", "可选合并提交标题"), param("commit_message", "string", "可选合并提交正文")]}
];

export const handlers: Handlers = {
  issues,
  issue,
  create_issue: createIssue,
  update_issue: updateIssue,
  comments,
  add_comment: addComment,
  pulls,
  pull,
  create_pull: createPull,
  update_pull: updatePull,
  reviews,
  review_pull: reviewPull,
  merge_pull: mergePull,
  // Existing hub.ts invokes these two names through github.invoke.
  pull_requests: pulls,
  create_pull_request: createPull
};