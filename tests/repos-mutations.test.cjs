"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const ts = require("typescript");

// Compile only the real dependency closure in memory: never read or emit dist.
const sourceDir = path.resolve(__dirname, "../src");
const compiled = new Map();
for (const name of ["repos", "shared", "client", "codec"]) {
  const result = ts.transpileModule(fs.readFileSync(path.join(sourceDir, name + ".ts"), "utf8"), {
    fileName: name + ".ts",
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, strict: true},
    reportDiagnostics: true
  });
  assert.deepEqual((result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error), []);
  compiled.set("./" + name, new vm.Script("(function(require, module, exports) {\n" + result.outputText + "\n})", {filename: name + ".ts"}));
}

function sha(bytes) {
  const data = Buffer.from(bytes);
  return crypto.createHash("sha1").update(Buffer.from("blob " + data.length + "\0")).update(data).digest("hex");
}

function fixture(value = "head\r\ntarget\r\ntail\r\n") {
  const bytes = Buffer.from(value);
  const root = "/repos/owner/repository";
  const filePath = " 目录 #/说明 文件#.txt ";
  const endpoint = root + "/contents/" + filePath.split("/").map(encodeURIComponent).join("/");
  const branch = "feature/中文#1";
  const commit = "c".repeat(40);
  const current = {type: "file", path: filePath, sha: sha(bytes), size: bytes.length, encoding: "base64", content: bytes.toString("base64")};
  const steps = [], calls = [];
  const forbidden = name => { throw new Error("forbidden host access: " + name); };
  const context = vm.createContext({
    PluginConfig: {
      use: async () => ({token: "synthetic-test-token", api_base: "https://github.invalid", default_repo: "wrong/repo", default_branch: "wrong-config-branch", timeout_ms: 1000}),
      flush: () => forbidden("config write")
    },
    getEnv: () => forbidden("credentials/environment"),
    Tools: {
      Net: {http: async request => {
        const url = new URL(request.url);
        const call = {method: request.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body: request.body === undefined ? undefined : JSON.parse(request.body)};
        calls.push(call);
        assert.equal(url.origin, "https://github.invalid");
        assert.equal(request.follow_redirects, false);
        const step = steps.shift();
        assert.ok(step, "unexpected mock HTTP call: " + JSON.stringify(call));
        assert.equal(call.method, step.method);
        assert.equal(call.path, step.path === undefined ? endpoint : step.path);
        assert.deepEqual(call.query, step.query || {});
        if (Object.hasOwn(step, "body")) assert.deepEqual(call.body, step.body);
        else assert.equal(call.body, undefined);
        if (step.inspect) step.inspect(call);
        if (step.error) throw step.error;
        return {statusCode: step.status || 200, content: step.raw === undefined ? JSON.stringify(step.data === undefined ? current : step.data) : step.raw, headers: {}};
      }},
      Files: new Proxy({}, {get: (_, key) => () => forbidden("file " + String(key))}),
      System: {sleep: async () => {}}
    }
  });
  const cache = new Map();
  function load(name) {
    if (cache.has(name)) return cache.get(name).exports;
    assert.ok(compiled.has(name), "unapproved module: " + name);
    const module = {exports: {}};
    cache.set(name, module);
    compiled.get(name).runInContext(context)(load, module, module.exports);
    return module.exports;
  }
  const {specs, handlers} = load("./repos");
  const params = {repo: "https://github.com/owner/repository.git", path: filePath, branch, message: "准确修改", expected_sha: current.sha};
  return {
    root, filePath, endpoint, branch, commit, current, specs, handlers, params, calls,
    add: (...items) => steps.push(...items),
    read: (data = current, ref = branch) => steps.push({method: "GET", query: {ref}, data}),
    writes: () => calls.filter(c => c.method !== "GET" && c.method !== "HEAD"),
    done: () => assert.equal(steps.length, 0, "mock HTTP expectations not consumed")
  };
}

function planPatch(f, output, options = {}) {
  const bytes = Buffer.from(output);
  const result = {commit: {sha: f.commit}, content: {sha: sha(bytes)}};
  if (options.firstRead !== false) f.read();
  f.read(options.secondCurrent || f.current);
  f.add({method: "PUT", body: {message: f.params.message, branch: f.branch, sha: f.current.sha, content: bytes.toString("base64")}, status: options.status || 200, data: options.data || result});
  if (!options.status || options.status < 300) f.read(options.verified || {type: "file", sha: sha(bytes)}, f.commit);
}

