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
export function frameBlendAt(name, elapsed, still = false) {
  const clip = CLIPS[name], duration = clip.fps ? 1 / clip.fps : clip.seconds / clip.frames.length;
  const position = still || !Number.isFinite(duration) ? 0 : Math.max(0, elapsed / duration);
  const index = clip.fps ? Math.floor(position) % clip.frames.length : Math.min(clip.frames.length - 1, Math.floor(position));
  const next = clip.fps ? (index + 1) % clip.frames.length : Math.min(index + 1, clip.frames.length - 1);
  // Keep a clear gong strike, then blend its short follow-through. Slow poses interpolate throughout.
  const width = name === 'gong' ? .055 / duration : 1;
  return { from: clip.frames[index], to: clip.frames[next],
    amount: still ? 0 : smoothstep((position % 1 - (1 - width)) / width) };
}
// Most time is quiet companionship; roaming is an explicit opt-in.
export class Behavior {
  constructor(random = Math.random) {
    Object.assign(this, { random, current: 'idle', elapsed: 0, queue: [], resting: false, paused: false, reduced: false,
      allowRoaming: false, autoWalking: false, time: 0, specialIndex: 0 });
    this.nextWalk = 60 + random() * 52;
    this.nextSpecial = 90 + random() * 60;
  }
  setRoaming(value) {
    if (typeof value !== 'boolean' || this.allowRoaming === value) return;
    this.allowRoaming = value;
    this.nextWalk = this.time + 60 + this.random() * 52;
    if (!value && this.autoWalking) this.play('idle');
  }
  play(name) {
    if (!Object.hasOwn(CLIPS, name)) return false;
    this.current = name; this.elapsed = 0; this.autoWalking = false;
    this.queue = name === 'sleep' ? ['sit', 'stretch', 'idle'] : ['idle'];
    return true;
  }
  setRest(value) {
    if (this.resting === value) return;
    this.resting = value;
    this.play(value ? 'sit' : 'stretch');
    if (value) this.queue = ['sleep'];
  }
  tick(delta) {
    if (this.paused || this.reduced || !Number.isFinite(delta) || delta <= 0) return;
    // A long scheduling stall must not replay a whole sequence when the window resumes.
    const step = Math.min(delta, .25);
    this.elapsed += step;
    if (!this.resting) this.time += step;
    if (this.resting && this.current === 'sleep') { this.elapsed = Math.min(this.elapsed, 3); return; }
    while (this.elapsed >= CLIPS[this.current].seconds) {
      this.elapsed -= CLIPS[this.current].seconds;
      let next = this.queue.shift();
      if (!next) {
        next = 'idle';
        if (this.current === 'idle') {
          if (this.allowRoaming && this.time >= this.nextWalk) {
            next = 'walk';
            this.autoWalking = true;
            this.nextWalk = this.time + 60 + this.random() * 52;
          } else if (this.time >= this.nextSpecial) {
            next = ['gong', 'skullStaff', 'sleep'][this.specialIndex++ % 3];
            this.nextSpecial = this.time + 90 + this.random() * 60;
            if (next === 'sleep') { next = 'sit'; this.queue.push('sleep', 'sit', 'stretch', 'idle'); }
          } else next = 'blink';
        }
      }
      if (next !== 'walk') this.autoWalking = false;
      this.current = next;
    }
  }
}
