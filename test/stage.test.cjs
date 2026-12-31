const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const primary = { x: 0, y: 30, width: 1600, height: 900 };
const left = { x: -1440, y: -220, width: 1440, height: 1000 };

// Run the real IPC handlers and cursor poll with no desktop, disk profile or wall clock.
async function desktop(platform) {
  const filename = require.resolve('../src/main.cjs'), requireMain = createRequire(filename);
  const { promise, resolve, reject } = Promise.withResolvers();
  const moves = [], handlers = new Map();
  const ipcRenderer = new EventEmitter(), renderer = {cancellations:0,deliverCancel: notify => notify()};
  let poll;
  const app = {
    getPath: () => 'mock-profile', setPath() {}, on() {}, requestSingleInstanceLock: () => true,
    whenReady: () => Promise.resolve(), exit: code => reject(new Error('Startup failed: ' + code))
  };
  const screen = Object.assign(new EventEmitter(), {
    getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    getPrimaryDisplay: () => ({ workArea: primary }),
    getDisplayNearestPoint: ({x}) => ({ workArea: { ...(x < 0 ? left : primary) } })
  });
  const ipcMain = Object.assign(new EventEmitter(), { handle: (key,fn) => handlers.set(key,fn) });
  class BrowserWindow extends EventEmitter {
    constructor({x,y,width,height}) {
      super();
      this.frame = {x,y,width,height};
      this.cancellations = 0;
      this.webContents = Object.assign(new EventEmitter(), {
        mainFrame: {}, isDestroyed: () => false, setWindowOpenHandler() {}, debugger: { attach() {} },
        send: (key,value) => {
          if (key === 'pet:cursor') this.cursor = value;
          if (key === 'pet:settings') this.motion = value.motion;
          if (key === 'pet:drag-cancelled') {
            this.cancellations++;
            renderer.deliverCancel(() => ipcRenderer.emit(key,{},value));
          }
        }
      });
    }
    isDestroyed() { return false; }
    loadFile() {}
    showInactive() {}
    setOpacity(value) { this.opacity = value; }
    setIgnoreMouseEvents(value) { this.ignoring = value; }
    setBounds(bounds) { this.frame = {...bounds}; moves.push(this.frame); }
    // Simulate a rounded content origin on the secondary display.
    getContentBounds() { return { ...this.frame, x: this.frame.x < 0 ? this.frame.x + 1 : this.frame.x }; }
  }
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    __dirname: path.dirname(filename), console, process: { platform, argv: ['electron','.','--smoke-test'] },
    setTimeout: callback => { poll = callback; },
    require(name) {
      if (name === 'electron') return {app,screen,ipcMain,BrowserWindow};
      if (name === 'node:fs') return {mkdtempSync: () => 'mock-profile', readFileSync: () => '{}'};
      if (name === './preferences.cjs') return { ...requireMain(name), readPreferences: () => ({}), writePreferences() {} };
      if (name === './smoke.cjs') return resolve;
      return requireMain(name);
    }
  }, { filename });
  const api = await promise, sender = api.win.webContents, event = {sender,senderFrame:sender.mainFrame};
  const deliver = (key,...args) => ipcMain.emit(key,event,...args);
  // Queue the actual preload messages so the test controls delivery in both directions.
  const pending = [], world = {};
  ipcRenderer.send = (...args) => pending.push(() => deliver(...args));
  const contextBridge = {exposeInMainWorld: (key,value) => { world[key] = value; }};
  const preload = require.resolve('../src/preload.cjs');
  vm.runInNewContext(fs.readFileSync(preload,'utf8'), {
    require: name => name === 'electron' ? {ipcRenderer,contextBridge} : requireMain(name)
  }, {filename:preload});
  const {dragStart,dragMove,dragEnd,onDragCancelled} = world.evan;
  onDragCancelled(() => renderer.cancellations++);
  const drag = {'pet:drag-start':dragStart,'pet:drag-move':dragMove,'pet:drag-end':dragEnd};
  const queueDrag = (key,point) => { drag[key](point); return pending.shift(); };
  const send = (key,value) => drag[key] ? queueDrag(key,value)?.() : deliver(key,value);
  send('pet:animation-available',true);
  api.motion.random = () => .25;
  return { ...api, moves, send, queueDrag, renderer,
    step: walking => handlers.get('pet:step')(event,1/60,walking),
    hover: point => { api.setCursorPoint(point); poll(); } };
}