const ROOT_TREE_SHA = "1".repeat(40);
const CHILD_TREE_SHA = "2".repeat(40);

function commitStep(f, data = {sha: f.commit, tree: {sha: ROOT_TREE_SHA}}) {
  return {method: "GET", path: f.root + "/git/commits/" + f.commit, data};
}

function directoryEntry(f) {
  return {path: f.filePath.split("/")[0], mode: "040000", type: "tree", sha: CHILD_TREE_SHA};
}

function treeStep(f, treeSha, entries = [], overrides = {}) {
  return {method: "GET", path: f.root + "/git/trees/" + treeSha, data: {sha: treeSha, tree: entries, truncated: false, ...overrides}};
}

function planDelete(f, verification = {status: 404, data: {message: "Not Found"}}, withProof = true) {
  f.read();
  f.add({method: "DELETE", body: {message: f.params.message, branch: f.branch, sha: f.current.sha}, data: {content: null, commit: {sha: f.commit}}});
  f.add({method: "GET", query: {ref: f.commit}, ...verification});
  if (withProof && verification.status === 404 && !verification.error) {
    f.add(commitStep(f), treeStep(f, ROOT_TREE_SHA, [directoryEntry(f), {path: "unrelated directory", type: "tree", mode: "040000", sha: "e".repeat(40)}]), treeStep(f, CHILD_TREE_SHA));
  }
}

async function rejectsDeleteProof(f, expected) {
  await assert.rejects(f.handlers.delete_file(f.params), error => {
    assert.match(error.message, /核验删除时失败/);
    assert.match(error.message, /写入可能已成功/);
    assert.match(error.message, new RegExp(f.commit));
    assert.match(error.message, expected);
    return true;
  });
  assert.equal(f.writes().length, 1);
  f.done();
}

function patch(f, changes = {}) {
  return f.handlers.patch_file({...f.params, old_text: "target", new_text: "replacement", ...changes});
}

test("publishes exactly 14 repo specs/handlers with required mutation parameters", () => {
  const f = fixture();
  const names = Array.from(f.specs, spec => spec.name);
  assert.equal(names.length, 14);
  assert.equal(new Set(names).size, 14);
  assert.deepEqual(Object.keys(f.handlers).sort(), [...names].sort());
  for (const [name, fields] of [["delete_file", ["repo", "path", "message", "expected_sha"]], ["patch_file", ["repo", "path", "old_text", "new_text", "message", "expected_sha"]]]) {
    const spec = f.specs.find(item => item.name === name);
    assert.deepEqual(Array.from(spec.parameters.filter(p => p.required), p => p.name).sort(), fields.sort());
    assert.equal(spec.parameters.find(p => p.name === "branch").required, false);
  }
  assert.match(fs.readFileSync(path.join(sourceDir, "shared.ts"), "utf8"), /type Method\s*=.*"DELETE"/);
  f.done();
});

test("delete_file encodes Chinese/#/spaces and verifies absence at the returned immutable commit", async () => {
  const f = fixture();
  planDelete(f);
  const result = await f.handlers.delete_file({...f.params, force: true, parents: ["untrusted"]});
  assert.equal(result.verified, true);
  assert.equal(result.verified_commit_sha, f.commit);
  assert.equal(result.deleted_path, f.filePath);
  assert.equal(result.branch, f.branch);
  assert.equal(result.deleted, true);
  assert.equal(result.verified_root_tree_sha, ROOT_TREE_SHA);
  assert.equal(result.verified_parent_tree_sha, CHILD_TREE_SHA);
  assert.equal(result.missing_path, f.filePath);
  assert.match(f.endpoint, /%E7%9B%AE%E5%BD%95%20%23/);
  assert.match(f.endpoint, /%E8%AF%B4%E6%98%8E%20/);
  assert.equal(f.calls.length, 6);
  assert.deepEqual(f.calls.slice(3).map(call => call.query), [{}, {}, {}]);
  assert.equal(f.writes().length, 1);
  f.done();
});

