import { australian } from "./spelling.js";

const BOOKS = [
  "Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy", "Joshua", "Judges", "Ruth",
  "1 Samuel", "2 Samuel", "1 Kings", "2 Kings", "1 Chronicles", "2 Chronicles", "Ezra", "Nehemiah",
  "Esther", "Job", "Psalm", "Proverbs", "Ecclesiastes", "Song of Solomon", "Isaiah", "Jeremiah",
  "Lamentations", "Ezekiel", "Daniel", "Hosea", "Joel", "Amos", "Obadiah", "Jonah", "Micah", "Nahum",
  "Habakkuk", "Zephaniah", "Haggai", "Zechariah", "Malachi", "Matthew", "Mark", "Luke", "John", "Acts",
  "Romans", "1 Corinthians", "2 Corinthians", "Galatians", "Ephesians", "Philippians", "Colossians",
  "1 Thessalonians", "2 Thessalonians", "1 Timothy", "2 Timothy", "Titus", "Philemon", "Hebrews", "James",
  "1 Peter", "2 Peter", "1 John", "2 John", "3 John", "Jude", "Revelation"
];

const ORDINALS = { 1: "(?:1|1st|first|one)", 2: "(?:2|2nd|second|two)", 3: "(?:3|3rd|third|three)" };
const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

const unitWords = ONES.slice(1).sort((a, b) => b.length - a.length).join("|");
const tensWords = TENS.slice(2).join("|");
const belowHundred = `(?:(?:${tensWords})(?:[ -](?:${ONES.slice(1, 10).join("|")}))?|${unitWords})`;
const NUMBER = `(?:\\d{1,3}|(?:one |a )?hundred(?: and)?(?: ${belowHundred})?|${belowHundred})`;

function toNumber(words) {
  const text = words.toLowerCase().trim();
  if (/^\d+$/.test(text)) return Number(text);
  let total = 0;
  for (const word of text.split(/[ -]+/)) {
    if (word === "hundred") total = Math.max(1, total) * 100;
    else if (ONES.includes(word)) total += ONES.indexOf(word);
    else if (TENS.includes(word) && word) total += TENS.indexOf(word) * 10;
  }
  return total;
}

const bookPatterns = BOOKS.map((name) => {
  const numbered = name.match(/^([123]) (.+)$/);
  if (numbered) return { name, source: `${ORDINALS[numbered[1]]} ${numbered[2]}` };
  if (name === "Psalm") return { name, source: "psalms?" };
  if (name === "Revelation") return { name, source: "revelations?" };
  if (name === "Song of Solomon") return { name, source: "song of (?:solomon|songs)" };
  return { name, source: name };
}).sort((a, b) => b.source.length - a.source.length);

const READING = new RegExp(
  `\\b(${bookPatterns.map((book) => book.source).join("|")}),? (chapter )?(${NUMBER})(?:(?:,? (?:and )?(verses?|verse numbers?|v) |:|,? )(${NUMBER})(?:( to | through |-| and )(?:verse )?(${NUMBER}))?)?\\b`,
  "gi"
);

function bookName(spoken) {
  const match = bookPatterns.find((book) => new RegExp(`^${book.source}$`, "i").test(spoken));
  return match ? match.name : spoken;
}

function readReading(match) {
  const [whole, spoken, chapterWord, chapter, verseWord, verse, joiner, lastVerse] = match;
  const name = bookName(spoken);
  if (!verse && !chapterWord && name !== "Psalm") return null;
  const chapterNumber = toNumber(chapter);
  if (!chapterNumber || chapterNumber > 150) return null;
  if (!verse) return { whole, label: `${name} ${chapterNumber}` };
  const verseNumber = toNumber(verse);
  if (!verseNumber || verseNumber > 176) return null;
  let label = `${name} ${chapterNumber}:${verseNumber}`;
  if (lastVerse) {
    const end = toNumber(lastVerse);
    const and = joiner.trim() === "and";
    if (end > verseNumber && (!and || verseWord)) label += and && end > verseNumber + 1 ? ` and ${end}` : `-${end}`;
    else label += `${joiner}${lastVerse}`;
  }
  return { whole, label };
}

export function writeReadings(text) {
  return text.replace(READING, (...args) => {
    const reading = readReading(args);
    return reading ? reading.label : args[0];
  });
}

export function findReadings(text) {
  const found = [];
  for (const match of writeReadings(text).matchAll(READING)) {
    const reading = readReading(match);
    if (!reading) continue;
    const label = reading.label.replace(/( to | through | and |-)\D.*$/i, "");
    if (!found.includes(label)) found.push(label);
  }
  return found;
}

const SPOKEN_ORDER = { 1: "First", 2: "Second", 3: "Third" };

