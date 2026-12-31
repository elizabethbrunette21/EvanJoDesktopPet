const { SIZE, WALK_SPEED } = require('./position.cjs');

const ACCELERATION = 110, YIELD_SPEED = 54, YIELD_ACCELERATION = 155;
const CLEARANCE = 12, EPSILON = 1e-7;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const distance = (a,b) => Math.hypot(b.x-a.x,b.y-a.y);
const validRect = r => r && ['x','y','width','height'].every(k => Number.isFinite(r[k])) && r.width > 0 && r.height > 0;
const contains = (p,r) => p.x > r.left+EPSILON && p.x < r.right-EPSILON && p.y > r.top+EPSILON && p.y < r.bottom-EPSILON;

// A probe can return the same windows in a different order or with extra metadata.
function geometryKey(area, protectedRects) {
  const rects=(Array.isArray(protectedRects)?protectedRects:[]).filter(validRect)
    .map(r=>[r.x,r.y,r.width,r.height]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]||a[3]-b[3]);
  const unique=rects.filter((r,i)=>!i||r.some((value,k)=>value!==rects[i-1][k]));
  return JSON.stringify([validRect(area)?[area.x,area.y,area.width,area.height]:null,unique]);
}

function subtract(region, obstacle) {
  const left=Math.max(region.left,obstacle.left), right=Math.min(region.right,obstacle.right);
  const top=Math.max(region.top,obstacle.top), bottom=Math.min(region.bottom,obstacle.bottom);
  if (left > right || top > bottom || obstacle.left >= region.right || obstacle.right <= region.left ||
      obstacle.top >= region.bottom || obstacle.bottom <= region.top) return [region];
  const pieces=[];
  if (region.left <= obstacle.left) pieces.push({...region,right:left});
  if (region.right >= obstacle.right) pieces.push({...region,left:right});
  if (region.top <= obstacle.top) pieces.push({left,right,top:region.top,bottom:top});
  if (region.bottom >= obstacle.bottom) pieces.push({left,right,top:bottom,bottom:region.bottom});
  return pieces.filter(r => r.left <= r.right && r.top <= r.bottom);
}

function geometry(area, protectedRects, size=SIZE) {
  const valid=validRect(area), fits=valid && area.width >= size.width && area.height >= size.height;
  const bounds={left:valid?area.x:0,top:valid?area.y:0,
    right:valid?area.x+Math.max(0,area.width-size.width):0,
    bottom:valid?area.y+Math.max(0,area.height-size.height):0};
  const rectangles=(Array.isArray(protectedRects)?protectedRects:[]).filter(validRect);
  const expand = margin => rectangles.map(r => ({left:r.x-size.width-margin,right:r.x+r.width+margin,
    top:r.y-size.height-margin,bottom:r.y+r.height+margin}));
  const protectedBounds=expand(CLEARANCE);
  // One extra DIP keeps integer native-window rounding outside the protection boundary.
  const obstacles=expand(CLEARANCE+1);
  let regions=fits?[bounds]:[];
  for (const obstacle of obstacles) regions=regions.flatMap(region=>subtract(region,obstacle));
  return {bounds,protectedBounds,obstacles,regions};
}

function outside(point,bounds) {
  return point.x < bounds.left-EPSILON || point.x > bounds.right+EPSILON ||
    point.y < bounds.top-EPSILON || point.y > bounds.bottom+EPSILON;
}

function isBlocked(point,area,protectedRects=[],size=SIZE) {
  const g=geometry(area,protectedRects,size);
  return !Number.isFinite(point?.x) || !Number.isFinite(point?.y) || !g.regions.length ||
    outside(point,g.bounds) || g.protectedBounds.some(r=>contains(point,r));
}

function nearestSafePosition(point,area,protectedRects=[],size=SIZE) {
  if(!Number.isFinite(point?.x)||!Number.isFinite(point?.y))return null;
  const g=geometry(area,protectedRects,size);
  let nearest=null,nearestDistance=Infinity;
  for(const region of g.regions) {
    const candidate={x:clamp(point.x,region.left,region.right),y:clamp(point.y,region.top,region.bottom)};
    const moved=distance(point,candidate);
    if(moved<nearestDistance){nearest=candidate;nearestDistance=moved;}
  }
  return nearest;
}

