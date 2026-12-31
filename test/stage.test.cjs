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
async function desktop() {
  const filename = require.resolve('../src/main.cjs'), requireMain = createRequire(filename);
  const { promise, resolve, reject } = Promise.withResolvers();
  const moves = [], handlers = new Map();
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
      this.webContents = Object.assign(new EventEmitter(), {
        mainFrame: {}, isDestroyed: () => false, setWindowOpenHandler() {}, debugger: { attach() {} },
        send: (key,value) => { if (key === 'pet:cursor') this.cursor = value; }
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
    __dirname: path.dirname(filename), console, process: { argv: ['electron','.','--smoke-test'] },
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
  const send = (key,value) => ipcMain.emit(key,event,value);
  send('pet:animation-available',true);
  api.motion.random = () => .25;
  return { ...api, moves, send, step: walking => handlers.get('pet:step')(event,1/60,walking),
    hover: point => { api.setCursorPoint(point); poll(); } };
}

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
