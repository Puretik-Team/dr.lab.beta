const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { createForcedUpdate, isOlder } = require("./forcedUpdate");

const tick = () => new Promise((done) => setImmediate(done));

/** `feed`: published version, or null when the feed can't be reached. `min`: the API's answer, or an Error. */
function setup({ version = "1.2.5", min, feed, file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "fu-")), "f.json") }) {
  const world = { min, feed, downloads: 0, time: 0, file };
  const updater = new EventEmitter();
  updater.checkForUpdates = async () => {
    if (!world.feed) { updater.emit("error", new Error("offline")); throw new Error("offline"); }
    updater.emit(isOlder(version, world.feed) ? "update-available" : "update-not-available", {});
  };
  updater.downloadUpdate = async () => { world.downloads++; };
  const forced = createForcedUpdate({
    version, file, updater, now: () => world.time, onChange: () => {},
    log: { info() {}, warn() {}, error() {} },
    fetchMinVersion: async () => { if (world.min instanceof Error) throw world.min; return world.min; },
  });
  return { world, updater, forced };
}

test("compares versions by number", () => {
  assert.ok(isOlder("1.2.5", "1.3.0"));
  assert.ok(isOlder("1.9.0", "1.10.0"));
  assert.ok(!isOlder("1.3.0", "1.3.0"));
  assert.ok(!isOlder("2.0.0", "1.9.9"));
  for (const bad of [null, undefined, "", "latest", "1.3"]) assert.ok(!isOlder("1.2.5", bad));
});

test("too old: locks, downloads, then is ready to restart", async () => {
  const { world, updater, forced } = setup({ min: "1.3.0", feed: "1.3.0" });
  await forced.check();
  assert.deepStrictEqual(forced.getState(), { required: true, phase: "downloading", percent: 0, canPostpone: false });
  assert.strictEqual(world.downloads, 1);
  updater.emit("download-progress", { percent: 41.7 });
  assert.strictEqual(forced.getState().percent, 41);
  await forced.check();
  assert.strictEqual(world.downloads, 1, "a check does not restart the download");
  updater.emit("update-downloaded");
  assert.strictEqual(forced.getState().phase, "ready");
});

test("nobody is forced at or above the minimum, or without one", async () => {
  for (const min of ["1.2.5", "1.0.0", null]) {
    const { world, forced } = setup({ min, feed: "1.4.0" });
    await forced.check();
    assert.strictEqual(forced.getState().required, false);
    assert.strictEqual(forced.isWanted(), false);
    assert.strictEqual(world.downloads, 0, "optional updates still ask first");
  }
});

test("a minimum above the published version locks nobody", async () => {
  const { forced } = setup({ min: "9.0.0", feed: "1.2.5" });
  await forced.check();
  assert.strictEqual(forced.getState().required, false);
});

test("without internet: no new lock, but an old one stays, also after a restart", async () => {
  const down = new Error("offline");
  const fresh = setup({ min: down, feed: null });
  await fresh.forced.check();
  assert.strictEqual(fresh.forced.getState().required, false);

  const { forced, world } = setup({ min: "1.3.0", feed: "1.3.0" });
  await forced.check();
  const again = setup({ min: down, feed: null, file: world.file });
  assert.strictEqual(again.forced.getState().required, true);
  await again.forced.check();
  assert.strictEqual(again.forced.getState().required, true);
  assert.strictEqual(again.forced.getState().phase, "error");

  const updated = setup({ version: "1.3.0", min: down, feed: null, file: world.file });
  assert.strictEqual(updated.forced.getState().required, false, "the new version opens");
});

test("lowering the minimum unlocks", async () => {
  const { forced, world } = setup({ min: "1.3.0", feed: "1.3.0" });
  await forced.check();
  world.min = null;
  await forced.check();
  assert.strictEqual(forced.getState().required, false);
  assert.strictEqual(setup({ min: new Error("x"), feed: null, file: world.file }).forced.getState().required, false);
});

test("found while the app is in use: the person may finish first", async () => {
  const { forced, world } = setup({ min: null, feed: "1.3.0" });
  await forced.check();
  world.time = 10 * 60 * 1000;
  world.min = "1.3.0";
  await forced.check();
  await tick();
  assert.strictEqual(forced.getState().canPostpone, true);
});
