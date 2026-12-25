import * as ort from "../../lib/ort/ort.wasm.min.mjs";
import { readModel } from "./models.js";

const RATE = 16000;
const FRAME = 512;
const FRAME_MS = (FRAME / RATE) * 1000;
const CONTEXT = 64;
const SPEECH = 0.5;
const SILENCE = 0.32;
const LEAD_FRAMES = 12;
const END_FRAMES = Math.round(520 / FRAME_MS);
const TAIL_FRAMES = 6;
const MIN_FRAMES = Math.round(250 / FRAME_MS);
const MAX_FRAMES = Math.round(11000 / FRAME_MS);
const CUT_WINDOW = Math.round(3500 / FRAME_MS);
const PARTIAL_FRAMES = Math.round(420 / FRAME_MS);
const START = 1;
const STOP = 2;

const SHAPES = {
  tiny: { layers: 6, heads: 8, width: 36 },
  base: { layers: 8, heads: 8, width: 52 }
};

let vad;
let encoder;
let decoder;
let shape;
let vocab;

async function load({ kind, threads }) {
  shape = SHAPES[kind];
  ort.env.wasm.numThreads = threads;
  ort.env.wasm.wasmBinary = await (await readModel("lib/ort/ort-wasm-simd-threaded.wasm")).arrayBuffer();
  const session = async (path) => ort.InferenceSession.create(new Uint8Array(await (await readModel(path)).arrayBuffer()), { executionProviders: ["wasm"] });
  vocab = await (await readModel("models/vocab.json")).json();
  vad = await session("models/vad.onnx");
  encoder = await session(`models/${kind}/encoder.onnx`);
  decoder = await session(`models/${kind}/decoder.onnx`);
}

function spell(tokens) {
  const bytes = [];
  let text = "";
  const flush = () => {
    if (!bytes.length) return;
    text += new TextDecoder().decode(new Uint8Array(bytes));
    bytes.length = 0;
  };
  for (const token of tokens) {
    const piece = vocab[token];
    if (!piece || token < 3) continue;
    const byte = piece.match(/^<0x([0-9A-F]{2})>$/);
    if (byte) {
      bytes.push(parseInt(byte[1], 16));
      continue;
    }
    flush();
    text += piece.replace(/\u2581/g, " ");
  }
  flush();
  return text.trim();
}

function stuck(tokens) {
  for (let size = 1; size <= 8; size += 1) {
    const repeats = size === 1 ? 8 : 5;
    if (tokens.length < size * repeats) continue;
    let same = true;
    for (let index = tokens.length - size * (repeats - 1); index < tokens.length && same; index += 1) {
      same = tokens[index] === tokens[index - size];
    }
    if (same) return true;
  }
  return false;
}

async function transcribe(audio, forcedSteps = 0) {
  const { last_hidden_state: hidden } = await encoder.run({ input_values: new ort.Tensor("float32", audio, [1, audio.length]) });
  let past = {};
  for (let layer = 0; layer < shape.layers; layer += 1) {
    for (const side of ["decoder", "encoder"]) {
      for (const part of ["key", "value"]) {
        past[`past_key_values.${layer}.${side}.${part}`] = new ort.Tensor("float32", new Float32Array(0), [0, shape.heads, 1, shape.width]);
      }
    }
  }
  const limit = forcedSteps || Math.max(6, Math.ceil((audio.length / RATE) * 6.5));
  const tokens = [];
  let token = START;
  for (let step = 0; step < limit; step += 1) {
    const output = await decoder.run({
      input_ids: new ort.Tensor("int64", BigInt64Array.of(BigInt(token)), [1, 1]),
      encoder_hidden_states: hidden,
      use_cache_branch: new ort.Tensor("bool", [step > 0]),
      ...past
    });
    const scores = output.logits.data;
    let best = 0;
    for (let index = 1; index < scores.length; index += 1) if (scores[index] > scores[best]) best = index;
    if (best === STOP && !forcedSteps) break;
    token = best;
    tokens.push(best);
    if (!forcedSteps && stuck(tokens)) break;
    for (const name of Object.keys(past)) {
      if (step === 0 || name.includes(".decoder.")) past[name] = output[name.replace("past_key_values", "present")];
    }
  }
  return spell(tokens);
}

async function benchmark() {
  const audio = new Float32Array(RATE * 5);
  for (let index = 0; index < audio.length; index += 1) audio[index] = Math.sin(index / 9) * 0.05 + (Math.random() - 0.5) * 0.02;
  await transcribe(audio, 4);
  const began = performance.now();
  await transcribe(audio, 20);
  return (performance.now() - began) / 5000;
}

const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

let incoming = [];
let clock = 0;
let lead = [];
let segment = null;
let waiting = [];
let running = false;
let state = null;
let tail = new Float32Array(CONTEXT);
let run = 0;
let partialGap = PARTIAL_FRAMES;

