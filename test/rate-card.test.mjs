// The once-only rating card (src/shared/rate-card.ts) and the feedback links it opens
// (src/shared/feedback-links.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

async function load(entry) {
  const { outputFiles } = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    write: false,
    platform: 'neutral',
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
}

const rc = await load('src/shared/rate-card.ts');
const links = await load('src/shared/feedback-links.ts');
const {
  DAY_MS,
  RATE_CARD_BLOCKED_THRESHOLD: T,
  RATE_CARD_PAGE_THRESHOLD,
  addWins,
  applyRateCardAction,
  isRateCardEligible,
  normalizeRateCard,
  reachWins,
  recordForInstall,
  winsSettled,
} = rc;

const NOW = Date.parse('2026-11-28T12:00:00.000Z');
const rec = (over = {}) => ({ installedAt: NOW - 8 * DAY_MS, wins: T, state: 'pending', dismissals: 0, ...over });

test('thresholds are the specified ones', () => {
  assert.equal(T, 1000);
  assert.ok(RATE_CARD_PAGE_THRESHOLD > 0);
});

test('a fresh install starts the clock now; an update with no record is a week old', () => {
  assert.deepEqual(recordForInstall(undefined, 'install', NOW), {
    installedAt: NOW,
    wins: 0,
    state: 'pending',
    dismissals: 0,
  });
  const up = recordForInstall(undefined, 'update', NOW);
  assert.equal(up.installedAt, NOW - 7 * DAY_MS);
  assert.equal(up.wins, 0, 'old users still earn fresh wins');
  // Old enough by time at once, not by wins.
  assert.equal(isRateCardEligible(up, NOW, T), false);
  assert.equal(isRateCardEligible(addWins(up, T, NOW), NOW, T), true);
});

test('an existing record is never reset', () => {
  for (const reason of ['install', 'update', 'chrome_update']) {
    assert.equal(recordForInstall(rec({ state: 'never' }), reason, NOW), null);
  }
  // Junk in storage is not a record.
  assert.ok(recordForInstall({ wins: 3 }, 'update', NOW));
});

test('the 7-day rule', () => {
  assert.equal(isRateCardEligible(rec({ installedAt: NOW - 7 * DAY_MS + 1 }), NOW, T), false);
  assert.equal(isRateCardEligible(rec({ installedAt: NOW - 7 * DAY_MS }), NOW, T), true);
});

test('wins must reach the threshold', () => {
  assert.equal(isRateCardEligible(rec({ wins: T - 1 }), NOW, T), false);
  assert.equal(isRateCardEligible(rec({ wins: T }), NOW, T), true);
  assert.equal(isRateCardEligible(null, NOW, T), false);
});

test('addWins adds, creates a record when missing, and ignores nonsense', () => {
  assert.equal(addWins(rec({ wins: 5 }), 7, NOW).wins, 12);
  const created = addWins(undefined, 3, NOW);
  assert.equal(created.installedAt, NOW);
  assert.equal(created.wins, 3);
  assert.equal(addWins(rec({ wins: 5 }), -4, NOW).wins, 5);
  assert.equal(addWins(rec({ wins: 5 }), NaN, NOW).wins, 5);
});

