// In the original dragged pose these are pale fabric, just above the two round legs.
const PANELS = [
  { contour: [[156, 997], [173, 986], [175, 1010]], shade: ['#211b1b', '#151113'] },
  { contour: [[208, 991], [220, 1028], [194, 1018]], shade: ['#272021', '#1a1516'] }
];

export function paintGrabCloth(ctx) {
  ctx.save();
  // Recolor the existing fabric with adjacent charcoal tones, preserving its original edge alpha.
  ctx.globalCompositeOperation = 'source-atop';
  for (const { contour, shade } of PANELS) {
    const gradient = ctx.createLinearGradient(0, Math.min(...contour.map(p => p[1])), 0, Math.max(...contour.map(p => p[1])));
    gradient.addColorStop(0, shade[0]); gradient.addColorStop(1, shade[1]);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    for (const [i, [x, y]] of contour.entries()) {
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
