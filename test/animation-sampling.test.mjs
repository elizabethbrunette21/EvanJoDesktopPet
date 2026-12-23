import test from 'node:test';
import assert from 'node:assert/strict';
import { SpritePlayer } from '../src/sprites.mjs';
import { CLIPS, frameAt, grabAmountAt } from '../src/motion.mjs';

test('每个时间点只取一张完整原画，敲锣保留击中节奏', () => {
  for (const [name, clip] of Object.entries(CLIPS)) {
    const duration = clip.fps ? 1 / clip.fps : clip.seconds / clip.frames.length;
    if (!Number.isFinite(duration)) {
      assert.equal(frameAt(name, 100), clip.frames[0]);
      continue;
    }
    for (let i = 0; i < clip.frames.length; i++) {
      assert.equal(frameAt(name, i * duration + 1e-8), clip.frames[i], name);
      assert.equal(frameAt(name, (i + 1) * duration - 1e-8), clip.frames[i], name);
    }
    assert.equal(frameAt(name, duration * clip.frames.length + 1e-8), clip.fps ? clip.frames[0] : clip.frames.at(-1));
  }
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

test('切换、中断和转身每帧只画一个不透明姿势，起身顺序与坐下相反', () => {
  const p = Object.create(SpritePlayer.prototype);
  const poses = [];
  p.frames = 0;
  p.ctx = { clearRect() {} };
  p.drawPose = (pose, alpha) => {
    assert.equal(alpha, 1);
    poses.push(pose.index);
  };
  for (const [name, clip] of Object.entries(CLIPS)) {
    for (let i = 0; i < 50; i++) {
      const before = poses.length;
      const t = i / 50 * (Number.isFinite(clip.seconds) ? clip.seconds : 1);
      p.draw(name, t, t, i < 20 ? -1 : 1);
      assert.equal(poses.length, before + 1, name);
    }
  }
  poses.length = 0;
  for (const travel of [{}, {waking:true}, {responsePhase:'wake'}, {responsePhase:'settle'}]) {
    for (const t of [0, travel.responsePhase ? .51 : 2.2]) p.draw('sit', t, t, 1, false, travel);
  }
  assert.deepEqual(poses, [0,1, 1,0, 1,0, 0,1]);
});
