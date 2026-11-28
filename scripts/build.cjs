const {spawnSync} = require('node:child_process');
const path = require('node:path');
const root=path.resolve(__dirname,'..');
require('node:fs').rmSync(path.join(root,'dist'),{recursive:true,force:true});
const compiler=path.join(root,'node_modules/typescript/lib/tsc.js');
function run(file,args=[]) {
  const result=spawnSync(process.execPath,[file,...args],{cwd:root,stdio:'inherit'});
  if (result.status !== 0) process.exit(result.status || 1);
}
run(compiler,['-p','tsconfig.json']);
run(path.join(__dirname,'generate.cjs'));
run(compiler,['-p','tsconfig.json']);
run(path.join(__dirname,'generate.cjs'),['--restore-metadata']);