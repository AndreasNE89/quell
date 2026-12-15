// The once-only "rate me" card: its stored record, when it may show, and what each button does.
//
// Pure on purpose (no chrome.* here): the worker owns the reads and writes, and
// test/rate-card.test.mjs exercises every transition. Nothing in the record leaves the device.

/** chrome.storage.local key. Versioned so a later shape can migrate instead of guessing. */
export const RATE_CARD_KEY = 'rateCard.v1';

export const DAY_MS = 86_400_000;
/** The card never shows in the first week after install. */
export const RATE_CARD_MIN_AGE_MS = 7 * DAY_MS;
/** "Not now" the first time hides it for this long; the second time, for good. */
export const RATE_CARD_LATER_MS = 30 * DAY_MS;

/**
 * Wins needed before the card may show. Where Chrome reports matched requests
 * (onRuleMatchedDebug, which only a build with declarativeNetRequestFeedback has), a win is one
 * blocked request. A store build gets no per-request data and may not ask for the permission,
 * so there a win is one page StampStack filtered (a top document it answered while not paused
 * or switched off).
 */
export const RATE_CARD_BLOCKED_THRESHOLD = 1000;
export const RATE_CARD_PAGE_THRESHOLD = 200;

export type RateCardState = 'pending' | 'later' | 'done' | 'never';
export type RateCardAction = 'rate' | 'feedback' | 'dismiss';

export interface RateCardRecord {
  installedAt: number;
  wins: number;
  /** Unused here (wins are counts, not days); kept so the shape matches the other extensions. */
  winDays?: string[];
  state: RateCardState;
  laterUntil?: number;
  dismissals: number;
}

const STATES: readonly RateCardState[] = ['pending', 'later', 'done', 'never'];

const finiteNonNeg = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** A stored value read back as a record, or null when it is missing or not one. */
export function normalizeRateCard(raw: unknown): RateCardRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!finiteNonNeg(r['installedAt'])) return null;
  const state = STATES.includes(r['state'] as RateCardState) ? (r['state'] as RateCardState) : 'pending';
  const out: RateCardRecord = {
    installedAt: r['installedAt'],
    wins: finiteNonNeg(r['wins']) ? Math.floor(r['wins']) : 0,
    state,
    dismissals: finiteNonNeg(r['dismissals']) ? Math.floor(r['dismissals']) : 0,
  };
  if (Array.isArray(r['winDays'])) out.winDays = r['winDays'].filter((d) => typeof d === 'string');
  if (finiteNonNeg(r['laterUntil'])) out.laterUntil = r['laterUntil'];
  return out;
}

function fresh(installedAt: number): RateCardRecord {
  return { installedAt, wins: 0, state: 'pending', dismissals: 0 };
}

/**
 * The record onInstalled should store, or null to leave storage alone. An existing record is
 * never reset. An update with none is a user from before the card existed: old enough by time,
 * but the wins still have to be earned from now on.
 */
export function recordForInstall(
  existing: unknown,
  reason: string,
  now: number,
): RateCardRecord | null {
  if (normalizeRateCard(existing)) return null;
  if (reason === 'update') return fresh(now - RATE_CARD_MIN_AGE_MS);
  return fresh(now);
}

/** Add wins. With no record yet (a wake before onInstalled wrote one), the clock starts now. */
export function addWins(existing: unknown, n: number, now: number): RateCardRecord {
  const rec = normalizeRateCard(existing) ?? fresh(now);
  if (!(n > 0)) return rec;
  return { ...rec, wins: rec.wins + Math.floor(n) };
}

/** Once the card is answered, or the wins are in, counting further changes nothing. */
export function winsSettled(existing: unknown, threshold: number): boolean {
  const rec = normalizeRateCard(existing);
  if (!rec) return false;
  return rec.state === 'done' || rec.state === 'never' || rec.wins >= threshold;
}

/**
 * A milestone (the first dark-mode unlock) is worth all the wins at once. Only the count moves:
 * the week after install, "Not now" and the at-most-twice rule still decide when the card shows,
 * so a buyer in their first week sees it once the week is over, not straight away.
 */
