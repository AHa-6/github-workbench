"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("../node_modules/typescript");

require.extensions[".ts"] = (module, filename) => {
  const source = fs.readFileSync(filename, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: {target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS}
  }).outputText;
  module._compile(output, filename);
};

const collab = require("../src/collab.ts");
const toolNames = [
  "issues", "issue", "create_issue", "update_issue", "comments", "add_comment",
  "pulls", "pull", "create_pull", "update_pull", "reviews", "review_pull", "merge_pull"
];

function jsonResponse(statusCode, data, headers = {}) {
  return {statusCode, content: data === undefined ? "" : JSON.stringify(data), headers};
}

function fixture(t, options = {}) {
  const previousTools = globalThis.Tools;
  const previousConfig = globalThis.PluginConfig;
  const calls = [];
  let issue = {number: 17, title: "old issue", body: "original", state: "open", state_reason: null, labels: ["bug"], assignees: [], milestone: null};
  const pulls = new Map([[31, {
    number: 31, title: "existing PR", body: "details", state: "open", draft: true,
    maintainer_can_modify: true, head: {ref: "feature", sha: "head-sha"}, base: {ref: "main"}, merged: false
  }]]);
  let nextIssue = 17;
  let nextPull = 31;
  // Real GitHub comment/review ids are global and already exceed int32 (e.g.
  // 6656807519). Starting the fixture near that magnitude is what catches the
  // class of bug where a global id is validated with per-repo number bounds.
  let nextComment = 6656807518;
  let nextReview = 6656807600;
  let comment;
  let review;

  globalThis.PluginConfig = {
    use: async (_key, defaults) => ({
      ...defaults, token: "test-token", api_base: "https://api.github.com",
      default_repo: "owner/repo", timeout_ms: 1000
    })
  };
  globalThis.Tools = {
    System: {sleep: async () => {}},
    Net: {
      http: async request => {
        const url = new URL(request.url);
        const segments = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        const tail = segments.slice(3);
        const body = request.body ? JSON.parse(request.body) : undefined;
        const call = {method: request.method, pathname: url.pathname, search: url.searchParams, body, headers: request.headers};
        calls.push(call);
        if (options.failNextWrite && request.method !== "GET" && request.method !== "HEAD") {
          options.failNextWrite = false;
          throw new Error("simulated lost write response");
        }

        if (request.headers["X-GitHub-Api-Version"] !== "2022-11-28") {
          return jsonResponse(400, {message: "missing API version"});
        }
        if (tail[0] === "issues" && tail.length === 1 && request.method === "GET") {
          const mixed = [issue, {number: 31, pull_request: {url: "https://api.github.com/repos/owner/repo/pulls/31"}}];
          return jsonResponse(200, mixed, {Link: '<https://api.github.com/repos/owner/repo/issues?page=3>; rel="next"'});
        }
        if (tail[0] === "issues" && tail.length === 1 && request.method === "POST") {
          nextIssue += 1;
          issue = {...body, number: nextIssue, state: "open", labels: body.labels || [], assignees: body.assignees || [], milestone: body.milestone ?? null};
          return jsonResponse(201, issue);
        }
        if (tail[0] === "issues" && tail[1] === "comments" && tail.length === 3 && request.method === "GET") {
          return Number(tail[2]) === comment?.id ? jsonResponse(200, comment) : jsonResponse(404, {message: "Not Found"});
        }
        if (tail[0] === "issues" && tail.length === 3 && tail[2] === "comments" && request.method === "GET") return jsonResponse(200, []);
        if (tail[0] === "issues" && tail.length === 3 && tail[2] === "comments" && request.method === "POST") {
          nextComment += 1;
          comment = {id: nextComment, body: body.body};
          return jsonResponse(201, comment);
        }
        if (tail[0] === "issues" && tail.length === 2 && request.method === "GET") {
          return Number(tail[1]) === issue.number ? jsonResponse(200, issue) : jsonResponse(404, {message: "Not Found"});
        }
        if (tail[0] === "issues" && tail.length === 2 && request.method === "PATCH") {
          issue = {...issue, ...body};
          return jsonResponse(200, issue);
        }
        if (tail[0] === "pulls" && tail.length === 1 && request.method === "GET") return jsonResponse(200, [...pulls.values()]);
        if (tail[0] === "pulls" && tail.length === 1 && request.method === "POST") {
          nextPull += 1;
          const created = {
            ...body, number: nextPull, state: "open", merged: false,
            head: {ref: body.head.split(":").pop(), sha: "new-head-sha"}, base: {ref: body.base}
          };
          pulls.set(nextPull, created);
          return jsonResponse(201, created);
        }
        if (tail[0] === "pulls" && tail.length === 2 && request.method === "GET") {
          const item = pulls.get(Number(tail[1]));
          return item ? jsonResponse(200, item) : jsonResponse(404, {message: "Not Found"});
        }
        if (tail[0] === "pulls" && tail.length === 2 && request.method === "PATCH") {
          const number = Number(tail[1]);
          pulls.set(number, {...pulls.get(number), ...body});
          return jsonResponse(200, pulls.get(number));
        }
        if (tail[0] === "pulls" && tail[1] === "31" && tail[2] === "reviews" && tail.length === 3 && request.method === "GET") {
          return jsonResponse(200, [review].filter(Boolean));
        }
        if (tail[0] === "pulls" && tail[1] === "31" && tail[2] === "reviews" && tail.length === 3 && request.method === "POST") {
          nextReview += 1;
          review = {id: nextReview, state: body.event === "APPROVE" ? "APPROVED" : "PENDING", pull_request_url: "https://api.github.com/repos/owner/repo/pulls/31", ...body};
          return jsonResponse(200, review);
        }
        if (tail[0] === "pulls" && tail[1] === "31" && tail[2] === "reviews" && tail.length === 4 && request.method === "GET") {
          return review && Number(tail[3]) === review.id ? jsonResponse(200, review) : jsonResponse(404, {message: "Not Found"});
        }
        if (tail[0] === "pulls" && tail[1] === "31" && tail[2] === "merge" && request.method === "PUT") {
          if (body.sha !== pulls.get(31).head.sha) return jsonResponse(405, {message: "Head branch was modified"});
          pulls.set(31, {...pulls.get(31), merged: true, merged_at: "2026-11-26T00:00:00Z"});
          return jsonResponse(200, {merged: true, sha: "merge-sha"});
        }
        return jsonResponse(404, {message: `Unexpected ${request.method} ${url.pathname}`});
      }
    }
  };

  t.after(() => {
    if (previousTools === undefined) delete globalThis.Tools;
    else globalThis.Tools = previousTools;
    if (previousConfig === undefined) delete globalThis.PluginConfig;
    else globalThis.PluginConfig = previousConfig;
  });
  return {calls, pulls};
}

