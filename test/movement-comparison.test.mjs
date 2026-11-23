import test from 'node:test';
import assert from 'node:assert/strict';
import { comparisonLegPose, comparisonWingPose, drawMovementComparison } from '../src/movement-comparison.mjs';

test('A移动只轻摆翅尖，腿在所有相位和速度下都不动', () => {
  for (let phase = 0; phase < Math.PI * 4; phase += .1) {
    for (const strength of [0, .3, 1]) for (const side of [0, 1]) {
      assert.deepEqual(comparisonLegPose('wings', phase, side, strength), { x: 0, y: 0, angle: 0 });
    }
  }
  assert.notEqual(comparisonWingPose('wings', .9, 0), comparisonWingPose('wings', 0, 0));
});

test('B两条整腿保持小幅外张，不会周期性内夹，只有轻微交替抬落', () => {
  const initialLeft = comparisonLegPose('legs', 0, 0, 1), initialRight = comparisonLegPose('legs', 0, 1, 1);
  for (let phase = 0; phase < Math.PI * 4; phase += .01) {
    const left = comparisonLegPose('legs', phase, 0, 1), right = comparisonLegPose('legs', phase, 1, 1);
    assert.ok(left.angle > 0 && left.angle <= .05 && right.angle < 0 && right.angle >= -.05);
    assert.equal(left.angle, initialLeft.angle); assert.equal(right.angle, initialRight.angle);
    assert.equal(left.x, initialLeft.x); assert.equal(right.x, initialRight.x);
    assert.equal(left.x, 0); assert.equal(right.x, 0);
    assert.ok(left.y >= -.16 && left.y <= 0 && right.y >= -.16 && right.y <= 0);
    assert.ok(left.y === 0 || right.y === 0);
    assert.ok(Math.abs(left.y - comparisonLegPose('legs', phase + .01, 0, 1).y) < .001);
  }
  const stopped = comparisonLegPose('legs', 2, 0, 0);
  assert.equal(stopped.x, 0); assert.equal(stopped.y, 0); assert.equal(stopped.angle, 0);
});

test('A和B都只绘制原有两翅两腿与身体，图层宽高恒定，不加入脚或缩放剪切', () => {
  const layer = (width, height, x) => ({ image: { width, height }, x, y: 1100, pivotX: 25, pivotY: 12 });
  const layers = { body: { width: 946, height: 1247 }, wings: [layer(302, 98, 56), layer(284, 97, 595)],
    legs: [layer(58, 84, 364), layer(63, 124, 509)] };
  const original = structuredClone(layers);
  for (const style of ['wings', 'legs']) for (let phase = 0; phase < Math.PI * 4; phase += .1) {
    const calls = [];
    const ctx = { save() {}, restore() {}, translate() {}, rotate() {}, drawImage(...args) { calls.push(args); } };
    drawMovementComparison(ctx, layers, 946, 1247, phase, 1, .9, style);
    assert.deepEqual(calls.map(c => c[0]), [...layers.wings.map(l => l.image), ...layers.legs.map(l => l.image), layers.body]);
    assert.deepEqual(calls.slice(0, 4).map(c => c.slice(3)), [[302, 98], [284, 97], [58, 84], [63, 124]]);
  }
  assert.deepEqual(layers, original);
});
