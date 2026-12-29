'use strict';

const {mkdir, readFile, rename, writeFile} = require('node:fs/promises');
const path = require('node:path');
const {fetchSource} = require('../sources.js');
const {keys, mergeItems, readFeed} = require('../feed.js');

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

  const jobs = await Promise.allSettled(keys.map(key => fetchSource(key, {now, fetchImpl, token})));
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
