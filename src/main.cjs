const { app, BrowserWindow, Menu, Tray, ipcMain, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { sizeFor, resizedBounds, clampPosition, validPosition, splitScreenRect } = require('./position.cjs');
const { FreeRoamMotion, isBlocked, nearestSafePosition, avoidanceState } = require('./free-roam.cjs');
const { spawn } = require('node:child_process');
const MAC_FOREGROUND_SCRIPT = String.raw`
ObjC.import('AppKit');
ObjC.import('CoreGraphics');
function run(argv) {
  const ignoredProcessId = Number(argv[0]);
  const output = $.NSFileHandle.fileHandleWithStandardOutput;
  let previous;
  const numberForKey = (object, key) => Number(ObjC.unwrap(object.objectForKey($(key))));
  while (true) {
    if ($.NSRunningApplication.runningApplicationWithProcessIdentifier(ignoredProcessId).isNil()) return;
    const front = $.NSWorkspace.sharedWorkspace.frontmostApplication;
    let foregroundProcessId = front.isNil() ? 0 : Number(front.processIdentifier);
    if (foregroundProcessId !== ignoredProcessId || previous === undefined) {
      // 1 = on-screen only; 16 = exclude desktop elements. Bridge the CFArray explicitly.
      const windows = ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1 | 16, 0));
      // A newly shown pet can be frontmost before any external sample exists.
      if (foregroundProcessId === ignoredProcessId && !windows.isNil()) {
        for (let i = 0; i < Number(windows.count); i++) {
          const window = windows.objectAtIndex(i), owner = numberForKey(window, 'kCGWindowOwnerPID');
          const bounds = window.objectForKey($('kCGWindowBounds'));
          if (owner > 0 && owner !== ignoredProcessId && numberForKey(window, 'kCGWindowLayer') === 0 &&
              !bounds.isNil() && numberForKey(bounds, 'Width') > 80 && numberForKey(bounds, 'Height') > 80) {
            foregroundProcessId = owner; break;
          }
        }
      }
      const rects = [];
      if (!windows.isNil() && foregroundProcessId > 0 && foregroundProcessId !== ignoredProcessId) {
        for (let i = 0; i < Number(windows.count); i++) {
          const window = windows.objectAtIndex(i);
          const layer = numberForKey(window, 'kCGWindowLayer');
          if (numberForKey(window, 'kCGWindowOwnerPID') !== foregroundProcessId || layer < 0 || layer > 8) continue;
          const bounds = window.objectForKey($('kCGWindowBounds'));
          if (bounds.isNil()) continue;
          const rect = { x: numberForKey(bounds, 'X'), y: numberForKey(bounds, 'Y'),
            width: numberForKey(bounds, 'Width'), height: numberForKey(bounds, 'Height') };
          if ([rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) && rect.width > 0 && rect.height > 0) rects.push(rect);
        }
      }
      const line = JSON.stringify({ pid: windows.isNil() ? 0 : foregroundProcessId, rects });
      if (line !== previous) {
        output.writeData($(line + '\n').dataUsingEncoding($.NSUTF8StringEncoding));
        previous = line;
      }
    }
    // Process NSWorkspace notifications while waiting; no new osascript process per sample.
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.4));
  }
}
`;
const WINDOWS_FOREGROUND_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ignoredProcessId = [uint32]$env:EVAN_FOREGROUND_IGNORE_PID
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class EvanForegroundProbeV12 {
  [StructLayout(LayoutKind.Sequential)]
  public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetDesktopWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetShellWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr window, uint attribute, out Rect value, int size);
}
'@
$previousLine = $null
while ($true) {
  try { [void][System.Diagnostics.Process]::GetProcessById($ignoredProcessId) } catch { break }
  $foregroundWindow = [EvanForegroundProbeV12]::GetForegroundWindow()
  $foregroundProcessId = [uint32]0
  if ($foregroundWindow -ne [IntPtr]::Zero) {
    [void][EvanForegroundProbeV12]::GetWindowThreadProcessId($foregroundWindow, [ref]$foregroundProcessId)
  }
  if ($foregroundProcessId -ne $ignoredProcessId -or $null -eq $previousLine) {
    $rects = @()
    if ($foregroundProcessId -ne $ignoredProcessId -and $foregroundWindow -ne [IntPtr]::Zero -and
        $foregroundWindow -ne [EvanForegroundProbeV12]::GetDesktopWindow() -and
        $foregroundWindow -ne [EvanForegroundProbeV12]::GetShellWindow() -and
        [EvanForegroundProbeV12]::IsWindowVisible($foregroundWindow) -and
        -not [EvanForegroundProbeV12]::IsIconic($foregroundWindow)) {
      $bounds = New-Object EvanForegroundProbeV12+Rect
      # DWMWA_EXTENDED_FRAME_BOUNDS = 9. DWM returns physical pixels, not DPI-virtualized GetWindowRect coordinates.
      $result = [EvanForegroundProbeV12]::DwmGetWindowAttribute($foregroundWindow, 9, [ref]$bounds, 16)
      if ($result -eq 0 -and $bounds.Right -gt $bounds.Left -and $bounds.Bottom -gt $bounds.Top) {
        $rects = @([ordered]@{ x = $bounds.Left; y = $bounds.Top; width = $bounds.Right - $bounds.Left; height = $bounds.Bottom - $bounds.Top })
      } elseif ($result -ne 0) { $foregroundProcessId = [uint32]0 }
    }
    $line = [ordered]@{ pid = $foregroundProcessId; rects = @($rects) } | ConvertTo-Json -Compress -Depth 4
    if ($line -ne $previousLine) { [Console]::Out.WriteLine($line); [Console]::Out.Flush(); $previousLine = $line }
  }
  [System.Threading.Thread]::Sleep(500)
}
`;

const { readPreferences, writePreferences, validOption, DEFAULTS } = require('./preferences.cjs');
const smoke = process.argv.includes('--smoke-test');
const compareMovement = process.argv.includes('--compare-movement') || require('../package.json').movementComparison === true;
const comparisonStyle = require('../package.json').movementComparisonStyle === 'legs' ? 'legs' : 'wings';
const movementStyles = { wings: 'A · 翅膀轻摆移动', legs: 'B · 新腿交替走动', original: '旧腿部节奏（回看）' };
// Isolate test/comparison preferences, Chromium data and instance locks from everyday use.
if (smoke || compareMovement) {
  const directory = fs.mkdtempSync(path.join(app.getPath('temp'), smoke ? 'evan-smoke-' : 'evan-movement-compare-'));
  app.setPath('userData', directory);
  app.setPath('sessionData', directory);
}
const labels = { idle: '站着陪你', blink: '眨眨眼', look: '左右看看', tilt: '歪歪头', listen: '认真听着', wave: '挥挥手', walk: '走一走', sit: '坐下来', sleep: '打个盹', stretch: '伸懒腰', hop: '跳一下', float: '飘起来', dragged: '悬空晃晃', turn: '转身', sign: '举牌子', gong: '敲锣', skullStaff: '拿着骷髅头杆子' };
let petSize = sizeFor(), panel;
let win, tray, drag, stateFile, preferencesFile, motion, probeProcess;
let passthrough = false, rendererPassthrough = true, autoHidden = !smoke, probeKnown = smoke, yielding = false;
let rendererCanAnimate = false;
let protectedRects = [], physicalRects = [];
function foregroundBounds(rects) {
  if (process.platform !== 'win32') return rects;
  const displays = screen.getAllDisplays();
  return rects.flatMap(rect => splitScreenRect(rect, displays,
    bounds => screen.dipToScreenRect(null, bounds), part => screen.screenToDipRect(null, part)));
}
let needsInitialPlacement = !smoke;
const motionDiagnostics={};
function resetMotionDiagnostics() {
  Object.assign(motionDiagnostics,{stepCalls:0,nativeMoves:0,nativeReadbacks:0,externalResets:0,
    maxReadbackErrorX:0,maxReadbackErrorY:0,maxCompensationErrorX:0,maxCompensationErrorY:0});
}
function getMotionDiagnostics() { return {...motionDiagnostics}; }
resetMotionDiagnostics();
const settings = { ...DEFAULTS, walkId: 0, restId: 0, resting: false, manualWalking: false, direction: -1, visible: true,
  movementStyle: compareMovement ? comparisonStyle : 'legs', observingMovement: false };
function stopForegroundProbe() {
  const child=probeProcess; probeProcess=null; if(child) child.kill();
}
function startForegroundProbe() {
  if(!['darwin','win32'].includes(process.platform)) return Promise.resolve(false);
  const mac=process.platform==='darwin';
  const args=mac?['-l','JavaScript','-e',MAC_FOREGROUND_SCRIPT,String(process.pid)]
    :['-NoProfile','-NonInteractive','-Command',WINDOWS_FOREGROUND_SCRIPT];
  const child=spawn(mac?'/usr/bin/osascript':'powershell.exe',args,{windowsHide:true,
    stdio:['ignore','pipe','ignore'],env:{...process.env,EVAN_FOREGROUND_IGNORE_PID:String(process.pid)}});
  probeProcess=child; let pending='',ready;
  const firstSample=new Promise(resolve=>{ready=resolve;});
  const unavailable=()=>{
    if(probeProcess!==child || !win || win.isDestroyed())return;
    probeKnown=false;refreshAvoidance();publish(false);
  };
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
    if(probeProcess!==child || !win || win.isDestroyed())return;
    pending+=chunk;
    if(pending.length>65536){unavailable();stopForegroundProbe();return;}
    let end;
    while((end=pending.indexOf('\n'))>=0){
      const line=pending.slice(0,end);pending=pending.slice(end+1);
      try {
        const sample=JSON.parse(line);
        if(!Number.isInteger(sample.pid)||sample.pid<0||!Array.isArray(sample.rects)||sample.rects.length>64||
          sample.rects.some(r=>!r||!['x','y','width','height'].every(k=>Number.isFinite(r[k]))||r.width<=0||r.height<=0)) throw Error('Invalid window geometry');
        if(sample.pid===0){unavailable();continue;}
        // Include visible content windows and floating dialogs, without reading their content.
        physicalRects = sample.rects.filter(r => r.width >= 80 && r.height >= 60);
        useProtectedRects(foregroundBounds(physicalRects));ready(true);
      } catch {unavailable();}
    }
  });
  child.on('error',unavailable);child.on('exit',unavailable);
  return firstSample;
}
app.on('before-quit', stopForegroundProbe);
function keepVisible(point) { return clampPosition(point, screen.getDisplayNearestPoint(point).workArea, petSize); }
function currentArea(bounds = win.getBounds()) { return screen.getDisplayMatching(bounds).workArea; }
function movePetWindow(x, y) {
  // On fractional Windows displays setPosition can feed a rounded size back into
  // the next move. Always provide the original dimensions, including during drag.
  if (process.platform === 'win32') win.setBounds({ x, y, ...petSize }, false);
  else win.setPosition(x, y, false);
}
function motionSnapshot(position) {
  if (!motion) return null;
  const [windowX,windowY] = position || win.getPosition();
  const snapshot=motion.snapshot();
  motionDiagnostics.maxCompensationErrorX=Math.max(motionDiagnostics.maxCompensationErrorX,Math.abs(windowX+snapshot.offsetX-snapshot.x));
  motionDiagnostics.maxCompensationErrorY=Math.max(motionDiagnostics.maxCompensationErrorY,Math.abs(windowY+snapshot.offsetY-snapshot.y));
  return {...snapshot,yielding,windowX,windowY};
}
function applyMousePolicy() {
  const next = !drag && (autoHidden || yielding || rendererPassthrough);
  if (next !== passthrough) { passthrough = next; win.setIgnoreMouseEvents(next); }
}
function refreshAvoidance(area, position) {
  if (!win || win.isDestroyed()) return;
  const [x,y] = position || win.getPosition();
  area ||= currentArea();
  const clamped=clampPosition({x,y},area,petSize);
  // Cocoa can report the frame 1–2 DIP past its requested work-area edge.
  const point=Math.abs(x-clamped.x)<=2&&Math.abs(y-clamped.y)<=2?clamped:{x,y};
  const previousYield=yielding;
  const {hidden,yielding:nextYield}=avoidanceState(point,area,protectedRects,{
    size:petSize,ready:probeKnown,paused:settings.paused||!rendererCanAnimate,resting:settings.resting,visible:settings.visible,dragging:!!drag
  });
  yielding=nextYield;
  if(previousYield&&!yielding&&motion) {
    // End this one retreat instead of continuing its route as a random walk.
    motion.reset({x:motion.x,y:motion.y});motion.step(0,false,area,protectedRects);savePosition();
  }
  if (hidden !== autoHidden) { autoHidden = hidden; win.setOpacity(hidden ? 0 : 1); }
  applyMousePolicy();
}
function useProtectedRects(rects) {
  protectedRects = rects; probeKnown = true;
  if(needsInitialPlacement&&placeSafely()) needsInitialPlacement=false;
  motion.step(0,false,currentArea(),protectedRects); refreshAvoidance(); publish(false);
}
function placeSafely() {
  const [x,y]=win.getPosition();
  const point=probeKnown&&nearestSafePosition({x,y},currentArea(),protectedRects,petSize);
  if(!point)return false;
  movePetWindow(Math.round(point.x),Math.round(point.y));resetMotion();return true;
}
function savePosition() {
  if (smoke || !win || win.isDestroyed()) return;
  const [x, y] = win.getPosition();
  try { fs.writeFileSync(stateFile, JSON.stringify({ x, y })); }
  catch (error) { console.warn('无法保存 Evan 的位置:', error.message); }
}
function resetMotion() {
  if (motion && win && !win.isDestroyed()) {
    const [x,y] = win.getPosition(); motion.reset(clampPosition({x,y},currentArea(),petSize));
    motion.step(0,false,currentArea(),protectedRects); refreshAvoidance();
  }
}
function stopWalking() { if (motion) motion.stop(); }
function stepMotion(event, delta, walking) {
  if (!win || win.isDestroyed() || event.sender.isDestroyed()) return null;
  if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame ||
      typeof walking !== 'boolean' || !Number.isFinite(delta) || delta < 0 || delta > .1) return null;
  motionDiagnostics.stepCalls++;
  const bounds = win.getBounds(), area = currentArea(bounds), { x, y } = bounds;
  if (settings.paused || settings.resting || !settings.visible || !rendererCanAnimate || drag || (!settings.roaming && !settings.manualWalking && !yielding)) {
    stopWalking(); refreshAvoidance(area,[x,y]); return motionSnapshot([x,y]);
  }
  if (Math.abs(x - Math.round(motion.x)) > 1 || Math.abs(y - Math.round(motion.y)) > 1) {
    motionDiagnostics.externalResets++;motion.reset({x,y});
  }
  const oldSpeed = Math.abs(motion.velocity);
  const escaping = isBlocked({x,y},area,protectedRects,petSize);
  const result = motion.step(delta, walking || escaping || yielding, area, protectedRects);
  const nativeX = Math.round(result.x), nativeY = Math.round(result.y);
  const moved = nativeX !== x || nativeY !== y;
  if (moved) { motionDiagnostics.nativeMoves++;movePetWindow(nativeX, nativeY); }
  // Read back only after a move to retain Cocoa's actual rounded frame position.
  const position = moved ? win.getPosition() : [x,y];
  if(moved) {
    motionDiagnostics.nativeReadbacks++;
    motionDiagnostics.maxReadbackErrorX=Math.max(motionDiagnostics.maxReadbackErrorX,Math.abs(position[0]-nativeX));
    motionDiagnostics.maxReadbackErrorY=Math.max(motionDiagnostics.maxReadbackErrorY,Math.abs(position[1]-nativeY));
  }
  refreshAvoidance(area,position);
  settings.direction = result.direction;
  if (oldSpeed > 0 && result.speed === 0) savePosition();
  return motionSnapshot(position);
}
function publish(refresh = true, visible = settings.visible) {
  settings.visible = visible;
  win.webContents.send('pet:settings', { ...settings, obscured: autoHidden, motion: motionSnapshot() });
  if (tray && refresh) tray.setContextMenu(menu());
  if (refresh && panel && !panel.isDestroyed()) panel.webContents.send('options:changed', options());
}
function change(patch) {
  const resize = Object.hasOwn(patch, 'scale') && patch.scale !== settings.scale;
  const preferencesChanged = Object.keys(DEFAULTS).some(key => Object.hasOwn(patch, key) && patch[key] !== settings[key]);
  const movementStyleChanged = Object.hasOwn(patch, 'movementStyle') && patch.movementStyle !== settings.movementStyle;
  if (patch.resting !== undefined && patch.resting !== settings.resting) settings.restId++;
  if (patch.manualWalking) settings.walkId++;
  Object.assign(settings, patch);
  if (settings.resting || patch.roaming === false) settings.manualWalking = false;
  if (resize) {
    // A Windows frame may enclose an extra DIP at fractional screen positions.
    // Use the chosen size so that resizing never moves the feet by that amount.
    const previous = { ...win.getContentBounds(), ...petSize };
    petSize = sizeFor(settings.scale);
    const next = resizedBounds(previous, petSize, currentArea(previous));
    win.setBounds(next, false);
    motion.size = petSize;
    resetMotion();
    savePosition();
  }
  let saved = true;
  if (preferencesChanged && preferencesFile) {
    try { writePreferences(preferencesFile, settings); }
    catch (error) {
      saved = false;
      console.warn('无法保存 Evan 的偏好设置:', error.message);
    }
  }
  if (movementStyleChanged || settings.paused || settings.resting || (!settings.roaming&&!settings.manualWalking&&!yielding)) stopWalking();
  refreshAvoidance();
  publish();
  return saved;
}
function action(name) {
  if (!Object.hasOwn(labels, name)) return;
  change({ paused: false, resting: false, manualWalking: name==='walk' });
  win.webContents.send('pet:action', name);
}
function repositionPet() {
  const [x, y] = win.getPosition(), point = keepVisible({ x, y });
  if (point.x !== x || point.y !== y || Math.round(motion.x) !== x || Math.round(motion.y) !== y) {
    movePetWindow(point.x, point.y);
    resetMotion();
  } else {
    // A display notification can leave the window in place. Retain fractional
    // progress and only replan if the work area or protected rectangles changed.
    motion.step(0, false, currentArea(), protectedRects);
    refreshAvoidance();
  }
  publish(false);
}
function finishDesktopDrag() {
  if (!drag) return;
  const moved = drag.moved;
  drag = null;
  if (moved) { resetMotion(); savePosition(); }
  else refreshAvoidance();
  publish(false);
}
function showPet() {
  settings.visible=true;
  repositionPet();if(placeSafely())needsInitialPlacement=false;
  win.showInactive();refreshAvoidance();publish(false,true);
}
function hidePet() {
  stopWalking();settings.visible=false;
  refreshAvoidance();win.hide();publish(false);
}
function previewWalk() {
  if (!settings.paused && !settings.resting && !drag) action('walk');
}
function chooseMovementStyle(style) {
  if (!compareMovement || !Object.hasOwn(movementStyles, style)) return;
  change({ movementStyle: style }); previewWalk();
}
function panelRequest(event) {
  return panel && !panel.isDestroyed() && event.sender === panel.webContents &&
    event.senderFrame === panel.webContents.mainFrame;
}

function loginStatus() {
  if (!app.isPackaged || smoke || compareMovement || !['win32','darwin'].includes(process.platform))
    return { available: false, login: false };
  try {
    const state = app.getLoginItemSettings();
    return { available: true, login: state.openAtLogin, pending: state.status === 'requires-approval' };
  } catch {
    return { available: false, login: false };
  }
}

function options() {
  const { scale, frequency, roaming, bubbles } = settings;
  return { scale, frequency, roaming, bubbles, ...loginStatus() };
}

function updateOption(event, key, value) {
  if (!panelRequest(event)) return null;
  let error = '';
  if (key === 'login' && typeof value === 'boolean' && loginStatus().available) {
    try {
      app.setLoginItemSettings({ openAtLogin: value });
      const current = loginStatus();
      if (current.pending) error = '请在系统设置的登录项中允许 Evan。';
      else if (current.login !== value) error = '请在系统的启动项中检查 Evan。';
    } catch { error = '无法更新登录项，请检查系统设置。'; }
  } else if (['scale','frequency','roaming','bubbles'].includes(key) && validOption(key, value)) {
    if (drag && key === 'scale') error = '请先放下食祚君。';
    else if (!change({ [key]: value })) error = '这次已生效，但未能保存到本机。';
  } else error = '这项设置暂时不可用。';
  return { ...options(), error };
}

async function openSettings() {
  if (panel && !panel.isDestroyed()) {
    if (panel.isMinimized()) panel.restore();
    panel.show(); panel.focus();
    return panel;
  }
  const area = currentArea();
  const view = new BrowserWindow({
    width: Math.min(440,area.width), height: Math.min(550,area.height), useContentSize: true,
    title: '食祚君 · 陪伴设置', show: false, backgroundColor: '#fdfdfc', resizable: false,
    maximizable: false, fullscreenable: false, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname,'options-preload.cjs'),
      nodeIntegration: false, contextIsolation: true, sandbox: true }
  });
  panel = view;
  view.setMenu(null);
  view.webContents.setWindowOpenHandler(() => ({action:'deny'}));
  view.webContents.on('will-navigate', e => e.preventDefault());
  view.on('closed', () => { if (panel === view) panel = null; });
  view.on('focus', () => view.webContents.send('options:changed', options()));
  try {
    await view.loadFile(path.join(__dirname,'options.html'));
    if (!view.isDestroyed()) view.show();
  } catch (error) {
    if (!view.isDestroyed()) view.close();
    console.warn('无法打开陪伴设置',error.message);
  }
  return view;
}

function menu() {
  return Menu.buildFromTemplate([
    { label: '显示 Evan（只到空位）', click: showPet },
    ...(compareMovement ? [{ label: '移动方式对比', submenu: [
      ...Object.entries(movementStyles).map(([style, label]) => ({ label, type: 'radio',
        checked: settings.movementStyle === style, click: () => chooseMovementStyle(style) })),
      { type: 'separator' },
      { label: '持续观察走动', type: 'checkbox', checked: settings.observingMovement, click: item => {
        change({ observingMovement: item.checked, manualWalking:item.checked });
        if (item.checked) previewWalk();
      } }
    ] }, { type: 'separator' }] : []),
    { label: '做个动作', submenu: Object.entries(labels).map(([name, label]) => ({ label, click: () => action(name) })) },
    { label: '陪伴设置…', click: openSettings },
    { label: '偶尔自动散步', type: 'checkbox', checked: settings.roaming, click: item => change({ roaming: item.checked }) },
    { label: '暂停动画', type: 'checkbox', checked: settings.paused, click: item => change({ paused: item.checked }) },
    { label: '休息一会儿', type: 'checkbox', checked: settings.resting, click: item => change({ resting: item.checked, paused: false }) },
    { label: '回到屏幕右下角', click: () => {
      const area = screen.getPrimaryDisplay().workArea;
      const point = clampPosition({ x: area.x + area.width - petSize.width - 24, y: area.y + area.height - petSize.height }, area, petSize);
      stopWalking(); movePetWindow(point.x, point.y); resetMotion(); showPet(); savePosition(); action('idle');
    } },
    { type: 'separator' },
    { label: '隐藏 Evan', click: hidePet },
    { label: '退出 Evan', click: () => app.quit() }
  ]);
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) showPet(); });
  app.whenReady().then(async () => {
    stateFile = path.join(app.getPath('userData'), 'position.json');
    preferencesFile = path.join(app.getPath('userData'), 'preferences.json');
    try { Object.assign(settings, readPreferences(preferencesFile)); }
    catch (error) { console.warn('忽略无法读取的偏好设置:', error.message); }
    const area = screen.getPrimaryDisplay().workArea;
    petSize = sizeFor(settings.scale);
    let point = { x: area.x + area.width - petSize.width - 24, y: area.y + area.height - petSize.height };
    try { const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8')); if (validPosition(saved)) point = saved; }
    catch (error) { if (error.code !== 'ENOENT') console.warn('忽略无法读取的位置:', error.message); }
    win = new BrowserWindow({ ...petSize, ...keepVisible(point), frame: false, transparent: true, opacity: autoHidden ? 0 : 1,
      resizable: false, maximizable: false, fullscreenable: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false,
      show: false, acceptFirstMouse: true,
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
    });
    applyMousePolicy();
    const [initialX,initialY] = win.getPosition();
    motion = new FreeRoamMotion(clampPosition({x:initialX,y:initialY},currentArea(),petSize), settings.direction, Math.random, petSize);
    ipcMain.handle('pet:step', stepMotion);
    ipcMain.handle('options:read', event => panelRequest(event) ? options() : null);
    ipcMain.handle('options:set', updateOption);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    if (process.platform === 'darwin') { app.dock.hide(); win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); }
    for (const [channel, handler] of Object.entries({
      'pet:drag-start': () => {
        stopWalking();
        drag = { cursor: screen.getCursorScreenPoint(), bounds: win.getBounds() };
        refreshAvoidance(); passthrough = false; win.setIgnoreMouseEvents(false);publish(false);
      },
      'pet:drag-move': () => {
        if (!drag) return;
        if (!drag.moved && settings.manualWalking) change({ manualWalking: false });
        drag.moved = true;
        const cursor = screen.getCursorScreenPoint();
        const point = keepVisible({ x: drag.bounds.x + cursor.x - drag.cursor.x, y: drag.bounds.y + cursor.y - drag.cursor.y });
        movePetWindow(point.x, point.y); resetMotion();
      },
      'pet:drag-end': finishDesktopDrag,
      'pet:passthrough': (_event, value) => {
        if (typeof value === 'boolean') { rendererPassthrough = value; applyMousePolicy(); }
      },
      'pet:animation-available': (_event, value) => {
        if(typeof value==='boolean'&&value!==rendererCanAnimate) {
          rendererCanAnimate=value;if(!value)stopWalking();refreshAvoidance();publish(false);
        }
      },
      'pet:walk-finished': (_event, id) => {
        if (settings.manualWalking && settings.walkId === id && !settings.observingMovement)
          change({ manualWalking: false });
      },
      'pet:rest-finished': (_event, id) => {
        if (settings.resting && settings.restId === id) change({ resting: false });
      },
      'pet:stop': stopWalking,
      'pet:menu': () => menu().popup({ window: win })
    })) ipcMain.on(channel, (event, ...args) => {
      if (event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame) handler(event, ...args);
    });
    function refreshDisplays() {
      // The foreground process can stay unchanged while its logical bounds move.
      if (probeKnown && !smoke) protectedRects = foregroundBounds(physicalRects);
      repositionPet();
    }
    screen.on('display-added', refreshDisplays);
    screen.on('display-removed', refreshDisplays);
    screen.on('display-metrics-changed', refreshDisplays);
    win.webContents.on('render-process-gone',()=>{rendererCanAnimate=false;stopWalking();refreshAvoidance();});
    win.on('show', () => {settings.visible=true;refreshAvoidance();publish(false);});
    win.on('hide', () => {
      // macOS also emits hide when merely occluded; keep the animation ready to reappear.
      if (process.platform !== 'darwin' || app.isHidden() || win.isMinimized()) {
        settings.visible=false;refreshAvoidance();publish(false);
      }
    });
    win.on('blur', finishDesktopDrag);
    win.on('close', () => { savePosition(); panel?.close(); });
    await win.loadFile(path.join(__dirname, 'index.html'));
    let readCursor = () => screen.getCursorScreenPoint();
    let lastCursorX, lastCursorY;
    // Hover must still reach the pixel hit test when the native window ignores mouse events.
    let cursorTimer;
    function pollCursor() {
      let point = null;
      if (settings.visible && !autoHidden && !yielding && !drag) {
        const cursor = readCursor(), bounds = win.getContentBounds();
        const x = cursor.x - bounds.x, y = cursor.y - bounds.y;
        if (x >= 0 && y >= 0 && x < bounds.width && y < bounds.height) point = { x, y };
      }
      if (point?.x !== lastCursorX || point?.y !== lastCursorY) {
        lastCursorX = point?.x; lastCursorY = point?.y;
        win.webContents.send('pet:cursor', point);
      }
      cursorTimer = setTimeout(pollCursor, point ? 16 : autoHidden ? 100 : 40);
    }
    pollCursor();
    win.once('closed', () => clearTimeout(cursorTimer));
    if (!smoke) startForegroundProbe();
    else if(process.argv.includes('--check-foreground-probe')) {
      const ready=await Promise.race([startForegroundProbe(),new Promise(resolve=>setTimeout(()=>resolve(false),8000))]);
      stopForegroundProbe();
      if(!ready) throw Error('Foreground geometry probe did not produce a valid sample');
      useProtectedRects([]);console.log('Native foreground geometry probe passed:',process.platform);
    }
    win.showInactive();
    publish(false);
    if (smoke) {
      win.webContents.debugger.attach('1.3');
      const setReducedMotion = reduce => win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }]
      });
      const runSmoke=process.argv.includes('--profile-v16')?require('./performance-smoke.cjs'):require('./smoke.cjs');
      await runSmoke({ win, app, openSettings, preferencesFile, action, change, settings, hidePet, showPet, motion, screen, setReducedMotion, movePetWindow,
        getMotionDiagnostics,resetMotionDiagnostics,
        setCursorPoint: point => { readCursor = () => point; },
        getPassthrough: () => passthrough, setProtectedRects: rects => {
          useProtectedRects(rects);
        }, getAutoHidden: () => autoHidden, getYielding: () => yielding });
      return;
    }
    tray = new Tray(path.join(__dirname, '../assets/tray.png')); tray.setToolTip('Evan');
    tray.on('click', showPet); tray.on('right-click', () => tray.setContextMenu(menu()));
    tray.setContextMenu(menu());
  }).catch(error => { console.error(error); app.exit(1); });
}
app.on('window-all-closed', () => app.quit());
