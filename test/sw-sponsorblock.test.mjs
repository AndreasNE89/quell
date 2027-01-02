import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootServiceWorker } from './helpers/sw-harness.mjs';

const page = (url) => ({ id: 'test', frameId: 0, documentId: 'DOC', url, origin: new URL(url).origin, tab: { id: 1, url } });
const YT = page('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
const MSG = { type: 'sponsorblock:getSegments', videoId: 'dQw4w9WgXcQ' };

async function askWith(sw, respond) {
  const p = sw.send(MSG, YT);
  const pkg = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).startsWith('https://sponsor.ajay.app/') ? respond() : pkg(url, init));
  return p;
}

test('the worker marks a lookup SponsorBlock did not answer, and answers a real empty one plainly', async () => {
  const sw = await bootServiceWorker({ host: 'www.youtube.com' });
  await sw.settle();
  assert.deepEqual(await askWith(sw, () => new Response('{}', { status: 429 })), { videoId: 'dQw4w9WgXcQ', segments: [], failed: true });
  assert.deepEqual(await askWith(sw, () => new Response('nf', { status: 404 })), { videoId: 'dQw4w9WgXcQ', segments: [] });
});

test('an update from 2.2.0 keeps "everything but sponsors" meaning that', async () => {
  const sw = await bootServiceWorker({ host: 'www.youtube.com', settings: { sponsorBlockCategories: { sponsor: false } } });
  await sw.settle();
  sw.install({ reason: 'update', previousVersion: '2.2.0' });
  await sw.settle();
  const cats = sw.settings().sponsorBlockCategories;
  assert.equal(cats.sponsor, false);
  assert.equal(cats.intro, true);
  assert.equal(cats.music_offtopic, true);
});

test('an update from 2.3.0 leaves the categories alone', async () => {
  const sw = await bootServiceWorker({ host: 'www.youtube.com', settings: { sponsorBlockCategories: { sponsor: false } } });
  await sw.settle();
  sw.install({ reason: 'update', previousVersion: '2.3.0' });
  await sw.settle();
  assert.deepEqual(sw.settings().sponsorBlockCategories, { sponsor: false });
});

test('turning a SponsorBlock category on or off reaches the YouTube tabs already open', async () => {
  // Every other YouTube switch told open tabs to re-read settings; the category toggle did not,
  // so a video kept skipping (or not skipping) a category until the page was reloaded.
  const sw = await bootServiceWorker({ host: 'www.youtube.com' });
  await sw.settle();
  const before = sw.tabMessages().length;
  await sw.send({ type: 'sponsorblock:setCategory', category: 'intro', enabled: false });
  await sw.settle();
  const sent = sw.tabMessages().slice(before).map((m) => m.msg.type);
  assert.ok(sent.includes('youtube:refresh'), `sent: ${JSON.stringify(sent)}`);
  assert.equal(sw.settings().sponsorBlockCategories.intro, false);
});

test('sponsorblock:getSegments makes no network request when paused or SponsorBlock is off (P2-14)', async () => {
  let fetches = 0;
  const sw = await bootServiceWorker({ host: 'www.youtube.com' });
  await sw.settle();

  await sw.send({ type: 'popup:setPaused', paused: true });
  const pausedRes = await askWith(sw, () => {
    fetches++;
    return new Response('[]', { status: 200 });
  });
  assert.deepEqual(pausedRes, { videoId: 'dQw4w9WgXcQ', segments: [] });
  assert.equal(fetches, 0, 'paused must never contact SponsorBlock API');

  await sw.send({ type: 'popup:setPaused', paused: false });
  await sw.send({
    type: 'popup:setYoutubeOptions',
    youtubeBlockSponsored: true,
    youtubeBlockShorts: false,
    youtubeSponsorBlock: false,
  });
  const offRes = await askWith(sw, () => {
    fetches++;
    return new Response('[]', { status: 200 });
  });
  assert.deepEqual(offRes, { videoId: 'dQw4w9WgXcQ', segments: [] });
  assert.equal(fetches, 0, 'youtubeSponsorBlock=false must never contact SponsorBlock API');
});
