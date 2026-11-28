"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const path = require("node:path").posix;

const codec = require("../dist/codec.js");
const ignore = require("../dist/ignore.js");
const client = require("../dist/client.js");
const upload = require("../dist/upload.js");

function gitSha(type, bytes) {
  return crypto.createHash("sha1").update(Buffer.concat([Buffer.from(`${type} ${bytes.length}\0`), bytes])).digest("hex");
}

function blob(bytes) { return gitSha("blob", Buffer.from(bytes)); }
function asBuffer(value) { return Buffer.isBuffer(value) ? Buffer.from(value) : Buffer.from(String(value)); }
function response(statusCode, data, headers = {}) {
  return {statusCode, content: data === undefined ? "" : JSON.stringify(data), headers};
}

class MemoryVfs {
  constructor(files = {}) {
    this.files = new Map();
    this.executables = new Set();
    this.directories = new Set(["/"]);
    for (const [name, value] of Object.entries(files)) this.put(path.join("/workspace", name), value);
  }

  normalize(name) { return path.normalize(name.startsWith("/") ? name : "/" + name); }

  put(name, value) {
    const absolute = this.normalize(name);
    let current = path.dirname(absolute);
    while (current && current !== "/") {
      this.directories.add(current);
      current = path.dirname(current);
    }
    this.files.set(absolute, asBuffer(value));
  }

  host() {
    return {
      exists: async name => {
        const absolute = this.normalize(name);
        if (this.directories.has(absolute)) return {exists: true, isDirectory: true, size: 0};
        const bytes = this.files.get(absolute);
        return bytes ? {exists: true, isDirectory: false, size: bytes.length} : {exists: false, isDirectory: false, size: 0};
      },
      info: async name => {
        const absolute = this.normalize(name);
        if (this.directories.has(absolute)) return {fileType: "directory", permissions: "rwx", size: 0};
        const bytes = this.files.get(absolute);
        if (!bytes) throw new Error(`missing VFS path: ${absolute}`);
        return {fileType: "file", permissions: this.executables.has(absolute) ? "rwx" : "rw-", size: bytes.length};
      },
      list: async name => {
        const absolute = this.normalize(name);
        if (!this.directories.has(absolute)) throw new Error(`not a VFS directory: ${absolute}`);
        const entries = new Map();
        for (const dir of this.directories) {
          if (dir !== absolute && path.dirname(dir) === absolute) entries.set(path.basename(dir), {name: path.basename(dir), isDirectory: true, permissions: "rwx", size: 0});
        }
        for (const [file, bytes] of this.files) {
          if (path.dirname(file) === absolute) entries.set(path.basename(file), {name: path.basename(file), isDirectory: false, permissions: this.executables.has(file) ? "rwx" : "rw-", size: bytes.length});
        }
        return {entries: [...entries.values()]};
      },
      readBinary: async name => {
        const bytes = this.files.get(this.normalize(name));
        if (!bytes) throw new Error(`missing VFS file: ${name}`);
        return {contentBase64: bytes.toString("base64"), size: bytes.length};
      }
    };
  }
}

class MemoryGitHub {
  constructor(initialFiles = {}, options = {}) {
    this.files = new Map();
    this.blobs = new Map();
    this.trees = new Map();
    this.treeNodes = new Map();
    this.commits = new Map();
    this.ref = null;
    this.otherRefs = new Map();
    this.branch = "main";
    this.sequence = 0;
    this.requests = [];
    this.writeRequests = [];
    this.postCommitCalls = 0;
    this.refUpdateCalls = 0;
    this.truncateNextRecursive = false;
    this.emptyRefStatus = options.emptyRefStatus || 409;
    for (const [name, value] of Object.entries(initialFiles)) this.setFile(this.files, name, value);
    if (this.files.size) this.ref = this.createCommit(this.createTree(this.files), null);
  }

  setFile(map, name, value, mode = "100644") {
    const bytes = asBuffer(value), sha = blob(bytes);
    const item = {bytes, sha, mode, type: "blob"};
    map.set(name, item);
    this.blobs.set(sha, item);
  }

  createTree(files) {
    const sha = `tree-${++this.sequence}`;
    const snapshot = new Map([...files].map(([name, item]) => [name, {...item, bytes: Buffer.from(item.bytes)}]));
    this.trees.set(sha, snapshot);
    this.treeNodes.set(sha, {snapshot, prefix: ""});
    return sha;
  }

  createCommit(tree, parent) {
    const sha = `commit-${++this.sequence}`;
    this.commits.set(sha, {sha, tree: {sha: tree}, parent, snapshot: new Map(this.trees.get(tree))});
    return sha;
  }

  advance(filesToAdd) {
    const next = new Map(this.files);
    for (const [name, value] of Object.entries(filesToAdd)) this.setFile(next, name, value);
    this.ref = this.createCommit(this.createTree(next), this.ref);
    this.files = next;
  }

  nodeFor(snapshot, prefix) {
    const sha = `tree-${++this.sequence}`;
    this.treeNodes.set(sha, {snapshot, prefix});
    return sha;
  }

  entriesFor(node, recursive) {
    const entries = new Map();
    for (const [fullPath, item] of node.snapshot) {
      if (node.prefix && !fullPath.startsWith(node.prefix + "/")) continue;
      const relative = node.prefix ? fullPath.slice(node.prefix.length + 1) : fullPath;
      const parts = relative.split("/");
      if (parts.length === 1) {
        entries.set(relative, {path: relative, sha: item.sha, mode: item.mode, type: "blob", size: item.bytes.length});
        continue;
      }
      const max = recursive ? parts.length - 1 : 1;
      for (let length = 1; length <= max; length++) {
        const dirRelative = parts.slice(0, length).join("/");
        if (!entries.has(dirRelative)) {
          const prefix = node.prefix ? `${node.prefix}/${dirRelative}` : dirRelative;
          entries.set(dirRelative, {path: dirRelative, sha: this.nodeFor(node.snapshot, prefix), mode: "040000", type: "tree"});
        }
      }
      if (recursive) entries.set(relative, {path: relative, sha: item.sha, mode: item.mode, type: "blob", size: item.bytes.length});
    }
    return [...entries.values()].sort((a, b) => a.path.localeCompare(b.path));
  }

  isAncestor(ancestor, descendant) {
    const seen = new Set();
    for (let sha = descendant; sha && !seen.has(sha); sha = this.commits.get(sha)?.parent) {
      if (sha === ancestor) return true;
      seen.add(sha);
    }
    return false;
  }

