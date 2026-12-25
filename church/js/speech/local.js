import { threadCount } from "../device.js";
import { openMic } from "./mic.js";
import { makeSteady } from "./steady.js";

let worker = null;
let loaded = null;
let loading = null;
let listener = () => {};

export function unloadLocal() {
  worker?.terminate();
  worker = null;
  loaded = null;
  loading = null;
}

export function loadLocal(kind) {
  if (loaded === kind) return Promise.resolve();
  if (loading?.kind === kind) return loading.promise;
  unloadLocal();
  const mine = new Worker(new URL("./local.worker.js", import.meta.url), { type: "module" });
  worker = mine;
  const promise = new Promise((resolve, reject) => {
    const fail = (message) => {
      if (worker === mine) unloadLocal();
      reject(new Error(message));
      listener({ type: "error", message });
    };
    mine.onerror = (event) => fail(event.message || "The speech reader stopped");
    mine.onmessage = ({ data }) => {
      if (data.type === "loaded") {
        loaded = kind;
        loading = null;
        resolve();
      } else if (data.type === "error") {
        fail(data.message);
      } else {
        listener(data);
      }
    };
  });
  promise.catch(() => {});
  loading = { kind, promise };
  mine.postMessage({ type: "load", kind, threads: threadCount() });
  return promise;
}

export async function measureLocal(kind) {
  await loadLocal(kind);
  return new Promise((resolve, reject) => {
    listener = (data) => {
      if (data.type === "benchmark") resolve(data.ratio);
      if (data.type === "error") reject(new Error(data.message));
    };
    worker.postMessage({ type: "benchmark" });
  });
}

export async function startLocal(kind, { onPartial, onFinal, onLevel, onTrouble }) {
  let mic = null;
  let stopped = false;
  let slow = 0;
  let flushed = () => {};
  const early = [];
  let ready = false;
  const send = (frame) => worker?.postMessage({ type: "frame", frame }, [frame.buffer]);
  mic = await openMic({
    onLevel,
    onLost: () => onTrouble("mic-lost"),
    onFrame(frame) {
      if (stopped) return;
      if (ready) send(frame);
      else if (early.length < 600) early.push(frame);
    }
  });
  try {
    await loadLocal(kind);
  } catch (error) {
    mic.close();
    throw error;
  }
  if (stopped) return null;
  const steady = makeSteady();
  listener = (data) => {
    if (data.type === "partial" && !stopped) onPartial(steady.next(data.text));
    if (data.type === "final") {
      steady.clear();
      slow = data.lag > 7000 ? slow + 1 : 0;
      onFinal({ text: data.text, start: data.start, end: data.end });
      if (slow >= 4 && !stopped) onTrouble("too-slow");
    }
    if (data.type === "flushed") flushed();
    if (data.type === "error" && !stopped) onTrouble("broken");
  };
  worker.postMessage({ type: "reset" });
  early.splice(0).forEach(send);
  ready = true;
  return {
    wake: () => mic.wake(),
    async stop() {
      if (stopped) return;
      stopped = true;
      mic.close();
      if (!worker) return;
      await Promise.race([
        new Promise((resolve) => {
          flushed = resolve;
          worker.postMessage({ type: "flush" });
        }),
        new Promise((resolve) => setTimeout(resolve, 6000))
      ]);
      listener = () => {};
    }
  };
}
