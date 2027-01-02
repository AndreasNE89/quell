// SponsorBlock's player loop (src/content/sponsorblock.ts) against a fake page: which requests
// it sends, when it retries, and what it skips. Each test imports a fresh copy of the module,
// drives its 200 ms tick by hand and owns the clock the retry backoff reads.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { rmSync } from 'node:fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let bundleText = '';
let copies = 0;
const realNow = Date.now;

before(async () => {
  const out = await build({
    stdin: {
      contents: `export * from './src/content/sponsorblock.ts';`,
      resolveDir: ROOT,
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    logLevel: 'silent',
  });
  bundleText = out.outputFiles[0].text;
});

after(() => {
  Date.now = realNow;
  delete globalThis.chrome;
});

/** A module instance of its own: no state carried over from another test. */
function freshModule() {
  return import(
    'data:text/javascript;base64,' +
      Buffer.from(`/* copy ${++copies} */\n${bundleText}`).toString('base64')
  );
}

function fakeElement() {
  return {
    style: {},
    children: [],
    parentElement: null,
    listeners: {},
    setAttribute() {},
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    },
    append(...c) {
      this.children.push(...c);
    },
    appendChild(c) {
      c.parentElement = this;
      this.children.push(c);
    },
    set textContent(v) {
      if (v === '') this.children = [];
      this.text = v;
    },
    get textContent() {
      return this.text;
    },
  };
}

function fakePlayer(video) {
  const classes = new Set();
  return {
    classes,
    classList: { contains: (c) => classes.has(c) },
    querySelector: (sel) => (sel.startsWith('video') ? video : null),
  };
}

function fakeVideo({ duration = 600, paused = false } = {}) {
  const video = {
    paused,
    duration,
    t: 0,
    seeks: [],
    get currentTime() {
      return this.t;
    },
    set currentTime(v) {
      this.seeks.push([this.t, v]);
      this.t = v;
    },
  };
  return video;
}

/**
 * A YouTube page at `href` with #movie_player playing `video`. `byId` adds elements by id and
 * `query` answers for document.querySelector (the miniplayer's ytd-app and ytd-watch-flexy).
 */
function fakePage(href, { video = fakeVideo(), byId = {}, query = {} } = {}) {
  const setUrl = (h) => {
    const u = new URL(h);
    globalThis.location = { href: h, hostname: u.hostname, pathname: u.pathname, search: u.search };
  };
  setUrl(href);
  const player = fakePlayer(video);
  const ids = { movie_player: player, ...byId };
  const docListeners = {};
  const root = fakeElement();
  // Whichever way the module looks for the watch player's video, it finds this one.
  const watchVideo = { '#movie_player video.html5-main-video': video, '#movie_player video': video, 'ytd-player video': video };
  globalThis.document = {
    fullscreenElement: null,
    documentElement: root,
    body: root,
    addEventListener(type, fn) {
      (docListeners[type] ||= []).push(fn);
    },
    removeEventListener() {},
    getElementById: (id) => ids[id] ?? null,
    querySelector: (sel) => query[sel] ?? watchVideo[sel] ?? null,
    querySelectorAll: (sel) => (sel === 'video' ? [video] : []),
    createElement: () => fakeElement(),
  };
  const intervals = [];
  const win = {
    setInterval(fn) {
      intervals.push(fn);
      return intervals.length;
    },
    clearInterval() {},
    setTimeout: () => 0,
    clearTimeout() {},
    addEventListener() {},
    removeEventListener() {},
  };
  win.top = win;
  globalThis.window = win;
  return {
    video,
    player,
    root,
    tick: () => intervals.forEach((f) => f()),
    navigate(h) {
      setUrl(h);
      for (const f of docListeners['yt-navigate-finish'] ?? []) f();
    },
  };
}

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function opts(over = {}) {
  return {
    paused: false,
    allowlisted: false,
    cosmeticsOff: false,
    scriptletsOff: false,
    youtubeBlockSponsored: true,
    youtubeBlockShorts: false,
    youtubeSponsorBlock: true,
    sponsorBlockCategories: ['sponsor'],
    ...over,
  };
}