  async handle(request) {
    const url = new URL(request.url);
    const body = request.body ? JSON.parse(request.body) : undefined;
    this.requests.push({method: request.method, url: url.toString(), pathname: url.pathname, body});
    if (request.method !== "GET" && request.method !== "HEAD") this.writeRequests.push(this.requests[this.requests.length - 1]);
    const segments = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (segments.length < 3 || segments[0] !== "repos" || segments[1] !== "owner" || segments[2] !== "repo") return response(404, {message: "Not Found"});
    const tail = segments.slice(3), method = request.method;

    if (method === "GET" && tail.length === 0) return response(200, {default_branch: this.branch});
    if (method === "GET" && tail[0] === "branches") return response(200, this.ref ? [{name: this.branch}] : []);
    if (method === "GET" && tail[0] === "git" && tail[1] === "matching-refs") {
      const refs = [...this.otherRefs];
      if (this.ref) refs.push([`refs/heads/${this.branch}`, this.ref]);
      return response(200, refs.map(([ref, sha]) => ({ref, object: {sha, type: "commit"}})));
    }
    if (method === "GET" && tail[0] === "git" && tail[1] === "ref" && tail[2] === "heads") {
      const branch = tail.slice(3).join("/");
      if (this.ref && branch === this.branch) return response(200, {object: {sha: this.ref}});
      return response(this.ref ? 404 : this.emptyRefStatus, {message: this.ref ? "Reference not found" : "Git Repository is empty"});
    }
    if (method === "GET" && tail[0] === "git" && tail[1] === "commits") {
      const commit = this.commits.get(tail[2]);
      return commit ? response(200, {sha: commit.sha, tree: commit.tree, parents: commit.parent ? [{sha: commit.parent}] : []}) : response(404, {message: "Not Found"});
    }
    if (method === "GET" && tail[0] === "git" && tail[1] === "trees") {
      const node = this.treeNodes.get(tail[2]);
      if (!node) return response(404, {message: "Tree not found"});
      const recursive = url.searchParams.get("recursive") === "1";
      if (recursive && this.truncateNextRecursive) {
        this.truncateNextRecursive = false;
        return response(200, {sha: tail[2], tree: [], truncated: true});
      }
      return response(200, {sha: tail[2], tree: this.entriesFor(node, recursive), truncated: false});
    }
    if (method === "GET" && tail[0] === "contents") {
      const name = tail.slice(1).join("/"), ref = url.searchParams.get("ref");
      const item = (this.commits.get(ref)?.snapshot || this.files).get(name);
      return item ? response(200, {name: path.basename(name), path: name, sha: item.sha, size: item.bytes.length}) : response(404, {message: "Not Found"});
    }
    if (method === "POST" && tail[0] === "git" && tail[1] === "blobs") {
      const bytes = Buffer.from(body.content, "base64"), sha = blob(bytes);
      this.blobs.set(sha, {bytes, sha, mode: "100644", type: "blob"});
      return response(201, {sha});
    }
    if (method === "POST" && tail[0] === "git" && tail[1] === "trees") {
      const next = new Map(this.trees.get(body.base_tree) || []);
      for (const entry of body.tree) {
        if (entry.sha === null) next.delete(entry.path);
        else {
          const item = this.blobs.get(entry.sha);
          if (!item) return response(422, {message: `Unknown blob ${entry.sha}`});
          next.set(entry.path, {...item, mode: entry.mode});
        }
      }
      const sha = this.createTree(next);
      return response(201, {sha, tree: this.entriesFor(this.treeNodes.get(sha), true), truncated: false});
    }
    if (method === "POST" && tail[0] === "git" && tail[1] === "commits") {
      this.postCommitCalls++;
      const parent = body.parents && body.parents[0] ? body.parents[0] : null;
      const sha = this.createCommit(body.tree, parent);
      return response(201, {sha, html_url: `https://github.test/owner/repo/commit/${sha}`});
    }
    if (method === "PATCH" && tail[0] === "git" && tail[1] === "refs" && tail[2] === "heads") {
      const branch = tail.slice(3).join("/");
      if (branch !== this.branch || !this.ref || !this.commits.has(body.sha)) return response(422, {message: "Reference update rejected"});
      if (body.force !== true && !this.isAncestor(this.ref, body.sha)) return response(422, {message: "Update is not a fast forward"});
      this.refUpdateCalls++;
      this.ref = body.sha;
      this.files = new Map(this.commits.get(body.sha).snapshot);
      return response(200, {ref: `refs/heads/${branch}`, object: {sha: this.ref}});
    }
    if (method === "PUT" && tail[0] === "contents") {
      if (this.ref || this.otherRefs.size) return response(409, {message: "Repository already initialized"});
      const name = tail.slice(1).join("/"), bytes = Buffer.from(body.content, "base64"), next = new Map();
      this.setFile(next, name, bytes);
      const sha = this.createCommit(this.createTree(next), null);
      this.ref = sha;
      this.branch = body.branch;
      this.files = next;
      return response(201, {commit: {sha, html_url: `https://github.test/owner/repo/commit/${sha}`}});
    }
    return response(404, {message: `Unhandled ${method} ${url.pathname}`});
  }
}

