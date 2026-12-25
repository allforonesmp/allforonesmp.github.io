import { canSpeakNaturally, chosenVoice, naturalReady, naturalSize, phoneCanSpeak, prepareVoice, readAloud, removeVoice, sampleItem, tooSlow, unloadVoice } from "./reading.js";
import { saveSettings, settings } from "./store.js";
import { button, el, icon, page, toast } from "./ui.js";
import { VOICES } from "./voices.js";

let working = null;

export function downloadVoice() {
  working ||= { stage: "download", amount: 0, listeners: new Set(), promise: null };
  const job = working;
  const tell = () => job.listeners.forEach((run) => run(job));
  job.promise ||= prepareVoice(
    (amount) => {
      job.amount = amount;
      tell();
    },
    (stage) => {
      job.stage = stage;
      tell();
    }
  ).finally(() => {
    working = null;
  });
  return job;
}

export function voiceProgress() {
  const bar = el("progress", { max: "1", value: 0, "aria-label": "Download progress" });
  const note = el("p", { class: "progress-note", role: "status" });
  const show = ({ stage, amount }) => {
    if (stage === "test") bar.removeAttribute("value");
    else bar.value = amount;
    const text = stage === "test" ? "Trying the voice. This takes a few seconds." : `Downloading. ${Math.floor(amount * 100)} per cent done.`;
    if (note.textContent !== text) note.textContent = text;
  };
  return { nodes: [bar, note], show };
}

export const voiceProblem = (error) =>
  error?.name === "QuotaExceededError"
    ? "This phone is too full. Delete some photos or apps, then try again."
    : "The download stopped. Check the Wi-Fi, then try again.";

export async function voicePage() {
  let ready = await naturalReady();
  let reader = null;
  let problem = "";
  const area = el("div", { class: "ending" });
  const progress = voiceProgress();

  const hush = () => {
    reader?.stop();
    reader = null;
  };

  const hear = (voice, card) => {
    hush();
    const natural = voice !== "phone";
    card.classList.add("speaking");
    const quiet = () => card.classList.remove("speaking");
    reader = readAloud([sampleItem], natural, {
      voice,
      onItem: () => {},
      onEnd: quiet,
      onProblem: () => {
        quiet();
        toast("That voice did not work on this phone.");
      }
    });
  };

  const choice = (value, name, about) => {
    const card = el(
      "label",
      { class: "option voice" },
      el("input", {
        type: "radio",
        name: "voice",
        value,
        checked: (settings.voice === "phone" ? "phone" : chosenVoice()) === value,
        onclick: () => {
          saveSettings({ voice: value });
          hear(value, card);
        }
      }),
      el("span", {}, el("strong", {}, name), el("span", {}, about)),
      icon("sound")
    );
    return card;
  };

  const fetchVoice = async () => {
    problem = "";
    const job = downloadVoice();
    job.listeners.add(progress.show);
    progress.show(job);
    draw();
    try {
      await job.promise;
      ready = true;
    } catch (error) {
      problem = voiceProblem(error);
    }
    draw();
  };

  const draw = () => {
    if (working) {
      area.replaceChildren(...progress.nodes);
      return;
    }
    if (!ready) {
      area.replaceChildren(
        ...[
          problem && el("p", { class: "plain-note", role: "alert" }, problem),
          canSpeakNaturally
            ? button(problem ? "Try the download again" : "Download the voices", fetchVoice, { kind: "primary wide" })
            : el("p", { class: "plain-note" }, "This browser is too old for the natural voices."),
          canSpeakNaturally && el("p", { class: "facts" }, `One download of about ${naturalSize} MB. Use Wi-Fi. After that it works without internet.`)
        ].filter(Boolean)
      );
      return;
    }
    area.replaceChildren(
      ...[
        tooSlow() && el("p", { class: "plain-note" }, "This phone is slow at making natural voices, so there will be long gaps. Its own voice will be smoother."),
        el(
          "fieldset",
          { class: "options" },
          el("legend", {}, "Touch a voice to hear it"),
          VOICES.map((voice) => choice(voice.id, voice.name, voice.about)),
          phoneCanSpeak && choice("phone", "The phone's own voice", "Plainer, but uses less battery.")
        ),
        button(
          "Remove the voices from this phone",
          async () => {
            hush();
            await removeVoice();
            ready = false;
            draw();
            toast("Voices removed.");
          },
          { kind: "danger-quiet wide" }
        )
      ].filter(Boolean)
    );
  };
  draw();
  if (working) fetchVoice();

  return {
    node: page("Reading voice", el("p", { class: "facts" }, "This is the voice that reads past services to you."), area),
    leave: () => {
      hush();
      if (working) working.listeners.clear();
      else unloadVoice();
    }
  };
}