for (const method of ["delete_file", "patch_file"]) {
  test(method + " resolves actual repository default once and sends the same explicit branch", async () => {
    const f = fixture();
    const branch = f.branch;
    f.add({method: "GET", path: f.root, data: {default_branch: branch}});
    if (method === "delete_file") planDelete(f);
    else planPatch(f, "head\r\nreplacement\r\ntail\r\n");
    const result = await f.handlers[method]({...f.params, branch: undefined, old_text: "target", new_text: "replacement"});
    assert.equal(result.verified, true);
    assert.equal(f.calls.filter(c => c.path === f.root).length, 1);
    assert.equal(f.writes()[0].body.branch, branch);
    f.done();
  });

  test(method + " rejects stale expected_sha before mutation", async () => {
    const f = fixture();
    f.read();
    await assert.rejects(f.handlers[method]({...f.params, old_text: "target", new_text: "replacement", expected_sha: "stale"}), /expected_sha/);
    assert.equal(f.writes().length, 0);
    f.done();
  });

  test(method + " compares expected_sha strictly, including case", async () => {
    const f = fixture();
    f.read();
    await assert.rejects(f.handlers[method]({...f.params, old_text: "target", new_text: "replacement", expected_sha: f.current.sha.toUpperCase()}), /expected_sha/);
    assert.equal(f.writes().length, 0);
    f.done();
  });

  for (const key of ["repo", "path", "message", "expected_sha"]) {
    test(method + " requires " + key + " without reading defaults or credentials", async () => {
      const f = fixture();
      const p = {...f.params, old_text: "target", new_text: "replacement"};
      delete p[key];
      await assert.rejects(f.handlers[method](p), new RegExp(key));
      assert.equal(f.calls.length, 0);
      f.done();
    });
  }

  for (const [name, value] of [["directory", []], ["dir object", {type: "dir", entries: []}], ["symlink", {type: "symlink", target: "other"}], ["file with symlink target", {type: "file", target: "other"}], ["submodule", {type: "file", submodule_git_url: "https://example.invalid/repo"}], ["symlink mode", {type: "file", mode: "120000"}], ["unknown type", {type: "unknown"}]]) {
    test(method + " rejects nonordinary file: " + name, async () => {
      const f = fixture();
      f.read(Array.isArray(value) ? value : {...f.current, ...value});
      await assert.rejects(f.handlers[method]({...f.params, old_text: "target", new_text: "replacement"}), /普通文件/);
      assert.equal(f.writes().length, 0);
      f.done();
    });
  }

  for (const status of [401, 403, 404, 409, 422]) {
    test(method + " stops on initial lookup HTTP " + status, async () => {
      const f = fixture();
      f.add({method: "GET", query: {ref: f.branch}, status, data: {message: "lookup failure"}});
      await assert.rejects(f.handlers[method]({...f.params, old_text: "target", new_text: "replacement"}), new RegExp("HTTP " + status));
      assert.equal(f.writes().length, 0);
      f.done();
    });
  }
}

for (const [name, verification, expected] of [
  ["file still exists", {data: {type: "file", sha: "still-there"}}, /仍存在/],
  ["200 with null is not 404", {data: null}, /仍存在/],
  ["200 pretending to be 404", {data: {status: 404, message: "not actually missing"}}, /仍存在/],
  ["permission denied", {status: 403, data: {message: "forbidden"}}, /HTTP 403/],
  ["authentication failure", {status: 401, data: {message: "unauthorized"}}, /HTTP 401/],
  ["network error containing 404", {error: new Error("404 permission transport failure")}, /核验删除时失败/],
  ["invalid JSON", {raw: "not json"}, /不是 JSON/]
]) {
  test("delete_file refuses false verification: " + name, async () => {
    const f = fixture();
    planDelete(f, verification);
    await assert.rejects(f.handlers.delete_file(f.params), error => {
      assert.match(error.message, expected);
      assert.match(error.message, new RegExp(f.commit));
      return true;
    });
    assert.equal(f.writes().length, 1);
    f.done();
  });
}

for (const status of [403, 409, 422]) {
  test("delete_file propagates DELETE HTTP " + status + " without retrying", async () => {
    const f = fixture();
    f.read();
    f.add({method: "DELETE", body: {message: f.params.message, branch: f.branch, sha: f.current.sha}, status, data: {message: "write rejected"}});
    await assert.rejects(f.handlers.delete_file(f.params), new RegExp("HTTP " + status));
    assert.equal(f.calls.length, 2);
    f.done();
  });
}

test("delete_file refuses an incomplete successful response without claiming verified", async () => {
  const f = fixture();
  f.read();
  f.add({method: "DELETE", body: {message: f.params.message, branch: f.branch, sha: f.current.sha}, data: {content: null, commit: {}}});
  await assert.rejects(f.handlers.delete_file(f.params), /缺少提交 SHA/);
  assert.equal(f.calls.length, 2);
  f.done();
});

