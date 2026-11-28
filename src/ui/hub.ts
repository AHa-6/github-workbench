import type { ComposeDslScreen, ComposeNode, TextFieldProps } from '../../../types/compose-dsl';

// UI state belongs to this screen; GitHub access and saved configuration belong to main.
type Tab = 'browse' | 'repositories' | 'upload' | 'collaboration' | 'publish' | 'settings';
type FileAction = 'add' | 'update' | 'delete';
interface Settings {
  auth_configured: boolean;
  token_source: string;
  api_base: string;
  default_repo: string;
  default_branch: string;
  timeout_ms: number;
  account?: AccountSummary;
}
/** Display-only identity of the signed-in account; the token is never part of it. */
interface AccountSummary {
  signed_in: boolean;
  invalid_token?: boolean;
  login?: string | null;
  name?: string | null;
  avatar_url?: string | null;
  html_url?: string | null;
}
/** One entry of the click-through repository browser. */
interface BrowseEntry { name: string; path: string; type: 'file' | 'dir'; size: number; }
interface BrowseState {
  /** Repository list page loaded on the browse tab. */
  repos: any[] | null;
  reposPage: number;
  reposNext: number | null;
  filter: string;
  /** Empty string is the repository root. */
  path: string;
  entries: BrowseEntry[] | null;
  loading: boolean;
  /** Currently previewed file, or null. */
  openPath: string;
  openText: string | null;
  openBinary: boolean;
  openSize: number;
  openTruncated: boolean;
}
interface SettingsDraft {
  token: string;
  clearToken: boolean;
  apiBase: string;
  defaultRepo: string;
  defaultBranch: string;
  timeout: string;
}
interface UploadDraft {
  local_dir: string;
  branch: string;
  remote_dir: string;
  message: string;
  include: string;
  exclude: string;
  mirror: boolean;
}
interface UploadFile { path: string; action: FileAction; size: number; }
interface UploadPlan {
  plan_id: string;
  repo: string;
  branch: string;
  base_sha: string | null;
  remote_dir: string;
  files: UploadFile[];
  unchanged: number;
  skipped: { path: string; reason: string }[];
  total_bytes: number;
  expires_at: string | number;
  empty_repo: boolean;
  warning?: string;
}
interface HubState {
  tab: Tab;
  busy: string;
  error: string;
  notice: string;
  settings: Settings | null;
  settingsDraft: SettingsDraft;
  connection: any;
  configRevision: number;
  repo: string;
  repository: any;
  branches: any[] | null;
  branchesMore: boolean;
  branchApiPage: number;
  branchPage: number;
  search: { query: string; loadedQuery: string; items: any[] | null; page: number; next: number | null };
  upload: UploadDraft;
  plan: UploadPlan | null;
  planSnapshot: string;
  planPage: number;
  fileFilter: 'all' | FileAction;
  skippedPage: number;
  lastCommit: any;
  uploadUncertain: boolean;
  collaboration: {
    kind: 'issues' | 'pull_requests';
    state: 'open' | 'closed' | 'all';
    issues: any[] | null;
    pulls: any[] | null;
    page: number;
    apiPage: number;
    next: number | null;
    issueTitle: string;
    issueBody: string;
    prTitle: string;
    prBody: string;
    head: string;
    base: string;
    createdIssue: any;
    createdPull: any;
  };
  publish: { kind: 'releases' | 'runs'; releases: any[] | null; runs: any[] | null; page: number; apiPage: number; next: number | null };
  browse: BrowseState;
}

function initialState(): HubState {
  return {
    tab: 'browse', busy: '', error: '', notice: '', settings: null,
    settingsDraft: { token: '', clearToken: false, apiBase: 'https://api.github.com', defaultRepo: '', defaultBranch: '', timeout: '20000' },
    connection: null, configRevision: 0, repo: '', repository: null,
    branches: null, branchesMore: false, branchApiPage: 1, branchPage: 0,
    search: { query: '', loadedQuery: '', items: null, page: 1, next: null },
    upload: { local_dir: '', branch: '', remote_dir: '', message: '从 Operit 上传文件', include: '', exclude: '', mirror: false },
    plan: null, planSnapshot: '', planPage: 0, fileFilter: 'all', skippedPage: 0, lastCommit: null, uploadUncertain: false,
    collaboration: {
      kind: 'issues', state: 'open', issues: null, pulls: null, page: 0, apiPage: 1, next: null,
      issueTitle: '', issueBody: '', prTitle: '', prBody: '', head: '', base: '', createdIssue: null, createdPull: null
    },
    publish: { kind: 'releases', releases: null, runs: null, page: 0, apiPage: 1, next: null },
    browse: { repos: null, reposPage: 1, reposNext: null, filter: '', path: '', entries: null, loading: false, openPath: '', openText: null, openBinary: false, openSize: 0, openTruncated: false }
  };
}

function str(value: any, fallback = ''): string {
  return value === null || value === undefined ? fallback : String(value);
}
function object(value: any, label: string): any {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label}返回格式不正确`);
  if (value.success === false) throw new Error(str(value.message || value.error, `${label}失败`));
  return value;
}
function items(value: any, label: string): any[] {
  const data = object(value, label);
  if (!Array.isArray(data.items)) throw new Error(`${label}未返回列表`);
  return data.items;
}
function repoName(value: string): string {
  const name = value.trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(name) || name.split('/').some(part => part === '.' || part === '..')) {
    throw new Error('请填写 owner/name 格式的仓库名');
  }
  return name;
}
function branchName(value: string): string {
  const name = value.trim();
  if (!name || name === '@' || name.startsWith('-') || name.startsWith('/') || name.endsWith('/') || name.endsWith('.') ||
      /[\x00-\x20\x7f~^:?*\[\\]/.test(name) || name.includes('..') || name.includes('@{') || name.includes('//') ||
      name.split('/').some(part => part.startsWith('.') || part.endsWith('.lock'))) {
    throw new Error('分支名不符合 Git 命名规则');
  }
  return name;
}
function validRepo(value: string): boolean {
  try { repoName(value); return true; } catch (_) { return false; }
}
function validBranch(value: string): boolean {
  try { branchName(value); return true; } catch (_) { return false; }
}
function validPullHead(value: string): boolean {
  try {
    const parts = value.trim().split(':');
    if (parts.length === 1) branchName(parts[0]);
    else if (parts.length === 2 && /^[A-Za-z0-9_.-]+$/.test(parts[0])) branchName(parts[1]);
    else return false;
    return true;
  } catch (_) { return false; }
}
function validRemoteDirectory(value: string): boolean {
  try { remoteDirectory(value); return true; } catch (_) { return false; }
}
function remoteDirectory(value: string): string {
  const raw = value.trim().replace(/\\/g, '/');
  const path = raw.replace(/\/+$/, '');
  if (raw && (raw.startsWith('/') || /[\x00-\x1f\x7f]/.test(raw) || path.split('/').some(part => !part || part === '.' || part === '..'))) {
    throw new Error('远程目录应为相对路径，如 docs/site；根目录请留空');
  }
  return path;
}
function nextPage(data: any, page: number): number | null {
  if (data?.has_next !== true) return null;
  const next = Number(data.next_page);
  return Number.isInteger(next) && next > page ? next : page + 1;
}
function mergeRows(existing: any[], incoming: any[], key: string): any[] {
  const rows = new Map<string, any>();
  for (const row of [...existing, ...incoming]) {
    const id = str(row?.[key] ?? row?.number ?? row?.name);
    if (id) rows.set(id, row);
  }
  return [...rows.values()];
}
function validateSettings(form: SettingsDraft, saved: Settings | null): void {
  const apiBase = form.apiBase.trim().replace(/\/+$/, '');
  if (!/^https:\/\/[^/?#\s]+(?:\/[^?#\s]*)?$/i.test(apiBase) || apiBase.includes('@') || /[\x00-\x1f\x7f]/.test(apiBase)) {
    throw new Error('API 地址必须是有效的 HTTPS 地址，如 https://github.example.com/api/v3');
  }
  const timeout = Number(form.timeout);
  if (!Number.isSafeInteger(timeout) || timeout < 1000 || timeout > 120000) throw new Error('请求超时必须为 1000 至 120000 毫秒的整数');
  if (form.defaultRepo.trim()) repoName(form.defaultRepo);
  if (form.defaultBranch.trim()) branchName(form.defaultBranch);
  if (form.clearToken && form.token.trim()) throw new Error('新令牌和清除令牌不能同时设置');
  if (form.token.trim() && /\s/.test(form.token.trim())) throw new Error('令牌中不能包含空白字符');
  if (saved && apiBase !== saved.api_base && !form.token.trim() && !form.clearToken) {
    throw new Error('更换 API 主机时请同时填写该主机的令牌，或清除原令牌');
  }
}
function globs(value: string): string[] {
  return [...new Set(value.split(/[\r\n,]+/).map(part => part.trim()).filter(Boolean))];
}
function expiresAt(value: string | number): number {
  const numeric = typeof value === 'number' ? value : /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : NaN;
  return Number.isFinite(numeric) ? (numeric < 100000000000 ? numeric * 1000 : numeric) : Date.parse(String(value));
}
function dateText(value: any): string {
  const time = typeof value === 'number' ? expiresAt(value) : Date.parse(str(value));
  return Number.isFinite(time) ? new Date(time).toLocaleString() : str(value, '未知');
}
function bytes(value: any): string {
  const size = Math.max(0, Number(value) || 0);
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KiB`;
  return `${(size / (1024 * 1024)).toFixed(2)} MiB`;
}
function errorText(error: any, secret: string): string {
  let text = str(error?.message || error, '操作失败，请重试');
  if (secret) text = text.split(secret).join('[已隐藏令牌]');
  return text.replace(/(Bearer\s+)\S+/gi, '$1[已隐藏令牌]').slice(0, 800);
}
function invoke(tool: string, params: Record<string, any> = {}): Promise<any> {
  return ToolPkg.ipc.call<any, any>('github.invoke', { tool, params });
}
function settingsCall(params: Record<string, any>): Promise<any> {
  return ToolPkg.ipc.call<any, any>('github.settings', params);
}
function currentRepo(state: HubState): string {
  return repoName(state.repo.trim() || state.settings?.default_repo || '');
}
function uploadInput(state: HubState): Record<string, any> {
  const draft = state.upload;
  if (!draft.local_dir.trim()) throw new Error('请填写本地目录，支持 VFS 相对路径或绝对路径');
  const remote = remoteDirectory(draft.remote_dir);
  if (draft.mirror && !remote) throw new Error('镜像同步必须指定非空远程目录，不能镜像仓库根目录');
  return {
    repo: currentRepo(state), local_dir: draft.local_dir.trim(),
    branch: draft.branch.trim() ? branchName(draft.branch) : '', remote_dir: remote,
    include: globs(draft.include), exclude: globs(draft.exclude), mirror: draft.mirror
  };
}
function uploadSnapshot(state: HubState): string {
  // Also bind message and saved endpoint/default changes to the reviewed plan.
  return JSON.stringify({ input: uploadInput(state), message: state.upload.message, configRevision: state.configRevision });
}

