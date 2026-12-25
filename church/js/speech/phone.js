import { isAndroid } from "../device.js";

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
export const phoneCanListen = Boolean(Recognition);

const PAUSE = 1000;
const LONG = 34;

const clean = (text) => text.replace(/\s+/g, " ").trim();
const plain = (text) => clean(text).toLowerCase().replace(/[.,!?;:]/g, "");

export function mergeResults(results, android) {
  const parts = [];
  let settled = true;
  for (const result of results) {
    const text = clean(result[0]?.transcript || "");
    if (!text) continue;
    const real = result.isFinal && !(android && result[0].confidence === 0);
    const last = parts[parts.length - 1];
    if (android && last && plain(text).startsWith(plain(last))) parts[parts.length - 1] = text;
    else parts.push(text);
    settled = real;
  }
  return { text: parts.join(" "), settled: parts.length > 0 && settled };
}

export function makeCommitter({ onPartial, onFinal, now = () => performance.now(), wait = setTimeout, cancel = clearTimeout }) {
  let words = [];
  let used = 0;
  let timer = null;
  let began = null;
  const pending = () => words.slice(used).join(" ");
  const commit = () => {
    cancel(timer);
    const text = pending();
    if (!text) return;
    used = words.length;
    onFinal({ text, start: began ?? now(), end: now() });
    began = null;
    onPartial("");
  };
  return {
    hear(text, settled) {
      const next = text ? text.split(" ") : [];
      const same = next.length === words.length && next.every((word, index) => word === words[index]);
      if (same && !settled) return;
      words = next;
      if (used > words.length) used = words.length;
      if (!pending()) return;
      began ??= now();
      if (settled) {
        commit();
        return;
      }
      onPartial(pending());
      cancel(timer);
      timer = wait(commit, words.length - used > LONG ? PAUSE / 2.5 : PAUSE);
    },
    close() {
      commit();
      words = [];
      used = 0;
    }
  };
}

const FATAL = { "not-allowed": "mic-blocked", "service-not-allowed": "broken", "language-not-supported": "broken" };

export function startPhone({ onPartial, onFinal, onHearing, onTrouble, onSteady }) {
  return new Promise((resolve, reject) => {
    const zero = performance.now();
    let active = true;
    let running = false;
    let begun = false;
    let failures = 0;
    let startedAt = 0;
    let heardAt = performance.now();
    let recogniser = null;
    let again = null;
    let ended = () => {};
    const committer = makeCommitter({
      onPartial: (text) => onPartial(text),
      onFinal: (item) => onFinal(item),
      now: () => performance.now() - zero
    });

    const fail = (code) => {
      active = false;
      clearInterval(watch);
      clearTimeout(again);
      clearTimeout(patience);
      if (begun) onTrouble(code);
      else reject(Object.assign(new Error(code), { code }));
    };

    const begin = () => {
      if (!active || running) return;
      const mine = new Recognition();
      recogniser = mine;
      mine.lang = /^en/i.test(navigator.language) ? navigator.language : "en-AU";
      mine.continuous = true;
      mine.interimResults = true;
      mine.maxAlternatives = 1;
      mine.onstart = () => {
        running = true;
        startedAt = performance.now();
        if (!begun) {
          begun = true;
          clearTimeout(patience);
          resolve(control);
        }
      };
      mine.onspeechstart = () => onHearing();
      mine.onresult = (event) => {
        if (recogniser !== mine) return;
        failures = 0;
        heardAt = performance.now();
        onHearing();
        onSteady();
        const { text, settled } = mergeResults(event.results, isAndroid);
        committer.hear(text, settled);
      };
      mine.onerror = (event) => {
        if (recogniser !== mine) return;
        if (FATAL[event.error]) {
          fail(FATAL[event.error]);
          return;
        }
        if (event.error === "audio-capture" || event.error === "network") failures += 1;
        if (event.error === "network" && active) onTrouble("no-internet", false);
        if (failures >= 6) fail(event.error === "network" ? "no-internet" : "broken");
      };
      mine.onend = () => {
        if (recogniser !== mine) return;
        running = false;
        committer.close();
        ended();
        if (!active) return;
        if (performance.now() - startedAt < 400) failures += 1;
        if (failures >= 6) {
          fail("broken");
          return;
        }
        again = setTimeout(begin, Math.min(4000, 120 * 2 ** failures));
      };
      try {
        mine.start();
      } catch {
        failures += 1;
        if (failures >= 6) fail("broken");
        else again = setTimeout(begin, 500);
      }
    };

    const patience = setTimeout(() => fail("broken"), 30000);

    const watch = setInterval(() => {
      if (!running || !active) return;
      const quiet = performance.now() - heardAt;
      const age = performance.now() - startedAt;
      if (quiet > 15000 && age > 50000) {
        heardAt = performance.now();
        recogniser.stop();
      }
    }, 2000);

    const control = {
      wake() {
        if (active && !running) {
          clearTimeout(again);
          begin();
        }
      },
      async stop() {
        if (!active) return;
        active = false;
        clearInterval(watch);
        clearTimeout(again);
        if (!running) return;
        await Promise.race([
          new Promise((done) => {
            ended = done;
            recogniser.stop();
          }),
          new Promise((done) => setTimeout(done, 1500))
        ]);
        committer.close();
        recogniser = null;
      }
    };
    begin();
  });
}
