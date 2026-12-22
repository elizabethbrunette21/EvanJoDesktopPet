import test from 'node:test';
import assert from 'node:assert/strict';
import { SpritePlayer } from '../src/sprites.mjs';

function drawTransforms(state, clock, style, strength = 1, direction = 1, still = false) {
  let depth = 0;
  const transforms = [], images = [];
  const ctx = {
    save() { depth++; }, restore() { depth--; },
    translate(x, y) { if (depth === 1) transforms.push(['translate', x, y]); },
    rotate(angle) { if (depth === 1 && angle !== 0) transforms.push(['rotate', angle]); },
    scale(x, y) { if (depth === 1) transforms.push(['scale', x, y]); },
    drawImage(...args) { images.push(args); }
  };
  const player = Object.create(SpritePlayer.prototype);
  player.ctx = ctx; player.displayScale = .8;
  player.sheets = new Map([['pose', { image: {}, cells: [{ x: 0, y: 0, width: 120, height: 180 }], scale: 1 }]]);
  player.drawPose({ sheet: 'pose', index: 0 }, 1, state, .2, clock, direction, still,
    { movementStyle: style, phase: clock * Math.PI * 3, strength, offsetX: 0 });
  return { transforms, images };
}

test('站姿和行走共用固定尺寸，不随时钟或步态相位变化', () => {
  for (const state of ['idle', 'wave', 'tilt', 'listen', 'sleep', 'sign', 'gong', 'skullStaff', 'walk', 'float', 'dragged']) {
    for (const style of ['original', 'wings', 'legs']) {
      const baseline = drawTransforms(state, 0, style).transforms;
      for (const clock of [.2, .7, 1.5, 3.6]) {
        const current = drawTransforms(state, clock, style).transforms;
        assert.deepEqual(current, baseline, `${state}/${style} has whole-body movement`);
        assert.deepEqual(current.at(-1), ['scale', 1, 1]);
      }
    }
  }
});

test('起步、加速、停步和反向时与站立等大，脚边基准固定', () => {
  for (const direction of [-1, 1]) {
    const standing = drawTransforms('idle', 0, 'legs', 0, direction).transforms;
    assert.deepEqual(standing, [['translate', 120, 250], ['scale', direction, 1]]);
    for (const strength of [0, .25, .5, .75, 1]) {
      assert.deepEqual(drawTransforms('walk', 1, 'legs', strength, direction).transforms, standing);
    }
    assert.deepEqual(drawTransforms('walk', 1, 'legs', 1, direction, true).transforms, standing);
  }
});

test('非分层姿势整张刚性绘制，不再逐条横向扭动人物', () => {
  for (const state of ['wave', 'sit', 'sleep', 'gong']) {
    assert.equal(drawTransforms(state, 1, 'original').images.length, 1, state);
  }
});
