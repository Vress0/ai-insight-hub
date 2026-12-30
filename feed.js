// The on-disk feed is shared by the collector and the static site.
(() => {
  'use strict';

  const inNode = typeof module !== 'undefined' && module.exports;
  const {validItem, normalizeItem, sourceNames, publishers} = inNode ? require('./sources.js') : globalThis.InsightSources;
  const keys = Object.keys(sourceNames);
  const day = 86_400_000;
  const windowMs = 14 * day;
  const limit = 1500;
  const timestamp = value => Number.isSafeInteger(value) && value > 0;

  function readFeed(feed, now = Date.now(), {allowPartial = false} = {}) {
    if (feed?.version !== 1 || !timestamp(feed.generatedAt) || feed.generatedAt > now + 300_000) {
      throw new Error('無法辨識蒐集時間或格式');
    }
    const sources = {};
    let valid = 0;
    for (const key of keys) {
      const part = feed.sources?.[key];
      // v1 snapshots predate the scheduled RSS sources.
      if (part === undefined && Object.hasOwn(publishers, key)) continue;
      try {
        validatePart(part, key, feed.generatedAt);
        sources[key] = part;
        valid++;
      } catch (error) {
        // The collector always rejects a broken file. The browser can still
        // display healthy sources and recover the failed one from local data.
        if (!allowPartial) throw error;
        sources[key] = {status: 'failed', ts: 0, items: []};
      }
    }
    if (!valid) throw new Error('沒有可辨識的來源');
    return allowPartial ? {...feed, sources} : feed;
  }

  function validatePart(part, key, generatedAt) {
    if (!part || !['ok', 'partial', 'failed'].includes(part.status) ||
        !(timestamp(part.ts) || part.ts === 0) || part.ts > generatedAt ||
        (part.status !== 'failed' && part.ts !== generatedAt) ||
        !Array.isArray(part.items) || part.items.length > limit ||
        (!part.items.length && !Object.hasOwn(publishers, key) && part.status !== 'failed')) {
      throw new Error('來源資料不完整 ' + key);
    }
    const seen = new Set();
    for (const item of part.items) {
      if (!validItem(item, key) || seen.has(item.id) ||
          !timestamp(item.firstSeenAt) || item.firstSeenAt > part.ts ||
          Date.parse(item.date) > part.ts || item.observedAt > part.ts || item.linkedArticle?.checkedAt > part.ts ||
          item.trend?.some(([ts]) => ts > part.ts) || Date.parse(item.release?.date) > part.ts) {
        throw new Error('來源項目無效 ' + key);
      }
      seen.add(item.id);
    }
  }

  // Compare real observations, never the age of a repository push or a cached page view.
  function observe(item, previous, now) {
    const gh = item.source === 'gh';
    if (!gh && item.source !== 'hn') return;
    if (item.countMissing) {
      // Missing counts are not real zeroes. Keep the last dated sample, if any.
      if (previous?.observedAt) {
        if (gh) item.metric = previous.metric;
        else item.comments = previous.comments;
        item.observedAt = previous.observedAt;
        if (previous.trend) item.trend = previous.trend;
        delete item.countMissing;
      }
      return;
    }
    const metric = gh ? item.metric : item.comments;
    const samples = (previous?.trend || []).filter(([ts]) => ts >= now - day && ts < now);
    // Keep the oldest baseline even when a burst of manual runs happens within one day.
    if (samples.length > 5) samples.splice(1, samples.length - 5);
    item.observedAt = now;
    item.trend = [...samples, [now, metric]];
  }

  function retained(item, now) {
    const copy = {...normalizeItem(item)};
    if (copy.release && Date.parse(copy.release.date) < now - windowMs) delete copy.release;
    if (copy.source === 'gh' || copy.source === 'hn') {
      // A retained record may have missed several collections. Rebase on the
      // oldest sample that is still in the window, not its previous baseline.
      delete copy.starGain;
      delete copy.starGainSince;
      delete copy.commentGain;
      delete copy.commentGainSince;
      if (copy.trend) {
        copy.trend = copy.trend.filter(([ts]) => ts >= now - day && ts <= now);
        const first = copy.trend[0], last = copy.trend.at(-1);
        if (first && last[0] === copy.observedAt && last[0] > first[0]) {
          const gain = copy.source === 'gh' ? 'starGain' : 'commentGain';
          copy[gain] = Math.max(0, last[1] - first[1]);
          copy[gain + 'Since'] = first[0];
        }
      }
    }
    return copy;
  }

  // Browser refreshes never assign a firstSeenAt or count as a scheduled run.
  function mergeItems(oldItems, updates, now, collected = false, live = false) {
    const records = new Map(oldItems.map(x => [x.id, x]));
    for (const update of updates) {
      const previous = records.get(update.id);
      const firstSeenAt = previous?.firstSeenAt ?? update.firstSeenAt ?? (collected ? now : undefined);
      if (previous && Date.parse(previous.date) > Date.parse(update.date)) continue;
      const item = {...update, firstSeenAt};
      if (previous && previous.title === item.title && previous.url === item.url) {
        if (previous.release && !item.release) item.release = previous.release;
        // A README excerpt and its translation are a snapshot of the same passage.
        if (previous.readme && !item.readme) item.readme = previous.readme;
        if (previous.linkedArticle && !item.linkedArticle && item.desc===previous.desc)
          item.linkedArticle=previous.linkedArticle;
        if (previous.passages && !item.passages && item.desc===previous.desc) item.passages=previous.passages;
        if (previous.zhBrief && !item.zhBrief && item.desc === previous.desc) item.zhBrief = previous.zhBrief;
        // Fresh release notes can arrive before the next translation pass. Reuse
        // only the matching version and never overwrite a newer rendering.
        if (item.release && item.release.url === previous.release?.url &&
            item.release.desc === previous.release.desc && !item.release.zhBrief && !item.release.zhSummary) {
          if (previous.release.zhBrief) item.release = {...item.release, zhBrief: previous.release.zhBrief};
          else if (previous.release.zhSummary) item.release = {...item.release, zhSummary: previous.release.zhSummary};
        }
        if (previous.zhTitle && !item.zhTitle) item.zhTitle = previous.zhTitle;
        if (previous.desc === item.desc && previous.zhSummary && !item.zhSummary) item.zhSummary = previous.zhSummary;
      }
      if (collected || live) observe(item, previous, now);
      records.set(update.id, item);
    }
    return [...records.values()]
      .filter(x => Date.parse(x.date) >= now - windowMs && Date.parse(x.date) <= now)
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
      .slice(0, limit)
      .map(item => retained(item, now));
  }

  const api = {keys, readFeed, mergeItems, windowMs};
  if (inNode) module.exports = api;
  else globalThis.InsightFeed = api;
})();
