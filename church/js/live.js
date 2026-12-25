import { canKeepScreenOn, keepScreenOn } from "./device.js";
import { makeFeeder } from "./feeder.js";
import { applyLook, stepSize } from "./look.js";
import { makeScroller } from "./scroller.js";
import { listen } from "./speech/index.js";
import { deleteService, saveLine, saveService, settings } from "./store.js";
import { joinSentences, splitSentences, tidy, tidyLive, wordCount } from "./text.js";
import { button, clearToast, defaultTitle, el, icon, toast } from "./ui.js";

const PROBLEMS = {
  "mic-blocked": "The microphone is turned off for this page. Open your phone's Settings, find this browser, and turn on Microphone. Then press Try again.",
  "mic-missing": "This phone or browser will not share its microphone. Open this page in Safari on an iPhone, or Chrome on an Android phone.",
  "mic-busy": "Another app is using the microphone. Close it, then press Try again.",
  "no-engine": "This phone needs a one-time download before it can listen.",
  "no-internet": "The internet dropped out and this phone has not been set up to listen without it.",
  "bad-key": "The online key was not accepted. Ask your helper to check it.",
  "no-credit": "The online account has run out. Ask your helper to check it.",
  broken: "Listening stopped. Press Try again."
};

const NEXT_ENGINE = {
  base: "Carrying on without internet.",
  tiny: "Carrying on without internet.",
  phone: "Carrying on with the phone's own dictation.",
  online: "Listening online again."
};
const WHY = { "bad-key": "The online key was not accepted.", "no-credit": "The online account has run out." };

