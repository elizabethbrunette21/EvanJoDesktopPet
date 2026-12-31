import { smoothstep } from './motion.mjs';

function cut(image, contour, pivotX, pivotY) {
  const xs = contour.map(p => p[0]), ys = contour.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  const piece = document.createElement('canvas');
  piece.width = Math.max(...xs) - x + 1;
  piece.height = Math.max(...ys) - y + 1;
  const c = piece.getContext('2d');
  c.beginPath();
  for (const [cx, cy] of contour) c.lineTo(cx - x, cy - y);
  c.closePath(); c.clip();
  c.drawImage(image, -x, -y);
  return { image: piece, x: x - pivotX, y: y - pivotY };
}

// The gesture grows out of the exposed shoulder beside the inner strand of beads.
// Coordinates are in the standing pose's logical space relative to its baseline.
export function waveAt(elapsed) {
  const time = Math.min(elapsed, 1.6 - elapsed);
  const reveal = smoothstep(time / .09);
  const reach = smoothstep((time - .09) / .245);
  const lift = smoothstep((time - .09) / .31);
  const phase = Math.max(0, Math.min(1, (elapsed - .34) / .92));
  const swing = Math.cos(4 * Math.PI * phase) * (1 - .12 * smoothstep(phase));
  const angle = 2.61 * (1 - lift) + lift * (.31 + .46 * swing);
  // A short, rigid forearm unfolds from the tucked pose. Its dimensions
  // stay fixed as it rotates, including during the lift and return.
  const x = 28 + reach * (7 + .55 * swing * lift);
  const y = -65 + reach * (6.5 + 1.6 * (1 - lift));
  const length = 15;
  return { reveal, lift, angle, x, y, length,
    handX: x + Math.sin(angle) * length,
    handY: y - Math.cos(angle) * length };
}

export function drawWave(ctx, elapsed) {
  const pose = waveAt(elapsed);
  if (!pose.reveal) return;
  ctx.save();
  ctx.globalAlpha *= pose.reveal;
  // The standing hand sits between a bead string and the lock of hair.
  // Continue the dark lock behind the elbow while that hand is lifted.
  ctx.fillStyle = '#2c1919';
  ctx.beginPath();
  ctx.moveTo(29.6,-72.1);
  ctx.lineTo(37.3,-69);
  ctx.lineTo(35.6,-50.1);
  ctx.lineTo(29,-55);
  ctx.quadraticCurveTo(28.4,-59,31,-65);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  drawWaveArm(ctx, pose);
}

// Keep the arm independent of its backing so we can check the real silhouette.
// Fade in the tucked pose as a unit to keep internal strokes hidden.
let tucked;
export function drawWaveArm(ctx, pose) {
  if (!pose.reveal) return;
  if (pose.reveal === 1) return drawArm(ctx, pose);
  if (!tucked) {
    tucked = document.createElement('canvas');
    tucked.width = 160;
    tucked.height = 160;
    const ink = tucked.getContext('2d');
    ink.scale(4,4);
    ink.translate(-6,84);
    drawArm(ink, waveAt(0));
  }
  ctx.save();
  ctx.globalAlpha *= pose.reveal;
  ctx.drawImage(tucked,6,-84,40,40);
  ctx.restore();
}

