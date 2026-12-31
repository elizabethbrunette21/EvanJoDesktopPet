import { CLIPS, smoothstep } from './motion.mjs';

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

// The palm swings out of the gap between the bead string and the outer lock.
// Keep the elbow moving all the way home, including the last few frames.
export function waveAt(elapsed) {
  const time = Math.min(elapsed, CLIPS.wave.seconds - elapsed);
  const reach = smoothstep(time / .32);
  const lift = smoothstep((time - .025) / .375);
  const phase = Math.max(0, Math.min(1, (elapsed - .34) / .92));
  const swing = Math.cos(4 * Math.PI * phase) * (1 - .12 * smoothstep(phase));
  const angle = 2.66 * (1 - lift) + lift * (.31 + .46 * swing);
  const x = 21.45 + reach * (14.65 + .55 * swing * lift);
  const y = -73.8 + reach * (15.3 + 3.4 * (1 - lift));
  const length = 15;
  return { open: smoothstep((time - .025) / .17), reach, lift, angle, x, y, length,
    handX: x + Math.sin(angle) * length,
    handY: y - Math.cos(angle) * length };
}

export function drawWave(ctx, elapsed) {
  const pose = waveAt(elapsed);
  if (!pose.open) return;
  ctx.save();
  // Close inside the skin of the painted wrist. A straight wipe across the
  // whole gap cuts through the bead and both ink contours on the last frames.
  if (pose.open < 1) {
    ctx.beginPath();
    ctx.arc(33,-61,37 * pose.open,0,2*Math.PI);
    ctx.clip();
  }
  // Keep the white and gold beads in front, including their dark outlines.
  ctx.beginPath();
  ctx.moveTo(30,-85);
  ctx.lineTo(30,-70);
  ctx.bezierCurveTo(32,-69.4,32,-65.6,30,-64);
  ctx.quadraticCurveTo(31.7,-61.5,30,-59);
  ctx.lineTo(30,-39);
  ctx.lineTo(62,-39);
  ctx.lineTo(62,-85);
  ctx.closePath();
  ctx.clip();
  // The moving arm and the backing over the resting wrist share one mask.
  ctx.fillStyle = '#2c1919';
  ctx.beginPath();
  ctx.moveTo(29,-72.1);
  ctx.lineTo(37.3,-69);
  ctx.lineTo(35.6,-50.1);
  ctx.lineTo(29,-55);
  ctx.closePath();
  ctx.fill();
  drawWaveArm(ctx, pose);
  ctx.restore();
}

export function drawWaveArm(ctx, { angle, x, y, length, reach, open }) {
  ctx.save();
  // Root stays fixed under the gold collar. Both segments share the same elbow.
  const arm = new Path2D();
  // At rest the outside edge follows the small patch of skin in the base art.
  // Round the bend as the elbow comes forward to meet the rigid forearm.
  const bend = Math.sin(Math.PI * reach);
  const settle = 1 - open;
  arm.moveTo(15,-77);
  arm.quadraticCurveTo(26,-74,37.15 + .35*reach - 1.7*bend,-68.7 + 4*reach + 1.8*bend);
  arm.bezierCurveTo(37 + 8*reach,-63,35 + 7*reach,-56 + 3*reach,
    35.5 + .5*reach - 2*bend,-51.6 - 1.7*reach - 2.4*bend + settle);
  arm.bezierCurveTo(31,-52.5 - 1.9*reach - 2*bend + settle,27,-58,18,-61);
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
  ctx.fill(forearm);
  // The gold band travels with the elbow and slides back behind the beads.
  ctx.clip(arm);
  ctx.beginPath();
  ctx.moveTo(x+3.5,y-15);
  ctx.quadraticCurveTo(x-5.3,y-6,x-4.1,y+10);
  ctx.lineWidth = 5.5;
  ctx.stroke();
  ctx.strokeStyle = '#e3a944';
  ctx.lineWidth = 2.7;
  ctx.stroke();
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
