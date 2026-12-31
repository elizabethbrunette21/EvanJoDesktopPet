const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { readPreferences, writePreferences } = require('../src/preferences.cjs');

const companion = { scale: 1, frequency: 'normal', bubbles: true };

function directory(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evan-preferences-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('首次启动使用默认偏好；读取不会提前创建文件', t => {
  const file = path.join(directory(t), 'preferences.json');
  assert.deepEqual(readPreferences(file), { ...companion,  roaming: false, paused: false });
  assert.equal(fs.existsSync(file), false);
});

test('重新加载保留走动与暂停，临时状态不写入偏好', t => {
  const file = path.join(directory(t), 'nested', 'preferences.json');
  writePreferences(file, { roaming: false, paused: true, resting: true, visible: false, direction: -1,
    movementStyle: 'legs', observingMovement: true });
  assert.deepEqual(readPreferences(file), { ...companion,  roaming: false, paused: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { ...companion, version:2, roaming: false, paused: true });
  writePreferences(file, { roaming: true, paused: false });
  assert.deepEqual(readPreferences(file), { ...companion,  roaming: true, paused: false });
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['preferences.json']);
});

test('旧版默认走动迁移为原地陪伴，用户重新勾选后才跨重启保留',t=>{
  const file=path.join(directory(t),'preferences.json');
  fs.writeFileSync(file,JSON.stringify({roaming:true,paused:true}));
  assert.deepEqual(readPreferences(file), { ...companion, roaming:false,paused:true});
  writePreferences(file,{roaming:true,paused:false});
  assert.deepEqual(readPreferences(file), { ...companion, roaming:true,paused:false});
});

test('损坏或错误类型的设置回到安全默认值，保留其他有效布尔值', t => {
  const file = path.join(directory(t), 'preferences.json');
  for (const value of ['{broken', 'null', '[]', 'false', '42']) {
    fs.writeFileSync(file, value);
    assert.deepEqual(readPreferences(file), { ...companion,  roaming: false, paused: false });
    assert.equal(fs.readFileSync(file, 'utf8'), value);
  }
  fs.writeFileSync(file, JSON.stringify({ roaming: false, paused: 'false' }));
  assert.deepEqual(readPreferences(file), { ...companion,  roaming: false, paused: false });
  fs.writeFileSync(file, JSON.stringify({ roaming: 0, paused: true }));
  assert.deepEqual(readPreferences(file), { ...companion,  roaming: false, paused: true });
});

test('原子替换失败时原设置仍完整，临时文件会清理', t => {
  const dir = directory(t), file = path.join(dir, 'preferences.json');
  writePreferences(file, { roaming: false, paused: true });
  const before = fs.readFileSync(file, 'utf8');
  t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('disk unavailable'), { code: 'EACCES' }); });
  assert.throws(() => writePreferences(file, { roaming: true, paused: false }), /disk unavailable/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  assert.deepEqual(fs.readdirSync(dir), ['preferences.json']);
});

test('smoke与移动对比在单实例锁之前隔离配置与缓存，正常启动不改写真实路径', t => {
  const dir = directory(t), realProfile = path.join(dir, 'real-profile');
  fs.mkdirSync(realProfile);
  const sentinel = path.join(realProfile, 'preferences.json');
  fs.writeFileSync(sentinel, '{"roaming":false,"paused":true}');
  const filename = path.resolve(__dirname, '../src/main.cjs');
  const code = fs.readFileSync(filename, 'utf8'), requireMain = createRequire(filename);
  const execute = (...flags) => {
    const paths = { temp: dir, userData: realProfile, sessionData: realProfile };
    let atLock;
    const app = {
      getPath: key => paths[key], setPath: (key, value) => { paths[key] = value; },
      requestSingleInstanceLock: () => { atLock = { ...paths }; return false; }, quit() {}, on() {}
    };
    vm.runInNewContext(code, {
      require: name => name === 'electron' ? { app } : requireMain(name),
      process: { argv: ['electron', '.', ...flags] }, console
    }, { filename });
    return atLock;
  };
  const normal = execute(), first = execute('--smoke-test'), second = execute('--smoke-test');
  const comparison = execute('--compare-movement');
  assert.equal(normal.userData, realProfile); assert.equal(normal.sessionData, realProfile);
  assert.notEqual(first.userData, realProfile); assert.notEqual(second.userData, first.userData);
  assert.equal(first.sessionData, first.userData); assert.ok(fs.existsSync(first.userData));
  assert.notEqual(comparison.userData, realProfile); assert.notEqual(comparison.userData, first.userData);
  assert.equal(comparison.sessionData, comparison.userData); assert.ok(fs.existsSync(comparison.userData));
  assert.equal(fs.readFileSync(sentinel, 'utf8'), '{"roaming":false,"paused":true}');
});

