'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {mkdtemp, readFile, rm, writeFile} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {collect} = require('../scripts/collect.js');
const {mergeItems, readFeed} = require('../feed.js');

const start = Date.parse('2026-05-20T12:00:00Z');
const iso = time => new Date(time).toISOString();
const repo = {
  id: 1, full_name: 'ai/tools', html_url: 'https://github.com/ai/tools',
  pushed_at: iso(start), stargazers_count: 10, private: false,
};
const story = {objectID: '2', title: 'An AI agent', created_at: iso(start)};

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'insight-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const file = join(dir, 'feed.json');
  const run = (now, items = [repo], hits = [story]) => collect({
    file, now, fetchImpl: async url => {
      const data = new URL(url).hostname === 'api.github.com' ? {items} : {hits};
      return {ok: true, json: async () => data};
    },
  });
  return {file, run};
}

test('collection merges IDs, updates metrics, retains missed records and expires old ones', async t => {
  const {run, file} = await fixture(t);
  const expiring = {...story, objectID: '3', created_at: iso(start - 14 * 86400000)};
  const first = await run(start, [repo], [story, expiring]);
  assert.equal(first.sources.hn.items.length, 2);
  const next = start + 3600000;
  const updated = {...repo, pushed_at: iso(next), stargazers_count: 15};
  const second = await run(next, [updated], [{...story, objectID: '4', created_at: iso(next)}]);
  assert.deepEqual(second.sources.gh.items, [
    {...first.sources.gh.items[0], date: iso(next), metric: 15, firstSeenAt: start,
      starGain: 5, starGainSince: start, observedAt: next, trend: [[start, 10], [next, 15]]},
  ]);
  assert.deepEqual(second.sources.hn.items.map(x => [x.id, x.firstSeenAt]), [
    ['hn-4', next], ['hn-2', start],
  ]);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), second);
});

test('failed source retains last successful time and data while the other can update', async t => {
  const {run, file} = await fixture(t);
  const first = await run(start, null);
  assert.deepEqual(first.sources.gh, {items: [], status: 'failed', ts: 0});
  const second = await run(start + 1000, [repo], null);
  assert.equal(second.sources.gh.status, 'ok');
  assert.deepEqual(second.sources.hn, {...first.sources.hn, status: 'failed'});
  const prior = await readFile(file, 'utf8');
  await assert.rejects(run(start + 2000, null, null));
  assert.equal(await readFile(file, 'utf8'), prior);
});

test('browser refresh preserves known collection times and assigns none to new records', () => {
  const known = {id: 'gh-1', date: iso(start), firstSeenAt: start};
  const updates = ['gh-1', 'gh-2'].map(id => ({id, date: iso(start + 1000)}));
  const merged = mergeItems([known], updates, start + 1000);
  assert.deepEqual(merged.map(x => x.firstSeenAt), [start, undefined]);
});

test('invalid or newer feeds are rejected without overwriting them', async t => {
  const {run, file} = await fixture(t);
  const feed = await run(start);
  const gh = feed.sources.gh;
  const item = gh.items[0];
  for (const change of [
    {ts: start + 1}, {items: [item, item]}, {items: [{...item, firstSeenAt: start + 1}]},
    {items: [{...item, url: 'javascript:alert(1)'}]}, {status: 'unknown'},
  ]) {
    assert.throws(() => readFeed({...feed, sources: {...feed.sources, gh: {...gh, ...change}}}, start));
  }
  await assert.rejects(run(start - 1000));
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), feed);
  for (const bad of ['{', '{"version":0}']) {
    await writeFile(file, bad);
    await assert.rejects(run(start + 1000));
    assert.equal(await readFile(file, 'utf8'), bad);
  }
});

test('repeated observations track net star and discussion gains without inventing counts', async t => {
  const {run} = await fixture(t);
  const hour = 3600000;
  const first = await run(start, [repo], [{...story, num_comments: 4}]);
  assert.equal(first.sources.hn.items[0].commentGain, undefined);
  const next = await run(start + 6 * hour, [{...repo, stargazers_count: 15}], [{...story, num_comments: 10}]);
  assert.equal(next.sources.hn.items[0].commentGain, 6);
  assert.equal(next.sources.hn.items[0].commentGainSince, start);
  const third = await run(start + 12 * hour, [{...repo, stargazers_count: 19}], [{...story, num_comments: 2}]);
  assert.equal(third.sources.gh.items[0].starGain, 9);
  assert.equal(third.sources.hn.items[0].commentGain, 0);
  const missed = await run(start + 18 * hour, null);
  assert.deepEqual(missed.sources.gh.items, third.sources.gh.items);
  const late = await run(start + 37 * hour);
  assert.equal(late.sources.gh.items[0].starGain, undefined);
  assert.deepEqual(late.sources.gh.items[0].trend, [[start + 37 * hour, 10]]);
});

