import { makeWalkLayers, LEG_PARTS, wingPose } from './walk-rig.mjs';

// These garment islands fell inside the old whole-leg polygons. Keep them fixed to the body.
export const LEG_CLOTHING_REGIONS_V8 = [
  { side: 0, x: 493, y: 1220, width: 27, height: 43 },
  { side: 1, x: 643, y: 1176, width: 27, height: 31 }
];

// Source coordinates refer to idle-v2.png. Restore clothing before splitting the foreground.
export function makeLayeredRigV8(image, rect) {
  const original = makeWalkLayers(image, rect);
  let cover = original.body;
  const coverContext = cover.getContext('2d');
  const coverPixels = coverContext.getImageData(0, 0, cover.width, cover.height);
  for (const region of LEG_CLOTHING_REGIONS_V8) {
    const leg = original.legs[region.side], legContext = leg.image.getContext('2d');
    const legPixels = legContext.getImageData(0, 0, leg.image.width, leg.image.height);
    const x = region.x - rect.x - leg.x, y = region.y - rect.y - leg.y;
    const clothing = document.createElement('canvas'); clothing.width = region.width; clothing.height = region.height;
    const clothingContext = clothing.getContext('2d', { willReadFrequently: true });
    clothingContext.drawImage(image, region.x, region.y, region.width, region.height, 0, 0, region.width, region.height);
    const source = clothingContext.getImageData(0, 0, region.width, region.height).data;
    for (let row = 0; row < region.height; row++) for (let column = 0; column < region.width; column++) {
      const lx = x + column, ly = y + row;
      if (lx < 0 || ly < 0 || lx >= leg.image.width || ly >= leg.image.height) continue;
      const index = (ly * leg.image.width + lx) * 4;
      if (legPixels.data[index + 3] === 0) continue;
      const target = ((region.y - rect.y + row) * cover.width + region.x - rect.x + column) * 4;
      const from = (row * region.width + column) * 4;
      // Replace RGBA instead of blending the old root overlap a second time.
      coverPixels.data.set(source.subarray(from, from + 4), target);
      legPixels.data.fill(0, index, index + 4);
    }
    legContext.putImageData(legPixels, 0, 0);
  }
  coverContext.putImageData(coverPixels, 0, 0);
  // putImageData can retain unpremultiplied pixels; normalize once before drawImage cut/reassembly.
  const canonicalCover = document.createElement('canvas');
  canonicalCover.width = cover.width; canonicalCover.height = cover.height;
  canonicalCover.getContext('2d').drawImage(cover, 0, 0); cover = canonicalCover;
  const body = document.createElement('canvas'); body.width = cover.width; body.height = cover.height;
  const context = body.getContext('2d'); context.drawImage(cover, 0, 0);
  const bounds = [
    ['garment-and-roots', 462, 1040, 671, 1304],
    ['left-hair-and-beads', rect.x, 900, 462, rect.y + rect.height],
    ['right-hair-and-beads', 671, 900, rect.x + rect.width, rect.y + rect.height]
  ];
  const foreground = bounds.map(([name, left, top, right, bottom]) => {
    const x = Math.max(rect.x, left) - rect.x, y = Math.max(rect.y, top) - rect.y;
    const width = Math.min(rect.x + rect.width, right) - rect.x - x;
    const height = Math.min(rect.y + rect.height, bottom) - rect.y - y;
    if (width <= 0 || height <= 0) throw new Error(`Unexpected v8 layer bounds: ${name}`);
    const piece = document.createElement('canvas'); piece.width = width; piece.height = height;
    piece.getContext('2d').drawImage(cover, x, y, width, height, 0, 0, width, height);
    context.clearRect(x, y, width, height);
    return { name, image: piece, x, y };
  });
  const wings = original.wings, legs = original.legs;
  const pieces = [
    ...wings.map((part, side) => ({ name: side === 0 ? 'left-wing' : 'right-wing', ...part })),
    ...legs.map((part, side) => ({ name: side === 0 ? 'left-leg' : 'right-leg', ...part })),
    { name: 'body', image: body, x: 0, y: 0 },
    ...foreground
  ];
  // Cache the static pieces at source resolution to avoid seams when scaling their crop edges.
  return { body, cover, legs, wings, foreground, pieces };
}

export function legPoseV8(style, phase, side, strength) {
  const amount = Math.max(0, Math.min(1, strength));
  if (style !== 'legs' || amount === 0) return { x: 0, y: 0, angle: 0 };
  const lifted = Math.max(0, Math.sin(phase * .5 + side * Math.PI));
  return { x: 0, y: -.9 * lifted * lifted * amount, angle: (side === 0 ? .015 : -.015) * amount };
}

export function drawLayeredRigV8(ctx, layers, width, height, phase, strength, clock = 0, style = 'wings') {
  const scale = width / layers.body.width;
  layers.wings.forEach((wing, side) => {
    ctx.save();
    ctx.translate(-width / 2 + (wing.x + wing.pivotX) * scale, -height + (wing.y + wing.pivotY) * scale);
    ctx.rotate(wingPose(clock, side) * (style === 'wings' ? 1.5 : 1));
    ctx.drawImage(wing.image, -wing.pivotX * scale, -wing.pivotY * scale, wing.image.width * scale, wing.image.height * scale);
    ctx.restore();
  });
  layers.legs.forEach((leg, side) => {
    const pose = legPoseV8(style, phase, side, strength);
    const pivotY = style === 'legs' && strength > 0 ? leg.pivotY + 1190 - LEG_PARTS[side].pivot[1] : leg.pivotY;
    ctx.save();
    ctx.translate(-width / 2 + (leg.x + leg.pivotX) * scale,
      -height + (leg.y + pivotY) * scale + pose.y);
    ctx.rotate(pose.angle);
    ctx.drawImage(leg.image, -leg.pivotX * scale, -pivotY * scale, leg.image.width * scale, leg.image.height * scale);
    ctx.restore();
  });
  ctx.drawImage(layers.cover, -width / 2, -height, width, height);
}
