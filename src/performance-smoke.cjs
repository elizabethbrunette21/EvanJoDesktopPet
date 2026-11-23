const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow } = require('electron');
const { performance } = require('node:perf_hooks');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function statistics(values, cadence = false) {
  const sorted = [...values].sort((a,b) => a-b);
  const p = fraction => sorted[Math.max(0,Math.ceil(sorted.length*fraction)-1)] || 0;
  const period = p(.5);
  return { samples:values.length,p50:p(.5),p95:p(.95),p99:p(.99),max:sorted.at(-1)||0,
    over25ms:values.filter(x=>x>25).length,over100ms:values.filter(x=>x>100).length,
    ...(cadence?{overOneAndHalfPeriods:period?values.filter(x=>x>period*1.5).length:0}:{}) };
}

module.exports = async function profile({win,app,action,change,settings,motion,screen,setReducedMotion,setProtectedRects,
  getMotionDiagnostics,resetMotionDiagnostics,setCursorPoint}) {
  const quick = process.argv.includes('--profile-quick');
  const durations = quick ? [2000,2000,8000] : [120000,120000,600000];
  const label = process.env.EVAN_PROFILE_LABEL || 'v16';
  const destination = process.env.EVAN_PROFILE_OUTPUT || path.resolve('output/performance-v16',`${label}-${Date.now()}`);
  fs.mkdirSync(destination,{recursive:true});
  const evaluate = code => win.webContents.executeJavaScript(code);
  let fixture, nativeTimer, scenarioTimer, nativeRecording=false;
  const nativeIgnore = win.setIgnoreMouseEvents.bind(win);
  // Benchmark windows must never intercept the user's real mouse clicks.
  win.setIgnoreMouseEvents = () => nativeIgnore(true);
  nativeIgnore(true);
  const report = { label,started:new Date().toISOString(),quick,durations,
    platform:process.platform,arch:process.arch,versions:process.versions,
    scope:'Owned fixture geometry only; no external foreground window or content is queried.',phases:[] };
  try {
    for(let i=0;i<200;i++) {
      if(await evaluate("document.querySelector('#pet').dataset.ready === 'true'"))break;
      await delay(100);
    }
    if(setReducedMotion)await setReducedMotion(false);
    setProtectedRects([]);
    change({paused:true,resting:false,roaming:false,manualWalking:false,observingMovement:false});
    win.showInactive();
    await evaluate(`(async()=>{
      const {SpritePlayer}=await import('./sprites.mjs');
      const {hitsSprite}=await import('./sprite-hit.mjs');
      const {MotionStepper}=await import('./motion-step.mjs');
      const canvas=document.querySelector('#sprite'),context=canvas.getContext('2d');
      const probe={data:null,raf:0,active:0,maximum:0};window.__evanProfileV16=probe;
      const record=(key,value)=>{if(probe.data)probe.data[key].push(value);};
      const draw=SpritePlayer.prototype.draw;
      SpritePlayer.prototype.draw=function(...args){const began=performance.now();try{return draw.apply(this,args);}finally{record('drawMs',performance.now()-began);}};
      if(SpritePlayer.prototype.hitTest){const hitTest=SpritePlayer.prototype.hitTest;
        SpritePlayer.prototype.hitTest=function(...args){const began=performance.now();try{return hitTest.apply(this,args);}finally{record('hitTestMs',performance.now()-began);}};}
      const pixels=context.getImageData.bind(context);
      context.getImageData=function(...args){const began=performance.now();try{return pixels(...args);}finally{record('hitMs',performance.now()-began);}};
      const request=MotionStepper.prototype.request;
      MotionStepper.prototype.request=function(...args){
        if(!this.__profileV16){const step=this.step;this.__profileV16=true;
          this.step=async(...values)=>{const began=performance.now();probe.active++;probe.maximum=Math.max(probe.maximum,probe.active);
            try{return await step(...values);}finally{probe.active--;record('ipcMs',performance.now()-began);}};}
        return request.apply(this,args);
      };
      probe.player=new SpritePlayer(canvas);await probe.player.load();
      probe.begin=(mode,duration)=>new Promise(resolve=>{
        probe.data={frameMs:[],drawMs:[],hitMs:[],hitTestMs:[],ipcMs:[],longFrames:[],nativeMs:[],nativeScheduleMs:[]};probe.maximum=0;
        let start,last;const clips=['idle','blink','wave','gong','skullStaff','walk'];
        const frame=time=>{
          if(start===undefined)start=time;
          if(last!==undefined){const gap=time-last;probe.data.frameMs.push(gap);if(gap>25)probe.data.longFrames.push({elapsed:time-start,gap});}
          last=time;const elapsed=(time-start)/1000;
          if(mode==='render'){
            const state=clips[Math.floor(elapsed/(duration<10000?.2:2))%clips.length];
            probe.player.draw(state,elapsed%2,elapsed,1,false,{movementStyle:'legs',phase:elapsed*3,strength:state==='walk'?1:0,offsetX:0,offsetY:0});
            const rect=canvas.getBoundingClientRect();const inside=Math.floor(elapsed)%2===0;
            const x=inside?rect.left+rect.width/2:rect.left-1,y=inside?rect.top+rect.height/2:rect.top-1,hitBegan=performance.now();
            if(probe.player.hitTest)probe.player.hitTest(x,y);
            else {hitsSprite(canvas,x,y);record('hitTestMs',performance.now()-hitBegan);}
          }
          if(time-start>=duration){const result=probe.data;result.maximumInFlight=probe.maximum;probe.data=null;probe.raf=0;resolve(result);}
          else probe.raf=requestAnimationFrame(frame);
        };probe.raf=requestAnimationFrame(frame);
      });
    })()`);
    const area = screen.getDisplayMatching(win.getBounds()).workArea;
    report.display={...area};
    const phase = async (name,mode,duration,setup,finish) => {
      if(setup)await setup();await delay(500);
      if(resetMotionDiagnostics)resetMotionDiagnostics();
      console.log('V16 phase start:',JSON.stringify({label,name,duration}));
      if(name==='native-only')nativeRecording=true;
      const began=Date.now(),raw=await evaluate(`window.__evanProfileV16.begin(${JSON.stringify(mode)},${duration})`);
      const mainDiagnostics=getMotionDiagnostics&&getMotionDiagnostics();
      if(finish)await finish(raw);
      const summary={name,startedAt:new Date(began).toISOString(),elapsedMs:Date.now()-began,maximumInFlight:raw.maximumInFlight,
        timing:Object.fromEntries(['frameMs','drawMs','hitMs','hitTestMs','ipcMs','nativeMs','nativeScheduleMs'].map(key=>[key,statistics(raw[key]||[],key==='frameMs'||key==='nativeScheduleMs')])),longFrames:raw.longFrames};
      if(mainDiagnostics)summary.mainDiagnostics=mainDiagnostics;
      fs.writeFileSync(path.join(destination,`${name}-raw.json`),JSON.stringify(raw));
      report.phases.push(summary);fs.writeFileSync(path.join(destination,'report.json'),JSON.stringify(report,null,2));
      console.log('V16 phase complete:',JSON.stringify(summary));
    };
    await phase('render-only','render',durations[0]);
    const nativeMs=[],nativeScheduleMs=[],nativePositions=[];
    await phase('native-only','native',durations[1],async()=>{
      await evaluate("window.__evanProfileV16.player.draw('idle',0,0,1,true,{movementStyle:'legs',strength:0})");
      let began=performance.now(),previous=began;
      nativeTimer=setInterval(()=>{
        const now=performance.now();if(nativeRecording)nativeScheduleMs.push(now-previous);previous=now;
        const t=(now-began)/1000,spanX=Math.max(0,Math.min(180,area.width-208)),spanY=Math.max(0,Math.min(120,area.height-256));
        const x=Math.round(area.x+(area.width-208-spanX)/2+spanX*(.5+.5*Math.sin(t*.4)));
        const y=Math.round(area.y+(area.height-256-spanY)/2+spanY*(.5+.5*Math.cos(t*.4)));
        const stamp=performance.now();win.setPosition(x,y,false);const actual=win.getPosition();
        if(nativeRecording){nativeMs.push(performance.now()-stamp);nativePositions.push({at:now-began,x,y,actual});}
      },1000/60);
    },async raw=>{nativeRecording=false;clearInterval(nativeTimer);nativeTimer=null;raw.nativeMs=nativeMs;raw.nativeScheduleMs=nativeScheduleMs;raw.nativePositions=nativePositions;});
    fixture=new BrowserWindow({show:false,width:320,height:180,frame:false,skipTaskbar:true,
      webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
    await fixture.loadURL('data:text/html,<body style="background:%23ddd">Evan owned performance fixture</body>');
    let scenario=0;const scenarioEvents=[];
    await phase('integrated','integrated',durations[2],async()=>{
      motion.reset({x:win.getPosition()[0],y:win.getPosition()[1]});
      let seed=0xe1a016;motion.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
      change({paused:false,resting:false,roaming:false,manualWalking:false,observingMovement:false});action('idle');
      const advance=()=>{
        const [x,y]=win.getPosition();
        scenarioEvents.push({at:Date.now(),scenario,position:[x,y]});
        if(scenario%4===1){fixture.setBounds({x:Math.round(x+192),y:Math.round(y+50),width:320,height:180});setProtectedRects([fixture.getBounds()]);}
        else if(scenario%4===2)setProtectedRects([area]);
        else setProtectedRects([]);
        action(['idle','wave','gong','walk','skullStaff','blink','idle'][scenario%7]);
        setCursorPoint({x:x+104,y:y+152});
        scenario++;
      };
      advance();scenarioTimer=setInterval(advance,quick?700:4000);
    },async raw=>{clearInterval(scenarioTimer);scenarioTimer=null;change({paused:true});setProtectedRects([]);raw.events=scenarioEvents;});
    report.finished=new Date().toISOString();fs.writeFileSync(path.join(destination,'report.json'),JSON.stringify(report,null,2));
    console.log('Evan performance profile passed:',destination);app.exit(0);
  } catch(error) {console.error('Evan performance profile failed:',error.stack||error);app.exit(1);}
  finally {clearInterval(nativeTimer);clearInterval(scenarioTimer);if(fixture&&!fixture.isDestroyed())fixture.destroy();}
};

module.exports.statistics=statistics;