async function mixedDesktop() {
  const d = await desktop('win32'), {screen} = d;
  // The seam is at 1600 DIP / 2000 physical pixels. The second screen starts 300 px higher.
  const secondary = scaleFactor => {
    const bounds = {x:1600,y:-300/scaleFactor,width:1800/scaleFactor,height:1200/scaleFactor};
    return {bounds,workArea:{...bounds,height:bounds.height-40},scaleFactor};
  };
  const displays = [{bounds:{x:0,y:0,width:1600,height:960},workArea:primary,scaleFactor:1.25},secondary(1.5)];
  screen.getAllDisplays = () => displays;
  screen.getPrimaryDisplay = () => displays[0];
  screen.getDisplayNearestPoint = ({x}) => x >= 1600 && displays[1] ? displays[1] : displays[0];
  screen.dipToScreenRect = (_,r) => r.x === 1600 ? {x:2000,y:-300,width:1800,height:1200} :
    {x:0,y:0,width:2000,height:1200};
  screen.screenToDipRect = (_,{x,y,width,height}) => {
    const scale = displays[x >= 2000 ? 1 : 0].scaleFactor;
    return {x:x>=2000 ? 1600+(x-2000)/scale : x/scale,y:y/scale,width:width/scale,height:height/scale};
  };
  return {...d,displays,secondary,unplug: () => screen.emit('display-removed',{},displays.pop())};
}

test('错位双屏缩放后重算物理保护区，拔屏时清除旧区域并把整只角色移回主屏', async () => {
  const d = await mixedDesktop(), original = d.displays[1];
  d.movePetWindow(1940,-130);
  // Right edge maps to 1900 DIP at 150%, then 1960 at 125%. Its left edge is
  // close enough to block the primary's rightmost position if not removed.
  d.setPhysicalRects([{x:2006,y:0,width:444,height:150}]);
  assert.equal(d.getYielding(),false);
  const resized = d.secondary(1.25);
  d.displays[1] = resized;
  for (let i=0;i<2;i++) d.screen.emit('display-metrics-changed',{},resized,['scaleFactor','bounds','workArea']);
  assert.equal(d.getYielding(),true);
  assert.deepEqual([d.win.motion.localX,d.win.motion.localY],[340,110]);
  d.unplug();
  assert.equal(d.getYielding(),false);
  assert.deepEqual(d.win.frame,primary);
  assert.deepEqual({...d.petBounds()},{x:1392,y:30,width:208,height:256});
  assert.deepEqual([d.win.motion.localX,d.win.motion.localY],[1392,0]);
  d.setProtectedRects([primary]);
  d.screen.emit('display-metrics-changed');
  assert.equal(d.getAutoHidden(),true);
  assert.deepEqual(d.moves,[original.workArea,resized.workArea,primary]);
});

test('拖动中拔掉副屏只取消一次，迟到的移动和松手不能改变回到主屏的位置', async () => {
  const d = await mixedDesktop(), right = d.displays[1];
  d.movePetWindow(900,200);
  d.send('pet:drag-start',{x:1000,y:320});
  d.send('pet:drag-move',{x:1900,y:420});
  assert.equal(d.petBounds().x,1800);
  const move = d.queueDrag('pet:drag-move',{x:1930,y:470});
  const drop = d.queueDrag('pet:drag-end',{x:1980,y:510});
  d.unplug();
  assert.equal(d.win.cancellations,1);
  assert.equal(d.win.ignoring,true);
  const back = d.petBounds();
  assert.deepEqual({...back},{x:1392,y:300,width:208,height:256});
  move();
  assert.deepEqual(d.petBounds(),back);
  drop();
  assert.deepEqual(d.petBounds(),back);
  assert.deepEqual(d.moves,[right.workArea,primary]);
});

