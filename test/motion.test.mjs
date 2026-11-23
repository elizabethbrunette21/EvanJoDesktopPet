import test from 'node:test';
import assert from 'node:assert/strict';
import { Behavior, CLIPS, frameAt } from '../src/motion.mjs';
import { SHEETS } from '../src/sprites.mjs';
const advance = (b, seconds) => { for (let i = 0; i < seconds * 100; i++) b.tick(.01); };

test('所有手动动作保留有效帧；行走使用已认可的完整双腿', () => {
  assert.equal(Object.hasOwn(CLIPS, 'happy'), false);
  assert.equal(Object.hasOwn(CLIPS, 'talk'), false);
  for (const [name, clip] of Object.entries(CLIPS)) {
    for (const f of clip.frames) { const s = SHEETS[f.sheet]; assert.ok(f.index >= 0 && f.index < s.rows * s.columns, name); }
    assert.ok(frameAt(name, 0));
    const b = new Behavior();
    assert.equal(b.play(name), true);
    assert.equal(b.current, name);
  }
  assert.equal(frameAt('walk', .7).index, 0); assert.equal(frameAt('walk', 9).index, 0);
  assert.equal(frameAt('gong', .5).index, 3); assert.equal(frameAt('gong', 4/6).index, 0);
  assert.equal(frameAt('skullStaff', 1.5).index, 3); assert.equal(frameAt('skullStaff', 2).index, 0);
  const b = new Behavior();
  b.play('dragged'); advance(b, 30); assert.equal(b.current, 'dragged');
  b.play('hop'); advance(b, 1); assert.equal(b.current, 'idle');
  assert.equal(b.play('__proto__'), false);
});

test('默认原地陪伴：长期待机和眨眼，偶尔道具或睡眠，绝不自行散步', () => {
  const b = new Behavior(() => .5), visited = new Set();
  assert.equal(b.allowRoaming, false);
  advance(b, 7.9); assert.equal(b.current, 'idle');
  advance(b, .2); assert.equal(b.current, 'blink');
  let quiet = 0;
  for (let i = 0; i < 60000; i++) {
    b.tick(.01); visited.add(b.current);
    assert.notEqual(b.current, 'walk');
    if (['idle', 'blink'].includes(b.current)) quiet += .01;
  }
  assert.ok(quiet > 540, '至少九成时间应为安静待机或眨眼');
  for (const name of ['gong', 'skullStaff', 'sleep']) assert.ok(visited.has(name), name);
  for (const name of ['hop', 'float', 'turn', 'wave']) assert.equal(visited.has(name), false, name);
});

test('只有主动开启漫游才低频散步，每次约三秒', () => {
  for (const random of [0, .5, .999]) {
    const b = new Behavior(() => random);
    b.setRoaming(true);
    const walks = []; let elapsed = 0, wasWalking = false, walkTime = 0;
    for (let i = 0; i < 60000; i++) {
      b.tick(.01); elapsed += .01;
      if (b.current === 'walk') {
        walkTime += .01;
        if (!wasWalking) walks.push(elapsed);
      }
      wasWalking = b.current === 'walk';
    }
    assert.ok(walks[0] >= 60 && walks[0] <= 120, String(walks[0]));
    assert.ok(walks.length >= 4 && walks.length <= 10);
    for (let i = 1; i < walks.length; i++) assert.ok(walks[i] - walks[i - 1] >= 60);
    assert.ok(walkTime < 30, '十分钟内的散步总时长应低于半分钟');
    assert.equal(CLIPS.walk.seconds, 3);
  }
});

test('关闭漫游会停止自动散步，手动散步仍可单次执行', () => {
  const b = new Behavior(() => 0);
  b.setRoaming(true);
  for (let i = 0; i < 12000 && b.current !== 'walk'; i++) b.tick(.01);
  assert.equal(b.current, 'walk'); assert.equal(b.autoWalking, true);
  b.setRoaming(false); assert.equal(b.current, 'idle');
  advance(b, 120); assert.notEqual(b.current, 'walk');
  assert.equal(b.play('walk'), true);
  b.setRoaming(false); assert.equal(b.current, 'walk');
  advance(b, 3.1); assert.equal(b.current, 'idle');
  const visited = new Set();
  for (let i = 0; i < 12000; i++) { b.tick(.01); visited.add(b.current); }
  assert.equal(visited.has('walk'), false);
});

test('挥手、眨眼、手动睡眠后不会自动插入走路', () => {
  for (const name of ['wave', 'blink', 'sleep']) {
    const b = new Behavior(() => .5); b.play(name);
    const visited = new Set();
    for (let i = 0; i < 3000; i++) { b.tick(.01); visited.add(b.current); }
    assert.equal(visited.has('walk'), false, name);
    assert.equal(visited.has('idle'), true, name);
  }
});

test('不同刷新频率保持相同动作进度，切换时保留余下时间', () => {
  const slow = new Behavior(() => .5), fast = new Behavior(() => .5);
  for (let i = 0; i < 1287; i++) slow.tick(.05);
  for (let i = 0; i < 6435; i++) fast.tick(.01);
  assert.equal(slow.current, fast.current);
  assert.ok(Math.abs(slow.elapsed - fast.elapsed) < 1e-8);
  const b = new Behavior();
  b.play('hop'); b.tick(.25); b.tick(.25); b.tick(.25); b.tick(.25);
  assert.equal(b.current, 'idle'); assert.ok(Math.abs(b.elapsed - .1) < 1e-8);
  const before = b.elapsed; b.tick(NaN); b.tick(Infinity); b.tick(-1); assert.equal(b.elapsed, before);
  b.tick(60); assert.ok(Math.abs(b.elapsed - before - .25) < 1e-8);
});

test('暂停、减弱动态效果、休息、醒来均可恢复', () => {
  const b = new Behavior(); b.play('walk'); b.paused = true; advance(b, 10); assert.equal(b.elapsed, 0);
  assert.equal(b.time, 0);
  b.paused = false; b.reduced = true; advance(b, 10); assert.equal(b.elapsed, 0);
  assert.equal(b.time, 0);
  b.reduced = false; b.setRest(true); advance(b, 20); assert.equal(b.current, 'sleep'); assert.ok(b.elapsed <= 3);
  b.setRest(false); assert.equal(b.current, 'stretch'); advance(b, 3); assert.equal(b.current, 'idle');
});
