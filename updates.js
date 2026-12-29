// Snapshot first. Query stale or missing sources without changing the shared snapshot.
(() => {
  'use strict';

  const inNode = typeof module !== 'undefined' && module.exports;
  const {keys, mergeItems, readFeed} = inNode ? require('./feed.js') : globalThis.InsightFeed;
  const {validItem, fetchSource, publishers} = inNode ? require('./sources.js') : globalThis.InsightSources;
  const staleAfter = 8 * 60 * 60 * 1000;
  const cacheFor = 15 * 60 * 1000;

  function feedURL(location) {
    if (location.protocol === 'file:') return null;
    if (location.hostname.endsWith('.github.io')) {
      const owner = location.hostname.split('.')[0];
      const repo = location.pathname.split('/')[1];
      return 'https://raw.githubusercontent.com/' + owner + '/' + repo + '/insight-data/feed.json';
    }
    return './data/feed.json';
  }

  function fromCache(cached, now = Date.now()) {
    const sources = {};
    for (const key of keys) {
      const entry = cached?.sources?.[key];
      const usable = Array.isArray(entry?.items) && Number.isSafeInteger(entry.ts) &&
        entry.ts > 0 && entry.ts <= now + 300_000;
      const items = usable ? mergeItems([], entry.items.filter(x => validItem(x, key)), now) : [];
      sources[key] = {items, ts: items.length ? entry.ts : 0, via: 'cache', partial: !!entry?.partial};
    }
    return sources;
  }

  function combine(part, previous, now) {
    // A newer collection time does not mean every article was re-observed.
    // Preserve live-only discoveries and fresher readings of missed records,
    // but let the scheduled version supply firstSeenAt and editorial content.
    const scheduled = new Map(part.items.map(item => [item.id, item]));
    const extras = [];
    for (const cached of previous.items) {
      const item = scheduled.get(cached.id);
      if (!item) {
        if (!cached.firstSeenAt || previous.ts > part.ts) extras.push(cached);
        continue;
      }
      if ((cached.observedAt ?? previous.ts) <= (item.observedAt ?? part.ts)) continue;
      if (cached.title === item.title && cached.url === item.url &&
          cached.desc === item.desc && cached.date === item.date) {
        extras.push({...item, metric: cached.metric, comments: cached.comments,
          observedAt: cached.observedAt, trend: cached.trend});
      } else {
        extras.push(cached);
      }
    }
    return mergeItems(part.items, extras, now);
  }

  async function readSnapshot(url, fetchImpl, now, headers={}) {
    try {
      const response=await fetchImpl(url, {headers, cache:'no-store', signal:AbortSignal.timeout(8000)});
      if (response.ok) return readFeed(await response.json(), now, {allowPartial:true});
    } catch {
      // A missing or incompatible snapshot must not prevent live access.
    }
  }

  async function update({url, prior = {}, priorGeneratedAt, force = false, fetchImpl = globalThis.fetch, now = Date.now()}) {
    let feed, feedFallback=false;
    if (url) {
      // GitHub Raw can serve the same cached revision even with a new query.
      // Reserve the rate-limited Contents API for explicit refresh or a known rollback.
      const repo=url.match(/^https:\/\/raw\.githubusercontent\.com\/([\w.-]+\/[\w.-]+)\/insight-data\/feed\.json$/);
      if (!force || !repo) feed=await readSnapshot(url,fetchImpl,now);
      if (repo && (force || (feed && priorGeneratedAt>feed.generatedAt))) {
        const target='https://api.github.com/repos/'+repo[1]+'/contents/feed.json?ref=insight-data';
        const latest=await readSnapshot(target,fetchImpl,now,{Accept:'application/vnd.github.raw+json'});
        if (latest && (!feed || latest.generatedAt>=feed.generatedAt)) feed=latest;
        if (!latest || latest.generatedAt<priorGeneratedAt) {
          feedFallback=true;
          if (force) {
            const raw=await readSnapshot(url,fetchImpl,now);
            if (raw && (!feed || raw.generatedAt>feed.generatedAt)) feed=raw;
          }
        }
      }
    }

    const stale = !!feed && now - feed.generatedAt > staleAfter;
    const sources = {};
    await Promise.all(keys.map(async key => {
      const part = feed?.sources[key];
      const previous = prior[key] || {items: [], ts: 0, partial: false};
      let current = {...previous, items: mergeItems([], previous.items, now), via: 'cache', error: false};
      if (part) {
        const newer = previous.ts > part.ts;
        current = {
          items: combine(part, previous, now),
          ts: Math.max(part.ts, previous.ts),
          via: newer ? 'cache' : 'feed',
          partial: part.status !== 'ok' || (newer && previous.partial),
        };
      }
      if (Object.hasOwn(publishers, key)) {
        // RSS publishers are fetched by the scheduled collector only, not by every visitor.
        if (!part) current.partial = true;
        sources[key] = current;
        return;
      }
      const needsLive = !part || stale || part.status !== 'ok' || !current.items.length;
      const recentCache = current.via === 'cache' && now - current.ts < cacheFor && current.items.length;
      if (force || (needsLive && !recentCache)) {
        try {
          const {items, partial} = await fetchSource(key, {now, fetchImpl});
          current = {items: mergeItems(current.items, items, now, false, true), ts: now, via: 'live', partial};
        } catch {
          current.error = true;
        }
      }
      sources[key] = current;
    }));
    return {sources, generatedAt: feed?.generatedAt, stale, feedFallback,
      statuses: Object.fromEntries(keys.map(k => [k, feed?.sources[k]?.status]))};
  }

  const api = {feedURL, fromCache, update, staleAfter};
  if (inNode) module.exports = api;
  else globalThis.InsightUpdates = api;
})();
