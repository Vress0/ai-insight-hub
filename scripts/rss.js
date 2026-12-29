'use strict';

const {createHash} = require('node:crypto');
const {publishers, normalizeItem, storyText, validItem} = require('../sources.js');
const {windowMs} = require('../feed.js');

// Only RSS 2.0 from explicitly selected publishers. No credentials, redirects or full-page crawling.
const feeds = {
  official: ['https://openai.com/news/rss.xml', 'https://blog.google/innovation-and-ai/technology/ai/rss/'],
  research: ['https://rss.arxiv.org/rss/cs.AI'],
  tw: ['https://technews.tw/category/ai/feed/'],
};
const maxBytes = 8 * 1024 * 1024;

async function readXML(url, fetchImpl) {
  const response = await fetchImpl(url, {
    headers: {Accept: 'application/rss+xml, application/xml, text/xml'},
    signal: AbortSignal.timeout(20_000), redirect: 'error',
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  if (Number(response.headers?.get('content-length')) > maxBytes) throw new Error('RSS 過大');
  // Limit the decompressed payload too, even when the publisher sends a chunked response.
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > maxBytes) throw new Error('RSS 過大');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// Read only simple RSS text fields. No DTD, external entities, linked enclosures or HTML rendering.
function field(block, name) {
  const value = block.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'i'))?.[1] || '';
  return storyText(value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'))
    .replace(/<\/?[a-z][\w:-]*(?:\s[^<>]*)?\/?>/gi, ' ').replace(/\s+/g, ' ').trim();
}

function parseRSS(xml, key, sourceName, now) {
  // Some publishers append an XML cache comment after the closing rss element.
  xml = xml.replace(/<!--[\s\S]*?-->/g, '');
  if (!/<rss\b/i.test(xml) || !/<\/channel>\s*<\/rss>\s*$/i.test(xml) || /<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new Error('RSS 格式錯誤');
  }
  const items = [];
  const seen = new Set();
  let parsed = 0;
  for (const [, block] of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const title = field(block, 'title');
    const url = field(block, 'link');
    const ts = Date.parse(field(block, 'pubDate'));
    if (!title || !url || !Number.isFinite(ts)) continue;
    const paper = key === 'research';
    const type = field(block, 'arxiv:announce_type');
    const eventLabel = paper ? (/replace/i.test(type) ? '預印本修訂' : '預印本公告') :
      key === 'official' ? '官方公告' : '媒體報導';
    const desc = field(block, 'description').replace(/^arXiv:\S+\s+Announce Type:.*?Abstract:\s*/i, '');
    const id = key + '-' + createHash('sha256').update(url).digest('hex').slice(0, 20);
    const item = normalizeItem({
      id, source: key, sourceName, title, url, date: new Date(ts).toISOString(), eventLabel,
      desc: desc.length > 420 ? desc.slice(0, 419) + '…' : desc, metric: 0, comments: 0, origin: '公開 RSS',
    });
    if (!validItem(item, key)) continue;
    parsed++;
    if (ts <= now && ts >= now - windowMs && !seen.has(id)) {
      seen.add(id);
      items.push(item);
    }
    // Bound any one feed's share of a batch, including arXiv's large daily digest.
    if (items.length >= 25) break;
  }
  if (!parsed) throw new Error('RSS 沒有可辨識的項目');
  return items;
}

async function fetchRSS(key, {now, fetchImpl}) {
  const jobs = await Promise.allSettled(feeds[key].map(async url => {
    const xml = await readXML(url, fetchImpl);
    const host = new URL(url).hostname.replace(/^rss\./, '');
    return parseRSS(xml, key, publishers[key][host], now);
  }));
  const good = jobs.filter(job => job.status === 'fulfilled');
  if (!good.length) throw jobs[0].reason;
  return {items: good.flatMap(job => job.value), partial: good.length !== jobs.length};
}

module.exports = {fetchRSS};
