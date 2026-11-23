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
    const { grabAmountAt } = await import('./motion.mjs');
    const canvas = document.createElement('canvas'); canvas.style.width='192px'; document.body.appendChild(canvas);
    const player = new SpritePlayer(canvas); await player.load();
    const ctx=canvas.getContext('2d'), travel={movementStyle:'legs',phase:0,strength:0,offsetX:0,offsetY:0};
    const image=()=>ctx.getImageData(0,0,canvas.width,canvas.height).data;
    const difference=(a,b)=>a.reduce((n,v,i)=>n+(v!==b[i]),0);
    player.draw('idle',0,0,1,false,travel); const idle=image();
    player.draw('walk',0,0,1,false,travel); const start=image();
    player.draw('walk',.3,.31,1,false,travel); const settled=image();
    // Ignore the gently moving wing tips; the face and all whole legs stay registered.
    const faceAlpha = () => ctx.getImageData(canvas.width/2,canvas.height*.52,1,1).data[3];
    player.draw('wave',0,.32,1,false,travel); const waveStart=image();
    player.draw('wave',.09,.41,1,false,travel); const midpointAlpha=faceAlpha();
    const interrupted=image(); player.draw('sleep',0,.42,1,false,travel); const nextStart=image();
    player.draw('sleep',.5,.92,1,true,travel); const reducedTransition=player.transition;
    const pose=(state,elapsed,clock=1)=>{
      player.lastSample=null;player.lastKey=null;player.transition=null;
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
    const staffStill=pose('skullStaff',0,0), staffMoving=pose('skullStaff',.34,0);
    const staff={changes:difference(staffStill,staffMoving),headChanges:changesOutside(staffStill,staffMoving,(_x,y)=>y>=141)};
    const gongSources=[], originalDrawPose=player.drawPose;
    player.drawPose=function(sprite,...args) { gongSources.push(sprite); return originalDrawPose.call(this,sprite,...args); };
    for(let index=0;index<4;index++)pose('gong',index/6+.02,0);
    player.drawPose=originalDrawPose;
    const gaitFrame=(phase,strength=1,headingX=1)=>{
      player.lastSample=null;player.lastKey=null;player.transition=null;
      player.draw('walk',0,0,1,false,{...travel,phase,strength,headingX});return image();
    };
    // Match the moving character's size using an in-place stance with both legs grounded.
    const fullSize=gaitFrame(0,0);
    const planted=gaitFrame(0,1,0);
    const verticalBounds=pixels=>{
      let top=canvas.height,bottom=0;
      for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++) {
        if(pixels[(y*canvas.width+x)*4+3]<128)continue;
        top=Math.min(top,y);bottom=Math.max(bottom,y);break;
      }
      return {height:(bottom-top)/ratio,bottom:bottom/ratio};
    };
    const fullBounds=verticalBounds(fullSize), walkBounds=verticalBounds(planted);
    const walkSizing={heightRatio:walkBounds.height/fullBounds.height,groundShift:walkBounds.bottom-fullBounds.bottom};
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
    const facingRight=eyeCenterX(), turnTransition=player.transition;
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
      player.lastSample=null;player.lastKey=null;player.transition=null;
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
    canvas.remove(); return {entryChanges:difference(idle,start),waveEntryChanges:difference(settled,waveStart),
      interruptionChanges:difference(interrupted,nextStart),midpointAlpha,reducedTransition,
      blinkChanges,blinkOutside,blinkHeadOutside,blinkOutsideExamples,blinkReturn,staff,gongSources,gait,rootMinAlpha,
      facingLeft,facingRight,turnTransition,grabEntryChanges,dropEntryChanges,dropEndChanges,liftedBy,hit,walkSizing,registration,frames};
  })()`);
  if (record) {
    const directory=path.join(captureDir,recordShortSteps?'walk-size':recordGait?'walk-grab-v17':'animation-polish-v16');fs.mkdirSync(directory,{recursive:true});
    result.frames.forEach((frame,i)=>fs.writeFileSync(path.join(directory,String(i).padStart(4,'0')+'.png'),Buffer.from(frame,'base64')));
    console.log('Animation preview frames:',directory);
  }
  const {frames,...checks}=result; console.log('Animation continuity:',JSON.stringify(checks));
  assert.equal(result.entryChanges,0,'Walking starts from the exact visible pose');
  assert.equal(result.waveEntryChanges,0,'State transitions start from the current composite');
  assert.equal(result.interruptionChanges,0,'An interrupted fade must not jump to its previous target');
  assert.ok(result.midpointAlpha>=254,'The common face must stay opaque within 8-bit blend rounding');
  assert.equal(result.reducedTransition,null,'Reduced motion must not retain a fade');
  assert.ok(result.blinkChanges>0,'Blink must move the eyelids');
  assert.equal(result.blinkHeadOutside,0,`Blink must stay inside the eye patches: ${JSON.stringify(result.blinkOutsideExamples)}`);
  // Drawing the eyelids can change rasterized coverage on a few distant silhouette edges.
  assert.ok(result.blinkOutside<=16,`Blink must leave the lower silhouette stable: ${JSON.stringify(result.blinkOutsideExamples)}`);
  assert.equal(result.blinkReturn,0,'Blink must reopen to the original eyes');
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
  assert.equal(result.turnTransition,null,'A walking reversal must not blend both faces together');
  assert.ok(Math.abs(result.walkSizing.heightRatio-.94)<.01 && Math.abs(result.walkSizing.groundShift)<=1,
    `Walking must reduce the visible height around the ground line: ${JSON.stringify(result.walkSizing)}`);
  assert.equal(result.grabEntryChanges,0,'Pickup starts from the visible mid-stride pose');
  assert.equal(result.dropEntryChanges,0,'An early release preserves the current pose');
  assert.equal(result.dropEndChanges,0,'Touchdown returns to the original standing pose');
  assert.ok(result.liftedBy>=2,'The pickup must visibly raise the character');
  assert.deepEqual(result.hit,{core:true,inside:true,blank:false},'Opaque face shortcut must preserve transparent corners');
};
