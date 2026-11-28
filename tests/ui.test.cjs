"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Exercise current source without building or touching dist. After the main build,
// GITHUB_UI_TEST_BUILT=1 exercises exactly dist/ui/hub.js with the same tests.
const built = process.env.GITHUB_UI_TEST_BUILT === "1";
const screenFile = path.join(__dirname, built ? "../dist/ui/hub.js" : "../src/ui/hub.ts");
const screenSource = fs.readFileSync(screenFile, "utf8");
const screenCode = built ? screenSource : require("typescript").transpileModule(screenSource, {
  fileName: screenFile,
  compilerOptions: { target: 7, module: 1 }
}).outputText;
const screenScript = new vm.Script(screenCode, { filename: screenFile });
const plain = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setImmediate(resolve));
const publicSettings = (extra = {}) => ({
  auth_configured: true, token_source: "workbench", api_base: "https://api.github.com",
  default_repo: "demo/project", default_branch: "", timeout_ms: 20000, ...extra
});
const page = (rows, hasNext = false, next = null) => ({ items: rows, has_next: hasNext, next_page: next });

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function planFor(params, now, extra = {}) {
  return {
    plan_id: "reviewed-plan", repo: params.repo, branch: params.branch || "main",
    base_sha: "a".repeat(40), remote_dir: params.remote_dir,
    files: [{ path: (params.remote_dir ? params.remote_dir + "/" : "") + "README.md", action: "add", size: 3 }],
    unchanged: 0, skipped: [], total_bytes: 3, expires_at: new Date(now + 15 * 60000).toISOString(),
    empty_repo: false, ...extra
  };
}