const SPONSOR = { category: 'sponsor', actionType: 'skip', segment: [10, 20], UUID: 's1' };

/** Count calls, answer with `answer(videoId, callNumber)`. */
function fetcher(answer = () => [SPONSOR]) {
  const calls = [];
  const fn = async (videoId) => {
    calls.push(videoId);
    return answer(videoId, calls.length);
  };
  fn.calls = calls;
  return fn;
}

test('switching off the last category stops skipping the video on screen (B60)', async () => {
  const sb = await freshModule();
  const page = fakePage('https://www.youtube.com/watch?v=AAAAAAAAAAA');
  let current = opts();
  const fetchSegments = fetcher();
  sb.startSponsorBlock({ getOpts: () => current, fetchSegments });
  await flush();
  assert.equal(fetchSegments.calls.length, 1);

  // Options: Sponsor unticked, "every category is off".
  current = opts({ sponsorBlockCategories: [] });
  sb.refreshSponsorBlock();
  await flush();
  page.video.t = 10.5;
  page.tick();
  assert.deepEqual(page.video.seeks, [], 'skipped a category the user had just switched off');
  assert.equal(fetchSegments.calls.length, 1, 'no category means no request');

  current = opts();
  sb.refreshSponsorBlock();
  await flush();
  page.tick();
  assert.deepEqual(page.video.seeks, [[10.5, 20]], 'switching it back on skips again');
});

test('a page load and later unrelated settings writes send one request and keep the segments (B63)', async () => {
  const sb = await freshModule();
  const page = fakePage('https://www.youtube.com/watch?v=AAAAAAAAAAA');
  let current = null;
  const fetchSegments = fetcher();
  // content.ts: start before any options, then the storage fast path, then the worker's answer.
  sb.startSponsorBlock({ getOpts: () => current, fetchSegments });
  current = opts();
  sb.refreshSponsorBlock();
  current = opts();
  sb.refreshSponsorBlock();
  await flush();
  assert.equal(fetchSegments.calls.length, 1, 'one video, one category set: one request');

  // Allowlisting some other site, a filter edit, dark mode: the settings blob changes, the
  // YouTube options do not.
  current = { ...opts() };
  sb.refreshSponsorBlock();
  page.video.t = 10.5;
  page.tick();
  assert.deepEqual(page.video.seeks, [[10.5, 20]], 'the refresh wiped the loaded segments');
  await flush();
  assert.equal(fetchSegments.calls.length, 1);

  // A category change on the same video is a new request.
  current = opts({ sponsorBlockCategories: ['intro', 'sponsor'] });
  sb.refreshSponsorBlock();
  await flush();
  assert.equal(fetchSegments.calls.length, 2);
});

test('a load that got no answer is retried with backoff, and each video has its own retries (B61)', async () => {
  let now = 1_000_000;
  Date.now = () => now;
  try {
    const sb = await freshModule();
    const page = fakePage('https://www.youtube.com/watch?v=AAAAAAAAAAA');
    // Video A: the worker is never reached. Video B: not reached once, then no answer (null)
    // once, then the segments.
    const fetchSegments = fetcher((id, n) => {
      if (id === 'AAAAAAAAAAA' || n === 5) throw new Error('Could not establish connection');
      return n === 6 ? null : [SPONSOR];
    });
    sb.startSponsorBlock({ getOpts: () => opts(), fetchSegments });
    await flush();
    for (let i = 0; i < 40; i++) {
      now += 500;
      page.tick();
      await flush();
    }
    const onA = fetchSegments.calls.filter((id) => id === 'AAAAAAAAAAA').length;
    assert.equal(onA, 4, 'the first try and three retries, then it stops');

    page.navigate('https://www.youtube.com/watch?v=BBBBBBBBBBB');
    await flush();
    now += 1500;
    page.tick();
    await flush();
    assert.equal(fetchSegments.calls.filter((id) => id === 'BBBBBBBBBBB').length, 2, 'B inherited no retries');
    now += 2500;
    page.tick();
    await flush();
    assert.equal(fetchSegments.calls.filter((id) => id === 'BBBBBBBBBBB').length, 3);
    page.video.t = 10.5;
    page.tick();
    assert.deepEqual(page.video.seeks, [[10.5, 20]]);
  } finally {
    Date.now = realNow;
  }
});

