import test from 'node:test';
import assert from 'node:assert/strict';
import { MotionStepper } from '../src/motion-step.mjs';

const settle = () => new Promise(resolve => setImmediate(resolve));
test('慢移动回包不阻塞绘制、不堆积请求；长停顿不追赶跳跃', async () => {
  let finish; const calls = [], applied = [];
  const stepper = new MotionStepper((delta, walking) => {
    calls.push([delta, walking]); return new Promise(resolve => { finish = resolve; });
  }, result => applied.push(result), assert.fail);
  for (let i = 0; i < 120; i++) stepper.request(1/60, true);
  await settle(); assert.equal(calls.length, 1);
  finish({ x: 1 }); await settle(); assert.deepEqual(applied, [{ x: 1 }]);
  stepper.request(1/60, true); await settle();
  assert.equal(calls.length, 2); assert.equal(calls[1][0], .05);
  finish({ x: 2 }); await settle();
});
test('暂停、拖动、换动作后丢弃旧回包，并保持最多一条在途请求', async () => {
  let finish; let calls = 0; const applied = [];
  const stepper = new MotionStepper(() => { calls++; return new Promise(resolve => { finish = resolve; }); },
    result => applied.push(result), assert.fail);
  stepper.request(.016, true); await settle(); stepper.reset(); stepper.request(.016, false);
  assert.equal(calls, 1); finish({ stale: true }); await settle(); assert.deepEqual(applied, []);
  stepper.request(.016, false); await settle(); assert.equal(calls, 2);
  finish({ current: true }); await settle(); assert.deepEqual(applied, [{ current: true }]);
});
test('只报告当前请求的失败，旧状态的迟到错误不会中断新状态', async () => {
  let fail; const errors=[];
  const stepper=new MotionStepper(()=>new Promise((_resolve,reject)=>{fail=reject;}),assert.fail,error=>errors.push(error));
  stepper.request(.016,true);await settle();stepper.reset();fail(new Error('stale'));await settle();
  assert.equal(errors.length,0);
  stepper.request(.016,true);await settle();fail(new Error('current'));await settle();
  assert.equal(errors.length,1);assert.equal(errors[0].message,'current');assert.equal(stepper.inFlight,false);
});