// Only factories actually declared by compose-dsl.d.ts are available. Missing
// APIs throw, and no networking, files, clipboard or browser host is supplied.
function harness(options = {}) {
  let now = Date.parse("2026-11-26T00:00:00Z");
  let saved = publicSettings(options.settings);
  let dirty = false;
  let tree;
  let disposed = false;
  let lateSetters = 0;
  const states = new Map(), refs = new Map(), effects = new Map(), pendingEffects = [];
  const calls = [];
  const factories = {};
  for (const type of ["Text", "SelectableText", "TextField", "Button", "Card", "Column", "Row", "FlowRow", "Box", "Surface", "Icon", "Switch", "LazyColumn", "LinearProgressIndicator"]) {
    factories[type] = (props = {}, children = []) => ({ type, props, children });
  }
  const UI = new Proxy(factories, { get(target, key) {
    assert.ok(Object.hasOwn(target, key), `Undeclared UI factory: ${String(key)}`);
    return target[key];
  } });
  const colorScheme = Object.fromEntries([
    "surface", "onSurface", "onSurfaceVariant", "surfaceContainerLow", "surfaceContainerHigh",
    "primary", "onPrimary", "error", "errorContainer", "onErrorContainer"
  ].map(key => [key, `theme.${key}`]));
  const ctx = {
    UI, MaterialTheme: { colorScheme },
    useState(key, value) {
      if (!states.has(key)) states.set(key, value);
      return [states.get(key), next => {
        if (disposed) lateSetters++;
        states.set(key, next);
        dirty = true;
      }];
    },
    useRef(key, value) {
      if (!refs.has(key)) refs.set(key, { current: value });
      return refs.get(key);
    },
    useEffect(key, setup, dependencies) {
      if (!effects.has(key)) {
        const entry = { dependencies, setup, cleanup: null };
        effects.set(key, entry);
        pendingEffects.push(entry);
      }
    }
  };
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const module = { exports: {} };
  const sandbox = {
    module, exports: module.exports, Date: Clock,
    ToolPkg: { ipc: { call: async (channel, args) => {
      calls.push({ channel, ...plain(args) });
      if (channel === "github.settings") {
        assert.ok(args.op === "get" || args.op === "save", "Unknown settings operation");
        if (options.settingsCall) return options.settingsCall(args, { saved, now });
        if (args.op === "save") {
          const { op, token, clear_token, ...config } = args;
          saved = publicSettings({ ...saved, ...config,
            auth_configured: token ? true : clear_token ? false : saved.auth_configured,
            token_source: token ? "workbench" : clear_token ? "none" : saved.token_source
          });
        }
        return { ...saved };
      }
      assert.equal(channel, "github.invoke", "Undeclared IPC channel");
      const handler = options.handlers?.[args.tool];
      if (!handler) throw new Error(`Unexpected offline tool: ${args.tool}`);
      return handler(args.params, { now });
    } } }
  };
  screenScript.runInNewContext(sandbox);
  const screen = module.exports.default;

  function render() {
    assert.equal(disposed, false, "Cannot render a disposed screen");
    dirty = false;
    tree = screen(ctx);
    assert.equal(tree.type, "LazyColumn");
    for (const effect of pendingEffects.splice(0)) effect.cleanup = effect.setup();
    return tree;
  }
  function nodes(type, root = tree) {
    if (!root) return [];
    return [ ...(root.type === type ? [root] : []), ...(root.children || []).flatMap(child => nodes(type, child)) ];
  }
  function one(type, predicate, description = type) {
    const matches = nodes(type).filter(predicate);
    assert.equal(matches.length, 1, `Expected one ${description}, found ${matches.length}`);
    return matches[0];
  }
  const h = {
    calls,
    get state() { return states.get("github.hub.state"); },
    get tree() { return tree; },
    get lateSetters() { return lateSetters; },
    render, nodes,
    field: key => one("TextField", n => n.props.key === key, `field ${key}`),
    button: label => one("Button", n => n.props.text === label, `button ${label}`),
    // Tabs and list rows are clickable Surfaces that carry their label in a child
    // Text node, so lookup matches the composed content instead of props.text.
    tap: label => one("Surface", n => (n.children || []).some(child =>
      child.type === "Row" && (child.children || []).some(node => node.type === "Text" && node.props.text === label)
    ), `tappable ${label}`),
    tab: value => one("Surface", n => n.props.key === `tab-${value}`, `tab ${value}`),
    text() { return [...nodes("Text"), ...nodes("SelectableText")].map(n => n.props.text).join("\n"); },
    requests: tool => calls.filter(call => call.channel === "github.invoke" && call.tool === tool),
    advance(ms) { now += ms; },
    async settle() {
      // No wall-clock sleep: let IPC promises and scheduled state changes settle.
      for (let round = 0; round < 40; round++) {
        await tick();
        if (disposed) return;
        if (dirty) render();
        if (!dirty && !h.state.busy) return;
      }
      assert.fail(`Offline UI did not settle: ${h.state?.busy}`);
    },
    async mount() { render(); await h.settle(); return h; },
    async click(label) {
      const node = h.button(label);
      assert.equal(node.props.enabled, true, `Disabled button: ${label}`);
      await node.props.onClick();
      await h.settle();
    },
    // Tabs are Surfaces keyed tab-<id>; use the human-visible label to pick one.
    async clickTab(label) {
      const node = h.tab(TAB_IDS[label]);
      assert.equal(node.props.enabled, undefined, `Disabled tab: ${label}`);
      await node.props.onClick();
      await h.settle();
    },
    async input(key, value) {
      const node = h.field(key);
      assert.equal(node.props.readOnly, false, `Read-only field: ${key}`);
      node.props.onValueChange(value);
      await h.settle();
    },
    async switchTo(value) {
      const node = one("Switch", () => true);
      assert.equal(node.props.enabled, true);
      node.props.onCheckedChange(value);
      await h.settle();
    },
    dispose() {
      for (const effect of effects.values()) effect.cleanup?.();
      disposed = true;
    }
  };
  return h;
}

const TAB_IDS = { 浏览: "browse", 仓库: "repositories", 上传: "upload", 协作: "collaboration", 发布: "publish", 设置: "settings" };

async function uploadScreen(handlers = {}, options = {}) {
  let serial = 0;
  const h = await harness({ ...options, handlers: {
    upload_preview: (params, { now }) => planFor(params, now, { plan_id: `plan-${++serial}` }),
    ...handlers
  } }).mount();
  await h.clickTab("上传");
  await h.input("upload-local", "./site");
  await h.input("upload-remote", "docs");
  return h;
}

async function reviewedUpload(handlers = {}, options = {}) {
  const h = await uploadScreen(handlers, options);
  await h.click("生成上传预览");
  assert.ok(h.state.plan, h.state.error);
  return h;
}