test('旧版偏好保留，新版大小、活跃度、气泡按白名单持久化，系统启动项独立', t => {
  const file = path.join(directory(t),'preferences.json');
  fs.writeFileSync(file, JSON.stringify({version:2,roaming:true,paused:false}));
  const previous = readPreferences(file);
  assert.deepEqual(previous,{...companion,roaming:true,paused:false});
  const options = {...previous,scale:1.25,frequency:'quiet',bubbles:false};
  writePreferences(file,{...options,login:true,debug:true});
  assert.deepEqual(readPreferences(file),options);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)),{version:2,...options});
  fs.writeFileSync(file,JSON.stringify({...options,version:2,scale:3,frequency:'fast',bubbles:0}));
  assert.deepEqual(readPreferences(file),previous);
});

test('安装后的登录开关仅接受设置主页面指令，检查系统回读并提示授权失败', () => {
  const filename = path.resolve(__dirname, '../src/main.cjs');
  const code = fs.readFileSync(filename, 'utf8'), requireMain = createRequire(filename);
  for (const platform of ['darwin', 'win32']) {
    let login = false, writes = 0, pending = false;
    const app = {
      isPackaged: true, requestSingleInstanceLock: () => false, quit() {}, on() {},
      getLoginItemSettings: () => ({openAtLogin: login, status: pending ? 'requires-approval' : undefined}),
      setLoginItemSettings: ({openAtLogin}) => { writes++; login = openAtLogin; }
    };
    const sender = { mainFrame: {} };
    const set = vm.runInNewContext(code + '\npanel = testPanel; updateOption;', {
      require: name => name === 'electron' ? {app} : requireMain(name),
      process: { argv: ['Evan'], platform }, console,
      testPanel: {webContents: sender, isDestroyed: () => false}
    }, {filename});
    const event = { sender, senderFrame: sender.mainFrame };
    assert.equal(set({...event, senderFrame: {}}, 'login', true), null);
    assert.equal(set({...event, sender: {}}, 'login', true), null);
    assert.ok(set(event, 'login', 'yes').error);
    assert.equal(writes, 0);
    assert.equal(set(event, 'login', true).login, true);
    assert.equal(set(event, 'login', false).login, false);
    assert.equal(writes, 2);
    pending = true;
    assert.match(set(event, 'login', true).error, /允许/);
    pending = false;
    const read = app.getLoginItemSettings;
    for (const value of [false, true]) {
      let reads = 0;
      app.getLoginItemSettings = () => {
        if (++reads !== 2) return read();
        if (value) return {};
        throw new Error('temporarily unavailable');
      };
      const result = set(event, 'login', value);
      assert.equal(reads, 2);
      assert.equal(result.available, false);
      assert.equal(result.unreadable, true);
      assert.match(result.error, /无法确认/);
    }
    if (platform === 'win32') {
      app.getLoginItemSettings = () => ({openAtLogin:true, executableWillLaunchAtLogin:false});
      const disabled = set(event, 'login', true);
      assert.equal(disabled.login, false);
      assert.match(disabled.error, /允许/);
    }
    app.getLoginItemSettings = read;
    app.setLoginItemSettings = () => { throw new Error('denied'); };
    assert.match(set(event, 'login', false).error, /无法更新/);
    app.getLoginItemSettings = () => { throw new Error('unavailable'); };
    assert.equal(set(event, 'login', false).available, false);
  }
});