test("patch_file preserves BOM/CRLF/emoji and literal $&/$`/$'/$$; encodes the original path", async () => {
  const f = fixture("\ufeff头😀\r\ntarget\r\n末尾\r\n");
  const replacement = "中文$&$`$'$$😀\r\n另一行";
  const output = "\ufeff头😀\r\n" + replacement + "\r\n末尾\r\n";
  planPatch(f, output);
  const result = await patch(f, {new_text: replacement, force: true, local_path: "must-not-read"});
  assert.equal(result.verified, true);
  assert.equal(result.verified_blob_sha, sha(Buffer.from(output)));
  assert.equal(f.calls.filter(c => c.method === "GET" && c.query.ref === f.branch).length, 2);
  assert.equal(f.writes().length, 1);
  assert.equal(Buffer.from(f.writes()[0].body.content, "base64").toString("utf8"), output);
  f.done();
});

for (const [name, input, oldText, newText, output] of [
  ["empty new_text deletes a fragment", "lefttargetright", "target", "", "leftright"],
  ["deleting the whole file leaves an empty file", "target", "target", "", ""],
  ["whitespace is meaningful", "start  end", "  ", " ", "start end"],
  ["old_text is literal rather than a regular expression", "prefix .* $& suffix", ".* $&", "ok", "prefix ok suffix"]
]) {
  test("patch_file: " + name, async () => {
    const f = fixture(input);
    planPatch(f, output);
    const result = await patch(f, {old_text: oldText, new_text: newText});
    assert.equal(result.verified, true);
    f.done();
  });
}

for (const [name, input, oldText, expected] of [
  ["not found", "only one thing", "target", /未匹配/],
  ["multiple matches", "target + target", "target", /匹配多次/],
  ["overlapping matches", "aaa", "aa", /匹配多次/],
  ["overlapping Unicode matches", "哈哈哈", "哈哈", /匹配多次/]
]) {
  test("patch_file refuses " + name, async () => {
    const f = fixture(input);
    f.read();
    await assert.rejects(patch(f, {old_text: oldText}), expected);
    assert.equal(f.writes().length, 0);
    f.done();
  });
}

test("patch_file no-op returns unchanged without a write or putFile re-read", async () => {
  const f = fixture();
  f.read();
  const result = await patch(f, {new_text: "target"});
  assert.equal(result.unchanged, true);
  assert.equal(result.sha, f.current.sha);
  assert.equal(result.branch, f.branch);
  assert.equal(Object.hasOwn(result, "commit"), false);
  assert.equal(f.calls.length, 1);
  assert.equal(f.writes().length, 0);
  f.done();
});

test("patch_file still rejects ambiguity for a no-op", async () => {
  const f = fixture("target target");
  f.read();
  await assert.rejects(patch(f, {new_text: "target"}), /匹配多次/);
  assert.equal(f.writes().length, 0);
  f.done();
});

for (const [name, data] of [
  ["NUL", Buffer.from("target\0binary")],
  ["control bytes", Buffer.from([116, 97, 114, 103, 101, 116, 1, 2, 3])],
  ["invalid lead byte", Buffer.from([116, 97, 114, 103, 101, 116, 255])],
  ["overlong UTF-8", Buffer.from([0xc0, 0xaf])],
  ["truncated UTF-8", Buffer.from([0xe4, 0xb8])],
  ["UTF-8 surrogate", Buffer.from([0xed, 0xa0, 0x80])],
  ["out-of-range UTF-8", Buffer.from([0xf4, 0x90, 0x80, 0x80])]
]) {
  test("patch_file rejects binary/invalid UTF-8: " + name, async () => {
    const f = fixture(data);
    f.read();
    await assert.rejects(patch(f), /二进制/);
    assert.equal(f.writes().length, 0);
    f.done();
  });
}

for (const [key, value] of [["old_text", ""], ["old_text", undefined], ["old_text", 1], ["new_text", undefined], ["new_text", null], ["new_text", 1], ["new_text", "\ud800"], ["old_text", "\udc00"]]) {
  test("patch_file rejects invalid fragment argument " + key + ": " + String(value), async () => {
    const f = fixture();
    await assert.rejects(patch(f, {[key]: value}), /old_text|new_text|代理字符/);
    assert.equal(f.calls.length, 0);
    f.done();
  });
}