test("offline render reaches every tab and only invokes settings on mount", async () => {
  const h = await harness({ settings: { token_source: "workbench" } }).mount();
  for (const tab of ["浏览", "仓库", "上传", "协作", "发布", "设置"]) {
    await h.clickTab(tab);
    assert.match(h.text(), /GitHub 工作台/);
    assert.ok(h.nodes("Card").length);
    // Visual layer must survive: every card title carries a Material icon badge,
    // and every tab is an icon pill rather than bare text.
    for (const card of h.nodes("Card")) {
      if (!card.props.key) continue;
      assert.ok(h.nodes("Icon", card).length, `Card ${card.props.key} has no icon badge`);
    }
    assert.ok(h.nodes("Icon").length >= 6, "Tab bar icons missing");
  }
  // The active tab is filled with the accent colour, inactive tabs are not.
  await h.clickTab("设置");
  const tabs = h.nodes("Surface").filter(node => String(node.props.key || "").startsWith("tab-"));
  assert.equal(tabs.length, 6);
  const active = tabs.filter(node => node.props.containerColor === "theme.primary");
  assert.equal(active.length, 1);
  assert.equal(active[0].props.key, "tab-settings");

  // Layout guards, both learned from the real device:
  // 1. Horizontal contentPadding on the scroll shell shifted children right
  //    without narrowing them, so cards overflowed and were clipped.
  // 2. weight on the header Column pushed the title over the icon badge.
  const shell = h.tree;
  assert.equal(shell.type, "LazyColumn");
  assert.equal(shell.props.contentPadding.horizontal, undefined, "horizontal contentPadding clips cards");
  assert.ok(shell.props.contentPadding.top > 0);
  const header = shell.children[0];
  assert.equal(header.type, "Box", "each row is wrapped to own its horizontal inset");
  assert.equal(header.props.paddingHorizontal, 12);
  const headerRow = header.children[0];
  assert.equal(headerRow.type, "Row");
  assert.ok(headerRow.children.every(node => node.props.weight === undefined),
    "header children must not use weight or the title overlaps the badge");

  assert.match(h.text(), /来源：工作台设置/);
  assert.deepEqual(h.calls, [{ channel: "github.settings", op: "get" }]);
});

test("token is password-only, never restored from responses, and cleared after save", async () => {
  const savedToken = "saved-token-must-never-render";
  const newToken = "typed-token-for-save";
  const h = await harness({ settings: { token: savedToken } }).mount();
  await h.clickTab("设置");
  assert.equal(h.field("settings-token").props.value, "");
  assert.equal(h.field("settings-token").props.isPassword, true);
  assert.equal(JSON.stringify(h.tree).includes(savedToken), false);
  assert.equal(JSON.stringify(h.state).includes(savedToken), false);
  await h.input("settings-token", newToken);
  assert.equal(h.text().includes(newToken), false);
  assert.equal(h.field("settings-token").props.isPassword, true);
  await h.click("保存设置");
  assert.equal(h.field("settings-token").props.value, "");
  assert.equal(JSON.stringify(h.tree).includes(newToken), false);
  assert.equal(JSON.stringify(h.state).includes(newToken), false);
  assert.equal(h.calls.filter(c => c.op === "save")[0].token, newToken);
  assert.ok(h.calls.filter(c => c.op === "get").every(c => !Object.hasOwn(c, "token")));
  await h.switchTo(true);
  assert.equal(h.field("settings-token").props.readOnly, true);
  await h.click("保存设置");
  const clear = h.calls.filter(c => c.op === "save").at(-1);
  assert.equal(clear.clear_token, true);
  assert.equal(Object.hasOwn(clear, "token"), false);
});

test("failed settings save redacts typed token and Bearer text without leaking into labels", async () => {
  const secret = "secret-that-must-be-redacted";
  const h = await harness({ settingsCall: args => {
    if (args.op === "get") return publicSettings();
    throw new Error(`server echoed ${args.token}; Authorization: Bearer bearer-secret`);
  } }).mount();
  await h.clickTab("设置");
  await h.input("settings-token", secret);
  await h.click("保存设置");
  assert.match(h.state.error, /已隐藏令牌/);
  assert.equal(h.text().includes(secret), false);
  assert.equal(h.text().includes("bearer-secret"), false);
  assert.equal(h.field("settings-token").props.isPassword, true);
  assert.equal(h.state.busy, "");
});

