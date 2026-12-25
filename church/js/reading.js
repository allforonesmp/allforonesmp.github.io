import { keepScreenOn, voiceThreads } from "./device.js";
import { unloadLocal } from "./speech/local.js";
import { canStoreModels, downloadModel, downloadSize, modelReady, removeModels } from "./speech/models.js";
import { saveSettings, settings } from "./store.js";
import { speakable, speakingPieces } from "./text.js";
import { VOICES } from "./voices.js";

const AHEAD = 25;
const FAST = 1.15;
const TOO_SLOW = 0.5;
const LONGEST_WAIT = 15;
const SPEED = 0.95;
const TEST = "The Lord is my shepherd, I shall not want.";

export const canSpeakNaturally = canStoreModels;
export const phoneCanSpeak = "speechSynthesis" in globalThis;
export const canRead = canSpeakNaturally || phoneCanSpeak;
export const naturalSize = downloadSize("voice");
export const naturalReady = () => modelReady("voice");
export const chosenVoice = () => VOICES.find((voice) => voice.id === settings.voice)?.id || VOICES[0].id;

let engine = null;
let loading = null;

export function unloadVoice() {
  engine?.close();
  engine = null;
  loading = null;
}

function startEngine() {
  const worker = new Worker(new URL("./speech/voice.worker.js", import.meta.url), { type: "module" });
  const waiting = new Map();
  let count = 0;
  let ready;
  let failed;
  const loaded = new Promise((resolve, reject) => {
    ready = resolve;
    failed = reject;
  });
  const close = (problem = "closed") => {
    worker.terminate();
    const error = new Error(problem);
    failed(error);
    waiting.forEach(({ reject }) => reject(error));
    waiting.clear();
    if (engine === speaker) engine = null;
  };
  const speaker = {
    loaded,
    close,
    speak(text, voice) {
      count += 1;
      const id = count;
      const began = performance.now();
      return new Promise((resolve, reject) => {
        waiting.set(id, {
          reject,
          resolve: ({ audio, rate }) => resolve({ audio, rate, seconds: audio.length / rate, took: (performance.now() - began) / 1000 })
        });
        worker.postMessage({ type: "speak", id, text, voice, speed: SPEED });
      });
    }
  };
  loaded.catch(() => {});
  worker.onerror = (event) => close(event.message || "broken");
  worker.onmessage = ({ data }) => {
    if (data.type === "loaded") ready();
    if (data.type === "error") close(data.message);
    if (data.type === "audio") {
      waiting.get(data.id)?.resolve(data);
      waiting.delete(data.id);
    }
  };
  worker.postMessage({ type: "load", threads: voiceThreads(), voice: chosenVoice() });
  return speaker;
}

async function loadVoice() {
  if (engine) return engine;
  loading ||= (async () => {
    unloadLocal();
    const next = startEngine();
    engine = next;
    await next.loaded;
    return next;
  })().finally(() => {
    loading = null;
  });
  return loading;
}

export async function prepareVoice(onProgress, onStage) {
  onStage("download");
  await downloadModel("voice", onProgress);
  onStage("test");
  saveSettings({ voiceTrying: true });
  try {
    const speaker = await loadVoice();
    await speaker.speak("Good morning.", chosenVoice());
    const { seconds, took } = await speaker.speak(TEST, chosenVoice());
    const speed = seconds / took;
    saveSettings({ voiceSpeed: speed, voice: speed < TOO_SLOW ? "phone" : chosenVoice() });
  } finally {
    saveSettings({ voiceTrying: false });
  }
}

export const tooSlow = () => settings.voiceSpeed > 0 && settings.voiceSpeed < TOO_SLOW;

export async function removeVoice() {
  unloadVoice();
  await removeModels(["voice"]);
  saveSettings({ voice: "", voiceSpeed: 0 });
}

export function checkLastTime() {
  if (settings.voiceTrying) saveSettings({ voiceTrying: false, voice: "phone" });
}

addEventListener("pagehide", () => {
  if (settings.voiceTrying) saveSettings({ voiceTrying: false });
});

function soundOn(on) {
  if (!navigator.audioSession) return;
  try {
    navigator.audioSession.type = on ? "playback" : "auto";
  } catch {
    return;
  }
}

