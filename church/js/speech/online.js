import { openMic } from "./mic.js";

const TOKEN = "https://api.elevenlabs.io/v1/single-use-token/realtime_scribe";
const SOCKET = "wss://api.elevenlabs.io/v1/speech-to-text/realtime";
const MODEL = "scribe_v3_live";
const CHUNK = 4;
const KEEP = 120;

class OnlineProblem extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

async function getToken(key) {
  let response;
  try {
    response = await fetch(TOKEN, { method: "POST", headers: { "xi-api-key": key }, signal: AbortSignal.timeout?.(8000) });
  } catch {
    throw new OnlineProblem("no-internet");
  }
  if (response.status === 401 || response.status === 403) throw new OnlineProblem("bad-key");
  if (response.status === 402 || response.status === 429) throw new OnlineProblem("no-credit");
  if (!response.ok) throw new OnlineProblem("no-internet");
  const { token } = await response.json();
  if (!token) throw new OnlineProblem("bad-key");
  return token;
}

export async function checkKey(key) {
  await getToken(key);
}

export function encodeFrames(frames) {
  const length = frames.reduce((sum, frame) => sum + frame.length, 0);
  const bytes = new Uint8Array(length * 2);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  for (const frame of frames) {
    for (const sample of frame) {
      const value = Math.max(-1, Math.min(1, sample));
      view.setInt16(offset, value < 0 ? value * 32768 : value * 32767, true);
      offset += 2;
    }
  }
  let text = "";
  for (let index = 0; index < bytes.length; index += 4096) text += String.fromCharCode(...bytes.subarray(index, index + 4096));
  return btoa(text);
}

const GIVE_UP = {
  auth_error: "bad-key",
  unaccepted_terms: "bad-key",
  quota_exceeded: "no-credit",
  invalid_request: "broken"
};

export async function startOnline(key, { onPartial, onFinal, onLevel, onTrouble, onSteady }) {
  const zero = performance.now();
  let socket = null;
  let open = false;
  let stopped = false;
  let failures = 0;
  let began = null;
  let queue = [];
  let lastText = "";
  let settle = () => {};

  const deliver = () => {
    while (open && queue.length >= CHUNK) {
      socket.send(JSON.stringify({ message_type: "input_audio_chunk", audio_base_64: encodeFrames(queue.splice(0, CHUNK)), commit: false, sample_rate: 16000 }));
    }
  };

  const keepPartial = () => {
    if (!lastText) return;
    const now = performance.now() - zero;
    onFinal({ text: lastText, start: began ?? now, end: now });
    lastText = "";
    began = null;
    onPartial("");
  };

  const connect = async () => {
    const token = await getToken(key);
    if (stopped) return;
    const query = new URLSearchParams({
      model_id: MODEL,
      token,
      commit_strategy: "vad",
      vad_silence_threshold_secs: "0.7",
      audio_format: "pcm_16000",
      language_code: "en"
    });
    await new Promise((resolve, reject) => {
      const mine = new WebSocket(`${SOCKET}?${query}`);
      socket = mine;
      let started = false;
      let code = "no-internet";
      const timer = setTimeout(() => mine.close(), 8000);
      mine.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.message_type === "session_started") {
          started = true;
          clearTimeout(timer);
          failures = 0;
          open = true;
          onSteady();
          deliver();
          resolve();
        } else if (message.message_type === "partial_transcript") {
          lastText = message.text || "";
          if (lastText) began ??= performance.now() - zero;
          onPartial(lastText);
        } else if (message.message_type === "committed_transcript") {
          lastText = message.text || "";
          keepPartial();
          settle();
        } else if (GIVE_UP[message.message_type]) {
          code = GIVE_UP[message.message_type];
          mine.close();
        }
      };
      mine.onclose = () => {
        clearTimeout(timer);
        if (socket !== mine) return;
        open = false;
        keepPartial();
        settle();
        if (stopped) return;
        if (!started) reject(new OnlineProblem(code));
        else if (code !== "no-internet") onTrouble(code);
        else retry();
      };
    });
  };

  const retry = async () => {
    if (stopped) return;
    onTrouble("no-internet", false);
    await new Promise((resolve) => setTimeout(resolve, Math.min(5000, 300 * 2 ** failures)));
    if (stopped) return;
    try {
      await connect();
    } catch (error) {
      failures += 1;
      if (error.code !== "no-internet" || failures >= 4) onTrouble(error.code || "broken");
      else retry();
    }
  };

  const mic = await openMic({
    onLevel,
    onLost: () => onTrouble("mic-lost"),
    onFrame(frame) {
      if (stopped) return;
      queue.push(frame);
      if (!open && queue.length > KEEP) queue = queue.slice(-KEEP);
      deliver();
    }
  });
  try {
    await connect();
  } catch (error) {
    stopped = true;
    mic.close();
    throw error;
  }
  return {
    wake: () => mic.wake(),
    async stop() {
      if (stopped) return;
      stopped = true;
      mic.close();
      if (open) {
        socket.send(JSON.stringify({ message_type: "input_audio_chunk", audio_base_64: encodeFrames(queue.splice(0)), commit: true, sample_rate: 16000 }));
        await new Promise((resolve) => {
          settle = resolve;
          setTimeout(resolve, 1500);
        });
      }
      keepPartial();
      socket?.close();
    }
  };
}