function installGlobals(t, network) {
  const names = ["Tools", "PluginConfig", "getEnv"];
  const previous = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  globalThis.Tools = {
    Net: {http: network},
    Files: {exists: async () => ({exists: false, isDirectory: false, size: 0}), info: async () => ({}), list: async () => ({entries: []}), readBinary: async () => ({contentBase64: "", size: 0})},
    System: {sleep: async () => {}}
  };
  globalThis.PluginConfig = {
    use: async (_key, defaults) => ({...defaults, token: "fake-test-token", api_base: "https://api.test.invalid", default_repo: "owner/repo", default_branch: "main", timeout_ms: 1000}),
    flush: async () => {}
  };
  globalThis.getEnv = () => "";
  t.after(() => {
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
}

function harness(t, remoteFiles = {}, localFiles = {}, options = {}) {
  const api = new MemoryGitHub(remoteFiles, options), vfs = new MemoryVfs(localFiles), sleeps = [];
  installGlobals(t, request => api.handle(request));
  globalThis.Tools.Files = vfs.host();
  globalThis.Tools.System.sleep = async ms => sleeps.push(ms);
  return {api, vfs, sleeps, preview: args => upload.preview({repo: "owner/repo", local_dir: "/workspace", ...args})};
}

function snapshotBytes(api) { return new Map([...api.files].map(([name, item]) => [name, Buffer.from(item.bytes)])); }

test("UTF-8, Base64, and Git blob SHA match Buffer and crypto across byte boundaries", () => {
  const text = "中文與emoji 😺🧪 / Operit 🚀";
  assert.deepEqual(Buffer.from(codec.utf8(text)), Buffer.from(text, "utf8"));
  assert.equal(codec.textFromBytes([...Buffer.from(text)]), text);
  const vectors = [
    Buffer.alloc(0), Buffer.from("中文與emoji 😺🧪"), Buffer.from([0, 255, 128, 1, 13, 10, 0, 127]),
    ...[1, 54, 55, 56, 63, 64, 65, 119, 120, 121].map(size => Buffer.from(Array.from({length: size}, (_, i) => (i * 37 + 11) & 255)))
  ];
  for (const bytes of vectors) {
    const encoded = bytes.toString("base64");
    assert.equal(codec.toBase64([...bytes]), encoded);
    assert.deepEqual(Buffer.from(codec.fromBase64(encoded)), bytes);
    assert.equal(codec.blobSha(encoded), gitSha("blob", bytes));
  }
});

test("glob handles recursive paths, segment wildcards, and character classes", () => {
  assert.equal(ignore.glob("src/**/*.ts").test("src/index.ts"), true);
  assert.equal(ignore.glob("src/**/*.ts").test("src/lib/index.ts"), true);
  assert.equal(ignore.glob("src/*.ts").test("src/lib/index.ts"), false);
  assert.equal(ignore.glob("file[0-9]?.txt").test("file7a.txt"), true);
  assert.equal(ignore.glob("file[0-9]?.txt").test("filexa.txt"), false);
});

test("nested ignore rules and negation are scoped to their .gitignore directory", () => {
  const root = ignore.parseRules("*.log\n!keep.log\n"), nested = ignore.parseRules("*.tmp\n!important.tmp\n", "packages/lib"), rules = root.concat(nested);
  assert.equal(ignore.ignored("logs/build.log", false, rules), true);
  assert.equal(ignore.ignored("deep/keep.log", false, rules), false);
  assert.equal(ignore.ignored("packages/lib/cache.tmp", false, rules), true);
  assert.equal(ignore.ignored("packages/lib/important.tmp", false, rules), false);
  assert.equal(ignore.ignored("packages/other/cache.tmp", false, rules), false);
  assert.equal(ignore.ignored(".git/config", false, ignore.parseRules(ignore.defaultPatterns.join("\n"))), true);
  assert.equal(ignore.included("src/lib/index.ts", ["src/**/*.ts"]), true);
  assert.equal(ignore.included("README.md", ["src/**/*.ts"]), false);
});

test("pagination follows Link rel=next even when the filtered page is short", async t => {
  harness(t);
  globalThis.Tools.Net.http = async () => response(200, {items: [{id: 9}], total_count: 90}, {Link: '<https://api.test.invalid/issues?page=2>; rel="next"'});
  const result = await client.page("/repos/owner/repo/issues", {page: 1, per_page: 20, repo: "owner/repo"}, "items");
  assert.deepEqual(result.items, [{id: 9}]);
  assert.equal(result.has_next, true);
  assert.equal(result.next_page, 2);
  assert.equal(result.total_count, 90);
});

test("pagination does not infer another page from a full result without Link rel=next", async t => {
  harness(t);
  globalThis.Tools.Net.http = async () => response(200, [{id: 1}, {id: 2}], {});
  const result = await client.page("/repos/owner/repo/issues", {page: 3, per_page: 2});
  assert.equal(result.items.length, 2);
  assert.equal(result.has_next, false);
  assert.equal(result.next_page, null);
});

test("401, 403, and 404 errors retain actionable hints and response details", async t => {
  harness(t);
  for (const [status, hint] of [[401, "令牌缺失、过期或被撤销"], [403, "令牌权限、仓库选择、组织审批和 SSO 授权"], [404, "对象不存在，或令牌没有访问权限"]]) {
    globalThis.Tools.Net.http = async () => response(status, {message: "request denied"}, {"X-Accepted-GitHub-Permissions": "contents=write", "X-GitHub-Request-Id": "fake-request"});
    await assert.rejects(client.request("GET", "/repos/owner/repo/test"), error => {
      assert.ok(error instanceof client.GitHubError);
      assert.equal(error.status, status);
      assert.match(error.message, new RegExp(hint));
      assert.equal(error.details.required_permissions, "contents=write");
      assert.equal(error.details.request_id, "fake-request");
      return true;
    });
  }
  globalThis.Tools.Net.http = async () => response(403, {message: "API rate limit exceeded"}, {"X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "12345"});
  await assert.rejects(client.request("GET", "/repos/owner/repo/test"), error => {
    assert.match(error.message, /配额或次级限流/);
    assert.equal(error.details.rate_reset, "12345");
    return true;
  });
});

test("GET retries transient failures, while a write timeout is not retried", async t => {
  const {sleeps} = harness(t);
  let getAttempts = 0, postAttempts = 0;
  globalThis.Tools.Net.http = async request => {
    if (request.method === "GET") {
      if (++getAttempts < 3) throw new Error("socket timeout");
      return response(200, {ok: true});
    }
    postAttempts++;
    throw new Error("socket timeout");
  };
  assert.deepEqual((await client.request("GET", "/repos/owner/repo/test")).data, {ok: true});
  assert.equal(getAttempts, 3);
  assert.deepEqual(sleeps, [500, 1000]);
  await assert.rejects(client.request("POST", "/repos/owner/repo/test", {write: true}), /写入结果未知/);
  assert.equal(postAttempts, 1);
});

test("GET retries server errors but stops after the bounded retry count", async t => {
  harness(t);
  let attempts = 0;
  globalThis.Tools.Net.http = async () => { attempts++; return response(503, {message: "temporary failure"}); };
  await assert.rejects(client.request("GET", "/repos/owner/repo/test"), error => error.status === 503);
  assert.equal(attempts, 3);
});

test("preview and commit submit multiple files once, preserve remote files, and keep binary bytes", async t => {
  const binary = Buffer.from([0, 255, 128, 10, 13, 42]);
  const {api, preview} = harness(t,
    {"untouched.txt": "remote stays", "update.txt": "old", "assets/remote.bin": Buffer.from([7, 0, 7])},
    {"add.txt": "新しい内容 😺", "update.txt": "new", "assets/local.bin": binary});
  const before = snapshotBytes(api), plan = await preview({});
  assert.equal(plan.files.length, 3);
  assert.deepEqual(new Set(plan.files.map(item => item.action)), new Set(["add", "update"]));
  const result = await upload.commit({plan_id: plan.plan_id, message: "upload files"});
  assert.equal(result.files, 3);
  assert.equal(result.verified, true);
  assert.equal(api.postCommitCalls, 1);
  assert.equal(api.refUpdateCalls, 1);
  assert.deepEqual(api.files.get("assets/local.bin").bytes, binary);
  assert.deepEqual(api.files.get("assets/remote.bin").bytes, before.get("assets/remote.bin"));
  assert.deepEqual(api.files.get("untouched.txt").bytes, before.get("untouched.txt"));
  assert.equal(api.files.get("update.txt").bytes.toString(), "new");
});

test("mirror deletes only eligible files under its remote directory", async t => {
  const {api, preview} = harness(t,
    {"docs/keep.txt": "old keep", "docs/obsolete.txt": "delete me", "docs/.gitignore": "remote ignore rules", "docs/ignored.log": "ignored remote file", "docs/node_modules/pkg.txt": "default exclusion", "docs/notes.md": "not included", "outside.txt": "outside target", "other/obsolete.txt": "outside target directory"},
    {".gitignore": "*.log\n", "keep.txt": "new keep", "new.txt": "new file", "ignored.log": "local ignored", "node_modules/pkg.txt": "local default excluded", "notes.md": "local include mismatch"});
  const plan = await preview({remote_dir: "docs", mirror: true, include: "*.txt"});
  assert.deepEqual(new Set(plan.files.map(item => `${item.action}:${item.path}`)), new Set(["update:docs/keep.txt", "add:docs/new.txt", "delete:docs/obsolete.txt"]));
  await upload.commit({plan_id: plan.plan_id, message: "mirror docs"});
  assert.equal(api.files.has("docs/obsolete.txt"), false);
  assert.equal(api.files.get("docs/keep.txt").bytes.toString(), "new keep");
  for (const name of ["docs/.gitignore", "docs/ignored.log", "docs/node_modules/pkg.txt", "docs/notes.md", "outside.txt", "other/obsolete.txt"]) assert.equal(api.files.has(name), true, `${name} must be retained`);
});

test("commit refuses to move a branch that changed after preview", async t => {
  const {api, preview} = harness(t, {"remote.txt": "base"}, {"local.txt": "upload"});
  const plan = await preview({});
  api.advance({"raced.txt": "another writer"});
  const writesBefore = api.writeRequests.length;
  await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "stale"}), /预览后分支已有新提交/);
  assert.equal(api.writeRequests.length, writesBefore);
  assert.equal(api.postCommitCalls, 0);
  assert.equal(api.refUpdateCalls, 0);
});

test("commit rejects local content changes even when byte length is unchanged", async t => {
  const {api, vfs, preview} = harness(t, {"remote.txt": "base"}, {"local.txt": "old"});
  const plan = await preview({});
  vfs.put("/workspace/local.txt", "new");
  const writesBefore = api.writeRequests.length;
  await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "changed locally"}), /预览后本地文件变化/);
  assert.equal(api.writeRequests.length, writesBefore);
  assert.equal(api.postCommitCalls, 0);
});

