// Forced update: the API names the oldest version still allowed, and an older app can only update.
// No Electron imports: index.js passes in the updater and the rest, so this is tested with node --test.
const fs = require("fs");

const MINUTE = 60 * 1000;
const CHECK_MS = 15 * MINUTE;
// Found later than this after the start, someone may be typing results: they may finish first.
const STARTUP_MS = MINUTE;

/** Is version `a` older than `b`? Only plain versions like 1.3.0; anything else is never "older". */
function isOlder(a, b) {
  const parse = (v) => (/^\d+\.\d+\.\d+$/.test(v || "") ? v.split(".").map(Number) : null);
  const [x, y] = [parse(a), parse(b)];
  if (!x || !y) return false;
  const i = x.findIndex((n, at) => n !== y[at]);
  return i > -1 && x[i] < y[i];
}

/**
 * Locks only once an update is really there to install, then keeps the lock in `file` so it also holds offline.
 * State: { required, phase: "checking" | "downloading" | "ready" | "error", percent, canPostpone }.
 * `fetchMinVersion` resolves to a version or null (nobody is forced) and rejects when the API can't be reached.
 */
function createForcedUpdate({ version, file, updater, fetchMinVersion, onChange, log, now = Date.now }) {
  const startedAt = now();
  let minVersion = null;
  try {
    minVersion = JSON.parse(fs.readFileSync(file, "utf8")).minVersion;
  } catch {
    // never locked before
  }
  let wanted = isOlder(version, minVersion); // older than the minimum, whether or not an update was found yet
  let state = { required: wanted, phase: "checking", percent: 0, canPostpone: false };
  const set = (change) => {
    state = { ...state, ...change };
    onChange(state);
  };
  const setRequired = (required) => {
    if (required === state.required) return;
    log.info(`[FORCED UPDATE] ${required ? "locked" : "unlocked"}: this ${version}, minimum ${minVersion}`);
    set({ required, canPostpone: required && now() - startedAt > STARTUP_MS });
    try {
      fs.writeFileSync(file, JSON.stringify({ minVersion: required ? minVersion : null }));
    } catch (error) {
      log.error("[FORCED UPDATE] could not save the lock:", error.message);
    }
  };
  // Failures also arrive as the updater's "error" event.
  const askUpdater = () => Promise.resolve(updater.checkForUpdates()).catch(() => {});

  async function check() {
    try {
      minVersion = await fetchMinVersion();
      wanted = isOlder(version, minVersion);
    } catch (error) {
      log.warn("[FORCED UPDATE] could not ask the API, keeping the last answer:", error.message);
    }
    if (!wanted) return setRequired(false);
    if (state.required && ["downloading", "ready"].includes(state.phase)) return;
    set({ phase: "checking", percent: 0 });
    await askUpdater();
  }

  updater.on("update-available", () => {
    if (!wanted) return;
    set({ phase: "downloading", percent: 0 });
    setRequired(true);
    Promise.resolve(updater.downloadUpdate()).catch(() => {});
  });
  updater.on("download-progress", ({ percent }) => set({ percent: Math.floor(percent) }));
  updater.on("update-downloaded", () => set({ phase: "ready" }));
  updater.on("error", () => set({ phase: "error" }));
  updater.on("update-not-available", () => {
    if (!wanted) return;
    log.error(`[FORCED UPDATE] minimum is ${minVersion}, but nothing newer than ${version} is published`);
    setRequired(false);
  });

  return {
    check,
    getState: () => state,
    isWanted: () => wanted,
    async start() {
      setInterval(check, CHECK_MS);
      await check();
      if (!wanted) await askUpdater(); // the usual optional update
    },
  };
}

module.exports = { createForcedUpdate, isOlder };