test("settings validate backend timeout boundaries and API-host credential change before IPC", async () => {
  const h = await harness().mount();
  await h.clickTab("设置");
  for (const timeout of ["999", "120001", "2000.5", "not-a-number"]) {
    await h.input("settings-timeout", timeout);
    await h.click("保存设置");
    assert.match(h.state.error, /1000 至 120000/);
  }
  assert.equal(h.calls.filter(c => c.op === "save").length, 0);
  for (const timeout of ["1000", "120000"]) {
    await h.input("settings-timeout", timeout);
    await h.click("保存设置");
    assert.equal(h.state.error, "");
    assert.equal(h.calls.filter(c => c.op === "save").at(-1).timeout_ms, Number(timeout));
  }
  await h.input("settings-api", "https://enterprise.example/api/v3");
  await h.click("保存设置");
  assert.match(h.state.error, /更换 API 主机/);
  assert.equal(h.calls.filter(c => c.op === "save").length, 2);
  await h.input("settings-token", "bad token");
  await h.click("保存设置");
  assert.match(h.state.error, /空白字符/);
  assert.equal(h.calls.filter(c => c.op === "save").length, 2);
});

test("browse page lists repositories and opens a directory level", async () => {
  const h = await harness({ handlers: {
    repositories: () => ({ items: [
      { full_name: "o/alpha", private: false, language: "Kotlin", stargazers_count: 3 },
      { full_name: "o/beta", private: true, language: null, stargazers_count: 0 }
    ], has_next: false, next_page: null, page: 1, per_page: 50 }),
    file: params => params.path === ""
      ? { type: "dir", path: "", items: [
          { name: "src", path: "src", type: "dir", size: 0 },
          { name: "README.md", path: "README.md", type: "file", size: 1234 }
        ] }
      : { type: "dir", path: "src", items: [{ name: "Main.kt", path: "src/Main.kt", type: "file", size: 42 }] }
  } }).mount();

  // The default tab is the browse page and it starts empty.
  assert.equal(h.state.tab, "browse");
  assert.equal(h.state.browse.repos, null);

  await h.click("加载仓库列表");
  assert.ok(!h.state.error, `Unexpected error: ${h.state.error}`);
  assert.equal(h.state.browse.repos.length, 2);
  assert.match(h.state.notice, /共 2 个仓库/);
  // Rows must render from the unwrapped envelope, not a nested .items lookup.
  const rows = h.nodes("Surface").filter(node => String(node.props.key || "").startsWith("repo-"));
  assert.equal(rows.length, 2);
  assert.match(h.text(), /o\/alpha/);
  assert.match(h.text(), /私有/);

  // Picking a repository loads its root directory.
  await rows[0].props.onClick();
  await h.settle();
  assert.equal(h.state.repo, "o/alpha");
  const entries = h.nodes("Surface").filter(node => String(node.props.key || "").startsWith("entry-"));
  assert.equal(entries.length, 2);

  // Descending into a subdirectory replaces the listing.
  const dir = entries.find(node => node.props.key === "entry-src");
  await dir.props.onClick();
  await h.settle();
  assert.equal(h.state.browse.path, "src");
  assert.match(h.text(), /Main\.kt/);
});

test("branch rows are tappable and set the upload target", async () => {
  const h = await harness({ handlers: {
    repository: () => ({ full_name: "o/r", default_branch: "main", private: false }),
    branches: () => ({
      items: [{ name: "main", protected: true }, { name: "next", protected: false }],
      has_next: false
    })
  } }).mount();
  await h.clickTab("仓库");
  await h.input("current-repo", "o/r");
  await h.click("读取分支");
  const rows = h.nodes("Surface").filter(node => String(node.props.key || "").startsWith("branch-"));
  assert.equal(rows.length, 2);
  // Protected branches say so; the rest advertise the tap action.
  assert.match(h.text(), /受保护分支/);
  assert.match(h.text(), /点击用作上传目标/);
  const next = rows.find(node => node.props.key === "branch-next");
  assert.equal(typeof next.props.onClick, "function");
  await next.props.onClick();
  await h.settle();
  assert.equal(h.state.tab, "upload");
  assert.equal(h.field("upload-branch").props.value, "next");
  assert.match(h.state.notice, /next/);
});