test("truncated recursive trees fall back to complete directory traversal", async t => {
  const {api, preview} = harness(t, {"deep/nested/remote.txt": "preserve"}, {"new.txt": "upload"});
  api.truncateNextRecursive = true;
  const plan = await preview({});
  assert.deepEqual(plan.files.map(item => item.path), ["new.txt"]);
  assert.ok(api.requests.some(call => call.method === "GET" && /recursive=1/.test(call.url)));
  assert.ok(api.requests.filter(call => call.method === "GET" && /\/git\/trees\//.test(call.pathname) && !call.url.includes("recursive=1")).length >= 2);
  await upload.commit({plan_id: plan.plan_id, message: "fallback tree"});
  assert.equal(api.files.get("deep/nested/remote.txt").bytes.toString(), "preserve");
});

test("repeating a completed commit returns the stored result without another write", async t => {
  const {api, preview} = harness(t, {"remote.txt": "base"}, {"local.txt": "upload"});
  const plan = await preview({}), first = await upload.commit({plan_id: plan.plan_id, message: "idempotent"});
  const writeCount = api.writeRequests.length;
  const second = await upload.commit({plan_id: plan.plan_id, message: "ignored replay"});
  assert.equal(second.replayed, true);
  assert.equal(second.commit_sha, first.commit_sha);
  assert.equal(api.writeRequests.length, writeCount);
  assert.equal(api.postCommitCalls, 1);
  assert.equal(api.refUpdateCalls, 1);
});

test("mirror preview rejects the repository root", async t => {
  const {api, preview} = harness(t, {"remote.txt": "base"}, {"local.txt": "upload"});
  await assert.rejects(preview({mirror: true}), /镜像必须指定非空 remote_dir/);
  assert.equal(api.writeRequests.length, 0);
});

test("empty-repository multi-file commit is rejected before writes and requires put_file initialization", async t => {
  const {api, preview} = harness(t, {}, {"README.md": "readme", "src/index.js": "entry"});
  const plan = await preview({});
  assert.equal(plan.empty_repo, true);
  assert.equal(plan.requires_initialization, true);
  assert.match(plan.warning, /先用 put_file 创建 README/);
  const requestsBefore = api.requests.length;
  await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "initialize directory"}), /空仓库请先用 put_file 初始化 README/);
  assert.equal(api.writeRequests.length, 0);
  assert.equal(api.requests.length, requestsBefore);
  assert.equal(api.ref, null);
});

// Overlay symlinks without ever following or reading their targets.
function installMemoryLinks(vfs, definitions) {
  const host = globalThis.Tools.Files;
  const links = definitions.map(item => ({...item, absolute: vfs.normalize(path.join("/workspace", item.name))}));
  globalThis.Tools.Files = {
    ...host,
    exists: async name => {
      const link = links.find(item => item.absolute === vfs.normalize(name));
      return link ? {exists: true, isDirectory: !!link.directory, size: 0} : host.exists(name);
    },
    info: async name => {
      const link = links.find(item => item.absolute === vfs.normalize(name));
      return link ? {fileType: "symbolic link", permissions: link.statOnly ? "rw-" : "lrwx", size: 0} : host.info(name);
    },
    list: async name => {
      const listing = await host.list(name);
      const children = links.filter(item => path.dirname(item.absolute) === vfs.normalize(name));
      const names = new Set(children.map(item => path.basename(item.absolute)));
      return {entries: listing.entries.filter(item => !names.has(item.name)).concat(children.map(item => ({name: path.basename(item.absolute), isDirectory: !!item.directory, permissions: item.statOnly ? "rw-" : "lrwx", size: 0})))};
    },
    readBinary: async name => {
      assert.equal(links.some(item => item.absolute === vfs.normalize(name)), false, "must not follow a symlink");
      return host.readBinary(name);
    }
  };
}

test("upload limits reject oversized or over-count plans without any remote write", async t => {
  const cases = [
    {name: "file count", files: {"a.txt": "a", "b.txt": "b"}, args: {max_files: 1}, error: /扫描文件数超过/},
    {name: "single file bytes", files: {"a.txt": "abcd"}, args: {max_file_bytes: 3}, error: /上传大小超过限制/},
    {name: "total bytes", files: {"a.txt": "ab", "b.txt": "cd"}, args: {max_total_bytes: 3}, error: /上传大小超过限制/},
    {name: "invalid limit", files: {"a.txt": "a"}, args: {max_files: 0}, error: /max_files 必须/},
    {name: "growth during read", files: {"a.txt": "ab"}, args: {max_file_bytes: 3}, grow: true, error: /读取期间文件增大/}
  ];
  for (const scenario of cases) await t.test(scenario.name, async t => {
    const {api, vfs, preview} = harness(t, {"remote.txt": "base"}, scenario.files);
    const base = api.ref;
    if (scenario.grow) {
      const read = Tools.Files.readBinary;
      Tools.Files.readBinary = async name => {
        if (name.endsWith("/a.txt")) vfs.put(name, "grows past limit");
        return read(name);
      };
    }
    await assert.rejects(preview(scenario.args), scenario.error);
    assert.equal(api.writeRequests.length, 0);
    assert.equal(api.ref, base);
  });
});

test("404 and 409 empty refs require empty branch and matching-ref responses before one-file initialization", async t => {
  for (const status of [404, 409]) await t.test(String(status), async t => {
    const {api, preview} = harness(t, {}, {"README.md": "initialize"}, {emptyRefStatus: status});
    const plan = await preview({});
    assert.equal(plan.empty_repo, true);
    assert.equal(plan.requires_initialization, false);
    assert.ok(api.requests.some(call => call.pathname.endsWith("/branches") && call.url.includes("per_page=1")));
    const result = await upload.commit({plan_id: plan.plan_id, message: "first file"});
    assert.equal(result.verified, true);
    assert.equal(result.commit_sha, api.ref);
    assert.equal(api.files.get("README.md").bytes.toString(), "initialize");
    assert.equal(api.writeRequests.length, 1);
    const put = api.requests.findIndex(call => call.method === "PUT");
    assert.equal(api.requests[put - 1].pathname, "/repos/owner/repo/git/matching-refs/");
    assert.equal(api.requests[put - 2].pathname, "/repos/owner/repo/branches");
    assert.ok(api.requests[put - 3].pathname.endsWith("/git/ref/heads/main"));
    assert.ok(api.requests.at(-1).pathname.endsWith("/git/ref/heads/main"));
  });
});

test("a missing branch in a nonempty repository is never treated as an empty repository", async t => {
  for (const missingDefault of [false, true]) await t.test(missingDefault ? "default ref also missing" : "default ref exists", async t => {
    const {api, preview} = harness(t, {"remote.txt": "base"}, {"README.md": "upload"});
    if (missingDefault) {
      const http = Tools.Net.http;
      Tools.Net.http = async request => {
        const result = await http(request);
        return new URL(request.url).pathname === "/repos/owner/repo" ? response(200, {default_branch: "missing"}) : result;
      };
    }
    await assert.rejects(preview({branch: "missing"}), /目标分支不存在/);
    assert.ok(api.requests.some(call => call.pathname.endsWith("/branches")));
    assert.equal(api.writeRequests.length, 0);
    assert.equal(api.refUpdateCalls, 0);
  });
});

