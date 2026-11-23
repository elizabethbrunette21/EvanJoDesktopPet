const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const asar=require('@electron/asar');

async function main(){
  const root=path.resolve(__dirname,'..'),baseline=process.argv.includes('--baseline-v15'),quick=process.argv.includes('--quick');
  const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'evan-profile-v16-'));
  const application=path.join(temporary,'app');fs.mkdirSync(application);
  let archiveSha256;
  if(baseline){
    const archive=path.join(root,'dist/animation-polish-v15/mac-arm64/Evan动画打磨.app/Contents/Resources/app.asar');
    archiveSha256=createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
    asar.extractAll(archive,application);
  } else {
    for(const file of ['src','assets','package.json'])fs.cpSync(path.join(root,file),path.join(application,file),{recursive:true});
  }
  const entry=path.join(application,'src/main.cjs');
  let code=fs.readFileSync(entry,'utf8');
  if(!code.includes('performance-smoke.cjs')){
    if(!code.includes("require('./smoke.cjs')"))throw Error('Expected isolated smoke entry point');
    code=code.replace("require('./smoke.cjs')","require('./performance-smoke.cjs')");
  }
  fs.writeFileSync(entry,code);
  fs.copyFileSync(path.join(root,'src/performance-smoke.cjs'),path.join(application,'src/performance-smoke.cjs'));
  const label=baseline?'v15-baseline':'v16';
  const executable=fs.readFileSync(path.join(root,'node_modules/electron/path.txt'),'utf8').trim();
  const runtime=path.join(root,'node_modules/electron/dist',executable);
  if(!fs.existsSync(runtime))throw Error('Existing Electron runtime is missing; install project dependencies before profiling.');
  const output=path.join(root,'output/performance-v16',`${label}-${quick?'quick-':''}${Date.now()}`);fs.mkdirSync(output,{recursive:true});
  fs.writeFileSync(path.join(output,'invocation.json'),JSON.stringify({label,quick,temporary,source:baseline?'v15 app.asar':'workspace snapshot',archiveSha256,runtime,started:new Date().toISOString()},null,2));
  console.log(JSON.stringify({label,output,temporary}));
  const args=[application,'--smoke-test','--profile-v16',...(quick?['--profile-quick']:[])];
  const child=spawn(runtime,args,{stdio:['ignore','pipe','pipe'],env:{...process.env,EVAN_PROFILE_LABEL:label,EVAN_PROFILE_OUTPUT:output}});
  const log=fs.createWriteStream(path.join(output,'run.log'));let passed=false,markerBuffer='';
  child.stdout.on('data',data=>{process.stdout.write(data);log.write(data);markerBuffer=(markerBuffer+data.toString()).slice(-512);if(markerBuffer.includes('Evan performance profile passed:'))passed=true;});
  child.stderr.on('data',data=>{process.stderr.write(data);log.write(data);});
  const timer=setTimeout(()=>{child.kill();process.exitCode=1;},quick?90000:18*60*1000);
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>child.kill());
  child.on('error',error=>{console.error(error.message);process.exitCode=1;});
  child.on('close',code=>{clearTimeout(timer);log.end();if(code!==0||!passed)process.exitCode=1;console.log(JSON.stringify({label,exit:code,passed,output}));});
}
if(require.main===module)main().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
