import test from "node:test";
import assert from "node:assert";
import { RETRY_MS, isWorkLocked, lockTitle, nextCheckDelay, daysLeft, keepLastAnswer } from "./subscription.js";
import { useSubscriptionGate, reportRefusal } from "../components/SubscriptionGate/store.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const SERVER = Date.parse("2026-12-16T12:00:00Z");
const iso = (ms) => new Date(SERVER + ms).toISOString();
/** A running subscription with `left` ms to go when the server answered (null: no end date). */
const full = (left) => ({ access: "full", endsAt: left === null ? null : iso(left), serverTime: iso(0) });

test("only the server's answer locks work", () => {
  assert.strictEqual(isWorkLocked({ access: "blocked", reason: "EXPIRED" }), true);
  assert.strictEqual(isWorkLocked({ access: "blocked", reason: "NONE" }), true);
  assert.strictEqual(isWorkLocked(full(DAY)), false);
  assert.strictEqual(isWorkLocked({ access: "free" }), false);
  assert.strictEqual(isWorkLocked(null), false);
});

test("an account that never subscribed is not told its subscription ended", () => {
  assert.strictEqual(lockTitle({ access: "blocked", reason: "NONE" }), "SG_NeedTitle");
  assert.strictEqual(lockTitle({ access: "blocked", reason: "EXPIRED" }), "SG_Title");
});

test("the PC clock changes nothing", (t) => {
  for (const now of [SERVER - 400 * DAY, SERVER + 400 * DAY]) {
    t.mock.timers.enable({ apis: ["Date"], now });
    assert.strictEqual(isWorkLocked(full(2 * DAY)), false);
    assert.strictEqual(isWorkLocked({ access: "blocked" }), true);
    assert.strictEqual(daysLeft(full(2 * DAY)), 2);
    assert.strictEqual(nextCheckDelay(full(10 * 60 * 1000)), 10 * 60 * 1000 + 1000);
    t.mock.timers.reset();
  }
});

test("asks again when the subscription ends, and at least hourly", () => {
  assert.strictEqual(nextCheckDelay(full(30 * DAY)), HOUR);
  assert.strictEqual(nextCheckDelay(full(60 * 1000)), 61 * 1000);
  assert.strictEqual(nextCheckDelay(full(0)), 60 * 1000);
  assert.strictEqual(nextCheckDelay(full(-DAY)), 60 * 1000);
  assert.strictEqual(nextCheckDelay(full(null)), HOUR);
  assert.strictEqual(nextCheckDelay(null), RETRY_MS);
});

test("days for the expires-soon banner", () => {
  assert.strictEqual(daysLeft(full(3 * DAY + HOUR)), 3);
  assert.strictEqual(daysLeft(full(HOUR)), 0);
  assert.strictEqual(daysLeft(full(null)), null);
  assert.strictEqual(daysLeft(null), null);
});

test("an answer without the subscription keeps the last one, for the same account only", () => {
  const blocked = { access: "blocked" };
  const saved = { id: 1, currentUser: { id: 7 }, subscription: blocked };
  const answer = { id: 1, currentUser: { id: 7 } };
  assert.strictEqual(keepLastAnswer(answer, saved).subscription, blocked);
  assert.strictEqual(keepLastAnswer({ ...answer, subscription: full(DAY) }, saved).subscription.access, "full");
  assert.strictEqual(keepLastAnswer({ ...answer, id: 2 }, saved).subscription, undefined);
  assert.strictEqual(keepLastAnswer({ ...answer, currentUser: { id: 8 } }, saved).subscription, undefined);
  assert.strictEqual(keepLastAnswer(answer, null).subscription, undefined);
});

test("the window reopens only when the lock changes", () => {
  const gate = () => useSubscriptionGate.getState();
  gate().setLocked(true);
  gate().close();
  gate().setLocked(true);
  assert.strictEqual(gate().dismissed, true);
  gate().show();
  assert.strictEqual(gate().dismissed, false);
  gate().close();
  gate().setLocked(false);
  gate().setLocked(true);
  assert.strictEqual(gate().dismissed, false);
});

test("only an ended subscription counts as a refusal", () => {
  const count = () => useSubscriptionGate.getState().refusals;
  const before = count();
  reportRefusal(402, '{"code":"SUBSCRIPTION_EXPIRED"}');
  reportRefusal(402, { code: "SUBSCRIPTION_EXPIRED" });
  reportRefusal(402, { code: "PLAN_REQUIRED" });
  reportRefusal(403, { code: "SUBSCRIPTION_EXPIRED" });
  reportRefusal(402, "<html>not json</html>");
  assert.strictEqual(count() - before, 2);
});