test("failed or malformed branches checks cannot authorize empty-repository initialization", async t => {
  for (const [name, status, data] of [["not found", 404, {message: "Not Found"}], ["forbidden", 403, {message: "denied"}], ["malformed", 200, {items: []}]]) await t.test(name, async t => {
    const {api, preview} = harness(t, {}, {"README.md": "upload"}, {emptyRefStatus: 404});
    const http = Tools.Net.http;
    Tools.Net.http = async request => new URL(request.url).pathname.endsWith("/branches") ? response(status, data) : http(request);
    await assert.rejects(preview({}));
    assert.equal(api.writeRequests.length, 0);
    assert.equal(api.ref, null);
  });
});

test("empty-repository commits recheck HEAD and refuse concurrent initialization before writing", async t => {
  for (const when of ["same branch", "other branch", "during final local read"]) await t.test(when, async t => {
    const {api, vfs, preview} = harness(t, {}, {"README.md": "upload"}, {emptyRefStatus: 404});
    const plan = await preview({});
    if (when === "during final local read") {
      const read = Tools.Files.readBinary;
      let reads = 0;
      Tools.Files.readBinary = async name => {
        const result = await read(name);
        if (vfs.normalize(name) === "/workspace/README.md" && ++reads === 2) api.advance({"raced.txt": "other writer"});
        return result;
      };
    } else {
      api.advance({"raced.txt": "other writer"});
      if (when === "other branch") api.branch = "other";
    }
    await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "stale empty plan"}), /预览后仓库已有初始提交|目标分支不存在/);
    assert.equal(api.writeRequests.length, 0);
    assert.equal(api.files.has("README.md"), false);
    assert.equal(api.files.get("raced.txt").bytes.toString(), "other writer");
  });
});

test("mirror preserves skipped local symlink paths and subtrees without protecting similarly named neighbors", async t => {
  const {api, vfs, preview} = harness(t,
    {"docs/file-link": "keep file", "docs/dir-link/deep/keep.txt": "keep subtree", "docs/stat-link/keep.txt": "keep stat-detected subtree", "docs/dir-link-other.txt": "delete neighbor", "docs/file-link-other.txt": "delete neighbor", "docs/obsolete.txt": "delete obsolete", "outside.txt": "outside"},
    {"upload.txt": "new"});
  installMemoryLinks(vfs, [{name: "file-link"}, {name: "dir-link", directory: true}, {name: "stat-link", statOnly: true}]);
  const plan = await preview({remote_dir: "docs", mirror: true});
  assert.deepEqual(new Set(plan.files.map(item => `${item.action}:${item.path}`)), new Set(["add:docs/upload.txt", "delete:docs/dir-link-other.txt", "delete:docs/file-link-other.txt", "delete:docs/obsolete.txt"]));
  assert.equal(plan.skipped.filter(item => item.reason === "符号链接").length, 3);
  await upload.commit({plan_id: plan.plan_id, message: "safe mirror"});
  for (const name of ["docs/file-link", "docs/dir-link/deep/keep.txt", "docs/stat-link/keep.txt", "outside.txt"]) assert.equal(api.files.has(name), true, name);
  for (const name of ["docs/dir-link-other.txt", "docs/file-link-other.txt", "docs/obsolete.txt"]) assert.equal(api.files.has(name), false, name);
});

test("matched unchanged files remain part of the snapshot, including plans with no changes", async t => {
  for (const mixed of [false, true]) await t.test(mixed ? "alongside a planned upload" : "otherwise no-op", async t => {
    const {api, vfs, preview} = harness(t, {"same.txt": "old"}, {"same.txt": "old", ...(mixed ? {"new.txt": "upload"} : {})});
    const plan = await preview({});
    assert.equal(plan.unchanged, 1);
    assert.equal(plan.files.length, mixed ? 1 : 0);
    vfs.put("/workspace/same.txt", "new");
    await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "stale snapshot"}), /预览后本地文件变化.*same\.txt/);
    assert.equal(api.writeRequests.length, 0);
    assert.equal(api.files.get("same.txt").bytes.toString(), "old");
  });
});

test("root and nested gitignore files are checked even when excluded from uploads or previously absent", async t => {
  const cases = [
    {name: "root modified", ignore: ".gitignore", before: "*.log\n", after: "*.txt\n"},
    {name: "nested modified", ignore: "sub/.gitignore", before: "*.log\n", after: "*.txt\n"},
    {name: "root removed", ignore: ".gitignore", before: "*.log\n", remove: true},
    {name: "root added", ignore: ".gitignore", after: "*.txt\n"},
    {name: "nested added", ignore: "sub/.gitignore", after: "*.txt\n"}
  ];
  for (const scenario of cases) await t.test(scenario.name, async t => {
    const files = {"sub/a.txt": "upload"};
    if (scenario.before !== undefined) files[scenario.ignore] = scenario.before;
    const {api, vfs, preview} = harness(t, {"remote.txt": "base"}, files);
    const plan = await preview({include: "**/*.txt"});
    assert.deepEqual(plan.files.map(item => item.path), ["sub/a.txt"]);
    if (scenario.remove) vfs.files.delete(path.join("/workspace", scenario.ignore));
    else vfs.put(path.join("/workspace", scenario.ignore), scenario.after);
    await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "stale rules"}), /预览后本地文件变化.*\.gitignore/);
    assert.equal(api.writeRequests.length, 0);
  });
});

test("a snapshot file or its directory replaced by a symlink is rejected without reading the target", async t => {
  for (const directory of [false, true]) await t.test(directory ? "parent directory" : "file", async t => {
    const {api, vfs, preview} = harness(t, {"remote.txt": "base"}, {"sub/a.txt": "upload"});
    const plan = await preview({});
    installMemoryLinks(vfs, [{name: directory ? "sub" : "sub/a.txt", directory}]);
    await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "changed type"}), /预览后本地(?:文件|目录)变化/);
    assert.equal(api.writeRequests.length, 0);
  });
});

test("extra local files are explicitly outside the saved plan and commit performs no directory rescan", async t => {
  const {api, vfs, preview} = harness(t, {"remote.txt": "base"}, {"upload.txt": "upload"});
  const plan = await preview({});
  assert.match(plan.local_snapshot_scope, /额外新增本地文件不会自动纳入计划/);
  vfs.put("/workspace/extra.txt", "not previewed");
  Tools.Files.list = async () => assert.fail("commit must not perform a full directory rescan");
  const result = await upload.commit({plan_id: plan.plan_id, message: "saved plan only"});
  assert.equal(result.verified, true);
  assert.equal(api.files.has("extra.txt"), false);
  assert.equal(api.files.get("upload.txt").bytes.toString(), "upload");
  assert.equal(api.ref, result.commit_sha);
  const patch = api.requests.findIndex(call => call.method === "PATCH");
  assert.ok(api.requests[patch + 1].pathname.endsWith("/git/commits/" + result.commit_sha));
  assert.ok(api.requests[patch + 2].pathname.endsWith("/git/ref/heads/main"));
});

test("commit reports a ref conflict when PATCH is not applied or another writer advances after commit readback", async t => {
  for (const scenario of ["unapplied PATCH", "advance after readback"]) await t.test(scenario, async t => {
    const {api, preview} = harness(t, {"remote.txt": "base"}, {"upload.txt": "upload"});
    const plan = await preview({}), base = api.ref;
    const http = Tools.Net.http;
    Tools.Net.http = async request => {
      const result = await http(request), pathname = new URL(request.url).pathname;
      if (scenario === "unapplied PATCH" && request.method === "PATCH") {
        api.ref = base;
        api.files = new Map(api.commits.get(base).snapshot);
      }
      if (scenario === "advance after readback" && request.method === "GET" && pathname.includes("/git/commits/") && api.refUpdateCalls) api.advance({"raced.txt": "other writer"});
      return result;
    };
    await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "verify publication"}), /提交后分支引用冲突.*预期 .*实际 /);
    const writes = api.writeRequests.length;
    await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "cannot replay failure"}), /先前失败/);
    assert.equal(api.writeRequests.length, writes);
    assert.equal(api.refUpdateCalls, 1);
  });
});

