import { DEFAULT_LOOK, saveLook, settings } from "./store.js";
import { button, el, page, toast } from "./ui.js";

export const SIZES = [26, 30, 36, 42, 50, 60, 72, 86, 104];

export const THEMES = {
  hymnal: { name: "White on green", back: "#0f2c20", text: "#ffffff", old: "#a9c0b4", light: false },
  night: { name: "White on black", back: "#000000", text: "#ffffff", old: "#a6a6a6", light: false },
  yellow: { name: "Yellow on black", back: "#000000", text: "#ffe14a", old: "#b8a43a", light: false },
  paper: { name: "Black on white", back: "#ffffff", text: "#000000", old: "#5c5c5c", light: true },
  primrose: { name: "Black on yellow", back: "#ffeb99", text: "#141200", old: "#5f5528", light: true }
};

const FACES = { clear: '"Inclusive Sans", sans-serif', book: '"Besley", serif', phone: "system-ui, -apple-system, sans-serif" };
const SPACINGS = { close: 1.2, normal: 1.4, wide: 1.7 };

export function lookStyle(look = settings.look) {
  const theme = THEMES[look.theme] || THEMES.hymnal;
  return {
    "--cap-size": `min(${look.size}px, ${WIDEST * 100}vw)`,
    "--cap-face": FACES[look.face] || FACES.clear,
    "--cap-weight": look.bold ? "700" : "500",
    "--cap-line": String(SPACINGS[look.spacing] || 1.4),
    "--cap-back": theme.back,
    "--cap-text": theme.text,
    "--cap-old": look.fade ? theme.old : theme.text,
    "--ribbon-edge": theme.light ? "transparent" : "#ffffff"
  };
}

export function applyLook(node, look) {
  const theme = THEMES[(look || settings.look).theme] || THEMES.hymnal;
  for (const [name, value] of Object.entries(lookStyle(look))) node.style.setProperty(name, value);
  node.classList.toggle("light", theme.light);
}

const WIDEST = 0.19;

const fittingSizes = () => SIZES.filter((size, index) => index === 0 || size <= innerWidth * WIDEST);

export function stepSize(direction) {
  const sizes = fittingSizes();
  const size = Math.min(settings.look.size, sizes[sizes.length - 1]);
  const next = direction > 0 ? sizes.find((item) => item > size) : [...sizes].reverse().find((item) => item < size);
  if (next) saveLook({ size: next });
  return Boolean(next);
}

function choices(legend, name, options, onPick, draw) {
  const current = settings.look[name];
  return el(
    "fieldset",
    { class: `choices choices-${name}` },
    el("legend", {}, legend),
    el(
      "div",
      { class: "choice-row" },
      options.map(([value, label]) =>
        el(
          "label",
          { class: "choice", style: draw?.(value) },
          el("input", { type: "radio", name, value: String(value), checked: value === current, onchange: () => onPick(name, value) }),
          el("span", {}, label)
        )
      )
    )
  );
}

export function lookPage() {
  const sample = el(
    "div",
    { class: "sample captions", "aria-label": "How your text will look" },
    el("p", { class: "line" }, "The Lord is my shepherd."),
    el("p", { class: "line now" }, "I shall not want.")
  );
  applyLook(sample);

  const smaller = button("Smaller", () => resize(-1), { kind: "big-step" });
  const bigger = button("Bigger", () => resize(1), { kind: "big-step" });
  const limits = () => {
    const sizes = fittingSizes();
    smaller.disabled = settings.look.size <= sizes[0];
    bigger.disabled = settings.look.size >= sizes[sizes.length - 1];
  };
  const resize = (direction) => {
    stepSize(direction);
    applyLook(sample);
    limits();
  };
  limits();

  const pick = (name, value) => {
    saveLook({ [name]: value });
    applyLook(sample);
  };

  const controls = el("div", { class: "controls" });
  const draw = () =>
    controls.replaceChildren(
      el("fieldset", { class: "choices" }, el("legend", {}, "Text size"), el("div", { class: "choice-row pair" }, smaller, bigger)),
      choices(
        "Colours",
        "theme",
        Object.entries(THEMES).map(([value, theme]) => [value, theme.name]),
        pick,
        (value) => ({ background: THEMES[value].back, color: THEMES[value].text })
      ),
      choices("Lettering", "face", [["clear", "Clear"], ["book", "Hymn book"], ["phone", "Same as phone"]], pick, (value) => ({ "font-family": FACES[value] })),
      choices("Thickness", "bold", [[false, "Regular"], [true, "Bold"]], pick, (value) => ({ "font-weight": value ? "700" : "500" })),
      choices("Space between lines", "spacing", [["close", "Close"], ["normal", "Medium"], ["wide", "Wide"]], pick),
      choices("Where new words appear", "position", [["upper", "Near the top"], ["middle", "In the middle"], ["lower", "Near the bottom"]], pick),
      choices("Words already read", "fade", [[true, "Dim them"], [false, "Keep them bright"]], pick),
      button(
        "Put everything back to normal",
        () => {
          saveLook({ ...DEFAULT_LOOK });
          applyLook(sample);
          limits();
          draw();
          toast("Text is back to normal.");
        },
        { kind: "quiet wide" }
      )
    );
  draw();

  return { node: page("Text and colours", el("div", { class: "sample-dock" }, sample), controls) };
}