const makeId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function livePage({ leave }) {
  const startedAt = Date.now();
  const service = { id: makeId(), title: defaultTitle(startedAt), startedAt, endedAt: null, lines: 0, marks: 0 };
  const lines = [];
  let session = null;
  let phase = "starting";
  let finished = false;
  let heardAt = performance.now();
  let markNext = false;
  let wobble = "";
  let base = 0;
  let saved = false;
  let halting = Promise.resolve();

  const status = el("p", { class: "status", role: "status" });
  const meter = el("span", { class: "meter", "aria-hidden": "true" }, el("i"));
  const spoken = document.createTextNode("");
  const tail = el("i", { class: "tail" });
  const partial = el("p", { class: "line now partial", hidden: true }, spoken, tail);
  const content = el("div", { class: "reel" }, partial);
  const view = el("div", { class: "captions reader", tabindex: "0", role: "region", "aria-label": "What is being said" }, content);
  const live = button("Back to live", () => scroller.goLive(), { kind: "to-live", symbol: "down", hidden: true });
  const bar = el("div", { class: "bar" });
  const node = el("div", { class: "live" }, el("div", { class: "topline" }, meter, status), el("div", { class: "stage" }, view, live), bar);
  applyLook(node);

  const scroller = makeScroller(view, content, {
    position: settings.look.position,
    newest() {
      if (partial.hidden) return { node: lines[lines.length - 1]?.node, filled: 1 };
      const left = parseFloat(getComputedStyle(partial).paddingLeft);
      return { node: partial, filled: Math.min(1, Math.max(0, (tail.offsetLeft - left) / (partial.clientWidth - left))) };
    },
    onFollow: (on) => {
      live.hidden = on;
    }
  });

  const feeder = makeFeeder((text) => {
    spoken.data = text;
    partial.hidden = !text;
    scroller.nudge();
  });

  const describe = () => {
    if (phase === "starting") return "Getting ready";
    if (phase === "paused") return "Paused";
    if (phase === "stopping") return "Saving";
    if (phase === "stuck") return "Not listening";
    if (wobble) return wobble === "no-internet" ? "Reconnecting" : "One moment";
    if (performance.now() - heardAt > 20000) return "Listening. It is quiet, so move closer if someone is speaking.";
    return "Listening";
  };
  const showStatus = () => {
    const text = describe();
    if (status.textContent !== text) status.textContent = text;
    node.dataset.phase = phase;
  };

  const keep = (line) => {
    if (!saved) {
      saved = true;
      saveService(service).catch(cannotSave);
    }
    saveLine({ ...line, node: undefined }).catch(cannotSave);
  };
  let warned = false;
  const cannotSave = () => {
    if (warned) return;
    warned = true;
    toast("This phone is out of space, so new words are not being saved. You can keep reading.");
  };

  const tally = () => {
    service.lines = lines.length;
    service.marks = lines.filter((line) => line.marked).length;
  };

  const setMark = (line, on) => {
    line.marked = on;
    line.node.classList.toggle("marked", on);
    tally();
    keep(line);
    if (saved) saveService(service).catch(cannotSave);
  };

  const quote = (text) => {
    const words = text.split(" ");
    return words.length > 7 ? `${words.slice(0, 7).join(" ")}...` : text;
  };

  const touchLine = (line) => {
    if (String(getSelection())) return;
    const on = !line.marked;
    setMark(line, on);
    toast(on ? `Marked: ${quote(line.text)}` : "Mark removed.", { label: "Undo", run: () => setMark(line, !on) });
  };

  const mark = () => {
    const marked = [];
    const last = lines[lines.length - 1];
    const speaking = feeder.text();
    if (last && !last.marked && (!speaking || wordCount(speaking) < 6)) {
      setMark(last, true);
      marked.push(last);
    }
    if (speaking) {
      markNext = true;
      partial.classList.add("marked");
    }
    if (!marked.length && !speaking) {
      toast(last ? "That is already marked." : "Nothing has been said yet.");
      return;
    }
    navigator.vibrate?.(40);
    toast(`Marked: ${quote(speaking || last.text)}`, {
      label: "Undo",
      run: () => {
        marked.forEach((line) => setMark(line, false));
        if (markNext) {
          markNext = false;
          partial.classList.remove("marked");
        } else if (speaking) {
          const recent = lines[lines.length - 1];
          if (recent?.marked) setMark(recent, false);
        }
      }
    });
  };

  const addLine = (text, at, end, marked) => {
    const previous = lines[lines.length - 1];
    previous?.node.classList.remove("now");
    const line = { id: `${service.id}:${lines.length}`, service: service.id, order: lines.length, text, at: Math.round(at), end: Math.round(end), marked, note: "" };
    line.break = Boolean(previous) && at - previous.end > 3500;
    line.node = el("p", { class: `line now${marked ? " marked" : ""}${line.break ? " break" : ""}`, onclick: () => touchLine(line) }, text);
    partial.before(line.node);
    lines.push(line);
    keep(line);
  };

  const onFinal = ({ text, start, end, sure }) => {
    const clean = tidy(text);
    feeder.clear();
    partial.classList.remove("marked");
    partial.classList.add("now");
    if (!clean) return;
    heardAt = performance.now();
    const from = base + start;
    const to = base + end;
    const sentences = splitSentences(clean);
    const previous = lines[lines.length - 1];
    if (previous) {
      const joined = joinSentences(previous.text, sentences[0], from - previous.end, sure);
      if (joined) {
        previous.text = joined;
        previous.end = Math.round(sentences.length > 1 ? from : to);
        previous.node.textContent = joined;
        if (markNext && sentences.length === 1) {
          previous.marked = true;
          previous.node.classList.add("marked");
        }
        keep(previous);
        sentences.shift();
      }
    }
    const span = (to - from) / Math.max(1, sentences.length);
    sentences.forEach((sentence, index) => addLine(sentence, from + span * index, from + span * (index + 1), markNext));
    markNext = false;
    tally();
    scroller.nudge();
  };

  const onPartial = (text) => {
    const next = tidyLive(text);
    if (next === feeder.text()) return;
    feeder.feed(next);
    if (next) {
      heardAt = performance.now();
      lines[lines.length - 1]?.node.classList.toggle("now", wordCount(next) < 3);
    }
    scroller.nudge();
  };

  const handlers = {
    onPartial,
    onFinal,
    onLevel(level) {
      const height = Math.min(1, Math.sqrt(level * 9));
      meter.firstChild.style.transform = `scaleY(${height.toFixed(2)})`;
      meter.classList.add("measured");
    },
    onHearing() {
      heardAt = performance.now();
    },
    onSteady() {
      wobble = "";
      showStatus();
    },
    onWobble(code) {
      wobble = code;
      showStatus();
    },
    onEngine(name, problem) {
      if (problem && problem !== "mic-lost") toast([WHY[problem], NEXT_ENGINE[name]].filter(Boolean).join(" "));
      if (name === "phone") meter.classList.remove("measured");
    },
    onStopped(code) {
      session = null;
      stuck(code);
    }
  };

  const listeningBar = () => {
    const size = (direction) => () => {
      if (!stepSize(direction)) toast(direction > 0 ? "That is the biggest size." : "That is the smallest size.");
      applyLook(node);
      scroller.layout();
    };
    bar.className = "bar";
    bar.replaceChildren(
      el("button", { type: "button", class: "tool", onclick: size(-1) }, el("b", { class: "letter small", "aria-hidden": "true" }, "A"), el("span", {}, "Smaller")),
      el("button", { type: "button", class: "tool", onclick: size(1) }, el("b", { class: "letter", "aria-hidden": "true" }, "A"), el("span", {}, "Bigger")),
      el("button", { type: "button", class: "tool mark", onclick: mark }, icon("ribbon"), el("span", {}, "Mark this")),
      el("button", { type: "button", class: "tool", onclick: pause }, icon("pause"), el("span", {}, "Pause"))
    );
  };

  const restingBar = (message, primary) => {
    bar.className = "bar resting";
    bar.replaceChildren(
      ...[
        message && el("p", {}, message),
        primary,
        button(lines.length ? "Finish and save" : "Go back", () => finish(), { kind: "quiet" })
      ].filter(Boolean)
    );
  };

  const stuck = (code) => {
    phase = "stuck";
    keepScreenOn(false);
    showStatus();
    const primary = code === "no-engine" || code === "no-internet"
      ? el("a", { class: "button primary", href: "#/setup" }, el("span", {}, "Get this phone ready"))
      : button("Try again", begin, { kind: "primary" });
    restingBar(PROBLEMS[code] || PROBLEMS.broken, primary);
  };

  async function begin() {
    phase = "starting";
    wobble = "";
    base = Date.now() - startedAt;
    listeningBar();
    showStatus();
    keepScreenOn(true);
    await halting;
    try {
      const next = await listen(handlers);
      if (finished) {
        next.stop();
        return;
      }
      session = next;
      phase = "listening";
      heardAt = performance.now();
      showStatus();
      if (!canKeepScreenOn) toast("Touch the screen now and then so it does not turn off.");
    } catch (error) {
      if (!finished) stuck(error.code);
    }
  }

  function halt() {
    const old = session;
    session = null;
    halting = halting.then(() => old?.stop()).catch(() => {}).then(() => onPartial(""));
    return halting;
  }

  async function pause() {
    if (phase !== "listening") return;
    phase = "paused";
    showStatus();
    keepScreenOn(false);
    restingBar("", button("Carry on listening", begin, { kind: "primary", symbol: "mic" }));
    await halt();
  }

  async function finish(quiet = false) {
    if (finished) return;
    finished = true;
    phase = "stopping";
    showStatus();
    bar.querySelectorAll("button").forEach((item) => {
      item.disabled = true;
    });
    keepScreenOn(false);
    await halt();
    close();
    clearToast();
    if (!lines.length) {
      if (saved) await deleteService(service.id);
      if (!quiet) leave("", "Nothing was heard, so there is nothing to save.");
      return;
    }
    service.endedAt = Math.max(startedAt + 1000, startedAt + lines[lines.length - 1].end);
    tally();
    await saveService(service).catch(cannotSave);
    if (!quiet) leave(`service/${service.id}`, "Saved on this phone.");
  }

  const returned = () => {
    if (document.visibilityState === "visible") session?.wake();
  };
  document.addEventListener("visibilitychange", returned);
  const ticker = setInterval(showStatus, 1000);
  const close = () => {
    clearInterval(ticker);
    document.removeEventListener("visibilitychange", returned);
    scroller.close();
  };

  begin();
  return { node, leave: () => finish(true) };
}
