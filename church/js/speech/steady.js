const bare = (word) => word.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
const AHEAD = 3;

export function makeSteady() {
  let before = [];
  return {
    next(text) {
      const words = text.split(/\s+/).filter(Boolean);
      let agreed = 0;
      while (agreed < words.length && agreed < before.length && bare(words[agreed]) === bare(before[agreed])) agreed += 1;
      before = words;
      const shown = Math.max(agreed, Math.min(words.length - 1, agreed + AHEAD));
      return words.slice(0, shown).join(" ").replace(/[.,!?;:]+$/, "");
    },
    clear() {
      before = [];
    }
  };
}
