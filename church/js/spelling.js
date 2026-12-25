const OUR = "arm|behavi|cand|clam|col|demean|discol|endeav|fav|ferv|flav|harb|hon|hum|lab|neighb|od|parl|ranc|rum|sav|savi|splend|succ|tum|val|vap|vig";
const OUR_ENDINGS = "s|ed|ing|able|ably|ite|ites|hood|hoods|ly|er|ers|less|ful|'s";

const WORDS = {
  center: "centre", centers: "centres", centered: "centred", centering: "centring", theater: "theatre", theaters: "theatres",
  meters: "metres", kilometer: "kilometre", kilometers: "kilometres", centimeter: "centimetre", centimeters: "centimetres", liter: "litre", liters: "litres", fiber: "fibre", fibers: "fibres",
  analyze: "analyse", analyzed: "analysed", analyzing: "analysing", paralyze: "paralyse", paralyzed: "paralysed",
  traveled: "travelled", traveling: "travelling", traveler: "traveller", travelers: "travellers",
  counselor: "counsellor", counselors: "counsellors", counseling: "counselling", counseled: "counselled",
  canceled: "cancelled", canceling: "cancelling", labeled: "labelled", modeled: "modelled", modeling: "modelling", marvelous: "marvellous", marveled: "marvelled", quarreling: "quarrelling", quarreled: "quarrelled",
  worshiped: "worshipped", worshiping: "worshipping", worshiper: "worshipper", worshipers: "worshippers",
  fulfill: "fulfil", fulfills: "fulfils", fulfillment: "fulfilment", enroll: "enrol", enrollment: "enrolment", skillful: "skilful", willful: "wilful",
  gray: "grey", mom: "mum", moms: "mums", "mom's": "mum's", mommy: "mummy", defense: "defence", offense: "offence", offenses: "offences", pretense: "pretence",
  catalog: "catalogue", dialog: "dialogue", plow: "plough", plowed: "ploughed", plowing: "ploughing", plowshares: "ploughshares",
  jewelry: "jewellery", pajamas: "pyjamas", aluminum: "aluminium", draftsman: "draughtsman", airplane: "aeroplane", airplanes: "aeroplanes"
};

const KEEP = /^(?:re|cap|down|over|up|out|super)siz|^beliz/i;
const matchCase = (from, to) => (from[0] === from[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to);

const our = new RegExp(`\\b(${OUR})or(${OUR_ENDINGS})?\\b`, "gi");
const words = new RegExp(`\\b(?:${Object.keys(WORDS).sort((a, b) => b.length - a.length).join("|")})\\b`, "gi");

export function australian(text) {
  return text
    .replace(our, (_, stem, ending = "") => `${stem}our${ending}`)
    .replace(/\b(\w{3,})iz(e|es|ed|ing|er|ers|ation|ations)\b/gi, (word, stem, ending) => (KEEP.test(word) ? word : `${stem}is${ending}`))
    .replace(words, (word) => matchCase(word, WORDS[word.toLowerCase()]));
}
