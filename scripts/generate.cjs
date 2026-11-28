const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const groups = [
  ['repos', 'github_repos', '仓库与文件', '账号、搜索、仓库、文件、分支与提交'],
  ['upload', 'github_uploads', '目录上传', '本地目录预览与一次提交，二进制与忽略规则'],
  ['collab', 'github_collab', 'Issue 与 PR', 'Issue、PR、评论、审查与合并'],
  ['delivery', 'github_delivery', '发布与 Actions', 'Release、附件与工作流'],
  ['guide', 'github_guide', '使用与排障', '认证、使用、故障与来源资料']
];
const members=[];
const documentation=['# 公开工具参考', '', '此文件由 scripts/generate.cjs 从实际工具声明生成。安装后的实际可执行名称以 Operit 的 package list/show 为准。', ''];
const seen = new Set();
for (const [file, id, label, description] of groups) {
  const module = require(path.join(root, 'dist', file + '.js'));
  if (!Array.isArray(module.specs)) throw Error(file+' missing specs');
  const declared=module.specs.map(t=>t.name).sort();
  const actual=Object.keys(module.handlers).sort();
  if (new Set(declared).size !== declared.length || declared.some(name => typeof module.handlers[name] !== 'function')) throw Error(file+' missing/duplicate tool handler');
  for (const name of actual) {
    if (seen.has(name)) throw Error('Duplicate IPC handler: '+name);
    seen.add(name);
  }
  // No env declarations: the workbench settings page is the only credential source.
  // Declaring GITHUB_TOKEN here rendered one input per subpackage (5 boxes) and
  // duplicated the secret across per-package environment.json files.
  const meta={name:id,api_version:'2.0.0',display_name:{zh:label,en:label},description,category:'Development',tools:module.specs};
  const target=path.join(root,'src','packages',id+'.ts');
  fs.mkdirSync(path.dirname(target),{recursive:true});
  const serialized=JSON.stringify(meta,null,2).replace(/\*\//g,'*\\/');
  const head='/* METADATA\n'+serialized+'\n*/\nimport { Params } from "../shared";\n';
  const body=module.specs.map(t=>'export async function '+t.name+'(params: Params = {}): Promise<any> { return ToolPkg.ipc.call("github.invoke", {tool: "'+t.name+'", params}); }').join('\n');
  fs.writeFileSync(target,head+body+'\n');
  if (process.argv.includes('--restore-metadata')) {
    const emitted=path.join(root,'dist','packages',id+'.js');
    const code=fs.readFileSync(emitted,'utf8');
    const marker=head.slice(0,head.indexOf('\nimport '));
    if (!code.includes(marker)) fs.writeFileSync(emitted,marker+'\n'+code);
  }
  documentation.push('## '+label+'（'+id+'，'+module.specs.length+' 项）','');
  for (const tool of module.specs) {
    documentation.push('### `'+id+':'+tool.name+'`','',tool.description,'');
    if (tool.parameters.length) {
      documentation.push('| 参数 | 类型 | 必填 | 说明 |','| --- | --- | --- | --- |');
      const cell = value => String(value ?? '').replace(/\|/g,'\\|').replace(/\r?\n/g,'<br>');
      for (const parameter of tool.parameters) documentation.push('| `'+cell(parameter.name)+'` | '+cell(parameter.type)+' | '+(parameter.required?'是':'否')+' | '+cell(parameter.description)+' |');
      documentation.push('');
    }
  }
  members.push({id,entry:'dist/packages/'+id+'.js',enabled_by_default:true,display_name:{zh:label,en:label},description});
}
const manifest={schema_version:1,api_version:'2.0.0',toolpkg_id:'com.operit.github_workbench',version:'0.1.0',main:'dist/main.js',display_name:{zh:'GitHub 工作台',en:'GitHub Workbench'},description:{zh:'Operit2 原生 GitHub 工具与界面：账号、仓库、文件、整目录提交、Issue/PR、Release、Actions 与使用指引。一个主插件，五个功能子包。',en:'Native Operit2 GitHub tools, directory commits, collaboration and releases.'},subpackages:members,resources:[{key:'reference_onboard',path:'resources/references/github-onboard.md',mime:'text/markdown'},{key:'reference_operate',path:'resources/references/github-operate.md',mime:'text/markdown'},{key:'readme',path:'README.md',mime:'text/markdown'}]};
fs.writeFileSync(path.join(root,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
fs.mkdirSync(path.join(root,'docs'),{recursive:true});
fs.writeFileSync(path.join(root,'docs','tools.md'),documentation.join('\n')+'\n');
console.log('Generated '+members.length+' subpackages, '+groups.reduce((n,g)=>n+require(path.join(root,'dist',g[0]+'.js')).specs.length,0)+' tools.');