test('跨到负坐标屏只调整一次原生窗，后续走动和显示通知沿用实际内容原点', async () => {
  const d = await desktop();
  d.movePetWindow(-1200,-100);
  d.movePetWindow(-1180,-90);
  d.action('walk');
  const first = d.step(true);
  assert.ok(first.speed > 0 && Math.abs(first.offsetX) > 0);
  d.screen.emit('display-metrics-changed');
  assert.equal(d.motion.x,first.x);
  for (let i=0; i<120; i++) {
    const frame = d.step(true);
    assert.equal(frame.localX,frame.x-(left.x+1));
    assert.equal(frame.localY,frame.y-left.y);
    assert.equal(d.petBounds().x,Math.round(frame.x));
    assert.equal(d.petBounds().y,Math.round(frame.y));
  }
  assert.ok(d.motion.distance > 40);
  assert.deepEqual(d.moves,[left]);
  assert.equal(d.getMotionDiagnostics().nativeMoves,1);
});

test('点击暂停散步时工作区少了两像素，放开后沿用原目标和小数位置', async () => {
  const d = await desktop();
  d.movePetWindow(920,420);
  d.action('walk');
  for (let i=0; i<60; i++) d.step(true);
  const target = {...d.motion.route[0]};
  assert.equal(target.y,191);
  const {x,y} = d.motion;
  const press = {x:Math.round(x)+100,y:Math.round(y)+145};
  d.send('pet:drag-start',press);
  const smaller = {...primary,height:primary.height-2};
  d.screen.getDisplayNearestPoint = () => ({workArea:smaller});
  d.screen.emit('display-metrics-changed',{}, {workArea:smaller}, ['workArea']);
  d.send('pet:drag-end',null);
  assert.deepEqual([d.motion.x,d.motion.y],[x,y]);
  assert.ok(d.step(true).speed>0);
  assert.deepEqual(d.motion.route[0],target);
  assert.deepEqual(d.moves,[smaller]);
});

test('同屏移动和避让只看角色位置，透明工作区与阅读窗口重叠不会触发避让', async () => {
  const d = await desktop();
  d.movePetWindow(320,200);
  const reading = { x: 720, y: 290, width: 160, height: 120 };
  d.setProtectedRects([reading]);
  assert.equal(d.getYielding(),false);
  assert.equal(d.getAutoHidden(),false);
  d.movePetWindow(530,200);
  assert.equal(d.getYielding(),true);
  for (let i=0; i<120 && d.getYielding(); i++) d.step(false);
  const pet = d.petBounds();
  assert.equal(d.getYielding(),false);
  assert.ok(pet.x+pet.width <= reading.x-12);
  assert.equal(pet.y,200);
  d.setProtectedRects([primary]);
  assert.equal(d.win.opacity,0);
  assert.deepEqual(d.moves,[]);
});

test('上次拖动的取消、移动和松手迟到时，新拖动仍能正常移动和放下', async () => {
  const d = await desktop();
  d.movePetWindow(300,200);
  d.send('pet:drag-start',{x:400,y:320});
  d.send('pet:drag-move',{x:420,y:340});
  const moveA = d.queueDrag('pet:drag-move',{x:-700,y:120});
  let cancelA;
  d.renderer.deliverCancel = notify => { cancelA = notify; };
  d.win.emit('blur');
  const endA = d.queueDrag('pet:drag-end',{x:-650,y:150});
  const held = d.petBounds();
  d.send('pet:drag-start',{x:420,y:340});
  cancelA();
  assert.equal(d.renderer.cancellations,0);
  moveA();
  assert.deepEqual(d.petBounds(),held);
  endA();
  assert.equal(d.win.ignoring,false);
  d.send('pet:drag-move',{x:440,y:360});
  assert.deepEqual([d.petBounds().x,d.petBounds().y],[340,240]);
  d.send('pet:drag-end',{x:450,y:370});
  assert.deepEqual([d.petBounds().x,d.petBounds().y],[350,250]);
  assert.equal(d.win.ignoring,true);
  assert.deepEqual(d.moves,[]);
});

