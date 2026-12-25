const still = matchMedia("(prefers-reduced-motion: reduce)");
const REST = { upper: 0.42, middle: 0.74, lower: 0.96 };

export function makeScroller(view, content, { position, onFollow }) {
  let follow = true;
  let place = 0;
  let frame = 0;
  let last = 0;
  let touched = 0;
  let share = REST[position];

  const layout = () => {
    content.style.paddingTop = `${Math.round(view.clientHeight * Math.min(share, 0.6) * 0.5)}px`;
    content.style.paddingBottom = `${Math.round(view.clientHeight * (1 - share))}px`;
    nudge();
  };
  const goal = () => Math.max(0, view.scrollHeight - view.clientHeight);

  const step = (time) => {
    frame = 0;
    if (!follow) return;
    const target = goal();
    const gap = target - place;
    const elapsed = Math.min(64, time - last);
    last = time;
    if (Math.abs(gap) < 0.6 || still.matches) {
      place = target;
      view.scrollTop = target;
      return;
    }
    if (gap > view.clientHeight * 1.5) place = target - view.clientHeight * 0.5;
    place += (target - place) * (1 - Math.exp(-elapsed / 260));
    view.scrollTop = place;
    frame = requestAnimationFrame(step);
  };

  const nudge = () => {
    if (!follow || frame) return;
    last = performance.now();
    frame = requestAnimationFrame(step);
  };

  const setFollow = (on) => {
    if (follow === on) return;
    follow = on;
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
    place = view.scrollTop;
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
    goLive() {
      touched = 0;
      setFollow(true);
    },
    setPosition(next) {
      share = REST[next];
      layout();
    },
    close() {
      watcher.disconnect();
      cancelAnimationFrame(frame);
    }
  };
}
