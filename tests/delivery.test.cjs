"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const delivery = require("../dist/delivery.js");
const client = require("../dist/client.js");

function mockClient(t, overrides = {}) {
  const original = {};
  const calls = {requests: [], pages: [], uploads: [], downloads: []};
  const methods = ["repoPath", "request", "page", "binaryUpload", "downloadAsset"];
  for (const method of methods) original[method] = client[method];
  client.repoPath = async p => `/repos/${p.repo || "owner/repo"}`;
  client.request = async (method, path, body) => {
    calls.requests.push({method, path, body});
    return {data: {}, status: 204, headers: {}};
  };
  client.page = async (path, params, field) => {
    calls.pages.push({path, params, field});
    return {items: [], page: params.page || 1, per_page: params.per_page || 30, has_next: false, next_page: null};
  };
  client.binaryUpload = async params => { calls.uploads.push(params); return {id: 71, name: params.name || "artifact.zip"}; };
  client.downloadAsset = async params => { calls.downloads.push(params); return {destination: params.destination, size: 4}; };
  for (const method of methods) if (overrides[method]) client[method] = overrides[method];
  t.after(() => { for (const method of methods) client[method] = original[method]; });
  return calls;
}

test("exports the twelve delivery tools with required identifiers", () => {
  assert.deepEqual(delivery.specs.map(item => item.name), [
    "releases", "release", "create_release", "update_release", "release_assets", "upload_asset",
    "download_asset", "workflows", "runs", "jobs", "dispatch_workflow", "run_action"
  ]);
  for (const tool of ["release", "create_release", "update_release", "release_assets", "upload_asset", "download_asset", "jobs", "dispatch_workflow", "run_action"]) {
    assert.ok(delivery.specs.find(item => item.name === tool));
    assert.equal(typeof delivery.handlers[tool], "function");
  }
});

test("workflow, run, job, release and asset lists page through their API response fields", async t => {
  const calls = mockClient(t);
  await delivery.handlers.releases({repo: "acme/app", page: 2, per_page: 11});
  await delivery.handlers.release_assets({repo: "acme/app", release_id: 41, page: 3, per_page: 7});
  await delivery.handlers.workflows({repo: "acme/app", state: "active", page: 2, per_page: 10});
  await delivery.handlers.runs({repo: "acme/app", workflow_id: 12, status: "completed", exclude_pull_requests: true, page: 4});
  await delivery.handlers.jobs({repo: "acme/app", run_id: 98, per_page: 5});

  assert.deepEqual(calls.pages, [
    {path: "/repos/acme/app/releases", params: {page: 2, per_page: 11}, field: undefined},
    {path: "/repos/acme/app/releases/41/assets", params: {page: 3, per_page: 7}, field: undefined},
    {path: "/repos/acme/app/actions/workflows", params: {page: 2, per_page: 10}, field: "workflows"},
    {path: "/repos/acme/app/actions/workflows/12/runs", params: {page: 4, status: "completed", exclude_pull_requests: true}, field: "workflow_runs"},
    {path: "/repos/acme/app/actions/runs/98/jobs", params: {per_page: 5, filter: "latest"}, field: "jobs"}
  ]);
});

test("jobs default to the latest attempt filter", async t => {
  const calls = mockClient(t);
  await delivery.handlers.jobs({repo: "acme/app", run_id: 98});
  assert.deepEqual(calls.pages, [{path: "/repos/acme/app/actions/runs/98/jobs", params: {filter: "latest"}, field: "jobs"}]);
});

test("workflow state filters only the fetched page and preserves original pagination", async t => {
  let pageCalls = [];
  mockClient(t, {
    page: async (path, params, field) => {
      pageCalls.push({path, params, field});
      return {
        items: [{id: 1, state: "active"}, {id: 2, state: "disabled_manually"}],
        page: 3, per_page: 2, has_next: true, next_page: 4, total_count: 5
      };
    }
  });
  const result = await delivery.handlers.workflows({repo: "acme/app", state: "active", page: 3, per_page: 2});
  assert.deepEqual(pageCalls, [{path: "/repos/acme/app/actions/workflows", params: {page: 3, per_page: 2}, field: "workflows"}]);
  assert.deepEqual(result.items, [{id: 1, state: "active"}]);
  assert.equal(result.has_next, true);
  assert.equal(result.next_page, 4);
  assert.equal(result.filter_scope, "current_page");
  assert.match(result.note, /has_next/);
});