function avoidanceState(point,area,protectedRects=[],controls={}) {
  if(controls?.dragging===true)return {yielding:false,hidden:false};
  if(controls?.visible===false||controls?.ready===false)return {yielding:false,hidden:true};
  const target=nearestSafePosition(point,area,protectedRects,controls.size);
  if(!target)return {yielding:false,hidden:true};
  const needsExit=isBlocked(point,area,protectedRects,controls.size)||distance(point,target)>.75;
  if(!needsExit)return {yielding:false,hidden:false};
  if(controls?.paused===true||controls?.resting===true)return {yielding:false,hidden:true};
  return {yielding:true,hidden:false};
}

function segmentClear(a,b,obstacles) {
  return !obstacles.some(r => {
    let enter=0,leave=1;
    for (const [axis,low,high] of [['x','left','right'],['y','top','bottom']]) {
      const delta=b[axis]-a[axis];
      if (Math.abs(delta)<EPSILON) {
        if (a[axis]<=r[low]+EPSILON || a[axis]>=r[high]-EPSILON) return false;
      } else {
        const t1=(r[low]-a[axis])/delta,t2=(r[high]-a[axis])/delta;
        enter=Math.max(enter,Math.min(t1,t2));leave=Math.min(leave,Math.max(t1,t2));
      }
    }
    return enter < leave-EPSILON && leave > EPSILON && enter < 1-EPSILON;
  });
}

// A dock resize or an unrelated window moving needn't restart a walk.
// Revalidate every remaining leg, including bends beyond the next waypoint.
function routeClear(start, route, g) {
  if (!route.length || !g.regions.length || outside(start,g.bounds)) return false;
  let from = start;
  for (const to of route) {
    if (outside(to,g.bounds) || !segmentClear(from,to,g.obstacles)) return false;
    from = to;
  }
  return true;
}

// While leaving a covering window, avoid crossing another window when a clear exit exists.
// Keep the previous exit for near ties so small dialog resizes do not reverse the walk.
function exitTarget(start, g, previous) {
  const obstacles = g.obstacles.filter(r => !contains(start, r));
  const candidates = g.regions.map(r => ({
    x: clamp(start.x, r.left, r.right), y: clamp(start.y, r.top, r.bottom)
  }));
  const cost = p => distance(start, p) + (previous ? Math.min(16, distance(p, previous)) : 0);
  candidates.sort((a, b) => cost(a) - cost(b));
  return candidates.find(p => segmentClear(start, p, obstacles)) ?? candidates[0];
}

function corners(regions) {
  const points=new Map();
  for(const r of regions) for(const x of [r.left,r.right]) for(const y of [r.top,r.bottom]) points.set(`${x},${y}`,{x,y});
  return [...points.values()];
}

function routeBetween(start,target,g) {
  if (segmentClear(start,target,g.obstacles)) return [target];
  const nodes=[start,target,...corners(g.regions)], cost=nodes.map(()=>Infinity), previous=nodes.map(()=>-1), visited=new Set();
  cost[0]=0;
  for(let step=0;step<nodes.length;step++) {
    let current=-1;
    for(let i=0;i<nodes.length;i++) if(!visited.has(i)&&(current<0||cost[i]<cost[current]))current=i;
    if(current<0||!Number.isFinite(cost[current]))break;
    if(current===1) {
      const route=[];for(let i=1;i!==0;i=previous[i])route.unshift(nodes[i]);return route;
    }
    visited.add(current);
    for(let next=1;next<nodes.length;next++) {
      if(visited.has(next)||!segmentClear(nodes[current],nodes[next],g.obstacles))continue;
      const candidate=cost[current]+distance(nodes[current],nodes[next]);
      if(candidate<cost[next]){cost[next]=candidate;previous[next]=current;}
    }
  }
  return [];
}

