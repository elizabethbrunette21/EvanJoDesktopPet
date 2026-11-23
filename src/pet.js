import { Behavior, CLIPS, grabAmountAt } from './motion.mjs';
import { SpritePlayer } from './sprites.mjs';
import { MotionStepper } from './motion-step.mjs';
import { WHOLE_LEG_STEP_DISTANCE } from './generated-leg-rig-v9.mjs';
const pet = document.querySelector('#pet'), bubble = document.querySelector('#bubble'), status = document.querySelector('#status');
const behavior = new Behavior(), player = new SpritePlayer(document.querySelector('#sprite'));
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let settings = { paused: false, resting: false, visible: true, direction: -1, roaming: false, manualWalking: false,
  movementStyle: 'legs', observingMovement: false };
let pointer = null, moved = false, timer, phraseIndex = 0, raf = 0, lastTime = null, clock = 0, loaded = false, running = false, generation = 0;
let travel = { offsetX: 0, offsetY: 0, speed: 0, distance: 0, direction: -1, facing: -1, turning: false, blocked: false, yielding:false, x: 0, y: 0 };
let mouse, passthrough, animationAvailable, motionFailed = false;
let legStrength = 0, grab = null;
function updatePassthrough() {
  const next = !pointer && (!mouse || !player.hitTest(mouse.x, mouse.y));
  if (next !== passthrough) { passthrough = next; window.evan.setPassthrough(next); }
}
const drawTimes = [], frameTimes = [], stepTimes = [], hitTimes = [];
const record = (values, value) => { values.push(value); if (values.length > 1200) values.shift(); };
const percentile = (values, p) => values.length ? [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * p)] : 0;
const stepper = new MotionStepper(async (delta, walking) => {
  const start = performance.now(), result = await window.evan.step(delta, walking);
  record(stepTimes, performance.now() - start); return result;
}, result => { travel = result; }, error => {
  motionFailed = true; syncLoop();
  status.hidden = false; status.textContent = '移动暂时停止，请重新打开 Evan。'; console.error(error);
});
function draw(still = false) {
  const start = performance.now();
  const moving = travel.speed > .5 || legStrength > .015;
  const wantsWalk = moving && behavior.current !== 'dragged' ? 'walk' : behavior.current;
  const state = wantsWalk === 'walk' && !settings.roaming && !settings.manualWalking &&
    !travel.yielding && !pointer?.walking ? 'idle' : wantsWalk;
  const grabAmount = grabAmountAt(grab, clock);
  if (grab && !grab.held && grabAmount === 0 && (legStrength === 0 || state === 'walk')) grab = null;
  // The source art faces screen left before mirroring.
  player.draw(state, behavior.elapsed, clock, -travel.direction, still, {
    ...travel, movementStyle: settings.movementStyle,
    phase: travel.distance / (settings.movementStyle === 'legs' ? WHOLE_LEG_STEP_DISTANCE : 20) * Math.PI * 2,
    strength: legStrength, grabAmount: grab ? grabAmount : undefined
  });
  record(drawTimes, performance.now() - start);
  pet.dataset.state = behavior.current; pet.dataset.renderState = state; pet.dataset.frames = String(player.frames);
  const hitStart = performance.now(); updatePassthrough(); record(hitTimes, performance.now() - hitStart);
}
function frame(time) {
  raf = 0;
  const token = generation;
  const delta = lastTime === null ? 0 : Math.min((time - lastTime) / 1000, .05);
  if (lastTime !== null) record(frameTimes, time - lastTime);
  lastTime = time; clock += delta;
  // The comparison session holds only walking; manual actions and rest keep their normal lifecycle.
  if (settings.observingMovement && behavior.current === 'walk' && !behavior.paused && !behavior.reduced) {
    behavior.elapsed = (behavior.elapsed + delta) % CLIPS.walk.seconds;
  } else behavior.tick(delta);
  const walking = !pointer && (travel.yielding || (behavior.current === 'walk' && (settings.roaming||settings.manualWalking)));
  if (!pointer && (walking || travel.speed > 0 || travel.turning)) stepper.request(delta, walking);
  const strength = Math.min(1, travel.speed / 25);
  legStrength += (strength - legStrength) * -Math.expm1(-delta / .045);
  if (strength === 0 && legStrength <= .015) legStrength = 0;
  if (token !== generation || !running) return;
  draw(); raf = requestAnimationFrame(frame);
}
function syncLoop() {
  behavior.paused = settings.paused; behavior.reduced = reduced.matches;
  const available=loaded&&settings.visible&&!settings.paused&&!reduced.matches&&!motionFailed;
  if(available!==animationAvailable){animationAvailable=available;window.evan.setAnimationAvailable(available);}
  if (!loaded) return;
  const animate = settings.visible && !settings.paused && !reduced.matches && !motionFailed;
  if (!animate) {
    generation++; stepper.reset(); running = false; cancelAnimationFrame(raf); raf = 0; lastTime = null; window.evan.stop();
    // Pausing holds the exact rendered pose; only reduced motion deliberately chooses a static pose.
    if (reduced.matches && settings.visible && !settings.paused) draw(true);
  } else if (!running) { generation++; running = true; lastTime = null; raf = requestAnimationFrame(frame); }
}
function invalidateFrame() {
  generation++; stepper.reset(); cancelAnimationFrame(raf); raf = 0; running = false; lastTime = null;
}
function action(name) {
  if (settings.resting || !behavior.play(name)) return;
  invalidateFrame();
  window.evan.stop(); travel = { ...travel, speed: 0, turning: false }; legStrength = 0;
  if (loaded) draw(reduced.matches); syncLoop();
}
function greet() {
  if (settings.resting) return;
  bubble.textContent = ['我在。', '嗯？是在叫我吗。', '陪你待一会儿。'][phraseIndex++ % 3];
  bubble.hidden = false; action(phraseIndex % 2 ? 'wave' : 'look');
  clearTimeout(timer); timer = setTimeout(() => { bubble.hidden = true; }, 2200);
}
pet.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  invalidateFrame();
  pointer = { id: event.pointerId, x: event.screenX, y: event.screenY, walking: player.lastSample?.state === 'walk' }; moved = false;
  pet.setPointerCapture(event.pointerId); window.evan.dragStart(); travel = { ...travel, offsetX: 0, offsetY: 0, speed: 0, turning: false };
  updatePassthrough();
  syncLoop();
});
pet.addEventListener('pointermove', event => {
  if (!pointer) return;
  if (!moved && Math.hypot(event.screenX - pointer.x, event.screenY - pointer.y) > 4) {
    moved = true;
    if (!settings.resting) {
      grab = { from: grabAmountAt(grab, clock), start: clock, held: true };
      behavior.play('dragged');
      if (loaded && reduced.matches) draw(true);
    }
  }
  if (moved) window.evan.dragMove();
});
function finishDrag(cancelled = false) {
  if (!pointer) return;
  invalidateFrame();
  pointer = null; window.evan.dragEnd(); travel = { ...travel, offsetX: 0, offsetY: 0, speed: 0, turning: false };
  if (moved && grab?.held) {
    grab = { from: grabAmountAt(grab, clock), start: clock, held: false };
    if (!settings.resting) behavior.play('idle');
    if (loaded && reduced.matches) draw(true);
  }
  if (cancelled) moved = true;
  updatePassthrough(); syncLoop();
}
pet.addEventListener('pointerup', () => finishDrag());
pet.addEventListener('pointercancel', () => finishDrag(true));
pet.addEventListener('lostpointercapture', () => finishDrag(true));
window.addEventListener('blur', () => finishDrag(true));
pet.addEventListener('click', () => { if (!moved) greet(); moved = false; });
pet.addEventListener('contextmenu', event => { event.preventDefault(); window.evan.menu(); });
window.evan.onCursor(point => { mouse = point; updatePassthrough(); });
window.evan.onSettings(value => {
  const wasResting = settings.resting;
  if (value.resting !== settings.resting || value.roaming !== settings.roaming ||
      value.manualWalking !== settings.manualWalking || value.movementStyle !== settings.movementStyle || value.observingMovement !== settings.observingMovement ||
      value.motion?.yielding !== travel.yielding) invalidateFrame();
  settings = value;
  behavior.setRoaming(value.roaming);
  if (value.motion && !pointer) travel = value.motion;
  if (value.resting !== wasResting) behavior.setRest(value.resting);
  syncLoop();
});
window.evan.onAction(action); reduced.addEventListener('change', syncLoop);
try {
  await player.load(); loaded = true; status.hidden = true; pet.dataset.ready = 'true';
  window.petDiagnostics = { resetTiming: () => { for (const values of [drawTimes, frameTimes, stepTimes, hitTimes]) values.length = 0; }, snapshot: () => ({ state: behavior.current, renderState: pet.dataset.renderState, elapsed: behavior.elapsed, frames: player.frames,
    ready: loaded, sheets: player.sheets.size, paused: behavior.paused, reduced: behavior.reduced, visible: settings.visible, clock,
    movementStyle: settings.movementStyle, observingMovement: settings.observingMovement, manualWalking: settings.manualWalking, passthrough,
    renderFacing: -player.lastSample?.direction, grabAmount: player.lastSample?.travel.grabAmount ?? 0,
    motion: { ...travel }, renderP95Ms: percentile(drawTimes, .95), frameP95Ms: percentile(frameTimes, .95),
    timing: { samples: frameTimes.length, frameP50Ms: percentile(frameTimes,.5), frameP99Ms: percentile(frameTimes,.99),
      frameMaxMs: Math.max(0,...frameTimes), framesOver25Ms: frameTimes.filter(t=>t>25).length,
      stepP99Ms: percentile(stepTimes,.99), stepMaxMs: Math.max(0,...stepTimes),
      hitP99Ms: percentile(hitTimes,.99), hitMaxMs: Math.max(0,...hitTimes) },
    cells: Object.fromEntries([...player.sheets].map(([key, sheet]) => [key, sheet.cells.length])), clips: Object.keys(CLIPS) }) };
  draw(reduced.matches); syncLoop();
} catch (error) {
  status.textContent = '动作素材加载失败，请重新打开 Evan。'; status.hidden = false;
  pet.dataset.error = error.message; console.error(error);
}