test("confirmed settings survive get failure; repository changes clear target-specific branches", async () => {
  let saveResponse;
  const h = await reviewedUpload({ repository: () => ({ default_branch: "trunk" }) }, {
    settings: { default_branch: "upload-default" },
    settingsCall: args => {
      if (args.op === "save") {
        const { op, token, clear_token, ...config } = args;
        saveResponse = publicSettings(config);
        return { ...saveResponse, token: "must-not-be-restored" };
      }
      if (saveResponse) throw new Error("get unavailable");
      return publicSettings({ default_branch: "upload-default" });
    }
  });
  await h.clickTab("仓库");
  await h.click("读取仓库");
  await h.clickTab("协作");
  await h.click("拉取请求");
  assert.equal(h.field("pr-base").props.value, "trunk");
  await h.input("pr-head", "feature");
  await h.clickTab("上传");
  await h.input("upload-branch", "old-upload-branch");
  await h.clickTab("设置");
  await h.input("settings-token", "new-secret");
  await h.input("settings-repo", "demo/new-project");
  await h.click("保存设置");
  assert.match(h.state.error, /读取已保存设置失败/);
  assert.match(h.state.notice, /设置已保存/);
  assert.equal(h.state.repo, "demo/new-project");
  assert.equal(h.state.settings.default_repo, "demo/new-project");
  assert.equal(h.state.settingsDraft.token, "");
  assert.equal(JSON.stringify(h.state).includes("must-not-be-restored"), false);
  assert.equal(h.state.upload.branch, "");
  assert.equal(h.state.collaboration.head, "");
  assert.equal(h.state.collaboration.base, "");
  assert.equal(h.state.plan, null);
});

test("API change on same repo clears old branch drafts, while repository metadata supplies PR base", async () => {
  const h = await harness({ settings: { default_branch: "global-upload" }, handlers: {
    repository: () => ({ default_branch: "trunk" })
  } }).mount();
  assert.equal(h.state.collaboration.base, "");
  // The default tab is now 浏览; repository actions live under 仓库.
  await h.clickTab("仓库");
  await h.click("读取仓库");
  await h.clickTab("协作");
  await h.click("拉取请求");
  assert.equal(h.field("pr-base").props.value, "trunk");
  await h.input("pr-head", "feature");
  await h.clickTab("上传");
  await h.input("upload-branch", "old-branch");
  await h.clickTab("设置");
  await h.input("settings-api", "https://enterprise.example/api/v3");
  await h.switchTo(true);
  await h.click("保存设置");
  assert.equal(h.state.error, "");
  assert.equal(h.state.repo, "demo/project");
  assert.equal(h.state.collaboration.base, "");
  assert.equal(h.state.collaboration.head, "");
  assert.equal(h.state.upload.branch, "");
});

test("expired preview rejects a previously enabled button callback before upload_commit", async () => {
  const h = await reviewedUpload();
  const oldButton = h.button("提交这次上传");
  assert.equal(oldButton.props.enabled, true);
  h.advance(15 * 60000 + 1);
  h.render();
  assert.equal(h.button("提交这次上传").props.enabled, false);
  await oldButton.props.onClick();
  await h.settle();
  assert.match(h.state.error, /预览已过期/);
  assert.equal(h.state.plan, null);
  assert.equal(h.requests("upload_commit").length, 0);
});

test("every changed upload input invalidates the reviewed plan and its cached submit callback", async t => {
  const edits = [
    ["upload-local", "./other"], ["upload-branch", "feature"], ["upload-remote", "other"],
    ["upload-message", "changed message"], ["upload-include", "**/*.ts"], ["upload-exclude", "*.tmp"],
    ["mirror", true], ["current-repo", "demo/other"]
  ];
  for (const [key, value] of edits) await t.test(key, async () => {
    const h = await reviewedUpload();
    const oldSubmit = h.button("提交这次上传").props.onClick;
    if (key === "mirror") await h.switchTo(value);
    else await h.input(key, value);
    assert.equal(h.state.plan, null);
    await oldSubmit();
    await h.settle();
    assert.match(h.state.error, /输入或设置已改变/);
    assert.equal(h.requests("upload_commit").length, 0);
  });
});

test("saved configuration invalidates even an otherwise unchanged upload plan", async () => {
  const h = await reviewedUpload();
  const oldSubmit = h.button("提交这次上传").props.onClick;
  await h.clickTab("设置");
  await h.input("settings-timeout", "25000");
  await h.click("保存设置");
  await oldSubmit();
  await h.settle();
  assert.match(h.state.error, /输入或设置已改变/);
  assert.equal(h.requests("upload_commit").length, 0);
});

