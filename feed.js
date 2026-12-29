// The on-disk feed is shared by the collector and the static site.
(() => {
  'use strict';

  const inNode = typeof module !== 'undefined' && module.exports;
  const {validItem} = inNode ? require('./sources.js') : globalThis.InsightSources;
  const keys = ['gh', 'hn'];
  const windowMs = 14 * 86_400_000;
  const limit = 1500;
  const timestamp = value => Number.isSafeInteger(value) && value > 0;

  function readFeed(feed, now = Date.now()) {
    if (feed?.version !== 1 || !timestamp(feed.generatedAt) || feed.generatedAt > now + 300_000) {
      throw new Error('無法辨識蒐集時間或格式');
    }
    for (const key of keys) {
      const part = feed.sources?.[key];
      if (!part || !['ok', 'partial', 'failed'].includes(part.status) ||
          !(timestamp(part.ts) || part.ts === 0) || part.ts > feed.generatedAt ||
          (part.status !== 'failed' && part.ts !== feed.generatedAt) ||
          !Array.isArray(part.items) || part.items.length > limit ||
          (!part.items.length && part.status !== 'failed')) {
        throw new Error('來源資料不完整 ' + key);
      }
      const seen = new Set();
      for (const item of part.items) {
        if (!validItem(item, key) || seen.has(item.id) ||
            !timestamp(item.firstSeenAt) || item.firstSeenAt > part.ts ||
            Date.parse(item.date) > part.ts) {
          throw new Error('來源項目無效 ' + key);
        }
        seen.add(item.id);
      }
    }
    return feed;
  }

  // Browser refreshes never assign a firstSeenAt or count as a scheduled run.
  function mergeItems(oldItems, updates, now, collected = false) {
    const records = new Map(oldItems.map(x => [x.id, x]));
    for (const update of updates) {
      const previous = records.get(update.id);
      const firstSeenAt = previous?.firstSeenAt ?? update.firstSeenAt ?? (collected ? now : undefined);
      const latest = previous && Date.parse(previous.date) > Date.parse(update.date) ? previous : update;
      records.set(update.id, {...latest, firstSeenAt});
    }
    return [...records.values()]
      .filter(x => Date.parse(x.date) >= now - windowMs && Date.parse(x.date) <= now)
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
      .slice(0, limit);
  }

  const api = {keys, readFeed, mergeItems, windowMs};
  if (inNode) module.exports = api;
  else globalThis.InsightFeed = api;
})();
