const WORKLET = new URL("./mic.worklet.js", import.meta.url).href;

export class MicProblem extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function problemFrom(error) {
  if (error.name === "NotAllowedError" || error.name === "SecurityError") return new MicProblem("mic-blocked");
  if (error.name === "NotFoundError") return new MicProblem("mic-missing");
  return new MicProblem("mic-busy");
}

const wishes = {
  audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true }
};

export async function askForMic() {
  if (!navigator.mediaDevices?.getUserMedia) throw new MicProblem("mic-missing");
  try {
    const stream = await navigator.mediaDevices.getUserMedia(wishes);
    stream.getTracks().forEach((track) => track.stop());
  } catch (error) {
    throw problemFrom(error);
  }
}

export function makeLeveller() {
  let level = 0.02;
  let gain = 1;
  return (frame) => {
    let sum = 0;
    for (let index = 0; index < frame.length; index += 1) sum += frame[index] * frame[index];
    const loudness = Math.sqrt(sum / frame.length);
    level += (loudness - level) * (loudness > level ? 0.25 : 0.004);
    const wanted = Math.min(24, Math.max(0.6, 0.09 / Math.max(level, 0.0005)));
    const next = gain + (wanted - gain) * 0.1;
    for (let index = 0; index < frame.length; index += 1) {
      const value = frame[index] * (gain + ((next - gain) * index) / frame.length);
      frame[index] = Math.abs(value) < 0.8 ? value : Math.sign(value) * (0.8 + 0.2 * Math.tanh((Math.abs(value) - 0.8) / 0.2));
    }
    gain = next;
    return loudness;
  };
}

export async function openMic({ onFrame, onLevel, onLost }) {
  if (!navigator.mediaDevices?.getUserMedia) throw new MicProblem("mic-missing");
  const context = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia(wishes);
  } catch (error) {
    context.close();
    throw problemFrom(error);
  }
  await context.audioWorklet.addModule(WORKLET);
  const source = context.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(context, "capture", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit" });
  const mute = context.createGain();
  mute.gain.value = 0;
  source.connect(node).connect(mute).connect(context.destination);
  const level = makeLeveller();
  let closed = false;
  let lastFrame = performance.now();
  const lose = () => {
    if (closed) return;
    clearInterval(watch);
    onLost();
  };
  const watch = setInterval(() => {
    if (document.visibilityState !== "visible") {
      lastFrame = performance.now();
      return;
    }
    const silent = performance.now() - lastFrame;
    if (silent > 1500 && context.state !== "running") context.resume().catch(() => {});
    if (silent > 6000) lose();
  }, 1500);
  node.port.onmessage = ({ data }) => {
    if (closed) return;
    lastFrame = performance.now();
    onLevel(level(data));
    onFrame(data);
  };
  const [track] = stream.getAudioTracks();
  track.addEventListener("ended", lose);
  if (context.state !== "running") await Promise.race([context.resume(), new Promise((resolve) => setTimeout(resolve, 800))]);
  return {
    async wake() {
      if (closed) return;
      if (track.readyState === "ended") {
        lose();
        return;
      }
      if (context.state !== "running") await context.resume().catch(lose);
    },
    close() {
      closed = true;
      clearInterval(watch);
      node.port.postMessage("stop");
      stream.getTracks().forEach((item) => item.stop());
      context.close().catch(() => {});
    }
  };
}
