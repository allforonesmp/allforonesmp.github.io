const VERSION = "church-shell-4";
const SHELL = [
  "./",
  "css/app.css",
  "fonts/besley.woff2",
  "fonts/inclusive-sans.woff2",
  "icons/icon.svg",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "manifest.webmanifest",
  "js/app.js",
  "js/device.js",
  "js/feeder.js",
  "js/helper.js",
  "js/home.js",
  "js/live.js",
  "js/look.js",
  "js/reading.js",
  "js/review.js",
  "js/scroller.js",
  "js/setup.js",
  "js/spelling.js",
  "js/store.js",
  "js/text.js",
  "js/ui.js",
  "js/voice.js",
  "js/voices.js",
  "js/speech/index.js",
  "js/speech/local.js",
  "js/speech/local.worker.js",
  "js/speech/mic.js",
  "js/speech/mic.worklet.js",
  "js/speech/models.js",
  "js/speech/online.js",
  "js/speech/phone.js",
  "js/speech/steady.js",
  "js/speech/voice.worker.js",
  "lib/misaki/bart.js",
  "lib/misaki/g2p.js",
  "lib/misaki/index.js",
  "lib/misaki/lexicon.js",
  "lib/misaki/normalize.js",
  "lib/misaki/num2words-en.js",
  "lib/misaki/tagger.js",
  "lib/misaki/tokenizer.js",
  "lib/ort/ort.wasm.min.mjs",
  "lib/ort/ort-wasm-simd-threaded.mjs"
];
const scope = new URL("./", self.location.href);
const known = new Set(SHELL.map((path) => new URL(path, scope).pathname));

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL.map((path) => new Request(path, { cache: "no-cache" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith("church-shell-") && name !== VERSION).map((name) => caches.delete(name))))
      .then(() => self.clients.claim())
  );
});

function isolate(response) {
  if (!response || response.type === "opaque" || !response.ok) return response;
  const headers = new Headers(response.headers);
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Embedder-Policy", "require-corp");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function respond(event, path) {
  const cache = await caches.open(VERSION);
  const saved = await cache.match(path);
  const fresh = fetch(new Request(path, { cache: "no-cache" }))
    .then(async (response) => {
      if (response.ok) await cache.put(path, response.clone());
      return response;
    });
  if (saved) {
    event.waitUntil(fresh.catch(() => {}));
    return isolate(saved);
  }
  return isolate(await fresh);
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.endsWith("/index.html") ? scope.pathname : url.pathname;
  if (known.has(path)) event.respondWith(respond(event, path));
});