test('retained items rebase growth on only the last 24 hours without a fresh observation', async t => {
  const {run} = await fixture(t);
  const hour = 3600000;
  await run(start);
  await run(start + 20 * hour, [{...repo, stargazers_count: 22}]);
  const last = await run(start + 23 * hour, [{...repo, stargazers_count: 25}]);
  assert.equal(last.sources.gh.items[0].starGain, 15);
  const missed = await run(start + 25 * hour, null);
  const [retained] = missed.sources.gh.items;
  assert.equal(retained.starGain, 3);
  assert.equal(retained.starGainSince, start + 20 * hour);
  assert.equal(retained.observedAt, start + 23 * hour);
  assert.equal(mergeItems([retained], [], start + 45 * hour)[0].starGain, undefined);
  assert.equal(mergeItems([retained], [], start + 45 * hour)[0].starGainSince, undefined);
});

test('a missing comment count is not a baseline of zero', async t => {
  const {run} = await fixture(t);
  const first = await run(start);
  assert.equal(first.sources.hn.items[0].trend, undefined);
  const next = await run(start + 1000, [repo], [{...story, num_comments: 19}]);
  assert.equal(next.sources.hn.items[0].commentGain, undefined);
  const omitted = await run(start + 2000);
  assert.equal(omitted.sources.hn.items[0].comments, 19);
  assert.equal(omitted.sources.hn.items[0].observedAt, start + 1000);
  const latest = await run(start + 3000, [repo], [{...story, num_comments: 20}]);
  assert.equal(latest.sources.hn.items[0].commentGain, 1);
});

test('only actual recent releases may enrich matching GitHub repositories', async t => {
  const {file} = await fixture(t);
  const release = {
    published_at: iso(start), tag_name: 'v2.5', name: 'Update', body: 'A faster <b>tool</b>.',
    html_url: repo.html_url + '/releases/tag/v2.5',
  };
  const attempts = [];
  const run = (now, data) => collect({file, now, token: 'only-github', fetchImpl: async (url, options) => {
    const {hostname, pathname} = new URL(url);
    attempts.push({hostname, pathname, headers: options.headers});
    if (hostname !== 'api.github.com') return {ok: false, status: 503};
    if (pathname === '/search/repositories') return Response.json({items: [repo]});
    if (pathname === '/repos/ai/tools/releases/latest') return Response.json(data);
    throw new Error('unexpected request');
  }});
  for (const extra of [{draft: true}, {prerelease: true}, {html_url: 'https://example.org/v2.5'},
    {tag_name: 'v3'}, {html_url: repo.html_url + '/releases/tag/../other'},
    {published_at: iso(start - 15 * 86400000)}, {published_at: iso(start + 1000)}]) {
    const feed = await run(start, {...release, ...extra});
    assert.equal(feed.sources.gh.items[0].release, undefined);
  }
  const feed = await run(start + 2000, release);
  const [entry] = feed.sources.gh.items;
  assert.deepEqual(entry.release, {title: 'Update', tag: 'v2.5', desc: 'A faster tool.',
    date: iso(start), url: release.html_url});
  for (const {hostname, headers} of attempts) {
    assert.equal(headers.Authorization, hostname === 'api.github.com' ? 'Bearer only-github' : undefined);
  }
  const translated = {...entry, zhTitle: '專案', zhSummary: '已翻譯的介紹'};
  const updated = {...entry};
  delete updated.release;
  const [retained] = mergeItems([translated], [updated], start + 3000);
  assert.deepEqual(retained.release, entry.release);
  assert.equal(retained.zhSummary, translated.zhSummary);
  assert.equal(mergeItems([translated], [{...updated, desc: 'changed'}], start + 4000)[0].zhSummary, undefined);
});

test('refresh keeps reviewed release text only for the same notes and respects corrections', () => {
  const release = {url: 'https://github.com/ai/tools/releases/tag/v2', tag: 'v2',
    title: 'Update', date: iso(start), desc: 'Faster search'};
  const repo = {id: 'gh-1', title: 'ai/tools', url: 'https://github.com/ai/tools',
    date: iso(start), desc: 'Search', source: 'gh'};
  function refresh(before, next) {
    return mergeItems([{...repo, release: {...release, ...before}}],
      [{...repo, release: Object.freeze({...release, ...next})}], start + 1000)[0].release;
  }
  assert.equal(refresh({zhBrief: '改善搜尋速度'}, {}).zhBrief, '改善搜尋速度');
  assert.equal(refresh({zhSummary: '舊譯'}, {zhSummary: '新版譯文'}).zhSummary, '新版譯文');
  assert.equal(refresh({zhSummary: '舊譯'}, {zhBrief: '新版導讀'}).zhSummary, undefined);
  assert.equal(refresh({zhBrief: '舊版導讀'}, {desc: 'Changed notes'}).zhBrief, undefined);
  assert.equal(refresh({zhBrief: '舊版導讀'}, {url: release.url + '.1'}).zhBrief, undefined);
});
