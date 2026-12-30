import { smoothstep } from './motion.mjs';

// Coordinates in idle-v2.png. The strand over the left eye remains in front.
const EYES = [
  { x: 355, y: 583, w: 62, h: 104, lid: [366, 660, 411] },
  { x: 560, y: 581, w: 76, h: 108, lid: [563, 654, 632] }
];

export function makeBlinkRig(pixels, sourceWidth, base) {
  return EYES.map(({ x, y, w, h, lid }, index) => {
    const skin = document.createElement('canvas'); skin.width = w; skin.height = h;
    const ctx = skin.getContext('2d');
    const patch = ctx.createImageData(w, h);
    for (let row = 0; row < h; row++) {
      const offset = column => ((row + y) * sourceWidth + x + column) * 4;
      let left = w, right = -1;
      for (let column = 0; column < w; column++) {
        const i = offset(column);
        if (pixels[i] > 110 && pixels[i] - pixels[i + 1] > 46) {
          left = Math.min(left, column); right = column;
        }
      }
      if (right < 0) continue;
      const end = Math.min(w - 1, right + 3);
      const start = index === 0 ? end : Math.max(0, left - 3);
      for (let column = Math.max(0, left - 2); column < end; column++) {
        const i = offset(column);
        if (pixels[i] <= 110) continue;
        const target = (row * w + column) * 4;
        const mix = start === end ? 1 : (column - start) / (end - start);
        for (let channel = 0; channel < 3; channel++) {
          patch.data[target + channel] = pixels[offset(start) + channel] * (1 - mix) + pixels[offset(end) + channel] * mix;
        }
        patch.data[target + 3] = 255;
      }
    }
    ctx.putImageData(patch, 0, 0);
    return { skin, x: x - base.x, y: y - base.y, lid: [lid[0] - base.x, lid[1] - base.y, lid[2] - base.x] };
  });
}

export function drawBlink(ctx, rig, width, height, scale, elapsed) {
  const closed = elapsed < .11 ? smoothstep(elapsed / .11) : 1 - smoothstep((elapsed - .153) / .167);
  if (closed <= 0) return;
  ctx.save(); ctx.translate(-width / 2, -height); ctx.scale(scale, scale);
  for (const { skin, x, y, lid: [left, baseline, right] } of rig) {
    const visible = skin.height * closed;
    ctx.drawImage(skin, 0, 0, skin.width, visible, x, y, skin.width, visible);
    const lidAlpha = smoothstep((closed - .85) / .15);
    if (!lidAlpha) continue;
    ctx.save(); ctx.globalAlpha *= lidAlpha;
    ctx.strokeStyle = '#8e2020'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(left, baseline);
    ctx.quadraticCurveTo((left + right) / 2, baseline + 10, right, baseline);
    ctx.stroke(); ctx.restore();
  }
  ctx.restore();
}

// The raised sleeves in activities.png surround a long closed-eye pose.
// Restore open eyes in the in-memory atlas using skin immediately above and below each lid.
export function openStretchEyes(ctx) {
  for (const [x, y] of [[512, 488], [559, 497]]) {
    const patch = ctx.getImageData(x - 15, y - 9, 30, 19);
    const data = patch.data;
    for (let col = 0; col < patch.width; col++) {
      const top = col * 4, bottom = top + 18 * patch.width * 4;
      for (let row = 1; row < 18; row++) {
        const i = top + row * patch.width * 4;
        if (data[i] < 110 || data[i] - data[i + 1] < 45) continue;
        for (let c = 0; c < 3; c++)
          data[i + c] = data[top + c] + (data[bottom + c] - data[top + c]) * row / 18;
      }
    }
    ctx.putImageData(patch, x - 15, y - 9);
    ctx.fillStyle = '#a11d20';
    ctx.beginPath();
    ctx.ellipse(x, y, 8, 14, .16, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Move the two solid ovals over their existing skin patches. The left fringe occludes the eye.
export function drawGaze(ctx, rig, width, height, scale, elapsed, gaze) {
  const look = gaze ?? (smoothstep(elapsed / .28) - 2 * smoothstep((elapsed - .72) / .32)
    + smoothstep((elapsed - 1.68) / .32));
  if (!look) return;
  ctx.save();
  ctx.translate(-width / 2, -height);
  ctx.scale(scale, scale);
  for (const { skin, x, y } of rig) ctx.drawImage(skin, x, y);
  ctx.translate(rig[0].x - EYES[0].x, rig[0].y - EYES[0].y);
  ctx.beginPath();
  ctx.moveTo(388, 580);
  ctx.quadraticCurveTo(378, 649, 352, 690);
  ctx.lineTo(680, 690);
  ctx.lineTo(680, 580);
  ctx.clip();
  ctx.fillStyle = '#a11d20';
  for (const x of [379, 598]) {
    ctx.beginPath();
    ctx.ellipse(x + 18 * look, 635, 33, 49, 0, 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.restore();
}