test("exports 13 requested tools and supports the current hub UI names", async t => {
  const {calls} = fixture(t);
  assert.deepEqual(collab.specs.map(spec => spec.name), toolNames);
  assert.equal(Object.keys(collab.handlers).length, 15);
  assert.equal(collab.handlers.pull_requests, collab.handlers.pulls);
  assert.equal(collab.handlers.create_pull_request, collab.handlers.create_pull);

  const result = await collab.handlers.issues({repo: "owner/repo", state: "open", labels: ["bug"], page: 2, per_page: 5});
  assert.equal(result.page, 2);
  assert.equal(result.per_page, 5);
  assert.equal(result.has_next, true);
  assert.deepEqual(result.items.map(item => item.number), [17]);
  assert.equal(calls[0].pathname, "/repos/owner/repo/issues");
  assert.equal(calls[0].search.get("page"), "2");
  assert.equal(calls[0].search.get("per_page"), "5");
  assert.equal(calls[0].search.get("labels"), "bug");
  assert.equal(calls[0].headers["X-GitHub-Api-Version"], "2022-11-28");
});

test("required numbers, enums, arrays, and review comment fields fail before requests", async t => {
  const {calls} = fixture(t);
  await assert.rejects(collab.handlers.issue({repo: "owner/repo"}), /issue_number/);
  await assert.rejects(collab.handlers.pull({repo: "owner/repo"}), /pull_number/);
  await assert.rejects(collab.handlers.comments({repo: "owner/repo"}), /issue_number/);
  await assert.rejects(collab.handlers.issues({repo: "owner/repo", state: "pending"}), /state/);
  await assert.rejects(collab.handlers.create_issue({repo: "owner/repo", title: "new", labels: "not-json"}), /labels/);
  await assert.rejects(collab.handlers.create_pull({repo: "owner/repo", title: "new", head: "feature", base: "main", draft: null}), /draft/);
  await assert.rejects(collab.handlers.review_pull({repo: "owner/repo", pull_number: 31, comments: [{path: "src/a.ts", body: "fix"}]}), /position 或 line/);
  assert.equal(calls.length, 0);
});

