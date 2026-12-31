import test from 'node:test';
import assert from 'node:assert/strict';
import { Attention, ReplyBook } from '../src/companion.mjs';
import { FollowThrough } from '../src/follow-through.mjs';
import { waveAt, turnAt, seatOffset } from '../src/gesture-rig.mjs';
import { Behavior } from '../src/motion.mjs';

test('同一场景的回应轮换，特殊台词有冷却，拾起与落地各有回应', () => {
  const book = new ReplyBook(() => 0);
  for (const key of ['idle','gong','walk','skullStaff','sleep','pickup','drop']) {
    const lines = Array.from({ length: 80 }, () => book.take(key));
    assert.ok(lines.every(([name, text], i) => text && (!i || text !== lines[i-1][1]) &&
      (['pickup','drop'].includes(key) ? name === null : ['wave','look','listen'].includes(name))));
    assert.ok(new Set(lines.map(line => line[1])).size >= 3);
    if (key === 'idle') {
      assert.equal(lines[0][1], '飞蛾替我捎了个好梦。');
      assert.ok(lines.slice(1,8).every(line => line !== lines[0]));
    }
  }
});

test('鼠标掠过不触发注视，持续停留时看一眼再收回，移开立即开始恢复', () => {
  const a = new Attention();
  assert.equal(a.step(.16, 1), 0);
  assert.equal(a.step(.1, null), 0);
  for (let i=0;i<30;i++) a.step(.02,-1);
  assert.ok(a.gaze < -.9);
  const looking = a.gaze;
  assert.ok(a.step(.05, null) > looking);
  for (let i=0;i<160;i++) a.step(.02,1);
  assert.equal(a.gaze,0);
});

test('活跃度改变未到期的计划，不重启正在进行的互动，关闭散步的偏好不变', () => {
  const b = new Behavior(() => .5);
  b.play('gong'); b.tick(.2); b.respond('wave'); b.tick(.15);
  const normal = b.nextSpecial;
  b.setFrequency('quiet'); assert.ok(b.nextSpecial > normal);
  b.setFrequency('lively'); assert.ok(b.nextSpecial < normal);
  b.setFrequency('normal'); assert.ok(Math.abs(b.nextSpecial-normal) < 1e-9);
  assert.equal(b.elapsed,.15); assert.equal(b.response.resume.elapsed,.2);
  for (const frequency of ['quiet', 'normal', 'lively']) {
    b.setFrequency(frequency);
    for (let i=0;i<36000;i++) {
      b.tick(.1);
      assert.notEqual(b.current,'walk');
    }
  }
});

test('手臂完成两轮摆动，坐下与起身可逆，转身发片先遮挡再退回', () => {
  const samples = Array.from({ length: 161 }, (_,i) => waveAt(i/100));
  assert.equal(samples[0].lift,0);
  assert.equal(samples.at(-1).lift,0);
  for (const [i,pose] of samples.entries()) {
    const {x,y,handX,handY,lift,open} = pose;
    assert.ok(Math.abs(Math.hypot(handX-x,handY-y)-15)<1e-9, '抬手和收回时前臂不能伸长');
    if (lift === 1) {
      assert.equal(open,1);
      assert.ok(handY<y && handX>30 && handX<47);
    }
    if (i) assert.ok(Math.hypot(handX-samples[i-1].handX,handY-samples[i-1].handY)<2);
  }
  assert.equal(samples.filter(({angle,lift},i) => i && lift===1 && angle<0 && samples[i-1].angle>=0).length,2);
  for(let i=0;i<=80;i++) {
    const t=i/100, pose=t<.4?0:1;
    const offset=seatOffset(pose,t,{});
    assert.ok(Math.abs(offset - seatOffset(pose,2.4-t,{waking:true}))<1e-9);
    assert.ok(Math.abs(offset)<=6.01);
    assert.ok(Math.abs(turnAt(t).sweep-turnAt(2.2-t).sweep)<1e-9);
  }
  assert.ok(turnAt(.46).sweep>.4); assert.equal(turnAt(0).sweep,0);
});

test('收手时掌心一直回到珠串后，最后几帧没有停住等淡出', () => {
  for (const rate of [30,60,120]) {
    const samples = Array.from({length: Math.round(rate * .2)+1}, (_,i) => waveAt(1.6-i/rate));
    const tucked = samples[0];
    assert.equal(tucked.open,0);
    assert.ok(tucked.handX < 30 && tucked.handY < -58);
    for (let i=1; i<samples.length; i++) {
      const current = samples[i], prior = samples[i-1];
      assert.ok(current.handX > prior.handX);
      assert.ok(current.open >= prior.open);
      assert.ok(Math.abs(current.open-waveAt(i/rate).open)<1e-8);
    }
    assert.ok(samples.at(-1).handX > 42);
  }
});

test('发尾和衣摆滞后于移动方向，改变帧率不影响收势', () => {
  for(const rate of [30,60,120]) {
    const follow=new FollowThrough();
    const drive=(seconds,target)=>{for(let i=0;i<seconds*rate;i++)follow.step(1/rate,target)};
    drive(1,1); assert.ok(Math.abs(follow.offset-1)<.005);
    assert.ok(follow.step(1/rate,-1)>.5);
    drive(1,-1); assert.ok(follow.offset<-.99);
    drive(2,0); assert.equal(follow.offset,0); assert.equal(follow.velocity,0);
  }
});