const GitHubHub: ComposeDslScreen = (ctx) => {
  const ui = ctx.UI;
  const colors = ctx.MaterialTheme.colorScheme;
  // Color roles are an open dictionary in the DSL. A theme that omits a newer
  // role must not yield an undefined stroke, so fall back to a role we do use.
  const tone = (role: string, fallback = 'surfaceContainerHigh'): any => colors[role] || colors[fallback];
  const [state, setState] = ctx.useState<HubState>('github.hub.state', initialState());
  const live = ctx.useRef<HubState>('github.hub.live', state);
  const locked = ctx.useRef('github.hub.lock', false);
  const alive = ctx.useRef('github.hub.alive', true);
  live.current = state;

  const patch = (change: Partial<HubState>): void => {
    live.current = { ...live.current, ...change };
    if (alive.current) setState(live.current);
  };
  // The ref locks immediately, including a second click before the next render.
  // Every asynchronous UI task enters this try/catch/finally boundary.
  const run = async (label: string, task: (phase: (label: string) => void) => Promise<void>): Promise<void> => {
    if (locked.current || live.current.busy) return;
    locked.current = true;
    const secret = live.current.settingsDraft.token.trim();
    let phaseLabel = label;
    try {
      patch({ busy: label, error: '', notice: '' });
      await task(next => { phaseLabel = next; patch({ busy: next }); });
    } catch (error) {
      patch({ error: `${phaseLabel}失败：${errorText(error, secret)}` });
    } finally {
      locked.current = false;
      patch({ busy: '' });
    }
  };
  const clearRemote = (resetTarget = false): Partial<HubState> => ({
    repository: null, branches: null, branchesMore: false, branchApiPage: 1, branchPage: 0,
    plan: null, planSnapshot: '', planPage: 0, skippedPage: 0, lastCommit: null, uploadUncertain: false,
    ...(resetTarget ? { upload: { ...live.current.upload, branch: '' } } : {}),
    collaboration: {
      ...live.current.collaboration, issues: null, pulls: null, page: 0, apiPage: 1, next: null, createdIssue: null, createdPull: null,
      ...(resetTarget ? { head: '', base: '' } : {})
    },
    publish: { ...live.current.publish, releases: null, runs: null, page: 0, apiPage: 1, next: null }
  });
  const applySettings = (value: any): void => {
    const data = object(value, '设置');
    if (typeof data.api_base !== 'string' || typeof data.auth_configured !== 'boolean') throw new Error('设置缺少 API 地址或认证状态');
    const saved: Settings = {
      auth_configured: data.auth_configured, token_source: str(data.token_source, 'none'), api_base: data.api_base,
      default_repo: str(data.default_repo), default_branch: str(data.default_branch), timeout_ms: Number(data.timeout_ms) || 20000,
      account: data.account && typeof data.account === 'object' ? data.account as AccountSummary : undefined
    };
    const previous = live.current;
    const changed = previous.settings !== null && JSON.stringify(previous.settings) !== JSON.stringify(saved);
    const followRepo = !previous.repo.trim() || previous.repo.trim().toLowerCase() === previous.settings?.default_repo.toLowerCase();
    const repo = followRepo ? saved.default_repo : previous.repo;
    const repoChanged = (previous.repo.trim() || previous.settings?.default_repo || '').toLowerCase() !== (repo.trim() || saved.default_repo || '').toLowerCase();
    const apiChanged = previous.settings !== null && previous.settings.api_base !== saved.api_base;
    patch({
      ...(changed || repoChanged ? clearRemote(repoChanged || apiChanged) : {}), settings: saved,
      settingsDraft: {
        token: '', clearToken: false, apiBase: saved.api_base, defaultRepo: saved.default_repo,
        defaultBranch: saved.default_branch, timeout: String(saved.timeout_ms)
      },
      repo,
      ...(changed ? {
        configRevision: previous.configRevision + 1, connection: null,
        search: { ...previous.search, loadedQuery: '', items: null, page: 1, next: null }
      } : {})
    });
  };
  const loadSettings = (): Promise<void> => run('读取设置', async () => {
    applySettings(await settingsCall({ op: 'get' }));
    patch({ notice: '已读取保存的设置' });
  });
  ctx.useEffect('github.hub.initialize', () => {
    alive.current = true;
    void loadSettings();
    return () => { alive.current = false; };
  }, []);

  const changeRepo = (value: string): void => {
    if (locked.current) return;
    patch({ ...clearRemote(true), repo: value, error: '', notice: '' });
  };
  // Browse state changes happen inside run(), which holds the lock for the whole
  // operation, so gating on locked.current silently discarded every update. The
  // component-liveness check lives in patch(); that is the only guard needed.
  const patchBrowse = (change: Partial<BrowseState>): void => {
    patch({ browse: { ...live.current.browse, ...change } });
  };
  /** Lists repositories the signed-in token can see; public-only when no token. */
  const loadBrowseRepos = (): Promise<void> => run('读取仓库列表', async () => {
    const data = object(await invoke('repositories', { per_page: 50 }), '仓库列表');
    // items() unwraps the {items: [...]} envelope itself, so pass the response, not data.items.
    const rows = items(data, '仓库列表');
    patchBrowse({ repos: rows, reposPage: 1, reposNext: data.has_next ? data.next_page : null });
    patch({ notice: `共 ${rows.length} 个仓库` });
  });
  /** Loads one directory level; path '' is the repository root. */
  const openBrowseDir = (path: string): Promise<void> => run('读取目录', async () => {
    const repo = currentRepo(live.current);
    patchBrowse({ loading: true });
    try {
      const data = object(await invoke('file', { repo, path }), '目录');
      // A '' path returns a directory listing; any other path may return a file.
      const listing = Array.isArray(data.items) ? data.items : null;
      if (!listing) throw new Error('该路径不是目录');
      const entries: BrowseEntry[] = listing
        .map((row: any) => ({
          name: str(row.name), path: str(row.path),
          type: row.type === 'dir' ? 'dir' as const : 'file' as const, size: Number(row.size) || 0
        }))
        .sort((a: BrowseEntry, b: BrowseEntry) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
      patchBrowse({ path, entries, openPath: '', openText: null, openBinary: false, openSize: 0, openTruncated: false });
    } finally {
      patchBrowse({ loading: false });
    }
  });
  /** Picks a repository by name, then opens its root. */
  const chooseRepository = (fullName: string): Promise<void> => {
    patch({ ...clearRemote(true), repo: fullName, tab: 'browse', error: '', notice: '' });
    return openBrowseDir('');
  };
  const PREVIEW_LIMIT = 200000;
  /** Previews one file inline instead of asking the user to type a path. */
  const openBrowseFile = (entry: BrowseEntry): Promise<void> => run('读取文件', async () => {
    const repo = currentRepo(live.current);
    const data = object(await invoke('file', { repo, path: entry.path }), '文件');
    const binary = data.is_binary === true;
    const size = Number(data.size) || 0;
    const text = binary ? null : str(data.text);
    patchBrowse({
      openPath: entry.path, openText: text, openBinary: binary, openSize: size,
      openTruncated: !binary && size > PREVIEW_LIMIT
    });
  });
  const closeBrowseFile = (): void => patchBrowse({ openPath: '', openText: null, openBinary: false, openSize: 0, openTruncated: false });
  const changeUpload = <K extends keyof UploadDraft>(key: K, value: UploadDraft[K]): void => {
    if (locked.current) return;
    patch({ upload: { ...live.current.upload, [key]: value }, plan: null, planSnapshot: '', planPage: 0, skippedPage: 0, error: '', notice: '' });
  };
  const changeSettings = <K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]): void => {
    if (locked.current) return;
    patch({ settingsDraft: { ...live.current.settingsDraft, [key]: value }, error: '', notice: '' });
  };
  const changeCollaboration = (change: Partial<HubState['collaboration']>): void => {
    if (!locked.current) patch({ collaboration: { ...live.current.collaboration, ...change }, error: '', notice: '' });
  };
  const readRepository = (): Promise<void> => run('读取仓库', async () => {
    const data = object(await invoke('repository', { repo: currentRepo(live.current) }), '仓库');
    patch({ repository: data, collaboration: { ...live.current.collaboration, base: live.current.collaboration.base || str(data.default_branch) }, notice: '仓库信息已更新' });
  });
  const readBranches = (page = 1, append = false): Promise<void> => run('读取分支', async () => {
    const data = await invoke('branches', { repo: currentRepo(live.current), page, per_page: 30 });
    const rows = items(data, '分支');
    patch({
      branches: append ? mergeRows(live.current.branches || [], rows, 'name') : rows,
      branchesMore: data.has_next === true, branchApiPage: page,
      branchPage: append ? live.current.branchPage : 0,
      notice: data.has_next === true ? `已读取第 ${page} 页分支` : '分支列表已更新'
    });
  });
  const search = (page = 1): Promise<void> => run('搜索仓库', async () => {
    const query = live.current.search.query.trim();
    if (!query) throw new Error('请输入仓库名或搜索条件');
    const data = await invoke('search', { query, page, per_page: 10 });
    const rows = items(data, '仓库搜索');
    patch({ search: { ...live.current.search, loadedQuery: query, items: rows, page, next: nextPage(data, page) } });
  });
  const readCollaboration = (apiPage = 1, append = false): Promise<void> => run('读取协作列表', async () => {
    const s = live.current;
    const kind = s.collaboration.kind;
    const data = await invoke(kind, { repo: currentRepo(s), state: s.collaboration.state, page: apiPage, per_page: 30 });
    const rows = items(data, '协作列表');
    const oldRows = kind === 'issues' ? s.collaboration.issues : s.collaboration.pulls;
    patch({ collaboration: {
      ...live.current.collaboration,
      ...(kind === 'issues' ? { issues: append ? mergeRows(oldRows || [], rows, 'id') : rows } : { pulls: append ? mergeRows(oldRows || [], rows, 'id') : rows }),
      page: append ? live.current.collaboration.page : 0, apiPage, next: nextPage(data, apiPage)
    } });
  });
  const readPublish = (apiPage = 1, append = false): Promise<void> => run('读取发布信息', async () => {
    const s = live.current;
    const kind = s.publish.kind;
    const data = await invoke(kind, { repo: currentRepo(s), page: apiPage, per_page: 30 });
    const rows = items(data, '发布信息');
    const oldRows = kind === 'releases' ? s.publish.releases : s.publish.runs;
    patch({ publish: {
      ...live.current.publish,
      ...(kind === 'releases' ? { releases: append ? mergeRows(oldRows || [], rows, 'id') : rows } : { runs: append ? mergeRows(oldRows || [], rows, 'id') : rows }),
      page: append ? live.current.publish.page : 0, apiPage, next: nextPage(data, apiPage)
    } });
  });
  const testConnection = (): Promise<void> => run('测试连接', async () => {
    const data = object(await invoke('status', {}), '连接测试');
    if (typeof data.authenticated !== 'boolean') throw new Error('连接测试未返回认证状态');
    patch({ connection: data, notice: data.authenticated ? `连接成功，当前用户 ${str(data.login, '已认证')}` : '连接成功，当前未登录；可访问公开仓库' });
  });
  const saveSettings = (): Promise<void> => run('保存设置', async phase => {
    const form = live.current.settingsDraft;
    validateSettings(form, live.current.settings);
    const apiBase = form.apiBase.trim().replace(/\/+$/, '');
    const timeout = Number(form.timeout);
    const defaultRepo = form.defaultRepo.trim() ? repoName(form.defaultRepo) : '';
    const defaultBranch = form.defaultBranch.trim() ? branchName(form.defaultBranch) : '';
    const payload: Record<string, any> = {
      op: 'save', api_base: apiBase, default_repo: defaultRepo, default_branch: defaultBranch, timeout_ms: timeout
    };
    if (form.token.trim()) payload.token = form.token.trim();
    if (form.clearToken) payload.clear_token = true;
    const saved = object(await settingsCall(payload), '保存设置');
    patch({
      ...clearRemote(), connection: null, configRevision: live.current.configRevision + 1,
      settingsDraft: { ...form, token: '', clearToken: false },
      search: { ...live.current.search, items: null, loadedQuery: '', page: 1, next: null }
    });
    // save returns public settings too: keep the confirmed configuration if get fails.
    applySettings(saved);
    patch({ notice: '设置已保存，令牌输入框已清空' });
    // Re-read only public configuration. The get response never supplies a token.
    phase('读取已保存设置');
    applySettings(await settingsCall({ op: 'get' }));
  });
  const previewUpload = (): Promise<void> => run('生成上传预览', async () => {
    patch({ plan: null, planSnapshot: '', planPage: 0, skippedPage: 0, uploadUncertain: false });
    const input = uploadInput(live.current);
    const snapshot = uploadSnapshot(live.current);
    const data = object(await invoke('upload_preview', input), '上传预览') as UploadPlan;
    const validFiles = Array.isArray(data.files) && data.files.every(file => file && typeof file.path === 'string' && !!file.path &&
      ['add', 'update', 'delete'].includes(file.action) && Number.isSafeInteger(file.size) && file.size >= 0);
    const validSkipped = Array.isArray(data.skipped) && data.skipped.every(file => file && typeof file.path === 'string' && typeof file.reason === 'string');
    if (typeof data.plan_id !== 'string' || !data.plan_id || typeof data.repo !== 'string' || typeof data.branch !== 'string' ||
        !validBranch(data.branch) || !validFiles || !validSkipped || typeof data.empty_repo !== 'boolean' ||
        (data.base_sha !== null && typeof data.base_sha !== 'string') ||
        (data.warning !== undefined && typeof data.warning !== 'string') ||
        !Number.isSafeInteger(data.unchanged) || data.unchanged < 0 ||
        !Number.isSafeInteger(data.total_bytes) || data.total_bytes < 0 || !Number.isFinite(expiresAt(data.expires_at))) {
      throw new Error('上传预览信息不完整，请重新预览');
    }
    if (data.repo.toLowerCase() !== str(input.repo).toLowerCase() || (input.branch && data.branch !== input.branch) || data.remote_dir !== input.remote_dir) {
      throw new Error('预览目标与输入不一致，请重新预览');
    }
    if (new Set(data.files.map(file => file.path)).size !== data.files.length || data.files.reduce((sum, file) => sum + file.size, 0) !== data.total_bytes) {
      throw new Error('预览文件明细与汇总大小不一致，已阻止提交');
    }
    if (!input.mirror && data.files.some(file => file.action === 'delete')) throw new Error('普通上传预览意外包含删除操作，已阻止提交');
    if (snapshot !== uploadSnapshot(live.current)) throw new Error('输入已改变，请重新生成上传预览');
    patch({ plan: data, planSnapshot: snapshot, fileFilter: 'all', notice: data.files.length ? '预览已生成；检查明细后再提交' : '没有需要提交的文件变化' });
  });
  const commitUpload = (reviewedPlanId: string): Promise<void> => run('提交上传', async phase => {
    const s = live.current;
    const plan = s.plan;
    if (!plan || plan.plan_id !== reviewedPlanId || !s.planSnapshot || s.planSnapshot !== uploadSnapshot(s)) {
      patch({ plan: null, planSnapshot: '' });
      throw new Error('输入或设置已改变，请重新预览');
    }
    if (expiresAt(plan.expires_at) <= Date.now()) {
      patch({ plan: null, planSnapshot: '' });
      throw new Error('本次预览已过期，请重新预览');
    }
    if (!plan.files.length) throw new Error('没有需要提交的文件变化');
    if (plan.empty_repo && plan.files.length > 1) throw new Error('空仓库多文件上传需先初始化 README，再重新预览');
    const message = s.upload.message.trim();
    if (!message) throw new Error('请填写提交说明，再重新预览');
    // Consume locally before sending: a lost response must not leave a repeatable button.
    patch({ plan: null, planSnapshot: '', planPage: 0, skippedPage: 0, uploadUncertain: true });
    const data = object(await invoke('upload_commit', { plan_id: plan.plan_id, message }), '上传提交');
    if (!data.commit_sha) throw new Error('提交结果未返回提交编号，请读取仓库核对后再预览');
    patch({
      lastCommit: { ...data, repo: plan.repo, branch: plan.branch }, uploadUncertain: false,
      notice: '上传已提交，正在刷新仓库和分支信息', repository: null, branches: null
    });
    phase('刷新上传后的仓库信息');
    const repository = object(await invoke('repository', { repo: plan.repo }), '仓库刷新');
    patch({ repository });
    const branches = await invoke('branches', { repo: plan.repo, page: 1, per_page: 30 });
    patch({ branches: items(branches, '分支刷新'), branchesMore: branches.has_next === true, branchApiPage: 1, branchPage: 0, notice: '上传已提交，仓库和分支信息已更新' });
  });
  const createIssue = (): Promise<void> => run('创建议题', async phase => {
    const s = live.current;
    const repo = currentRepo(s);
    const title = s.collaboration.issueTitle.trim();
    if (!title) throw new Error('请填写议题标题');
    if (title.length > 256) throw new Error('议题标题最多 256 个字符');
    if (s.collaboration.issueBody.length > 65536) throw new Error('议题内容最多 65536 个字符');
    const data = object(await invoke('create_issue', { repo, title, body: s.collaboration.issueBody }), '创建议题');
    if (!data.number) throw new Error('未收到议题编号，请刷新列表核对结果');
    patch({
      collaboration: { ...live.current.collaboration, kind: 'issues', state: 'open', page: 0, apiPage: 1, next: null, issues: null, issueTitle: '', issueBody: '', createdIssue: data },
      notice: `议题 #${data.number} 已创建，正在刷新列表`
    });
    phase('刷新议题列表');
    const response = await invoke('issues', { repo, state: 'open', page: 1, per_page: 30 });
    const rows = items(response, '议题刷新');
    patch({ collaboration: { ...live.current.collaboration, issues: rows, apiPage: 1, next: nextPage(response, 1) }, notice: `议题 #${data.number} 已创建，列表已更新` });
  });
  const createPull = (): Promise<void> => run('创建草稿拉取请求', async phase => {
    const s = live.current;
    const repo = currentRepo(s);
    const draft = s.collaboration;
    const title = draft.prTitle.trim();
    if (!title) throw new Error('请填写拉取请求标题');
    if (title.length > 256) throw new Error('拉取请求标题最多 256 个字符');
    if (draft.prBody.length > 65536) throw new Error('拉取请求说明最多 65536 个字符');
    const head = draft.head.trim();
    if (!validPullHead(head)) throw new Error('来源分支应为有效分支名或 owner:branch');
    const base = branchName(draft.base);
    const data = object(await invoke('create_pull_request', { repo, title, head, base, body: draft.prBody, draft: true }), '创建草稿拉取请求');
    if (!data.number) throw new Error('未收到拉取请求编号，请刷新列表核对结果');
    patch({
      collaboration: { ...live.current.collaboration, kind: 'pull_requests', state: 'open', page: 0, apiPage: 1, next: null, pulls: null, prTitle: '', prBody: '', createdPull: data },
      notice: `草稿拉取请求 #${data.number} 已创建，正在刷新列表`
    });
    phase('刷新拉取请求列表');
    const response = await invoke('pull_requests', { repo, state: 'open', page: 1, per_page: 30 });
    const rows = items(response, '拉取请求刷新');
    patch({ collaboration: { ...live.current.collaboration, pulls: rows, apiPage: 1, next: nextPage(response, 1) }, notice: `草稿拉取请求 #${data.number} 已创建，列表已更新` });
  });

  const text = (value: string): ComposeNode => ui.Text({ text: value, style: 'bodyMedium', color: colors.onSurface });
  const hint = (value: string): ComposeNode => ui.Text({ text: value, style: 'bodySmall', color: colors.onSurfaceVariant });
  const title = (value: string): ComposeNode => ui.Text({ text: value, style: 'titleMedium', fontWeight: 'semiBold', color: colors.onSurface });
  // Material icon in a tinted rounded square, replacing emoji so rows align on one grid.
  const glyph = (name: string, tint?: any, box?: any): ComposeNode => ui.Surface({
    containerColor: box || colors.surfaceContainerHighest, contentColor: colors.primary,
    shape: { type: 'rounded', cornerRadius: 10 }
  }, [ui.Box({ padding: 7 }, [ui.Icon({ name, size: 18, tint: tint || colors.primary })])]);
  // Tappable row: Surface carries the click, so the whole row responds with ripple.
  const rowItem = (key: string, glyphName: string, label: string, sub: string, trailing: string, onTap: () => void): ComposeNode => ui.Surface({
    key, fillMaxWidth: true, onClick: () => { onTap(); },
    containerColor: colors.surfaceContainerLow, contentColor: colors.onSurface,
    shape: { type: 'rounded', cornerRadius: 12 }
  }, [ui.Row({ padding: 10, spacing: 10, fillMaxWidth: true, verticalAlignment: 'center' }, [
    glyph(glyphName),
    ui.Column({ weight: 1, spacing: 2 }, [
      ui.Text({ text: label, style: 'bodyMedium', fontWeight: 'medium', color: colors.onSurface, maxLines: 1, overflow: 'ellipsis' }),
      ...(sub ? [hint(sub)] : [])
    ]),
    ui.Icon({ name: 'ChevronRight', size: 18, tint: colors.onSurfaceVariant })
  ])]);
  // KPI tile: big number over a caption, so counts are readable without parsing prose.
  const stat = (label: string, value: number): ComposeNode => ui.Surface({
    fillMaxWidth: true, weight: 1, containerColor: tone('surfaceContainerHighest'),
    contentColor: colors.onSurface, shape: { type: 'rounded', cornerRadius: 12 }
  }, [ui.Column({ padding: 10, spacing: 1, fillMaxWidth: true }, [
    ui.Text({ text: String(value), style: 'titleMedium', fontWeight: 'bold', color: colors.onSurface }),
    hint(label)
  ])]);
  const selectable = (value: string): ComposeNode => ui.SelectableText({ text: value, style: 'bodySmall', color: colors.primary, fillMaxWidth: true });
  // Pill-shaped breadcrumb; the active level is filled, ancestors are outlined.
  const chip = (label: string, active: boolean, onTap: () => void, key?: string): ComposeNode => ui.Surface({
    key, onClick: () => { onTap(); },
    containerColor: active ? colors.primary : colors.surfaceContainerHigh,
    contentColor: active ? colors.onPrimary : colors.onSurface,
    shape: { type: 'rounded', cornerRadius: 999 }
  }, [ui.Box({ padding: { horizontal: 12, vertical: 6 } }, [
    ui.Text({ text: label, style: 'labelMedium', color: active ? colors.onPrimary : colors.onSurface })
  ])]);
  // File-type icon picked by extension, so file kinds read at a glance.
  const fileGlyph = (name: string): string => {
    const lower = name.toLowerCase();
    if (/\.(md|markdown|txt)$/.test(lower)) return 'Article';
    if (/\.(png|jpe?g|gif|webp|svg|bmp)$/.test(lower)) return 'Image';
    if (/\.(kt|java|js|ts|tsx|jsx|py|go|rs|c|cpp|h|json|ya?ml|gradle|xml|sh)$/.test(lower)) return 'Code';
    if (/\.(pdf)$/.test(lower)) return 'PictureAsPdf';
    if (/\.(zip|gz|tar|apk|jar|7z)$/.test(lower)) return 'FolderZip';
    return 'Description';
  };
  // Current UiApi has no openUrl. Native selectable addresses keep links usable without guessing a host API.
  const link = (value: any): ComposeNode[] => /^https:\/\/\S+$/i.test(str(value)) ? [selectable(str(value))] : [];
  const card = (key: string, label: string, children: ComposeNode[]): ComposeNode => ui.Card({
    key, fillMaxWidth: true, themeSurface: 'card', containerColor: colors.surfaceContainerLow,
    contentColor: colors.onSurface, shape: { type: 'rounded', cornerRadius: 16 },
    border: { width: 1, color: tone('outlineVariant') }, elevation: 1
  }, [ui.Column({ padding: 16, spacing: 12, fillMaxWidth: true }, [sectionTitle(label), ...children])]);
  // Section heading: icon badge + title, so every card reads as a distinct block.
  const sectionTitle = (label: string): ComposeNode => ui.Row({ spacing: 8, fillMaxWidth: true, verticalAlignment: 'center' }, [
    glyph(sectionGlyph(label), colors.primary, tone('surfaceContainerHighest')),
    ui.Text({ text: label, style: 'titleSmall', fontWeight: 'semibold', color: colors.onSurface })
  ]);
  // Card titles are Chinese labels, so the badge is picked by keyword rather
  // than by an explicit icon argument at every call site.
  const sectionGlyph = (label: string): string => {
    if (/账号|设置|令牌|连接/.test(label)) return 'AccountCircle';
    if (/分支|仓库/.test(label)) return 'Folder';
    if (/上传|提交|发布|附件/.test(label)) return 'CloudUpload';
    if (/议题|拉取|协作|评论/.test(label)) return 'Forum';
    if (/搜索|查找/.test(label)) return 'Search';
    if (/文件|目录|浏览/.test(label)) return 'Description';
    if (/工作流|Actions|运行/.test(label)) return 'PlayArrow';
    return 'Article';
  };
  const button = (label: string, action: () => void | Promise<void>, options: {
    primary?: boolean; enabled?: boolean; wide?: boolean; weight?: number; key?: string;
  } = {}): ComposeNode => ui.Button({
    key: options.key, text: label, enabled: !state.busy && options.enabled !== false,
    fillMaxWidth: options.wide !== false && options.weight === undefined, weight: options.weight,
    compact: true, contentPadding: { horizontal: 12, vertical: 10 },
    containerColor: options.primary ? colors.primary : colors.surfaceContainerHigh,
    contentColor: options.primary ? colors.onPrimary : colors.onSurface,
    onClick: () => {
      if (locked.current || live.current.busy || options.enabled === false) return;
      return action();
    }
  });
  const field = (key: string, label: string, value: string, onChange: (value: string) => void, options: Partial<TextFieldProps> = {}): ComposeNode => ui.TextField({
    key, label, value, singleLine: true, fillMaxWidth: true, ...options,
    readOnly: !!state.busy || options.readOnly === true,
    onValueChange: value => { if (!locked.current && !live.current.busy && !options.readOnly) onChange(value); }
  });
  const pager = (page: number, count: number, onChange: (page: number) => void, size = 12, partial = false): ComposeNode[] => {
    const pages = Math.max(1, Math.ceil(count / size));
    return count > size ? [
      hint(`第 ${page + 1} / ${pages} 页 · ${partial ? '已载入' : '共'} ${count} 项`),
      ui.Row({ spacing: 8, fillMaxWidth: true }, [
        button('上一页', () => onChange(page - 1), { enabled: page > 0, weight: 1 }),
        button('下一页', () => onChange(page + 1), { enabled: page + 1 < pages, weight: 1 })
      ])
    ] : [];
  };
  const choices = <T extends string>(values: { value: T; label: string }[], selected: T, onChange: (value: T) => void): ComposeNode => ui.FlowRow({
    fillMaxWidth: true, spacing: 6, runSpacing: 6
  }, values.map(item => button(item.label, () => onChange(item.value), { primary: selected === item.value, wide: false, key: item.value })));

  // Tab bar: Surface pills carry the click and ripple. Icon + label are composed
  // children, so the label stays in the accessibility tree exactly once.
  const tabBar = (selected: Tab, onChange: (tab: Tab) => void): ComposeNode => ui.FlowRow({
    fillMaxWidth: true, spacing: 8, runSpacing: 8
  }, ([
    { value: 'browse', label: '浏览', glyphName: 'FolderOpen' },
    { value: 'repositories', label: '仓库', glyphName: 'Folder' },
    { value: 'upload', label: '上传', glyphName: 'CloudUpload' },
    { value: 'collaboration', label: '协作', glyphName: 'Forum' },
    { value: 'publish', label: '发布', glyphName: 'RocketLaunch' },
    { value: 'settings', label: '设置', glyphName: 'Settings' }
  ] as { value: Tab; label: string; glyphName: string }[]).map(item => ui.Surface({
    key: `tab-${item.value}`, onClick: () => { onChange(item.value); },
    containerColor: selected === item.value ? colors.primary : colors.surfaceContainerHigh,
    contentColor: selected === item.value ? colors.onPrimary : colors.onSurface,
    shape: { type: 'rounded', cornerRadius: 999 }
  }, [ui.Row({ padding: { horizontal: 14, vertical: 9 }, spacing: 6, verticalAlignment: 'center' }, [
    ui.Icon({ name: item.glyphName, size: 16, tint: selected === item.value ? colors.onPrimary : colors.onSurfaceVariant }),
    ui.Text({ text: item.label, style: 'labelLarge', color: selected === item.value ? colors.onPrimary : colors.onSurface })
  ])])));

  const repositoryReady = validRepo(state.repo.trim() || state.settings?.default_repo || '');
  const canPreviewUpload = (() => { try { uploadInput(state); return true; } catch (_) { return false; } })();
  const issueTitleValid = !!state.collaboration.issueTitle.trim() && state.collaboration.issueTitle.trim().length <= 256;
  const pullTitleValid = !!state.collaboration.prTitle.trim() && state.collaboration.prTitle.trim().length <= 256;
  const pullHeadValid = validPullHead(state.collaboration.head);
  const pullBaseValid = validBranch(state.collaboration.base);

  // Header: avoid weight here — the guide notes weight only resolves against a
  // direct Row/Column parent, and a badge + shrinking text must not share a row
  // baseline. A plain Column keeps the title from overlapping the badge.
  const children: ComposeNode[] = [
    ui.Row({ spacing: 10, fillMaxWidth: true, verticalAlignment: 'center' }, [
      glyph('Code', colors.onPrimary, colors.primary),
      ui.Column({ spacing: 1 }, [
        ui.Text({ text: 'GitHub 工作台', style: 'headlineSmall', fontWeight: 'bold', color: colors.onSurface }),
        hint('账号、仓库、文件与发布，一屏可达')
      ])
    ]),
    tabBar(state.tab, tab => patch({ tab }))
  ];
  if (state.busy) children.push(ui.LinearProgressIndicator({ fillMaxWidth: true }), hint(`${state.busy}…`));
  if (state.error) children.push(ui.Card({ fillMaxWidth: true, containerColor: colors.errorContainer }, [
    ui.Column({ padding: 12, spacing: 8 }, [ui.Text({ text: state.error, color: colors.onErrorContainer, style: 'bodyMedium' }),
      ...(state.tab === 'upload' && state.uploadUncertain ? [hint('上次提交结果尚未确认，请先核对仓库，再重新预览。'), button('读取仓库核对', readRepository)] : [])])
  ]));
  if (state.notice) children.push(ui.Text({ text: state.notice, style: 'bodySmall', color: colors.primary }));
  if (!state.settings && !state.busy) children.push(card('settings-unavailable', '尚未读取设置', [
    hint('读取设置后会自动填入默认仓库。'), button('重试读取设置', loadSettings)
  ]));
  if (state.tab === 'browse') {
    const browse = state.browse;
    const account = state.settings?.account;
    // Identity banner: avatar stand-in + handle, so the account is obvious at a glance.
    if (account?.signed_in) {
      children.push(ui.Surface({
        key: 'browse-account', fillMaxWidth: true, containerColor: colors.primaryContainer,
        contentColor: colors.onPrimaryContainer, shape: { type: 'rounded', cornerRadius: 16 }
      }, [ui.Row({ padding: 14, spacing: 12, fillMaxWidth: true, verticalAlignment: 'center' }, [
        glyph('AccountCircle', colors.onPrimaryContainer, colors.primary),
        ui.Column({ weight: 1, spacing: 2 }, [
          ui.Text({ text: `@${str(account.login, '未知')}`, style: 'titleMedium', fontWeight: 'bold', color: colors.onPrimaryContainer }),
          ...(account.name ? [ui.Text({ text: str(account.name), style: 'bodySmall', color: colors.onPrimaryContainer })] : [])
        ]),
        ui.Surface({ containerColor: colors.primary, contentColor: colors.onPrimary, shape: { type: 'rounded', cornerRadius: 999 } }, [
          ui.Box({ padding: { horizontal: 10, vertical: 4 } }, [
            ui.Text({ text: '已连接', style: 'labelSmall', color: colors.onPrimary })
          ])
        ])
      ])]));
    } else {
      children.push(card('browse-account', '账号', [
        ui.Row({ spacing: 10, fillMaxWidth: true, verticalAlignment: 'center' }, [
          glyph(account?.invalid_token ? 'Lock' : 'Person', colors.onSurfaceVariant),
          ui.Column({ weight: 1, spacing: 2 }, [
            text(account?.invalid_token ? '令牌无效，请重新填写' : '未登录（仅公开仓库）'),
            hint(account?.invalid_token ? '已保存的令牌被 GitHub 拒绝。' : '公开仓库无需令牌即可浏览。')
          ])
        ]),
        button('配置令牌', () => patch({ tab: 'settings' }))
      ]));
    }
    // Repository picker: click a name instead of typing owner/repo.
    const filter = browse.filter.trim().toLowerCase();
    const visibleRepos = (browse.repos || []).filter((row: any) =>
      !filter || str(row.full_name).toLowerCase().includes(filter) || str(row.description).toLowerCase().includes(filter));
    children.push(card('browse-repos', '选择仓库', [
      ui.Row({ spacing: 8, fillMaxWidth: true }, [
        button('加载仓库列表', loadBrowseRepos, { weight: 1, primary: browse.repos === null }),
        button('当前仓库', () => openBrowseDir(''), { weight: 1, enabled: repositoryReady })
      ]),
      field('browse-filter', '筛选', browse.filter, value => patchBrowse({ filter: value }), { placeholder: '按名称或描述筛选' }),
      ...(browse.repos === null
        ? [hint(state.error && state.error.startsWith('读取仓库列表')
            ? '加载没有成功，请看上方提示后重试。'
            : '点「加载仓库列表」获取你有权限访问的仓库。')]
        : visibleRepos.length === 0
        ? [hint(browse.repos.length === 0 ? '这个账号下没有可见的仓库。' : '没有匹配的仓库。')]
        : visibleRepos.slice(0, 30).map((row: any) => rowItem(
            `repo-${str(row.full_name)}`, row.private ? 'Lock' : 'Folder', str(row.full_name),
            [str(row.language, '未知语言'), row.private ? '私有' : '公开',
              row.stargazers_count !== undefined ? `★ ${row.stargazers_count}` : ''].filter(Boolean).join(' · '),
            '', () => { void chooseRepository(str(row.full_name)); })))
    ]));
    // File browser: one directory level per screen with a breadcrumb back link.
    if (repositoryReady) {
      const segments = browse.path ? browse.path.split('/') : [];
      const rows: ComposeNode[] = [];
      if (browse.openPath) {
        rows.push(ui.Row({ spacing: 8, fillMaxWidth: true }, [
          button('返回列表', closeBrowseFile, { weight: 1 })
        ]));
        rows.push(title(browse.openPath));
        rows.push(hint(`${bytes(browse.openSize)}${browse.openBinary ? ' · 二进制' : ''}${browse.openTruncated ? ` · 超过 ${bytes(PREVIEW_LIMIT)} 预览已截断` : ''}`));
        rows.push(...(browse.openBinary
          ? [hint('二进制文件不在界面内预览。')]
          : [ui.SelectableText({ text: str(browse.openText).slice(0, PREVIEW_LIMIT), style: 'bodySmall', color: colors.onSurface, fillMaxWidth: true })]));
      } else {
        // Breadcrumb chips: current level is filled, ancestors are outlined.
        rows.push(ui.FlowRow({ spacing: 6, fillMaxWidth: true }, [
          chip('根目录', !browse.path, () => openBrowseDir('')),
          ...segments.map((segment: string, index: number) => chip(
            segment, index === segments.length - 1, () => openBrowseDir(segments.slice(0, index + 1).join('/')),
            `crumb-${index}`))
        ]));
        if (browse.loading) rows.push(hint('读取目录…'));
        const entries = browse.entries;
        if (entries === null) {
          rows.push(hint('点「打开目录」或上方仓库名开始浏览。'), button('打开目录', () => openBrowseDir(browse.path), { primary: true }));
        } else if (entries.length === 0) {
          rows.push(hint('此目录为空。'));
        } else {
          rows.push(...entries.slice(0, 200).map((entry: BrowseEntry) => rowItem(
            `entry-${entry.path}`,
            entry.type === 'dir' ? 'Folder' : fileGlyph(entry.name),
            entry.name,
            entry.type === 'dir' ? '' : bytes(entry.size),
            '',
            () => { if (entry.type === 'dir') void openBrowseDir(entry.path); else void openBrowseFile(entry); })));
          if (entries.length > 200) rows.push(hint(`仅显示前 200 项，共 ${entries.length} 项。`));
        }
      }
      children.push(card('browse-files', `文件 · ${state.repo.trim() || state.settings?.default_repo || '当前仓库'}`, rows));
    } else {
      children.push(card('browse-hint', '文件', [hint('请先在上方选择一个仓库。')]));
    }
  }

  if (state.tab !== 'settings' && state.tab !== 'browse') {
    children.push(card('current-repository', '当前仓库', [
      field('current-repo', '仓库（owner/name）', state.repo, changeRepo, { placeholder: state.settings?.default_repo || 'owner/name' }),
      ...(!repositoryReady ? [hint('仓库名必须符合 owner/name 格式。')] : []),
      hint(state.connection ? (state.connection.authenticated ? `当前用户：${str(state.connection.login, '已认证')}` : '当前未登录，可浏览公开仓库')
        : state.settings?.auth_configured ? '已配置令牌，可在设置页测试连接' : '公开仓库可直接浏览；上传和协作写入请先在设置页配置令牌')
    ]));
  }

  if (state.tab === 'repositories') {
    children.push(card('repository-overview', '仓库概览', [
      ui.Row({ spacing: 8, fillMaxWidth: true }, [
        button('读取仓库', readRepository, { weight: 1, primary: true, enabled: repositoryReady }),
        button('读取分支', readBranches, { weight: 1, enabled: repositoryReady })
      ]),
      ...(state.repository ? [
        ui.Row({ spacing: 8, fillMaxWidth: true, verticalAlignment: 'center' }, [
          glyph(state.repository.private ? 'Lock' : 'Folder', colors.onPrimary, colors.primary),
          ui.Column({ weight: 1, spacing: 1 }, [
            ui.Text({ text: str(state.repository.full_name, state.repo), style: 'titleSmall', fontWeight: 'semibold', color: colors.onSurface }),
            hint([state.repository.private ? '私有仓库' : '公开仓库', state.repository.archived ? '已归档' : '', state.repository.fork ? '派生仓库' : ''].filter(Boolean).join(' · '))
          ])
        ]),
        text(str(state.repository.description, '暂无仓库说明')),
        // Three KPI tiles: the numbers users actually scan for at a glance.
        ui.Row({ spacing: 8, fillMaxWidth: true }, [
          stat('星标', Number(state.repository.stargazers_count) || 0),
          stat('派生', Number(state.repository.forks_count) || 0),
          stat('议题', Number(state.repository.open_issues_count) || 0)
        ]),
        hint(`默认分支：${str(state.repository.default_branch, '未设置')} · 语言：${str(state.repository.language, '未标注')}`),
        ...(state.repository.updated_at ? [hint(`更新于 ${dateText(state.repository.updated_at)}`)] : []),
        ...link(state.repository.html_url)
      ] : [hint('填写仓库名后读取概览。')])
    ]));
    if (state.branches !== null) {
      const branchNodes: ComposeNode[] = [hint(`本次读取 ${state.branches.length} 个分支；点击可用于上传。`)];
      for (const branch of state.branches.slice(state.branchPage * 12, (state.branchPage + 1) * 12)) {
        branchNodes.push(rowItem(`branch-${str(branch.name)}`, 'AccountTree', str(branch.name),
          branch.protected ? '受保护分支' : '点击用作上传目标',
          '', () => {
            changeUpload('branch', str(branch.name));
            patch({ tab: 'upload', notice: `上传分支已选择：${str(branch.name)}` });
          }));
      }
      if (!state.branches.length) branchNodes.push(hint('仓库尚无分支；空仓库多文件上传需先初始化 README。'));
      branchNodes.push(...pager(state.branchPage, state.branches.length, branchPage => patch({ branchPage }), 12, state.branchesMore));
      if (state.branchesMore) branchNodes.push(button('读取更多分支', () => readBranches(live.current.branchApiPage + 1, true), { enabled: repositoryReady }));
      children.push(card('repository-branches', '分支', branchNodes));
    }
    children.push(card('repository-search', '查找仓库', [
      field('repository-query', '搜索条件', state.search.query, query => patch({ search: { query, loadedQuery: '', items: null, page: 1, next: null } }), { placeholder: '项目名、user:用户名、language:语言' }),
      button('搜索仓库', () => search(1), { primary: true, enabled: !!state.search.query.trim() }),
      ...(state.search.items !== null ? [hint(`“${state.search.loadedQuery}” · 第 ${state.search.page} 页 · 本页 ${state.search.items.length} 项`)] : [])
    ]));
    if (state.search.items !== null) {
      if (!state.search.items.length) children.push(hint('没有找到匹配的仓库。'));
      for (const repo of state.search.items) children.push(card(`search-${str(repo.full_name)}`, str(repo.full_name), [
        text(str(repo.description, '暂无说明')), ...link(repo.html_url),
        button('使用此仓库', () => { changeRepo(str(repo.full_name)); patch({ notice: `当前仓库已切换为 ${str(repo.full_name)}` }); })
      ]));
      if (state.search.page > 1 || state.search.next !== null) children.push(ui.Row({ fillMaxWidth: true, spacing: 8 }, [
        button('上一页搜索', () => search(live.current.search.page - 1), { enabled: state.search.page > 1, weight: 1 }),
        button('下一页搜索', () => search(live.current.search.next || live.current.search.page + 1), { enabled: state.search.next !== null, weight: 1 })
      ]));
    }
  }

  if (state.tab === 'upload') {
    const draft = state.upload;
    children.push(card('upload-form', '上传本地目录', [
      field('upload-local', '本地目录', draft.local_dir, value => changeUpload('local_dir', value), { placeholder: '相对路径或 /绝对/VFS/路径' }),
      field('upload-branch', '目标分支（留空使用默认值）', draft.branch, value => changeUpload('branch', value), { placeholder: state.settings?.default_branch || '自动选择仓库默认分支' }),
      field('upload-remote', '远程目录（留空为仓库根目录）', draft.remote_dir, value => changeUpload('remote_dir', value), { placeholder: '例如 docs/site' }),
      field('upload-message', '提交说明', draft.message, value => changeUpload('message', value)),
      field('upload-include', '包含规则（留空包含全部）', draft.include, value => changeUpload('include', value), { placeholder: '**/*.ts\nREADME.md', singleLine: false, minLines: 2, maxLines: 4 }),
      field('upload-exclude', '排除规则', draft.exclude, value => changeUpload('exclude', value), { placeholder: 'node_modules/**, .git/**', singleLine: false, minLines: 2, maxLines: 4 }),
      hint('规则使用 glob，多个规则用换行或逗号分隔。'),
      ui.Row({ fillMaxWidth: true, spacing: 10, verticalAlignment: 'center' }, [
        ui.Column({ weight: 1, spacing: 3 }, [text('镜像同步'), hint('会删除远程目标目录内、本地未保留的文件；必须指定远程子目录。')]),
        ui.Switch({ checked: draft.mirror, enabled: !state.busy, onCheckedChange: value => changeUpload('mirror', value) })
      ]),
      ...(draft.mirror && (!draft.remote_dir.trim() || !validRemoteDirectory(draft.remote_dir)) ? [ui.Text({ text: '镜像同步必须指定有效的非空远程子目录。', color: colors.error, style: 'bodySmall' })] : []),
      ...(!repositoryReady ? [hint('请先填写有效的 owner/name 仓库名。')] : []),
      ...(draft.branch.trim() && !validBranch(draft.branch) ? [hint('目标分支名无效，请修正后再预览。')] : []),
      ...(draft.remote_dir.trim() && !validRemoteDirectory(draft.remote_dir) ? [hint('远程目录必须是相对路径，不能包含空段、. 或 ..。')] : []),
      hint('先预览新增、更新和删除明细。修改任一上传输入后，需要重新预览。'),
      button(state.plan ? '重新生成预览' : '生成上传预览', previewUpload, {
        primary: true, enabled: canPreviewUpload
      })
    ]));
    if (state.plan) {
      const plan = state.plan;
      const additions = plan.files.filter(file => file.action === 'add').length;
      const updates = plan.files.filter(file => file.action === 'update').length;
      const deletions = plan.files.filter(file => file.action === 'delete').length;
      const expired = expiresAt(plan.expires_at) <= Date.now();
      const filtered = state.fileFilter === 'all' ? plan.files : plan.files.filter(file => file.action === state.fileFilter);
      const details: ComposeNode[] = [
        text(`${plan.repo} · 分支 ${plan.branch}`),
        hint(`目标目录：${plan.remote_dir || '仓库根目录'}${plan.empty_repo ? ' · 空仓库' : ''}`),
        ...(plan.warning ? [ui.Text({ text: plan.warning, color: plan.empty_repo && plan.files.length > 1 ? colors.error : colors.onSurfaceVariant, style: 'bodySmall' })] :
          plan.empty_repo && plan.files.length > 1 ? [ui.Text({ text: 'GitHub 空仓库目前只能通过首次单文件提交初始化。请先创建 README，再重新预览整个目录。', color: colors.error, style: 'bodySmall' })] : []),
        text(`${plan.files.length} 个变更 · ${bytes(plan.total_bytes)}`),
        hint(`新增 ${additions} · 更新 ${updates} · 删除 ${deletions} · 未变化 ${Number(plan.unchanged) || 0} · 跳过 ${plan.skipped.length}`),
        hint(`预览有效期至 ${new Date(expiresAt(plan.expires_at)).toLocaleString()}${expired ? '（已过期）' : ''}`),
        ...(plan.base_sha ? [hint(`基于提交 ${plan.base_sha.slice(0, 12)}`)] : []),
        ...(deletions ? [ui.Text({ text: `本次将删除 ${deletions} 个远程文件，请逐项检查。`, color: colors.error, style: 'bodyMedium' })] : []),
        choices<'all' | FileAction>([
          { value: 'all', label: '全部' }, { value: 'add', label: `新增 ${additions}` },
          { value: 'update', label: `更新 ${updates}` }, { value: 'delete', label: `删除 ${deletions}` }
        ], state.fileFilter, fileFilter => patch({ fileFilter, planPage: 0 }))
      ];
      for (const file of filtered.slice(state.planPage * 20, (state.planPage + 1) * 20)) {
        details.push(ui.Column({ key: `${file.action}-${file.path}`, fillMaxWidth: true, spacing: 3, paddingVertical: 4 }, [
          ui.Text({ text: `${({ add: '新增', update: '更新', delete: '删除' })[file.action]} · ${bytes(file.size)}`, style: 'labelMedium', color: file.action === 'delete' ? colors.error : colors.primary }),
          selectable(file.path)
        ]));
      }
      if (!filtered.length) details.push(hint('这一类没有文件变更。'));
      details.push(...pager(state.planPage, filtered.length, planPage => patch({ planPage }), 20));
      details.push(hint(`提交说明：${draft.message.trim() || '尚未填写'}`));
      details.push(button('提交这次上传', () => commitUpload(plan.plan_id), {
        primary: true,
        enabled: !expired && plan.files.length > 0 && !!draft.message.trim() && !(plan.empty_repo && plan.files.length > 1)
      }));
      details.push(button('丢弃本次预览', () => patch({ plan: null, planSnapshot: '', planPage: 0, skippedPage: 0 })));
      children.push(card('upload-plan', '检查本次上传', details));
      if (plan.skipped.length) {
        const skippedNodes: ComposeNode[] = [];
        for (const file of plan.skipped.slice(state.skippedPage * 12, (state.skippedPage + 1) * 12)) skippedNodes.push(
          ui.Column({ key: `skipped-${file.path}`, spacing: 3 }, [selectable(file.path), hint(str(file.reason, '已跳过'))])
        );
        skippedNodes.push(...pager(state.skippedPage, plan.skipped.length, skippedPage => patch({ skippedPage })));
        children.push(card('upload-skipped', `跳过的文件 · ${plan.skipped.length}`, skippedNodes));
      }
    }
    if (state.lastCommit) children.push(card('upload-result', '最近一次上传已提交', [
      text(`${str(state.lastCommit.repo)} · ${str(state.lastCommit.branch)}`),
      hint(`提交文件数：${Array.isArray(state.lastCommit.files) ? state.lastCommit.files.length : str(state.lastCommit.files, '已完成')}`),
      selectable(str(state.lastCommit.commit_sha)), ...link(state.lastCommit.url),
      button('刷新仓库信息', readRepository)
    ]));
  }

  if (state.tab === 'collaboration') {
    const collab = state.collaboration;
    const rows = collab.kind === 'issues' ? collab.issues : collab.pulls;
    children.push(card('collaboration-controls', '协作', [
      choices<'issues' | 'pull_requests'>([{ value: 'issues', label: '议题' }, { value: 'pull_requests', label: '拉取请求' }], collab.kind,
        kind => {
          if (kind !== live.current.collaboration.kind) changeCollaboration({ kind, issues: null, pulls: null, page: 0, apiPage: 1, next: null });
        }),
      choices<'open' | 'closed' | 'all'>([{ value: 'open', label: '开放' }, { value: 'closed', label: '关闭' }, { value: 'all', label: '全部' }], collab.state,
        value => {
          if (value !== live.current.collaboration.state) changeCollaboration({ state: value, issues: null, pulls: null, page: 0, apiPage: 1, next: null });
        }),
      button('刷新列表', readCollaboration, { primary: true, enabled: repositoryReady }),
      hint(rows === null ? '点击刷新读取当前仓库的列表。' : `已载入 ${rows.length} 项`)
    ]));
    if (rows !== null) {
      if (!rows.length) children.push(hint('当前条件下没有记录。'));
      for (const item of rows.slice(collab.page * 12, (collab.page + 1) * 12)) children.push(card(`collab-${collab.kind}-${item.number}`, `#${item.number} ${str(item.title)}`, [
        hint(`${item.state === 'closed' ? '已关闭' : '开放中'}${item.draft ? ' · 草稿' : ''}`), ...link(item.html_url)
      ]));
      children.push(...pager(collab.page, rows.length, page => changeCollaboration({ page }), 12, collab.next !== null));
      if (collab.next !== null) children.push(button(collab.kind === 'issues' ? '读取更多议题' : '读取更多拉取请求', () => readCollaboration(collab.next!, true)));
    }
    if (collab.kind === 'issues') {
      children.push(card('create-issue', '新建议题', [
        field('issue-title', '议题标题', collab.issueTitle, issueTitle => changeCollaboration({ issueTitle })),
        ...(collab.issueTitle.trim().length > 256 ? [hint('议题标题最多 256 个字符。')] : []),
        field('issue-body', '内容（可选）', collab.issueBody, issueBody => changeCollaboration({ issueBody }), { singleLine: false, minLines: 3, maxLines: 7 }),
        ...(collab.issueBody.length > 65536 ? [hint('议题内容最多 65536 个字符。')] : []),
        hint(`创建到：${state.repo.trim() || state.settings?.default_repo || '请先填写仓库'}`),
        button('创建议题', createIssue, { primary: true, enabled: repositoryReady && issueTitleValid && collab.issueBody.length <= 65536 })
      ]));
      if (collab.createdIssue) children.push(card('created-issue', '议题已创建', [
        text(`#${collab.createdIssue.number} ${str(collab.createdIssue.title)}`), ...link(collab.createdIssue.html_url)
      ]));
    } else {
      children.push(card('create-pull', '新建草稿拉取请求', [
        field('pr-title', '拉取请求标题', collab.prTitle, prTitle => changeCollaboration({ prTitle })),
        ...(collab.prTitle.trim().length > 256 ? [hint('拉取请求标题最多 256 个字符。')] : []),
        field('pr-head', '来源分支', collab.head, head => changeCollaboration({ head }), { placeholder: 'feature 或 owner:feature' }),
        ...(collab.head.trim() && !pullHeadValid ? [hint('来源分支应为有效分支名或 owner:branch。')] : []),
        field('pr-base', '目标分支', collab.base, base => changeCollaboration({ base }), { placeholder: '读取仓库后自动填入仓库默认分支' }),
        ...(collab.base.trim() && !pullBaseValid ? [hint('目标分支名不符合 Git 命名规则。')] : []),
        field('pr-body', '说明（可选）', collab.prBody, prBody => changeCollaboration({ prBody }), { singleLine: false, minLines: 3, maxLines: 7 }),
        ...(collab.prBody.length > 65536 ? [hint('拉取请求说明最多 65536 个字符。')] : []),
        hint(`创建到：${state.repo.trim() || state.settings?.default_repo || '请先填写仓库'}；将以草稿状态创建。`),
        button('创建草稿拉取请求', createPull, { primary: true, enabled: repositoryReady && pullTitleValid && pullHeadValid && pullBaseValid && collab.prBody.length <= 65536 })
      ]));
      if (collab.createdPull) children.push(card('created-pull', '草稿拉取请求已创建', [
        text(`#${collab.createdPull.number} ${str(collab.createdPull.title)}`), ...link(collab.createdPull.html_url)
      ]));
    }
  }

  if (state.tab === 'publish') {
    const publish = state.publish;
    const rows = publish.kind === 'releases' ? publish.releases : publish.runs;
    children.push(card('publish-controls', '发布与自动化', [
      choices<'releases' | 'runs'>([{ value: 'releases', label: '发行版本' }, { value: 'runs', label: '工作流运行' }], publish.kind,
        kind => {
          if (kind !== live.current.publish.kind) patch({ publish: { ...live.current.publish, kind, releases: null, runs: null, page: 0, apiPage: 1, next: null } });
        }),
      button('刷新发布信息', readPublish, { primary: true, enabled: repositoryReady }),
      hint(rows === null ? '读取仓库的发行版本、草稿或工作流运行状态。' : `已载入 ${rows.length} 项`)
    ]));
    if (rows !== null) {
      if (!rows.length) children.push(hint(publish.kind === 'releases' ? '仓库暂无发行版本。' : '仓库暂无工作流运行记录。'));
      const labels: Record<string, string> = {
        completed: '已结束', in_progress: '运行中', queued: '排队中', waiting: '等待中', requested: '已请求', pending: '待处理',
        success: '成功', failure: '失败', cancelled: '已取消', skipped: '已跳过', timed_out: '超时', action_required: '需要操作', neutral: '中立', stale: '已失效'
      };
      for (const item of rows.slice(publish.page * 12, (publish.page + 1) * 12)) {
        children.push(publish.kind === 'releases' ? card(`release-${item.id}`, str(item.name || item.tag_name, '未命名版本'), [
          hint(`标签 ${str(item.tag_name)} · ${item.draft ? '草稿' : item.prerelease ? '预发布' : '已发布'}`), ...link(item.html_url)
        ]) : card(`run-${item.id}`, str(item.name, `工作流 #${item.id}`), [
          hint(`运行 #${item.id} · ${labels[str(item.status)] || str(item.status, '未知状态')}${item.conclusion ? ` · ${labels[str(item.conclusion)] || str(item.conclusion)}` : ''}`),
          ...link(item.html_url)
        ]));
      }
      children.push(...pager(publish.page, rows.length, page => patch({ publish: { ...live.current.publish, page } }), 12, publish.next !== null));
      if (publish.next !== null) children.push(button(publish.kind === 'releases' ? '读取更多发行版本' : '读取更早的运行记录', () => readPublish(publish.next!, true)));
    }
  }

  if (state.tab === 'settings') {
    const form = state.settingsDraft;
    const saved = state.settings;
    const account = saved?.account;
    // Environment variables are no longer a token source; only the workbench settings count.
    const sourceLabels: Record<string, string> = { none: '未配置', workbench: '工作台设置' };
    // Signed-in identity block: avatar URL is displayed as text because the UiApi
    // surface this screen is built against has no image component.
    if (account?.signed_in) {
      children.push(card('account-signed-in', '已登录', [
        ui.Row({ spacing: 12, fillMaxWidth: true, verticalAlignment: 'center' }, [
          ui.Column({ weight: 1, spacing: 3 }, [
            text(`@${str(account.login, '未知')}`),
            ...(account.name ? [hint(str(account.name))] : []),
            hint('令牌仅保存在本插件设置中；界面与工具返回值都不会回显令牌。')
          ]),
          ui.Text({ text: '已连接', style: 'labelMedium', color: colors.primary })
        ]),
        ...(account.html_url ? [selectable(str(account.html_url))] : [])
      ]));
    } else {
      children.push(card('account-signed-out', '未登录', [
        text(account?.invalid_token ? '已保存的令牌被 GitHub 拒绝' : '尚未配置令牌'),
        hint('公开仓库可匿名浏览；列出私有仓库、上传、协作写入需要填写令牌。'),
        button('前往浏览', () => patch({ tab: 'browse' }))
      ]));
    }
    children.push(card('settings-form', '连接设置', [
      hint(`${saved?.auth_configured ? '已配置令牌' : '未配置令牌'} · 来源：${sourceLabels[saved?.token_source || 'none'] || saved?.token_source}`),
      field('settings-api', 'GitHub API 地址', form.apiBase, value => changeSettings('apiBase', value), { placeholder: 'https://api.github.com' }),
      hint('GitHub Enterprise 可填写 https://你的域名/api/v3。'),
      field('settings-token', saved?.auth_configured ? '新令牌（留空保留现有令牌）' : '访问令牌', form.token, value => {
        patch({ settingsDraft: { ...live.current.settingsDraft, token: value, clearToken: false } });
      }, { isPassword: true, readOnly: form.clearToken }),
      hint('已保存的令牌不会回填；保存成功后清空此输入框。'),
      ui.Row({ fillMaxWidth: true, spacing: 10, verticalAlignment: 'center' }, [
        ui.Column({ weight: 1, spacing: 3 }, [text('清除已保存的令牌'), hint('保存后生效。')]),
        ui.Switch({ checked: form.clearToken, enabled: !state.busy, onCheckedChange: checked => {
          if (!locked.current) patch({ settingsDraft: { ...live.current.settingsDraft, clearToken: checked, token: checked ? '' : live.current.settingsDraft.token } });
        } })
      ]),
      field('settings-repo', '默认仓库（可留空）', form.defaultRepo, value => changeSettings('defaultRepo', value), { placeholder: 'owner/name' }),
      field('settings-branch', '默认分支（可留空）', form.defaultBranch, value => changeSettings('defaultBranch', value), { placeholder: '留空由仓库决定' }),
      field('settings-timeout', '请求超时（毫秒）', form.timeout, value => changeSettings('timeout', value), { placeholder: '20000' }),
      button('保存设置', saveSettings, { primary: true }),
      button('重新读取已保存设置', loadSettings),
      hint('测试连接使用已保存的设置。修改 API 地址或令牌后，请先保存。'),
      button('测试已保存的连接', testConnection)
    ]));
    if (state.connection) {
      const connection = state.connection;
      const limit = connection.rate_limit?.resources?.core || connection.rate_limit?.rate || connection.rate_limit;
      children.push(card('connection-result', '连接状态', [
        text(connection.authenticated ? `已登录：${str(connection.login, '已认证')}` : '连接正常，当前未登录'),
        hint(`已保存 API：${saved?.api_base || '尚未读取'}`),
        ...(limit && typeof limit === 'object' && limit.remaining !== undefined ? [
          hint(`请求配额：剩余 ${str(limit.remaining)} / ${str(limit.limit, '未知')}`),
          ...(limit.reset ? [hint(`重置时间：${dateText(typeof limit.reset === 'string' && /^\d+$/.test(limit.reset) ? Number(limit.reset) : limit.reset)}`)] : [])
        ] : [])
      ]));
    }
  }
  children.push(hint('网页地址可长按选择和复制。'));
  // Horizontal insets go on a wrapper Box, not on LazyColumn.contentPadding:
  // a horizontal contentPadding shifted children right without narrowing them,
  // so full-width cards overflowed the right edge and got clipped. The guide also
  // only uses vertical contentPadding; and a Box keeps weight/FillMax honest
  // because every child now shares one direct parent.
  return ui.LazyColumn({
    key: 'github-hub', fillMaxSize: true, spacing: 12,
    contentPadding: { top: 12, bottom: 24 }, background: colors.surface
  }, children.map((child, index) => ui.Box({ key: `row-${index}`, fillMaxWidth: true, paddingHorizontal: 12 }, [child])));
};

export default GitHubHub;