test("writes preserve nullable, empty, and false values and GET-verify results", async t => {
  const {calls} = fixture(t);
  const createdIssue = await collab.handlers.create_issue({repo: "owner/repo", title: "new issue", body: "", labels: ["bug"]});
  assert.equal(createdIssue.verified, true);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].body.body, "");
  assert.equal(calls[1].method, "GET");
  assert.match(calls[1].pathname, /\/issues\/18$/);

  const updatedIssue = await collab.handlers.update_issue({repo: "owner/repo", issue_number: 18, body: null, labels: [], assignees: [], state: "closed"});
  assert.equal(updatedIssue.verified, true);
  const patchIssue = calls.find(call => call.method === "PATCH" && /\/issues\/18$/.test(call.pathname));
  assert.equal(patchIssue.body.body, null);
  assert.deepEqual(patchIssue.body.labels, []);
  assert.deepEqual(patchIssue.body.assignees, []);
  assert.equal(calls.at(-1).method, "GET");

  const createdPull = await collab.handlers.create_pull({repo: "owner/repo", title: "new PR", head: "feature/new", base: "main", body: "", draft: false, maintainer_can_modify: false});
  assert.equal(createdPull.verified, true);
  const postPull = calls.find(call => call.method === "POST" && call.pathname.endsWith("/pulls"));
  assert.equal(postPull.body.body, "");
  assert.equal(postPull.body.draft, false);
  assert.equal(postPull.body.maintainer_can_modify, false);
  assert.equal(calls.at(-1).method, "GET");
});

test("discussion comments are generic and reviews use the pull reviews endpoint", async t => {
  const {calls} = fixture(t);
  const comment = await collab.handlers.add_comment({repo: "owner/repo", issue_number: 31, body: "PR discussion"});
  assert.equal(comment.verified, true);
  assert.ok(calls.some(call => call.method === "POST" && call.pathname === "/repos/owner/repo/issues/31/comments"));
  // Verify against the id the server actually returned; hardcoding a small number
  // would hide the global-id magnitude that real GitHub responses use.
  assert.equal(typeof comment.id, "number");
  assert.ok(comment.id > 2147483647, `comment id should exceed int32, got ${comment.id}`);
  assert.ok(calls.some(call => call.method === "GET" && call.pathname === `/repos/owner/repo/issues/comments/${comment.id}`));

  const list = await collab.handlers.reviews({repo: "owner/repo", pull_number: 31, page: 2});
  assert.deepEqual(list.items, []);
  assert.ok(calls.some(call => call.method === "GET" && call.pathname === "/repos/owner/repo/pulls/31/reviews" && call.search.get("page") === "2"));
  const submitted = await collab.handlers.review_pull({repo: "owner/repo", pull_number: 31, event: "APPROVE"});
  assert.equal(submitted.verified, true);
  assert.ok(calls.some(call => call.method === "POST" && call.pathname === "/repos/owner/repo/pulls/31/reviews"));
  // Same reasoning as the comment id: review ids are global, not per-repo.
  assert.ok(submitted.id > 2147483647, `review id should exceed int32, got ${submitted.id}`);
  assert.ok(calls.some(call => call.method === "GET" && call.pathname === `/repos/owner/repo/pulls/31/reviews/${submitted.id}`));
});

test("merge requires a matching head SHA, sends it in PUT, and never retries writes", async t => {
  const {calls, pulls} = fixture(t);
  await assert.rejects(collab.handlers.merge_pull({repo: "owner/repo", pull_number: 31}), /expected_head_sha/);
  assert.equal(calls.length, 0);

  pulls.set(31, {...pulls.get(31), head: {ref: "feature", sha: "changed-sha"}});
  await assert.rejects(collab.handlers.merge_pull({repo: "owner/repo", pull_number: 31, expected_head_sha: "head-sha"}), /未执行合并/);
  assert.equal(calls.filter(call => call.method === "PUT").length, 0);

  pulls.set(31, {...pulls.get(31), head: {ref: "feature", sha: "head-sha"}});
  const result = await collab.handlers.merge_pull({repo: "owner/repo", pull_number: 31, expected_head_sha: "head-sha", merge_method: "squash"});
  assert.equal(result.verified, true);
  const put = calls.find(call => call.method === "PUT");
  assert.equal(put.pathname, "/repos/owner/repo/pulls/31/merge");
  assert.deepEqual(put.body, {sha: "head-sha", merge_method: "squash"});
  assert.equal(calls.at(-1).method, "GET");

  const failed = fixture(t, {failNextWrite: true});
  await assert.rejects(collab.handlers.create_issue({repo: "owner/repo", title: "uncertain"}), /写入结果未知/);
  assert.equal(failed.calls.filter(call => call.method === "POST").length, 1);
  assert.equal(failed.calls.filter(call => call.method === "GET").length, 0);
});