const pose = (sheet, index) => ({ sheet, index });
const base = pose('base', 0), e = i => pose('expressions', i), a = i => pose('activities', i);
export const CLIPS = {
  idle: { seconds: 8, frames: [base] },
  blink: { seconds: .32, frames: [e(0), e(1), e(2), e(1), e(0)] },
  look: { seconds: 2, frames: [e(3), e(0), e(4), e(0)] },
  tilt: { seconds: 1.6, frames: [e(5)] },
  listen: { seconds: 1.8, frames: [e(6)] },
  wave: { seconds: 1.6, frames: [e(7)] },
  // Use the approved standing proportions and its original whole rounded legs.
  walk: { seconds: 3, frames: [base] },
  sit: { seconds: 2.4, frames: [a(0), a(1), a(1), a(1), a(1), a(1)] },
  sleep: { seconds: 5.5, frames: [a(2), a(3), a(3), a(3), a(3), a(3), a(2)] },
  stretch: { seconds: 2.4, frames: [a(4), a(5), a(5), a(5), a(4)] },
  hop: { seconds: .9, frames: [a(0), a(6), a(6), a(6), a(0)] },
  float: { seconds: 3, frames: [a(7)] },
  dragged: { seconds: Infinity, frames: [base] },
  turn: { seconds: 2.2, frames: [a(9), a(10), a(10), a(9)] },
  sign: { seconds: 3, frames: [a(11)] },
  gong: { seconds: 4, frames: Array.from({ length: 4 }, (_, i) => pose('gong', i)), fps: 6 },
  skullStaff: { seconds: 5, frames: Array.from({ length: 4 }, (_, i) => pose('skullStaff', i)), fps: 2 }
};
export function frameAt(name, elapsed) {
  const clip = CLIPS[name];
  const i = clip.fps ? Math.floor(elapsed * clip.fps) % clip.frames.length :
    Math.min(clip.frames.length - 1, Math.floor(elapsed / clip.seconds * clip.frames.length));
  return clip.frames[Math.max(0, i)];
}
export const smoothstep = t => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };
export function grabAmountAt(grab, clock) {
  if (!grab) return 0;
  const duration = grab.held ? .16 : .24;
  return grab.from + (Number(grab.held) - grab.from) * smoothstep((clock - grab.start) / duration);
}
// Daily activity is opt-in for walks. Other gestures only run between quiet intervals.
const SPECIALS = ['gong', 'skullStaff', 'sleep'];
const NAP_END = ['sit', 'stretch', 'idle'];
const WAKE_SECONDS = .65;
const SETTLE_SECONDS = .55;

