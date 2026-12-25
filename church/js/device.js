const agent = navigator.userAgent;

export const isApple = /iPhone|iPad|iPod/.test(agent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isAndroid = /Android/.test(agent);

export function isInstalled() {
  return navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
}

export function threadCount() {
  if (isApple || !self.crossOriginIsolated) return 1;
  return Math.min(4, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
}

export function voiceThreads() {
  if (!self.crossOriginIsolated) return 1;
  return Math.min(isApple ? 2 : 4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
}

let lock = null;
let wanted = false;

async function requestLock() {
  if (!wanted || lock || document.visibilityState !== "visible" || !navigator.wakeLock) return;
  try {
    lock = await navigator.wakeLock.request("screen");
    lock.addEventListener("release", () => {
      lock = null;
    });
    if (!wanted) lock.release();
  } catch {
    lock = null;
  }
}

document.addEventListener("visibilitychange", requestLock);

export function keepScreenOn(on) {
  wanted = on;
  if (on) requestLock();
  else lock?.release();
}

export const canKeepScreenOn = "wakeLock" in navigator;
