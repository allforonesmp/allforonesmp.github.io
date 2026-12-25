import { createEnglishG2P } from "../../lib/misaki/index.js";
import * as ort from "../../lib/ort/ort.wasm.min.mjs";
import { readModel, voiceParts } from "./models.js";

const RATE = 24000;
const LIMIT = 480;
const STYLE = 256;

let session = null;
let sounds = null;
const styles = new Map();
const words = createEnglishG2P({
  json: async (name) => (await readModel(`models/voice/words/${name}`)).json(),
  binary: async (name) => (await readModel(`models/voice/words/${name}`)).arrayBuffer()
});

const accent = (voice) => (voice.startsWith("b") ? "gb" : "us");

async function joinParts() {
  const whole = new Uint8Array(voiceParts.reduce((sum, part) => sum + part.size, 0));
  let offset = 0;
  for (const part of voiceParts) {
    whole.set(new Uint8Array(await (await readModel(part.path)).arrayBuffer()), offset);
    offset += part.size;
  }
  return whole;
}

async function load({ threads, voice }) {
  ort.env.wasm.numThreads = threads;
  ort.env.wasm.wasmBinary = await (await readModel("lib/ort/ort-wasm-simd-threaded.wasm")).arrayBuffer();
  session = await ort.InferenceSession.create(await joinParts(), { executionProviders: ["wasm"] });
  sounds = await (await readModel("models/voice/sounds.json")).json();
  await words(accent(voice));
}

async function styleFor(voice, length) {
  if (!styles.has(voice)) styles.set(voice, new Float32Array(await (await readModel(`models/voice/${voice}.bin`)).arrayBuffer()));
  const all = styles.get(voice);
  const row = Math.min(length, all.length / STYLE - 1) * STYLE;
  return all.slice(row, row + STYLE);
}

async function speak({ id, text, voice, speed }) {
  const say = await words(accent(voice));
  const tokens = [...say(text)].map((sound) => sounds[sound]).filter((token) => token !== undefined).slice(0, LIMIT);
  if (!tokens.length) {
    postMessage({ type: "audio", id, audio: new Float32Array(0), rate: RATE });
    return;
  }
  const ids = [0, ...tokens, 0];
  const { waveform } = await session.run({
    input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]),
    style: new ort.Tensor("float32", await styleFor(voice, tokens.length), [1, STYLE]),
    speed: new ort.Tensor("float32", Float32Array.of(speed), [1])
  });
  const audio = new Float32Array(waveform.data);
  postMessage({ type: "audio", id, audio, rate: RATE }, [audio.buffer]);
}

let queue = Promise.resolve();

self.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      if (data.type === "load") {
        await load(data);
        postMessage({ type: "loaded" });
      } else {
        await speak(data);
      }
    } catch (error) {
      postMessage({ type: "error", message: String(error?.message || error) });
    }
  });
};