test('a real empty answer is not retried', async () => {
  let now = 1_000_000;
  Date.now = () => now;
  try {
    const sb = await freshModule();
    const page = fakePage('https://www.youtube.com/watch?v=AAAAAAAAAAA');
    const fetchSegments = fetcher(() => []);
    sb.startSponsorBlock({ getOpts: () => opts(), fetchSegments });
    await flush();
    for (let i = 0; i < 20; i++) {
      now += 1000;
      page.tick();
      await flush();
    }
    assert.equal(fetchSegments.calls.length, 1);
  } finally {
    Date.now = realNow;
  }
});

test('the worker fetcher tells no answer from an empty one (B61)', async () => {
  const sb = await freshModule();
  const answers = [
    [null, null],
    [undefined, null],
    [{ videoId: 'AAAAAAAAAAA', segments: [], failed: true }, null],
    [{ videoId: 'AAAAAAAAAAA' }, null],
    [{ videoId: 'AAAAAAAAAAA', segments: [] }, []],
    [{ videoId: 'AAAAAAAAAAA', segments: [SPONSOR] }, [SPONSOR]],
  ];
  const sent = [];
  for (const [response, expected] of answers) {
    globalThis.chrome = {
      runtime: {
        sendMessage: async (msg) => {
          sent.push(msg);
          return response;
        },
      },
    };
    assert.deepEqual(await sb.requestSegmentsFromWorker('AAAAAAAAAAA'), expected, JSON.stringify(response));
  }
  assert.deepEqual(sent[0], { type: 'sponsorblock:getSegments', videoId: 'AAAAAAAAAAA' });
  globalThis.chrome = {
    runtime: {
      sendMessage: async () => {
        throw new Error('Receiving end does not exist');
      },
    },
  };
  await assert.rejects(sb.requestSegmentsFromWorker('AAAAAAAAAAA'), /Receiving end/);
  delete globalThis.chrome;
});

test('an undone segment is passed over without hiding the segments overlapping it', async () => {
  const sb = await freshModule();
  const a = { category: 'sponsor', actionType: 'skip', segment: [100, 130], UUID: 'a' };
  const b = { category: 'selfpromo', actionType: 'skip', segment: [110, 200], UUID: 'b' };
  assert.equal(sb.findSkipSegment([a, b], 115), a);
  assert.equal(sb.findSkipSegment([a, b], 115, { suppressed: new Set(['a']) }), b);
  assert.equal(sb.findSkipSegment([a, b], 105, { suppressed: new Set(['a']) }), null);
});

test('a segment covering most of the video is never skipped', async () => {
  const sb = await freshModule();
  const page = fakePage('https://www.youtube.com/watch?v=AAAAAAAAAAA', { video: fakeVideo({ duration: 1200 }) });
  const vandal = { category: 'sponsor', actionType: 'skip', segment: [5, 1195], UUID: 'v' };
  sb.startSponsorBlock({ getOpts: () => opts(), fetchSegments: fetcher(() => [vandal, SPONSOR]) });
  await flush();
  page.video.t = 6;
  page.tick();
  assert.deepEqual(page.video.seeks, [], 'a 20-minute video was jumped to its end');
  page.video.t = 10.5;
  page.tick();
  assert.deepEqual(page.video.seeks, [[10.5, 20]], 'the plausible segment inside it still skips');
});

