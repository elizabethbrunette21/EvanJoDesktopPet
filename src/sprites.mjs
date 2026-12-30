import { CLIPS, frameAt, smoothstep } from './motion.mjs';
import { drawWalk, makeWalkLayers, EXTRA_TABS } from './walk-rig.mjs';
import { makeLayeredRigV8, drawLayeredRigV8 } from './layered-rig-v8.mjs';
import { makeGeneratedLegRigV9, drawGeneratedLegRigV9 } from './generated-leg-rig-v9.mjs';
import { makeBlinkRig, drawBlink, drawGaze, openStretchEyes } from './blink-rig.mjs';
import { makeStaffRig, drawStaff } from './prop-rig-v16.mjs';
import { paintGrabCloth } from './grab-cloth.mjs';
import { drawSeat, drawTurn, drawWave, makeCurtain, seatOffset, turnAt } from './gesture-rig.mjs';
import { makeDrape } from './follow-through.mjs';
import { hitsSprite } from './sprite-hit.mjs';
const BASE = { sheet: 'base', index: 0 };
const standing = state => ['idle', 'walk', 'blink'].includes(state);
const companionRig = state => standing(state) || ['dragged', 'look', 'tilt', 'listen', 'wave'].includes(state);
const carrying = state => state === 'skullStaff';
const STANDING_HEIGHT = 210;
const BASELINE_Y = 250;