const PLAIN_BOOKS = [...new Set(BOOKS.map((name) => name.replace(/^\d /, "")))].join("|");
const SPOKEN_VERSE = new RegExp(`\\b(${PLAIN_BOOKS}) (\\d+):(\\d+)(?:-(\\d+))?`, "g");
const SPOKEN_BOOK = new RegExp(`\\b([123]) (${PLAIN_BOOKS})(?=,? (?:chapter )?\\d)`, "g");

export function speakable(text) {
  return text
    .replace(SPOKEN_VERSE, (_, book, chapter, verse, last) => `${book} ${book === "Psalm" ? "" : "chapter "}${chapter}, ${last ? `verses ${verse} to ${last}` : `verse ${verse}`}`)
    .replace(SPOKEN_BOOK, (_, order, book) => `${SPOKEN_ORDER[order]} ${book}`);
}

const LONG_PIECE = 170;

export function speakingPieces(text) {
  if (text.length <= LONG_PIECE) return [text];
  const middle = text.length / 2;
  const breaks = [...text.matchAll(/[,;:] | (?=(?:and|but|because|which|who|that|so) )/g)]
    .map((match) => match.index + (match[0].trim() ? 1 : 0))
    .filter((index) => index > 40 && index < text.length - 40)
    .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
  const cut = breaks[0];
  if (!cut) return [text];
  return [...speakingPieces(text.slice(0, cut).trim()), ...speakingPieces(text.slice(cut).trim())];
}

const NAMES = [
  "God", "Jesus", "Christ", "Lord", "Holy Spirit", "Holy Ghost", "Bible", "Scripture", "Messiah", "Saviour", "Christian", "Christians",
  "Israel", "Jerusalem", "Bethlehem", "Nazareth", "Galilee", "Egypt", "Judea", "Moses", "Abraham", "Isaac", "Jacob", "David", "Solomon",
  "Peter", "Paul", "Mary", "Joseph", "Elijah", "Noah", "Adam", "Christmas", "Easter", "Pentecost", "Advent", "Good Friday",
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
  "January", "February", "April", "June", "July", "August", "September", "October", "November", "December",
  "Genesis", "Exodus", "Leviticus", "Deuteronomy", "Joshua", "Ruth", "Nehemiah", "Esther", "Isaiah", "Jeremiah", "Ezekiel", "Daniel",
  "Jonah", "Malachi", "Matthew", "Luke", "John", "Corinthians", "Galatians", "Ephesians", "Philippians", "Colossians", "Thessalonians",
  "Timothy", "Titus", "Hebrews", "James",
  "Australia", "Australian", "Australians", "Aussie", "Aussies", "Sydney", "Melbourne", "Brisbane", "Adelaide", "Hobart", "Canberra", "Queensland", "Tasmania", "New South Wales", "New Zealand",
  "Anzac Day", "Anzac", "Uniting Church", "Anglican", "Catholic", "Baptist", "Salvation Army", "Aboriginal", "Torres Strait"
];
const nameByLower = new Map(NAMES.map((name) => [name.toLowerCase(), name]));
const NAME_PATTERN = new RegExp(`\\b(${NAMES.map((name) => name.toLowerCase()).sort((a, b) => b.length - a.length).join("|")})\\b`, "g");