test("patch_file enforces the existing 8 MiB source limit", async () => {
  const f = fixture();
  f.read({...f.current, size: 8 * 1024 * 1024 + 1});
  await assert.rejects(patch(f), /8 MiB/);
  assert.equal(f.writes().length, 0);
  f.done();
});

test("patch_file rejects output beyond 8 MiB without a mutation", async () => {
  const f = fixture();
  await assert.rejects(patch(f, {new_text: "x".repeat(8 * 1024 * 1024 + 1)}), /8 MiB/);
  assert.equal(f.writes().length, 0);
  f.done();
});

test("patch_file falls back to the immutable blob for Contents encoding=none", async () => {
  const f = fixture();
  f.read({...f.current, encoding: "none", content: ""});
  f.add({method: "GET", path: f.root + "/git/blobs/" + f.current.sha, data: f.current});
  planPatch(f, "head\r\nreplacement\r\ntail\r\n", {firstRead: false});
  assert.equal((await patch(f)).verified, true);
  f.done();
});

test("patch_file rejects incomplete Base64 instead of treating it as text", async () => {
  const f = fixture();
  f.read({...f.current, size: f.current.size + 1});
  await assert.rejects(patch(f), /大小.*不一致/);
  assert.equal(f.writes().length, 0);
  f.done();
});

for (const [name, second] of [["changed SHA", {sha: "d".repeat(40)}], ["file removed", null]]) {
  test("patch_file preserves expected_sha through putFile and refuses concurrent " + name, async () => {
    const f = fixture();
    f.read();
    if (second) f.read({...f.current, ...second});
    else f.add({method: "GET", query: {ref: f.branch}, status: 404, data: {message: "removed meanwhile"}});
    await assert.rejects(patch(f), /expected_sha/);
    assert.equal(f.calls.length, 2);
    assert.equal(f.writes().length, 0);
    f.done();
  });
}

test("patch_file propagates server-side SHA race HTTP 409 without retry/force", async () => {
  const f = fixture();
  planPatch(f, "head\r\nreplacement\r\ntail\r\n", {status: 409, data: {message: "SHA changed after re-read"}});
  await assert.rejects(patch(f), /HTTP 409/);
  assert.equal(f.writes().length, 1);
  f.done();
});

test("patch_file retains putFile's post-commit blob verification", async () => {
  const f = fixture();
  planPatch(f, "head\r\nreplacement\r\ntail\r\n", {verified: {type: "file", sha: "wrong-blob"}});
  await assert.rejects(patch(f), /blob SHA 核验不一致/);
  assert.equal(f.writes().length, 1);
  f.done();
});

for (const [name, failure, attempts, expected] of [
  ["403 after Contents 404", {status: 403, data: {message: "permission changed"}}, 1, /HTTP 403/],
  ["404 after Contents 404", {status: 404, data: {message: "repository no longer accessible"}}, 1, /HTTP 404/],
  ["network loss after Contents 404", {error: new Error("commit transport failed")}, 3, /网络请求失败/],
  ["server failure after Contents 404", {status: 503, data: {message: "service unavailable"}}, 3, /HTTP 503/],
  ["malformed commit JSON", {raw: "not json"}, 1, /不是 JSON/]
]) {
  test("delete_file requires accessible immutable commit: " + name, async () => {
    const f = fixture();
    planDelete(f, undefined, false);
    f.add(...Array.from({length: attempts}, () => ({...commitStep(f), ...failure})));
    await rejectsDeleteProof(f, expected);
    assert.equal(f.calls.length, 3 + attempts);
  });
}

for (const [name, makeData] of [
  ["null commit", () => null],
  ["array commit", () => []],
  ["missing commit SHA", () => ({tree: {sha: ROOT_TREE_SHA}})],
  ["different commit SHA", () => ({sha: "d".repeat(40), tree: {sha: ROOT_TREE_SHA}})],
  ["missing tree", f => ({sha: f.commit})],
  ["null tree", f => ({sha: f.commit, tree: null})],
  ["mutable ref as tree SHA", f => ({sha: f.commit, tree: {sha: "main"}})],
  ["nonstring tree SHA", f => ({sha: f.commit, tree: {sha: 123}})]
]) {
  test("delete_file rejects unproven commit identity: " + name, async () => {
    const f = fixture();
    planDelete(f, undefined, false);
    f.add(commitStep(f, makeData(f)));
    await rejectsDeleteProof(f, /Git commit 身份或 tree SHA/);
    assert.equal(f.calls.length, 4);
  });
}

