import { frameBlendAt, smoothstep } from './motion.mjs';
import { drawWalk, makeWalkLayers, EXTRA_TABS } from './walk-rig.mjs';
import { makeLayeredRigV8, drawLayeredRigV8 } from './layered-rig-v8.mjs';
import { makeGeneratedLegRigV9, drawGeneratedLegRigV9 } from './generated-leg-rig-v9.mjs';
import { makeBlinkRig, drawBlink } from './blink-rig.mjs';
import { makeStaffRig, drawStaff } from './prop-rig-v16.mjs';
import { paintGrabCloth } from './grab-cloth.mjs';
import { hitsSprite } from './sprite-hit.mjs';
const BASE = { sheet: 'base', index: 0 };
const standing = state => ['idle', 'walk', 'blink'].includes(state);
const companionRig = state => standing(state) || state === 'dragged';
const carrying = state => state === 'skullStaff';
const WALK_GROUND_Y = 246;
const walkSize = (state, strength, still, grabAmount) => {
  const settlingStride = grabAmount !== undefined && (state === 'dragged' || state === 'idle');
  return !still && (state === 'walk' || settlingStride) ? 1 - .06 * smoothstep(strength ?? 0) : 1;
};

function opaqueFaceCore(pixels, sourceWidth, base, scale) {
  // Check a conservative, symmetric face rectangle plus a filtering margin once at load.
  const left = 92, right = 148, top = 96, bottom = 149;
  const x = base.x + Math.floor(base.width / 2 + (left - 120) / scale) - 4;
  const y = base.y + Math.floor(base.height + (top - 250) / scale) - 4;
  const width = Math.ceil((right - left) / scale) + 9;
  const height = Math.ceil((bottom - top) / scale) + 9;
  for (let row = y; row < y + height; row++) for (let column = x; column < x + width; column++) {
    if (!(pixels[(row * sourceWidth + column) * 4 + 3] >= 250)) return null;
  }
  return { left, right, top, bottom };
}
export const SHEETS = {
  base: { file: 'idle-v2.png', columns: 1, rows: 1, reference: 0 },
  walk: { file: 'motion-v1/walk.png', columns: 4, rows: 2, reference: 0 },
  expressions: { file: 'motion-v1/expressions-mouthless.png', columns: 4, rows: 2, reference: 0 },
  activities: { file: 'motion-v1/activities.png', columns: 4, rows: 3, reference: 9 },
  gong: { file: 'motion-v2/gong.png', columns: 2, rows: 2, reference: 0 },
  skullStaff: { file: 'motion-v2/skull-staff.png', columns: 2, rows: 2, reference: 0 }
};
export class SpritePlayer {
  constructor(canvas) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d', { willReadFrequently: true }); this.sheets = new Map(); this.frames = 0;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = 240 * ratio; canvas.height = 260 * ratio; this.ctx.scale(ratio, ratio);
    this.displayScale = canvas.clientWidth / 240;
    this.poseCanvas = document.createElement('canvas'); this.previousCanvas = document.createElement('canvas');
    for (const layer of [this.poseCanvas, this.previousCanvas]) {
      layer.width = canvas.width; layer.height = canvas.height;
      layer.getContext('2d', { willReadFrequently: true }).scale(ratio, ratio);
    }
  }
  async load() {
    await Promise.all(Object.entries(SHEETS).map(async ([key, spec]) => {
      const image = new Image(); image.src = `../assets/characters/evan/${spec.file}`; await image.decode();
      const scratch = document.createElement('canvas'); scratch.width = image.width; scratch.height = image.height;
      const context = scratch.getContext('2d', { willReadFrequently: true }); context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, image.height).data, cells = [];
      for (let i = 0; i < spec.columns * spec.rows; i++) {
        const left = Math.round(i % spec.columns * image.width / spec.columns);
        const top = Math.round(Math.floor(i / spec.columns) * image.height / spec.rows);
        const right = Math.round((i % spec.columns + 1) * image.width / spec.columns);
        const bottom = Math.round((Math.floor(i / spec.columns) + 1) * image.height / spec.rows);
        let x0 = right, x1 = left, y0 = bottom, y1 = top;
        for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
          if (pixels[(y * image.width + x) * 4 + 3] < 48) continue;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
        if (x1 <= x0 || y1 <= y0) throw new Error(`${key} 第 ${i + 1} 帧为空`);
        let headLeft = right, headRight = left;
        for (let y = y0; y < y0 + (y1 - y0) * .32; y++) for (let x = x0; x <= x1; x++) {
          if (pixels[(y * image.width + x) * 4 + 3] < 48) continue;
          headLeft = Math.min(headLeft, x); headRight = Math.max(headRight, x);
        }
        cells.push({ x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1,
          anchorX: (headLeft + headRight + 1) / 2 - x0 });
      }
      // One scale per atlas keeps sitting from shrinking the character's head.
      const scale = Math.min(210 / cells[spec.reference].height, 222 / Math.max(...cells.map(c => c.width)),
        238 / Math.max(...cells.map(c => c.height)));
      const clean = document.createElement('canvas'); clean.width = image.width; clean.height = image.height;
      const art = clean.getContext('2d'); art.drawImage(image, 0, 0);
      for (const [x, y, width, height] of EXTRA_TABS[key] || []) art.clearRect(x, y, width, height);
      if (key === 'activities') paintGrabCloth(art);
      this.sheets.set(key, { image: clean, cells, scale });
      if (key === 'base') {
        this.blinkRig = makeBlinkRig(pixels, image.width, cells[0]);
        this.walkLayers = makeWalkLayers(clean, cells[0]);
        this.layeredRigV8 = makeLayeredRigV8(clean, cells[0]);
        this.opaqueCore = opaqueFaceCore(pixels, image.width, cells[0], scale);
        const legs = new Image(); legs.src = '../assets/characters/evan/legs-v9/whole-legs-generated.png'; await legs.decode();
        this.generatedLegRigV9 = makeGeneratedLegRigV9(legs, this.layeredRigV8, cells[0]);
      }
    }));
    this.staffRig = makeStaffRig(this.sheets);
  }
  hitTest(x, y) {
    const sample = this.lastSample, core = this.opaqueCore;
    if (!core || !sample || this.transition || sample.travel.grabAmount || (!standing(sample.state) && !carrying(sample.state))) {
      return hitsSprite(this.canvas, x, y);
    }
    const { offsetX = 0, offsetY = 0 } = sample.travel, scale = this.displayScale;
    const size = walkSize(sample.state, sample.travel.strength ?? (sample.state === 'walk' ? 1 : 0),
      sample.still, sample.travel.grabAmount);
    return hitsSprite(this.canvas, x, y, {
      left: (120 + (core.left - 120) * size) * scale + offsetX,
      right: (120 + (core.right - 120) * size) * scale + offsetX,
      top: (WALK_GROUND_Y + (core.top - WALK_GROUND_Y) * size) * scale + offsetY,
      bottom: (WALK_GROUND_Y + (core.bottom - WALK_GROUND_Y) * size) * scale + offsetY
    });
  }
  drawPose(pose, alpha, state, elapsed, clock, direction, still, travel = {}) {
    const { image, cells, scale } = this.sheets.get(pose.sheet), rect = cells[pose.index];
    const width = rect.width * scale, height = rect.height * scale, t = still || carrying(state) ? 0 : clock, walk = state === 'walk';
    const comparing = walk && ['wings', 'legs'].includes(travel.movementStyle);
    const phase = travel.phase ?? elapsed * Math.PI * 2.5;
    const strength = still ? 0 : travel.strength ?? (walk ? 1 : 0);
    const size = walkSize(state, strength, still, travel.grabAmount);
    const grab = still ? 0 : travel.grabAmount ?? 0;
    const lift = state === 'float' ? 10 : state === 'hop' ? Math.sin(Math.min(1, elapsed / .9) * Math.PI) * 18 :
      grab * 6 / this.displayScale;
    const ctx = this.ctx; ctx.save(); ctx.globalAlpha = alpha;
    ctx.translate(120 + (travel.offsetX || 0) / this.displayScale,
      WALK_GROUND_Y + (250 - WALK_GROUND_Y) * size + (travel.offsetY || 0) / this.displayScale - (still ? 0 : lift));
    const flip = direction < 0 ? -1 : 1;
    ctx.scale(flip * size, size);
    if (grab) {
      // Pivot near the face so the body can sway below the grip.
      ctx.translate(0, -125);
      ctx.rotate(grab * (.027 + .014 * Math.sin(clock * 9)));
      ctx.translate(0, 125);
    }
    if (pose.sheet === 'base') {
      if (travel.movementStyle === 'legs') drawGeneratedLegRigV9(ctx, this.generatedLegRigV9, width, height, phase,
        companionRig(state) && state !== 'blink' ? strength : 0, t, (travel.headingX ?? flip) * flip, this.displayScale * size, grab);
      else if (comparing) drawLayeredRigV8(ctx, this.layeredRigV8, width, height, phase, strength, t, travel.movementStyle);
      else if (!walk) drawLayeredRigV8(ctx, this.layeredRigV8, width, height, phase, 0, t, 'legs');
      else drawWalk(ctx, this.walkLayers, width, height, phase, walk ? strength : 0, t);
      if (state === 'blink' && !still) drawBlink(ctx, this.blinkRig, width, height, scale, elapsed);
      if (carrying(state)) drawStaff(ctx, this.staffRig, still ? 0 : elapsed);
      ctx.restore(); return;
    }
    ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height, -(rect.anchorX ?? rect.width / 2) * scale, -height, width, height);
    ctx.restore();
  }
  draw(state, elapsed, clock, direction = 1, still = false, travel = {}) {
    if (still || (state === 'dragged' && travel.grabAmount === undefined))
      travel = { ...travel, grabAmount: still ? 0 : smoothstep(elapsed / .16) };
    const local = companionRig(state) || carrying(state);
    const sample = local ? { from: BASE, to: BASE, amount: 0 } : frameBlendAt(state, elapsed, still);
    const key = `${state}:${direction}:${travel.movementStyle}`;
    if (key !== this.lastKey) {
      const last = this.lastSample;
      const changedWalkingDirection = last && state === 'walk' && standing(last.state) && last.direction !== direction;
      const sameRig = last && companionRig(state) && companionRig(last.state) && travel.movementStyle === 'legs' &&
        last.travel.movementStyle === 'legs' && last.direction === direction && !this.transition;
      this.transition = last && !still && !changedWalkingDirection && !sameRig ? { start: clock, offsetX: this.lastSample.travel.offsetX || 0,
        offsetY: this.lastSample.travel.offsetY || 0, seconds: state === 'blink' || this.lastSample.state === 'blink' ? .06 : .18 } : null;
      if (this.transition) {
        const previous = this.previousCanvas.getContext('2d'); previous.clearRect(0,0,240,260);
        previous.drawImage(this.canvas,0,0,240,260);
      }
      this.lastKey = key;
    }
    const amount = this.transition && !still ? smoothstep((clock - this.transition.start) / this.transition.seconds) : 1;
    this.lastSample = { state, direction, still, travel: { ...travel } };
    if (amount === 1) this.transition = null;
    this.frames++;
    if (amount === 1 && (sample.amount === 0 || sample.from === sample.to)) {
      this.ctx.clearRect(0, 0, 240, 260);
      this.drawPose(sample.from, 1, state, elapsed, clock, direction, still, travel);
      return;
    }
    const output = this.ctx, current = this.poseCanvas.getContext('2d'); this.ctx = current;
    current.clearRect(0,0,240,260);
    this.drawPose(sample.from, 1, state, elapsed, clock, direction, still, travel);
    if (sample.amount > 0 && sample.from !== sample.to) {
      current.save(); current.globalCompositeOperation = 'destination-in';
      current.globalAlpha = 1 - sample.amount; current.fillRect(0,0,240,260);
      current.globalCompositeOperation = 'lighter';
      this.drawPose(sample.to, sample.amount, state, elapsed, clock, direction, still, travel); current.restore();
    }
    this.ctx = output; output.clearRect(0, 0, 240, 260);
    output.save();
    if (amount < 1) {
      const previous = this.transition;
      output.globalAlpha = 1 - amount;
      output.drawImage(this.previousCanvas, ((travel.offsetX || 0) - previous.offsetX) / this.displayScale,
        ((travel.offsetY || 0) - previous.offsetY) / this.displayScale, 240, 260);
      output.globalCompositeOperation = 'lighter';
    }
    output.globalAlpha = amount; output.drawImage(this.poseCanvas,0,0,240,260); output.restore();
  }
}
