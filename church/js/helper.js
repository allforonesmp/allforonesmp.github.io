import { FAST_ENOUGH } from "./speech/index.js";
import { canStoreModels, modelReady, removeModels } from "./speech/models.js";
import { checkKey } from "./speech/online.js";
import { phoneCanListen } from "./speech/phone.js";
import { saveSettings, settings } from "./store.js";
import { ask, button, el, page, toast } from "./ui.js";

const KEY_PROBLEMS = {
  "bad-key": "ElevenLabs did not accept that key. Check it allows Speech to Text.",
  "no-credit": "That key works, but the account has no credit left.",
  "no-internet": "Could not reach ElevenLabs. Check the internet and try again."
};

export async function helperPage() {
  const ready = canStoreModels && (await modelReady("base"));
  const slow = (settings.speed.base ?? 0) > FAST_ENOUGH;
  const answer = el("p", { class: "key-answer", role: "status" });
  const field = el("input", { type: "password", id: "key", autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
  field.value = settings.key;

  const saveKey = async () => {
    const key = field.value.trim();
    if (!key) {
      saveSettings({ key: "" });
      answer.textContent = "Key removed.";
      return;
    }
    answer.textContent = "Checking the key";
    try {
      await checkKey(key);
      saveSettings({ key });
      answer.textContent = "The key works and is saved on this phone.";
    } catch (error) {
      answer.textContent = KEY_PROBLEMS[error.code] || KEY_PROBLEMS["no-internet"];
    }
  };

  const option = (value, title, text) =>
    el(
      "label",
      { class: "option" },
      el("input", { type: "radio", name: "engine", value, checked: settings.engine === value, onchange: () => saveSettings({ engine: value }) }),
      el("span", {}, el("strong", {}, title), el("span", {}, text))
    );

  const onPhone = ready
    ? `Private and silent, and works without internet.${slow ? " This phone is a little slow for it." : ""}`
    : "Private and silent, and works without internet. Needs the download in Get this phone ready.";

  const node = page(
    "Settings for a helper",
    el("p", { class: "facts" }, "For a family member setting this up. The normal choices suit most people."),
    el(
      "fieldset",
      { class: "options" },
      el("legend", {}, "How it listens"),
      option("auto", "Choose for me", "Uses the best one that is ready, and switches by itself if one stops."),
      option("local", "On this phone", onPhone),
      phoneCanListen && option("phone", "The phone's own dictation", "No download. Usually needs internet, and Android phones may beep."),
      option("online", "Online, fewest mistakes", "ElevenLabs Scribe v3 Live. Needs internet and the key below, and sends the sound to ElevenLabs.")
    ),
    el(
      "section",
      { class: "key" },
      el("h2", {}, "Online key"),
      el("p", {}, "Make an API key at elevenlabs.io that only allows Speech to Text, and give it a spending limit. It costs about 22 US cents an hour. The key is saved on this phone only."),
      el("label", { for: "key" }, "ElevenLabs API key"),
      field,
      button("Check and save key", saveKey, { kind: "primary" }),
      answer
    ),
    el(
      "section",
      {},
      el("h2", {}, "Download"),
      el("div", { class: "stack" },
        el("a", { class: "button quiet", href: "#/setup" }, el("span", {}, "Open Get this phone ready")),
        ready &&
          button(
            "Remove the download",
            async () => {
              const sure = await ask({ title: "Remove the download?", text: "It will need internet to listen until you download it again. Saved services are kept.", yes: "Remove it", no: "Keep it", kind: "danger" });
              if (!sure) return;
              await removeModels(["base", "tiny"]);
              saveSettings({ speed: {}, setupDone: false });
              toast("Download removed.");
              location.hash = "#/";
            },
            { kind: "danger-quiet" }
          )
      )
    )
  );
  return { node };
}