function drawArm(ctx, {angle, x, y, length}) {
  ctx.save();
  // Root stays fixed under the gold collar. Both segments share the same elbow.
  const arm = new Path2D();
  arm.moveTo(15,-77);
  arm.quadraticCurveTo(23,-75,x+3,y-5);
  arm.bezierCurveTo(x+6.7,y-2,x+5.8,y+5.4,x-1,y+5.4);
  arm.quadraticCurveTo(24,y+5,18,-61);
  arm.quadraticCurveTo(18,-68,12,-72);
  arm.closePath();
  const palm = new Path2D();
  const radius = 5.7;
  palm.moveTo(-4.85,0);
  palm.bezierCurveTo(-4.9,-length*.45,-radius,-length*.65,-radius,-length);
  palm.arc(0,-length,radius,Math.PI,2*Math.PI);
  palm.bezierCurveTo(radius,-length*.65,4.9,-length*.45,4.85,0);
  palm.arc(0,0,4.85,0,Math.PI);
  palm.closePath();
  const forearm = new Path2D();
  forearm.addPath(palm,new DOMMatrix().translate(x,y).rotate(angle * 180 / Math.PI));
  // Outline the union only. A dividing line here would visually sever the elbow.
  ctx.strokeStyle = '#160c0b';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.stroke(arm);
  ctx.stroke(forearm);
  ctx.fillStyle = '#ffded1';
  ctx.fill(arm);
  const skin = ctx.createLinearGradient(x+4,y,x-2,y-length-6);
  skin.addColorStop(0,'#ffded1');
  skin.addColorStop(1,'#ffede4');
  ctx.fillStyle = skin;
  ctx.save();
  ctx.clip(arm);
  ctx.beginPath();
  ctx.moveTo(29,-74);
  ctx.quadraticCurveTo(22,-69,22,-56);
  ctx.lineWidth = 5.5;
  ctx.stroke();
  ctx.strokeStyle = '#e3a944';
  ctx.lineWidth = 2.7;
  ctx.stroke();
  ctx.restore();
  ctx.fill(forearm);
  ctx.restore();
}

// Keep the lap, hands and both whole legs planted. The necklace, chin and hair overlap
// the lap, so moving the upper layer never exposes an unpainted strip across the torso.
export function seatOffset(index, elapsed, travel) {
  let time = travel.waking ? 2.4 - elapsed : elapsed;
  if (travel.responsePhase === 'wake') time = .8 - elapsed;
  if (travel.responsePhase === 'settle') time = .2 + elapsed;
  const bend = smoothstep((time - .08) / .64);
  return 12 * (bend - index);
}

export function drawSeat(ctx, sheet, cell, left, scale, dy) {
  const {width:w, height:h, x, y} = cell;
  ctx.save();
  ctx.translate(left, -h * scale);
  ctx.scale(scale, scale);
  const seam = cell.anchorX;
  // Follow the hair tips down either side of the pendant.
  const top = new Path2D();
  top.moveTo(0,0); top.lineTo(w,0); top.lineTo(w,222);
  top.lineTo(seam+75,226); top.lineTo(seam+48,225); top.lineTo(seam+26,197);
  top.lineTo(seam-39,198); top.lineTo(seam-63,231); top.lineTo(0,230); top.closePath();
  ctx.save();
  const bottom = new Path2D();
  bottom.addPath(top, new DOMMatrix().translate(0, Math.min(0,dy/scale)-2));
  bottom.rect(0,0,w,h);
  ctx.clip(bottom, 'evenodd');
  ctx.drawImage(sheet.image,x,y,w,h,0,0,w,h);
  ctx.restore();
  ctx.translate(0,dy/scale);
  ctx.clip(top);
  ctx.drawImage(sheet.image,x,y,w,h,0,0,w,h);
  ctx.restore();
}

// A short curtain of the original back hair passes over the near cheek as he turns.
export function turnAt(elapsed) {
  const time = Math.max(0, Math.min(elapsed, 2.2 - elapsed));
  return { sweep: smoothstep((time - .32) / .25), travel: smoothstep(time / .54),
    follow: Math.sin(Math.PI * smoothstep((time - .51) / .42)) };
}

export function makeCurtain(sheet) {
  return cut(sheet.image, [[909,745],[937,747],[963,762],[988,794],[1000,834],[1005,901],
    [998,946],[980,970],[968,990],[954,1019],[930,1040],[923,1042],
    [910,1028],[896,1008],[891,981],[885,944],[886,905],[897,855],[902,801]], 910, 754);
}

export function drawTurn(ctx, curtain, elapsed, scale) {
  const { sweep } = turnAt(elapsed);
  if (!sweep) return;
  ctx.save();
  ctx.translate(22 - 30 * sweep, -199);
  ctx.rotate(.29 * sweep);
  ctx.scale(scale,scale);
  ctx.drawImage(curtain.image, curtain.x, curtain.y);
  ctx.restore();
}
