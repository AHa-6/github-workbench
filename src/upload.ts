import { Params, Handlers, ToolSpec, param, required, num, bool, enc, remotePath, branchName, repoParam } from "./shared";
import { request, repoPath, settings, credentials, GitHubError } from "./client";
import { readBytes, fromBase64, textFromBytes } from "./codec";
import { IgnoreRule, parseRules, ignored, included, patterns, defaultPatterns } from "./ignore";
interface TreeEntry {path: string; sha: string; mode: string; type: string; size?: number;}
interface Change {path: string; local_path?: string; action: "add" | "update" | "delete"; size: number; sha?: string; mode: string;}
interface LocalSnapshot {path: string; kind: "file"|"missing"|"link"|"directory"; size?: number; sha?: string; executable?: boolean;}
interface Plan {id: string; api_base: string; repo: string; branch: string; base_sha: string | null; base_tree: string | null; remote_dir: string; changes: Change[]; baseline: TreeEntry[]; local: LocalSnapshot[]; directories: string[]; expires: number; state: "ready"|"running"|"done"|"failed"; result?: Params;}
const plans = new Map<string, Plan>();
let serial = 0;
const branchLocks = new Set<string>();
export async function fullTree(path: string, sha: string): Promise<TreeEntry[]> {
  const recursive = (await request("GET", `${path}/git/trees/${enc(sha)}`, undefined, {recursive: "1"})).data;
  if (!recursive.truncated) return recursive.tree;
  const out: TreeEntry[] = [], queue = [{prefix: "", sha}];
  let calls = 0;
  while (queue.length) {
    if (++calls > 1000) throw new Error("远端树过大，遍历超过1000个目录；未生成不完整上传计划");
    const next = queue.shift()!;
    const data = (await request("GET", `${path}/git/trees/${enc(next.sha)}`)).data;
    if (data.truncated) throw new Error("远端单目录树也被截断，无法安全生成上传计划");
    for (const entry of data.tree as TreeEntry[]) {
      const full = {...entry, path: next.prefix + entry.path};
      out.push(full);
      if (entry.type === "tree") queue.push({prefix: full.path + "/", sha: entry.sha});
      if (out.length > 100000) throw new Error("远端文件超过100000项，上传预览已停止");
    }
  }
  return out;
}
export async function branchHead(path: string, branch: string): Promise<string> { return (await request("GET", `${path}/git/ref/heads/${enc(branch)}`)).data.object.sha; }
async function headOrEmpty(path: string, branch: string): Promise<string|null> {
  try { return await branchHead(path,branch); }
  catch(e) {
    if (!(e instanceof GitHubError) || (e.status !== 404 && e.status !== 409)) throw e;
    // A named/default ref's 404/409 alone does not prove that a repository is empty.
    const branches = (await request("GET",path+"/branches",undefined,{per_page:1})).data;
    if (!Array.isArray(branches) || branches.length) throw new Error("目标分支不存在；请先使用 create_branch 创建");
    const refs = (await request("GET",path+"/git/matching-refs/")).data;
    if (!Array.isArray(refs)) throw new Error("无法核实仓库引用；拒绝按空仓库初始化");
    if (refs.length) throw new Error("目标分支不存在；仓库仍有其他Git引用，请先创建分支");
    return null;
  }
}
function isLink(info: {fileType?: string; permissions: string}): boolean { return /link|symbolic/i.test(info.fileType || "") || info.permissions.startsWith("l"); }
async function verifyLocal(plan: Plan): Promise<void> {
  for (const directory of plan.directories) {
    const exists = await Tools.Files.exists(directory);
    if (!exists.exists || !exists.isDirectory || isLink(await Tools.Files.info(directory))) throw new Error("预览后本地目录变化: "+directory);
  }
  for (const snapshot of plan.local) {
    const changed = () => new Error("预览后本地文件变化: "+snapshot.path);
    const exists = await Tools.Files.exists(snapshot.path);
    if (snapshot.kind === "missing") { if (exists.exists) throw changed(); continue; }
    if (!exists.exists) throw changed();
    const stat = await Tools.Files.info(snapshot.path);
    const kind = isLink(stat) ? "link" : exists.isDirectory ? "directory" : "file";
    if (kind !== snapshot.kind) throw changed();
    if (kind === "file") {
      if (stat.size !== snapshot.size || /x/.test(stat.permissions) !== snapshot.executable) throw changed();
      const now = await readBytes(snapshot.path);
      if (now.size !== snapshot.size || now.sha !== snapshot.sha) throw changed();
    }
  }
}
async function verifyPublishedHead(path: string, branch: string, sha: string): Promise<void> {
  let actual: string;
  try { actual = await branchHead(path,branch); }
  catch(e) { throw new Error(`提交 ${sha} 已创建，但分支引用无法核验；请查询仓库状态: ${String(e)}`); }
  if (actual !== sha) throw new Error(`提交后分支引用冲突：预期 ${sha}，实际 ${actual}；请查询仓库状态后重新预览`);
}
function publicPlan(plan: Plan, extras: Params = {}): Params {
  return {plan_id: plan.id, repo: plan.repo, branch: plan.branch, base_sha: plan.base_sha, remote_dir: plan.remote_dir, files: plan.changes.map(({path, action, size}) => ({path,action,size})), total_bytes: plan.changes.reduce((n,c) => n+c.size,0), expires_at: new Date(plan.expires).toISOString(), empty_repo: !plan.base_sha, requires_initialization: !plan.base_sha && (plan.changes.length > 1 || plan.changes.some(c=>c.mode !== "100644")), ...extras};
}
export async function preview(p: Params): Promise<Params> {
  const path = await repoPath(p), root = required(p,"local_dir").replace(/\/+$/, "") || "/";
  const exists = await Tools.Files.exists(root);
  if (!exists.exists || !exists.isDirectory) throw new Error("local_dir 必须指向可读目录");
  const config = await settings();
  const repo = path.slice("/repos/".length).split("/").map(decodeURIComponent).join("/");
  const info = (await request("GET",path)).data;
  const branch = branchName(String(p.branch || config.default_branch || info.default_branch));
  const remoteDir = remotePath(String(p.remote_dir || "").replace(/\/+$/, ""),true);
  const mirror = bool(p,"mirror");
  if (mirror && !remoteDir) throw new Error("镜像必须指定非空 remote_dir，不能镜像仓库根目录");
  const maxFiles = num(p,"max_files",500,1,2000), maxFileBytes = num(p,"max_file_bytes",8*1024*1024,1,32*1024*1024), maxBytes = num(p,"max_total_bytes",32*1024*1024,1,64*1024*1024);
  const head = await headOrEmpty(path,branch);
  let treeSha: string|null = null, tree: TreeEntry[] = [];
  if (head) { treeSha = (await request("GET",`${path}/git/commits/${head}`)).data.tree.sha; tree = await fullTree(path,treeSha!); }
  const remote = new Map(tree.map(e => [e.path,e]));
  const rules: IgnoreRule[] = [];
  const defaultRules = parseRules(defaultPatterns.join("\n"));
  const excludeRules = parseRules(patterns(p.exclude).join("\n"));
  const include = patterns(p.include);
  const changes: Change[] = [], skipped: Params[] = [], seen = new Set<string>(), protectedPaths = new Set<string>();
  const snapshots = new Map<string,LocalSnapshot>(), directories: string[] = [];
  function remember(snapshot: LocalSnapshot): void {
    const before = snapshots.get(snapshot.path);
    if (before && JSON.stringify(before) !== JSON.stringify(snapshot)) throw new Error("预览期间本地文件变化: "+snapshot.path);
    snapshots.set(snapshot.path,snapshot);
  }
  const rememberFile = (path: string, bytes: {sha: string; size: number}, permissions: string) => remember({path,kind:"file",size:bytes.size,sha:bytes.sha,executable:/x/.test(permissions)});
  let unchanged=0,total=0,visits=0,files=0;
  const joinLocal = (rel: string) => root === "/" ? "/"+rel : root+"/"+rel;
  async function walk(rel: string, inherited: IgnoreRule[], depth: number): Promise<void> {
    if (depth > 64 || ++visits > 5000) throw new Error("目录层级或目录数量超过扫描上限");
    const folder = rel ? joinLocal(rel) : root;
    const stat = await Tools.Files.info(folder);
    if (isLink(stat)) throw new Error("目录包含符号链接，已停止扫描: "+folder);
    directories.push(folder);
    const listing = await Tools.Files.list(folder);
    let localRules = inherited;
    const ignoreFile = listing.entries.find(x=>x.name === ".gitignore");
    const ignorePath = joinLocal(rel ? rel+"/.gitignore" : ".gitignore");
    if (!ignoreFile) remember({path:ignorePath,kind:"missing"});
    else {
      const ignoreStat = await Tools.Files.info(ignorePath);
      if (isLink(ignoreStat)) remember({path:ignorePath,kind:"link"});
      else if (ignoreFile.isDirectory) remember({path:ignorePath,kind:"directory"});
      else {
        if (ignoreStat.size > 256*1024) throw new Error(".gitignore 过大");
        const bytes = await readBytes(ignorePath);
        if (bytes.size > 256*1024) throw new Error(".gitignore 过大");
        rememberFile(ignorePath,bytes,ignoreStat.permissions);
        const parsed = parseRules(textFromBytes(fromBase64(bytes.base64)),rel);
        rules.push(...parsed); localRules = inherited.concat(parsed);
      }
    }
    for (const entry of listing.entries.slice().sort((a,b)=>a.name.localeCompare(b.name))) {
      if (!entry.name || entry.name === "." || entry.name === ".." || /[/\\\x00]/.test(entry.name)) throw new Error("Host 返回无效目录项");
      const relative = rel ? rel+"/"+entry.name : entry.name;
      if (isLink(entry)) { protectedPaths.add(relative); skipped.push({path: relative,reason:"符号链接"}); continue; }
      if (ignored(relative,entry.isDirectory,defaultRules) || ignored(relative,entry.isDirectory,excludeRules) || ignored(relative,entry.isDirectory,localRules)) {
        if (entry.isDirectory) protectedPaths.add(relative);
        skipped.push({path:relative,reason:"忽略规则"});
        continue;
      }
      if (entry.isDirectory) { await walk(relative,localRules,depth+1); continue; }
      if (!included(relative,include)) { skipped.push({path:relative,reason:"未匹配include"}); continue; }
      if (++files > maxFiles) throw new Error(`扫描文件数超过 ${maxFiles}，请缩小范围或调整 max_files`);
      const local = joinLocal(relative), stat = await Tools.Files.info(local);
      if (isLink(stat)) { protectedPaths.add(relative); skipped.push({path:relative,reason:"符号链接"}); continue; }
      if (stat.size > maxFileBytes || total+stat.size > maxBytes) throw new Error("上传大小超过限制: "+relative);
      const bytes = await readBytes(local);
      rememberFile(local,bytes,stat.permissions);
      total += bytes.size;
      if (bytes.size > maxFileBytes || total > maxBytes) throw new Error("读取期间文件增大，上传大小超过限制");
      const target = remotePath((remoteDir ? remoteDir+"/" : "")+relative), old = remote.get(target);
      if (old && old.type !== "blob") throw new Error("远端目标是目录或子模块，无法作为文件覆盖: "+target);
      const parents = target.split("/");
      for (let i=1;i<parents.length;i++) { const ancestor = remote.get(parents.slice(0,i).join("/")); if (ancestor && ancestor.type !== "tree") throw new Error("远端父路径不是目录: "+ancestor.path); }
      if (old && old.mode === "120000") throw new Error("远端目标是符号链接，需显式单独处理: "+target);
      seen.add(target);
      const mode = old?.mode || (/[x]/.test(stat.permissions) ? "100755" : "100644");
      if (old?.sha === bytes.sha && old.mode === mode) unchanged++;
      else changes.push({path:target,local_path:local,action:old?"update":"add",size:bytes.size,sha:bytes.sha,mode});
    }
  }
  await walk("",[],0);
  if (mirror) {
    const prefix = remoteDir+"/";
    for (const entry of tree) {
      if (entry.type !== "blob" || !entry.path.startsWith(prefix) || seen.has(entry.path)) continue;
      const relative=entry.path.slice(prefix.length);
      if ([...protectedPaths].some(path=>relative === path || relative.startsWith(path+"/"))) continue;
      if (entry.mode === "120000" || ignored(relative,false,defaultRules) || ignored(relative,false,excludeRules) || ignored(relative,false,rules) || !included(relative,include)) continue;
      changes.push({path:entry.path,action:"delete",size:0,mode:entry.mode});
    }
  }
  if (changes.length > 4000) throw new Error("变更超过4000项，请分目录处理");
  for (const [id,plan] of plans) if (plan.expires < Date.now()) plans.delete(id);
  if (plans.size >= 12) plans.delete(plans.keys().next().value!);
  const plan: Plan = {id: "upload-"+Date.now().toString(36)+"-"+(++serial).toString(36),api_base:config.api_base,repo,branch,base_sha:head,base_tree:treeSha,remote_dir:remoteDir,changes,baseline:tree.filter(e=>e.type !== "tree"),local:[...snapshots.values()],directories,expires:Date.now()+15*60*1000,state:"ready"};
  plans.set(plan.id,plan);
  return publicPlan(plan,{unchanged,skipped,mirror,local_snapshot_scope:"提交会复查预览时匹配的全部文件和已扫描目录的.gitignore；不全量重扫，额外新增本地文件不会自动纳入计划。",warning:!head && changes.some(c=>c.mode !== "100644") ? "Contents 初始化不能保留100755可执行模式。先用 put_file 创建 README，再重新预览。" : !head && changes.length>1 ? "该仓库没有初始提交。先用 put_file 创建 README，再重新预览；整目录提交使用已有分支。" : undefined});
}
function replayOrReady(plan: Plan): Params|undefined {
  if (plan.state === "done") return {...plan.result,replayed:true};
  if (plan.state !== "ready") throw new Error("该计划已在执行或先前失败，请查询目标状态后重新预览");
  return undefined;
}
export async function commit(p: Params): Promise<Params> {
  const plan = plans.get(required(p,"plan_id"));
  if (!plan || plan.expires < Date.now()) throw new Error("上传预览已过期或Host已重启，请重新预览");
  const replay = replayOrReady(plan);
  if (replay) return replay;
  const message = required(p,"message");
  const auth = await credentials();
  // No await between this state check and acquiring the branch lock.
  const resumed = replayOrReady(plan);
  if (resumed) return resumed;
  if (!auth.token) throw new Error("提交需要配置GitHub令牌");
  if (auth.config.api_base !== plan.api_base) throw new Error("API地址已变化，请重新生成预览");
  if (!plan.base_sha && plan.changes.some(c=>c.mode !== "100644")) throw new Error("空仓库的 Contents 初始化无法保留100755可执行模式；请先用 put_file 初始化 README，再重新预览；本次没有写入任何远端内容");
  if (!plan.base_sha && plan.changes.length>1) throw new Error("空仓库请先用 put_file 初始化 README，再重新预览目录；本次没有写入任何远端内容");
  const lock = plan.api_base+"/"+plan.repo+"/"+plan.branch;
  if (branchLocks.has(lock)) throw new Error("该分支已有提交正在执行");
  branchLocks.add(lock); plan.state="running";
  const path="/repos/"+plan.repo.split("/").map(enc).join("/");
  try {
    if (plan.base_sha && await branchHead(path,plan.branch) !== plan.base_sha) throw new Error("预览后分支已有新提交，请重新预览");
    await verifyLocal(plan);
    if (!plan.changes.length) {
      if (plan.base_sha && await branchHead(path,plan.branch) !== plan.base_sha) throw new Error("预览后分支已有新提交，请重新预览");
      if (!plan.base_sha && await headOrEmpty(path,plan.branch) !== null) throw new Error("预览后仓库已有初始提交，请重新预览；本次没有写入任何远端内容");
      plan.state="done"; plan.result={unchanged:true,files:0,commit_sha:plan.base_sha}; return plan.result;
    }
    if (!plan.base_sha) {
      const c=plan.changes[0], bytes=await readBytes(c.local_path!);
      if (bytes.sha !== c.sha) throw new Error("本地文件在提交前变化");
      // Check the target ref, branches and all other refs immediately before initializing.
      if (await headOrEmpty(path,plan.branch) !== null) throw new Error("预览后仓库已有初始提交，请重新预览；本次没有写入任何远端内容");
      const created=(await request("PUT",`${path}/contents/${c.path.split("/").map(enc).join("/")}`,{branch:plan.branch,message,content:bytes.base64})).data;
      const got=(await request("GET",`${path}/contents/${c.path.split("/").map(enc).join("/")}`,undefined,{ref:created.commit.sha})).data;
      if (got.sha !== c.sha) throw new Error("初始提交内容校验失败，请查询仓库");
      plan.result={commit_sha:created.commit.sha,url:created.commit.html_url,files:1,verified:true};
    } else {
      const entries: Params[]=[];
      for (const c of plan.changes) {
        if (c.action === "delete") { entries.push({path:c.path,mode:c.mode,type:"blob",sha:null}); continue; }
        const bytes=await readBytes(c.local_path!);
        if (bytes.sha !== c.sha) throw new Error("本地文件在提交前变化: "+c.path);
        const blob=(await request("POST",path+"/git/blobs",{content:bytes.base64,encoding:"base64"})).data;
        if (blob.sha !== c.sha) throw new Error("GitHub blob与本地内容校验不一致");
        entries.push({path:c.path,mode:c.mode,type:"blob",sha:blob.sha});
      }
      const nextTree=(await request("POST",path+"/git/trees",{base_tree:plan.base_tree,tree:entries})).data;
      const actual=await fullTree(path,nextTree.sha);
      const expected=new Map(plan.baseline.map(e=>[e.path,{sha:e.sha,mode:e.mode}]));
      for (const c of plan.changes) { if(c.action === "delete") expected.delete(c.path); else expected.set(c.path,{sha:c.sha!,mode:c.mode}); }
      const actualFiles=actual.filter(e=>e.type !== "tree");
      if (actualFiles.length !== expected.size || actualFiles.some(e=>!expected.has(e.path) || expected.get(e.path)!.sha !== e.sha || expected.get(e.path)!.mode !== e.mode)) throw new Error("新树未通过完整路径与内容校验；分支没有更新");
      const nextCommit=(await request("POST",path+"/git/commits",{message,tree:nextTree.sha,parents:[plan.base_sha]})).data;
      const createdCommit=(await request("GET",`${path}/git/commits/${nextCommit.sha}`)).data;
      if (createdCommit?.sha !== nextCommit.sha || createdCommit.tree?.sha !== nextTree.sha || !Array.isArray(createdCommit.parents) || createdCommit.parents.length !== 1 || createdCommit.parents[0]?.sha !== plan.base_sha) throw new Error("新提交树或父提交校验失败；分支没有更新");
      if (await branchHead(path,plan.branch) !== plan.base_sha) throw new Error("创建提交时分支已更新；未移动分支引用，请重新预览");
      try { await request("PATCH",`${path}/git/refs/heads/${enc(plan.branch)}`,{sha:nextCommit.sha,force:false}); }
      catch(e) { if (await branchHead(path,plan.branch) !== nextCommit.sha) throw e; }
      const verified=(await request("GET",`${path}/git/commits/${nextCommit.sha}`)).data;
      if (verified.tree.sha !== nextTree.sha) throw new Error("提交后树SHA校验失败");
      plan.result={commit_sha:nextCommit.sha,url:nextCommit.html_url,files:plan.changes.length,verified:true};
    }
    await verifyPublishedHead(path,plan.branch,plan.result!.commit_sha);
    plan.state="done";
    return plan.result!;
  } catch(e) {plan.state="failed"; throw e;} finally {branchLocks.delete(lock);}
}
export const specs: ToolSpec[] = [
  {name:"upload_preview",description:"读取本地目录与目标分支，生成15分钟有效的上传预览。遵守默认排除、嵌套.gitignore和include/exclude，二进制安全、跳过未变化文件。预览不写GitHub。快照匹配文件和.gitignore，提交不全量重扫额外新增文件。镜像只允许非空子目录且保留被忽略及本地符号链接路径/子树。空仓库多文件或可执行文件需先初始化 README。",parameters:[repoParam,param("local_dir","string","本地VFS目录，可用当前工作区相对路径",true),param("remote_dir","string","仓库目标目录，默认根目录"),param("branch","string","默认设置分支或仓库默认分支，必须已存在"),param("include","string","逗号或换行分隔的glob，只上传匹配文件"),param("exclude","string","额外排除glob"),param("mirror","boolean","镜像目标子目录，默认false；预览会列出删除项"),param("max_files","number","最多文件数，默认500，上限2000"),param("max_file_bytes","number","单文件字节上限，默认8MiB，上限32MiB"),param("max_total_bytes","number","合计字节上限，默认32MiB，上限64MiB")]},
  {name:"upload_commit",description:"执行已审阅上传计划，先复核所有匹配本地文件、.gitignore和远端HEAD，再通过Git Data API在保留原树基础上合并为一次提交并以force=false更新分支。提交后读回分支引用确认新提交，冲突报错。message必须。计划运行中拒绝重复，完成后重试返回同一结果。",parameters:[param("plan_id","string","upload_preview返回的plan_id",true),param("message","string","提交信息，说明修改目的",true)]}
];
export const handlers: Handlers = {upload_preview:preview,upload_commit:commit};