test("a replaced preview cannot be submitted with an older render's plan id", async () => {
  const h = await reviewedUpload();
  const oldSubmit = h.button("提交这次上传").props.onClick;
  await h.click("重新生成预览");
  assert.equal(h.state.plan.plan_id, "plan-2");
  await oldSubmit();
  await h.settle();
  assert.equal(h.requests("upload_commit").length, 0);
  assert.match(h.state.error, /重新预览/);
});

test("immediate preview double click locks before render and releases after failure", async () => {
  const response = deferred();
  let count = 0;
  const h = await uploadScreen({ upload_preview: (params, { now }) => {
    if (++count === 1) return response.promise;
    return planFor(params, now);
  } });
  const button = h.button("生成上传预览");
  const first = button.props.onClick();
  const second = button.props.onClick();
  assert.equal(h.requests("upload_preview").length, 1);
  // A stale enabled input callback is also blocked while the request is running.
  h.field("upload-local").props.onValueChange("./must-not-change");
  assert.equal(h.state.upload.local_dir, "./site");
  h.render();
  assert.equal(h.button("生成上传预览").props.enabled, false);
  assert.equal(h.field("upload-local").props.readOnly, true);
  response.reject(new Error("offline preview failure"));
  await Promise.all([first, second]);
  await h.settle();
  assert.match(h.state.error, /offline preview failure/);
  await h.click("生成上传预览");
  assert.equal(h.requests("upload_preview").length, 2);
  assert.ok(h.state.plan);
});

test("commit double click sends once; confirmed upload remains visible if refresh fails", async () => {
  const response = deferred();
  const h = await reviewedUpload({
    upload_commit: () => response.promise,
    repository: () => { throw new Error("refresh unavailable"); }
  });
  const button = h.button("提交这次上传");
  const first = button.props.onClick();
  const second = button.props.onClick();
  assert.equal(h.requests("upload_commit").length, 1);
  assert.equal(h.state.plan, null);
  response.resolve({ commit_sha: "b".repeat(40), files: 1, url: "https://github.com/demo/project/commit/test" });
  await Promise.all([first, second]);
  await h.settle();
  assert.equal(h.requests("upload_commit").length, 1);
  assert.match(h.state.error, /刷新上传后的仓库信息失败/);
  assert.equal(h.state.lastCommit.commit_sha, "b".repeat(40));
  assert.equal(h.state.uploadUncertain, false);
  assert.match(h.text(), /最近一次上传已提交/);
  await button.props.onClick();
  await h.settle();
  assert.equal(h.requests("upload_commit").length, 1);
});

test("lost commit response consumes the preview and asks the user to check repository", async () => {
  const h = await reviewedUpload({ upload_commit: () => { throw new Error("response lost"); } });
  const submit = h.button("提交这次上传").props.onClick;
  await submit();
  await h.settle();
  assert.equal(h.state.plan, null);
  assert.equal(h.state.uploadUncertain, true);
  assert.match(h.text(), /上次提交结果尚未确认/);
  assert.equal(h.button("读取仓库核对").props.enabled, true);
  await submit();
  await h.settle();
  assert.equal(h.requests("upload_commit").length, 1);
});

test("mirror needs a nonempty subdirectory and empty-repository multi-file preview cannot submit", async () => {
  const h = await uploadScreen({ upload_preview: (params, { now }) => planFor(params, now, {
    empty_repo: true, base_sha: null, total_bytes: 6,
    files: ["README.md", "site.md"].map(name => ({ path: "docs/" + name, action: "add", size: 3 }))
  }) });
  await h.input("upload-remote", "");
  await h.switchTo(true);
  assert.match(h.text(), /镜像同步必须指定有效的非空远程子目录/);
  assert.equal(h.button("生成上传预览").props.enabled, false);
  await h.input("upload-remote", "docs");
  await h.click("生成上传预览");
  assert.match(h.text(), /先创建 README/);
  assert.equal(h.button("提交这次上传").props.enabled, false);
  // Invoke the callback even though the host normally suppresses a disabled click.
  await h.button("提交这次上传").props.onClick();
  await h.settle();
  assert.equal(h.requests("upload_commit").length, 0);
});