test("delete_file rejects a mutable ref returned as commit SHA", async () => {
  const f = fixture();
  f.read();
  f.add({method: "DELETE", body: {message: f.params.message, branch: f.branch, sha: f.current.sha}, data: {commit: {sha: "main"}, verified: true}});
  await assert.rejects(f.handlers.delete_file(f.params), /缺少提交 SHA 或 SHA 无效/);
  assert.equal(f.calls.length, 2);
  assert.equal(f.writes().length, 1);
  f.done();
});

for (const level of ["root", "child"]) {
  for (const [name, failure, attempts, expected] of [
    ["403", {status: 403, data: {message: "lost tree access"}}, 1, /HTTP 403/],
    ["404", {status: 404, data: {message: "tree unavailable"}}, 1, /HTTP 404/],
    ["network failure", {error: new Error("tree transport failed")}, 3, /网络请求失败/]
  ]) {
    test("delete_file cannot infer absence from " + level + " tree read " + name, async () => {
      const f = fixture();
      planDelete(f, undefined, false);
      f.add(commitStep(f));
      if (level === "child") f.add(treeStep(f, ROOT_TREE_SHA, [directoryEntry(f)]));
      const treeSha = level === "root" ? ROOT_TREE_SHA : CHILD_TREE_SHA;
      f.add(...Array.from({length: attempts}, () => ({...treeStep(f, treeSha), ...failure})));
      await rejectsDeleteProof(f, expected);
    });
  }

  for (const [name, mutate] of [
    ["truncated", data => ({...data, truncated: true})],
    ["missing tree array", data => ({...data, tree: undefined})],
    ["nonarray tree", data => ({...data, tree: {}})],
    ["wrong response SHA", data => ({...data, sha: "f".repeat(40)})],
    ["missing response SHA", data => ({...data, sha: undefined})],
    ["null response", () => null],
    ["array response", () => []],
    ["invalid truncation flag", data => ({...data, truncated: "false"})],
    ["null entry", data => ({...data, tree: [null]})],
    ["missing entry path", data => ({...data, tree: [{type: "blob", mode: "100644", sha: "a".repeat(40)}]})],
    ["recursive entry path", data => ({...data, tree: [{path: "other/nested", type: "blob", mode: "100644", sha: "a".repeat(40)}]})],
    ["missing entry SHA", data => ({...data, tree: [{path: "other", type: "blob", mode: "100644"}]})],
    ["invalid entry mode", data => ({...data, tree: [{path: "other", type: "tree", mode: "100644", sha: "a".repeat(40)}]})],
    ["duplicate names", data => ({...data, tree: [1, 2].map(() => ({path: "other", type: "blob", mode: "100644", sha: "a".repeat(40)}))})]
  ]) {
    test("delete_file requires complete " + level + " tree: " + name, async () => {
      const f = fixture();
      planDelete(f, undefined, false);
      f.add(commitStep(f));
      if (level === "child") f.add(treeStep(f, ROOT_TREE_SHA, [directoryEntry(f)]));
      const step = treeStep(f, level === "root" ? ROOT_TREE_SHA : CHILD_TREE_SHA);
      f.add({...step, data: mutate(step.data)});
      await rejectsDeleteProof(f, /Git tree/);
    });
  }
}

for (const [type, mode] of [["blob", "100644"], ["blob", "120000"], ["tree", "040000"], ["commit", "160000"]]) {
  test("delete_file rejects Contents 404 when target remains in tree as " + type + "/" + mode, async () => {
    const f = fixture();
    planDelete(f, undefined, false);
    f.add(commitStep(f), treeStep(f, ROOT_TREE_SHA, [directoryEntry(f)]), treeStep(f, CHILD_TREE_SHA, [{path: f.filePath.split("/")[1], type, mode, sha: f.current.sha}]));
    await rejectsDeleteProof(f, /仍存在于提交 tree/);
  });
}

for (const [type, mode] of [["blob", "100644"], ["blob", "120000"], ["commit", "160000"]]) {
  test("delete_file conservatively rejects ancestor changed to " + type + "/" + mode, async () => {
    const f = fixture();
    planDelete(f, undefined, false);
    f.add(commitStep(f), treeStep(f, ROOT_TREE_SHA, [{...directoryEntry(f), type, mode}]));
    await rejectsDeleteProof(f, /路径祖先不是 tree/);
    assert.equal(f.calls.length, 5);
  });
}

