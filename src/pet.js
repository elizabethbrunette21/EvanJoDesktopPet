import { Behavior, CLIPS, grabAmountAt } from './motion.mjs';
import { SpritePlayer } from './sprites.mjs';
import { Attention, ReplyBook } from './companion.mjs';
import { FollowThrough } from './follow-through.mjs';
import { MotionStepper } from './motion-step.mjs';
import { WHOLE_LEG_STEP_DISTANCE } from './generated-leg-rig-v9.mjs';
const pet = document.querySelector('#pet'), bubble = document.querySelector('#bubble'), status = document.querySelector('#status');
const behavior = new Behavior(), player = new SpritePlayer(document.querySelector('#sprite'));
const frameRoot = document.querySelector('main');
let paintedMotion;
function placeFrame() {
  if (travel.localX === undefined) return;
  if (travel.localX !== paintedMotion?.localX || travel.localY !== paintedMotion?.localY) {
    frameRoot.style.transform = `translate3d(${travel.localX}px, ${travel.localY}px, 0)`;
  }
  paintedMotion = travel;
}
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let settings = { paused: false, resting: false, visible: true, direction: -1, roaming: false, manualWalking: false,
  movementStyle: 'legs', observingMovement: false };
let pointer = null, moved = false, skipClick = false, timer, raf = 0, lastTime = null, clock = 0, loaded = false, running = false;
let travel = { offsetX: 0, offsetY: 0, speed: 0, distance: 0, direction: -1, facing: -1, turning: false, blocked: false, yielding:false, x: 0, y: 0 };
let mouse, passthrough, animationAvailable, motionFailed = false;
const book = new ReplyBook(), attention = new Attention(), drape = new FollowThrough();
let dragLineUntil = 0, dragImpulse = 0;
let legStrength = 0, grab = null, pendingWalkId = null;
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
  placeFrame();
  player.resize();
  const moving = travel.speed > .5 || legStrength > .015;
  const wantsWalk = travel.yielding || (moving && !behavior.response && behavior.current !== 'dragged')
    ? 'walk' : still && behavior.resting && !behavior.response ? 'sleep' : behavior.current;
  const state = wantsWalk === 'walk' && !settings.roaming && !settings.manualWalking &&
    !travel.yielding && !pointer?.walking ? 'idle' : wantsWalk;
  const grabAmount = grabAmountAt(grab, clock);
  if (grab && !grab.held && grabAmount === 0 && (legStrength === 0 || state === 'walk')) grab = null;
  // The source art faces screen left before mirroring.
  player.draw(state, behavior.elapsed, clock, -travel.direction, still, {
    ...travel, offsetX: 0, offsetY: 0, flow: drape.offset, gaze: attention.gaze, movementStyle: settings.movementStyle, responsePhase: behavior.response?.phase,
    waking: behavior.current === 'sit' && behavior.queue[0] === 'stretch',
    phase: travel.distance / (settings.movementStyle === 'legs' ? WHOLE_LEG_STEP_DISTANCE : 20) * Math.PI * 2,
    strength: legStrength, grabAmount: grab ? grabAmount : undefined
  });
  bubble.hidden = settings.bubbles === false || travel.yielding ||
    (behavior.response?.phase !== 'greet' && clock >= dragLineUntil);
  record(drawTimes, performance.now() - start);
  pet.dataset.state = behavior.current; pet.dataset.renderState = state; pet.dataset.frames = String(player.frames);
  const hitStart = performance.now(); updatePassthrough(); record(hitTimes, performance.now() - hitStart);
}
function scheduleFrame() {
  // Only the wing tips move at rest. Keep the native refresh rate for stepping and close contact.
  const quiet = !pointer && !grab && !drape.offset && !attention.gaze && !travel.yielding && !travel.speed && !legStrength;
  if (quiet && behavior.resting && behavior.current === 'sleep' && behavior.elapsed >= 3) {
    // Sustained rest holds the same key until an input or settings change wakes it.
    invalidateFrame();
    return;
  }
  const delay = reduced.matches ? 100 : quiet && behavior.current === 'idle' ? 80 :
    quiet && behavior.current === 'sleep' && behavior.elapsed > 1.6 ? 160 : 0;
  if (delay) timer = setTimeout(() => frame(performance.now()), delay);
  else raf = requestAnimationFrame(frame);
}
function frame(time) {
  // Chromium may update matches before dispatching the media-query change event.
  if (behavior.reduced !== reduced.matches) { invalidateFrame(); syncLoop(); return; }
  const delta = lastTime === null ? 0 : Math.max(0, Math.min((time - lastTime) / 1000, .25));
  if (lastTime !== null) record(frameTimes, time - lastTime);
  lastTime = time; clock += delta;
  const wasResting = behavior.resting;
  if (!travel.yielding && (!pointer || behavior.response)) {
    if (settings.observingMovement && behavior.current === 'walk' && !behavior.reduced) {
      behavior.elapsed = (behavior.elapsed + delta) % CLIPS.walk.seconds;
    } else behavior.tick(delta);
  }
  if (wasResting && !behavior.resting) window.evan.finishRest(settings.restId);
  const walking = travel.yielding || (behavior.current === 'walk' && (settings.roaming || settings.manualWalking));
  if (!pointer && !reduced.matches && (walking || travel.speed > 0 || travel.turning)) stepper.request(delta, walking);
  if (pendingWalkId !== null && !behavior.manualWalkPending && !travel.speed && !travel.yielding) {
    window.evan.finishWalk(pendingWalkId);
    pendingWalkId = null;
  }
  const strength = Math.min(1, travel.speed / 25);
  legStrength += (strength - legStrength) * -Math.expm1(-delta / .065);
  if (strength === 0 && legStrength <= .015) legStrength = 0;
  const hover = !passthrough && !pointer && !grab && !walking && behavior.current === 'idle' && mouse;
  const aim = hover ? Math.max(-1, Math.min(1, (mouse.x - travel.localX - pet.offsetLeft - pet.clientWidth / 2) / (pet.clientWidth * .29))) : null;
  attention.step(delta, aim);
  const momentum = strength * ((travel.headingX ?? 0) * .74 + .18 * Math.sin(travel.distance / 2.3));
  const tug = grabAmountAt(grab, clock) * (.38 * Math.sin(clock * 5.6) + dragImpulse);
  drape.step(delta, momentum + tug);
  dragImpulse *= Math.exp(-delta * 9);
  draw(reduced.matches);
  if (behavior.reduced && !behavior.response) invalidateFrame();
  else scheduleFrame();
}
function syncLoop() {
  behavior.paused = settings.paused; behavior.reduced = reduced.matches;
  const active = loaded && settings.visible && !settings.paused && !motionFailed;
  const available = active && !reduced.matches;
  // A covered window can still walk out as soon as the foreground leaves a safe opening.
  if (available !== animationAvailable) {
    animationAvailable = available;
    window.evan.setAnimationAvailable(available);
  }
  if (!loaded) return;
  if (!active || settings.obscured || (reduced.matches && !behavior.response)) {
    invalidateFrame();
    window.evan.stop();
    if (active && reduced.matches && !settings.obscured) draw(true);
  } else if (!running) {
    running = true;
    raf = requestAnimationFrame(frame);
  }
}
function invalidateFrame() {
  stepper.reset(); clearTimeout(timer); cancelAnimationFrame(raf); running = false; lastTime = null;
}
function showAction() {
  dragLineUntil = 0;
  invalidateFrame();
  window.evan.stop(); travel = { ...travel, speed: 0, turning: false }; legStrength = 0;
  if (loaded) draw(reduced.matches);
  syncLoop();
}
function action(name) {
  if (settings.resting || !behavior.play(name)) return;
  pendingWalkId = name === 'walk' ? settings.walkId : null;
  showAction();
}
function greet() {
  if (behavior.response || settings.paused || travel.yielding) return;
  const [name, phrase] = book.take(behavior.sleeping ? 'sleep' : behavior.current);
  if (!behavior.respond(name)) return;
  bubble.textContent = phrase;
  showAction();
}