function opaqueFaceCore(pixels, sourceWidth, base, scale) {
  // Check a conservative, symmetric face rectangle plus a filtering margin once at load.
  const left = 92, right = 148, top = 96, bottom = 149;
  const x = base.x + Math.floor(base.width / 2 + (left - 120) / scale) - 4;
  const y = base.y + Math.floor(base.height + (top - BASELINE_Y) / scale) - 4;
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
    this.displayScale = (canvas.clientWidth || 192) / 240;
    this.resize();
  }
  resize() {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    if (ratio === this.ratio) return false;
    this.ratio = ratio;
    // Moving between monitors can change the backing resolution without changing the CSS size.
    this.canvas.width = Math.round(240 * ratio);
    this.canvas.height = Math.round(260 * ratio);
    this.ctx.scale(this.canvas.width / 240, this.canvas.height / 260);
    return true;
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
          headWidth: headRight - headLeft + 1, anchorX: (headLeft + headRight + 1) / 2 - x0 });
      }
      // Match each atlas to the standing pose once, so posture changes keep their natural proportions.
      const scale = Math.min(STANDING_HEIGHT / cells[spec.reference].height, 222 / Math.max(...cells.map(c => c.width)),
        238 / Math.max(...cells.map(c => c.height)));
      const clean = document.createElement('canvas'); clean.width = image.width; clean.height = image.height;
      const art = clean.getContext('2d'); art.drawImage(image, 0, 0);
      for (const [x, y, width, height] of EXTRA_TABS[key] || []) art.clearRect(x, y, width, height);
      if (key === 'activities') {
        paintGrabCloth(art);
        openStretchEyes(art);
      }
      // Align the crowns across separately drawn sheets with a bounded, uniform correction.
      // Keep one scale for both sides of a turn and all four gong strikes.
      for (const [index, cell] of cells.entries()) {
        const reference = key === 'activities' && cell === cells[10] ? cells[9] : cell;
        const crown = key === 'gong' ? cells[0].headWidth : reference.headWidth;
        // Account for cropped tab pixels when registering the visible ground line.
        if (key === 'activities') cell.ground = [0, 0, 0, 0, 5, 6, 0, 0, 0, 5, 5, 5][index];
        cell.drawScale = key === 'base' ? scale : Math.min(225 / cell.width, 233 / cell.height,
          Math.max(scale * .985, Math.min(scale * 1.025, 142 / crown)));
      }
      this.sheets.set(key, { image: clean, cells, scale });
      if (key === 'base') {
        this.blinkRig = makeBlinkRig(pixels, image.width, cells[0]);
        this.walkLayers = makeWalkLayers(clean, cells[0]);
        this.layeredRigV8 = makeLayeredRigV8(clean, cells[0]);
        this.opaqueCore = opaqueFaceCore(pixels, image.width, cells[0], scale);
        const legs = new Image(); legs.src = '../assets/characters/evan/legs-v9/whole-legs-generated.png'; await legs.decode();
        this.generatedLegRigV9 = makeGeneratedLegRigV9(legs, this.layeredRigV8, cells[0]);
        this.generatedLegRigV9.drape = makeDrape(this.layeredRigV8.cover, cells[0]);
      }
    }));
    this.staffRig = makeStaffRig(this.sheets);
    this.curtain = makeCurtain(this.sheets.get('activities'));
  }
  hitTest(x, y) {
    const sample = this.lastSample, core = this.opaqueCore;
    if (!core || !sample || sample.travel.grabAmount || (!standing(sample.state) && !carrying(sample.state))) {
      return hitsSprite(this.canvas, x, y);
    }
    const { offsetX = 0, offsetY = 0 } = sample.travel, scale = this.displayScale;
    return hitsSprite(this.canvas, x, y, {
      left: core.left * scale + offsetX,
      right: core.right * scale + offsetX,
      top: core.top * scale + offsetY,
      bottom: core.bottom * scale + offsetY
    });
  }
  drawPose(pose, alpha, state, elapsed, clock, direction, still, travel = {}) {
    const sheet = this.sheets.get(pose.sheet), { image, cells } = sheet, rect = cells[pose.index];
    const scale = rect.drawScale ?? sheet.scale;
    const width = rect.width * scale, height = rect.height * scale, walk = state === 'walk';
    const t = still || carrying(state) ? 0 : ['tilt', 'listen', 'look', 'wave'].includes(state) ? elapsed : clock;
    const comparing = walk && ['wings', 'legs'].includes(travel.movementStyle);
    const phase = travel.phase ?? elapsed * Math.PI * 2.5;
    const strength = still ? 0 : travel.strength ?? (walk ? 1 : 0);
    const grab = still ? 0 : travel.grabAmount ?? 0;
    const progress = Math.min(1, elapsed / CLIPS[state].seconds);
    const lift = state === 'float' ? 10 * Math.sin(progress * Math.PI) ** 2 :
      state === 'hop' ? Math.sin(progress * Math.PI) * 18 :
      grab * 6 / this.displayScale;
    const ctx = this.ctx; ctx.save(); ctx.globalAlpha = alpha;
    ctx.translate(120 + (travel.offsetX || 0) / this.displayScale,
      BASELINE_Y + (travel.offsetY || 0) / this.displayScale - (still ? 0 : lift));
    const flip = direction < 0 ? -1 : 1;
    ctx.scale(flip, 1);
    if (grab) {
      // Pivot near the face so the body can sway below the grip.
      ctx.translate(0, -125);
      ctx.rotate(grab * (.018 + .021 * Math.sin(clock * 5.6)));
      ctx.translate(0, 125);
    }
    if (pose.sheet === 'base') {
      if (!still && (state === 'tilt' || state === 'listen')) {
        const tilt = state === 'tilt' ? -.054 : .026;
        const weight = smoothstep(elapsed / .36) * smoothstep((CLIPS[state].seconds - elapsed) / .36);
        ctx.rotate(tilt * weight);
      }
      if (travel.movementStyle === 'legs') drawGeneratedLegRigV9(ctx, this.generatedLegRigV9, width, height, phase,
        (walk || state === 'idle' || state === 'dragged') ? strength : 0, t, (travel.headingX ?? flip) * flip, this.displayScale, grab, still ? 0 : (travel.flow ?? 0) * flip);
      else if (comparing) drawLayeredRigV8(ctx, this.layeredRigV8, width, height, phase, strength, t, travel.movementStyle);
      else if (!walk) drawLayeredRigV8(ctx, this.layeredRigV8, width, height, phase, 0, t, 'legs');
      else drawWalk(ctx, this.walkLayers, width, height, phase, walk ? strength : 0, t);
      if (state === 'blink' && !still) drawBlink(ctx, this.blinkRig, width, height, scale, elapsed);
      if (!still && (state === 'look' || (state === 'idle' && travel.gaze))) {
        drawGaze(ctx, this.blinkRig, width, height, scale, elapsed, state === 'idle' ? travel.gaze * flip : undefined);
      }
      if (state === 'wave') drawWave(ctx, still ? .42 : elapsed);
      if (carrying(state)) drawStaff(ctx, this.staffRig, still ? 0 : elapsed);
      ctx.restore(); return;
    }
    if (!still && pose.sheet === 'activities') {
      // Lead into the seated and sleeping keys without stretching the body or drawing a second face.
      if (state === 'sit') {
        const dy = seatOffset(pose.index, elapsed, travel);
        if (Math.abs(dy) > .01) {
          drawSeat(ctx, sheet, rect, -rect.anchorX * scale - 4, scale, dy);
          ctx.restore();
          return;
        }
      } else if (state === 'sleep') {
        const lean = Math.min(progress, 1 - progress) * 7;
        ctx.rotate(lean < 1 ? -.072 * smoothstep(lean) : .072 * (1 - smoothstep(lean - 1)));
      } else if (state === 'turn') {
        const { travel: weight, follow } = turnAt(elapsed);
        ctx.translate(-5 * weight, 0);
        ctx.rotate(.024 * follow);
      }
    }
    const inset = pose.sheet === 'gong' ? 2 : pose.sheet === 'activities' && pose.index !== 9 && pose.index !== 10 ? 4 : 0;
    ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height,
      -(rect.anchorX ?? rect.width / 2) * scale - inset, -height + (rect.ground ?? 0), width, height);
    if (state === 'turn' && pose.index === 9 && !still) drawTurn(ctx, this.curtain, elapsed, scale);
    ctx.restore();
  }
  draw(state, elapsed, clock, direction = 1, still = false, travel = {}) {
    if (still || (state === 'dragged' && travel.grabAmount === undefined))
      travel = { ...travel, grabAmount: still ? 0 : smoothstep(elapsed / .16) };
    // One source pose per frame. An interruption immediately replaces the previous silhouette.
    const local = companionRig(state) || carrying(state);
    let pose = local ? BASE : frameAt(state, still ? 0 : elapsed);
    if (state === 'sit') {
      // Reverse the seat keys on a natural wake. A click uses a shorter open-eyed pause.
      if (travel.waking) pose = frameAt('sit', CLIPS.sit.seconds - elapsed);
      if (travel.responsePhase === 'wake') pose = { sheet: 'activities', index: elapsed < .4 ? 1 : 0 };
      if (travel.responsePhase === 'settle') pose = { sheet: 'activities', index: elapsed < .2 ? 0 : 1 };
      if (still) pose = { sheet: 'activities', index: 1 };
    }
    if (state === 'sleep' && still) pose = { sheet: 'activities', index: 3 };
    this.lastSample = { state, direction, travel };
    this.frames++;
    this.ctx.clearRect(0, 0, 240, 260);
    this.drawPose(pose, 1, state, elapsed, clock, direction, still, travel);
  }
}
