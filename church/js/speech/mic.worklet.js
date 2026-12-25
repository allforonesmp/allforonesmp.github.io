const TARGET = 16000;
const FRAME = 512;
const TAPS = 48;

class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    const cutoff = Math.min(7600, sampleRate * 0.45) / sampleRate;
    this.filter = new Float32Array(TAPS);
    let sum = 0;
    for (let index = 0; index < TAPS; index += 1) {
      const x = index - (TAPS - 1) / 2;
      const sinc = Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
      const window = 0.54 - 0.46 * Math.cos((2 * Math.PI * index) / (TAPS - 1));
      this.filter[index] = sinc * window;
      sum += this.filter[index];
    }
    for (let index = 0; index < TAPS; index += 1) this.filter[index] /= sum;
    this.history = new Float32Array(TAPS);
    this.step = sampleRate / TARGET;
    this.position = 0;
    this.previous = 0;
    this.frame = new Float32Array(FRAME);
    this.filled = 0;
    this.open = true;
    this.port.onmessage = () => {
      this.open = false;
    };
  }

  push(sample) {
    this.frame[this.filled] = sample;
    this.filled += 1;
    if (this.filled === FRAME) {
      this.port.postMessage(this.frame, [this.frame.buffer]);
      this.frame = new Float32Array(FRAME);
      this.filled = 0;
    }
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return this.open;
    if (this.step === 1) {
      for (let index = 0; index < input.length; index += 1) this.push(input[index]);
      return this.open;
    }
    const joined = new Float32Array(TAPS + input.length);
    joined.set(this.history);
    joined.set(input, TAPS);
    for (let index = 0; index < input.length; index += 1) {
      let value = 0;
      for (let tap = 0; tap < TAPS; tap += 1) value += joined[index + 1 + tap] * this.filter[tap];
      while (this.position < 1) {
        this.push(this.previous + (value - this.previous) * this.position);
        this.position += this.step;
      }
      this.position -= 1;
      this.previous = value;
    }
    this.history = joined.slice(input.length);
    return this.open;
  }
}

registerProcessor("capture", Capture);