test("initial commits also require a matching readable branch ref after content verification", async t => {
  for (const scenario of ["advanced", "unreadable"]) await t.test(scenario, async t => {
    const {api, preview} = harness(t, {}, {"README.md": "upload"}, {emptyRefStatus: 404});
    const plan = await preview({}), http = Tools.Net.http;
    let verifiedContent = false;
    Tools.Net.http = async request => {
      const pathname = new URL(request.url).pathname;
      if (verifiedContent && scenario === "unreadable" && pathname.includes("/git/ref/heads/")) return response(404, {message: "Reference not found"});
      const result = await http(request);
      if (request.method === "GET" && pathname.includes("/contents/")) {
        verifiedContent = true;
        if (scenario === "advanced") api.advance({"raced.txt": "other writer"});
      }
      return result;
    };
    await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "verify initial ref"}), /分支引用冲突|分支引用无法核验/);
    assert.equal(api.writeRequests.length, 1);
    assert.equal(api.files.get("README.md").bytes.toString(), "upload");
  });
});

test("an applied ref-update timeout is recovered only by readback and never retried as a write", async t => {
  const {api, preview} = harness(t, {"remote.txt": "base"}, {"upload.txt": "upload"});
  const plan = await preview({}), http = Tools.Net.http;
  Tools.Net.http = async request => {
    const result = await http(request);
    if (request.method === "PATCH") throw new Error("socket timeout after ref update");
    return result;
  };
  const result = await upload.commit({plan_id: plan.plan_id, message: "read back timeout"});
  assert.equal(result.verified, true);
  assert.equal(result.commit_sha, api.ref);
  assert.equal(api.refUpdateCalls, 1);
  assert.equal(api.writeRequests.filter(call => call.method === "PATCH").length, 1);
});

test("mirror protects ignored local directories against remote file and subtree type conflicts", async t => {
  const cases = [
    {name: "root gitignore", base: "", file: "cache", tree: "cache-tree", rules: ".gitignore"},
    {name: "nested gitignore", base: "sub/", file: "cache", tree: "cache-tree", rules: "sub/.gitignore"},
    {name: "user exclude", base: "", file: "cache", tree: "cache-tree", exclude: "cache/\ncache-tree/"},
    {name: "default directories", base: "sub/", file: "node_modules", tree: "build"}
  ];
  for (const scenario of cases) await t.test(scenario.name, async t => {
    const file = scenario.base + scenario.file, tree = scenario.base + scenario.tree;
    const remote = {[`docs/${file}`]: "keep conflicting file", [`docs/${tree}/deep/keep.txt`]: "keep subtree", [`docs/${file}-other`]: "delete neighbor", "docs/obsolete.txt": "delete obsolete"};
    const local = {[`${file}/a.txt`]: "ignored", [`${tree}/a.txt`]: "ignored", "upload.txt": "upload"};
    if (scenario.rules) local[scenario.rules] = `${scenario.file}/\n${scenario.tree}/\n`;
    const {api, preview} = harness(t, remote, local);
    const plan = await preview({remote_dir: "docs", mirror: true, exclude: scenario.exclude});
    assert.deepEqual(new Set(plan.files.filter(item => item.action === "delete").map(item => item.path)), new Set([`docs/${file}-other`, "docs/obsolete.txt"]));
    assert.equal(plan.files.some(item => item.path === `docs/${file}/a.txt` || item.path === `docs/${tree}/a.txt`), false);
    await upload.commit({plan_id: plan.plan_id, message: "protect ignored directories"});
    assert.equal(api.files.get(`docs/${file}`).bytes.toString(), "keep conflicting file");
    assert.equal(api.files.get(`docs/${tree}/deep/keep.txt`).bytes.toString(), "keep subtree");
    assert.equal(api.files.has(`docs/${file}-other`), false);
    assert.equal(api.files.has("docs/obsolete.txt"), false);
  });
});

test("default exclusions survive user and nested gitignore negations during upload and mirror", async t => {
  const protectedLocal = [".env", ".env.local", ".git/config", ".operit/private", "node_modules/pkg.js", "sub/.env", "sub/client.key", "sub/.git/config", "sub/.operit/private", "sub/node_modules/pkg.js", "certs/private.pem"];
  const protectedRemote = [...protectedLocal, "remote/.env.production", "remote/.git/config", "remote/node_modules/pkg.js", "remote-only.key"];
  const local = Object.fromEntries(protectedLocal.map(name => [name, "local secret"]));
  Object.assign(local, {".gitignore": "!**\n", "sub/.gitignore": "!**\n!.env\n!.git/\n!node_modules/\n", "ok.txt": "upload", "sub/ok.txt": "nested upload"});
  const remote = Object.fromEntries(protectedRemote.map(name => [`docs/${name}`, "remote protected"]));
  remote["docs/obsolete.txt"] = "delete";
  const {api, vfs, preview} = harness(t, remote, local);
  const forbidden = new Set(protectedLocal.map(name => vfs.normalize(path.join("/workspace", name)))), read = Tools.Files.readBinary;
  Tools.Files.readBinary = async name => {
    assert.equal(forbidden.has(vfs.normalize(name)), false, `default-excluded content must not be read: ${name}`);
    return read(name);
  };
  const plan = await preview({remote_dir: "docs", mirror: true, exclude: "!**", include: "**"});
  assert.deepEqual(new Set(plan.files.map(item => `${item.action}:${item.path}`)), new Set(["add:docs/.gitignore", "add:docs/sub/.gitignore", "add:docs/ok.txt", "add:docs/sub/ok.txt", "delete:docs/obsolete.txt"]));
  await upload.commit({plan_id: plan.plan_id, message: "keep defaults immutable"});
  for (const name of protectedRemote) assert.equal(api.files.get(`docs/${name}`).bytes.toString(), "remote protected", name);
  assert.equal(api.files.has("docs/obsolete.txt"), false);
});

test("user exclusion negations still reinclude ordinary files", async t => {
  const {api, preview} = harness(t, {"remote.txt": "base"}, {"keep.tmp": "upload", "skip.tmp": "excluded"});
  const plan = await preview({exclude: "*.tmp\n!keep.tmp"});
  assert.deepEqual(plan.files.map(item => item.path), ["keep.tmp"]);
  await upload.commit({plan_id: plan.plan_id, message: "ordinary negation"});
  assert.equal(api.files.get("keep.tmp").bytes.toString(), "upload");
  assert.equal(api.files.has("skip.tmp"), false);
});

test("repositories with only tags or other refs cannot use Contents initialization", async t => {
  for (const status of [404, 409]) for (const ref of ["refs/tags/v1", "refs/notes/review"]) await t.test(`${status} ${ref}`, async t => {
    const {api, preview} = harness(t, {"history.txt": "history"}, {"README.md": "upload"}, {emptyRefStatus: status});
    const tagged = api.ref;
    api.otherRefs.set(ref, tagged);
    api.ref = null;
    await assert.rejects(preview({}), /目标分支不存在.*其他Git引用/);
    assert.ok(api.requests.some(call => call.pathname === "/repos/owner/repo/git/matching-refs/"));
    assert.equal(api.otherRefs.get(ref), tagged);
    assert.equal(api.writeRequests.length, 0);
  });
});

