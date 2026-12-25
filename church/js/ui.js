export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name === "class") node.className = value;
    else if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
    else if (name === "style") for (const [key, item] of Object.entries(value)) node.style.setProperty(key, item);
    else if (name in node && typeof value !== "string") node[name] = value;
    else node.setAttribute(name, value === true ? "" : value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

const SHAPES = {
  ribbon: '<path d="M6 2h12v20l-6-5.5L6 22z" fill="currentColor"/>',
  back: '<path d="M14.5 5 7.5 12l7 7"/>',
  pause: '<path d="M8.5 5v14M15.5 5v14"/>',
  mic: '<rect x="9" y="2.5" width="6" height="11.5" rx="3" fill="currentColor"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5"/>',
  share: '<path d="M12 15V3.5M7.5 7.5 12 3l4.5 4.5M6 11.5H4.5v9h15v-9H18"/>',
  tick: '<path d="m4.5 12.5 5 5 10-11"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/><path d="M15.5 9.5a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10"/>',
  down: '<path d="M12 4.5v15M5.5 13l6.5 6.5 6.5-6.5"/>'
};

export function icon(name) {
  const holder = document.createElement("template");
  holder.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${SHAPES[name]}</svg>`;
  return holder.content.firstChild;
}

export function button(label, onclick, { kind = "", symbol, ...rest } = {}) {
  return el("button", { type: "button", class: `button ${kind}`.trim(), onclick, ...rest }, symbol && icon(symbol), el("span", {}, label));
}

let toastTimer;

export function toast(message, action) {
  const holder = document.getElementById("toasts");
  clearTimeout(toastTimer);
  const clear = () => holder.replaceChildren();
  holder.replaceChildren(
    el(
      "div",
      { class: "toast" },
      el("p", {}, message),
      action &&
        button(action.label, () => {
          clear();
          action.run();
        })
    )
  );
  toastTimer = setTimeout(clear, action ? 9000 : 5000);
}

export function clearToast() {
  clearTimeout(toastTimer);
  document.getElementById("toasts").replaceChildren();
}

export function ask({ title, text, yes, no, kind = "" }) {
  return new Promise((resolve) => {
    const finish = (answer) => {
      dialog.close();
      dialog.remove();
      resolve(answer);
    };
    const dialog = el(
      "dialog",
      { class: "sheet", "aria-labelledby": "sheet-title" },
      el("h2", { id: "sheet-title" }, title),
      text && el("p", {}, text),
      el("div", { class: "stack" }, button(yes, () => finish(true), { kind }), button(no, () => finish(false), { kind: "quiet" }))
    );
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish(false);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

export function page(title, ...children) {
  return el(
    "div",
    { class: "page" },
    el("header", { class: "page-head" }, el("a", { class: "back", href: "#/" }, icon("back"), el("span", {}, "Back")), el("h1", { tabindex: "-1" }, title)),
    ...children
  );
}

const dayPart = (date) => (date.getHours() < 12 ? "morning" : date.getHours() < 17 ? "afternoon" : "evening");

export function defaultTitle(time) {
  const date = new Date(time);
  return `${date.toLocaleDateString("en-AU", { weekday: "long" })} ${dayPart(date)}`;
}

export function longDate(time) {
  const date = new Date(time);
  const thisYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString("en-AU", { day: "numeric", month: "long", year: thisYear ? undefined : "numeric" });
}

export function lengthOf(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours} ${hours === 1 ? "hour" : "hours"}${rest ? ` ${rest} min` : ""}`;
}

export function clockTime(time) {
  return new Date(time).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" });
}

export function count(number, word) {
  return `${number} ${word}${number === 1 ? "" : "s"}`;
}
