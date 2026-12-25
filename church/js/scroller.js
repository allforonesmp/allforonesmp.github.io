const still = matchMedia("(prefers-reduced-motion: reduce)");
const REST = { upper: 0.42, middle: 0.72, lower: 0.86 };
const CALM = 1.1;
const BRISK = 0.45;
const SLACK = 0.3;

export function makeScroller(view, content, { position, onFollow, newest }) {
  let follow = true;
  let place = 0;
  let speed = 0;
  let furthest = 0;
  let frame = 0;
  let last = 0;
  let touched = -Infinity;
  let share = REST[position];

  const goal = () => {
    const { node, filled } = newest();
    if (!node) return 0;
    const line = parseFloat(getComputedStyle(node).lineHeight) || 0;
    const bottom = node.offsetTop + node.offsetHeight - (still.matches ? 0 : line * (1 - filled));
    furthest = Math.max(furthest, bottom - view.clientHeight * share, 0);
    return furthest;
  };

  const put = (next) => {
    view.scrollTop = Math.floor(next);
    const rest = next - view.scrollTop;
    content.style.transform = rest > 0.02 && rest < 1.5 ? `translate3d(0, ${-rest.toFixed(2)}px, 0)` : "";
  };

  const step = (time) => {
    frame = 0;
    if (!follow) return;
    const target = goal();
    const elapsed = Math.min(0.05, Math.max(0.001, (time - last) / 1000));
    last = time;
    let gap = target - place;
    if (still.matches || (Math.abs(gap) < 0.4 && Math.abs(speed) < 3)) {
      place = Math.round(target);
      speed = 0;
      put(place);
      return;
    }
    if (gap > view.clientHeight * 1.5) {
      place = target - view.clientHeight * 0.5;
      gap = target - place;
    }
    const room = Math.max(60, view.clientHeight * (1 - share));
    const settle = CALM - (CALM - BRISK) * Math.min(1, Math.max(0, gap / room - 0.35));
    const pull = 2 / settle;
    const x = pull * elapsed;
    const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const shift = (speed - pull * gap) * elapsed;
    speed = (speed - pull * shift) * decay;
    place = target + (shift - gap) * decay;
    if (place > target) {
      place = target;
      speed = 0;
    }
    put(place);
    frame = requestAnimationFrame(step);
  };

  const nudge = () => {
    if (!follow || frame) return;
    last = performance.now();
    frame = requestAnimationFrame(step);
  };

  const layout = () => {
    content.style.paddingTop = `${Math.round(view.clientHeight * Math.min(share, 0.6) * 0.5)}px`;
    content.style.paddingBottom = `${Math.round(view.clientHeight * (1 - share + SLACK))}px`;
    furthest = 0;
    nudge();
  };

  const setFollow = (on) => {
    if (follow === on) return;
    follow = on;
    speed = 0;
    content.style.transform = "";
    onFollow(on);
    if (on) {
      place = view.scrollTop;
      nudge();
    }
  };

  const touch = () => {
    touched = performance.now();
  };
  const scrolled = () => {
    if (performance.now() - touched > 1500) return;
    touched = performance.now();
    if (follow && Math.abs(view.scrollTop - place) < 2) return;
    place = view.scrollTop;
    speed = 0;
    const behind = goal() - place;
    if (follow && behind > 90) setFollow(false);
    else if (!follow && behind < 30) setFollow(true);
  };
  const keys = (event) => {
    if (/^(Arrow|Page|Home|End)/.test(event.key)) touch();
  };

  view.addEventListener("touchmove", touch, { passive: true });
  view.addEventListener("wheel", touch, { passive: true });
  view.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.target === view) touch();
  });
  view.addEventListener("keydown", keys);
  view.addEventListener("scroll", scrolled, { passive: true });
  const watcher = new ResizeObserver(layout);
  watcher.observe(view);

  return {
    nudge,
    layout,
    goLive() {
      touched = -Infinity;
      setFollow(true);
    },
    close() {
      watcher.disconnect();
      cancelAnimationFrame(frame);
    }
  };
}