export function reachWins(existing: unknown, threshold: number, now: number): RateCardRecord {
  const rec = normalizeRateCard(existing) ?? fresh(now);
  const want = Math.floor(threshold);
  return rec.wins >= want ? rec : { ...rec, wins: want };
}

/** A stamp further ahead than this is a clock that was wrong when it was written, not a race. */
const CLOCK_SKEW_MS = 10 * 60_000;

export function isRateCardEligible(existing: unknown, now: number, threshold: number): boolean {
  const rec = normalizeRateCard(existing);
  if (!rec) return false;
  // A stamp from a clock that ran ahead has an unknown age, which counts as elapsed; the raw
  // subtraction kept the card away until the wrong date came round (up to a year).
  const installedAhead = rec.installedAt - now > CLOCK_SKEW_MS;
  if (!installedAhead && now - rec.installedAt < RATE_CARD_MIN_AGE_MS) return false;
  if (rec.wins < threshold) return false;
  if (rec.state === 'pending') return true;
  if (rec.state !== 'later') return false;
  const until = rec.laterUntil ?? 0;
  return now >= until || until - now > RATE_CARD_LATER_MS + CLOCK_SKEW_MS;
}

function withoutLater(rec: RateCardRecord): RateCardRecord {
  const out = { ...rec };
  delete out.laterUntil;
  return out;
}

/** What a button press leaves behind. A press with no record still records the answer. */
export function applyRateCardAction(
  existing: unknown,
  action: RateCardAction,
  now: number,
): RateCardRecord {
  const rec = normalizeRateCard(existing) ?? fresh(now);
  if (action === 'rate' || action === 'feedback') {
    return withoutLater({ ...rec, state: 'done' });
  }
  const dismissals = rec.dismissals + 1;
  if (dismissals >= 2) {
    return withoutLater({ ...rec, dismissals, state: 'never' });
  }
  return { ...rec, dismissals, state: 'later', laterUntil: now + RATE_CARD_LATER_MS };
}

/**
 * A worker-side count is written at most this often while trickling in, so the blocking path only
 * pays an increment. An MV3 worker can be stopped before a timer fires, so the timer is only the
 * slow path: see WinBatcher.
 */
export const RATE_WIN_FLUSH_MS = 30_000;
/** Pending wins that force an immediate write: bounds what a killed worker can lose. */
export const RATE_WIN_FLUSH_BATCH = 20;

export interface WinBatcherDeps {
  /** Persists `n` wins; the returned promise settles when the write has landed. */
  write: (n: number) => Promise<unknown>;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  flushMs?: number;
  batch?: number;
}

/**
 * In-memory win counter. note() is the hot path (an increment, plus a timer at most once per
 * window). A write happens when the window ends, as soon as `batch` wins are pending, or when
 * flush() is called (the worker does that when the popup asks for its card or stats, and on
 * onSuspend), so a worker killed mid-window loses fewer than `batch` wins.
 */
export class WinBatcher {
  private pending = 0;
  private lastWrite = 0;
  private timer: unknown = null;
  private readonly flushMs: number;
  private readonly batch: number;

  constructor(private readonly deps: WinBatcherDeps) {
    this.flushMs = deps.flushMs ?? RATE_WIN_FLUSH_MS;
    this.batch = deps.batch ?? RATE_WIN_FLUSH_BATCH;
  }

  get pendingWins(): number {
    return this.pending;
  }

  note(): void {
    this.pending++;
    if (this.pending >= this.batch) {
      void this.flush().catch(() => undefined);
      return;
    }
    if (this.timer !== null) return;
    const wait = Math.max(0, this.lastWrite + this.flushMs - this.deps.now());
    this.timer = this.deps.setTimer(() => {
      this.timer = null;
      void this.flush().catch(() => undefined);
    }, wait);
  }

  /** Writes whatever is pending now. Resolves once it is stored (immediately when nothing is). */
  flush(): Promise<unknown> {
    if (this.timer !== null) {
      this.deps.clearTimer(this.timer);
      this.timer = null;
    }
    const n = this.pending;
    this.pending = 0;
    if (!n) return Promise.resolve();
    this.lastWrite = this.deps.now();
    return this.deps.write(n);
  }

  /** Drops anything pending and stops the timer (counting is over). */
  stop(): void {
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    this.timer = null;
    this.pending = 0;
  }
}