function reset() {
  incoming = [];
  clock = 0;
  lead = [];
  segment = null;
  waiting = [];
  state = new ort.Tensor("float32", new Float32Array(256), [2, 1, 128]);
  tail = new Float32Array(CONTEXT);
  run += 1;
}

const sampleRate = new ort.Tensor("int64", BigInt64Array.of(16000n), []);

async function speechChance(frame) {
  const input = new Float32Array(CONTEXT + FRAME);
  input.set(tail);
  input.set(frame, CONTEXT);
  tail = frame.slice(FRAME - CONTEXT);
  const output = await vad.run({ input: new ort.Tensor("float32", input, [1, input.length]), state, sr: sampleRate });
  state = output.stateN;
  return output.output.data[0];
}

function join(frames) {
  const audio = new Float32Array(frames.length * FRAME);
  frames.forEach((frame, index) => audio.set(frame, index * FRAME));
  return audio;
}

function closeSegment(end) {
  const frames = segment.frames.slice(0, end);
  if (segment.voiced >= MIN_FRAMES) {
    waiting.push({ frames, start: segment.start, end: segment.start + frames.length * FRAME_MS, closedAt: performance.now() });
  } else {
    postMessage({ type: "partial", text: "" });
  }
}

async function hear(frame) {
  const chance = await speechChance(frame);
  clock += FRAME_MS;
  if (!segment) {
    lead.push({ frame, chance });
    if (lead.length > LEAD_FRAMES) lead.shift();
    if (chance < SPEECH) return;
    segment = {
      frames: lead.map((item) => item.frame),
      chances: lead.map((item) => item.chance),
      start: clock - lead.length * FRAME_MS,
      voiced: 1,
      quiet: 0,
      decoded: 0
    };
    lead = [];
    return;
  }
  segment.frames.push(frame);
  segment.chances.push(chance);
  if (chance >= SPEECH) segment.voiced += 1;
  segment.quiet = chance < SILENCE ? segment.quiet + 1 : chance >= SPEECH ? 0 : segment.quiet;
  if (segment.quiet >= END_FRAMES) {
    closeSegment(segment.frames.length - segment.quiet + TAIL_FRAMES);
    lead = segment.frames.slice(-LEAD_FRAMES).map((item) => ({ frame: item, chance: 0 }));
    segment = null;
    return;
  }
  if (segment.frames.length >= MAX_FRAMES) {
    let cut = segment.frames.length - 1;
    for (let index = segment.frames.length - CUT_WINDOW; index < segment.frames.length - 8; index += 1) {
      if (segment.chances[index] < segment.chances[cut]) cut = index;
    }
    closeSegment(cut);
    segment = {
      frames: segment.frames.slice(cut),
      chances: segment.chances.slice(cut),
      start: segment.start + cut * FRAME_MS,
      voiced: MIN_FRAMES,
      quiet: 0,
      decoded: 0
    };
  }
}

async function pump() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const current = run;
      while (incoming.length) {
        await hear(incoming.shift());
        if (current !== run) break;
      }
      if (waiting.length) {
        const next = waiting.shift();
        const text = await transcribe(join(next.frames));
        if (current === run) {
          postMessage({ type: "final", text, start: next.start, end: next.end, lag: performance.now() - next.closedAt, more: waiting.length });
        }
        await breathe();
        continue;
      }
      if (segment && !incoming.length && segment.quiet < 5 && segment.frames.length - segment.decoded >= partialGap) {
        const target = segment;
        target.decoded = target.frames.length;
        const began = performance.now();
        const text = await transcribe(join(target.frames));
        partialGap = Math.max(PARTIAL_FRAMES, Math.round(((performance.now() - began) * 1.6) / FRAME_MS));
        if (current === run) postMessage({ type: "partial", text });
        await breathe();
        continue;
      }
      if (!incoming.length) break;
    }
  } catch (error) {
    postMessage({ type: "error", message: String(error?.message || error) });
  }
  running = false;
}

async function flush() {
  while (running) await breathe();
  if (segment) {
    closeSegment(segment.frames.length);
    segment = null;
  }
  await pump();
  while (running) await breathe();
  postMessage({ type: "flushed" });
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "frame") {
      incoming.push(data.frame);
      pump();
    } else if (data.type === "load") {
      await load(data);
      reset();
      postMessage({ type: "loaded" });
    } else if (data.type === "benchmark") {
      postMessage({ type: "benchmark", ratio: await benchmark() });
    } else if (data.type === "reset") {
      reset();
    } else if (data.type === "flush") {
      await flush();
    }
  } catch (error) {
    postMessage({ type: "error", message: String(error?.message || error) });
  }
};