class FreeRoamMotion {
  constructor(point,direction=-1,random=Math.random,size=SIZE) {
    this.size = size;
    this.direction=direction<0?-1:1;this.distance=0;this.random=random;this.reset(point);
  }
  reset(point) {
    this.x=point.x;this.y=point.y;this.velocity=0;this.turn=null;this.route=[];this.escaping=false;this.blocked=false;this.geometryKey=null;
    this.headingX=this.direction;this.lastExit=null;
  }
  stop() { this.velocity=0;this.turn=null; }
  snapshot() {
    return {x:this.x,y:this.y,offsetX:this.x-Math.round(this.x),offsetY:this.y-Math.round(this.y),
      speed:this.velocity,distance:this.distance,direction:this.direction,facing:this.direction,headingX:this.headingX,
      turning:false,blocked:this.blocked};
  }
  chooseRoute(g) {
    const start={x:this.x,y:this.y};
    for(let attempt=0;attempt<12;attempt++) {
      const region=g.regions[Math.min(g.regions.length-1,Math.floor(clamp(this.random(),0,.999999)*g.regions.length))];
      const target={x:region.left+clamp(this.random(),0,1)*(region.right-region.left),
        y:region.top+clamp(this.random(),0,1)*(region.bottom-region.top)};
      if(distance(start,target)<24)continue;
      const route=routeBetween(start,target,g);if(route.length)return route;
    }
    for(const target of corners(g.regions).sort((a,b)=>distance(start,b)-distance(start,a))) {
      if(distance(start,target)<EPSILON)continue;
      const route=routeBetween(start,target,g);if(route.length)return route;
    }
    return [];
  }
  step(delta,walking,area,protectedRects=[]) {
    const key=geometryKey(area,protectedRects);
    if(key!==this.geometryKey) {
      this.g=geometry(area,protectedRects,this.size);
      this.geometryKey=key;
      // An escape is tied to the covering window and must always be reassessed.
      if (this.escaping || !routeClear(this,this.route,this.g)) {
        this.lastExit = this.escaping ? this.route[0] : null;
        this.route=[];this.escaping=false;this.stop();
      }
    }
    const g=this.g;
    const point={x:this.x,y:this.y};
    this.blocked=!g.regions.length||outside(point,g.bounds)||g.protectedBounds.some(r=>contains(point,r));
    if(!Number.isFinite(delta)||delta<=0)return this.snapshot();
    const dt=Math.min(delta,.05);
    if(outside(point,g.bounds)) {
      this.x=clamp(this.x,g.bounds.left,g.bounds.right);this.y=clamp(this.y,g.bounds.top,g.bounds.bottom);this.stop();this.route=[];this.escaping=false;
    }
    if(!g.regions.length) {this.stop();this.route=[];this.escaping=false;return this.snapshot();}
    const planningBlocked=g.obstacles.some(r=>contains({x:this.x,y:this.y},r));
    if(this.escaping&&!planningBlocked) {
      // The retreat ends here; never continue an obsolete escape route as a random walk.
      this.route=[];this.escaping=false;this.stop();return this.snapshot();
    }
    if(planningBlocked&&!this.escaping) {
      this.route = [exitTarget(this, g, this.lastExit)];
      this.lastExit = null;
      this.escaping = true;
    } else if(!this.route.length&&walking) this.route=this.chooseRoute(g);
    if(!this.route.length) {this.stop();return this.snapshot();}
    const target=this.route[0],dx=target.x-this.x,dy=target.y-this.y,length=Math.hypot(dx,dy);
    const direction=Math.abs(dx)>.1?(dx<0?-1:1):this.direction;
    this.direction=direction;
    const acceleration = this.escaping ? YIELD_ACCELERATION : ACCELERATION;
    const speed = this.escaping ? YIELD_SPEED : WALK_SPEED;
    const oldSpeed = this.velocity;
    // Reserve the distance travelled during this frame before braking into a corner.
    const halfStep = acceleration * dt * .5;
    const brakingSpeed = Math.sqrt(halfStep ** 2 + 2 * acceleration * Math.max(0, length - oldSpeed * dt * .5)) - halfStep;
    const desired = walking ? Math.min(speed, brakingSpeed) : 0;
    this.velocity += clamp(desired - oldSpeed, -acceleration * dt, acceleration * dt);
    const amount = walking && length <= halfStep * dt && oldSpeed <= 2 * halfStep
      ? length : Math.min(length, (oldSpeed + this.velocity) * .5 * dt);
    if(length>EPSILON && amount>0) {
      this.headingX=dx/length;this.x+=this.headingX*amount;this.y+=dy/length*amount;this.distance+=amount;
    }
    if(amount>=length-EPSILON) {this.x=target.x;this.y=target.y;this.velocity=0;this.route.shift();}
    this.blocked=g.protectedBounds.some(r=>contains({x:this.x,y:this.y},r));
    return this.snapshot();
  }
}

module.exports={FreeRoamMotion,isBlocked,nearestSafePosition,avoidanceState};
