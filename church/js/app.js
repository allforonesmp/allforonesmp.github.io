import { helperPage } from "./helper.js";
import { homePage, tipsPage } from "./home.js";
import { livePage } from "./live.js";
import { lookPage } from "./look.js";
import { reviewPage } from "./review.js";
import { setupPage } from "./setup.js";
import { checkStorage, closeUnfinished } from "./store.js";
import { checkLastTime } from "./reading.js";
import { clearToast, page, toast } from "./ui.js";
import { voicePage } from "./voice.js";

const app = document.getElementById("app");
const themeColour = document.querySelector('meta[name="theme-color"]');
let current = null;
let turn = 0;
let allowLive = false;
let first = true;
let touched = false;

const go = (route) => {
  const hash = `#/${route}`;
  if (location.hash === hash) show();
  else location.hash = hash;
};

const start = () => {
  allowLive = true;
  go("live");
};

const leave = (route, message, action) => {
  if (location.hash === "#/live") history.replaceState(null, "", `#/${route}`);
  else {
    go(route);
    if (message) setTimeout(() => toast(message, action), 60);
    return;
  }
  show().then(() => message && toast(message, action));
};

function pick(name, id) {
  if (name === "live" && allowLive) return livePage({ leave });
  if (name === "service" && id) return reviewPage(id, { leave });
  if (name === "look") return lookPage();
  if (name === "setup") return setupPage({ start });
  if (name === "helper") return helperPage();
  if (name === "voice") return voicePage();
  if (name === "tips") return tipsPage(page);
  if (name === "live") history.replaceState(null, "", "#/");
  return homePage({ start });
}

async function show() {
  const mine = (turn += 1);
  const [name = "", id] = location.hash.replace(/^#\/?/, "").split("/");
  const leaving = current;
  current = null;
  clearToast();
  await leaving?.leave?.();
  if (mine !== turn) return;
  const next = await pick(name, id);
  if (mine !== turn) {
    next.leave?.();
    return;
  }
  allowLive = false;
  current = next;
  const live = next.node.classList.contains("live");
  const home = next.node.classList.contains("home");
  document.body.className = live ? "on-live" : home ? "on-home" : "on-page";
  themeColour.content = live || home ? "#17402f" : "#e6eee8";
  app.replaceChildren(next.node);
  if (!live) window.scrollTo(0, 0);
  if (!first) next.node.querySelector("h1")?.focus({ preventScroll: true });
  first = false;
}

async function useOffline() {
  if (!("serviceWorker" in navigator)) return;
  const hadControl = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadControl || self.crossOriginIsolated || touched || sessionStorage.getItem("church-captions.fresh")) return;
    sessionStorage.setItem("church-captions.fresh", "1");
    location.reload();
  });
  await navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(() => {});
}

window.addEventListener("hashchange", show);
window.addEventListener("pointerdown", () => {
  touched = true;
});

checkLastTime();
await checkStorage();
await closeUnfinished().catch(() => {});
await show();
useOffline();