test('the miniplayer keeps skipping after the URL moves on', async () => {
  let now = 1_000_000;
  Date.now = () => now;
  try {
    const sb = await freshModule();
    const query = {};
    const page = fakePage('https://www.youtube.com/watch?v=AAAAAAAAAAA', { query });
    const fetchSegments = fetcher();
    sb.startSponsorBlock({ getOpts: () => opts(), fetchSegments });
    await flush();

    // "i", then Home: the URL leaves the video first, then YouTube marks the miniplayer active
    // and keeps the watch page, hidden, naming its video (youtube.com, 2026-09).
    const app = { miniplayer: false, hasAttribute(a) { return a === 'miniplayer-is-active' && this.miniplayer; } };
    query['ytd-app'] = app;
    query['ytd-watch-flexy'] = { getAttribute: (a) => (a === 'video-id' ? 'AAAAAAAAAAA' : null) };
    page.navigate('https://www.youtube.com/');
    now += 200;
    page.tick();
    app.miniplayer = true;
    now += 200;
    page.video.t = 10.5;
    page.tick();
    await flush();
    assert.deepEqual(page.video.seeks, [[10.5, 20]], 'the miniplayer played the sponsor');
    assert.equal(fetchSegments.calls.length, 1, 'the same video was fetched again');

    // Miniplayer closed: nothing plays that the page could name.
    app.miniplayer = false;
    page.tick();
    now += 1500;
    page.video.t = 12;
    page.tick();
    assert.equal(page.video.seeks.length, 1);
  } finally {
    Date.now = realNow;
  }
});

test('on Shorts the Shorts player is the one skipped, not the hidden watch player', async () => {
  const sb = await freshModule();
  const shortsVideo = fakeVideo({ duration: 45 });
  const shorts = fakePlayer(shortsVideo);
  // Left over from an earlier watch page: paused at 0 (youtube.com, 2026-09).
  const page = fakePage('https://www.youtube.com/shorts/AAAAAAAAAAA', {
    video: fakeVideo({ paused: true }),
    byId: { 'shorts-player': shorts },
  });
  const intro = { category: 'sponsor', actionType: 'skip', segment: [2, 6], UUID: 'i' };
  sb.startSponsorBlock({ getOpts: () => opts(), fetchSegments: fetcher(() => [intro]) });
  await flush();
  shortsVideo.t = 2.5;
  page.video.t = 2.5;
  page.tick();
  assert.deepEqual(shortsVideo.seeks, [[2.5, 6]]);
  assert.deepEqual(page.video.seeks, []);

  // An ad on the Shorts player holds the skip too.
  shorts.classes.add('ad-showing');
  shortsVideo.t = 2.5;
  page.tick();
  assert.equal(shortsVideo.seeks.length, 1);
});

test('an undo lasts for the video, through a pause and back', async () => {
  const sb = await freshModule();
  const page = fakePage('https://www.youtube.com/watch?v=AAAAAAAAAAA');
  let current = opts();
  sb.startSponsorBlock({ getOpts: () => current, fetchSegments: fetcher() });
  await flush();
  page.video.t = 10.5;
  page.tick();
  assert.deepEqual(page.video.seeks, [[10.5, 20]]);
  const toast = page.root.children.at(-1);
  const undo = toast.children.find((c) => c.type === 'button');
  for (const f of undo.listeners.click) f();
  assert.deepEqual(page.video.seeks.at(-1), [20, 10.5]);

  current = opts({ paused: true });
  sb.refreshSponsorBlock();
  current = opts();
  sb.refreshSponsorBlock();
  await flush();
  page.tick();
  assert.equal(page.video.seeks.length, 2, 'the undone segment was skipped again');
});

