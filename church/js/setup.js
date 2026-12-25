import { isAndroid, isApple, isInstalled } from "./device.js";
import { FAST_ENOUGH } from "./speech/index.js";
import { measureLocal } from "./speech/local.js";
import { askForMic } from "./speech/mic.js";
import { canStoreModels, downloadModel, downloadSize, modelReady } from "./speech/models.js";
import { phoneCanListen } from "./speech/phone.js";
import { saveSettings, settings } from "./store.js";
import { button, el, icon, page } from "./ui.js";

let installPrompt = null;
let redraw = () => {};

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  redraw();
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  redraw();
});

async function micAllowed() {
  try {
    return (await navigator.permissions.query({ name: "microphone" })).state === "granted";
  } catch {
    return false;
  }
}

export async function prepareSpeech(onProgress, onStage) {
  onStage("download");
  await downloadModel("base", onProgress);
  onStage("test");
  const base = await measureLocal("base");
  if (base <= FAST_ENOUGH) {
    saveSettings({ speed: { base } });
    return;
  }
  onStage("extra");
  await downloadModel("tiny", onProgress);
  onStage("test");
  const tiny = await measureLocal("tiny");
  saveSettings({ speed: { base, tiny } });
}

let downloading = null;

export async function setupPage({ start }) {
  let heard = await micAllowed();
  let ready = canStoreModels && (await modelReady("base")) && settings.speed.base !== undefined;
  let problem = "";
  const steps = el("ol", { class: "steps" });
  const ending = el("div", { class: "ending" });
  const bar = el("progress", { max: "1", value: 0, "aria-label": "Download progress" });
  const note = el("p", { class: "progress-note", role: "status" });

  const step = (done, title, text, ...rest) =>
    el("li", { class: done ? "done" : "" }, el("span", { class: "check", "aria-hidden": "true" }, done && icon("tick")), el("div", {}, el("h2", {}, title, done && el("span", { class: "hidden" }, " (done)")), text && el("p", {}, text), ...rest));

  const say = {
    download: (amount) => `Downloading. ${Math.floor(amount * 100)} per cent done.`,
    test: () => "Checking how fast this phone is. This takes a few seconds.",
    extra: (amount) => `Downloading a lighter version for this phone. ${Math.floor(amount * 100)} per cent done.`
  };

  const progress = { stage: "download", amount: 0 };
  const showProgress = () => {
    if (progress.stage === "test") bar.removeAttribute("value");
    else bar.value = progress.amount;
    const text = say[progress.stage](progress.amount);
    if (note.textContent !== text) note.textContent = text;
  };

  const fetchSpeech = async () => {
    problem = "";
    downloading ||= { listeners: new Set(), promise: null, ...progress };
    downloading.listeners.add(sync);
    downloading.promise ||= prepareSpeech(
      (amount) => {
        downloading.amount = amount;
        downloading.listeners.forEach((run) => run());
      },
      (stage) => {
        downloading.stage = stage;
        downloading.amount = 0;
        downloading.listeners.forEach((run) => run());
      }
    );
    draw();
    try {
      await downloading.promise;
      ready = true;
      if (heard) saveSettings({ setupDone: true });
    } catch (error) {
      problem = error?.name === "QuotaExceededError"
        ? "This phone is too full. Delete some photos or apps, then try again."
        : "The download stopped. Check the Wi-Fi, then try again. It carries on from where it got to.";
    }
    downloading = null;
    draw();
  };
  const sync = () => {
    Object.assign(progress, { stage: downloading?.stage || "download", amount: downloading?.amount || 0 });
    showProgress();
  };

  const allowMic = async () => {
    problem = "";
    try {
      await askForMic();
      heard = true;
      if (ready || !canStoreModels) saveSettings({ setupDone: true });
    } catch (error) {
      problem = error.code === "mic-missing"
        ? "This browser will not share the microphone. Open this page in Safari on an iPhone, or Chrome on an Android phone."
        : "The microphone is still off. Open your phone's Settings, find this browser, and turn on Microphone.";
    }
    draw();
  };

  const homeStep = () => {
    if (isInstalled()) return step(true, "On your Home Screen");
    if (installPrompt) {
      return step(
        false,
        "Put it on your Home Screen",
        "Then you can open it like any other app.",
        button("Add to Home Screen", async () => {
          const prompt = installPrompt;
          installPrompt = null;
          await prompt.prompt();
          redraw();
        }, { kind: "primary" })
      );
    }
    if (isApple) {
      return step(
        false,
        "Put it on your Home Screen",
        "Do this first. iPhones can clear out web pages that are not used for a week, and this stops that.",
        el(
          "ol",
          { class: "substeps" },
          el("li", {}, "Press the Share button ", icon("share"), " in Safari."),
          el("li", {}, "Scroll down and press Add to Home Screen."),
          el("li", {}, "Open Captions from your Home Screen and finish the other steps there.")
        )
      );
    }
    if (isAndroid) return step(false, "Put it on your Home Screen", "Open the browser menu (three dots) and press Add to Home screen.");
    return null;
  };

  const draw = () => {
    const speech = !canStoreModels
      ? step(false, "Listen without internet", phoneCanListen ? "This browser is too old for that, but it can still listen when there is internet." : "This browser is too old. Update the phone, then open this page again.")
      : step(
          ready,
          ready ? "Can listen without internet" : "Teach it to listen without internet",
          ready ? "Everything it hears stays on this phone." : `One download of about ${downloadSize("base")} MB. Use Wi-Fi and keep this page open.`,
          downloading ? [bar, note] : !ready && button(problem ? "Try the download again" : "Download now", fetchSpeech, { kind: "primary" })
        );
    steps.replaceChildren(
      ...[
        homeStep(),
        step(heard, heard ? "Allowed to use the microphone" : "Let it use the microphone", heard ? "" : "Your phone will ask you. Press Allow.", !heard && button("Allow the microphone", allowMic, { kind: "primary" })),
        speech
      ].filter(Boolean)
    );
    if (downloading) sync();
    ending.replaceChildren(
      ...[
        problem && el("p", { class: "plain-note", role: "alert" }, problem),
        heard && (ready || !canStoreModels) && el("p", { class: "all-set" }, "This phone is ready for church."),
        heard && (ready || phoneCanListen) && !downloading && button("Try it now", start, { kind: ready ? "primary wide" : "quiet wide", symbol: "mic" })
      ].filter(Boolean)
    );
  };
  redraw = draw;
  if (downloading) fetchSpeech();
  else draw();
  if (heard && ready && !settings.setupDone) saveSettings({ setupDone: true });

  return {
    node: page("Get this phone ready", el("p", { class: "facts" }, "You only need to do this once."), steps, ending),
    leave: () => {
      redraw = () => {};
      downloading?.listeners.delete(sync);
    }
  };
}