test("workflow file names are URL-encoded for run listing and dispatch", async t => {
  const calls = mockClient(t);
  const workflow = ".github/workflows/release.yml";
  await delivery.handlers.runs({workflow_id: workflow});
  const dispatched = await delivery.handlers.dispatch_workflow({workflow_id: workflow, ref: "main"});
  assert.equal(calls.pages[0].path, "/repos/owner/repo/actions/workflows/.github%2Fworkflows%2Frelease.yml/runs");
  assert.equal(calls.requests[0].path, "/repos/owner/repo/actions/workflows/.github%2Fworkflows%2Frelease.yml/dispatches");
  assert.equal(dispatched.workflow_id, workflow);
});

test("create and update release read back and verify submitted fields", async t => {
  const calls = mockClient(t, {
    request: async (method, path, body) => {
      const index = calls.requests.length;
      calls.requests.push({method, path, body});
      if (method === "POST") return {data: {id: 4294967301}, status: 201, headers: {}};
      if (method === "PATCH") return {data: null, status: 200, headers: {}};
      return {data: index < 2
        ? {id: 4294967301, tag_name: "v1.2", target_commitish: "refs/heads/main", name: "Version 1.2", body: "notes", draft: true, prerelease: false}
        : {id: 4294967301, tag_name: "v1.2", target_commitish: "resolved-target-sha", name: "Version 1.2", body: "updated", draft: false, prerelease: false}, status: 200, headers: {}};
    }
  });

  const created = await delivery.handlers.create_release({repo: "acme/app", tag_name: "v1.2", target_commitish: "main", name: "Version 1.2", body: "notes", draft: true, prerelease: false});
  const updated = await delivery.handlers.update_release({repo: "acme/app", release_id: 4294967301, target_commitish: "release-branch", body: "updated", draft: false});
  assert.equal(created.verified, true);
  assert.equal(updated.verified, true);
  assert.deepEqual(created.verification.unchecked_fields, ["target_commitish"]);
  assert.deepEqual(updated.verification.unchecked_fields, ["target_commitish"]);
  assert.deepEqual(calls.requests.map(call => [call.method, call.path]), [
    ["POST", "/repos/acme/app/releases"],
    ["GET", "/repos/acme/app/releases/4294967301"],
    ["PATCH", "/repos/acme/app/releases/4294967301"],
    ["GET", "/repos/acme/app/releases/4294967301"]
  ]);
  assert.deepEqual(calls.requests[0].body, {tag_name: "v1.2", target_commitish: "main", name: "Version 1.2", body: "notes", draft: true, prerelease: false});
  assert.deepEqual(calls.requests[2].body, {target_commitish: "release-branch", body: "updated", draft: false});
});

test("release writes fail closed when read-back differs", async t => {
  const calls = mockClient(t, {
    request: async (method, path, body) => {
      calls.requests.push({method, path, body});
      return method === "POST"
        ? {data: {id: 41}, status: 201, headers: {}}
        : {data: {id: 41, tag_name: "v1", name: "different"}, status: 200, headers: {}};
    }
  });
  await assert.rejects(delivery.handlers.create_release({tag_name: "v1", name: "expected"}), /name 读回核验失败/);
  assert.equal(calls.requests.length, 2);
});

test("dispatch sends a JSON object and reports accepted without claiming a run started", async t => {
  const calls = mockClient(t, {
    request: async (method, path, body) => {
      calls.requests.push({method, path, body});
      return {data: null, status: 204, headers: {}};
    }
  });
  const result = await delivery.handlers.dispatch_workflow({workflow_id: 12, ref: "main", inputs: "{\"version\":\"1.0\"}"});
  assert.deepEqual(calls.requests, [{method: "POST", path: "/repos/owner/repo/actions/workflows/12/dispatches", body: {ref: "main", inputs: {version: "1.0"}}}]);
  assert.equal(result.accepted, true);
  assert.equal(result.http_status, 204);
  assert.equal(Object.prototype.hasOwnProperty.call(result, "success"), false);
  assert.match(result.message, /不确认/);
});

