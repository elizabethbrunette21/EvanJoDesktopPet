import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLayeredRigV8, legPoseV8, drawLayeredRigV8, LEG_CLOTHING_REGIONS_V8 } from '../src/layered-rig-v8.mjs';

test('v8只交替抬完整腿，外张角固定，A腿静止且B落地没有速度突变', () => {
  let peak = 0;
  for (let phase = 0; phase < Math.PI * 4; phase += .01) {
    const left = legPoseV8('legs', phase, 0, 1), right = legPoseV8('legs', phase, 1, 1);
    assert.ok(left.angle > 0 && right.angle < 0);
    assert.equal(left.angle, legPoseV8('legs', 0, 0, 1).angle);
    assert.equal(right.angle, legPoseV8('legs', 0, 1, 1).angle);
    assert.ok(left.y >= -.9 && left.y <= 0 && right.y >= -.9 && right.y <= 0);
    assert.ok(left.y === 0 || right.y === 0);
    assert.equal(left.x, 0); assert.equal(right.x, 0);
    peak = Math.max(peak, -left.y, -right.y);
    for (const side of [0, 1]) for (const strength of [0, .3, 1]) {
      assert.deepEqual(legPoseV8('wings', phase, side, strength), { x: 0, y: 0, angle: 0 });
    }
  }
  assert.ok(peak > .5, 'B should have visible leg movement instead of the former 0.16px lift');
  for (const side of [0, 1]) {
    assert.deepEqual(legPoseV8('legs', 2, side, 0), { x: 0, y: 0, angle: 0 });
    for (const phase of [0, Math.PI * 2, Math.PI * 4]) {
      assert.ok(Math.abs(legPoseV8('legs', phase + .001, side, 1).y - legPoseV8('legs', phase - .001, side, 1).y) < .000001);
    }
  }
});

test('腿片中的衣纹先归还固定前景，再做八切片的互补整数分区', t => {
  const previous = globalThis.document;
  const canvases = [];
  globalThis.document = { createElement() {
    const canvas = { width: 0, height: 0, draws: [], clears: [], id: canvases.length + 1 };
    canvases.push(canvas);
    const pixels = () => {
      if (!canvas.pixels) {
        canvas.pixels = new Uint8ClampedArray(canvas.width * canvas.height * 4);
        for (let i = 0; i < canvas.pixels.length; i += 4) canvas.pixels.set([canvas.id, 7, 19, 128], i);
      }
      return canvas.pixels;
    };
    const ctx = {
      drawImage(...args) {
        canvas.draws.push(args);
        if (args.length === 3 && args[0].pixels) canvas.pixels = args[0].pixels.slice();
      },
      clearRect(...args) { canvas.clears.push(args); },
      getImageData() { return { data: pixels().slice() }; },
      putImageData(value) { canvas.pixels = value.data.slice(); },
      save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, rect() {}, clip() {}
    };
    canvas.getContext = () => ctx;
    return canvas;
  } };
  t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
  const rect = { x: 99, y: 82, width: 946, height: 1247 };
  const sourceImage = { width: 1118, height: 1407 };
  const layers = makeLayeredRigV8(sourceImage, rect);
  assert.equal(layers.pieces.length, 8); assert.equal(new Set(layers.pieces.map(p => p.name)).size, 8);
  assert.equal(layers.legs.length, 2); assert.equal(layers.wings.length, 2);
  assert.equal(layers.body.width, rect.width); assert.equal(layers.body.height, rect.height);
  assert.deepEqual(layers.cover.clears, []);
  assert.equal(layers.cover.draws.length, 1);
  assert.deepEqual(layers.cover.draws[0].slice(1), [0, 0]);
  assert.notEqual(layers.cover.draws[0][0], layers.cover, 'The restored pixels need one canonical draw before cropping');
  for (const region of LEG_CLOTHING_REGIONS_V8) {
    const leg = layers.legs[region.side];
    const transfer = canvases.find(c => c.width === region.width && c.height === region.height);
    const x = region.x - rect.x - leg.x, y = region.y - rect.y - leg.y;
    assert.deepEqual(transfer.draws, [[sourceImage, region.x, region.y, region.width, region.height, 0, 0, region.width, region.height]]);
    for (let row = 0; row < region.height; row++) for (let column = 0; column < region.width; column++) {
      const lx = x + column, ly = y + row;
      if (lx < 0 || ly < 0 || lx >= leg.image.width || ly >= leg.image.height) continue;
      const li = (ly * leg.image.width + lx) * 4;
      const ci = ((region.y - rect.y + row) * layers.cover.width + region.x - rect.x + column) * 4;
      assert.deepEqual([...leg.image.pixels.subarray(li, li + 4)], [0, 0, 0, 0]);
      assert.deepEqual([...layers.cover.pixels.subarray(ci, ci + 4)], [transfer.id, 7, 19, 128],
        'Restored pixels must use clean source RGBA, without accumulating alpha');
    }
    assert.equal(leg.image.pixels[3], 128, 'Pixels outside the clothing island must remain intact');
  }
  assert.equal(layers.body.draws[0][0], layers.cover);
  const boxes = layers.foreground.map(p => ({ x: p.x, y: p.y, width: p.image.width, height: p.image.height }));
  assert.deepEqual(layers.body.clears, boxes.map(b => [b.x, b.y, b.width, b.height]));
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i], piece = layers.foreground[i];
    assert.ok(Object.values(a).every(Number.isInteger));
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.width <= rect.width && a.y + a.height <= rect.height);
    assert.deepEqual(piece.image.draws[0], [layers.cover, a.x, a.y, a.width, a.height, 0, 0, a.width, a.height]);
    for (const b of boxes.slice(i + 1)) {
      assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y,
        'Foreground cutouts must not overlap');
    }
  }
  assert.equal(layers.pieces.find(p => p.name === 'body').image, layers.body);
  assert.deepEqual(layers.pieces.filter(p => p.name.endsWith('-leg')).map(p => p.image), layers.legs.map(p => p.image));
});

test('v8原翅与整腿各画一次，静态八片缓存最后覆盖，宽高全周期不变', () => {
  const layer = (width, height, x) => ({ image: { width, height }, x, y: 1100, pivotX: 25, pivotY: 12 });
  const layers = { body: { width: 946, height: 1247 }, cover: { width: 946, height: 1247 },
    wings: [layer(302, 98, 56), layer(284, 97, 595)], legs: [layer(58, 84, 364), layer(63, 124, 509)] };
  const before = structuredClone(layers);
  for (const style of ['wings', 'legs']) for (let phase = 0; phase < Math.PI * 4; phase += .1) {
    const calls = [];
    const ctx = { save() {}, restore() {}, translate() {}, rotate() {}, drawImage(...args) { calls.push(args); } };
    drawLayeredRigV8(ctx, layers, 946, 1247, phase, 1, .9, style);
    assert.deepEqual(calls.map(c => c[0]), [...layers.wings.map(p => p.image), ...layers.legs.map(p => p.image), layers.cover]);
    assert.deepEqual(calls.slice(0, 4).map(c => c.slice(3)), [[302, 98], [284, 97], [58, 84], [63, 124]]);
    assert.deepEqual(calls.at(-1).slice(1), [-473, -1247, 946, 1247]);
  }
  assert.deepEqual(layers, before);
});