test('当前拖动的取消通知重复送达也只回调一次', async () => {
  const d = await desktop();
  d.renderer.deliverCancel = notify => { notify(); notify(); };
  d.send('pet:drag-start',{x:400,y:320});
  d.win.emit('blur');
  assert.equal(d.win.cancellations,1);
  assert.equal(d.renderer.cancellations,1);
});

test('跨屏拖动保持抓取点，松手补上最后一次移动事件之后的位移', async () => {
  const d = await desktop();
  d.movePetWindow(380,200);
  d.send('pet:drag-start',{x:480,y:344});
  d.send('pet:drag-move',{x:497,y:353});
  assert.deepEqual({...d.petBounds()},{x:397,y:209,width:208,height:256});
  d.send('pet:drag-move',{x:-620,y:96});
  assert.deepEqual({...d.petBounds()},{x:-720,y:-48,width:208,height:256});
  d.send('pet:drag-end',{x:-744,y:65});
  assert.deepEqual({...d.petBounds()},{x:-844,y:-79,width:208,height:256});
  assert.deepEqual([d.win.motion.localX,d.win.motion.localY],[595,141]);
  assert.deepEqual(d.moves,[left]);
});

test('抓点越过屏幕接缝就切屏，两边都保留完整角色', async () => {
  const d = await desktop();
  d.movePetWindow(-208,150);
  d.send('pet:drag-start',{x:-104,y:300});
  d.send('pet:drag-move',{x:4,y:300});
  assert.equal(d.petBounds().x,0);
  d.send('pet:drag-end',{x:-4,y:300});
  assert.equal(d.petBounds().x,-208);
  assert.deepEqual(d.moves,[left,primary,left]);
});

test('系统自行调整透明窗后按实际工作区复位，重复通知不会抖动', async () => {
  const d = await desktop();
  const before = d.petBounds();
  d.win.frame.y += 80;
  d.win.frame.width -= 32;
  d.screen.emit('display-metrics-changed');
  d.screen.emit('display-metrics-changed');
  assert.deepEqual(d.moves,[primary]);
  assert.deepEqual(d.petBounds(),before);
});

test('按下和移动排队时仍用各自的事件坐标，忽略不合法的输入', async () => {
  const d = await desktop();
  d.movePetWindow(553,320);
  d.hover({x:695,y:508});
  d.send('pet:drag-start',{x:NaN,y:500});
  assert.equal(d.renderer.cancellations,1);
  d.send('pet:drag-move',{x:695,y:508});
  assert.equal(d.petBounds().x,553);
  d.send('pet:drag-start',{x:683,y:500});
  d.send('pet:drag-move',{x:695,y:508});
  assert.deepEqual([d.petBounds().x,d.petBounds().y],[565,328]);
  d.send('pet:drag-move',{x:Infinity,y:508});
  d.hover({x:-900,y:75});
  d.send('pet:drag-end',{x:700,y:513});
  assert.deepEqual([d.petBounds().x,d.petBounds().y],[570,333]);
  assert.deepEqual(d.moves,[]);
});

test('普通点击保留行走小数坐标，取消拖动时不追随其他窗口里的鼠标', async () => {
  const d = await desktop();
  d.movePetWindow(300,200);
  d.action('walk');
  const start = d.step(true);
  assert.notEqual(start.offsetX,0);
  d.send('pet:drag-start',{x:400,y:320});
  d.send('pet:drag-end',{x:403,y:321});
  assert.deepEqual([d.motion.x,d.motion.y],[start.x,start.y]);
  assert.equal(d.settings.manualWalking,true);
  d.send('pet:drag-start',{x:403,y:321});
  d.send('pet:drag-move',{x:423,y:331});
  assert.equal(d.settings.manualWalking,false);
  d.hover({x:-700,y:180});
  d.send('pet:drag-end',null);
  d.send('pet:drag-end',{x:-700,y:180});
  assert.deepEqual({...d.petBounds()},{x:320,y:210,width:208,height:256});
  assert.deepEqual(d.moves,[]);
});