function capitals(text) {
  return text
    .replace(NAME_PATTERN, (word) => nameByLower.get(word))
    .replace(/\bi(?=$|[\s,.!?;]|'(?:m|ve|ll|d)\b)/g, "I");
}

function upperFirst(text) {
  return text.replace(/^(["'(]*)([a-z])/, (_, lead, letter) => lead + letter.toUpperCase());
}

function wordCount(text) {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

const HELPERS = "is|are|was|were|do|does|did|can|could|will|would|shall|should|have|has|had|am|must";
const PEOPLE = "you|we|i|he|she|it|they|this|that|there|anyone|anybody|someone|the|your|our|my|god|jesus";
const QUESTION = new RegExp(
  `^(?:(?:and|but|so|now|then) )?(?:(?:who|what|when|where|why|how)(?:'s|'re)? (?:${HELPERS})\\b|(?:who|what|where|why|how)'s\\b|how (?:many|much|often|long|far)\\b|(?:which|whose|what) \\w+ (?:${HELPERS})\\b|(?:${HELPERS})(?:n't)? (?:${PEOPLE})\\b)`,
  "i"
);

function splitRunOn(text) {
  const words = text.split(" ");
  if (words.length <= 22) return [text];
  const pieces = [];
  let start = 0;
  for (let index = 8; index <= words.length - 7; index += 1) {
    if (index - start < 8) continue;
    const here = words[index].toLowerCase();
    const next = (words[index + 1] || "").toLowerCase();
    const opens = (here === "and" && /^(then|so|now|i|we|he|she|they|you|god|jesus|the)$/.test(next)) ||
      (here === "so" && /^(i|we|he|she|they|you|let|when|if|the)$/.test(next)) ||
      (here === "now" && /^(i|we|he|she|they|you|let|when|if|the)$/.test(next)) ||
      here === "but";
    if (!opens) continue;
    pieces.push(words.slice(start, index).join(" "));
    start = index;
  }
  pieces.push(words.slice(start).join(" "));
  return pieces;
}

function commas(text) {
  return text
    .replace(/^(well|yes|no|however|therefore|finally|friends|amen|brothers and sisters|good morning|good evening) (?!of\b|and\b|everyone\b|everybody\b|to\b|one\b)/i, "$1, ")
    .replace(/(\S+ \S+ \S+[^,;:.!?\s]) (but|which|although|because of this) /gi, "$1, $2 ");
}

export function punctuate(raw) {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) return "";
  return splitRunOn(text)
    .map((piece) => {
      const body = commas(piece);
      const mark = /[.!?]["')]?$/.test(body) ? "" : QUESTION.test(piece) ? "?" : ".";
      return upperFirst(capitals(body.replace(/[,;:]$/, "")) + mark);
    })
    .join(" ");
}

function dropLoops(text) {
  return text.replace(/\b((?:\S+ ){0,5}\S+?[,.!?]?)(?: \1){3,}(?=\s|$)/gi, "$1");
}

export function tidy(raw) {
  let text = dropLoops(raw.replace(/\s+/g, " ").trim());
  if (!/[\p{L}\p{N}]/u.test(text)) return "";
  text = australian(writeReadings(text));
  const inside = (text.match(/[.!?,](?=\s|$)/g) || []).length;
  if (inside === 0 || (inside === 1 && wordCount(text) > 30)) return punctuate(text.replace(/[.](?=\s|$)/g, ""));
  text = upperFirst(capitals(text));
  if (!/[.!?]["')]?$/.test(text)) text = text.replace(/[,;:]$/, "") + (QUESTION.test(text) && inside === 0 ? "?" : ".");
  return text;
}

export function tidyLive(raw) {
  const text = australian(writeReadings(raw.replace(/\s+/g, " ").trim()));
  return upperFirst(capitals(text));
}

const SHORTENED = /\b(?:mr|mrs|ms|dr|st|rev|fr|sr|jr|prof|no|vs)\.$/i;

export function splitSentences(text) {
  const pieces = text.split(/(?<=[.!?]["')]?)\s+(?=["'(]?[\p{Lu}\d])/u);
  const sentences = [];
  for (const piece of pieces) {
    const last = sentences[sentences.length - 1];
    if (last && SHORTENED.test(last)) sentences[sentences.length - 1] = `${last} ${piece}`;
    else if (piece.trim()) sentences.push(piece.trim());
  }
  return sentences;
}

const DANGLING = /\b(?:the|a|an|of|to|and|in|is|for|with|his|my|our|your|their|was|are|were|but|or|from|by|at|into|very|if|when|because|which)[.,]?$/i;
const SURELY_DANGLING = /\b(?:the|a|an|and|my|our|your|their|because)[.,]?$/i;
const CARRIES = /^(?:that|who|whom|whose|which|to|of|than|because|or|until)\b/i;
const PAUSED = /^(?:because|which|who|whose|or|until)\b/i;
const LINKS = /^(?:and|but|so)\b/i;
const KEEP_CAPITAL = /^(?:I\b|I'|God|Jesus|Christ|Lord|Holy|Bible)/;

export function joinSentences(before, after, gap, sure = false) {
  if (gap > 1800 || /[!?]["')]?$/.test(before)) return null;
  if (wordCount(before) + wordCount(after) > 42) return null;
  const dangling = (sure ? SURELY_DANGLING : DANGLING).test(before);
  const carries = !sure && CARRIES.test(after);
  const links = !sure && LINKS.test(after) && wordCount(before) < 6;
  const open = !/[.!?]["')]?$/.test(before);
  if (!dangling && !carries && !links && !open) return null;
  const head = before.replace(/[.,]+$/, "");
  const first = after.split(" ")[0].replace(/[^\p{L}']/gu, "");
  const proper = KEEP_CAPITAL.test(after) || nameByLower.has(first.toLowerCase());
  const tail = proper ? after : after.replace(/^\p{Lu}/u, (letter) => letter.toLowerCase());
  const comma = !dangling && (PAUSED.test(after) || links);
  return `${head}${comma ? "," : ""} ${tail}`;
}

export { wordCount };
