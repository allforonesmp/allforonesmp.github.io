const SETTINGS_KEY = "church-captions.settings";
const DATABASE = "church-captions";

export const DEFAULT_LOOK = {
  size: 42,
  face: "clear",
  bold: false,
  spacing: "normal",
  theme: "hymnal",
  fade: true,
  position: "middle"
};

const DEFAULTS = {
  look: DEFAULT_LOOK,
  engine: "auto",
  key: "",
  speed: {},
  voice: "",
  voiceSpeed: 0,
  voiceTrying: false,
  setupDone: false
};

function readSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
    return { ...DEFAULTS, ...saved, look: { ...DEFAULT_LOOK, ...saved.look }, speed: { ...saved.speed } };
  } catch {
    return { ...DEFAULTS, look: { ...DEFAULT_LOOK }, speed: {} };
  }
}

export const settings = readSettings();

export function saveSettings(change) {
  Object.assign(settings, change);
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    return false;
  }
  return true;
}

export function saveLook(change) {
  return saveSettings({ look: { ...settings.look, ...change } });
}

let opening;
export const storage = { works: true };

function open() {
  opening ||= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("services", { keyPath: "id" });
      request.result.createObjectStore("lines", { keyPath: "id" }).createIndex("service", "service");
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        opening = null;
      };
      database.onclose = () => {
        opening = null;
      };
      resolve(database);
    };
    request.onerror = () => reject(request.error);
  });
  return opening;
}

const memory = { services: new Map(), lines: new Map() };

async function run(stores, mode, work) {
  if (!storage.works) return undefined;
  const database = await open();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(stores, mode);
    const result = work(transaction);
    transaction.oncomplete = () => resolve(result?.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function checkStorage() {
  try {
    await open();
    navigator.storage?.persist?.().catch(() => {});
  } catch {
    storage.works = false;
  }
  return storage.works;
}

export async function saveService(service) {
  memory.services.set(service.id, service);
  await run(["services"], "readwrite", (transaction) => transaction.objectStore("services").put(service));
}

export async function saveLine(line) {
  memory.lines.set(line.id, line);
  await run(["lines"], "readwrite", (transaction) => transaction.objectStore("lines").put(line));
}

export async function listServices() {
  const found = storage.works
    ? await run(["services"], "readonly", (transaction) => transaction.objectStore("services").getAll())
    : [...memory.services.values()];
  return found.sort((a, b) => b.startedAt - a.startedAt);
}

export async function loadService(id) {
  if (!storage.works) {
    return {
      service: memory.services.get(id),
      lines: [...memory.lines.values()].filter((line) => line.service === id).sort((a, b) => a.order - b.order)
    };
  }
  const service = await run(["services"], "readonly", (transaction) => transaction.objectStore("services").get(id));
  const lines = await run(["lines"], "readonly", (transaction) => transaction.objectStore("lines").index("service").getAll(id));
  return { service, lines: lines.sort((a, b) => a.order - b.order) };
}

export async function deleteService(id) {
  const kept = await loadService(id);
  memory.services.delete(id);
  kept.lines.forEach((line) => memory.lines.delete(line.id));
  await run(["services", "lines"], "readwrite", (transaction) => {
    transaction.objectStore("services").delete(id);
    kept.lines.forEach((line) => transaction.objectStore("lines").delete(line.id));
  });
  return kept;
}

export async function restoreService({ service, lines }) {
  memory.services.set(service.id, service);
  lines.forEach((line) => memory.lines.set(line.id, line));
  await run(["services", "lines"], "readwrite", (transaction) => {
    transaction.objectStore("services").put(service);
    lines.forEach((line) => transaction.objectStore("lines").put(line));
  });
}

export async function closeUnfinished() {
  for (const service of await listServices()) {
    if (service.endedAt) continue;
    const { lines } = await loadService(service.id);
    if (!lines.length) {
      await deleteService(service.id);
      continue;
    }
    const last = lines[lines.length - 1];
    await saveService({
      ...service,
      endedAt: service.startedAt + last.at + 1000,
      lines: lines.length,
      marks: lines.filter((line) => line.marked).length
    });
  }
}