test("collaboration and publish use real paged IPC cursors and append the next page", async () => {
  const rows = (prefix, start) => Array.from({ length: 12 }, (_, index) => ({
    id: start + index, number: start + index, title: `${prefix}-${start + index}`, name: `${prefix}-${start + index}`, tag_name: `v${start + index}`, state: "open", status: "completed"
  }));
  const seen = [];
  const paged = (tool, prefix) => (params => {
    seen.push({ tool, ...params });
    return page(rows(prefix, params.page === 1 ? 1 : 13), params.page === 1, params.page === 1 ? 2 : null);
  });
  const h = await harness({ handlers: {
    issues: paged("issues", "issue"),
    pull_requests: paged("pull_requests", "pull"),
    releases: paged("releases", "release"),
    runs: paged("runs", "run")
  } }).mount();

  await h.clickTab("协作");
  await h.click("刷新列表");
  assert.deepEqual(seen.at(-1), { tool: "issues", repo: "demo/project", state: "open", page: 1, per_page: 30 });
  assert.equal(h.button("读取更多议题").props.enabled, true);
  await h.click("读取更多议题");
  assert.deepEqual(seen.at(-1), { tool: "issues", repo: "demo/project", state: "open", page: 2, per_page: 30 });
  await h.click("下一页");
  assert.match(h.text(), /#24 issue-24/);
  assert.equal(h.nodes("Button").some(node => node.props.text === "读取更多议题"), false);

  // Switching type discards the visible cache and starts a fresh cursor for that type.
  await h.click("拉取请求");
  assert.equal(h.nodes("Button").some(node => node.props.text === "读取更多拉取请求"), false);
  await h.click("刷新列表");
  assert.deepEqual(seen.at(-1), { tool: "pull_requests", repo: "demo/project", state: "open", page: 1, per_page: 30 });
  await h.click("读取更多拉取请求");
  assert.deepEqual(seen.at(-1), { tool: "pull_requests", repo: "demo/project", state: "open", page: 2, per_page: 30 });
  await h.click("下一页");
  assert.match(h.text(), /#24 pull-24/);

  await h.clickTab("发布");
  await h.click("刷新发布信息");
  assert.deepEqual(seen.at(-1), { tool: "releases", repo: "demo/project", page: 1, per_page: 30 });
  await h.click("读取更多发行版本");
  assert.deepEqual(seen.at(-1), { tool: "releases", repo: "demo/project", page: 2, per_page: 30 });
  await h.click("下一页");
  assert.match(h.text(), /release-24/);

  await h.click("工作流运行");
  assert.equal(h.nodes("Button").some(node => node.props.text === "读取更早的运行记录"), false);
  await h.click("刷新发布信息");
  assert.deepEqual(seen.at(-1), { tool: "runs", repo: "demo/project", page: 1, per_page: 30 });
  await h.click("读取更早的运行记录");
  assert.deepEqual(seen.at(-1), { tool: "runs", repo: "demo/project", page: 2, per_page: 30 });
  await h.click("下一页");
  assert.match(h.text(), /run-24/);
});

test("inconsistent preview responses are surfaced as errors and never enable commit", async t => {
  const cases = [
    ["size total", p => ({ ...p, total_bytes: 4 })],
    ["duplicate path", p => ({ ...p, files: [...p.files, p.files[0]], total_bytes: 6 })],
    ["target repo", p => ({ ...p, repo: "other/project" })],
    ["target dir", p => ({ ...p, remote_dir: "other" })],
    ["ordinary delete", p => ({ ...p, files: [{ path: "docs/file", action: "delete", size: 0 }], total_bytes: 0 })],
    ["invalid expiry", p => ({ ...p, expires_at: "invalid" })],
    ["invalid SHA", p => ({ ...p, base_sha: {} })],
    ["invalid action", p => ({ ...p, files: [{ path: "docs/file", action: "move", size: 3 }] })]
  ];
  for (const [name, alter] of cases) await t.test(name, async () => {
    const h = await uploadScreen({ upload_preview: (params, { now }) => alter(planFor(params, now)) });
    await h.click("生成上传预览");
    assert.ok(h.state.error);
    assert.equal(h.state.plan, null);
    assert.equal(h.nodes("Button").some(n => n.props.text === "提交这次上传"), false);
    assert.equal(h.requests("upload_commit").length, 0);
  });
});