'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const client = require('../dist/client.js');
function fixture(t, override = {}) {
  const keys = ['Tools','PluginConfig','getEnv','ToolPkg','OkHttp'];
  const prior = keys.map(key => [key,Object.getOwnPropertyDescriptor(globalThis,key)]);
  const config = {token:'dummy-local-token',api_base:'https://api.github.com',default_repo:'owner/repo',default_branch:'main',timeout_ms:1000,...override};
  const calls=[];
  globalThis.PluginConfig={use:async()=>config,flush:async()=>{}};
  globalThis.getEnv=()=> 'dummy-env-token';
  globalThis.Tools={Net:{http:async p=>{calls.push(p);return {statusCode:200,content:'{}',headers:{}};}},System:{sleep:async()=>{}},Files:{}};
  t.after(()=>{for (const [key,descriptor] of prior) {if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
  return {config,calls};
}
test('API endpoints reject ambiguous authorities, traversal, and insecure URLs',()=>{
  assert.equal(client.baseUrl('https://API.GITHUB.COM/'),'https://api.github.com');
  assert.equal(client.baseUrl('https://github.example:8443/api/v3/'),'https://github.example:8443/api/v3');
  for(const url of ['http://api.github.com','https://user@api.github.com','https://api.github.com\\evil','https://api.github.com?token=x','https://api.github.com/%2e%2e','https://api.github.com:99999','https://api.github.com/api/../v3','https://api.github.com/%zz']) assert.throws(()=>client.baseUrl(url),undefined,url);
});
test('settings keep blank tokens, mask returns, and prevent switching hosts with old credentials',async t=>{
  const {config}=fixture(t);
  const state=await client.settingsAction({op:'save',token:'',default_repo:'owner/another'});
  assert.equal(config.token,'dummy-local-token');
  assert.equal(state.auth_configured,true);
  assert.ok(!JSON.stringify(state).includes('dummy-'));
  for(const params of [{token:' '},{clear_token:'false'},{clear_token:true,token:'new'}]) {
    await assert.rejects(client.settingsAction({op:'save',api_base:'https://enterprise.example/api/v3',...params}));
    assert.equal(config.api_base,'https://api.github.com');
    assert.equal(config.token,'dummy-local-token');
  }
  await client.settingsAction({op:'save',api_base:'https://enterprise.example/api/v3',clear_token:true});
  assert.equal((await client.credentials()).token,'');
});
test('no environment variable is consulted for the token',async t=>{
  // The plugin only reads its own settings. A stray GITHUB_TOKEN must be ignored,
  // otherwise the active credential depends on hidden machine state.
  const {config,calls}=fixture(t,{token:''});
  await client.request('GET','/rate_limit');
  assert.equal(calls[0].headers.Authorization,undefined);
  config.api_base='https://enterprise.example/api/v3';
  await client.request('GET','/rate_limit');
  assert.equal(calls[1].headers.Authorization,undefined);
  await assert.rejects(client.request('POST','/user/repos',{}),/配置令牌/);
});
test('non-JSON server errors retain HTTP diagnostics and bounded read retries',async t=>{
  fixture(t);
  let calls=0;
  globalThis.Tools.Net.http=async()=>{calls++;return {statusCode:503,content:'<html>unavailable</html>',headers:{'X-GitHub-Request-Id':'offline'}};};
  await assert.rejects(client.request('GET','/rate_limit'),e=>e.status===503&&e.details.request_id==='offline');
  assert.equal(calls,3);
});
test('binary upload refuses inconsistent local bytes before sending credentials to upload endpoint',async t=>{
  fixture(t);
  globalThis.Tools.Files={exists:async()=>({exists:true,isDirectory:false,size:1}),readBinary:async()=>({size:2,contentBase64:'YQ=='})};
  globalThis.Tools.Net.http=async()=>({statusCode:200,headers:{},content:JSON.stringify({upload_url:'https://uploads.github.com/repos/owner/repo/releases/1/assets{?name,label}'})});
  await assert.rejects(client.binaryUpload({release_id:1,local_path:'asset.bin'}),/附件内容不完整/);
});
test('asset redirect download omits authorization and verifies file size',async t=>{
  fixture(t);
  const events=[];
  globalThis.Tools.Files={exists:async()=>({exists:events.length>0,isDirectory:false,size:3}),download:async(...args)=>{events.push(args);return {successful:true};}};
  globalThis.Tools.Net.http=async p=> p.responseType==='arraybuffer'?{statusCode:302,headers:{location:'https://release-assets.githubusercontent.com/a?signature=test'},content:''}:{statusCode:200,headers:{},content:JSON.stringify({size:3})};
  assert.deepEqual(await client.downloadAsset({asset_id:12345678901,destination:'new.bin'}),{destination:'new.bin',size:3});
  assert.deepEqual(events,[['https://release-assets.githubusercontent.com/a?signature=test','new.bin']]);
});
test('main registers native UI and serializes settings with running IPC requests',async t=>{
  fixture(t);
  const channels={},registered=[];
  globalThis.ToolPkg={ipc:{on:(channel,handler)=>{channels[channel]=handler;}},registerToolboxUiModule:x=>registered.push(['toolbox',x]),registerUiRoute:x=>registered.push(['route',x]),registerNavigationEntry:x=>registered.push(['nav',x])};
  delete require.cache[require.resolve('../dist/main.js')];
  const main=require('../dist/main.js');
  assert.equal(main.registerToolPkg(),true);
  assert.equal(registered.length,3);
  assert.equal(typeof registered[0][1].screen,'function');
  // Toolbox and route ids must differ; the host rejects a shared id as a duplicate route.
  assert.notEqual(registered[0][1].id, registered[1][1].id);
  assert.equal(registered[2][1].route, 'toolpkg:com.operit.github_workbench:ui:' + registered[1][1].id);
  const order=[];
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  globalThis.Tools.Net.http=async()=>{order.push('request');await gate;order.push('response');return {statusCode:200,headers:{},content:'{}'};};
  const reading=channels['github.invoke']({tool:'repository',params:{repo:'owner/repo'}});
  const saving=channels['github.settings']({op:'save',default_branch:'develop'}).then(()=>order.push('saved'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(order,['request']);
  release();await reading;await saving;
  // Saving now also resolves the signed-in account, so the settings call issues its
  // own /user request after the write finishes.
  assert.deepEqual(order,['request','response','request','response','saved']);
  await assert.rejects(channels['github.invoke']({tool:'unknown',params:{}}),/未知工作台工具/);
});
test('generated wrappers expose declared tools and forward IPC without loading host business modules',async t=>{
  fixture(t);
  const fs=require('node:fs');
  const path=require('node:path');
  const manifest=require('../manifest.json');
  globalThis.ToolPkg={ipc:{call:async(channel,payload)=>({channel,...payload})}};
  let total=0;
  for(const member of manifest.subpackages) {
    const file=path.resolve(__dirname,'..',member.entry),source=fs.readFileSync(file,'utf8');
    const match=/\/\* METADATA\s*([\s\S]*?)\*\//.exec(source);
    assert.ok(match,'metadata survives TypeScript compilation');
    const metadata=JSON.parse(match[1]);
    assert.equal(metadata.api_version,'2.0.0');
    const wrapper=require(file);
    for(const spec of metadata.tools) {
      assert.equal(typeof wrapper[spec.name],'function');
      assert.deepEqual(await wrapper[spec.name]({repo:'owner/repo'}),{channel:'github.invoke',tool:spec.name,params:{repo:'owner/repo'}});
      total++;
    }
  }
  assert.equal(total,42);
});