for (const event of ['blur','unresponsive']) {
  test(event + ' 中断拖动时通知渲染端，恢复窗口保护并忽略迟到事件', async () => {
    const d = await desktop();
    d.movePetWindow(300,200);
    d.send('pet:drag-start',{x:400,y:320});
    d.send('pet:drag-move',{x:420,y:340});
    const held = d.petBounds();
    d.setProtectedRects([primary]);
    assert.equal(d.getAutoHidden(),false);
    assert.equal(d.win.ignoring,false);
    d.hover({x:-600,y:90});
    const move = d.queueDrag('pet:drag-move',{x:-600,y:90});
    const drop = d.queueDrag('pet:drag-end',{x:-600,y:90});
    d.win.emit(event);
    assert.equal(d.getAutoHidden(),true);
    assert.equal(d.win.opacity,0);
    assert.equal(d.win.ignoring,true);
    move();
    drop();
    assert.deepEqual(d.petBounds(),held);
    assert.deepEqual(d.moves,[]);
    assert.equal(d.win.cancellations,1);
    d.setProtectedRects([]);
    d.hover({x:420,y:340});
    d.send('pet:passthrough',false);
    if (event === 'unresponsive') {
      assert.equal(d.win.ignoring,true);
      d.win.emit('responsive');
      d.hover({x:420,y:340});
    }
    assert.equal(d.win.ignoring,false);
  });
}

test('切换角色大小固定落脚点，显示缩放使工作区缩小时只重设一次原生窗', async () => {
  const d = await desktop();
  d.movePetWindow(1150,640);
  for (const [scale,width,height] of [[.75,160,204],[1.25,256,308],[1,208,256]]) {
    d.change({scale});
    const pet = d.petBounds();
    assert.deepEqual([pet.width,pet.height],[width,height]);
    assert.deepEqual([pet.x+width/2,pet.y+height],[1254,896]);
    assert.deepEqual([d.win.motion.localX,d.win.motion.localY],[pet.x,pet.y-primary.y]);
  }
  assert.deepEqual(d.moves,[]);
  const workArea = {x:0,y:30,width:1280,height:720};
  d.screen.getDisplayNearestPoint = () => ({workArea:{...workArea},scaleFactor:1.25});
  for (let i=0; i<2; i++) d.screen.emit('display-metrics-changed');
  assert.deepEqual(d.moves,[workArea]);
  assert.deepEqual({...d.petBounds()},{x:1072,y:494,width:208,height:256});
  assert.deepEqual([d.win.motion.localX,d.win.motion.localY],[1072,464]);
});

test('渲染端停在可点状态时，鼠标一离开角色主进程就恢复穿透', async () => {
  const d = await desktop();
  d.movePetWindow(-1200,150);
  const {x,y,width} = d.petBounds();
  const inside = { x:x+100, y:y+100 };
  d.hover(inside);
  assert.deepEqual({...d.win.cursor},{x:inside.x-(left.x+1),y:inside.y-left.y});
  d.send('pet:passthrough',false);
  assert.equal(d.win.ignoring,false);
  d.hover({ x:x+width, y:inside.y });
  assert.equal(d.win.ignoring,true);
  assert.equal(d.win.cursor,null);
  d.send('pet:passthrough',false);
  assert.equal(d.win.ignoring,true);
  d.hover(inside);
  d.send('pet:passthrough',false);
  assert.equal(d.win.ignoring,false);
  d.win.emit('unresponsive');
  assert.equal(d.win.ignoring,true);
});

test('退出后到达的鼠标消息和屏幕通知不会访问已销毁的窗口', async () => {
  const d = await desktop();
  d.win.isDestroyed = () => true;
  Object.defineProperty(d.win, 'webContents', { get() { throw Error('Destroyed window'); } });
  d.send('pet:passthrough',false);
  d.send('pet:animation-available',false);
  d.screen.emit('display-metrics-changed');
  assert.equal(d.win.ignoring,true);
});