test("failed or malformed matching-ref checks never authorize initialization", async t => {
  const cases = [["not found", 404, {message: "Not Found"}], ["forbidden", 403, {message: "denied"}], ["conflict", 409, {message: "cannot list refs"}], ["object", 200, {items: []}], ["null", 200, null]];
  for (const [name, status, data] of cases) await t.test(name, async t => {
    const {api, preview} = harness(t, {}, {"README.md": "upload"}), http = Tools.Net.http;
    Tools.Net.http = async request => new URL(request.url).pathname.endsWith("/git/matching-refs/") ? response(status, data) : http(request);
    await assert.rejects(preview({}));
    assert.equal(api.writeRequests.length, 0);
    assert.equal(api.ref, null);
  });
});

test("empty plans recheck newly created tag refs after local verification, including no-op plans", async t => {
  for (const noOp of [false, true]) await t.test(noOp ? "no changes" : "one file", async t => {
    const {api, vfs, preview} = harness(t, {}, noOp ? {} : {"README.md": "upload"});
    vfs.directories.add("/workspace");
    const plan = await preview({}), exists = Tools.Files.exists;
    assert.equal(plan.files.length, noOp ? 0 : 1);
    let tagged;
    Tools.Files.exists = async name => {
      const result = await exists(name);
      if (!tagged && vfs.normalize(name) === "/workspace/.gitignore") {
        api.advance({"history.txt": "tagged history"});
        tagged = api.ref;
        api.otherRefs.set("refs/tags/v1", tagged);
        api.ref = null;
      }
      return result;
    };
    await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "stale empty plan"}), /目标分支不存在.*其他Git引用/);
    assert.ok(tagged);
    assert.equal(api.otherRefs.get("refs/tags/v1"), tagged);
    assert.equal(api.writeRequests.length, 0);
    assert.equal(api.files.has("README.md"), false);
  });
});

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return {promise, resolve};
}

test("a call delayed in credentials rechecks done, running and failed states without corrupting replay", async t => {
  for (const state of ["done", "running", "failed"]) await t.test(state, async t => {
    const {api, vfs, preview} = harness(t, {"remote.txt": "base"}, {"local.txt": "upload"});
    const plan = await preview({}), use = PluginConfig.use, http = Tools.Net.http;
    const credentialsEntered = deferred(), credentialsGate = deferred(), headEntered = deferred(), headGate = deferred();
    t.after(() => { credentialsGate.resolve(); headGate.resolve(); });
    let uses = 0, blockedHead = false;
    PluginConfig.use = async (...args) => {
      const invocation = ++uses, config = await use(...args);
      if (invocation === 2) {
        credentialsEntered.resolve();
        await credentialsGate.promise;
      }
      return config;
    };
    Tools.Net.http = async request => {
      const result = await http(request);
      if (state === "running" && !blockedHead && new URL(request.url).pathname.endsWith("/git/ref/heads/main")) {
        blockedHead = true;
        headEntered.resolve();
        await headGate.promise;
      }
      return result;
    };
    if (state === "failed") vfs.put("/workspace/local.txt", "changed");
    const settle = promise => promise.then(result => ({result}), error => ({error}));
    const first = settle(upload.commit({plan_id: plan.plan_id, message: "first caller"}));
    const delayed = settle(upload.commit({plan_id: plan.plan_id, message: "delayed caller"}));
    await credentialsEntered.promise;
    let early;
    if (state === "running") {
      await headEntered.promise;
      credentialsGate.resolve();
      early = await delayed;
      headGate.resolve();
    }
    const original = await first;
    credentialsGate.resolve();
    const late = early || await delayed;
    if (state === "done") {
      assert.equal(original.error, undefined);
      assert.equal(late.error, undefined);
      assert.equal(late.result.replayed, true);
      assert.equal(late.result.commit_sha, original.result.commit_sha);
    } else assert.match(String(late.error), /该计划已在执行或先前失败/);
    if (state === "failed") {
      assert.match(String(original.error), /预览后本地文件变化/);
      await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "failed replay"}), /先前失败/);
      assert.equal(api.writeRequests.length, 0);
    } else {
      assert.equal(original.error, undefined);
      const replay = await upload.commit({plan_id: plan.plan_id, message: "stable replay"});
      assert.equal(replay.replayed, true);
      assert.equal(replay.commit_sha, original.result.commit_sha);
      assert.equal(api.ref, original.result.commit_sha);
      assert.equal(api.postCommitCalls, 1);
      assert.equal(api.refUpdateCalls, 1);
    }
  });
});

test("empty-repository executable plans require README initialization and refuse all remote writes", async t => {
  const {api, vfs, preview} = harness(t, {}, {"run.sh": "#!/bin/sh\necho ready\n"});
  vfs.executables.add("/workspace/run.sh");
  const plan = await preview({}), requests = api.requests.length;
  assert.equal(plan.empty_repo, true);
  assert.equal(plan.requires_initialization, true);
  assert.match(plan.warning, /100755.*README/);
  await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "executable initialization"}), /100755.*先用 put_file 初始化 README/);
  assert.equal(api.requests.length, requests);
  assert.equal(api.writeRequests.length, 0);
  assert.equal(api.ref, null);
});

test("an executable upload preserves 100755 through the Git Data API after README initialization", async t => {
  const {api, vfs, preview} = harness(t, {"README.md": "initialized"}, {"run.sh": "#!/bin/sh\necho ready\n"});
  vfs.executables.add("/workspace/run.sh");
  const plan = await preview({});
  assert.equal(plan.requires_initialization, false);
  const result = await upload.commit({plan_id: plan.plan_id, message: "executable file"});
  assert.equal(result.verified, true);
  assert.equal(api.files.get("run.sh").mode, "100755");
  assert.equal(api.files.get("run.sh").sha, blob("#!/bin/sh\necho ready\n"));
  assert.equal(api.writeRequests.some(call => call.method === "PUT"), false);
});

test("no-change commits verify HEAD again after local reads and refuse stale commit SHAs", async t => {
  for (const scenario of ["steady", "advanced", "deleted"]) await t.test(scenario, async t => {
    const {api, preview} = harness(t, {"same.txt": "unchanged"}, {"same.txt": "unchanged"});
    const plan = await preview({}), base = api.ref, read = Tools.Files.readBinary;
    assert.equal(plan.files.length, 0);
    let checkedFile = false;
    Tools.Files.readBinary = async name => {
      const result = await read(name);
      if (name === "/workspace/same.txt") {
        checkedFile = true;
        if (scenario === "advanced") api.advance({"raced.txt": "other writer"});
        if (scenario === "deleted") { api.otherRefs.set("refs/tags/old", api.ref); api.ref = null; }
      }
      return result;
    };
    const requestsBefore = api.requests.length;
    if (scenario === "steady") {
      const result = await upload.commit({plan_id: plan.plan_id, message: "no changes"});
      assert.equal(result.unchanged, true);
      assert.equal(result.commit_sha, base);
      assert.equal(result.commit_sha, api.ref);
    } else {
      await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "stale no-op"}), error => scenario === "advanced" ? /预览后分支已有新提交/.test(error.message) : error instanceof client.GitHubError);
      await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "cannot replay stale no-op"}), /先前失败/);
      assert.notEqual(api.ref, base);
    }
    assert.equal(checkedFile, true);
    const finalReads = api.requests.slice(requestsBefore);
    assert.equal(finalReads.length, 2);
    assert.ok(finalReads.every(call => call.method === "GET" && call.pathname.endsWith("/git/ref/heads/main")));
    assert.equal(api.writeRequests.length, 0);
  });
});