test("run actions use only the documented POST paths and expose accepted status", async t => {
  const statuses = [201, 202, 204];
  const calls = mockClient(t, {
    request: async (method, path, body) => {
      calls.requests.push({method, path, body});
      return {data: null, status: statuses[calls.requests.length - 1], headers: {}};
    }
  });
  const results = [];
  for (const action of ["rerun", "rerun_failed", "cancel"]) {
    const result = await delivery.handlers.run_action({run_id: 98, action});
    results.push(result);
    assert.equal(result.accepted, true);
    assert.equal(Object.prototype.hasOwnProperty.call(result, "success"), false);
  }
  assert.deepEqual(calls.requests.map(call => [call.method, call.path]), [
    ["POST", "/repos/owner/repo/actions/runs/98/rerun"],
    ["POST", "/repos/owner/repo/actions/runs/98/rerun-failed-jobs"],
    ["POST", "/repos/owner/repo/actions/runs/98/cancel"]
  ]);
  assert.deepEqual(results.map(result => result.http_status), statuses);
});

test("GitHub IDs above 32-bit range are preserved and unsafe integers rejected", async t => {
  const calls = mockClient(t);
  await delivery.handlers.run_action({run_id: "1234567890123", action: "cancel"});
  await delivery.handlers.release({release_id: 4294967301});
  await delivery.handlers.jobs({run_id: 9876543210123});
  assert.deepEqual(calls.requests.map(call => call.path), [
    "/repos/owner/repo/actions/runs/1234567890123/cancel",
    "/repos/owner/repo/releases/4294967301"
  ]);
  assert.deepEqual(calls.pages.map(call => [call.path, call.params.filter]), [
    ["/repos/owner/repo/actions/runs/9876543210123/jobs", "latest"]
  ]);
  await assert.rejects(delivery.handlers.run_action({run_id: "9007199254740992", action: "cancel"}), /正安全整数/);
  assert.equal(calls.requests.length, 2);
});

test("asset transfer delegates to the shared binary client helpers", async t => {
  const calls = mockClient(t);
  const upload = await delivery.handlers.upload_asset({repo: "acme/app", release_id: 41, local_path: "artifact.zip", name: "release.zip"});
  const download = await delivery.handlers.download_asset({repo: "acme/app", asset_id: 71, destination: "downloads/release.zip"});
  assert.deepEqual(upload, {id: 71, name: "release.zip"});
  assert.deepEqual(download, {destination: "downloads/release.zip", size: 4});
  assert.equal(calls.uploads.length, 1);
  assert.equal(calls.uploads[0].release_id, 41);
  assert.equal(calls.downloads.length, 1);
  assert.equal(calls.downloads[0].asset_id, 71);
});

test("required IDs, enums, booleans, pagination and JSON object inputs are validated before writes", async t => {
  const calls = mockClient(t);
  await assert.rejects(delivery.handlers.release({}), /请提供 release_id/);
  await assert.rejects(delivery.handlers.update_release({release_id: 0, name: "x"}), /release_id/);
  await assert.rejects(delivery.handlers.upload_asset({local_path: "artifact.zip"}), /请提供 release_id/);
  await assert.rejects(delivery.handlers.download_asset({destination: "out.zip"}), /请提供 asset_id/);
  await assert.rejects(delivery.handlers.jobs({}), /请提供 run_id/);
  await assert.rejects(delivery.handlers.run_action({action: "cancel"}), /请提供 run_id/);
  await assert.rejects(delivery.handlers.dispatch_workflow({ref: "main", inputs: {}}), /请提供 workflow_id/);
  await assert.rejects(delivery.handlers.dispatch_workflow({workflow_id: 1, ref: "main", inputs: []}), /inputs 必须是 JSON 对象/);
  await assert.rejects(delivery.handlers.dispatch_workflow({workflow_id: 1, inputs: {}}), /请提供 ref/);
  await assert.rejects(delivery.handlers.run_action({run_id: 1, action: "delete"}), /仅支持/);
  await assert.rejects(delivery.handlers.workflows({state: "paused"}), /state 仅支持/);
  await assert.rejects(delivery.handlers.runs({status: ["completed"]}), /status 必须是字符串/);
  await assert.rejects(delivery.handlers.runs({exclude_pull_requests: "yes"}), /exclude_pull_requests 必须为 true 或 false/);
  await assert.rejects(delivery.handlers.releases({page: true}), /page 必须是整数/);
  await assert.rejects(delivery.handlers.create_release({tag_name: "v1", draft: "yes"}), /draft 必须为 true 或 false/);
  await assert.rejects(delivery.handlers.runs({status: "paused"}), /status 仅支持/);
  await assert.rejects(delivery.handlers.runs({status: "startup_failure"}), /status 仅支持/);
  assert.equal(calls.requests.length, 0);
  assert.equal(calls.pages.length, 0);
  assert.equal(calls.uploads.length, 0);
  assert.equal(calls.downloads.length, 0);
});