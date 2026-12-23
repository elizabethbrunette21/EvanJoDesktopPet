const test = require('node:test');
const assert = require('node:assert/strict');
const { SIZE, clampPosition, validPosition, intersectRect, splitScreenRect, cornerRoamingArea, insideRoamingArea, DesktopMotion, WALK_SPEED } = require('../src/position.cjs');

test('跨屏窗口按物理显示器拆分，负坐标和相接边缘不产生虚假覆盖',()=>{
  const window={x:-200,y:50,width:500,height:400};
  assert.deepEqual(intersectRect(window,{x:-1920,y:0,width:1920,height:1080}),{x:-200,y:50,width:200,height:400});
  assert.deepEqual(intersectRect(window,{x:0,y:0,width:2880,height:1800}),{x:0,y:50,width:300,height:400});
  assert.equal(intersectRect(window,{x:300,y:0,width:100,height:100}),null);
  assert.equal(intersectRect(window,{x:0,y:450,width:100,height:100}),null);
});

test('屏幕拔出后恢复到可见区域，支持负坐标副屏', () => {
  const area = { x: -1920, y: -100, width: 1920, height: 1080 };
  assert.deepEqual(clampPosition({ x: 5000, y: 5000 }, area), { x: -SIZE.width, y: area.y + area.height - SIZE.height });
  assert.deepEqual(clampPosition({ x: -5000, y: -5000 }, area), { x: -1920, y: -100 });
  assert.deepEqual(clampPosition({ x: -800, y: 20 }, area), { x: -800, y: 20 });
});
test('屏幕小于窗口时仍保留左上角可见', () => {
  assert.deepEqual(clampPosition({ x: 999, y: 999 }, { x: 10, y: 20, width: 100, height: 100 }), { x: 10, y: 20 });
});
test('损坏的位置数据不用于窗口坐标', () => {
  for (const value of [null, {}, { x: '1', y: 2 }, { x: Infinity, y: 0 }, { x: 1e20, y: 0 }, { x: 1.5, y: 0 }]) assert.equal(validPosition(value), false);
  assert.equal(validPosition({ x: -100, y: 0 }), true);
});

test('左右角落各留边距并只走小范围，整只角色不穿过屏幕中线', () => {
  const area = { x: 100, y: 20, width: 1440, height: 900 };
  const left = cornerRoamingArea({ x: 120 }, area);
  const right = cornerRoamingArea({ x: 1300 }, area);
  assert.deepEqual(left, { x: 116, width: SIZE.width + 88 });
  assert.deepEqual(right, { x: 100 + 1440 - SIZE.width - 16 - 88, width: SIZE.width + 88 });
  assert.ok(left.x + left.width <= area.x + area.width / 2);
  assert.ok(right.x >= area.x + area.width / 2);
  assert.deepEqual(cornerRoamingArea({ x: area.x + (area.width - SIZE.width) / 2 }, area), left);
  for (const lane of [left, right]) {
    const m = new DesktopMotion(lane.x + 44, 1);
    let turned = false;
    for (let i = 0; i < 1200; i++) {
      const s = m.step(1/60, true, lane);
      assert.ok(s.x >= lane.x && s.x <= lane.x + 88);
      turned ||= s.turning;
    }
    assert.ok(turned);
  }
});

test('角落范围使用副屏负坐标和传入的窗口尺寸', () => {
  const area = { x: -1920, y: -100, width: 1920, height: 1080 };
  assert.deepEqual(cornerRoamingArea({ x: -1900 }, area), { x: -1904, width: 296 });
  assert.deepEqual(cornerRoamingArea({ x: -220 }, area), { x: -312, width: 296 });
  assert.deepEqual(cornerRoamingArea({ x: -1900 }, area, { width: 100, height: 100 }), { x: -1904, width: 188 });
});

test('窄屏收起边距及行走距离，极小屏遵循位置钳制约定', () => {
  for (const width of [0, 100, SIZE.width, 400, 416, 420, 440, 448]) {
    const area = { x: -300, y: 20, width, height: 100 };
    for (const x of [-1000, 1000]) {
      const lane = cornerRoamingArea({ x }, area);
      assert.equal(lane.width, SIZE.width);
      assert.ok(lane.x >= area.x && lane.x <= area.x + Math.max(0, width - SIZE.width));
      assert.deepEqual(clampPosition({ x: lane.x, y: 999 }, area), { x: lane.x, y: area.y });
      const m = new DesktopMotion(lane.x, 1);
      assert.equal(m.step(.05, true, lane).speed, 0);
      if (width >= SIZE.width * 2) {
        if (x < area.x) assert.ok(lane.x + SIZE.width <= area.x + width / 2);
        else assert.ok(lane.x >= area.x + width / 2);
      }
    }
  }
  const area = { x: 10, y: 20, width: 501, height: 600 };
  for (const x of [0, 1000]) {
    const lane = cornerRoamingArea({ x }, area);
    assert.ok(Number.isInteger(lane.x) && Number.isInteger(lane.width));
    assert.ok(lane.width - SIZE.width > 0 && lane.width - SIZE.width <= 88);
    const max = lane.x + lane.width - SIZE.width;
    assert.equal(clampPosition({ x: lane.x, y: 20 }, area).x, lane.x);
    assert.equal(clampPosition({ x: max, y: 20 }, area).x, max);
  }
});

