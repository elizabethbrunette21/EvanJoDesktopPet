import { drawDrape } from './follow-through.mjs';
import { wingPose } from './walk-rig.mjs';
import { smoothstep } from './motion.mjs';

export const WHOLE_LEG_STEP_DISTANCE = 7;

function mainLegBounds(pixels, width, height, start, end) {
  const visited = new Uint8Array(width * height), queue = new Int32Array(width * height);
  let largest = 0, bounds;
  for (let y = 0; y < height; y++) for (let x = start; x < end; x++) {
    const seed = y * width + x;
    if (visited[seed] || pixels[seed * 4 + 3] < 16) continue;
    let head = 0, tail = 1, left = x, right = x, top = y, bottom = y;
    queue[0] = seed; visited[seed] = 1;
    while (head < tail) {
      const index = queue[head++], cx = index % width, cy = Math.floor(index / width);
      left = Math.min(left, cx); right = Math.max(right, cx);
      top = Math.min(top, cy); bottom = Math.max(bottom, cy);
      for (const next of [cx > start ? index - 1 : -1, cx + 1 < end ? index + 1 : -1,
        cy > 0 ? index - width : -1, cy + 1 < height ? index + width : -1]) {
        if (next < 0 || visited[next] || pixels[next * 4 + 3] < 16) continue;
        visited[next] = 1; queue[tail++] = next;
      }
    }
    if (tail > largest) {
      largest = tail;
      bounds = { x: Math.max(start, left - 2), y: Math.max(0, top - 2),
        right: Math.min(end, right + 3), bottom: Math.min(height, bottom + 3) };
    }
  }
  if (!bounds) throw new Error('Generated whole leg is empty');
  return { x: bounds.x, y: bounds.y, width: bounds.right - bounds.x, height: bounds.bottom - bounds.y };
}

export function makeGeneratedLegRigV9(image, base, rect) {
  const source = document.createElement('canvas');
  source.width = image.naturalWidth || image.width;
  source.height = image.naturalHeight || image.height;
  const context = source.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, source.width, source.height).data;
  const legs = [497, 625].map((center, side) => {
    const start = side === 0 ? 0 : Math.floor(source.width / 2);
    const end = side === 0 ? Math.floor(source.width / 2) : source.width;
    // Imagegen's alpha-1 specks extend far outside the actual leg; retain the main shape plus AA padding.
    const sourceCrop = mainLegBounds(pixels, source.width, source.height, start, end);
    const leg = document.createElement('canvas');
    leg.height = 115;
    leg.width = Math.round(leg.height * sourceCrop.width / sourceCrop.height);
    // Size both axes together and keep the old ground line and pivot.
    leg.getContext('2d').drawImage(source, sourceCrop.x, sourceCrop.y, sourceCrop.width, sourceCrop.height, 0, 0, leg.width, leg.height);
    const x = Math.round(center - rect.x - leg.width / 2);
    return { image: leg, x, y: 1303 - leg.height - rect.y, pivotX: center - rect.x - x, pivotY: 2, sourceCrop };
  });
  const pieces = base.pieces.map(piece => piece.name === 'left-leg' ? { name: piece.name, ...legs[0] }
    : piece.name === 'right-leg' ? { name: piece.name, ...legs[1] } : piece);
  // Back the two leg openings with cloth so the original cut edges stay covered at full stride.
  const rootCloth = document.createElement('canvas');
  rootCloth.width = 218;
  rootCloth.height = 96;
  const cloth = rootCloth.getContext('2d');
  cloth.translate(-458, -1173);
  cloth.fillStyle = '#151011';
  cloth.beginPath();
  cloth.moveTo(479, 1213);
  cloth.quadraticCurveTo(494, 1211, 521, 1225);
  cloth.lineTo(525, 1259);
  cloth.quadraticCurveTo(493, 1264, 463, 1246);
  cloth.quadraticCurveTo(468, 1228, 479, 1213);
  cloth.closePath();
  cloth.moveTo(616, 1179);
  cloth.quadraticCurveTo(644, 1174, 664, 1188);
  cloth.quadraticCurveTo(668, 1201, 667, 1219);
  cloth.quadraticCurveTo(645, 1238, 610, 1240);
  cloth.closePath();
  cloth.fill();
  return { ...base, legs, pieces, rootCloth: { image: rootCloth, x: 458 - rect.x, y: 1173 - rect.y } };
}

export function generatedLegPoseV9(phase, side, strength, heading = 1) {
  const amount = Math.max(0, Math.min(1, strength));
  if (amount === 0) return { x: 0, y: 0, angle: 0 };
  const step = phase / (2 * Math.PI) + side;
  const cycle = step - 2 * Math.floor(step / 2);
  const swinging = cycle < 1;
  const progress = swinging ? cycle : cycle - 1;
  const lift = swinging ? Math.sin(Math.PI * progress) ** 2 * amount : 0;
  // A planted leg cancels the body's horizontal travel until the next contact.
  const stride = swinging ? 2 * smoothstep(progress) - progress - .5 : .5 - progress;
  return { x: heading * stride * WHOLE_LEG_STEP_DISTANCE * amount, y: -3.2 * lift, angle: -.065 * heading * lift };
}

export function drawGeneratedLegRigV9(ctx, layers, width, height, phase, strength, clock = 0,
  heading = 1, displayScale = .8, grab = 0, flow = 0) {
  const scale = width / layers.body.width;
  layers.wings.forEach((wing, side) => {
    ctx.save();
    ctx.translate(-width / 2 + (wing.x + wing.pivotX) * scale, -height + (wing.y + wing.pivotY) * scale);
    ctx.rotate(wingPose(clock, side));
    ctx.drawImage(wing.image, -wing.pivotX * scale, -wing.pivotY * scale, wing.image.width * scale, wing.image.height * scale);
    ctx.restore();
  });
  const { image, x, y } = layers.rootCloth;
  ctx.drawImage(image, -width / 2 + x * scale, -height + y * scale, image.width * scale, image.height * scale);
  layers.legs.forEach((leg, side) => {
    const pose = generatedLegPoseV9(phase, side, strength, heading);
    const tuck = side === 0 ? -.8 : .8;
    ctx.save();
    ctx.translate(-width / 2 + (leg.x + leg.pivotX) * scale + (pose.x + tuck * grab) / displayScale,
      -height + (leg.y + leg.pivotY) * scale + (pose.y - (side === 0 ? 1.3 : 2.1) * grab) / displayScale);
    ctx.rotate(pose.angle - tuck * .12 * grab);
    ctx.drawImage(leg.image, -leg.pivotX * scale, -leg.pivotY * scale, leg.image.width * scale, leg.image.height * scale);
    ctx.restore();
  });
  // The unchanged clothing/hair cover hides the pointed roots without recutting the new legs.
  if (flow && layers.drape) return drawDrape(ctx, layers.drape, width, height, flow);
  ctx.drawImage(layers.cover, -width / 2, -height, width, height);
}
