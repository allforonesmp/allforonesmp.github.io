import { settings, deleteService, loadService, restoreService, saveLine, saveService, saveSettings } from "./store.js";
import { applyLook } from "./look.js";
import { canRead, canSpeakNaturally, naturalReady, naturalSize, readAloud, unloadVoice } from "./reading.js";
import { findReadings } from "./text.js";
import { downloadVoice, voiceProblem, voiceProgress } from "./voice.js";
import { ask, button, clockTime, count, el, icon, longDate, page, toast } from "./ui.js";

function asText(service, lines) {
  const marked = lines.filter((line) => line.marked);
  const parts = [`${service.title}, ${longDate(service.startedAt)}`];
  if (marked.length) {
    parts.push(`Marked\n${marked.map((line) => `- ${line.text}${line.note ? `\n  Note: ${line.note}` : ""}`).join("\n")}`);
  }
  parts.push(`Everything that was said\n${lines.map((line) => (line.break ? `\n${line.text}` : line.text)).join("\n")}`);
  return parts.join("\n\n");
}

export async function reviewPage(id, { leave }) {
  const { service, lines } = await loadService(id);
  if (!service) {
    return { node: page("Service not found", el("p", {}, "It may have been deleted, or saved on a different phone.")) };
  }

  let view = lines.some((line) => line.marked) ? "marked" : "all";
  const list = el("div", { class: "transcript captions" });
  const tabs = el("div", { class: "tabs", role: "group", "aria-label": "What to show" });
  const look = { ...settings.look, size: Math.min(44, Math.max(24, Math.round(settings.look.size * 0.66))), fade: false, theme: "paper" };
  applyLook(list, look);

  const listenLabel = el("span");
  const listenArea = el("div", { class: "stack" });
  const progress = voiceProgress();
  let voice = null;
  let left = false;
  let natural = canSpeakNaturally && (await naturalReady());

  const label = (text) => {
    listenLabel.textContent = text;
  };
  const unlight = () => list.querySelectorAll(".being-read").forEach((item) => item.classList.remove("being-read"));
  const reader = {
    stop() {
      voice?.stop();
    }
  };

  const speak = (lifelike) => {
    const items = lines.filter((line) => view === "all" || line.marked);
    if (!items.length) return;
    const done = () => {
      voice = null;
      unlight();
      label("Read it to me");
    };
    label(lifelike ? "Getting ready. Press to stop" : "Stop reading");
    voice = readAloud(items, lifelike, {
      onItem(line) {
        label("Stop reading");
        unlight();
        line.node?.classList.add("being-read");
        line.node?.scrollIntoView({ block: "center", behavior: "smooth" });
      },
      onEnd: done,
      onProblem() {
        done();
        if (!lifelike) {
          toast("This phone could not read it aloud.");
          return;
        }
        saveSettings({ voice: "phone" });
        toast("The natural voice did not work, so this is the phone's own voice.");
        speak(false);
      }
    });
  };

  const getVoice = async () => {
    const job = downloadVoice();
    job.listeners.add(progress.show);
    progress.show(job);
    listenArea.replaceChildren(...progress.nodes);
    try {
      await job.promise;
      natural = true;
      if (!left) toast(settings.voice === "phone" ? "This phone is too slow for the natural voice, so it will use its own." : "The natural voice is ready. Press Read it to me.");
    } catch (error) {
      if (!left) toast(voiceProblem(error));
    }
    drawListen();
  };

  const toggleReading = async () => {
    if (voice) {
      voice.stop();
      return;
    }
    if (settings.voice === "phone" || !canSpeakNaturally) {
      speak(false);
      return;
    }
    if (natural) {
      speak(true);
      return;
    }
    const wanted = await ask({
      title: "Get a natural voice?",
      text: `It sounds much more like a real person. It is one download of about ${naturalSize} MB, so use Wi-Fi.`,
      yes: "Download it",
      no: "Use the plain voice"
    });
    if (wanted) getVoice();
    else speak(false);
  };

  const drawListen = () => {
    listenArea.replaceChildren(
      el("button", { type: "button", class: "button primary wide", onclick: toggleReading }, icon("sound"), listenLabel),
      el("a", { class: "button quiet", href: "#/voice" }, el("span", {}, "Change the voice"))
    );
  };
  label("Read it to me");
  drawListen();

  const saveMarks = () => {
    service.marks = lines.filter((line) => line.marked).length;
    saveService(service);
  };
  const keep = (line) => saveLine({ ...line, node: undefined });
  const when = (line) => clockTime(service.startedAt + line.at);

  const setMark = (line, on) => {
    line.marked = on;
    keep(line);
    saveMarks();
    draw();
  };

  const jump = (line) => {
    reader.stop();
    view = "all";
    draw();
    line.node.scrollIntoView({ block: "center" });
    line.node.focus({ preventScroll: true });
  };

  const markCard = (line) => {
    const field = el("textarea", {
      rows: "2",
      placeholder: "Write a note here",
      "aria-label": `Note about: ${line.text}`,
      oninput: (event) => {
        line.note = event.target.value;
        keep(line);
      }
    });
    field.value = line.note || "";
    line.node = el(
      "article",
      { class: "mark-card" },
      el("p", { class: "line now marked" }, line.text),
      el("p", { class: "when" }, `Said at ${when(line)}`),
      field,
      el(
        "div",
        { class: "row" },
        button("See it in the service", () => jump(line), { kind: "quiet" }),
        button(
          "Remove mark",
          () => {
            setMark(line, false);
            toast("Mark removed.", { label: "Undo", run: () => setMark(line, true) });
          },
          { kind: "quiet" }
        )
      )
    );
    return line.node;
  };

  const wordLine = (line) => {
    line.node = el(
      "button",
      {
        type: "button",
        class: `line now${line.marked ? " marked" : ""}${line.break ? " break" : ""}`,
        "aria-pressed": String(Boolean(line.marked)),
        onclick: () => {
          if (String(getSelection())) return;
          line.marked = !line.marked;
          line.node.classList.toggle("marked", line.marked);
          line.node.setAttribute("aria-pressed", String(line.marked));
          keep(line);
          saveMarks();
          drawTabs();
        }
      },
      line.text
    );
    return line.node;
  };

  const drawTabs = () => {
    const marks = lines.filter((line) => line.marked).length;
    const tab = (value, label) =>
      el(
        "button",
        {
          type: "button",
          "aria-pressed": String(view === value),
          onclick: () => {
            reader.stop();
            view = value;
            draw();
          }
        },
        value === "marked" && icon("ribbon"),
        el("span", {}, label)
      );
    tabs.replaceChildren(tab("marked", `Marked (${marks})`), tab("all", "Everything"));
  };

  const draw = () => {
    drawTabs();
    const shown = lines.filter((line) => view === "all" || line.marked);
    list.classList.toggle("cards", view === "marked");
    if (!shown.length) {
      list.replaceChildren(el("p", { class: "empty-note" }, "Nothing is marked yet. Press Everything, then touch any words to mark them."));
      return;
    }
    list.replaceChildren(...shown.map(view === "all" ? wordLine : markCard));
  };
  draw();

  const readings = [...new Set(lines.flatMap((line) => findReadings(line.text)))];

  const title = el("input", {
    type: "text",
    class: "rename",
    id: "service-name",
    maxlength: "60",
    autocomplete: "off",
    onchange: (event) => {
      const next = event.target.value.trim();
      if (!next) {
        event.target.value = service.title;
        return;
      }
      service.title = next;
      node.querySelector("h1").textContent = next;
      saveService(service);
      toast("Name changed.");
    }
  });
  title.value = service.title;

  const share = async () => {
    const text = asText(service, lines);
    if (navigator.share) {
      try {
        await navigator.share({ title: service.title, text });
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied. You can paste it into a message.");
    } catch {
      toast("This browser cannot share. Use Save as a file instead.");
    }
  };

  const saveFile = () => {
    const url = URL.createObjectURL(new Blob([asText(service, lines)], { type: "text/plain" }));
    const day = new Date(service.startedAt).toLocaleDateString("en-CA");
    el("a", { href: url, download: `${service.title} ${day}.txt` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const remove = async () => {
    const sure = await ask({ title: "Delete this service?", text: "All of its words and marks will be removed from this phone.", yes: "Delete it", no: "Keep it", kind: "danger" });
    if (!sure) return;
    reader.stop();
    const kept = await deleteService(service.id);
    leave("", "Service deleted.", {
      label: "Undo",
      run: async () => {
        await restoreService({ service: kept.service, lines: kept.lines });
        leave(`service/${service.id}`, "Service restored.");
      }
    });
  };

  const node = page(
    service.title,
    el("p", { class: "facts" }, `${longDate(service.startedAt)} at ${clockTime(service.startedAt)}. ${count(lines.length, "sentence")} saved.`),
    canRead && listenArea,
    readings.length > 0 && el("section", { class: "readings" }, el("h2", {}, "Bible readings mentioned"), el("ul", {}, readings.map((reading) => el("li", {}, reading)))),
    tabs,
    list,
    el(
      "section",
      { class: "keep" },
      el("h2", {}, "Keep or share"),
      el("div", { class: "stack" }, button("Share", share, { symbol: "share" }), button("Save as a file", saveFile), button("Print", () => window.print())),
      el("label", { for: "service-name" }, "Name of this service"),
      title,
      button("Delete this service", remove, { kind: "danger-quiet wide" })
    )
  );
  return {
    node,
    leave: () => {
      left = true;
      reader.stop();
      unloadVoice();
    }
  };
}
