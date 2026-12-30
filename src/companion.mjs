// Lines stay local. Each situation has its own shuffle bag so a run of taps does
// not repeat the same line, even when interrupted by another kind of activity.
const LINES = {
  idle: [
    ['listen','嗯，我在听。'], ['look','找我呀？'], ['wave','给你留了个位置。'],
    ['listen','你忙，我守着。'], ['wave','来，歇一会儿。'], ['look','刚刚有只蛾子。']
  ],
  walk: [['wave','等等我。'], ['look','绕一圈就回来。'], ['listen','嗯？我没走远。']],
  gong: [['listen','嘘，听余音。'], ['wave','这一声送你。'], ['look','吓着你了？']],
  skullStaff: [['look','它也在看你。'], ['listen','别怕，它很乖。'], ['wave','借你壮壮胆。']],
  sleep: [['look','……天亮了？'], ['listen','嗯……你叫我？'], ['wave','梦里也见到你了。']],
  pickup: [[null,'慢些，珠子缠住了。'], [null,'要带我去哪儿？'], [null,'抓稳了。']],
  drop: [[null,'就坐这儿吧。'], [null,'平安落地。'], [null,'这里看得清。']]
};
const SPECIAL = {
  idle: ['wave','飞蛾替我捎了个好梦。'], walk: ['look','你也来巡夜？'],
  gong: ['wave','当——烦恼退散。'], skullStaff: ['listen','它说，今天辛苦了。'],
  sleep: ['look','差点捉到那轮月亮。']
};

export class ReplyBook {
  constructor(random = Math.random) {
    this.random = random;
    this.bags = new Map();
    this.last = new Map();
    this.cooldown = 0;
  }
  take(key) {
    if (!Object.hasOwn(LINES, key)) key = 'idle';
    const previous = this.last.get(key);
    let next;
    if (SPECIAL[key] && !this.cooldown && previous !== SPECIAL[key] && this.random() < .05) {
      next = SPECIAL[key];
      this.cooldown = 7;
    } else {
      if (SPECIAL[key] && this.cooldown) this.cooldown--;
      let bag = this.bags.get(key);
      if (!bag?.length) {
        bag = [...LINES[key]];
        this.bags.set(key, bag);
      }
      const choices = bag.filter(line => line !== previous);
      next = choices[Math.floor(this.random() * choices.length)];
      bag.splice(bag.indexOf(next), 1);
    }
    this.last.set(key, next);
    return next;
  }
}

export class Attention {
  dwell = 0;
  gaze = 0;
  step(delta, target) {
    this.dwell = target == null ? 0 : this.dwell + delta;
    const goal = this.dwell > .22 && this.dwell < 2.2 ? target : 0;
    this.gaze += (goal - this.gaze) * -Math.expm1(-delta / .105);
    if (!goal && Math.abs(this.gaze) < .006) this.gaze = 0;
    return this.gaze;
  }
}
