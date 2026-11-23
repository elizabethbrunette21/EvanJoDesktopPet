import test from 'node:test';
import assert from 'node:assert/strict';
import { CLIPS, frameBlendAt, grabAmountAt } from '../src/motion.mjs';

test('姿势采样在关键帧边界连续，敲锣保留击中节奏', () => {
  for (const name of Object.keys(CLIPS)) {
    const clip = CLIPS[name], duration = clip.fps ? 1/clip.fps : clip.seconds/clip.frames.length;
    if (!Number.isFinite(duration)) continue;
    const end = frameBlendAt(name, duration-1e-8), next = frameBlendAt(name, duration);
    assert.deepEqual(end.to, next.from, name);
    assert.ok(end.amount > .999, name); assert.equal(next.amount, 0, name);
  }
  assert.equal(frameBlendAt('gong', .05).amount, 0);
  assert.ok(frameBlendAt('gong', 1/6-.025).amount > 0);
  assert.ok(frameBlendAt('skullStaff', .25).amount > .49);
});
test('静态模式及无限悬空动作不生成无效过渡', () => {
  for (const name of Object.keys(CLIPS)) {
    const frame = frameBlendAt(name, 100, true);
    assert.equal(frame.amount, 0); assert.deepEqual(frame.from, CLIPS[name].frames[0]);
  }
  assert.equal(frameBlendAt('dragged', 100).amount, 0);
});

test('拖起、提前放手和落地时重新抓起都从当前高度衔接', () => {
  const pickup = { start: 0, from: 0, held: true };
  assert.equal(grabAmountAt(pickup, 0), 0);
  assert.equal(grabAmountAt(pickup, .16), 1);
  const release = { start: .08, from: grabAmountAt(pickup, .08), held: false };
  assert.equal(release.from, .5);
  assert.equal(grabAmountAt(release, .08), release.from);
  assert.ok(Math.abs(grabAmountAt(release, .20) - .25) < 1e-12);
  assert.equal(grabAmountAt(release, .32), 0);
  const regrab = { start: .20, from: grabAmountAt(release, .20), held: true };
  assert.equal(grabAmountAt(regrab, .20), regrab.from);
  assert.equal(grabAmountAt(regrab, .37), 1);
});
