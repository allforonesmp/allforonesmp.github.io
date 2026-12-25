const CACHE = "church-speech-1";
const root = new URL("../../", import.meta.url);

const shared = [
  { path: "lib/ort/ort-wasm-simd-threaded.wasm", size: 14848852 },
  { path: "models/vad.onnx", size: 2327524 },
  { path: "models/vocab.json", size: 307260 }
];

export const voiceParts = [
  { path: "models/voice/kokoro.0.bin", size: 17825792 },
  { path: "models/voice/kokoro.1.bin", size: 17825792 },
  { path: "models/voice/kokoro.2.bin", size: 17825792 },
  { path: "models/voice/kokoro.3.bin", size: 17825792 },
  { path: "models/voice/kokoro.4.bin", size: 17825792 },
  { path: "models/voice/kokoro.5.bin", size: 3232156 }
];

const files = {
  base: [
    { path: "models/base/encoder.onnx", size: 20513063 },
    { path: "models/base/decoder.onnx", size: 42498870 },
    ...shared
  ],
  tiny: [
    { path: "models/tiny/encoder.onnx", size: 7937661 },
    { path: "models/tiny/decoder.onnx", size: 20243286 },
    ...shared
  ],
  voice: [
    ...voiceParts,
    { path: "models/voice/sounds.json", size: 917 },
    { path: "models/voice/bf_emma.bin", size: 522240 },
    { path: "models/voice/bm_george.bin", size: 522240 },
    { path: "models/voice/af_heart.bin", size: 522240 },
    { path: "models/voice/am_michael.bin", size: 522240 },
    { path: "models/voice/words/spacy-tokenizer.json", size: 79986 },
    { path: "models/voice/words/tagger.json", size: 9585015 },
    { path: "models/voice/words/gb_gold.json", size: 2838552 },
    { path: "models/voice/words/gb_silver.json", size: 3663898 },
    { path: "models/voice/words/bart-gb.json", size: 4699 },
    { path: "models/voice/words/bart-gb.bin", size: 3006204 },
    { path: "models/voice/words/us_gold.json", size: 3000469 },
    { path: "models/voice/words/us_silver.json", size: 3099517 },
    { path: "models/voice/words/bart-us.json", size: 4710 },
    { path: "models/voice/words/bart-us.bin", size: 3006204 },
    shared[0]
  ]
};

const address = (path) => new URL(path, root).href;

export const canStoreModels = "caches" in self && "WebAssembly" in self && "AudioWorkletNode" in self;

export async function modelReady(kind) {
  if (!("caches" in self)) return false;
  try {
    const cache = await caches.open(CACHE);
    const found = await Promise.all(files[kind].map((file) => cache.match(address(file.path))));
    return found.every(Boolean);
  } catch {
    return false;
  }
}

async function fetchFile(file, onBytes) {
  const response = await fetch(address(file.path), { cache: "no-store" });
  if (!response.ok) throw new Error(`Download failed: ${response.status}`);
  if (!response.body) {
    const whole = await response.arrayBuffer();
    onBytes(whole.byteLength);
    return whole;
  }
  const reader = response.body.getReader();
  const pieces = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    pieces.push(value);
    received += value.byteLength;
    onBytes(value.byteLength);
  }
  if (received !== file.size) throw new Error("Download was cut short");
  return new Blob(pieces);
}

export async function downloadModel(kind, onProgress) {
  const cache = await caches.open(CACHE);
  const total = files[kind].reduce((sum, file) => sum + file.size, 0);
  let done = 0;
  onProgress(0);
  for (const file of files[kind]) {
    if (await cache.match(address(file.path))) {
      done += file.size;
      onProgress(done / total);
      continue;
    }
    let part = 0;
    const body = await fetchFile(file, (bytes) => {
      part += bytes;
      onProgress((done + part) / total);
    });
    await cache.put(address(file.path), new Response(body, { headers: { "content-length": String(file.size) } }));
    done += file.size;
    onProgress(done / total);
  }
}

export async function removeModels(kinds) {
  const kept = new Set();
  for (const kind of Object.keys(files)) {
    if (!kinds.includes(kind) && (await modelReady(kind))) files[kind].forEach((file) => kept.add(file.path));
  }
  const cache = await caches.open(CACHE);
  const going = kinds.flatMap((kind) => files[kind]).filter((file) => !kept.has(file.path));
  await Promise.all(going.map((file) => cache.delete(address(file.path))));
}

export async function readModel(path) {
  const cache = await caches.open(CACHE);
  const response = await cache.match(address(path));
  if (!response) throw new Error(`Missing ${path}`);
  return response;
}

export const downloadSize = (kind) => Math.round(files[kind].reduce((sum, file) => sum + file.size, 0) / 1e6);
