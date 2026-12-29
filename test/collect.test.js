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
    {...first.sources.gh.items[0], date: iso(next), metric: 15, firstSeenAt: start},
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