test('reachWins: a milestone fills the count and leaves every other rule in place', () => {
  // Short of wins: filled to the threshold, nothing else changes.
  const short = rec({ wins: 12 });
  assert.deepEqual(reachWins(short, T, NOW), { ...short, wins: T });
  assert.equal(isRateCardEligible(reachWins(short, T, NOW), NOW, T), true);
  // More than enough already: untouched.
  assert.equal(reachWins(rec({ wins: T + 5 }), T, NOW).wins, T + 5);
  // Still the first week: the wins are in, the card still waits.
  const young = reachWins(rec({ wins: 0, installedAt: NOW - DAY_MS }), T, NOW);
  assert.equal(young.wins, T);
  assert.equal(isRateCardEligible(young, NOW, T), false);
  assert.equal(isRateCardEligible(young, NOW + 6 * DAY_MS, T), true);
  // "Not now" still runs its 30 days, and "never" stays never.
  const later = reachWins(rec({ wins: 0, state: 'later', laterUntil: NOW + 10 * DAY_MS, dismissals: 1 }), T, NOW);
  assert.equal(isRateCardEligible(later, NOW, T), false);
  assert.equal(isRateCardEligible(later, NOW + 10 * DAY_MS, T), true);
  assert.equal(isRateCardEligible(reachWins(rec({ wins: 0, state: 'never', dismissals: 2 }), T, NOW), NOW, T), false);
  assert.equal(isRateCardEligible(reachWins(rec({ wins: 0, state: 'done' }), T, NOW), NOW, T), false);
  // No record yet: the clock starts now.
  const created = reachWins(undefined, T, NOW);
  assert.equal(created.installedAt, NOW);
  assert.equal(created.wins, T);
});

test('winsSettled stops counting once answered or once the wins are in', () => {
  assert.equal(winsSettled(undefined, T), false);
  assert.equal(winsSettled(rec({ wins: T - 1 }), T), false);
  assert.equal(winsSettled(rec({ wins: T }), T), true);
  assert.equal(winsSettled(rec({ wins: 0, state: 'done' }), T), true);
  assert.equal(winsSettled(rec({ wins: 0, state: 'never' }), T), true);
  assert.equal(winsSettled(rec({ wins: 0, state: 'later' }), T), false);
});

test('rate and feedback finish the card', () => {
  for (const action of ['rate', 'feedback']) {
    const next = applyRateCardAction(rec({ state: 'later', laterUntil: NOW }), action, NOW);
    assert.equal(next.state, 'done');
    assert.equal('laterUntil' in next, false);
    assert.equal(isRateCardEligible(next, NOW + 365 * DAY_MS, T), false);
  }
});

test('not now: later for 30 days, then never', () => {
  const first = applyRateCardAction(rec(), 'dismiss', NOW);
  assert.equal(first.state, 'later');
  assert.equal(first.dismissals, 1);
  assert.equal(first.laterUntil, NOW + 30 * DAY_MS);
  assert.equal(isRateCardEligible(first, NOW + 30 * DAY_MS - 1, T), false);
  assert.equal(isRateCardEligible(first, NOW + 30 * DAY_MS, T), true);

  const second = applyRateCardAction(first, 'dismiss', NOW + 31 * DAY_MS);
  assert.equal(second.state, 'never');
  assert.equal(second.dismissals, 2);
  assert.equal(isRateCardEligible(second, NOW + 999 * DAY_MS, T), false);
});

test('normalize keeps a good record and repairs a bad state', () => {
  assert.deepEqual(normalizeRateCard(rec()), rec());
  assert.equal(normalizeRateCard({ ...rec(), state: 'weird' }).state, 'pending');
  assert.equal(normalizeRateCard('x'), null);
  assert.deepEqual(normalizeRateCard({ ...rec(), winDays: ['2026-11-01', 4] }).winDays, ['2026-11-01']);
});

test('feedback links follow the shared contract', () => {
  const base = 'https://ext-feedback.andreas-nelvik-engebretsen.workers.dev';
  assert.equal(links.uninstallUrl('2.5.0', 'zh-TW'), `${base}/bye?ext=stampstack&v=2.5.0&lang=zh`);
  assert.equal(links.feedbackUrl('2.5.0', 'en-GB'), `${base}/feedback?ext=stampstack&v=2.5.0&lang=en`);
  assert.equal(links.feedbackUrl('2.5.0', ''), `${base}/feedback?ext=stampstack&v=2.5.0&lang=en`);
  assert.equal(
    links.storeReviewUrl('abcdefghijklmnopabcdefghijklmnop'),
    'https://chromewebstore.google.com/detail/abcdefghijklmnopabcdefghijklmnop/reviews',
  );
});

