const SIZE = { width: 208, height: 256 };
function sizeFor(scale = 1) {
  return { width: 16 + 192 * scale, height: 48 + 208 * scale };
}

function resizedBounds(previous, size, area) {
  // Keep the feet on the same desktop point even on a screen with a negative origin.
  return { ...size, ...clampPosition({
    x: previous.x + (previous.width - size.width) / 2,
    y: previous.y + previous.height - size.height
  }, area, size) };
}

function clampPosition(point, area, size = SIZE) {
  return {
    x: Math.round(Math.max(area.x, Math.min(point.x, area.x + Math.max(0, area.width - size.width)))),
    y: Math.round(Math.max(area.y, Math.min(point.y, area.y + Math.max(0, area.height - size.height))))
  };
}
function validPosition(value) {
  return value !== null && typeof value === 'object' &&
    [value.x, value.y].every(coordinate => Number.isInteger(coordinate) && coordinate >= -2147483648 && coordinate <= 2147483647);
}
function intersectRect(a,b) {
  const x=Math.max(a.x,b.x),y=Math.max(a.y,b.y);
  const right=Math.min(a.x+a.width,b.x+b.width),bottom=Math.min(a.y+a.height,b.y+b.height);
  return right>x&&bottom>y?{x,y,width:right-x,height:bottom-y}:null;
}
// Clip in physical pixels first. A single DWM window may span displays with different scales.
function splitScreenRect(rect, displays, toPhysical, toDip) {
  return displays.flatMap(({ bounds }) => {
    const part = intersectRect(rect, toPhysical(bounds));
    return part ? [toDip(part)] : [];
  });
}
function cornerRoamingArea(point, area, size = SIZE) {
  const available = Math.max(0, area.width - size.width);
  const sideRoom = Math.max(0, Math.floor(area.width / 2) - size.width);
  const margin = Math.min(16, sideRoom), travel = Math.min(88, sideRoom - margin);
  const left = point.x + size.width / 2 <= area.x + area.width / 2;
  return {
    x: left ? area.x + margin : area.x + available - margin - travel,
    width: size.width + travel
  };
}
function insideRoamingArea(point, area, size = SIZE) {
  const max = area.x + Math.max(0, area.width - size.width);
  return Number.isFinite(point?.x) && point.x >= area.x - 2 && point.x <= max + 2;
}
const WALK_SPEED = 30, ACCELERATION = 110, TURN_SECONDS = .48;
class DesktopMotion {
  constructor(x, direction = -1) { this.direction = direction; this.distance = 0; this.reset(x); }
  reset(x) { this.x = x; this.velocity = 0; this.turn = null; }
  stop() {
    if (this.turn !== null && this.turn >= TURN_SECONDS / 2) this.direction *= -1;
    this.turn = null; this.velocity = 0;
  }
  snapshot() {
    return { x: this.x, offsetX: this.x - Math.round(this.x), speed: Math.abs(this.velocity), distance: this.distance,
      direction: this.direction, facing: this.direction * (this.turn === null ? 1 : Math.cos(Math.PI * this.turn / TURN_SECONDS)),
      turning: this.turn !== null };
  }
  step(delta, walking, area, width = SIZE.width) {
    if (!Number.isFinite(delta) || delta <= 0) return this.snapshot();
    const dt = Math.min(delta, .05), min = area.x, max = min + Math.max(0, area.width - width);
    this.x = Math.max(min, Math.min(max, this.x));
    if (max === min) { this.velocity = 0; this.turn = null; return this.snapshot(); }
    if (this.turn !== null) {
      this.turn += dt;
      if (this.turn >= TURN_SECONDS) { this.turn = null; this.direction *= -1; }
      return this.snapshot();
    }
    const edge = this.direction > 0 ? max - this.x : this.x - min;
    if (walking && edge < .5 && Math.abs(this.velocity) < 5) {
      this.velocity = 0; this.turn = 0; return this.snapshot();
    }
    const target = walking ? this.direction * Math.min(WALK_SPEED, Math.sqrt(2 * ACCELERATION * Math.max(0, edge - .25))) : 0;
    const oldVelocity = this.velocity;
    this.velocity += Math.max(-ACCELERATION * dt, Math.min(ACCELERATION * dt, target - this.velocity));
    const oldX = this.x;
    this.x = Math.max(min, Math.min(max, this.x + (oldVelocity + this.velocity) * .5 * dt));
    this.distance += Math.abs(this.x - oldX);
    return this.snapshot();
  }
}
module.exports = { SIZE, sizeFor, resizedBounds, clampPosition, validPosition, intersectRect, splitScreenRect, cornerRoamingArea, insideRoamingArea, DesktopMotion, WALK_SPEED };
