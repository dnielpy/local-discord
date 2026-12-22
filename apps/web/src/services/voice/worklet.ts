export const RELAY_RATE = 16000;
export const RELAY_FRAME = 320;

export const WORKLET_SOURCE = `
class CharlaCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / ${RELAY_RATE};
    this.acc = 0;
    this.out = new Int16Array(${RELAY_FRAME});
    this.n = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.acc += 1;
      if (this.acc >= this.ratio) {
        this.acc -= this.ratio;
        const v = Math.max(-1, Math.min(1, ch[i]));
        this.out[this.n++] = v * 32767;
        if (this.n === this.out.length) {
          this.port.postMessage(this.out.slice(0));
          this.n = 0;
        }
      }
    }
    return true;
  }
}
class CharlaPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];
    this.chunk = null;
    this.index = 0;
    this.buffered = 0;
    this.playing = false;
    this.step = ${RELAY_RATE} / sampleRate;
    this.t = 0;
    this.a = 0;
    this.b = 0;
    this.port.onmessage = (e) => {
      this.queue.push(e.data);
      this.buffered += e.data.length;
      if (this.buffered > ${RELAY_RATE} * 0.4) {
        while (this.queue.length > 1 && this.buffered > ${RELAY_RATE} * 0.12) this.buffered -= this.queue.shift().length;
      }
    };
  }
  next() {
    if (!this.chunk || this.index >= this.chunk.length) {
      this.chunk = this.queue.shift() || null;
      this.index = 0;
      if (!this.chunk) return null;
    }
    this.buffered--;
    return this.chunk[this.index++];
  }
  process(inputs, outputs) {
    const out = outputs[0][0];
    if (!this.playing) {
      if (this.buffered < ${RELAY_RATE} * 0.06) {
        out.fill(0);
        return true;
      }
      this.playing = true;
    }
    for (let i = 0; i < out.length; i++) {
      this.t += this.step;
      while (this.t >= 1) {
        this.t -= 1;
        this.a = this.b;
        const s = this.next();
        if (s === null) {
          this.playing = false;
          this.b = 0;
          break;
        }
        this.b = s;
      }
      out[i] = this.a + (this.b - this.a) * this.t;
    }
    return true;
  }
}
registerProcessor('charla-capture', CharlaCapture);
registerProcessor('charla-player', CharlaPlayer);
`;
