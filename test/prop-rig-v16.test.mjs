import test from 'node:test';
import assert from 'node:assert/strict';
import { staffAngleAt } from '../src/prop-rig-v16.mjs';

test('持杆微摆限幅且循环首尾连续', () => {
  for (let t = 0; t < 10; t += .01) assert.ok(Math.abs(staffAngleAt(t)) <= .012);
  assert.equal(staffAngleAt(0), 0);
  assert.ok(Math.abs(staffAngleAt(3.8)) < 1e-8);
  assert.equal(staffAngleAt(NaN), 0);
});
