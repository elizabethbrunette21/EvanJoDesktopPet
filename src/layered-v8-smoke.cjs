const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async ({ win, app, captureDir }) => {
  const exported = process.argv.includes('--export-layered-v8');
  const generatedV9 = process.argv.includes('--record-generated-v9');
  const recorded = process.argv.includes('--record-layered-v8') || generatedV9;
  const result = await win.webContents.executeJavaScript(`(async () => {
    const { SpritePlayer } = await import('./sprites.mjs');
    const probe = document.createElement('canvas'); probe.style.width = '192px';
    probe.style.position = 'absolute'; probe.style.left = '-1000px'; document.body.appendChild(probe);
    const p = new SpritePlayer(probe); await p.load();
    const rig = p.layeredRigV8, base = p.sheets.get('base');
    const sourceRect = base.cells[0];
    const rebuilt = document.createElement('canvas'); rebuilt.width = rig.cover.width; rebuilt.height = rig.cover.height;
    const rebuild = rebuilt.getContext('2d', { willReadFrequently: true });
    rebuild.drawImage(rig.body, 0, 0);
    rig.foreground.forEach(part => rebuild.drawImage(part.image, part.x, part.y));
    const originalPixels = rig.cover.getContext('2d').getImageData(0,0,rebuilt.width,rebuilt.height).data;
    const rebuiltPixels = rebuild.getImageData(0,0,rebuilt.width,rebuilt.height).data;
    let reconstructionChanges = 0, reconstructionMaxDifference = 0, reconstructionAlphaChanges = 0;
    const reconstructionExamples = [];
    for (let i = 0; i < originalPixels.length; i++) if (originalPixels[i] !== rebuiltPixels[i]) {
      reconstructionChanges++; reconstructionMaxDifference = Math.max(reconstructionMaxDifference,Math.abs(originalPixels[i]-rebuiltPixels[i]));
      if (i%4===3) reconstructionAlphaChanges++;
      if (reconstructionExamples.length<5) reconstructionExamples.push({x:Math.floor(i/4)%rebuilt.width,y:Math.floor(i/4/rebuilt.width),channel:i%4,a:originalPixels[i],b:rebuiltPixels[i]});
    }
    const check = document.createElement('canvas'); check.width = 240; check.height = 260;
    const ctx = check.getContext('2d', { willReadFrequently: true });
    const render = (state, clock, style = 'legs', phase = 0) => {
      p.lastKey = null; p.lastSample = null; p.transition = null;
      p.draw(state, .15, clock, 1, false, { movementStyle: style, phase, strength: 1, offsetX: 0 });
      ctx.clearRect(0,0,240,260); ctx.drawImage(probe,0,0,240,260);
      return ctx.getImageData(0,0,240,260).data;
    };
    const differences = (a,b, protectedOnly) => {
      let count = 0;
      for (let y = 0; y < 260; y++) for (let x = 0; x < 240; x++) {
        if (protectedOnly && y >= 210) continue;
        const i = (y*240+x)*4;
        if ([0,1,2,3].some(c => a[i+c] !== b[i+c])) count++;
      }
      return count;
    };
    const stability = {};
    for (const state of ['idle','wave','tilt','listen','sleep','sign','gong','skullStaff','float']) {
      const a = render(state,0);
      stability[state] = Math.max(...[.3,.9,1.7,2.8].map(t => differences(a,render(state,t),state==='idle')));
    }
    const before = render('walk',0,'legs',0), after = render('walk',0,'legs',Math.PI);
    const legChanges = differences(before,after,false), headChanges = differences(before,after,true);
    const clothSamples = [[0,500,1248],[1,653,1195]].map(([side,x,y]) => {
      const leg = rig.legs[side];
      return {
        legAlpha: leg.image.getContext('2d').getImageData(x-sourceRect.x-leg.x,y-sourceRect.y-leg.y,1,1).data[3],
        fixedAlpha: rig.cover.getContext('2d').getImageData(x-sourceRect.x,y-sourceRect.y,1,1).data[3]
      };
    });
    const labels = {
      'body':'固定主体', 'garment-and-roots':'衣片及腿根前景',
      'left-hair-and-beads':'左发梢与串珠前景', 'right-hair-and-beads':'右发梢与串珠前景',
      'left-leg':'左完整腿', 'right-leg':'右完整腿', 'left-wing':'左翅尖', 'right-wing':'右翅尖'
    };
    const parts = rig.pieces.map(part => ({name:part.name,label:labels[part.name],x:part.x,y:part.y,
      width:part.image.width,height:part.image.height,pivotX:part.pivotX,pivotY:part.pivotY,
      png:${exported} ? part.image.toDataURL('image/png').split(',')[1] : undefined}));
    const generatedParts = ${generatedV9} ? p.generatedLegRigV9.legs.map((part,side) => ({
      name:side===0?'left-leg':'right-leg',x:part.x,y:part.y,pivotX:part.pivotX,pivotY:part.pivotY,
      width:part.image.width,height:part.image.height,sourceCrop:part.sourceCrop,
      png:part.image.toDataURL('image/png').split(',')[1]
    })) : [];
    let overview;
    if (${exported}) {
      const out = document.createElement('canvas'); out.width = 1040; out.height = 640;
      const c = out.getContext('2d'); c.fillStyle = '#edf0f1'; c.fillRect(0,0,out.width,out.height);
      c.fillStyle = '#342d32'; c.font = '21px "PingFang SC",sans-serif';
      c.fillText('Evan v8 · 原图无损切片 · 身体固定 / 腿与翅尖独立',24,34);
      rig.pieces.forEach((part,i) => {
        const x = 18+(i%4)*258, y = 58+Math.floor(i/4)*288;
        for (let row=0;row<230;row+=10) for(let col=0;col<238;col+=10) {
          c.fillStyle = (row/10+col/10)%2 ? '#e1e5e7' : '#f9fafb'; c.fillRect(x+col,y+row,10,10);
        }
        const scale = Math.min(220/part.image.width,220/part.image.height);
        c.drawImage(part.image,x+119-part.image.width*scale/2,y+115-part.image.height*scale/2,
          part.image.width*scale,part.image.height*scale);
        c.fillStyle='#342d32'; c.font='16px "PingFang SC",sans-serif'; c.fillText(labels[part.name],x+6,y+253);
        c.font='12px "PingFang SC",sans-serif'; c.fillText(part.image.width+' × '+part.image.height+' 源像素',x+6,y+273);
      });
      overview=out.toDataURL('image/png').split(',')[1];
    }
    const frames = [];
    if (${recorded}) {
      const out=document.createElement('canvas');out.width=880;out.height=480;const c=out.getContext('2d');
      for (let i=0;i<120;i++) {
        const t=i/30,distance=t*30;
        c.fillStyle='#e5eaed';c.fillRect(0,0,880,480);c.fillStyle='#d9dde0';c.fillRect(439,20,2,438);
        c.fillStyle='#3c333a';c.font='20px "PingFang SC",sans-serif';
        c.fillText('A  翅尖平移 · 身体固定',34,42);c.fillText(${JSON.stringify(generatedV9 ? 'B  新整腿素材 · 交替迈步' : 'B  整腿独立迈步 · 身体固定')},474,42);
        ['wings','legs'].forEach((style,side) => {
          render('walk',t,style,distance/20*Math.PI*2);
          c.drawImage(probe,side*440+250-distance,82,192,208);
          const ratio=probe.width/240;
          c.drawImage(probe,96*ratio,218*ratio,48*ratio,38*ratio,side*440+148,326,144,114);
        });
        c.fillStyle='#3c333a';c.font='14px "PingFang SC",sans-serif';
        c.fillText('上方为桌面显示大小；下方为腿部放大检查 · 30fps',252,465);
        frames.push(out.toDataURL('image/png').split(',')[1]);
      }
    }
    probe.remove();
    return {reconstructionChanges,reconstructionMaxDifference,reconstructionAlphaChanges,reconstructionExamples,stability,legChanges,headChanges,clothSamples,parts,generatedParts,sourceRect,overview,frames};
  })()`);
  assert.equal(result.parts.length, 8); assert.equal(new Set(result.parts.map(p => p.name)).size, 8);
  if (result.reconstructionChanges) console.log('Layer reconstruction diagnostics:',JSON.stringify({changes:result.reconstructionChanges,max:result.reconstructionMaxDifference,alphaChanges:result.reconstructionAlphaChanges,examples:result.reconstructionExamples}));
  assert.equal(result.reconstructionChanges, 0, 'Static cutouts must reconstruct every source pixel');
  for (const [state, count] of Object.entries(result.stability)) assert.equal(count, 0, `${state}: body should stay anchored`);
  assert.ok(result.legChanges > 0); assert.equal(result.headChanges, 0);
  for (const sample of result.clothSamples) {
    assert.equal(sample.legAlpha, 0, 'Clothing decoration must not be attached to a moving leg');
    assert.ok(sample.fixedAlpha > 128, 'Clothing decoration must stay in the fixed foreground');
  }
  if (exported) {
    const destination = path.resolve('assets/characters/evan/layers-v8'); fs.mkdirSync(destination,{recursive:true});
    result.parts.forEach(part => fs.writeFileSync(path.join(destination,part.name+'.png'),Buffer.from(part.png,'base64')));
    fs.writeFileSync(path.join(destination,'manifest.json'),JSON.stringify({source:'../idle-v2.png',sourceRect:result.sourceRect,
      note:'Source pixels with existing extra-foot masks; clothing decorations fixed separately from whole legs.',
      parts:result.parts.map(({png,...part})=>part)},null,2)+'\n');
    fs.writeFileSync(path.join(captureDir,'layers-overview-v8.png'),Buffer.from(result.overview,'base64'));
    console.log('Layered v8 exported:',destination);
  }
  if (recorded) {
    const dir=path.join(app.getPath('temp'),'evan-' + (generatedV9 ? 'generated-v9' : 'layered-v8') + '-preview');fs.mkdirSync(dir,{recursive:true});
    result.frames.forEach((frame,i)=>fs.writeFileSync(path.join(dir,String(i).padStart(4,'0')+'.png'),Buffer.from(frame,'base64')));
    console.log('Layered v8 preview:',dir);
  }
  if (generatedV9) {
    const destination=path.resolve('assets/characters/evan/legs-v9');
    result.generatedParts.forEach(part=>fs.writeFileSync(path.join(destination,part.name+'.png'),Buffer.from(part.png,'base64')));
    fs.writeFileSync(path.join(destination,'manifest.json'),JSON.stringify({
      source:'whole-legs-generated.png',generator:'built-in imagegen',prompt:'prompt.txt',
      note:'Complete generated whole legs; original body, clothing, hair and wings remain fixed.',
      sourceRect:result.sourceRect,parts:result.generatedParts.map(({png,...part})=>part)
    },null,2)+'\n');
  }
  console.log('Layered v8 stability:',JSON.stringify({pieces:result.parts.length,stability:result.stability,
    reconstructionChanges:result.reconstructionChanges,legChanges:result.legChanges,headChanges:result.headChanges,clothSamples:result.clothSamples}));
};
