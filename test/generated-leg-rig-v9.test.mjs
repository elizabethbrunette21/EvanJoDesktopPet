import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGeneratedLegRigV9, generatedLegPoseV9, drawGeneratedLegRigV9, WHOLE_LEG_STEP_DISTANCE } from '../src/generated-leg-rig-v9.mjs';

test('两条完整腿顺行进方向交替迈步，支撑腿横向落点固定，落地速度连续', () => {
  for (const heading of [-1, -.6, 0, .6, 1]) for (const side of [0, 1]) {
    const start = side * 2 * Math.PI;
    const plantedX = heading * WHOLE_LEG_STEP_DISTANCE / 2;
    for (let progress = .05; progress < 1; progress += .05) {
      const phase = start + progress * 2 * Math.PI;
      const swing = generatedLegPoseV9(phase, side, 1, heading);
      const support = generatedLegPoseV9(phase, 1 - side, 1, heading);
      assert.ok(swing.y < 0 && swing.y >= -3.2 && Math.abs(swing.angle) <= .065);
      assert.ok(support.y === 0 && support.angle === 0);
      const travelX = progress * heading * WHOLE_LEG_STEP_DISTANCE;
      assert.ok(Math.abs(support.x + travelX - plantedX) < 1e-10);
      assert.deepEqual(generatedLegPoseV9(phase, side, 0, heading), { x: 0, y: 0, angle: 0 });
      assert.deepEqual(generatedLegPoseV9(phase, side, -1, heading), { x: 0, y: 0, angle: 0 });
      assert.deepEqual(generatedLegPoseV9(phase, side, 2, heading), swing);
    }
    const toeOff = generatedLegPoseV9(start + .5 * Math.PI, side, 1, heading);
    const reach = generatedLegPoseV9(start + 1.5 * Math.PI, side, 1, heading);
    assert.ok(Math.abs(reach.x - toeOff.x - .875 * WHOLE_LEG_STEP_DISTANCE * heading) < 1e-10);
  }
  for (const phase of [0, Math.PI * 2, Math.PI * 4]) for (const side of [0, 1]) {
    const at = generatedLegPoseV9(phase, side, 1);
    const before = generatedLegPoseV9(phase - 1e-6, side, 1);
    const after = generatedLegPoseV9(phase + 1e-6, side, 1);
    for (const key of ['x', 'y', 'angle']) {
      assert.ok(Math.abs(after[key] - 2 * at[key] + before[key]) / 1e-6 < 1e-5);
    }
  }
});

test('主腿连通组件保留AA边界，透明杂点不扩大取片，原固定层不变', t => {
  const previous = globalThis.document;
  globalThis.document = { createElement() {
    const canvas = { width: 0, height: 0, draws: [] };
    canvas.getContext = () => ({
      drawImage(...args) { canvas.draws.push(args); if (args.length === 3) canvas.pixels = args[0].pixels; },
      getImageData() { return { data: canvas.pixels }; },
      translate() {}, beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, closePath() {}, fill() {}
    });
    return canvas;
  } };
  t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
  const image = { width: 100, height: 60, pixels: new Uint8ClampedArray(100 * 60 * 4) };
  for (const [left, top, width, height] of [[10, 5, 16, 41], [72, 10, 22, 44]]) {
    for (let y = top; y < top + height; y++) for (let x = left; x < left + width; x++) {
      image.pixels[(y * image.width + x) * 4 + 3] = 255;
    }
  }
  for (const [x, y, alpha] of [[1, 1, 255], [48, 58, 1], [2, 57, 5], [51, 1, 5], [98, 58, 1], [96, 2, 255]]) {
    image.pixels[(y * image.width + x) * 4 + 3] = alpha;
  }
  const names = ['left-wing', 'right-wing', 'left-leg', 'right-leg', 'body', 'garment-and-roots', 'left-hair-and-beads', 'right-hair-and-beads'];
  const base = { body: {}, cover: {}, wings: [{}, {}], legs: [{}, {}], foreground: [{}, {}, {}],
    pieces: names.map(name => ({ name, image: {} })) };
  const originalPieces = base.pieces.slice();
  const rect = { x: 99, y: 82, width: 946, height: 1247 };
  const rig = makeGeneratedLegRigV9(image, base, rect);
  for (const field of ['body', 'cover', 'wings', 'foreground']) assert.equal(rig[field], base[field]);
  assert.deepEqual(base.pieces, originalPieces);
  assert.notEqual(rig.legs, base.legs);
  assert.equal(rig.pieces.length, 8);
  assert.deepEqual(rig.legs.map(p => p.sourceCrop), [
    { x: 8, y: 3, width: 20, height: 45 }, { x: 70, y: 8, width: 26, height: 48 }
  ]);
  rig.legs.forEach((part, side) => {
    const crop = part.sourceCrop;
    assert.equal(part.image.height, 115);
    assert.ok(Math.abs(part.image.width / part.image.height - crop.width / crop.height) <= .5 / 115 + 1e-12);
    assert.equal(rect.x + part.x + part.pivotX, [497, 625][side]);
    assert.equal(rect.y + part.y + part.pivotY, 1190);
    assert.equal(rect.y + part.y + part.image.height, 1303);
    assert.deepEqual(part.image.draws[0].slice(1), [crop.x, crop.y, crop.width, crop.height, 0, 0, part.image.width, part.image.height]);
    assert.equal(rig.pieces.find(p => p.name === (side === 0 ? 'left-leg' : 'right-leg')).image, part.image);
  });
  for (const piece of rig.pieces.filter(p => !p.name.endsWith('-leg'))) {
    assert.equal(piece, base.pieces.find(p => p.name === piece.name));
  }
  image.pixels.fill(0);
  assert.throws(() => makeGeneratedLegRigV9(image, base, rect), /whole leg is empty/);
});

test('腿根布料在整腿后、原衣摆在整腿前，腿的宽高全周期不变', () => {
  const part = (width, height, x) => ({ image: { width, height }, x, y: 1096, pivotX: 32, pivotY: 12 });
  const rig = { body: { width: 946, height: 1247 }, cover: { width: 946, height: 1247 },
    wings: [part(302, 98, 56), part(284, 97, 595)], legs: [part(69, 125, 357), part(69, 125, 504)],
    rootCloth: part(218, 96, 359) };
  const before = structuredClone(rig);
  for (let phase = 0; phase < Math.PI * 4; phase += .1) {
    const calls = [], translations = [];
    const ctx = { save() {}, restore() {}, rotate() {}, translate(...args) { translations.push(args); },
      drawImage(...args) { calls.push(args); } };
    drawGeneratedLegRigV9(ctx, rig, 946, 1247, phase, 1, .9);
    assert.deepEqual(calls.map(c => c[0]), [...rig.wings.map(p => p.image), rig.rootCloth.image, ...rig.legs.map(p => p.image), rig.cover]);
    assert.deepEqual(calls.slice(0, 5).map(c => c.slice(3)), [[302, 98], [284, 97], [218, 96], [69, 125], [69, 125]]);
    assert.deepEqual(calls.at(-1).slice(1), [-473, -1247, 946, 1247]);
    assert.deepEqual(translations.slice(0, 2), [[-385, -139], [154, -139]]);
  }
  assert.deepEqual(rig, before);
});
