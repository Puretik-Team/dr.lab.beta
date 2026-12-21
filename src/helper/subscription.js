// What the app does with the server's answer about the subscription. This PC's clock is never used: the server
// decides when a subscription has ended. No React or Electron imports: tested with node --test.
//
// `subscription` is what POST /app/user sends: { access, reason, expiredAt, endsAt, serverTime }.

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long to wait before asking again after a check that failed. */
export const RETRY_MS = 5 * MINUTE;

/** Locked only when the server's last answer said so. */
export const isWorkLocked = (subscription) => subscription?.access === "blocked";

/** Text key for the title over locked work. */
export const lockTitle = (subscription) => (subscription?.reason === "NONE" ? "SG_NeedTitle" : "SG_Title");

/** Milliseconds the subscription had left when the server answered, or null when it has no end date. */
function timeLeft(subscription) {
  const left = Date.parse(subscription?.endsAt) - Date.parse(subscription?.serverTime);
  return Number.isNaN(left) ? null : left;
}

/** When to ask the server again: just after the end date, at least once an hour, at most once a minute. */
export function nextCheckDelay(subscription) {
  if (!subscription) return RETRY_MS;
  const left = timeLeft(subscription);
  return left === null ? HOUR : Math.min(HOUR, Math.max(MINUTE, left + 1000));
}

/** Whole days left for the "expires soon" banner, or null. */
export function daysLeft(subscription) {
  const left = timeLeft(subscription);
  return left === null ? null : Math.floor(left / DAY);
}

/** The server leaves `subscription` out when it could not work it out: keep the same account's last answer. */
export function keepLastAnswer(userData, saved) {
  const sameAccount = saved?.id === userData.id && saved?.currentUser?.id === userData.currentUser?.id;
  if (userData.subscription || !sameAccount || !saved.subscription) return userData;
  return { ...userData, subscription: saved.subscription };
}
