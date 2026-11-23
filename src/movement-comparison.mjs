// Experimental A/B poses. The original rig and source artwork remain unchanged.
export function comparisonLegPose(style, phase, side, strength) {
  const amount = Math.max(0, Math.min(1, strength));
  if (style !== 'legs' || amount === 0) return { x: 0, y: 0, angle: 0 };
  const outward = side === 0 ? -1 : 1;
  return {
    x: 0,
    y: -Math.max(0, Math.sin(phase * .5 + side * Math.PI)) * .16 * amount,
    angle: -outward * .04 * amount
  };
}

export function comparisonWingPose(style, clock, side) {
  return Math.sin(clock * Math.PI * 2 / 3.6) * (style === 'wings' ? .018 : .012) * (side === 0 ? 1 : -1);
}

export function drawMovementComparison(ctx, layers, width, height, phase, strength, clock, style) {
  const scale = width / layers.body.width;
  (layers.wings || []).forEach((wing, side) => {
    ctx.save();
    ctx.translate(-width / 2 + (wing.x + wing.pivotX) * scale, -height + (wing.y + wing.pivotY) * scale);
    ctx.rotate(comparisonWingPose(style, clock, side));
    ctx.drawImage(wing.image, -wing.pivotX * scale, -wing.pivotY * scale, wing.image.width * scale, wing.image.height * scale);
    ctx.restore();
  });
  layers.legs.forEach((leg, side) => {
    const pose = comparisonLegPose(style, phase, side, strength);
    // Both B legs hinge at source y=1190; A retains the original attachment exactly.
    const pivotY = style === 'legs' && side === 0 ? leg.pivotY - 35 : leg.pivotY;
    ctx.save();
    ctx.translate(-width / 2 + (leg.x + leg.pivotX) * scale + pose.x,
      -height + (leg.y + pivotY) * scale + pose.y);
    ctx.rotate(pose.angle);
    ctx.drawImage(leg.image, -leg.pivotX * scale, -pivotY * scale, leg.image.width * scale, leg.image.height * scale);
    ctx.restore();
  });
  ctx.drawImage(layers.body, -width / 2, -height, width, height);
}