test('放下位置按横向角落范围判断，允许两像素边界误差', () => {
  const lane = { x: -312, width: 296 };
  for (const x of [-314, -312, -250, -224, -222]) assert.equal(insideRoamingArea({ x, y: 999 }, lane), true);
  for (const x of [-314.1, -221.9, 0, NaN, Infinity, '0']) assert.equal(insideRoamingArea({ x }, lane), false);
  assert.equal(insideRoamingArea(null, lane), false);
  assert.equal(insideRoamingArea({ x: 90 }, { x: 0, width: 188 }, { width: 100 }), true);
  assert.equal(insideRoamingArea({ x: 91 }, { x: 0, width: 188 }, { width: 100 }), false);
  assert.equal(insideRoamingArea({ x: 12 }, { x: 10, width: 100 }), true);
});

test('连续起步和刹停，保留小数位移补偿，步态距离与位移一致', () => {
  const m = new DesktopMotion(500, 1), area = { x: 0, width: 3000 };
  const first = m.step(1/60, true, area);
  assert.ok(first.speed > 0 && first.speed < WALK_SPEED);
  let s;
  for (let i = 0; i < 60; i++) s = m.step(1/60, true, area);
  assert.equal(s.speed, WALK_SPEED);
  assert.ok(Math.abs(s.distance - (s.x - 500)) < 1e-8);
  assert.ok(Math.abs(s.offsetX) <= .5 && s.offsetX !== 0);
  const stopping = m.step(1/60, false, area);
  assert.ok(stopping.speed > 0 && stopping.speed < WALK_SPEED);
  for (let i = 0; i < 40; i++) s = m.step(1/60, false, area);
  assert.equal(s.speed, 0);
  assert.equal(m.step(1/60, false, area).x, s.x);
});
test('负坐标屏幕边缘先停下再连续转向，绝不越界', () => {
  const area = { x: -1920, width: 1920 }, m = new DesktopMotion(-275, 1);
  let sawTurn = false, sawOpposite = false, previousFacing = 1;
  for (let i = 0; i < 240; i++) {
    const s = m.step(1/60, true, area);
    assert.ok(s.x >= -1920 && s.x <= -SIZE.width);
    assert.ok(Math.abs(s.facing - previousFacing) < .12);
    if (s.turning) { sawTurn = true; assert.equal(s.speed, 0); }
    if (s.direction === -1 && s.speed > 5) sawOpposite = true;
    previousFacing = s.facing;
  }
  assert.ok(sawTurn && sawOpposite);
});
test('高低刷新率位移相近；暂停后无补跑；拖动后重置原点', () => {
  const area = { x: 0, width: 3000 };
  const run = rate => { const m = new DesktopMotion(500, 1); for (let i = 0; i < rate * 2; i++) m.step(1/rate, true, area); return m; };
  assert.ok(Math.abs(run(30).x - run(120).x) < .12);
  const m = run(60), before = m.x;
  m.step(10, true, area); assert.ok(m.x - before <= WALK_SPEED * .05);
  const snapshot = m.snapshot(); m.step(NaN, true, area); assert.deepEqual(m.snapshot(), snapshot);
  m.reset(100); assert.equal(m.snapshot().offsetX, 0); assert.equal(m.snapshot().speed, 0);
  const tiny = m.step(.02, true, { x: 10, width: 100 }); assert.equal(tiny.x, 10); assert.equal(tiny.speed, 0);
});

test('转身中停止移动会落定朝向，不会把休息动作卡成侧身走路', () => {
  const m = new DesktopMotion(1000 - SIZE.width, 1), area = { x: 0, width: 1000 };
  m.step(.01, true, area); m.step(.25, true, area);
  assert.equal(m.snapshot().turning, true);
  m.stop();
  assert.equal(m.snapshot().turning, false); assert.equal(m.snapshot().speed, 0);
  assert.equal(Math.abs(m.snapshot().facing), 1);
  const x = m.x; m.step(.02, false, area); assert.equal(m.x, x);
});

test('跨屏的物理窗口按显示器分片再换算，拔除负坐标屏后不残留保护区', () => {
  for (const scale of [1, 1.25, 1.5, 2]) {
    const left = { bounds: { x: -1280, y: 0, width: 1280, height: 800 } };
    const right = { bounds: { x: 0, y: 0, width: 1440, height: 900 } };
    const physical = { x: -200 * scale, y: 100 * scale, width: 200 * scale + 600, height: 400 * scale };
    const convert = (r, factor) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v * factor]));
    const clip = displays => splitScreenRect(physical, displays,
      r => convert(r, r.x < 0 ? scale : 2),
      r => {
        assert.ok(r.x >= 0 || r.x + r.width <= 0);
        return convert(r, r.x < 0 ? 1 / scale : .5);
      });
    const rightPart = { x: 0, y: 50 * scale, width: 300, height: 200 * scale };
    assert.deepEqual(clip([left, right]), [{ x: -200, y: 100, width: 200, height: 400 }, rightPart]);
    assert.deepEqual(clip([right]), [rightPart]);
    assert.deepEqual(clampPosition({ x: -680, y: 250 }, right.bounds), { x: 0, y: 250 });
  }
});
