import { settings, saveSettings } from "../store.js";
import { startLocal } from "./local.js";
import { canStoreModels, modelReady } from "./models.js";
import { phoneCanListen, startPhone } from "./phone.js";
import { startOnline } from "./online.js";

export const FAST_ENOUGH = 0.55;

export async function engineOrder() {
  const ready = canStoreModels ? { base: await modelReady("base"), tiny: await modelReady("tiny") } : {};
  const quick = (settings.speed.base ?? 0) <= FAST_ENOUGH;
  const local = [];
  if (ready.base && quick) local.push("base");
  if (ready.tiny) local.push("tiny");
  if (ready.base && !quick) local.push("base");
  const phone = phoneCanListen ? ["phone"] : [];
  const online = settings.key && navigator.onLine !== false ? ["online"] : [];
  if (settings.engine === "online") return [...online, ...local, ...phone];
  if (settings.engine === "phone") return [...phone, ...local];
  if (settings.engine === "local") return [...local, ...phone];
  if (!quick && navigator.onLine !== false) return [...online, ...phone, ...local];
  return [...online, ...local, ...phone];
}

const starters = {
  base: (handlers) => startLocal("base", handlers),
  tiny: (handlers) => startLocal("tiny", handlers),
  phone: (handlers) => startPhone(handlers),
  online: (handlers) => startOnline(settings.key, handlers)
};

export async function listen(handlers) {
  const began = performance.now();
  const order = await engineOrder();
  if (!order.length) throw Object.assign(new Error("none"), { code: "no-engine" });
  let current = null;
  let position = 0;
  let stopped = false;
  let moving = false;
  let generation = 0;

  const launch = async (from, cause = null) => {
    let problem = cause;
    for (position = from; position < order.length; position += 1) {
      if (stopped) return;
      const name = order[position];
      const offset = performance.now() - began;
      const mine = (generation += 1);
      const live = () => mine === generation;
      try {
        const engine = await starters[name]({
          onPartial: (text) => live() && handlers.onPartial(text),
          onFinal: (item) => handlers.onFinal({ text: item.text, start: offset + item.start, end: offset + item.end, sure: name === "online" }),
          onLevel: (level) => live() && handlers.onLevel(level),
          onHearing: () => live() && handlers.onHearing?.(),
          onSteady: () => live() && handlers.onSteady(),
          onTrouble: (code, fatal = true) => {
            if (!live()) return;
            if (code === "too-slow" && position === order.length - 1) return;
            if (fatal) recover(code);
            else handlers.onWobble(code);
          }
        });
        if (stopped || !live()) {
          engine?.stop();
          return;
        }
        current = engine;
        handlers.onEngine(name, problem);
        handlers.onSteady();
        return;
      } catch (error) {
        problem = error.code || "broken";
        if (problem === "mic-blocked" || problem === "mic-missing") break;
      }
    }
    throw Object.assign(new Error(problem), { code: problem || "broken" });
  };

  const recover = async (code) => {
    if (stopped || moving) return;
    moving = true;
    const old = current;
    current = null;
    handlers.onWobble(code);
    handlers.onPartial("");
    if (code === "too-slow" && order[position] === "base") saveSettings({ speed: { ...settings.speed, base: 9 } });
    await old?.stop();
    try {
      if (code === "mic-lost" || (position === order.length - 1 && code !== "mic-blocked")) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        await launch(position, code);
      } else {
        await launch(position + 1, code);
      }
    } catch (error) {
      handlers.onStopped(error.code || code);
    }
    moving = false;
  };

  await launch(0);
  return {
    wake: () => current?.wake(),
    async stop() {
      stopped = true;
      await current?.stop();
      generation += 1;
    }
  };
}
