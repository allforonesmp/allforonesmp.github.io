const QUICKEST = 45;
const SLOWEST = 150;
const CATCH_UP = 420;

export function makeFeeder(show) {
  let words = [];
  let shown = 0;
  let timer = null;

  const draw = () => show(words.slice(0, shown).join(" "));

  const tick = () => {
    timer = null;
    if (shown >= words.length) return;
    shown += 1;
    draw();
    wait();
  };

  const wait = () => {
    const behind = words.length - shown;
    if (timer || behind <= 0) return;
    timer = setTimeout(tick, Math.min(SLOWEST, Math.max(QUICKEST, CATCH_UP / behind)));
  };

  return {
    feed(text) {
      words = text ? text.split(" ") : [];
      if (!shown && words.length) shown = 1;
      shown = Math.min(shown, words.length);
      draw();
      wait();
    },
    clear() {
      clearTimeout(timer);
      timer = null;
      words = [];
      shown = 0;
      draw();
    },
    text: () => words.join(" ")
  };
}