function naturalReader(items, { voice, onItem, onEnd, onProblem }) {
  soundOn(true);
  keepScreenOn(true);
  const context = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
  context.resume().catch(() => {});
  const sources = new Set();
  const marks = [];
  const held = [];
  const pieces = items.flatMap((item) => speakingPieces(speakable(item.text)).map((text, index) => ({ item, text, opens: index === 0 })));
  let heldSeconds = 0;
  let left = pieces.reduce((sum, piece) => sum + piece.text.length, 0) / 15;
  let clock = 0;
  let speed = settings.voiceSpeed || 1;
  let playing = false;
  let made = false;
  let ended = false;

  const finish = (problem) => {
    if (ended) return;
    ended = true;
    clearInterval(ticker);
    sources.forEach((source) => source.stop());
    context.close().catch(() => {});
    soundOn(false);
    keepScreenOn(false);
    saveSettings({ voiceTrying: false });
    if (problem) onProblem(problem);
    else onEnd();
  };

  const play = ({ piece, audio, rate }) => {
    clock = Math.max(clock, context.currentTime + 0.08);
    if (piece.opens) {
      if (marks.length || playing) clock += piece.item.break ? 0.6 : 0.12;
      marks.push({ at: clock, item: piece.item });
    }
    playing = true;
    if (!audio.length) return;
    const buffer = context.createBuffer(1, audio.length, rate);
    buffer.copyToChannel(audio, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => sources.delete(source);
    sources.add(source);
    source.start(clock);
    clock += buffer.duration;
  };

  const lead = () => Math.max(0, clock - context.currentTime);

  const release = () => {
    const needed = speed >= FAST ? 0 : Math.min(LONGEST_WAIT, left * (1 / speed - 1) * 1.1);
    if (!made && !playing && heldSeconds < needed) return;
    held.splice(0).forEach(play);
    heldSeconds = 0;
  };

  const ticker = setInterval(() => {
    if (context.state !== "running" && document.visibilityState === "visible") context.resume().catch(() => {});
    while (marks.length && marks[0].at <= context.currentTime) onItem(marks.shift().item);
    if (made && !held.length && !marks.length && lead() === 0) finish();
  }, 90);

  const run = async () => {
    saveSettings({ voiceTrying: true });
    const speaker = await loadVoice();
    for (const piece of pieces) {
      while (!ended && lead() + heldSeconds > AHEAD) await new Promise((resolve) => setTimeout(resolve, 250));
      if (ended) return;
      const { audio, rate, seconds, took } = await speaker.speak(piece.text, voice);
      if (ended) return;
      left = Math.max(0, left - piece.text.length / 15);
      if (seconds > 0.8) speed = speed * 0.6 + (seconds / took) * 0.4;
      held.push({ piece, audio, rate });
      heldSeconds += seconds;
      release();
      if (settings.voiceTrying) saveSettings({ voiceTrying: false });
    }
    made = true;
    release();
  };

  run().catch(() => finish("broken"));
  return { stop: () => finish() };
}

function phoneVoice(synth) {
  const voices = synth.getVoices().filter((voice) => /^en/i.test(voice.lang));
  const score = (voice) =>
    (/natural|neural|premium|enhanced|siri/i.test(voice.name) ? 8 : 0) +
    (/AU$/i.test(voice.lang) ? 3 : /GB$/i.test(voice.lang) ? 2 : 0) +
    (voice.localService ? 1 : 0);
  return voices.sort((a, b) => score(b) - score(a))[0];
}

function phoneReader(items, { onItem, onEnd, onProblem }) {
  const synth = globalThis.speechSynthesis;
  const queue = [...items];
  const voice = phoneVoice(synth);
  let ended = false;
  const finish = (problem) => {
    if (ended) return;
    ended = true;
    synth.cancel();
    keepScreenOn(false);
    if (problem) onProblem(problem);
    else onEnd();
  };
  const next = () => {
    if (ended) return;
    const item = queue.shift();
    if (!item) {
      finish();
      return;
    }
    onItem(item);
    const speech = new SpeechSynthesisUtterance(speakable(item.text));
    if (voice) speech.voice = voice;
    speech.lang = voice?.lang || "en-AU";
    speech.rate = 0.9;
    speech.onend = next;
    speech.onerror = () => finish("broken");
    synth.speak(speech);
  };
  synth.cancel();
  keepScreenOn(true);
  next();
  return { stop: () => finish() };
}

export const sampleItem = { text: TEST };

export function readAloud(items, natural, handlers) {
  if (!natural) return phoneReader(items, handlers);
  return naturalReader(items, { ...handlers, voice: handlers.voice || chosenVoice() });
}
