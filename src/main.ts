import hub from "./ui/hub";
import * as repos from "./repos";
import * as upload from "./upload";
import * as collab from "./collab";
import * as delivery from "./delivery";
import * as guide from "./guide";
import { Params, Handlers } from "./shared";
import { settingsAction } from "./client";
const handlers: Handlers = {...repos.handlers,...upload.handlers,...collab.handlers,...delivery.handlers,...guide.handlers};
// Serialize operations with settings saves so an in-flight operation cannot switch hosts/tokens.
let tail: Promise<void> = Promise.resolve();
function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const result = tail.then(task);
  tail = result.then(() => undefined, () => undefined);
  return result;
}
// IPC lives in the shared main context, so upload plans survive individual tool executions.
ToolPkg.ipc.on<Params, any>("github.invoke", async payload => {
  const name = String(payload?.tool || "");
  if (!Object.prototype.hasOwnProperty.call(handlers,name)) throw new Error("未知工作台工具: "+name);
  const params = payload.params || {};
  if (typeof params !== "object" || Array.isArray(params)) throw new Error("工具参数必须为对象");
  return exclusive(() => handlers[name](params));
});
ToolPkg.ipc.on<Params, any>("github.settings", async p => exclusive(() => settingsAction(p)));
export function registerToolPkg(): boolean {
  const title = {zh:"GitHub 工作台",en:"GitHub Workbench"};
  ToolPkg.registerToolboxUiModule({id:"github_workbench_panel",runtime:"compose_dsl",screen:hub,title});
  ToolPkg.registerUiRoute({id:"github_workbench_main",runtime:"compose_dsl",screen:hub,title});
  ToolPkg.registerNavigationEntry({id:"github_workbench_sidebar",route:"toolpkg:com.operit.github_workbench:ui:github_workbench_main",surface:"main_sidebar_plugins",title,icon:"Code",order:30});
  return true;
}