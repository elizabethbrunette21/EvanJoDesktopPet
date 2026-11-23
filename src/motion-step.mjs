// Keep native movement serialized without making the next paint wait for its reply.
export class MotionStepper {
  constructor(step, apply, onError) {
    Object.assign(this, { step, apply, onError, pending: 0, inFlight: false, generation: 0 });
  }
  reset() { this.generation++; this.pending = 0; }
  request(delta, walking) {
    this.pending = Math.min(.05, this.pending + delta);
    if (this.inFlight) return;
    const generation = this.generation, elapsed = this.pending;
    this.pending = 0; this.inFlight = true;
    Promise.resolve().then(() => generation === this.generation ? this.step(elapsed, walking) : null).then(result => {
      if (generation === this.generation && result) this.apply(result);
    }).catch(error => {
      if (generation === this.generation) this.onError(error);
    }).finally(() => { this.inFlight = false; });
  }
}