function batcherHarness(opts = {}) {
  const writes = [];
  const timers = new Map();
  let id = 0;
  let clock = NOW;
  const b = new rc.WinBatcher({
    write: async (n) => {
      writes.push(n);
    },
    now: () => clock,
    setTimer: (fn, ms) => {
      timers.set(++id, { fn, ms });
      return id;
    },
    clearTimer: (h) => timers.delete(h),
    ...opts,
  });
  return {
    b,
    writes,
    timers,
    advance: (ms) => (clock += ms),
    fire: () => {
      const [[k, t]] = timers;
      timers.delete(k);
      t.fn();
    },
  };
}

test('win batcher: one timer per window, nothing written on the hot path below the batch', () => {
  const h = batcherHarness({ batch: 5, flushMs: 30_000 });
  for (let i = 0; i < 4; i++) h.b.note();
  assert.deepEqual(h.writes, []);
  assert.equal(h.timers.size, 1);
  assert.equal([...h.timers.values()][0].ms, 0);
  h.fire();
  assert.deepEqual(h.writes, [4]);
  h.b.note();
  assert.equal([...h.timers.values()][0].ms, 30_000, 'next write waits out the window');
});

test('win batcher: crossing the batch size writes at once (a killed worker loses < batch)', () => {
  const h = batcherHarness({ batch: 5 });
  for (let i = 0; i < 5; i++) h.b.note();
  assert.deepEqual(h.writes, [5]);
  assert.equal(h.timers.size, 0, 'pending timer cleared');
  assert.equal(h.b.pendingWins, 0);
  for (let i = 0; i < 12; i++) h.b.note();
  assert.deepEqual(h.writes, [5, 5, 5]);
  assert.equal(h.b.pendingWins, 2);
});

test('win batcher: flush() writes pending now and is a no-op when empty; stop() drops', async () => {
  const h = batcherHarness();
  await h.b.flush();
  assert.deepEqual(h.writes, []);
  h.b.note();
  h.b.note();
  await h.b.flush();
  assert.deepEqual(h.writes, [2]);
  assert.equal(h.timers.size, 0);
  h.b.note();
  h.b.stop();
  assert.equal(h.b.pendingWins, 0);
  assert.equal(h.timers.size, 0);
  await h.b.flush();
  assert.deepEqual(h.writes, [2]);
});

test('win batcher defaults are bounded', () => {
  assert.ok(rc.RATE_WIN_FLUSH_BATCH > 0 && rc.RATE_WIN_FLUSH_BATCH <= 50);
  assert.equal(rc.RATE_WIN_FLUSH_MS, 30_000);
});

test('a stamp from a clock that ran ahead does not hide the card until that date', () => {
  // Installed (or "Not now") while the system clock was a year fast, then corrected: the raw
  // subtraction kept the card away for that year. An age further ahead than any skew is unknown,
  // and an unknown age counts as elapsed, as the license and Brolly's clock rules do.
  const YEAR = 365 * DAY_MS;
  const ahead = { installedAt: NOW + YEAR, wins: T, state: 'pending', dismissals: 0 };
  assert.equal(isRateCardEligible(ahead, NOW, T), true);
  const snoozed = { installedAt: NOW - 60 * DAY_MS, wins: T, state: 'later', dismissals: 1, laterUntil: NOW + YEAR };
  assert.equal(isRateCardEligible(snoozed, NOW, T), true);
  // An honest snooze and a fresh install still wait.
  assert.equal(isRateCardEligible({ ...snoozed, laterUntil: NOW + 10 * DAY_MS }, NOW, T), false);
  assert.equal(isRateCardEligible({ ...ahead, installedAt: NOW - DAY_MS }, NOW, T), false);
  assert.equal(isRateCardEligible({ ...ahead, installedAt: NOW + 60_000 }, NOW, T), false, 'a minute of skew is just skew');
});