function dragReply(key) {
  if (settings.bubbles === false || settings.paused || reduced.matches || behavior.response) return;
  bubble.textContent = book.take(key)[1];
  dragLineUntil = clock + 1.55;
}
function desktopPoint(event) {
  return { x: Math.round(event.screenX), y: Math.round(event.screenY) };
}
pet.addEventListener('pointerdown', event => {
  if (pointer || !event.isPrimary || event.button !== 0) return;
  skipClick = !!behavior.response;
  if (!skipClick) invalidateFrame();
  pointer = { id: event.pointerId, x: event.screenX, y: event.screenY, walking: player.lastSample?.state === 'walk' }; moved = false;
  pet.setPointerCapture(event.pointerId); window.evan.dragStart(desktopPoint(event)); travel = { ...travel, speed: 0, turning: false };
  updatePassthrough();
  syncLoop();
});
function updateDrag(event) {
  if (!moved && Math.hypot(event.screenX - pointer.x, event.screenY - pointer.y) > 4) {
    moved = true;
    if (!settings.resting && !settings.paused) {
      grab = { from: grabAmountAt(grab, clock), start: clock, held: true };
      behavior.play('dragged');
      dragReply('pickup');
      travel = { ...travel, offsetX: 0, offsetY: 0 };
      invalidateFrame(); syncLoop();
      if (loaded && reduced.matches) draw(true);
    }
  }
  if (moved) {
    dragImpulse = Math.max(-1, Math.min(1, (event.screenX - (pointer.lastX ?? pointer.x)) / 18));
    pointer.lastX = event.screenX;
    window.evan.dragMove(desktopPoint(event));
  }
}
pet.addEventListener('pointermove', event => {
  if (event.pointerId !== pointer?.id) return;
  if (!(event.buttons & 1)) return finishDrag();
  updateDrag(event);
});
// A paused renderer has no next frame to finish a drop or clear its bubble.
function settleGrab() {
  dragLineUntil = 0;
  grab = null;
  dragImpulse = 0;
  legStrength = 0;
  if (loaded) draw(true);
}
function finishDrag(release, notify = true) {
  const cancelled = !release;
  if (!pointer) return;
  if (moved || !skipClick) invalidateFrame();
  const { id } = pointer;
  pointer = null;
  if (cancelled && pet.hasPointerCapture(id)) pet.releasePointerCapture(id);
  if (notify) window.evan.dragEnd(moved && release ? desktopPoint(release) : null);
  if (moved && grab?.held) {
    dragLineUntil = 0;
    if (!settings.resting) {
      behavior.play('idle');
      if (!cancelled) dragReply('drop');
    }
    if (settings.paused || reduced.matches) settleGrab();
    else grab = { from: grabAmountAt(grab, clock), start: clock, held: false };
  }
  if (cancelled) moved = true;
  updatePassthrough(); syncLoop();
}
for (const type of ['pointerup','pointercancel','lostpointercapture']) {
  pet.addEventListener(type, event => {
    if (event.pointerId !== pointer?.id) return;
    // A quick flick can cross the threshold without an intervening move event.
    if (type === 'pointerup' && !moved) updateDrag(event);
    finishDrag(type === 'pointerup' ? event : null);
  });
}
window.addEventListener('blur', () => finishDrag());
window.evan.onDragCancelled(() => finishDrag(null, false));
pet.addEventListener('click', () => {
  if (pointer) return;
  if (!moved && !skipClick) greet();
  moved = skipClick = false;
});
pet.addEventListener('contextmenu', event => { event.preventDefault(); window.evan.menu(); });
window.evan.onCursor(point => { mouse = point; updatePassthrough(); });
window.evan.onSettings(value => {
  const wasResting = settings.resting;
  if (value.resting !== settings.resting || value.roaming !== settings.roaming ||
      value.manualWalking !== settings.manualWalking || value.movementStyle !== settings.movementStyle || value.observingMovement !== settings.observingMovement ||
      value.motion?.yielding !== travel.yielding) invalidateFrame();
  const sizeChanged = value.scale !== settings.scale;
  if (sizeChanged) {
    frameRoot.style.setProperty('--pet-scale', value.scale);
    player.displayScale = pet.clientWidth / 240;
  }
  if (settings.obscured && !value.obscured && !reduced.matches && !pointer)
    pet.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
  if (settings.manualWalking && !value.manualWalking) {
    pendingWalkId = null;
    if (behavior.manualWalkPending) {
      if (behavior.response) behavior.response.resume = null;
      else behavior.play('idle');
    }
  }
  settings = value;
  behavior.setFrequency(value.frequency);
  behavior.setRoaming(value.roaming);
  if (value.motion) {
    travel = value.motion;
    // A drag, a screen change or a paused resize need not start a frame loop.
    if (pointer || settings.paused || !running || sizeChanged) {
      placeFrame();
      if (loaded) updatePassthrough();
    }
  }
  if (value.resting !== wasResting) behavior.setRest(value.resting);
  if (value.paused && grab && !grab.held) settleGrab();
  if (loaded && (sizeChanged || !value.bubbles)) {
    if (!value.bubbles) bubble.hidden = true;
    if (sizeChanged) draw(reduced.matches);
  }
  syncLoop();
});
window.evan.onAction(action);
reduced.addEventListener('change', () => { invalidateFrame(); syncLoop(); });
// Also refresh the canvas when crossing screens while paused or using reduced motion.
const displayObserver = new ResizeObserver(() => {
  const scale = player.canvas.clientWidth / 240;
  if (loaded && (player.resize() || player.displayScale !== scale)) {
    player.displayScale = scale;
    draw(reduced.matches);
  }
});
try {
  await player.load();
  displayObserver.observe(player.canvas, { box: 'device-pixel-content-box' });
  loaded = true; status.hidden = true; pet.dataset.ready = 'true';
  window.petDiagnostics = { resetTiming: () => { for (const values of [drawTimes, frameTimes, stepTimes, hitTimes]) values.length = 0; }, snapshot: () => ({ state: behavior.current, renderState: pet.dataset.renderState, elapsed: behavior.elapsed, frames: player.frames,
    gaze: attention.gaze, flow: drape.offset, response: behavior.response?.phase ?? null, resting: behavior.resting, obscured: settings.obscured,
    duration: behavior.duration, resumeElapsed: behavior.response?.resume?.elapsed ?? null,
    ready: loaded, sheets: player.sheets.size, paused: behavior.paused, reduced: behavior.reduced, visible: settings.visible, clock,
    movementStyle: settings.movementStyle, observingMovement: settings.observingMovement, manualWalking: settings.manualWalking, passthrough,
    renderFacing: -player.lastSample?.direction, grabAmount: player.lastSample?.travel.grabAmount ?? 0,
    motion: { ...travel }, paintedMotion: { ...paintedMotion }, renderP95Ms: percentile(drawTimes, .95), frameP95Ms: percentile(frameTimes, .95),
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
