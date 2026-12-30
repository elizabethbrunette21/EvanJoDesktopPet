const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SIZE } = require('./position.cjs');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
module.exports = async ({ win, app, openSettings, preferencesFile, action, change, settings, hidePet, showPet, motion, screen, setReducedMotion, movePetWindow, getPassthrough, setCursorPoint,
  setProtectedRects, getAutoHidden, getYielding }) => {
  const evaluate = code => win.webContents.executeJavaScript(code);
  const snapshot = () => evaluate('window.petDiagnostics.snapshot()');
  const media = async reduce => {
    await setReducedMotion(reduce);
    for (let i = 0; i < 20 && (await snapshot()).reduced !== reduce; i++) await delay(50);
    assert.equal((await snapshot()).reduced, reduce, 'Reduced motion media must update ' +
      await evaluate("JSON.stringify([matchMedia('(prefers-reduced-motion: reduce)').matches,document.visibilityState,window.petDiagnostics.snapshot()])"));
  };
  // Menu commands arrive over IPC, independently of debugger and script commands.
  const waitForAction = async name => {
    action(name);
    for (let i = 0; i < 40 && (await snapshot()).state !== name; i++) await delay(25);
    assert.equal((await snapshot()).state, name);
  };
  const waitForFrames = async (frames, reason) => {
    for (let i = 0; i < 20 && (await snapshot()).frames <= frames; i++) await delay(100);
    assert.ok((await snapshot()).frames > frames, `${reason}: ${JSON.stringify(await snapshot())}`);
  };
  const showForCheck = async () => {
    showPet();
    // macOS showInactive can remain occluded by a running preview in another Space.
    if (process.platform === 'darwin') app.show();
    win.show();
    for (let i = 0; i < 20 && (!win.isVisible() || !(await snapshot()).visible); i++) await delay(100);
    assert.ok(win.isVisible() && (await snapshot()).visible, 'Smoke window must be visible');
  };
  try {
    for (let i = 0; i < 150; i++) {
      const ready = await evaluate("document.querySelector('#pet').dataset.ready === 'true'");
      if (ready) break;
      const error = await evaluate("document.querySelector('#pet').dataset.error");
      if (error) throw new Error(error);
      await delay(100);
    }
    const deviceScale = await evaluate('window.devicePixelRatio');
    const forcedScale = process.argv.find(arg => arg.startsWith('--force-device-scale-factor='));
    if (forcedScale) {
      const requested = Number(forcedScale.split('=')[1]);
      assert.ok(Math.abs(deviceScale - requested) < 1e-6, `Requested scale ${requested}, got ${deviceScale}`);
    }
    console.log('Smoke environment:', JSON.stringify({ platform: process.platform, deviceScale, initial: await snapshot(),
      visible: win.isVisible(), minimized: win.isMinimized(),
      visibility: await evaluate('document.visibilityState') }));
    await showForCheck();
    if (process.platform === 'darwin') {
      // Cocoa can emit hide for occlusion even though the user did not hide the app.
      win.emit('hide'); await delay(100);
      assert.equal((await snapshot()).visible, true, 'Occlusion must not become an explicit pet hide');
    }
    // CI desktops can disable animation at OS level. Exercise both preferences explicitly.
    await media(false);
    const first = await snapshot(); assert.equal(first.sheets, 6);
    assert.equal(settings.roaming,false,'Default companion mode must stay in place');
    assert.equal(win.getOpacity(),1,'Quiet companion must remain visible when there is no protected window');
    action('idle');const quietPosition=win.getPosition();await delay(1600);
    const idleFrames = (await snapshot()).frames - first.frames;
    assert.ok(idleFrames > 0 && idleFrames < 45, 'Only the wing tips should need occasional redraws during quiet idle');
    assert.deepEqual(win.getPosition(),quietPosition,'Default idle must not start walking after a short pause');
    assert.equal((await snapshot()).renderState,'idle');
    await evaluate("document.querySelector('#pet').click()");
    for(let i=0;i<60&&(await snapshot()).state!=='idle';i++)await delay(100);
    assert.equal((await snapshot()).state,'idle','A click response must return to quiet idle');
    await delay(400);assert.deepEqual(win.getPosition(),quietPosition);
    assert.notEqual((await snapshot()).renderState,'walk','Stationary companion must not keep stepping in place');
    const frameSize=async () => ({
      bounds:win.getBounds(), content:win.getContentBounds(),
      css:await evaluate("(() => {const c=document.querySelector('#sprite');return [innerWidth,innerHeight,c.clientWidth,c.clientHeight]})()")
    });
    const checkSize = async (stage, {width,height}) => {
      const {bounds, content, css} = await frameSize();
      console.log(stage, JSON.stringify({bounds, content, css}));
      // The Windows frame encloses both fractional edges. Only its outer
      // rectangle may round up by one DIP. The content and sprite must be exact.
      const roundOut = process.platform === 'win32' && !Number.isInteger(deviceScale) ? 1 : 0;
      assert.ok(bounds.width >= width && bounds.width <= width + roundOut &&
        bounds.height >= height && bounds.height <= height + roundOut, 'Unexpected frame growth');
      assert.deepEqual([content.width,content.height],[width,height],'Native content size changed');
      assert.deepEqual(css,[width,height,width-16,height-48],'Viewport or sprite size changed');
    };
    await checkSize('Initial pet size:', SIZE);
    assert.deepEqual(await evaluate(`(() => {
      const rect = document.querySelector('#pet').getBoundingClientRect();
      return [rect.width, rect.height];
    })()`), [192, 208]);
    assert.deepEqual(await evaluate(`(() => {
      const pet = document.querySelector('#pet');
      pet.focus({ focusVisible: true });
      return [document.activeElement === pet, getComputedStyle(pet).outlineStyle];
    })()`), [true, 'none'], 'Focusing the pet must not draw a frame around it');
    assert.deepEqual(first.cells, { base: 1, walk: 8, expressions: 8, activities: 12, gong: 4, skullStaff: 4 });
    const pointerAt = async opaque => {
      const point = await evaluate(`(() => {
      const c=document.querySelector('#sprite'),r=c.getBoundingClientRect();
      let x=r.left+.2,y=r.top+.2;
      if (${opaque}) {
        x=Math.round(r.left+r.width/2);y=Math.round(r.top+r.height/2);
        const px=Math.floor((x-r.left)*c.width/r.width),py=Math.floor((y-r.top)*c.height/r.height);
        if(c.getContext('2d').getImageData(px,py,1,1).data[3]<128)throw new Error('Expected solid torso pixel');
      }
      return {x,y};
      })()`);
      const bounds=win.getContentBounds();
      setCursorPoint({x:bounds.x+point.x,y:bounds.y+point.y});
    };
    change({paused:true}); await pointerAt(false); await delay(60);
    assert.equal(getPassthrough(),true,'Transparent canvas space must let native mouse input pass');
    await pointerAt(true); await delay(60);
    assert.equal(getPassthrough(),false,'Opaque character pixels must remain interactive');
    change({paused:false});
    const shape = await evaluate(`(async () => {
      const { SpritePlayer } = await import('./sprites.mjs');
      const probe = document.createElement('canvas'); probe.style.width = '192px';
      probe.style.position = 'absolute'; probe.style.left = '-1000px'; document.body.appendChild(probe);
      const p = new SpritePlayer(probe); await p.load();
      const base = p.sheets.get('base').image.getContext('2d');
      const alpha = (x, y) => base.getImageData(x, y, 1, 1).data[3];
      const result = { legs: p.walkLayers.legs.length,
        wings: p.walkLayers.wings.length,
        extraTabs: [alpha(522, 1310), alpha(598, 1310)],
        originalLegs: [alpha(490, 1260), alpha(638, 1250)] };
      const { drawWalk } = await import('./walk-rig.mjs');
      const check = document.createElement('canvas'); check.width = 240; check.height = 260;
      const ctx = check.getContext('2d', { willReadFrequently: true });
      const s = p.sheets.get('base'), rect = s.cells[0];
      const render = clock => {
        ctx.clearRect(0, 0, 240, 260); ctx.save(); ctx.translate(120, 250);
        drawWalk(ctx, p.walkLayers, rect.width * s.scale, rect.height * s.scale, 0, 0, clock); ctx.restore();
        return ctx.getImageData(0, 0, 240, 260).data;
      };
      const a = render(0), b = render(.9); let changed = 0, protectedChanged = 0;
      for (let y = 0; y < 260; y++) for (let x = 0; x < 240; x++) {
        const i = (y * 240 + x) * 4;
        if (![0, 1, 2, 3].some(c => a[i+c] !== b[i+c])) continue;
        changed++;
        if (y < 210 || (x >= 100 && x <= 140)) protectedChanged++;
      }
      result.wingPixelsChanged = changed; result.protectedPixelsChanged = protectedChanged;
      probe.remove(); return result;
    })()`);
    assert.equal(shape.legs, 2); assert.deepEqual(shape.extraTabs, [0, 0]);
    assert.ok(shape.originalLegs.every(alpha => alpha > 128));
    assert.equal(shape.wings, 2); assert.ok(shape.wingPixelsChanged > 0);
    assert.equal(shape.protectedPixelsChanged, 0);
    const comparison = await evaluate(`(async () => {
      const { SpritePlayer } = await import('./sprites.mjs');
      const probe = document.createElement('canvas'); probe.style.width = '192px';
      probe.style.position = 'absolute'; probe.style.left = '-1000px'; document.body.appendChild(probe);
      const p = new SpritePlayer(probe); await p.load();
      const check = document.createElement('canvas'); check.width = 240; check.height = 260;
      const ctx = check.getContext('2d', { willReadFrequently: true });
      const render = (movementStyle, clock, phase) => {
        p.draw('walk', clock, clock, 1, false, { movementStyle, phase, strength: 1, offsetX: 0 });
        ctx.clearRect(0, 0, 240, 260); ctx.drawImage(probe, 0, 0, 240, 260);
        return ctx.getImageData(0, 0, 240, 260).data;
      };
      const difference = (a, b) => {
        let changed = 0, headChanged = 0, centerChanged = 0; const centerPixels = [];
        for (let y = 0; y < 260; y++) for (let x = 0; x < 240; x++) {
          const i = (y * 240 + x) * 4;
          if (![0,1,2,3].some(c => a[i+c] !== b[i+c])) continue;
          changed++; if (y < 210) headChanged++;
          // The wing's antialiased inner edge reaches x=100; protect the leg/garment interior.
          if (x >= 102 && x <= 138) { centerChanged++; if (centerPixels.length < 8) centerPixels.push([x,y]); }
        }
        return { changed, headChanged, centerChanged, centerPixels };
      };
      const a = render('wings', 0, 0), aNext = render('wings', .9, Math.PI);
      const b = render('legs', 0, 0), bNext = render('legs', 0, Math.PI);
      const result = { wings: difference(a, aNext), legs: difference(b, bNext), styles: difference(a, b) };
      probe.remove(); return result;
    })()`);
    console.log('Movement comparison pixels:', JSON.stringify(comparison));
    assert.ok(comparison.wings.changed > 0); assert.equal(comparison.wings.headChanged, 0);
    assert.equal(comparison.wings.centerChanged, 0);
    assert.ok(comparison.legs.changed > 0); assert.equal(comparison.legs.headChanged, 0);
    assert.ok(comparison.styles.changed > 0); assert.equal(comparison.styles.headChanged, 0);
    await require('./animation-smoke.cjs')({win,captureDir: path.join(app.getPath('temp'),'evan-motion-smoke')});
    await delay(300); assert.ok((await snapshot()).frames > first.frames,
      `Animation did not advance: ${JSON.stringify(await snapshot())}`);
    assert.equal(await evaluate('typeof require'), 'undefined'); assert.ok(win.isAlwaysOnTop());
    const captureDir = path.join(app.getPath('temp'), 'evan-motion-smoke'); fs.mkdirSync(captureDir, { recursive: true });
    const grab = await evaluate(`(async () => {
      const { SpritePlayer } = await import('./sprites.mjs');
      const probe = document.createElement('canvas'); probe.style.width='192px'; document.body.appendChild(probe);
      const player = new SpritePlayer(probe); await player.load();
      const clean = player.sheets.get('activities').image.getContext('2d');
      const raw = new Image(); raw.src='../assets/characters/evan/motion-v1/activities.png'; await raw.decode();
      const canvas=document.createElement('canvas'); canvas.width=raw.width; canvas.height=raw.height;
      const original=canvas.getContext('2d',{willReadFrequently:true}); original.drawImage(raw,0,0);
      const pixel=(ctx,x,y)=>[...ctx.getImageData(x,y,1,1).data];
      const filled=[[165,996],[209,1010]].map(([x,y])=>pixel(clean,x,y));
      const preserved=[[161,1020],[195,1040],[185,1005],[221,1000]].map(([x,y])=>({
        before:pixel(original,x,y),after:pixel(clean,x,y)
      }));
      const a=original.getImageData(0,724,362,362).data,b=clean.getImageData(0,724,362,362).data;
      let outsideChanges=0,alphaChanges=0;
      for(let y=0;y<362;y++)for(let x=0;x<362;x++) {
        const index=(y*362+x)*4;
        if(a[index+3]!==b[index+3])alphaChanges++;
        if(x>=155&&x<=221&&y+724>=985&&y+724<=1029)continue;
        if([0,1,2,3].some(c=>a[index+c]!==b[index+c]))outsideChanges++;
      }
      canvas.width=362;canvas.height=362;canvas.getContext('2d').drawImage(player.sheets.get('activities').image,0,724,362,362,0,0,362,362);
      const png=canvas.toDataURL('image/png').split(',')[1];probe.remove();
      return {filled,preserved,outsideChanges,alphaChanges,png};
    })()`);
    for(const [r,g,b,alpha] of grab.filled) {
      assert.ok(alpha>=250 && Math.max(r,g,b)<90,'Both grab triangles must be covered with opaque dark cloth');
    }
    for(const sample of grab.preserved) assert.deepEqual(sample.after,sample.before,'Keep original legs and patterned clothing');
    assert.equal(grab.alphaChanges,0,'Cloth repair must preserve the original silhouette and edge alpha');
    assert.equal(grab.outsideChanges,0,'Grab cleanup must preserve the rest of the original pose');
    if(process.argv.includes('--record-walk-grab-v17')) {
      const destination=path.resolve('output/walk-grab-v17');fs.mkdirSync(destination,{recursive:true});
      fs.writeFileSync(path.join(destination,'grab-cloth.png'),Buffer.from(grab.png,'base64'));
    }
    console.log('Grab cloth:',JSON.stringify({filled:grab.filled,outsideChanges:grab.outsideChanges,alphaChanges:grab.alphaChanges}));
    await require('./layered-v8-smoke.cjs')({ win, app, captureDir });
    for (const name of first.clips) {
      action(name); await delay(180); assert.equal((await snapshot()).state, name);
      fs.writeFileSync(path.join(captureDir, `${name}.png`), (await win.webContents.capturePage()).toPNG());
    }
    await waitForAction('idle');
    await evaluate("document.querySelector('#pet').click()"); await delay(100);
    assert.equal(await evaluate("document.querySelector('#bubble').hidden"), false);
    change({ paused: true }); await delay(100); const paused = await snapshot(); await delay(200);
    assert.equal((await snapshot()).frames, paused.frames);
    change({ paused: false }); await waitForFrames(paused.frames, 'Animation did not resume after pause');
    hidePet(); await delay(100); const hidden = await snapshot(); await delay(200);
    assert.equal((await snapshot()).visible, false);
    assert.equal((await snapshot()).clock, hidden.clock); await showForCheck();
    change({ resting: true });
    for(let i=0;i<80&&(await snapshot()).state!=='sleep';i++) await delay(100);
    assert.equal((await snapshot()).state,'sleep',`Rest did not advance: ${JSON.stringify(await snapshot())}`);
    change({ resting: false });
    const [startX,startY]=win.getPosition();motion.reset({x:startX,y:startY});motion.random=()=>.25;
    // Display notifications must not round off a step when the native frame didn't move.
    const smallStep=motion.step(.025,true,screen.getDisplayMatching(win.getBounds()).workArea);
    assert.ok(smallStep.speed > 0 && Math.hypot(smallStep.offsetX,smallStep.offsetY) > 0);
    screen.emit('display-metrics-changed', {}, screen.getDisplayMatching(win.getBounds()), ['workArea']);
    assert.deepEqual(motion.snapshot(),smallStep,'An unchanged display must preserve subpixel motion');
    action('walk'); const before = win.getPosition(); await delay(1000);
    const after = win.getPosition();
    if (!(await snapshot()).reduced) assert.notDeepEqual(after, before);
    change({ roaming: false }); await delay(100); const stationary = win.getPosition(); await delay(250);
    assert.deepEqual(win.getPosition(), stationary);
    change({ roaming: true }); action('idle');
    // Sample real native movement and fractional compensation while the renderer owns the frame clock.
    action('walk'); await delay(650);
    await evaluate('window.petDiagnostics.resetTiming()');
    const samples = await evaluate(`new Promise(resolve => {
      const samples = []; const sample = () => {
        const sprite = document.querySelector('#sprite');
        samples.push({...window.petDiagnostics.snapshot(),
          size:[innerWidth,innerHeight,sprite.clientWidth,sprite.clientHeight]});
        if (samples.length === 240) resolve(samples); else requestAnimationFrame(sample);
      }; requestAnimationFrame(sample);
    })`);
    assert.ok(samples.some(s=>Math.abs(s.motion.y-samples[0].motion.y)>.1),'Free roaming must move vertically too');
    assert.ok(samples.some(s => Math.abs(s.motion.offsetX) > .01));
    for (const sample of samples) assert.deepEqual(sample.size,[208,256,192,208],'A walking frame changed size');
    for (let i = 1; i < samples.length; i++) {
      const dx=samples[i].motion.x-samples[i-1].motion.x;
      if (Math.abs(dx) > .1 && samples[i].renderState === 'walk') {
        assert.equal(samples[i].renderFacing, Math.sign(dx),
          `Facing must follow horizontal movement at sample ${i}: ${JSON.stringify([samples[i-1].motion,samples[i].motion])}`);
      }
      assert.ok(Math.hypot(samples[i].motion.x-samples[i-1].motion.x,samples[i].motion.y-samples[i-1].motion.y)<=2.41);
      assert.ok(Math.abs(samples[i].motion.offsetX) <= .5);
      assert.ok(Math.abs(samples[i].motion.offsetY) <= .5);
    }
    await checkSize('Pet size after movement:', SIZE);
    const mouseInput = (type,x,y,buttons) => win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
      type,x,y,button:'left',buttons,clickCount:1
    });
    const clickPet = async () => {
      await mouseInput('mousePressed', 104, 155, 1);
      await mouseInput('mouseReleased', 104, 155, 0);
    };
    const bubbleVisible = () => evaluate("!document.querySelector('#bubble').hidden");
    const waitResponse = async phase => {
      for (let i=0; i<100 && (await snapshot()).response !== phase; i++) await delay(40);
      const result = await snapshot();
      assert.equal(result.response, phase, JSON.stringify(result));
      return result;
    };
    change({ roaming: false });
    action('walk'); await delay(780);
    const saved = await snapshot(), target = motion.route[0];
    assert.ok(saved.motion.speed > 0);
    await clickPet(); await waitResponse('greet');
    const halted = win.getPosition();
    await delay(450);
    const greeting = await snapshot();
    await clickPet(); await clickPet(); await delay(80);
    assert.deepEqual(win.getPosition(), halted);
    assert.equal((await snapshot()).state, greeting.state);
    assert.ok((await snapshot()).elapsed >= greeting.elapsed, 'Extra clicks must not restart a response');
    const resumed = await waitResponse(null);
    assert.equal(resumed.state, 'walk'); assert.ok(resumed.elapsed >= saved.elapsed);
    assert.equal(await bubbleVisible(), false);
    assert.equal(settings.manualWalking, true); assert.deepEqual(motion.route[0], target);
    await delay(350); assert.notDeepEqual(win.getPosition(), halted);
    for (let i=0; i<60 && settings.manualWalking; i++) await delay(75);
    assert.equal(settings.manualWalking,false,'A resumed walk must end by its motion clock');
    for (const name of ['gong', 'skullStaff']) {
      action(name); await delay(350);
      const start = (await snapshot()).elapsed;
      await clickPet(); await waitResponse('greet');
      assert.equal(await bubbleVisible(), true);
      const back = await waitResponse(null);
      assert.equal(back.state, name); assert.ok(back.elapsed >= start && back.elapsed < start + .55);
    }
    for (const persistent of [false, true]) {
      if (persistent) change({ resting: true });
      else action('sleep');
      for(let i=0; i<60 && (await snapshot()).state !== 'sleep'; i++) await delay(70);
      assert.equal((await snapshot()).state, 'sleep');
      await clickPet();
      assert.equal((await waitResponse('wake')).state,'sit');
      assert.equal(await bubbleVisible(),false);
      await clickPet(); await waitResponse('greet');
      assert.equal(await bubbleVisible(),true);
      const end = await waitResponse(null);
      assert.ok(['idle','sleep'].includes(end.state));
      await delay(120);
      assert.equal(settings.resting,persistent && end.state==='sleep');
      assert.equal((await snapshot()).resting,settings.resting);
      assert.equal(await bubbleVisible(),false);
    }
    change({ roaming: true, resting: false });
    action('walk');
    for(let i=0;i<20&&(await snapshot()).motion.speed<=.5;i++)await delay(30);
    assert.ok((await snapshot()).motion.speed>.5,'Pickup check must interrupt a moving pet');
    await mouseInput('mousePressed',130,180,1);
    await delay(150); const heldPosition = win.getPosition();
    assert.equal((await snapshot()).motion.speed, 0); assert.ok(Math.abs((await snapshot()).motion.offsetX) <= .5, 'Pressing must preserve fractional registration');
    await delay(150); assert.deepEqual(win.getPosition(), heldPosition);
    await mouseInput('mouseMoved',147,189,1);
    for(let i=0;i<20&&(await snapshot()).renderState!=='dragged';i++)await delay(30);
    assert.equal((await snapshot()).renderState,'dragged','A held pointer crossing the drag threshold must use the grab pose');
    for(let i=0;i<20&&(await snapshot()).grabAmount<1;i++)await delay(30);
    assert.equal((await snapshot()).grabAmount,1,'Holding the pointer must complete the pickup');
    fs.writeFileSync(path.join(captureDir,'grabbed-live.png'),(await win.webContents.capturePage()).toPNG());
    await mouseInput('mouseReleased',147,189,0);
    for(let i=0;i<20&&(await snapshot()).grabAmount>0;i++)await delay(30);
    const released = await snapshot();
    assert.equal(released.grabAmount,0,'Released pet must settle at its standing height');
    assert.equal(released.renderState,'idle');
    action('walk'); await delay(150);
    change({ paused: true }); await delay(100);
    const frozen = await evaluate("document.querySelector('#sprite').toDataURL()");
    const frozenPosition = win.getPosition(); await delay(200);
    assert.equal(await evaluate("document.querySelector('#sprite').toDataURL()"), frozen);
    assert.deepEqual(win.getPosition(), frozenPosition);
    change({ paused: false });
    const area = screen.getDisplayMatching(win.getBounds()).workArea;
    for(const sample of samples) {
      assert.ok(sample.motion.x>=area.x-.5&&sample.motion.x<=area.x+area.width-SIZE.width+.5&&
        sample.motion.y>=area.y-.5&&sample.motion.y<=area.y+area.height-SIZE.height+.5,
        'Two-dimensional roaming must stay on the current display');
    }
    movePetWindow(area.x + Math.max(0, area.width - SIZE.width) - 1, win.getPosition()[1]);
    motion.direction = 1; motion.reset({x:win.getPosition()[0],y:win.getPosition()[1]}); action('walk');
    await delay(200); change({ roaming: false, resting: true }); await delay(100);
    assert.equal((await snapshot()).motion.turning, false);
    assert.notEqual((await snapshot()).renderState, 'walk');
    change({ roaming: true, resting: false });
    movePetWindow(area.x + Math.max(0, area.width - SIZE.width) - 1, win.getPosition()[1]);
    motion.direction = 1; motion.reset({x:win.getPosition()[0],y:win.getPosition()[1]}); action('walk');
    await delay(1000); assert.equal((await snapshot()).motion.direction, -1);
    assert.ok(win.getPosition()[0] <= area.x + area.width - SIZE.width);
    if(area.width>SIZE.width*2) {
      setProtectedRects([area]); await delay(100);
      assert.equal(getAutoHidden(),true);assert.equal(win.getOpacity(),0);assert.equal(getPassthrough(),true);
      await evaluate('window.evan.setPassthrough(false)');await delay(50);
      assert.equal(getPassthrough(),true,'Protected content must stay clickable regardless of renderer hover');
      await evaluate('window.evan.dragStart()'); await delay(40);
      assert.equal(win.getOpacity(),1);assert.equal(getPassthrough(),false,'Dragging must remain interactive');
      await evaluate('window.evan.dragEnd()');await delay(40);
      assert.equal(win.getOpacity(),0,'An ordinary click must not exempt the reading window');
      assert.equal(getPassthrough(),true);
      showPet();await delay(40);
      assert.equal(win.getOpacity(),0,'Tray show must not force the pet over a full reading window');
      win.emit('blur');assert.equal(win.getOpacity(),0,'Returning to typing must never extend a forced reveal');
      await evaluate('window.evan.dragStart()');await delay(40);
      const dropped=[Math.round(area.x+(area.width-SIZE.width)/2),win.getPosition()[1]];
      movePetWindow(...dropped); await evaluate('window.evan.dragEnd()'); await delay(100);
      assert.equal(settings.roaming,true,'A manual drop must preserve the free-roaming preference');
      assert.equal(win.getOpacity(),0,'Dropping the pet must restore content protection immediately');
      setProtectedRects([area]); await delay(50);const fullScreenPosition=win.getPosition();
      const covered = await snapshot(); await delay(200);
      assert.equal((await snapshot()).frames, covered.frames, 'A fully obscured pet must stop repainting');
      assert.deepEqual(win.getPosition(),fullScreenPosition,'No free space must pause movement');
      assert.equal(win.getOpacity(),0,'A full reading window must remain unobscured');
      setProtectedRects([]);action('walk');await delay(1000);
      assert.equal(win.getOpacity(),1);assert.notDeepEqual(win.getPosition(),fullScreenPosition);
      change({roaming:false,paused:true});
      const point={x:Math.round(area.x+(area.width-SIZE.width)/2),y:Math.round(area.y+(area.height-SIZE.height)/2)};
      movePetWindow(point.x,point.y);motion.reset(point);
      const reading={x:point.x+SIZE.width-20,y:point.y+80,width:60,height:80};
      setProtectedRects([reading]);assert.equal(win.getOpacity(),0);
      assert.equal(getYielding(),false,'Pause must still prevent automatic movement');
      change({paused:false});action('idle');
      for(let i=0;i<20&&!getYielding();i++)await delay(50);
      assert.equal(win.getOpacity(),1,'A reachable exit must keep the pet visible');
      assert.equal(getYielding(),true);assert.equal(getPassthrough(),true);
      assert.equal(settings.roaming,false);assert.equal(settings.manualWalking,false);
      await evaluate('window.evan.setPassthrough(false)');await delay(50);
      assert.equal(getPassthrough(),true,'Walking out must not intercept typing or clicks');
      for(let i=0;i<20&&(await snapshot()).renderState!=='walk';i++)await delay(50);
      assert.equal((await snapshot()).renderState,'walk','Quiet idle must use the walking pose while yielding');
      for(let i=0;i<80&&getYielding();i++){
        assert.equal(win.getOpacity(),1,'No disappearing during a reachable retreat');await delay(100);
      }
      assert.equal(getYielding(),false);assert.equal(getAutoHidden(),false);
      const b=win.getBounds();
      assert.ok(b.x+b.width<=reading.x||b.x>=reading.x+reading.width||b.y+b.height<=reading.y||b.y>=reading.y+reading.height);
      const settled=win.getPosition();await delay(700);
      assert.deepEqual(win.getPosition(),settled,'After yielding the default companion must stay put');
      assert.equal((await snapshot()).motion.speed,0);assert.notEqual((await snapshot()).renderState,'walk');
      assert.equal(settings.roaming,false);assert.equal(settings.manualWalking,false);
      change({paused:true});movePetWindow(point.x,point.y);motion.reset(point);
      setProtectedRects([reading]);change({paused:false});action('idle');await delay(150);
      const [retargetX,retargetY]=win.getPosition();
      const nextReading={x:retargetX-50,y:retargetY+80,width:60,height:80};
      setProtectedRects([nextReading]);assert.equal(getYielding(),true);assert.equal(win.getOpacity(),1);
      await delay(250);assert.ok(win.getPosition()[0]>retargetX,'A second window must recompute the exit from the current position');
      setProtectedRects([]);
      const interrupted=win.getPosition();assert.equal(getYielding(),false);await delay(600);
      assert.deepEqual(win.getPosition(),interrupted,'A window moved away must cancel the old escape route');
      change({paused:true});movePetWindow(point.x,point.y);motion.reset(point);
      const lowerReading={x:point.x+70,y:point.y+SIZE.height-20,width:60,height:60};
      setProtectedRects([lowerReading]);change({paused:false});action('idle');
      for(let i=0;i<20&&!getYielding();i++)await delay(50);
      assert.equal(getYielding(),true);assert.equal(win.getOpacity(),1);
      for(let i=0;i<80&&getYielding();i++)await delay(100);
      assert.equal(getYielding(),false,'Vertical retreat must finish instead of wandering');
      const vertical=win.getPosition();assert.ok(vertical[1]<point.y-20);assert.ok(Math.abs(vertical[0]-point.x)<=2);
      await delay(600);assert.deepEqual(win.getPosition(),vertical);
      setProtectedRects([]);await media(true);
      const [reduceX,reduceY]=win.getPosition();
      const reduceReading={x:reduceX+SIZE.width-20,y:reduceY+80,width:60,height:80};
      setProtectedRects([reduceReading]);await delay(100);
      assert.equal(getYielding(),false);assert.equal(win.getOpacity(),0,'Reduced motion must not leave a static pet covering content');
      const reducedPlace=win.getPosition();await delay(200);assert.deepEqual(win.getPosition(),reducedPlace);
      await media(false);for(let i=0;i<20&&!getYielding();i++)await delay(50);
      assert.equal(getYielding(),true,'Normal animation must restore visible yielding');assert.equal(win.getOpacity(),1);
      setProtectedRects([]);
    }
    console.log('Movement timing:', JSON.stringify({ frameP95Ms: samples.at(-1).frameP95Ms, renderP95Ms: samples.at(-1).renderP95Ms, ...samples.at(-1).timing }));
    for (const style of ['wings', 'legs', 'original']) {
      const previous = await snapshot();
      change({ movementStyle: style }); action('walk'); await delay(250);
      const next = await snapshot(); assert.equal(next.movementStyle, style);
      assert.ok(next.clock >= previous.clock); assert.ok(next.motion.distance >= previous.motion.distance);
      fs.writeFileSync(path.join(captureDir, 'movement-' + style + '.png'), (await win.webContents.capturePage()).toPNG());
    }
    if (process.argv.includes('--check-continuous-movement')) {
      change({ observingMovement: true, movementStyle: 'wings' }); action('walk');
      await delay(11_200);
      assert.equal((await snapshot()).state, 'walk', 'Comparison must keep walking beyond the normal clip');
      change({ movementStyle: 'legs' }); await delay(200);
      assert.equal((await snapshot()).state, 'walk'); assert.equal((await snapshot()).movementStyle, 'legs');
      change({ observingMovement: false, movementStyle: 'original' });
    }
    if (process.argv.includes('--record-movement-comparison')) {
      const frames = await evaluate(`(async () => {
        const { SpritePlayer } = await import('./sprites.mjs');
        const probes = [0,1].map(() => {
          const canvas = document.createElement('canvas'); canvas.style.width = '192px';
          canvas.style.position = 'absolute'; canvas.style.left = '-1000px'; document.body.appendChild(canvas);
          return canvas;
        });
        const players = probes.map(canvas => new SpritePlayer(canvas)); await Promise.all(players.map(p => p.load()));
        const out = document.createElement('canvas'); out.width = 880; out.height = 370;
        const ctx = out.getContext('2d'), frames = [];
        for (let i = 0; i < 180; i++) {
          const t = i / 30, distance = t * 30;
          ctx.fillStyle = '#e5eaed'; ctx.fillRect(0, 0, 880, 370);
          ctx.fillStyle = '#dddfe3'; ctx.fillRect(439, 24, 2, 320);
          ctx.fillStyle = '#3c333a'; ctx.font = '20px "PingFang SC", sans-serif';
          ctx.fillText('A  翅膀轻摆移动 · 腿不动', 34, 46);
          ctx.fillText('B  小幅张腿走动 · 不内夹', 474, 46);
          ctx.font = '14px "PingFang SC", sans-serif';
          ctx.fillText('相同大小 / 相同移动速度 / 30fps', 298, 349);
          ['wings', 'legs'].forEach((movementStyle, side) => {
            players[side].draw('walk', t, t, -1, false, { movementStyle, phase: distance/20*Math.PI*2, strength: 1, offsetX: 0 });
            ctx.drawImage(probes[side], side*440 + 250 - distance, 100, 192, 208);
          });
          frames.push(out.toDataURL('image/png').split(',')[1]);
        }
        probes.forEach(probe => probe.remove()); return frames;
      })()`);
      const dir = path.join(app.getPath('temp'), 'evan-movement-comparison-v7'); fs.mkdirSync(dir, { recursive: true });
      frames.forEach((data, i) => fs.writeFileSync(path.join(dir, String(i).padStart(4, '0') + '.png'), Buffer.from(data, 'base64')));
      console.log('Movement comparison preview:', dir);
    }
    if (process.argv.includes('--record-wings')) {
      const frames = await evaluate(`(async () => {
        const { SpritePlayer } = await import('./sprites.mjs');
        const probe = document.createElement('canvas'); probe.style.width = '192px';
        probe.style.position = 'absolute'; probe.style.left = '-1000px'; document.body.appendChild(probe);
        const p = new SpritePlayer(probe); await p.load();
        const out = document.createElement('canvas'); out.width = 208; out.height = 256;
        const ctx = out.getContext('2d'), frames = [];
        for (let i = 0; i < 108; i++) {
          p.draw('idle', 0, i/30, 1, false, { phase: 0, strength: 0, offsetX: 0 });
          ctx.fillStyle = '#e5eaed'; ctx.fillRect(0, 0, 208, 256); ctx.drawImage(probe, 8, 48, 192, 208);
          frames.push(out.toDataURL('image/png').split(',')[1]);
        }
        probe.remove(); return frames;
      })()`);
      const dir = path.join(app.getPath('temp'), 'evan-wings-preview'); fs.mkdirSync(dir, { recursive: true });
      frames.forEach((data, i) => fs.writeFileSync(path.join(dir, String(i).padStart(4, '0') + '.png'), Buffer.from(data, 'base64')));
      console.log('Wing preview:', dir);
    }
    if (process.argv.includes('--record-roaming')) {
      const dir = path.join(app.getPath('temp'), 'evan-roaming-preview'); fs.mkdirSync(dir, { recursive: true });
      movePetWindow(area.x + Math.min(600, Math.max(0, area.width - SIZE.width - 30)), win.getPosition()[1]);
      motion.direction = -1; motion.reset({x:win.getPosition()[0],y:win.getPosition()[1]}); action('walk');
      const origin = win.getPosition()[0], began = performance.now();
      for (let i = 0; i < 240; i++) {
        await delay(Math.max(0, began + i * 1000/30 - performance.now()));
        const data = await evaluate(`(() => {
          const c = document.createElement('canvas'); c.width = 720; c.height = 340;
          const ctx = c.getContext('2d'); ctx.fillStyle = '#e5eaed'; ctx.fillRect(0, 0, 720, 340);
          const x = window.petDiagnostics.snapshot().motion.x;
          const sprite = document.querySelector('#sprite');
          ctx.drawImage(sprite, 480 + Math.round(x) - ${origin}, 320 - sprite.clientHeight, sprite.clientWidth, sprite.clientHeight);
          return c.toDataURL('image/png').split(',')[1];
        })()`);
        fs.writeFileSync(path.join(dir, `${String(i).padStart(4, '0')}.png`), Buffer.from(data, 'base64'));
      }
      console.log('Roaming preview:', dir);
    }
    if (process.argv.includes('--record-preview') || process.argv.includes('--record-props')) {
      const propsOnly = process.argv.includes('--record-props');
      const framesDir = path.join(app.getPath('temp'), propsOnly ? 'evan-props-preview' : 'evan-motion-preview'); fs.mkdirSync(framesDir, { recursive: true });
      let frame = 0;
      for (const name of propsOnly ? ['gong', 'skullStaff'] : ['idle', 'blink', 'walk', 'wave', 'sit', 'sleep', 'stretch', 'hop', 'float', 'turn', 'sign', 'tilt', 'gong', 'skullStaff']) {
        action(name);
        for (let i = 0; i < (propsOnly ? 36 : 18); i++) {
          await delay(1000 / 12);
          fs.writeFileSync(path.join(framesDir, `${String(frame++).padStart(4, '0')}.png`), (await win.webContents.capturePage()).toPNG());
        }
      }
      console.log('Preview frames:', framesDir);
    }
    await showForCheck(); await waitForAction('idle'); await media(true); await delay(150);
    const reduced = await snapshot(), reducedPosition = win.getPosition();
    const reducedPixels=await evaluate("document.querySelector('#sprite').toDataURL()");
    await delay(200);
    // Native visibility updates may redraw the same static pose without advancing animation.
    assert.equal(await evaluate("document.querySelector('#sprite').toDataURL()"),reducedPixels);
    assert.equal((await snapshot()).clock, reduced.clock);
    assert.deepEqual(win.getPosition(), reducedPosition);
    await clickPet();
    await waitResponse('greet');
    assert.equal(await bubbleVisible(), true);
    await waitResponse(null);
    assert.equal(await bubbleVisible(), false);
    const quiet = await snapshot();
    await delay(220);
    assert.equal((await snapshot()).clock, quiet.clock);
    await media(false);
    await waitForFrames(quiet.frames, 'Animation did not resume after reduced motion');
    // Emulate moving the same loaded renderer between low, fractional and high-DPI screens.
    for (const scale of [1, 1.25, 1.5, 2, 1]) {
      await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
        ...SIZE, deviceScaleFactor:scale, mobile:false, dontSetVisibleSize:true
      });
      for(let i=0; i<40 && await evaluate("document.querySelector('#sprite').width") !== 240*scale; i++) await delay(25);
      const [ratio, ...metrics] = await evaluate(`(() => {
        const c = document.querySelector('#sprite'), r = c.getBoundingClientRect();
        const alpha = (x,y) => c.getContext('2d').getImageData(x,y,1,1).data[3];
        return [devicePixelRatio,c.width,c.height,r.width,r.height,alpha(c.width/2,c.height/2)>240,alpha(0,0)];
      })()`);
      // Chromium combines fractional display and emulation factors with float precision.
      // Only the reported ratio may round off. Actual canvas and CSS sizes must match.
      assert.ok(Math.abs(ratio - scale) < 1e-6, `Emulated scale ${scale}, got ${ratio}`);
      assert.deepEqual(metrics,[240*scale,260*scale,192,208,true,0]);
      await pointerAt(false); await delay(100); assert.equal(getPassthrough(),true);
      await pointerAt(true); await delay(100); assert.equal(getPassthrough(),false);
    }
    await win.webContents.debugger.sendCommand('Emulation.clearDeviceMetricsOverride');
    await require('./companion-smoke.cjs')({openSettings,preferencesFile,win,settings,action,setCursorPoint,getPassthrough,checkSize});
    console.log('Evan motion smoke passed:', JSON.stringify({ deviceScale, clips: first.clips.length, cells: first.cells, captures: captureDir, reducedMotionChecked: true }));
    app.exit(0);
  } catch (error) { console.error(error); app.exit(1); }
};