export class Behavior {
  constructor(random = Math.random) {
    this.random = random;
    this.current = 'idle';
    this.elapsed = 0;
    this.queue = [];
    this.resting = false;
    this.paused = false;
    this.reduced = false;
    this.allowRoaming = false;
    this.autoWalking = false;
    this.time = 0;
    this.response = null;
    this.specials = [];
    this.lastSpecial = null;
    this.cadence = 1;
    this.nextWalk = 60 + random() * 52;
    this.nextSpecial = 90 + random() * 60;
    this.nextGesture = 48 + random() * 30;
    this.idleSeconds = 6 + random() * 4;
  }
  setFrequency(value) {
    const factor = value === 'quiet' ? 1.9 : value === 'lively' ? .68 : 1;
    if (factor === this.cadence) return;
    for (const key of ['nextGesture', 'nextSpecial', 'nextWalk']) {
      this[key] = this.time + Math.max(0, this[key] - this.time) * factor / this.cadence;
    }
    this.cadence = factor;
  }
  setRoaming(value) {
    if (typeof value !== 'boolean' || this.allowRoaming === value) return;
    this.allowRoaming = value;
    this.nextWalk = this.time + this.cadence * (60 + this.random() * 52);
    if (!value && this.autoWalking) this.play('idle');
    if (!value && this.response?.resume?.autoWalking) this.response.resume = null;
  }
  play(name) {
    if (!Object.hasOwn(CLIPS, name)) return false;
    this.response = null;
    this.current = name;
    this.elapsed = 0;
    this.autoWalking = false;
    this.queue = name === 'sleep' ? [...NAP_END] : [];
    return true;
  }
  setRest(value) {
    if (this.resting === value) return;
    this.resting = value;
    this.play(value ? 'sit' : 'stretch');
    if (value) this.queue = ['sleep'];
  }
  get manualWalkPending() {
    const active = this.response ? this.response.resume : this;
    return active?.current === 'walk' && !active.autoWalking;
  }
  get sleeping() {
    return this.resting || this.current === 'sleep' || this.queue[0] === 'sleep';
  }
  respond(name) {
    if (this.response || this.paused || !['wave', 'look', 'listen'].includes(name)) return false;
    const sleeping = this.sleeping;
    const resume = ['walk', 'gong', 'skullStaff'].includes(this.current)
      ? { current: this.current, elapsed: this.elapsed, queue: this.queue, autoWalking: this.autoWalking }
      : null;
    this.play(sleeping ? 'sit' : name);
    this.response = { phase: sleeping ? 'wake' : 'greet', name, sleeping, resume };
    return true;
  }
  advanceResponse() {
    const reply = this.response;
    if (reply.phase === 'wake') {
      this.current = reply.name;
      reply.phase = 'greet';
      return;
    }
    if (reply.phase === 'greet' && reply.sleeping && this.random() < .5) {
      this.current = 'sit';
      reply.phase = 'settle';
      return;
    }
    this.response = null;
    if (reply.phase === 'settle') {
      this.current = 'sleep';
      this.queue = this.resting ? [] : [...NAP_END];
    } else if (reply.resume) {
      this.current = reply.resume.current;
      this.elapsed += reply.resume.elapsed;
      this.autoWalking = reply.resume.autoWalking;
      this.queue = reply.resume.queue;
    } else {
      this.resting = false;
      this.current = 'idle';
      this.queue = [];
    }
  }
  nextActivity() {
    if (this.allowRoaming && this.time >= this.nextWalk) {
      this.nextWalk = this.time + this.cadence * (60 + this.random() * 52);
      this.autoWalking = true;
      return 'walk';
    }
    if (this.time >= this.nextSpecial) {
      this.nextSpecial = this.time + this.cadence * (90 + this.random() * 60);
      if (!this.specials.length) this.specials = [...SPECIALS];
      const choices = this.specials.filter(name => name !== this.lastSpecial);
      const next = choices[Math.floor(this.random() * choices.length)];
      this.specials.splice(this.specials.indexOf(next), 1);
      this.lastSpecial = next;
      if (next === 'sleep') {
        this.queue = ['sleep', ...NAP_END];
        return 'sit';
      }
      return next;
    }
    if (this.time >= this.nextGesture) {
      this.nextGesture = this.time + this.cadence * (48 + this.random() * 30);
      return this.random() < .5 ? 'look' : 'tilt';
    }
    return 'blink';
  }
  get duration() {
    if (this.response?.phase === 'wake') return WAKE_SECONDS;
    if (this.response?.phase === 'settle') return SETTLE_SECONDS;
    return this.current === 'idle' ? this.idleSeconds : CLIPS[this.current].seconds;
  }
  tick(delta) {
    if (this.paused || (this.reduced && !this.response) || !Number.isFinite(delta) || delta <= 0) return;
    const step = Math.min(delta, .25);
    this.elapsed += step;
    if (!this.resting && !this.response) this.time += step;
    if (this.resting && this.current === 'sleep') {
      this.elapsed = Math.min(this.elapsed, 3);
      return;
    }
    while (this.elapsed >= this.duration) {
      this.elapsed -= this.duration;
      if (this.response) {
        this.advanceResponse();
      } else {
        this.autoWalking = false;
        this.current = this.queue.shift() ?? (this.current === 'idle' ? this.nextActivity() : 'idle');
      }
      if (this.current === 'idle') this.idleSeconds = 6 + this.random() * 4;
    }
  }
}