test("wrong blob responses stop before tree creation or branch publication", async t => {
  const {api, preview} = harness(t, {"remote.txt": "base"}, {"upload.txt": "upload"});
  const plan = await preview({}), base = api.ref, http = Tools.Net.http;
  Tools.Net.http = async request => {
    const result = await http(request);
    return request.method === "POST" && new URL(request.url).pathname.endsWith("/git/blobs") ? response(201, {sha: blob("wrong blob")}) : result;
  };
  await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "verify blob"}), /blob与本地内容校验不一致/);
  assert.equal(api.ref, base);
  assert.equal(api.postCommitCalls, 0);
  assert.deepEqual(api.writeRequests.map(call => call.pathname), ["/repos/owner/repo/git/blobs"]);
});

test("complete-tree verification rejects missing, extra, incorrect-content and incorrect-mode entries", async t => {
  for (const corruption of ["missing", "extra", "content", "mode"]) await t.test(corruption, async t => {
    const {api, preview} = harness(t, {"keep.txt": "preserve baseline"}, {"upload.txt": "upload"});
    const plan = await preview({}), base = api.ref, http = Tools.Net.http;
    Tools.Net.http = async request => {
      const result = await http(request);
      if (request.method === "POST" && new URL(request.url).pathname.endsWith("/git/trees")) {
        const snapshot = api.trees.get(JSON.parse(result.content).sha);
        if (corruption === "missing") snapshot.delete("keep.txt");
        if (corruption === "extra") api.setFile(snapshot, "unexpected.txt", "unreviewed");
        if (corruption === "content") api.setFile(snapshot, "upload.txt", "wrong content");
        if (corruption === "mode") snapshot.set("upload.txt", {...snapshot.get("upload.txt"), mode: "100755"});
      }
      return result;
    };
    await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "verify complete tree"}), /新树未通过完整路径与内容校验/);
    assert.equal(api.ref, base);
    assert.equal(api.files.get("keep.txt").bytes.toString(), "preserve baseline");
    assert.equal(api.postCommitCalls, 0);
    assert.equal(api.refUpdateCalls, 0);
    assert.equal(api.writeRequests.some(call => call.method === "PATCH"), false);
  });
});

test("created commits with a wrong tree, parent or identity are rejected before PATCH", async t => {
  for (const corruption of ["tree", "parent", "identity"]) await t.test(corruption, async t => {
    const {api, preview} = harness(t, {"keep.txt": "base"}, {"upload.txt": "upload"});
    const plan = await preview({}), base = api.ref, http = Tools.Net.http;
    let created;
    Tools.Net.http = async request => {
      const result = await http(request), pathname = new URL(request.url).pathname;
      if (request.method === "POST" && pathname.endsWith("/git/commits")) {
        created = JSON.parse(result.content).sha;
        const commit = api.commits.get(created);
        if (corruption === "tree") { commit.tree = api.commits.get(base).tree; commit.snapshot = new Map(api.commits.get(base).snapshot); }
        if (corruption === "parent") commit.parent = null;
      }
      if (corruption === "identity" && request.method === "GET" && pathname.endsWith("/git/commits/" + created)) return response(200, {...JSON.parse(result.content), sha: base});
      return result;
    };
    await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "verify new commit"}), /新提交树或父提交校验失败.*分支没有更新/);
    assert.ok(created);
    assert.equal(api.ref, base);
    assert.equal(api.postCommitCalls, 1);
    assert.equal(api.refUpdateCalls, 0);
    assert.equal(api.writeRequests.some(call => call.method === "PATCH"), false);
    assert.equal(api.files.has("upload.txt"), false);
  });
});

test("a mismatched commit tree after publication never reports verified or becomes replayable", async t => {
  const {api, preview} = harness(t, {"remote.txt": "base"}, {"upload.txt": "upload"});
  const plan = await preview({}), http = Tools.Net.http;
  Tools.Net.http = async request => {
    const result = await http(request);
    if (api.refUpdateCalls && request.method === "GET" && new URL(request.url).pathname.includes("/git/commits/")) return response(200, {...JSON.parse(result.content), tree: {sha: "wrong-tree"}});
    return result;
  };
  await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "verify published commit"}), /提交后树SHA校验失败/);
  const writes = api.writeRequests.length;
  await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "failed verification replay"}), /先前失败/);
  assert.equal(api.writeRequests.length, writes);
  assert.equal(api.refUpdateCalls, 1);
});

test("force=false rejects a non-fast-forward race between the last HEAD check and PATCH", async t => {
  const {api, preview} = harness(t, {"remote.txt": "base"}, {"upload.txt": "upload"});
  const plan = await preview({}), http = Tools.Net.http;
  let raced;
  Tools.Net.http = async request => {
    if (request.method === "PATCH") {
      assert.equal(JSON.parse(request.body).force, false);
      api.advance({"raced.txt": "other writer"});
      raced = api.ref;
    }
    return http(request);
  };
  await assert.rejects(upload.commit({plan_id: plan.plan_id, message: "non-fast-forward race"}), error => error instanceof client.GitHubError && error.status === 422 && /not a fast forward/.test(error.message));
  assert.ok(raced);
  assert.equal(api.ref, raced);
  assert.equal(api.files.get("raced.txt").bytes.toString(), "other writer");
  assert.equal(api.files.has("upload.txt"), false);
  assert.equal(api.postCommitCalls, 1);
  assert.equal(api.refUpdateCalls, 0);
  assert.equal(api.writeRequests.filter(call => call.method === "PATCH").length, 1);
});

test("upload API paths encode branch slashes and preserve Chinese, spaces, hashes and literal percent escapes", async t => {
  for (const empty of [false, true]) await t.test(empty ? "Contents initialization" : "Git Data upload", async t => {
    const branch = "feature/中文#%2F", remoteDir = "文档 空间/#%2F", name = "sub/中文 # %2F.txt", target = `${remoteDir}/${name}`;
    const {api, preview} = harness(t, empty ? {} : {"README.md": "base"}, {[name]: "encoded upload"});
    api.branch = branch;
    const plan = await preview({branch, remote_dir: remoteDir});
    assert.deepEqual(plan.files.map(item => item.path), [target]);
    const result = await upload.commit({plan_id: plan.plan_id, message: "encoded paths"});
    assert.equal(result.verified, true);
    assert.equal(api.files.get(target).bytes.toString(), "encoded upload");
    const refReads = api.requests.filter(call => call.pathname.includes("/git/ref/heads/"));
    assert.ok(refReads.length >= 2);
    assert.ok(refReads.every(call => call.pathname === "/repos/owner/repo/git/ref/heads/" + encodeURIComponent(branch)));
    if (empty) {
      const contents = api.requests.filter(call => call.pathname.includes("/contents/"));
      assert.deepEqual(contents.map(call => call.method), ["PUT", "GET"]);
      assert.ok(contents.every(call => call.pathname === "/repos/owner/repo/contents/" + target.split("/").map(encodeURIComponent).join("/")));
      assert.equal(contents[0].body.branch, branch);
      assert.equal(new URL(contents[1].url).searchParams.get("ref"), result.commit_sha);
    } else {
      const patch = api.requests.find(call => call.method === "PATCH");
      assert.equal(patch.pathname, "/repos/owner/repo/git/refs/heads/" + encodeURIComponent(branch));
      assert.equal(patch.body.force, false);
      const treeWrite = api.requests.find(call => call.method === "POST" && call.pathname.endsWith("/git/trees"));
      assert.equal(treeWrite.body.tree[0].path, target);
    }
  });
});
