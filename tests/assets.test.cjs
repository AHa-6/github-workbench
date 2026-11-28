"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

// Exercise current TS without emitting dist or depending on a concurrent build.
const modules = new Map();
function source(name) {
  if (!["client", "shared", "codec"].includes(name)) throw new Error("Unexpected source module: " + name);
  if (modules.has(name)) return modules.get(name).exports;
  const filename = path.resolve(__dirname, "../src", name + ".ts");
  const result = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    fileName: filename, reportDiagnostics: true,
    compilerOptions: {target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS}
  });
  assert.equal((result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
  const module = {exports: {}};
  modules.set(name, module);
  new Function("require", "exports", "module", result.outputText)(id => source(id.replace(/^\.\//, "")), module.exports, module);
  return module.exports;
}
const client = source("client");
const LIMIT = 32 * 1024 * 1024, ID = 4294967301;
const LOCAL = "source.bin", DEST = "downloads/new.bin";
const UPLOAD = "https://uploads.github.com/repos/owner/repo/releases/41/assets";
const SIGNED = "https://release-assets.githubusercontent.com/file?signature=offline";
const own = (o, key) => Object.prototype.hasOwnProperty.call(o, key);
function httpData(url, content, extra = {}) {
  const text = typeof content === "string" ? content : JSON.stringify(content);
  return {url, statusCode: 200, statusMessage: "Fixture", headers: {}, contentType: "application/json",
    content: text, size: Buffer.byteLength(text), cookies: {}, toString() { return "offline response"; }, ...extra};
}
const fixtureContexts = new WeakSet();
function fixture(t, o = {}) {
  if (!fixtureContexts.has(t)) {
    fixtureContexts.add(t);
    const keys = ["Tools", "PluginConfig", "getEnv", "OkHttp"];
    const previous = keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
    t.after(() => { for (const [key, value] of previous) { if (value) Object.defineProperty(globalThis, key, value); else delete globalThis[key]; } });
  }
  const bytes = o.bytes || Buffer.from([0, 255, 128, 13]);
  const asset = own(o, "asset") ? o.asset : {id: ID, state: "uploaded", name: o.name || "asset.bin", size: bytes.length};
  const calls = {http: [], posts: [], downloads: [], writes: [], events: [], reads: 0, postWriteStats: 0, deletes: 0};
  const external = {bytes: Buffer.from("OLD"), size: 3, isDirectory: false};
  let target = o.existing ? external : null, wrote = false;
  const stat = p => ({path: p, exists: p === LOCAL || target !== null,
    isDirectory: p === LOCAL ? false : !!target?.isDirectory,
    size: p === LOCAL ? (o.statSize ?? bytes.length) : (target?.size ?? 0), toString() { return "offline stat"; }});
  function save(operation, data) {
    wrote = true;
    calls.events.push(operation);
    target = o.missingAfter ? null : {bytes: data, size: o.storedSize ?? data.length, isDirectory: !!o.directoryAfter};
    if (o.fileError) throw new Error("offline write interrupted");
    return {operation, path: DEST, successful: o.successful !== false, details: "offline fixture", toString() { return this.details; }};
  }
  globalThis.PluginConfig = {use: async () => ({token: "offline-test-token", api_base: "https://api.github.com", default_repo: "owner/repo", default_branch: "main", timeout_ms: 1000})};
  globalThis.getEnv = () => ""; // Never inspect the process environment or real plugin config.
  globalThis.Tools = {
    System: {sleep: async () => {}},
    Files: {
      exists: async p => { calls.events.push("exists"); if (wrote) calls.postWriteStats++; return stat(p); },
      readBinary: async p => { calls.reads++; return {path: p, size: o.readSize ?? bytes.length, contentBase64: bytes.toString("base64"), toString() { return "offline bytes"; }}; },
      writeBinary: async (p, base64) => { calls.writes.push({path: p, base64}); return save("write_binary", Buffer.from(base64, "base64")); },
      download: async (...args) => { calls.downloads.push(args); return save("download", bytes); },
      deleteFile: async () => { calls.deletes++; throw new Error("Must not automatically delete targets"); }
    },
    Net: {http: async p => {
      calls.http.push(p);
      if (p.responseType === "arraybuffer") {
        calls.events.push("binary");
        if (o.raceAt === "binary") target = external;
        return o.redirect
          ? httpData(p.url, "", {statusCode: 302, headers: {Location: o.location || SIGNED}, size: 0})
          : httpData(p.url, "", {contentType: "application/octet-stream", size: bytes.length, contentBase64: own(o, "base64") ? o.base64 : bytes.toString("base64")});
      }
      if (p.url.endsWith("/releases/41")) return httpData(p.url, {id: 41, upload_url: UPLOAD + "{?name,label}"});
      assert.ok(p.url.endsWith("/releases/assets/" + ID), "only the expected API route may be used");
      calls.events.push("metadata");
      if (o.raceAt === "metadata") target = external;
      return httpData(p.url, asset);
    }}
  };
  const config = {timeouts: {connect: 0, read: 0, write: 0}, followRedirects: true, retryOnConnectionFailure: true, interceptors: []};
  const builder = {};
  for (const [method, key] of [["connectTimeout", "connect"], ["readTimeout", "read"], ["writeTimeout", "write"]]) builder[method] = n => { config.timeouts[key] = n; return builder; };
  for (const method of ["followRedirects", "retryOnConnectionFailure"]) builder[method] = value => { config[method] = value; return builder; };
  builder.build = () => ({newRequest: () => {
    const request = {url: "", method: "GET", headers: {}}, rb = {};
    for (const method of ["url", "method", "headers"]) rb[method] = value => { request[method] = value; return rb; };
    rb.body = (body, type) => { request.body = body; request.bodyType = type; return rb; };
    rb.build = () => ({...request, execute: async () => {
      calls.posts.push({...request});
      if (o.uploadError) throw new Error("offline upload timeout");
      const post = own(o, "post") ? o.post : {id: ID, state: "uploaded"};
      const raw = httpData(request.url, own(o, "postText") ? o.postText : post, {statusCode: o.postStatus ?? 201});
      return {raw, statusCode: raw.statusCode, statusMessage: raw.statusMessage, headers: raw.headers, content: raw.content,
        contentType: raw.contentType, size: raw.size, json: () => JSON.parse(raw.content), text: () => raw.content,
        bodyAsBase64: () => Buffer.from(raw.content).toString("base64"), isSuccessful: () => raw.statusCode >= 200 && raw.statusCode < 300};
    }});
    return rb;
  }});
  globalThis.OkHttp = {newBuilder: () => builder};
  return {calls, config, get target() { return target; }, asset, bytes,
    upload: () => client.binaryUpload({release_id: 41, local_path: LOCAL, name: o.name || "asset.bin"}),
    download: () => client.downloadAsset({asset_id: ID, destination: DEST})};
}

test("upload encodes its name, preserves bytes and verifies a large uploaded asset id", async t => {
  const f = fixture(t, {name: "a #?&%/中文.bin"});
  assert.deepEqual(await f.upload(), f.asset);
  const sent = f.calls.posts[0];
  assert.equal(sent.url, UPLOAD + "?name=" + encodeURIComponent(f.asset.name));
  assert.equal(sent.method, "POST");
  assert.equal(sent.bodyType, "base64");
  assert.deepEqual(Buffer.from(sent.body, "base64"), f.bytes);
  assert.equal(f.config.followRedirects, false);
  assert.equal(f.config.retryOnConnectionFailure, false);
  assert.equal(f.calls.posts.length, 1);
  assert.equal(f.calls.http.at(-1).url.endsWith("/assets/" + ID), true);
});

test("malformed POST JSON, missing/unsafe ids and non-uploaded states stop without retry/read-back", async t => {
  for (const override of [{postText: "<html>"}, {post: null}, {post: {}}, {post: {id: "7", state: "uploaded"}},
    {post: {id: 0, state: "uploaded"}}, {post: {id: Number.MAX_SAFE_INTEGER + 1, state: "uploaded"}}, {post: {id: ID}}, {post: {id: ID, state: "starter"}}]) {
    const f = fixture(t, override);
    await assert.rejects(f.upload(), /上传响应/);
    assert.equal(f.calls.posts.length, 1);
    assert.equal(f.calls.http.length, 1, "no unvalidated id may reach a read-back URL");
  }
});

test("upload HTTP errors and transport timeouts never retry the write", async t => {
  for (const override of [{postStatus: 503, post: {message: "offline unavailable"}}, {uploadError: true}]) {
    const f = fixture(t, override);
    await assert.rejects(f.upload(), /HTTP 503|上传结果未知/);
    assert.equal(f.calls.posts.length, 1);
    assert.equal(f.calls.http.length, 1);
    assert.equal(f.config.retryOnConnectionFailure, false);
  }
});

test("upload read-back must agree on id, uploaded state, name and size", async t => {
  for (const changed of [{id: ID + 1}, {state: "starter"}, {name: "other.bin"}, {size: 0}]) {
    const f = fixture(t, {asset: {id: ID, state: "uploaded", name: "asset.bin", size: 4, ...changed}});
    await assert.rejects(f.upload(), /身份\/状态\/元数据校验失败/);
    assert.equal(f.calls.posts.length, 1);
  }
});

test("local stat, growth and inconsistent read bytes fail before an upload POST", async t => {
  for (const override of [{statSize: LIMIT + 1}, {readSize: LIMIT + 1}, {readSize: 1}]) {
    const f = fixture(t, override);
    await assert.rejects(f.upload(), /32MiB|内容不完整/);
    assert.equal(f.calls.posts.length, 0);
    if (override.statSize) assert.equal(f.calls.reads, 0);
  }
});

test("direct binary writes validate Base64, preserve high-bit bytes and stat only after successful write", async t => {
  const bytes = Buffer.from([0, 255, 128, 13]);
  const f = fixture(t, {bytes, base64: " \n" + bytes.toString("base64") + "\n"});
  assert.deepEqual(await f.download(), {destination: DEST, size: bytes.length});
  assert.deepEqual(f.target.bytes, bytes);
  assert.equal(f.calls.writes[0].base64, bytes.toString("base64"));
  assert.equal(f.calls.postWriteStats, 1);
  assert.equal(f.calls.events.at(-2), "write_binary");
  assert.equal(f.calls.events.at(-1), "exists");
});

test("zero-byte assets may be uploaded and directly downloaded", async t => {
  const f = fixture(t, {bytes: Buffer.alloc(0)});
  assert.equal((await f.upload()).size, 0);
  assert.deepEqual(await f.download(), {destination: DEST, size: 0});
  assert.equal(f.calls.writes[0].base64, "");
});

test("invalid metadata sizes stop before fetching the binary response", async t => {
  for (const size of [-1, 1.5, LIMIT + 1, Number.MAX_SAFE_INTEGER + 1]) {
    const f = fixture(t, {asset: {size}});
    await assert.rejects(f.download(), /32MiB/);
    assert.equal(f.calls.http.length, 1);
    assert.equal(f.calls.writes.length + f.calls.downloads.length, 0);
  }
});

test("missing, malformed, encoded-length and decoded-size mismatches never reach writeBinary", async t => {
  for (const base64 of [undefined, "!!!!", "AA=A", "YQ==YQ==", "AAAA"]) {
    const f = fixture(t, {bytes: Buffer.from("a"), base64});
    await assert.rejects(f.download(), /内容不完整/);
    assert.equal(f.calls.writes.length, 0);
    assert.equal(f.target, null);
  }
});

test("Files successful=false fails before post-write stat on direct and redirect paths", async t => {
  for (const redirect of [false, true]) {
    const f = fixture(t, {redirect, successful: false});
    await assert.rejects(f.download(), /下载\/写入失败/);
    assert.equal(f.calls.postWriteStats, 0);
    assert.equal(f.target.size, f.asset.size, "even a matching size cannot override the failure flag");
    assert.equal(f.calls.deletes, 0);
  }
});

test("existing and newly appeared targets are refused after metadata and binary responses", async t => {
  const initial = fixture(t, {existing: true});
  await assert.rejects(initial.download(), /已存在/);
  assert.equal(initial.calls.http.length, 0);
  for (const raceAt of ["metadata", "binary"]) for (const redirect of [false, true]) {
    const f = fixture(t, {raceAt, redirect});
    await assert.rejects(f.download(), /已存在/);
    assert.equal(f.calls.http.length, raceAt === "metadata" ? 1 : 2);
    assert.equal(f.calls.writes.length + f.calls.downloads.length, 0);
    assert.equal(f.target.bytes.toString(), "OLD");
    assert.equal(f.calls.deletes, 0);
  }
});

test("signed redirects omit authorization and accept the inclusive 32MiB metadata boundary", async t => {
  // Stat-only virtual payload: no need to allocate a 32MiB fixture on disk or in RAM.
  const f = fixture(t, {redirect: true, asset: {size: LIMIT}, storedSize: LIMIT});
  assert.deepEqual(await f.download(), {destination: DEST, size: LIMIT});
  assert.deepEqual(f.calls.downloads, [[SIGNED, DEST]]);
  assert.equal(f.calls.http.at(-1).headers.Authorization, "Bearer offline-test-token");
  assert.equal(f.calls.http.at(-1).follow_redirects, false);
  const invalid = fixture(t, {redirect: true, location: "http://example.invalid/a"});
  await assert.rejects(invalid.download(), /有效HTTPS/);
  assert.equal(invalid.calls.downloads.length, 0);
});

test("post-write size, missing-file and directory mismatches fail without cleaning targets", async t => {
  for (const override of [{redirect: true, storedSize: 5}, {storedSize: 2}, {missingAfter: true}, {bytes: Buffer.alloc(0), directoryAfter: true}]) {
    const f = fixture(t, override);
    await assert.rejects(f.download(), /大小校验失败/);
    assert.equal(f.calls.postWriteStats, 1);
    assert.equal(f.calls.deletes, 0);
    if (!override.missingAfter) assert.notEqual(f.target, null);
  }
});

test("an interrupted direct write is not retried and its possible partial product is retained", async t => {
  const f = fixture(t, {fileError: true, storedSize: 2});
  await assert.rejects(f.download(), /offline write interrupted/);
  assert.equal(f.calls.writes.length, 1);
  assert.equal(f.target.size, 2);
  assert.equal(f.calls.deletes, 0);
});