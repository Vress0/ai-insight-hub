'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {feedURL, fromCache, update} = require('../updates.js');

const now = Date.parse('2026-05-20T12:00:00Z');
const hour = 3600000;
const url = './data/feed.json';
const github = 'api.github.com';
const hn = 'hn.algolia.com';
const response = data => ({ok: true, json: async () => data});

function snapshot(ts = now - hour) {
  const shared = {firstSeenAt: ts, date: new Date(ts).toISOString(), desc: 'LLM', category: '工具', tags: ['工具'], hasBody: true,
    eventLabel: '更新', metric: 10, comments: 0};
  const part = item => ({status: 'ok', ts, items: [{...shared, ...item}]});
  return {version: 1, generatedAt: ts, sources: {
    gh: part({source: 'gh', sourceName: 'GitHub', id: 'gh-1', title: 'ai/tools', url: 'https://github.com/ai/tools'}),
    hn: part({source: 'hn', sourceName: 'Hacker News', id: 'hn-2', title: 'AI news',
      url: 'https://example.com/', discussion: 'https://news.ycombinator.com/item?id=2'}),
  }};
}

async function run(feed, {offline = false, ...options} = {}) {
  const hosts = new Set();
  const result = await update({url, now, prior: fromCache(null, now), ...options, fetchImpl: async target => {
    if (target === url) return feed ? response(feed) : {ok: false, status: 404};
    const host = new URL(target).hostname;
    hosts.add(host);
    if (offline) throw new Error('offline');
    const date = new Date(now).toISOString();
    if (host === github) return response({items: [{id: 1, full_name: 'ai/tools', private: false,
      html_url: 'https://github.com/ai/tools', pushed_at: date, stargazers_count: 50}]});
    if (host === hn) return response({hits: [{objectID: '3', title: 'AI news', created_at: date}]});
    throw new Error('Unexpected URL ' + target);
  }});
  return {...result, hosts};
}

test('Pages uses the project data branch, local HTTP uses the file, file mode skips it', () => {
  assert.equal(feedURL(new URL('https://vress0.github.io/ai-insight-hub/#explore')),
    'https://raw.githubusercontent.com/vress0/ai-insight-hub/insight-data/feed.json');
  assert.equal(feedURL(new URL('http://localhost:8000/')), url);
  assert.equal(feedURL(new URL('file:///index.html')), null);
});

test('fresh snapshots suppress live requests through the 8 hour boundary', async () => {
  const feed = snapshot(now - 8 * hour);
  const result = await run(feed);
  assert.equal(result.hosts.size, 0);
  assert.equal(result.stale, false);
  assert.equal(result.generatedAt, feed.generatedAt);
  assert.deepEqual(result.sources.gh.items, feed.sources.gh.items);
});

test('missing, invalid and overdue feeds trigger live lookup without fabricating a run', async () => {
  const stale = snapshot(now - 8 * hour - 1);
  for (const feed of [null, {version: 0}, stale]) {
    const result = await run(feed);
    assert.deepEqual(result.hosts, new Set([github, hn]));
    assert.equal(result.stale, feed === stale);
    assert.equal(result.generatedAt, feed === stale ? stale.generatedAt : undefined);
    assert.equal(result.sources.gh.via, 'live');
    assert.equal(result.sources.hn.via, 'live');
  }
});

test('only the degraded source is retried, retaining data if that request fails', async () => {
  for (const status of ['partial', 'failed']) {
    const feed = snapshot();
    feed.sources.hn.status = status;
    const result = await run(feed, {offline: true});
    assert.deepEqual(result.hosts, new Set([hn]));
    assert.equal(result.statuses.hn, status);
    assert.equal(result.sources.hn.error, true);
    assert.deepEqual(result.sources.hn.items, feed.sources.hn.items);
  }
});

test('manual refresh bypasses fresh cache and merges live items without assigning collection times', async () => {
  const feed = snapshot(now - 60000);
  const prior = fromCache(feed, now);
  const cached = await run(null, {prior});
  assert.equal(cached.hosts.size, 0);
  assert.equal(cached.sources.gh.via, 'cache');
  const result = await run(feed, {prior, force: true});
  assert.deepEqual(result.hosts, new Set([github, hn]));
  assert.equal(result.sources.gh.items[0].metric, 50);
  assert.deepEqual(result.sources.hn.items.map(x => x.firstSeenAt), [undefined, feed.generatedAt]);
  const recovered = await run(feed, {prior: fromCache(result, now), force: true, offline: true});
  assert.equal(recovered.sources.gh.error, true);
  assert.equal(recovered.sources.gh.items[0].metric, 50);
});

test('older two-source snapshots and browser caches drop placeholder descriptions before search', async () => {
  const feed = snapshot();
  const {items: [item]} = feed.sources.hn;
  delete item.hasBody;
  delete item.tags;
  item.desc = 'Hacker News 技術社群貼文。搜尋 API 未提供外部新聞全文，請開啟原始來源閱讀及核對。';
  const result = await run(feed);
  for (const sources of [result.sources, fromCache(feed, now)]) {
    assert.equal(sources.hn.items[0].desc, '');
    assert.equal(sources.hn.items[0].hasBody, false);
    assert.ok(sources.hn.items[0].tags.length);
    for (const key of ['official', 'research', 'tw']) assert.deepEqual(sources[key].items, []);
  }
});

test('a delayed 24-hour snapshot refreshes public APIs and retains scheduled publisher content', async () => {
  const feed = snapshot(now - 25 * hour);
  const {ts} = feed.sources.gh;
  const article = {...feed.sources.gh.items[0], source: 'official', sourceName: 'OpenAI',
    id: 'official-12345678901234567890', url: 'https://openai.com/index/sample'};
  feed.sources.official = {ts, status: 'ok', items: [article]};
  const result = await run(feed);
  assert.equal(result.stale, true);
  assert.deepEqual(result.hosts, new Set([github, hn]));
  assert.deepEqual(result.sources.official.items, [article]);
  assert.equal(result.sources.gh.items[0].date, new Date(now).toISOString());
  assert.equal(result.sources.hn.items[0].date, new Date(now).toISOString());
});