test('scrubbing backward after an auto-skip suppresses that segment instead of looping', async () => {
  let now = 1_000_000;
  Date.now = () => now;
  try {
    const sb = await freshModule();
    const page = fakePage('https://www.youtube.com/watch?v=AAAAAAAAAAA', { video: fakeVideo({ duration: 600 }) });
    const seg = { category: 'sponsor', actionType: 'skip', segment: [100, 140], UUID: 'loop-1' };
    sb.startSponsorBlock({ getOpts: () => opts(), fetchSegments: fetcher(() => [seg]) });
    await flush();

    // Auto-skip fires on the first encounter.
    page.video.t = 100.5;
    page.tick();
    assert.deepEqual(page.video.seeks, [[100.5, 140]]);

    // Playback advances slightly, then user scrubs back inside [100, 140].
    now += 2000;
    page.video.t = 142;
    page.tick();
    now += 1000;
    page.video.t = 115;
    page.tick();
    assert.equal(page.video.seeks.length, 1, 'scrubbing back into a skipped segment re-skipped it');

    // Also verify scrubbing back slightly before the segment start suppresses it.
    const sb2 = await freshModule();
    const page2 = fakePage('https://www.youtube.com/watch?v=CCCCCCCCCCC', { video: fakeVideo({ duration: 600 }) });
    sb2.startSponsorBlock({ getOpts: () => opts(), fetchSegments: fetcher(() => [seg]) });
    await flush();
    page2.video.t = 100.5;
    page2.tick();
    assert.deepEqual(page2.video.seeks, [[100.5, 140]]);
    now += 2000;
    page2.video.t = 142;
    page2.tick();
    now += 1000;
    page2.video.t = 95;
    page2.tick();
    page2.video.t = 100.5;
    page2.tick();
    assert.equal(page2.video.seeks.length, 1, 'rewinding before start and replaying re-skipped the segment');

    // Scrubbing forward into an unskipped segment still skips it.
    const sb3 = await freshModule();
    const page3 = fakePage('https://www.youtube.com/watch?v=DDDDDDDDDDD', { video: fakeVideo({ duration: 600 }) });
    sb3.startSponsorBlock({ getOpts: () => opts(), fetchSegments: fetcher(() => [seg]) });
    await flush();
    page3.video.t = 10;
    page3.tick();
    page3.video.t = 115;
    page3.tick();
    assert.deepEqual(page3.video.seeks, [[115, 140]], 'scrubbing forward into an unskipped segment must skip');

    // An ad clock reset (300 -> 0 while ad-showing) must not suppress an early segment.
    const sb4 = await freshModule();
    const page4 = fakePage('https://www.youtube.com/watch?v=EEEEEEEEEEE', { video: fakeVideo({ duration: 600 }) });
    const early = { category: 'sponsor', actionType: 'skip', segment: [5, 15], UUID: 'early-1' };
    sb4.startSponsorBlock({ getOpts: () => opts(), fetchSegments: fetcher(() => [early]) });
    await flush();
    page4.video.t = 300;
    page4.tick();
    page4.player.classes.add('ad-showing');
    page4.video.t = 0;
    page4.tick();
    page4.player.classes.delete('ad-showing');
    page4.video.t = 6;
    page4.tick();
    assert.deepEqual(page4.video.seeks, [[6, 15]], 'ad clock reset must not suppress an unskipped early segment');
  } finally {
    Date.now = realNow;
  }
});

test('a looping or replayed video skips its segments again', async () => {
  let now = 1_000_000;
  Date.now = () => now;
  try {
    const sb = await freshModule();
    const page = fakePage('https://www.youtube.com/watch?v=AAAAAAAAAAA', { video: fakeVideo({ duration: 45 }) });
    const intro = { category: 'sponsor', actionType: 'skip', segment: [2, 6], UUID: 'intro' };
    const outro = { category: 'sponsor', actionType: 'skip', segment: [38, 45], UUID: 'outro' };
    sb.startSponsorBlock({ getOpts: () => opts(), fetchSegments: fetcher(() => [intro, outro]) });
    await flush();
    for (let round = 1; round <= 3; round++) {
      for (const t of [0.2, 2.1, 20, 38.1]) {
        now += 5000;
        page.video.t = t;
        page.tick();
      }
      assert.equal(page.video.seeks.length, round * 2, `round ${round} must skip both segments`);
    }

    // Scrubbing back into the outro from the end is still a scrub, not a restart.
    now += 200;
    page.video.t = 40;
    page.tick();
    assert.equal(page.video.seeks.length, 6, 'scrubbing back into the outro re-skipped it');
  } finally {
    Date.now = realNow;
  }
});

