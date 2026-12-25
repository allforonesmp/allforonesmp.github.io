const CACHE = "church-speech-1";
const root = new URL("../../", import.meta.url);

const shared = [
  { path: "lib/ort/ort-wasm-simd-threaded.wasm", size: 14848852 },
  { path: "models/vad.onnx", size: 2327524 },
  { path: "models/vocab.json", size: 307260 }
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

export async function removeModels() {
  await caches.delete(CACHE);
}

export async function readModel(path) {
  const cache = await caches.open(CACHE);
  const response = await cache.match(address(path));
  if (!response) throw new Error(`Missing ${path}`);
  return response;
}

export const downloadSize = (kind) => Math.round(files[kind].reduce((sum, file) => sum + file.size, 0) / 1e6);
