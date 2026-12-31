const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async ({ win, captureDir }) => {
  const recordShortSteps = process.argv.includes('--record-short-steps');
  const recordGait = recordShortSteps || process.argv.includes('--record-walk-grab-v17');
  const record = recordGait || process.argv.includes('--record-animation-polish');
  const result = await win.webContents.executeJavaScript(`(async () => {
    const { SpritePlayer } = await import('./sprites.mjs');
    const { WHOLE_LEG_STEP_DISTANCE } = await import('./generated-leg-rig-v9.mjs');
    const { drawWaveArm, waveAt } = await import('./gesture-rig.mjs');
    const { grabAmountAt } = await import('./motion.mjs');
    const canvas = document.createElement('canvas'); canvas.style.width='192px'; document.body.appendChild(canvas);
    const player = new SpritePlayer(canvas); await player.load();
    const ctx=canvas.getContext('2d'), travel={movementStyle:'legs',phase:0,strength:0,offsetX:0,offsetY:0};
    const image=()=>ctx.getImageData(0,0,canvas.width,canvas.height).data;
    const difference=(a,b)=>a.reduce((n,v,i)=>n+(v!==b[i]),0);
    player.draw('idle',0,0,1,false,travel); const idle=image();
    player.draw('walk',0,0,1,false,travel); const start=image();
    // Compare each interrupted frame against the same pose with no prior canvas content.
    const samples = [['wave',0],['wave',.08],['sit',.38],['sit',.43],['sleep',.74],
      ['sleep',.82],['turn',.54],['turn',.58],['stretch',.45],['stretch',.49],
      ['gong',.15],['sleep',.5,true],['walk',.1,false,-1],['walk',.12,false,1]];
    const singlePose = [];
    const isolated = new SpritePlayer(document.createElement('canvas'));
    Object.assign(isolated, {curtain:player.curtain, sheets:player.sheets, displayScale:player.displayScale, generatedLegRigV9:player.generatedLegRigV9});
    // Use the same canvas readback path as the live player before comparing samples.
    isolated.draw('idle',0,0,1,false,travel);
    isolated.ctx.getImageData(0,0,canvas.width,canvas.height);
    for (const [state,elapsed,still=false,dir=1] of samples) {
      const args=[state,elapsed,1,dir,still,travel];
      player.draw(...args);
      isolated.lastSample = null;
      isolated.ctx.clearRect(0,0,240,260);
      isolated.draw(...args);
      const pixels=isolated.ctx.getImageData(0,0,canvas.width,canvas.height).data;
      singlePose.push({state,changed:difference(image(),pixels),face:ctx.getImageData(canvas.width/2,canvas.height*.52,1,1).data[3]});
    }
    const pose=(state,elapsed,clock=1)=>{
      player.draw(state,elapsed,clock,-1,false,travel);return image();
    };
    const idleFace=pose('idle',0),halfBlink=pose('blink',.13),afterBlink=pose('blink',.32);
    const ratio=canvas.width/240;
    // Canvas edge coverage can differ by a few alpha levels across drawing passes.
    const pixelChanged=(a,b,i)=>Math.abs(a[i+3]-b[i+3])>8||
      [0,1,2].some(c=>Math.abs(a[i+c]*a[i+3]-b[i+c]*b[i+3])>3*255);
    const changesOutside=(a,b,area)=>{
      let changed=0;
      for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){
        if(area(x/ratio,y/ratio))continue;
        const i=(y*canvas.width+x)*4;
        if(pixelChanged(a,b,i))changed++;
      }
      return changed;
    };
    const eyelids=(x,y)=>y>=122&&y<=144&&((x>=105&&x<=125)||(x>=142&&x<=160));
    const blinkChanges=difference(idleFace,halfBlink);
    const blinkOutside=changesOutside(idleFace,halfBlink,eyelids)/(ratio*ratio);
    const blinkHeadOutside=changesOutside(idleFace,halfBlink,(x,y)=>y>=200||eyelids(x,y));
    const blinkReturn=changesOutside(idleFace,afterBlink,()=>false);
    const blinkOutsideExamples=[];
    if(blinkOutside)for(let i=0;i<idleFace.length&&blinkOutsideExamples.length<8;i+=4){
      const x=(i/4%canvas.width)/ratio,y=Math.floor(i/4/canvas.width)/ratio;
      if(!eyelids(x,y)&&pixelChanged(idleFace,halfBlink,i))blinkOutsideExamples.push({x,y,a:[...idleFace.slice(i,i+4)],b:[...halfBlink.slice(i,i+4)]});
    }
    const armLeft=pose('wave',.55), armRight=pose('wave',.39);
    const waveMotion={changes:difference(armLeft,armRight),head:changesOutside(armLeft,armRight,(_x,y)=>y>=151)};
    // Check the isolated arm. Opaque hair behind a detached hand would hide a gap
    // in a whole-sprite alpha test. Trace the actual shoulder, elbow and palm.
    const layer=document.createElement('canvas');
    layer.width=160; layer.height=144;
    const ink=layer.getContext('2d',{willReadFrequently:true});
    ink.setTransform(2,0,0,2,0,208);
    waveMotion.breaks=[];
    waveMotion.sizeChanges=[];
    waveMotion.strandChanges=[];
    const strand = () => ctx.getImageData(Math.ceil(91*ratio),Math.ceil(177*ratio),
      Math.floor(3*ratio),Math.floor(24*ratio)).data;
    player.draw('idle',0,0,-1,false,travel);
    const standingStrand = strand();
    for(let frame=1;frame<96;frame++){
      const time=frame/60;
      ink.clearRect(0,-104,80,72);
      const pose=waveAt(time);
      drawWaveArm(ink,pose);
      const a=ink.getImageData(0,0,160,144).data;
      const {x,y,handX,handY,open,angle}=pose;
      // Test the exposed semicircle of the palm. At the inward turn the
      // upper arm is right behind its base, so a full cross-section includes both.
      const alphaAt = (r,theta) => {
        const col = Math.floor(2*(handX+r*Math.sin(theta)));
        const row = Math.floor(208+2*(handY-r*Math.cos(theta)));
        return a[(row*160+col)*4+3];
      };
      const rays = [angle-Math.PI/4, angle, angle+Math.PI/4];
      if (rays.some(theta=>alphaAt(6.25,theta)<210 || (open===1 && alphaAt(8.1,theta)>32)))
        waveMotion.sizeChanges.push(frame);
      function joined(x1,y1,x2,y2){
        for(let i=0;i<=64;i++){
          const col=Math.round(2*(x1+(x2-x1)*i/64));
          const row=Math.round(208+2*(y1+(y2-y1)*i/64));
          if(a[(row*160+col)*4+3]<210)return false;
        }
        return true;
      }
      if(!joined(16,-72,x,y)||!joined(x,y,handX,handY))waveMotion.breaks.push(frame);
      // Check the composite too. A full-arm fade can pass both endpoint tests
      // while the beads and the parked hand show through the moving arm.
      player.draw('wave',time,time,-1,false,travel);
      if(difference(strand(),standingStrand))waveMotion.strandChanges.push(frame);
    }
    waveMotion.start=difference(pose('idle',0,0),pose('wave',0,0));
    waveMotion.end=difference(pose('idle',0,1.6),pose('wave',1.6,1.6));
    // By the last three frames only the original gap between the locks remains.
    waveMotion.tuck=changesOutside(pose('idle',0,1.55),pose('wave',1.55,1.55),
      (x,y)=>x>=80||x<54||y<160||y>208);
    // A vertical clipping edge used to cross the painted wrist even when the
    // palm was already hidden. Test both facings and both ends of the gesture.
    waveMotion.wristEdges=[];
    for (const direction of [-1,1]) {
      for (const time of [.016, .04, .05, 1.55, 1.56, 1.584]) {
        player.draw('idle',0,time,direction,false,travel);
        const resting=image();
        player.draw('wave',time,time,direction,false,travel);
        const changed=changesOutside(resting,image(),(x,y)=>{
          const dx=(x-120)*direction;
          return dx<20 || dx>55 || y<161 || y>210 ||
            (time>=.025 && time<=1.575 && dx>=29 && dx<=37 && y>=185 && y<=193);
        });
        if (changed) waveMotion.wristEdges.push({direction,time,changed});
      }
    }
    const movingCloth=flow=>{
      player.draw('walk',0,0,1,false,{...travel,flow});return image();
    };
    const drapeA=movingCloth(.8),drapeB=movingCloth(-.8);
    const drape={changes:difference(drapeA,drapeB),face:changesOutside(drapeA,drapeB,(_x,y)=>y>=170)};
    const staffStill=pose('skullStaff',0,0), staffMoving=pose('skullStaff',.34,0);
    const staff={changes:difference(staffStill,staffMoving),headChanges:changesOutside(staffStill,staffMoving,(_x,y)=>y>=141)};
    const gongSources=[], originalDrawPose=player.drawPose;
    player.drawPose=function(sprite,...args) { gongSources.push(sprite); return originalDrawPose.call(this,sprite,...args); };
    for(let index=0;index<4;index++)pose('gong',index/6+.02,0);
    player.drawPose=originalDrawPose;
    const gaitFrame=(phase,strength=1,headingX=1)=>{
      player.draw('walk',0,0,1,false,{...travel,phase,strength,headingX});return image();
    };
    // Compare full walking strength with idle at the same clock and with both legs grounded.
    const planted=gaitFrame(0,1,0);
    const verticalBounds=pixels=>{
      let top=canvas.height,bottom=0;
      for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++) {
        if(pixels[(y*canvas.width+x)*4+3]<128)continue;
        top=Math.min(top,y);bottom=Math.max(bottom,y);break;
      }
      return {height:(bottom-top)/ratio,bottom:bottom/ratio};
    };
    const idleBounds=verticalBounds(idle), walkBounds=verticalBounds(planted);
    const walkSizing={
      heightRatio:walkBounds.height/idleBounds.height,
      groundShift:walkBounds.bottom-idleBounds.bottom,
      upperChanges:changesOutside(idle,planted,(_x,y)=>y>=211)
    };
    const legCenter=(pixels,side)=>{
      let xSum=0,ySum=0,bottom=0,count=0;
      // The garment has a bright ornament at x=124–125, outside the right leg.
      const left=side===0?94:126,right=side===0?119:145;
      for(let y=Math.ceil(213*ratio);y<250*ratio;y++)for(let x=Math.ceil(left*ratio);x<right*ratio;x++){
        const i=(y*canvas.width+x)*4,r=pixels[i],g=pixels[i+1],b=pixels[i+2];
        if(pixels[i+3]<220||r<196||g<150||b<125||r-g<8)continue;
        xSum+=x;ySum+=y;bottom=Math.max(bottom,y);count++;
      }
      return {x:xSum/count/ratio*.8,y:ySum/count/ratio*.8,bottom:bottom/ratio*.8,count};
    };
    const gait=[Math.PI,3*Math.PI].map((phase,side)=>{
      const heading=side===0?-1:1, frame=gaitFrame(phase,1,heading);
      const toeOff=legCenter(gaitFrame(phase-.5*Math.PI,1,heading),side);
      const reach=legCenter(gaitFrame(phase+.5*Math.PI,1,heading),side);
      const swing=legCenter(frame,side), neutral=legCenter(planted,side);
      const support=legCenter(frame,1-side), plantedSupport=legCenter(planted,1-side);
      return {forward:(reach.x-toeOff.x)*heading,up:neutral.y-swing.y,
        clearAtBottom:neutral.bottom-swing.bottom,
        supportShift:Math.hypot(support.x-plantedSupport.x,support.y-plantedSupport.y),swingArea:swing.count/(ratio*ratio),
        upperChanges:changesOutside(planted,frame,(_x,y)=>y>=211)};
    });
    const rootSamples=[
      {left:105,right:109,top:234,bottom:237},
      {left:129,right:133,top:228,bottom:232}
    ];
    let rootMinAlpha=255;
    for(const heading of [-1,1])for(let frame=0;frame<24;frame++) {
      const pixels=gaitFrame(frame*Math.PI/6,1,heading);
      for(const {left,right,top,bottom} of rootSamples) {
        for(let y=Math.ceil(top*ratio);y<bottom*ratio;y++)for(let x=Math.ceil(left*ratio);x<right*ratio;x++) {
          rootMinAlpha=Math.min(rootMinAlpha,pixels[(y*canvas.width+x)*4+3]);
        }
      }
    }
    const eyeCenterX=()=>{
      const pixels=image();
      let sum=0,count=0;
      for(let y=Math.ceil(125*ratio);y<143*ratio;y++)for(let x=Math.ceil(80*ratio);x<160*ratio;x++) {
        const i=(y*canvas.width+x)*4,r=pixels[i],g=pixels[i+1];
        if(pixels[i+3]<240||r<112||r>189||r<2*g)continue;
        sum+=x/ratio; count++;
      }
      return sum/count;
    };
    gaitFrame(Math.PI);
    const facingLeft=eyeCenterX();
    player.draw('walk',.25,.25,-1,false,{...travel,phase:Math.PI,strength:1,headingX:1});
    const facingRight=eyeCenterX();
    const stride={...travel,phase:Math.PI,strength:.75};
    player.draw('walk',0,1,-1,false,stride);
    const beforeGrab=image();
    player.draw('dragged',0,1,-1,false,{...stride,grabAmount:0});
    const grabEntryChanges=difference(beforeGrab,image());
    const pickup={start:1,from:0,held:true};
    const partialGrab=grabAmountAt(pickup,1.08);
    const partialStride={...stride,strength:.15,grabAmount:partialGrab};
    player.draw('dragged',.08,1.08,-1,false,partialStride);
    const beforeDrop=image();
    player.draw('idle',0,1.08,-1,false,partialStride);
    const dropEntryChanges=difference(beforeDrop,image());
    player.draw('idle',.24,1.32,-1,false,{...travel,grabAmount:0});
    const afterDrop=image();
    player.draw('idle',.24,1.32,-1,false,travel);
    const dropEndChanges=difference(afterDrop,image());
    const topEdge=pixels=>Array.from({length:canvas.height},(_,y)=>y)
      .find(y=>pixels[(y*canvas.width+canvas.width/2)*4+3]>127);
    const liftedBy=topEdge(afterDrop)-topEdge(beforeDrop);
    const bounds=canvas.getBoundingClientRect();
    const hit = { core: !!player.opaqueCore, inside: player.hitTest(bounds.left+96,bounds.top+104), blank:player.hitTest(bounds.left,bounds.top) };
    const out=document.createElement('canvas');out.width=960;out.height=300;const c=out.getContext('2d'),frames=[];
    if (${recordGait}) {
      let distance=0,position=0;
      for(let i=0;i<300;i++) {
        const t=i/60, elapsed=(${recordShortSteps}?i%150:i)/60;
        const walkEnd=${recordShortSteps}?2.3:3.4, walking=elapsed>=.3&&elapsed<walkEnd;
        const heading=${recordShortSteps}&&i>=168?-1:1;
        const state=walking?'walk':!${recordShortSteps}&&t>=3.55&&t<4.55?'dragged':'idle';
        const strength=walking?Math.min(1,(elapsed-.3)*5,(walkEnd-elapsed)*5):0;
        const advance=strength*30/60;
        distance+=advance;position+=heading*advance;
        player.draw(state,t,t,-heading,false,{...travel,phase:distance/WHOLE_LEG_STEP_DISTANCE*Math.PI*2,strength,headingX:heading});
        c.fillStyle='#ebe8e3';c.fillRect(0,0,out.width,out.height);c.fillStyle='#42383b';c.font='18px sans-serif';
        c.fillText('Evan · '+(${recordShortSteps}?(heading<0?'向左走':'向右走'):'桌面尺寸'),25,34);
        c.fillText('腿与衣摆局部',580,34);
        c.drawImage(canvas,55+position,60,192,208);
        c.drawImage(canvas,ratio*85,ratio*202,ratio*76,ratio*54,580,58,285,203);
        frames.push(out.toDataURL('image/png').split(',')[1]);
      }
    } else if (${record}) {
      const states=['idle','walk','blink','idle','gong','idle','skullStaff','idle'];
      for(let i=0;i<360;i++) {
        const t=i/60, slot=Math.min(states.length-1,Math.floor(t/.75)), state=states[slot], elapsed=t-slot*.75;
        player.draw(state,elapsed,2+t,-1,false,{...travel,phase:t*Math.PI*3,strength:state==='walk'?Math.min(1,elapsed*6,(.75-elapsed)*6):0});
        c.fillStyle='#ebe8e3';c.fillRect(0,0,out.width,out.height);c.fillStyle='#42383b';c.font='18px sans-serif';
        c.fillText('Evan · 原图动作过渡检查 · 60fps',24,32);c.fillText(state,24,65);
        c.drawImage(canvas,215,60,192,208);c.drawImage(canvas,590,40,240,260);
        frames.push(out.toDataURL('image/png').split(',')[1]);
      }
    }
    const registration=Object.fromEntries([...player.sheets].map(([key,s])=>[key,s.cells.map(r=>({x:r.anchorX,width:r.width,height:r.height}))]));
    canvas.remove(); return {entryChanges:difference(idle,start),singlePose,waveMotion,drape,
      blinkChanges,blinkOutside,blinkHeadOutside,blinkOutsideExamples,blinkReturn,staff,gongSources,gait,rootMinAlpha,
      facingLeft,facingRight,grabEntryChanges,dropEntryChanges,dropEndChanges,liftedBy,hit,walkSizing,registration,frames};
  })()`);
  if (record) {
    const directory=path.join(captureDir,recordShortSteps?'walk-size':recordGait?'walk-grab-v17':'animation-polish-v16');fs.mkdirSync(directory,{recursive:true});
    result.frames.forEach((frame,i)=>fs.writeFileSync(path.join(directory,String(i).padStart(4,'0')+'.png'),Buffer.from(frame,'base64')));
    console.log('Animation preview frames:',directory);
  }
  const {frames,...checks}=result; console.log('Animation continuity:',JSON.stringify(checks));
  assert.equal(result.entryChanges,0,'Walking starts from the exact visible pose');
  for (const {state,changed,face} of result.singlePose) {
    assert.equal(changed,0,state+' must not retain pixels from a prior pose');
    assert.ok(face>=250,state+' must keep the center opaque within canvas filtering tolerance');
  }
  assert.ok(result.blinkChanges>0,'Blink must move the eyelids');
  assert.equal(result.blinkHeadOutside,0,`Blink must stay inside the eye patches: ${JSON.stringify(result.blinkOutsideExamples)}`);
  // Drawing the eyelids can change rasterized coverage on a few distant silhouette edges.
  assert.ok(result.blinkOutside<=16,`Blink must leave the lower silhouette stable: ${JSON.stringify(result.blinkOutsideExamples)}`);
  assert.equal(result.blinkReturn,0,'Blink must reopen to the original eyes');
  assert.ok(result.waveMotion.changes>300,'Palm should travel between the two wave extremes');
  assert.deepEqual(result.waveMotion.sizeChanges,[],'Palm must stay small and keep its size throughout the wave');
  assert.deepEqual(result.waveMotion.breaks,[],'Hand must stay attached from shoulder to palm at 60 fps');
  assert.deepEqual(result.waveMotion.strandChanges,[],'The inner strand must stay in front of the waving arm');
  assert.equal(result.waveMotion.tuck,0,'A second palm must not linger outside the hair before idle');
  assert.deepEqual(result.waveMotion.wristEdges,[],'The resting wrist outline must stay still as the palm tucks away');
  assert.equal(result.waveMotion.start,0,'Wave should start in the original stance');
  assert.equal(result.waveMotion.end,0,'Wave should return to the original stance');
  assert.equal(result.waveMotion.head,0,'A wave must keep the original face still');
  assert.ok(result.drape.changes>100,'Hair, beads and garment must respond to inertia');
  assert.equal(result.drape.face,0,'Inertia must not change the face');
  assert.ok(result.staff.changes>0,'Staff must move');
  assert.equal(result.staff.headChanges,0,'Staff must not move the eyes, brows, or hairline');
  assert.deepEqual(result.gongSources,[0,1,2,3].map(index=>({sheet:'gong',index})),
    'Gong must use the original full poses so the gripping hand stays attached to its arm');
  for (const leg of result.gait) {
    assert.ok(leg.swingArea>15 && leg.forward>2.4 && leg.clearAtBottom>2.4,
      `Each step must be visible at desktop size: ${JSON.stringify(leg)}`);
    assert.ok(leg.supportShift<.25,'The planted leg must stay in place within the pose');
    assert.equal(leg.upperChanges,0,'The gait must leave the torso, head, and hair at their original anchors');
  }
  assert.ok(result.rootMinAlpha>=250,'Cloth must cover both upper leg openings through the stride in either direction');
  assert.ok(result.facingLeft<117&&result.facingRight>123,'The two eye positions must follow the walking direction');
  assert.deepEqual(result.walkSizing,{heightRatio:1,groundShift:0,upperChanges:0},
    'Walking must preserve the standing height, ground line and upper body');
  assert.equal(result.grabEntryChanges,0,'Pickup starts from the visible mid-stride pose');
  assert.equal(result.dropEntryChanges,0,'An early release preserves the current pose');
  assert.equal(result.dropEndChanges,0,'Touchdown returns to the original standing pose');
  assert.ok(result.liftedBy>=2,'The pickup must visibly raise the character');
  assert.deepEqual(result.hit,{core:true,inside:true,blank:false},'Opaque face shortcut must preserve transparent corners');
};