test('a looping video that its segments cover end to end plays after the first pass', async () => {
  let now = 1_000_000;
  Date.now = () => now;
  const loops = async (segments, rounds) => {
    const sb = await freshModule();
    const page = fakePage('https://www.youtube.com/watch?v=AAAAAAAAAAA', { video: fakeVideo({ duration: 60 }) });
    const list = segments.map((segment, i) => ({ category: 'sponsor', actionType: 'skip', segment, UUID: `s${i}` }));
    sb.startSponsorBlock({ getOpts: () => opts(), fetchSegments: fetcher(() => list) });
    await flush();
    const perRound = [];
    for (let r = 0; r < rounds; r++) {
      const before = page.video.seeks.length;
      page.video.t = 0.2;
      // Play in one-second steps until the end; a skip moves the clock itself.
      for (let guard = 0; guard < 200 && page.video.t < 59.5; guard++) {
        now += 1000;
        page.tick();
        page.video.t += 1;
      }
      page.video.t = 59.7;
      now += 1000;
      page.tick();
      perRound.push(page.video.seeks.length - before);
    }
    return perRound;
  };
  try {
    const covered = await loops([[0, 30], [29, 60]], 3);
    assert.ok(covered[0] >= 1, 'the first pass still skips');
    assert.deepEqual(covered.slice(1), [0, 0], 'a covered video must play from the second pass on');
    // Overlapping segments that leave plenty to watch keep skipping: seconds jumped, not lengths.
    const overlapping = await loops([[0, 30], [5, 35]], 3);
    assert.ok(overlapping.every((n) => n >= 1), `every pass must skip: ${overlapping}`);
  } finally {
    Date.now = realNow;
  }
});

test('segments whose videoDuration mismatches or extends past video duration are not skipped', async () => {
  const sb = await freshModule();
  const page = fakePage('https://www.youtube.com/watch?v=AAAAAAAAAAA', { video: fakeVideo({ duration: 600 }) });
  const badDur = { category: 'sponsor', actionType: 'skip', segment: [10, 25], UUID: 'drift', videoDuration: 660 };
  const closeDur = { category: 'sponsor', actionType: 'skip', segment: [40, 55], UUID: 'close', videoDuration: 602 };
  const noDur = { category: 'sponsor', actionType: 'skip', segment: [70, 85], UUID: 'nodur' };
  const pastEnd = { category: 'sponsor', actionType: 'skip', segment: [580, 620], UUID: 'past' };
  sb.startSponsorBlock({ getOpts: () => opts(), fetchSegments: fetcher(() => [badDur, closeDur, noDur, pastEnd]) });
  await flush();

  page.video.t = 12;
  page.tick();
  assert.deepEqual(page.video.seeks, [], 'mismatched videoDuration (660 vs 600) must not skip');

  page.video.t = 42;
  page.tick();
  assert.deepEqual(page.video.seeks, [[42, 55]], 'videoDuration within 5s tolerance still skips');

  page.video.t = 72;
  page.tick();
  assert.deepEqual(page.video.seeks, [[42, 55], [72, 85]], 'omitted videoDuration still skips');

  page.video.t = 585;
  page.tick();
  assert.equal(page.video.seeks.length, 2, 'segment extending past duration + 2 must not skip');

  // Unflagged short ad clip (duration 30) with main-video segment (videoDuration 600) must not skip.
  const sbAd = await freshModule();
  const adPage = fakePage('https://www.youtube.com/watch?v=FFFFFFFFFFF', { video: fakeVideo({ duration: 30 }) });
  sbAd.startSponsorBlock({
    getOpts: () => opts(),
    fetchSegments: fetcher(() => [{ category: 'sponsor', actionType: 'skip', segment: [5, 20], UUID: 'ad-clip', videoDuration: 600 }]),
  });
  await flush();
  adPage.video.t = 6;
  adPage.tick();
  assert.deepEqual(adPage.video.seeks, [], 'main-video segment must not skip on a 30s unflagged ad clip');
});

