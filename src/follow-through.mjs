// A short, damped pendulum response to walking, pickup, settling and changes of heading.
// Only the lower lengths of the hair and pendants move. World-space inertia survives a flip.
export class FollowThrough {
  offset = 0;
  velocity = 0;
  step(dt, drive) {
    const target = Math.min(1, Math.max(-1, drive));
    for (let t = Math.min(.25, dt); t > 0; t -= 1/120) {
      const h = Math.min(1/120, t);
      this.velocity += ((target - this.offset) * 165 - 16 * this.velocity) * h;
      this.offset += this.velocity * h;
    }
    if (target === 0 && Math.abs(this.offset) < .003 && Math.abs(this.velocity) < .03) {
      this.offset = 0; this.velocity = 0;
    }
    return this.offset;
  }
}

export function makeDrape(cover, cell) {
  const canvas = () => {
    const c = document.createElement('canvas');
    c.width = cover.width; c.height = cover.height;
    return c;
  };
  const body = canvas(), ctx = body.getContext('2d');
  ctx.drawImage(cover,0,0);
  const layers = [];
  // Art-space masks leave the hems and the swinging ends of the bead strings independent.
  const extract = (points, x, y, amount, backing) => {
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const left = Math.min(...xs), top = Math.min(...ys);
    const piece = document.createElement('canvas');
    piece.width = Math.max(...xs) - left;
    piece.height = Math.max(...ys) - top;
    const c = piece.getContext('2d');
    c.translate(cell.x - left, cell.y - top);
    const path = new Path2D();
    for (const [px,py] of points) path.lineTo(px-cell.x,py-cell.y);
    path.closePath();
    c.clip(path); c.drawImage(body,0,0);
    ctx.save(); ctx.clip(path);
    if (backing) {
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = backing; ctx.fillRect(0,0,body.width,body.height);
    } else ctx.clearRect(0,0,body.width,body.height);
    ctx.restore();
    layers.push({piece, x:x-cell.x, y:y-cell.y, dx:left-x, dy:top-y, amount});
  };
  extract([[197,895],[254,896],[228,1168],[183,1165]],227,906,.05,'#392126');
  extract([[812,893],[882,893],[916,1210],[855,1214]],846,902,.05,'#3b2426');
  extract([[52,923],[230,931],[294,1032],[259,1096],[218,1165],[82,1240]],200,932,.031,'#382225');
  extract([[903,916],[1060,917],[1060,1248],[963,1232],[900,1098]],961,919,.034,'#382225');
  extract([[524,1154],[614,1152],[607,1306],[518,1306]],567,1160,.038,'#151011');
  return { body, layers };
}

export function drawDrape(ctx, drape, width, height, flow) {
  ctx.save();
  ctx.translate(-width/2,-height);
  ctx.scale(width/drape.body.width, height/drape.body.height);
  ctx.drawImage(drape.body,0,0);
  for (let i=drape.layers.length-1;i>=0;i--) {
    const {piece, x, y, dx, dy, amount} = drape.layers[i];
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(amount * flow);
    ctx.drawImage(piece,dx,dy);
    ctx.restore();
  }
  ctx.restore();
}
