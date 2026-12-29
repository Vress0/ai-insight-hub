'use strict';

const {mkdir, readFile, rename, writeFile} = require('node:fs/promises');
const path = require('node:path');
const {fetchSource, publishers, validRelease, storyText} = require('../sources.js');
const {keys, mergeItems, readFeed, windowMs} = require('../feed.js');
const {fetchRSS} = require('./rss.js');

// Optional enrichment, limited to eight repositories actually returned by this batch.
// A successful search remains usable when releases are unavailable or throttled.
async function addReleases(items, {fetchImpl, token, now}) {
  const targets = items.filter(x => x.observedAt === now)
    .sort((a, b) => b.metric - a.metric).slice(0, 8);
  const headers = {Accept: 'application/vnd.github+json'};
  if (token) headers.Authorization = 'Bearer ' + token;
  for (const item of targets) {
    try {
      const response = await fetchImpl('https://api.github.com/repos/' + item.title + '/releases/latest', {
        headers, signal: AbortSignal.timeout(8000), redirect: 'error',
      });
      if ([403, 429].includes(response.status)) break;
      if (response.status === 404) delete item.release;
      if (!response.ok) continue;
      const release = await response.json();
      if (!release || release.draft || release.prerelease) continue;
      const data = {
        tag: release.tag_name, url: release.html_url, date: release.published_at,
        title: storyText(release.name), desc: storyText(release.body, 500),
      };
      const ts = Date.parse(data.date);
      const prior = item.release;
      if (prior?.url === data.url && prior?.desc === data.desc && prior?.title === data.title) {
        if (prior.zhSummary) data.zhSummary = prior.zhSummary;
        if (prior.zhBrief) data.zhBrief = prior.zhBrief;
      }
      if (validRelease(data, item.url) && ts <= now && ts >= now - windowMs) item.release = data;
    } catch {
      // Retain any previously verified release within the 14-day window.
    }
  }
}

async function collect({file = path.join(__dirname, '../data/feed.json'),
                        now = Date.now(), fetchImpl = globalThis.fetch, token = ''} = {}) {
  let previous;
  try {
    previous = readFeed(JSON.parse(await readFile(file, 'utf8')), now);
  } catch (error) {
    // An unreadable feed is not a first run. Preserve it for inspection.
    if (error.code !== 'ENOENT') throw error;
  }
  if (previous?.generatedAt > now) throw new Error('現有資料較新，取消覆寫');

  const jobs = await Promise.allSettled(keys.map(key => Object.hasOwn(publishers, key)
    ? fetchRSS(key, {now, fetchImpl})
    : fetchSource(key, {now, fetchImpl, token, scheduled: true})));
  const sources = {};
  for (const [index, key] of keys.entries()) {
    const result = jobs[index];
    const prior = previous?.sources[key];
    const failed = result.status === 'rejected';
    const status = failed ? 'failed' : result.value.partial ? 'partial' : 'ok';
    sources[key] = {
      status,
      ts: failed ? prior?.ts ?? 0 : now,
      items: mergeItems(prior?.items ?? [], failed ? [] : result.value.items, now, true),
    };
  }
  if (jobs.every(job => job.status === 'rejected')) {
    throw new Error('全部來源失敗，保留原始檔案。' + jobs.map(job => job.reason.message).join(' / '));
  }
  if (sources.gh.status !== 'failed') await addReleases(sources.gh.items, {fetchImpl, token, now});
  const feed = readFeed({version: 1, generatedAt: now, sources}, now);
  await mkdir(path.dirname(file), {recursive: true});
  const temporary = file + '.' + process.pid + '.tmp';
  await writeFile(temporary, JSON.stringify(feed) + '\n');
  await rename(temporary, file);
  return feed;
}

if (require.main === module) {
  collect({token: process.env.GITHUB_TOKEN}).then(feed => {
    console.log(new Date(feed.generatedAt).toISOString());
    for (const [key, part] of Object.entries(feed.sources)) {
      const added = part.items.filter(x => x.firstSeenAt === feed.generatedAt).length;
      const warning = part.status === 'ok' ? '' : '::warning::';
      console.log(warning + key + ' ' + part.status + ' 新增 ' + added + ' 筆，共 ' + part.items.length + ' 筆');
    }
  }).catch(error => {
    console.error('蒐集失敗', error.message);
    process.exitCode = 1;
  });
}

module.exports = {collect};