test('does not skip while player video id disagrees with the URL video id', async () => {
  const sb = await freshModule();
  const query = {
    'ytd-watch-flexy': { getAttribute: (a) => (a === 'video-id' ? 'AAAAAAAAAAA' : null) },
  };
  const page = fakePage('https://www.youtube.com/watch?v=BBBBBBBBBBB', { query });
  sb.startSponsorBlock({ getOpts: () => opts(), fetchSegments: fetcher(() => [SPONSOR]) });
  await flush();

  page.video.t = 10.5;
  page.tick();
  assert.deepEqual(page.video.seeks, [], 'must not skip while ytd-watch-flexy names a different video');

  query['ytd-watch-flexy'] = { getAttribute: (a) => (a === 'video-id' ? 'BBBBBBBBBBB' : null) };
  page.tick();
  assert.deepEqual(page.video.seeks, [[10.5, 20]], 'skips once player video id matches URL');

  // Title link mismatch inside #movie_player also blocks skip.
  const sb2 = await freshModule();
  const page2 = fakePage('https://www.youtube.com/watch?v=BBBBBBBBBBB');
  const origQuery = page2.player.querySelector;
  let linkHref = 'https://www.youtube.com/watch?v=AAAAAAAAAAA';
  page2.player.querySelector = (sel) => {
    if (sel === 'a.ytp-title-link') return { getAttribute: () => linkHref, href: linkHref };
    return origQuery(sel);
  };
  sb2.startSponsorBlock({ getOpts: () => opts(), fetchSegments: fetcher(() => [SPONSOR]) });
  await flush();
  page2.video.t = 10.5;
  page2.tick();
  assert.deepEqual(page2.video.seeks, [], 'must not skip while title link names a different video');
  linkHref = 'https://www.youtube.com/watch?v=BBBBBBBBBBB';
  page2.tick();
  assert.deepEqual(page2.video.seeks, [[10.5, 20]], 'skips once title link matches URL');
});

test('MSE snap-back preserves original Undo timestamp and suppresses after 1 repeat seek (P2-11)', async () => {
  const sb = await freshModule();
  const page = fakePage('https://www.youtube.com/watch?v=AAAAAAAAAAA', { video: fakeVideo({ duration: 600 }) });
  const seg = { category: 'sponsor', actionType: 'skip', segment: [10, 20], UUID: 'mse-1' };
  sb.startSponsorBlock({ getOpts: () => opts(), fetchSegments: fetcher(() => [seg]) });
  await flush();

  // First skip at t = 10.5 -> 20.
  page.video.t = 10.5;
  page.tick();
  assert.deepEqual(page.video.seeks, [[10.5, 20]]);

  // Small MSE keyframe snap-back (< 0.5s, so rewind detector does not trigger): t = 19.8.
  page.video.t = 19.8;
  page.tick();
  assert.deepEqual(page.video.seeks, [[10.5, 20], [19.8, 20]], 'one repeat seek allowed');

  // Another MSE snap-back to 19.8 must be suppressed (no infinite loop!).
  page.video.t = 19.8;
  page.tick();
  assert.equal(page.video.seeks.length, 2, 'must suppress after 1 repeat seek');

  // Clicking Undo must jump back to original pre-skip 10.5, NOT 19.8.
  const toast = page.root.children.at(-1);
  const undo = toast.children.find((c) => c.type === 'button');
  for (const f of undo.listeners.click) f();
  assert.deepEqual(page.video.seeks.at(-1), [19.8, 10.5], 'Undo must restore original from timestamp');
});

test('clamped outro segment suppresses immediately on first skip so snap-back never loops (P2-11)', async () => {
  const sb = await freshModule();
  const page = fakePage('https://www.youtube.com/watch?v=AAAAAAAAAAA', { video: fakeVideo({ duration: 600 }) });
  const outro = { category: 'outro', actionType: 'skip', segment: [580, 600], UUID: 'outro-1' };
  sb.startSponsorBlock({
    getOpts: () => opts({ sponsorBlockCategories: ['outro'] }),
    fetchSegments: fetcher(() => [outro]),
  });
  await flush();

  page.video.t = 580.5;
  page.tick();
  assert.deepEqual(page.video.seeks, [[580.5, 599.75]]);

  // Even a tiny snap-back to 599.5 must NOT re-seek because end was clamped to duration - 0.25.
  page.video.t = 599.5;
  page.tick();
  assert.equal(page.video.seeks.length, 1, 'clamped outro must not re-seek on snap-back');
});