test("delete_file can prove an absent ancestor from the complete root tree", async () => {
  const f = fixture();
  planDelete(f, undefined, false);
  f.add(commitStep(f), treeStep(f, ROOT_TREE_SHA));
  const result = await f.handlers.delete_file(f.params);
  assert.equal(result.deleted, true);
  assert.equal(result.verified, true);
  assert.equal(result.missing_path, f.filePath.split("/")[0]);
  assert.equal(result.verified_parent_tree_sha, ROOT_TREE_SHA);
  assert.equal(f.calls.length, 5);
  f.done();
});

test("delete_file proves a missing nested ancestor without fetching unrelated subtrees", async () => {
  const f = fixture();
  const targetPath = "目录 #/不存在 #/目标.txt";
  const target = f.root + "/contents/" + targetPath.split("/").map(encodeURIComponent).join("/");
  f.add(
    {method: "GET", path: target, query: {ref: f.branch}, data: f.current},
    {method: "DELETE", path: target, body: {message: f.params.message, branch: f.branch, sha: f.current.sha}, data: {commit: {sha: f.commit}}},
    {method: "GET", path: target, query: {ref: f.commit}, status: 404, data: {message: "Not Found"}},
    commitStep(f),
    treeStep(f, ROOT_TREE_SHA, [{path: "目录 #", type: "tree", mode: "040000", sha: CHILD_TREE_SHA}, {path: "unrelated", type: "tree", mode: "040000", sha: "e".repeat(40)}]),
    treeStep(f, CHILD_TREE_SHA)
  );
  const result = await f.handlers.delete_file({...f.params, path: targetPath});
  assert.equal(result.deleted, true);
  assert.equal(result.verified, true);
  assert.equal(result.missing_path, "目录 #/不存在 #");
  assert.equal(result.verified_parent_tree_sha, CHILD_TREE_SHA);
  assert.equal(f.calls.length, 6);
  f.done();
});

test("delete_file traverses only the three encoded path ancestors", async () => {
  const f = fixture();
  const targetPath = "目录 #/二级 空格/文件#.txt";
  const target = f.root + "/contents/" + targetPath.split("/").map(encodeURIComponent).join("/");
  const thirdTree = "3".repeat(40);
  f.add(
    {method: "GET", path: target, query: {ref: f.branch}, data: f.current},
    {method: "DELETE", path: target, body: {message: f.params.message, branch: f.branch, sha: f.current.sha}, data: {commit: {sha: f.commit}}},
    {method: "GET", path: target, query: {ref: f.commit}, status: 404, data: {message: "Not Found"}},
    commitStep(f),
    treeStep(f, ROOT_TREE_SHA, [{path: "目录 #", type: "tree", mode: "040000", sha: CHILD_TREE_SHA}, {path: "unrelated", type: "tree", mode: "040000", sha: "e".repeat(40)}]),
    treeStep(f, CHILD_TREE_SHA, [{path: "二级 空格", type: "tree", mode: "040000", sha: thirdTree}]),
    treeStep(f, thirdTree)
  );
  const result = await f.handlers.delete_file({...f.params, path: targetPath});
  assert.equal(result.verified, true);
  assert.equal(result.missing_path, targetPath);
  assert.equal(result.verified_parent_tree_sha, thirdTree);
  assert.equal(f.calls.length, 7);
  assert.ok(f.calls.filter(call => call.path.includes("/git/trees/")).every(call => Object.keys(call.query).length === 0));
  f.done();
});

test("delete_file proves a top-level file absent using only one complete tree", async () => {
  const f = fixture();
  const targetPath = "文件 #.txt";
  const target = f.root + "/contents/" + encodeURIComponent(targetPath);
  f.add(
    {method: "GET", path: target, query: {ref: f.branch}, data: f.current},
    {method: "DELETE", path: target, body: {message: f.params.message, branch: f.branch, sha: f.current.sha}, data: {commit: {sha: f.commit}}},
    {method: "GET", path: target, query: {ref: f.commit}, status: 404, data: {message: "Not Found"}},
    commitStep(f),
    treeStep(f, ROOT_TREE_SHA)
  );
  assert.equal((await f.handlers.delete_file({...f.params, path: targetPath})).verified, true);
  assert.equal(f.calls.length, 5);
  f.done();
});