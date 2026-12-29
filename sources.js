// Shared by the scheduled collector (Node) and the browser's manual refresh.
(() => {
  'use strict';

  const DAY = 86_400_000;
  const sourceNames = {
    gh: 'GitHub', hn: 'Hacker News', official: '官方公告', research: '研究論文', tw: '台灣科技新聞',
  };
  // Only scheduled collection reads these publishers. Browser refresh never bypasses CORS.
  const publishers = {
    official: {'openai.com': 'OpenAI', 'blog.google': 'Google AI'},
    research: {'arxiv.org': 'arXiv'},
    tw: {'technews.tw': 'TechNews 科技新報'},
  };
  const PAGE_SIZE = 70;
  const HN_QUERIES = ['artificial intelligence', 'LLM', 'AI agent'];
  const AI_TERMS = /\b(ai|artificial intelligence|machine learning|deep learning|agentic|llms?|gpt|chatgpt|openai|claude|gemini|qwen|llama|diffusion|transformers?|neural|pytorch|hugging face|computer vision|rag|model context protocol|mcp)\b/i;
  const categories = [
    ['AI Agent', /\b(agents?|agentic|autonomous|multi[- ]?agents?|mcp|autogpt|model context protocol)\b|代理人|智能體/i],
    ['模型／LLM', /\b(llms?|language models?|transformers?|(?:chat)?gpt[-\d.]*|llama|qwen|gemini|claude|deepseek|inference|reasoning models?|multimodal|rag)\b|語言模型|多模態|推論/i],
    ['Computer Vision', /\b(vision|image recognition|object detection|yolo|segmentation|text.to.image|image generation)\b|電腦視覺|影像辨識|圖片生成/i],
    ['產業動態', /\b(funding|acquisition|regulation|partnership|startups?|industry|company|lawsuit|investments?|polic(?:y|ies)|chips?|data centers?|nvidia|copyright)\b|融資|併購|合作|監管|法規|投資|晶片|資料中心/i],
    ['AI 工具', /\b(tools?|apps?|assistants?|copilot|workflows?|image generator|video generator|chatbots?|codex|plugins?|coding|productivity|automation|editor)\b|工具|助手|助理|工作流|應用程式/i],
    ['研究技術', /\b(arxiv|research|papers?|benchmarks?|datasets?|preprint|training method|machine learning|deep learning|neural networks?|fine.tuning|quantization|embeddings?|retrieval)\b|論文|研究|訓練|深度學習|機器學習|資料集/i],
    ['開源工具', /\b(open[- ]source|repository|framework|library|sdk|github)\b|開源|套件/i],
  ];

  function classifyTags(text, fallback = '其他／未分類') {
    const tags = categories.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
    if (!tags.length) tags.push(fallback);
    return tags;
  }

  // Older snapshots put these UI strings into desc, which polluted search and exports.
  const placeholders = {
    gh: '此儲存庫沒有提供說明，請開啟原始專案檢查。',
    hn: 'Hacker News 技術社群貼文。搜尋 API 未提供外部新聞全文，請開啟原始來源閱讀及核對。',
  };
  function normalizeItem(item) {
    if (!item || !Object.hasOwn(sourceNames, item.source)) return item;
    const desc = item.desc === placeholders[item.source] ? '' : item.desc;
    if (desc === item.desc && item.hasBody === !!desc && item.tags?.length) return item;
    const fallback = {gh: '開源工具', research: '研究技術'}[item.source];
    let tags = classifyTags(item.title + ' ' + desc, fallback);
    if (item.source === 'research') tags = ['研究技術', ...tags.filter(t => t !== '研究技術')];
    return {...item, desc, hasBody: !!desc, tags, category: tags[0]};
  }

  const nonempty = value => typeof value === 'string' && value.trim().length > 0;
  const isCount = value => Number.isSafeInteger(value) && value >= 0;
  const count = value => isCount(value) ? value : 0;
  const discussion = id => 'https://news.ycombinator.com/item?id=' + id;

  function webUrl(value) {
    if (!nonempty(value) || !/^https?:\/\//i.test(value)) return false;
    try {
      const url = new URL(value);
      return !url.username && !url.password;
    } catch {
      return false;
    }
  }

  function validRelease(r, repoUrl) {
    return !!r && nonempty(r.tag) && webUrl(r.url) && r.url.startsWith(repoUrl + '/releases/tag/') &&
      nonempty(r.date) && Number.isFinite(Date.parse(r.date)) &&
      typeof r.title === 'string' && typeof r.desc === 'string' &&
      (r.zhBrief === undefined || typeof r.zhBrief === 'string') &&
      (r.zhSummary === undefined || typeof r.zhSummary === 'string');
  }

  // Also used to validate persisted snapshots. Recency is checked separately.
  function validItem(x, key) {
    if (!x || x.source !== key || !nonempty(x.id) || !nonempty(x.title) ||
        typeof x.desc !== 'string' || !nonempty(x.category) || !nonempty(x.eventLabel) ||
        !nonempty(x.date) || !Number.isFinite(Date.parse(x.date)) ||
        !isCount(x.metric) || !isCount(x.comments) || !webUrl(x.url)) return false;
    if ((x.tags !== undefined && (!Array.isArray(x.tags) || !x.tags.every(nonempty))) ||
        (x.hasBody !== undefined && x.hasBody !== !!x.desc) ||
        (x.zhTitle !== undefined && typeof x.zhTitle !== 'string') ||
        (x.zhBrief !== undefined && typeof x.zhBrief !== 'string') ||
        (x.zhSummary !== undefined && typeof x.zhSummary !== 'string') ||
        (x.observedAt !== undefined && !isCount(x.observedAt)) ||
        (x.trend !== undefined && (!Array.isArray(x.trend) || x.trend.length > 6 ||
          !x.trend.every(p => Array.isArray(p) && p.length === 2 && p.every(isCount))))) return false;
    for (const name of ['starGain', 'commentGain']) {
      if ((x[name] !== undefined || x[name+'Since'] !== undefined) &&
          !(isCount(x[name]) && isCount(x[name+'Since']) && x[name+'Since'] < x.observedAt)) return false;
    }
    if (x.release !== undefined && (key !== 'gh' || !validRelease(x.release, x.url))) return false;
    if (key === 'gh') {
      return /^gh-[1-9]\d*$/.test(x.id) && x.sourceName === 'GitHub' &&
        /^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/.test(x.title) && x.url === 'https://github.com/' + x.title &&
        (x.lang === undefined || typeof x.lang === 'string');
    }
    if (Object.hasOwn(publishers, key)) {
      const url = new URL(x.url);
      return url.protocol === 'https:' && !url.port &&
        Object.hasOwn(publishers[key], url.hostname) && publishers[key][url.hostname] === x.sourceName &&
        x.id.startsWith(key + '-') && /^[a-f0-9]{20}$/.test(x.id.slice(key.length + 1));
    }
    return key === 'hn' && /^hn-[1-9]\d*$/.test(x.id) && x.sourceName === 'Hacker News' &&
      x.discussion === discussion(x.id.slice(3));
  }

  function ghRecord(r) {
    // Authenticated repository searches must never publish private data.
    if (!r || r.private || (r.visibility && r.visibility !== 'public') ||
        r.archived || r.disabled || !Number.isSafeInteger(r.id) || !nonempty(r.full_name)) return null;
    const desc = nonempty(r.description) ? r.description.trim() : '';
    return normalizeItem({
      id: 'gh-' + r.id, source: 'gh', sourceName: 'GitHub', title: r.full_name,
      desc,
      url: r.html_url, date: r.pushed_at || r.updated_at || r.created_at, created: r.created_at || '',
      metric: count(r.stargazers_count), comments: 0, lang: r.language || '',
      eventLabel: r.pushed_at ? '最近推送' : '最近更新', origin: '公開 API',
    });
  }

  // Produce a short plain-text excerpt without requiring a DOM in Node.
  function storyText(raw) {
    if (!nonempty(raw)) return '';
    const entities = {amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' '};
    return raw.slice(0, 8192).replace(/<[^>]*>/g, ' ')
      .replace(/&(amp|quot|apos|lt|gt|nbsp|#\d+|#x[\da-fA-F]+);/g, (match, code) => {
        if (code[0] !== '#') return entities[code];
        const n = code[1] === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : match;
      }).replace(/\s+/g, ' ').replace(/ ([.,!?。！？、，])/g, '$1').trim();
  }

  function hnRecord(r) {
    if (!nonempty(r?.objectID) || !/^[1-9]\d*$/.test(r.objectID) || !nonempty(r.title)) return null;
    const title = r.title.trim();
    const text = storyText(r.story_text);
    if (!AI_TERMS.test(title + ' ' + text)) return null;
    const posted = new Date(Number.isSafeInteger(r.created_at_i) ? r.created_at_i * 1000 : NaN);
    const date = r.created_at || (Number.isFinite(posted.getTime()) ? posted.toISOString() : '');
    const thread = discussion(r.objectID);
    return normalizeItem({
      id: 'hn-' + r.objectID, source: 'hn', sourceName: 'Hacker News', title,
      desc: text.slice(0, 240),
      url: webUrl(r.url) ? r.url : thread, discussion: thread, date,
      metric: count(r.points), comments: count(r.num_comments),
      eventLabel: '貼文發布', origin: '公開 API',
    });
  }

  async function fetchSource(key, {now = Date.now(), fetchImpl = globalThis.fetch, token = '', scheduled = false} = {}) {
    const cutoff = now - 14 * DAY;
    async function request(url, headers = {}) {
      const response = await fetchImpl(url, {
        headers, signal: AbortSignal.timeout(15_000), redirect: 'error',
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.json();
    }

    let requests;
    if (key === 'gh') {
      const since = new Date(cutoff).toISOString().slice(0, 10);
      const base = ' is:public archived:false stars:>=5 pushed:>=' + since;
      const headers = {Accept: 'application/vnd.github+json'};
      if (token) headers.Authorization = 'Bearer ' + token;
      // A recently updated page alone can cover as little as an hour.
      const queries = [['artificial-intelligence', 'updated'], ['artificial-intelligence', 'stars']];
      if (scheduled) queries.push(['llm', 'stars'], ['ai-agents', 'stars']);
      requests = queries.map(async ([topic, sort]) => {
        const q = 'topic:' + topic + base + (sort === 'stars' ? ' created:>=' + since : '');
        const params = new URLSearchParams({q, sort, order: 'desc', per_page: PAGE_SIZE});
        const data = await request('https://api.github.com/search/repositories?' + params, headers);
        if (!Array.isArray(data?.items)) throw new Error('GitHub 回應格式錯誤');
        return {rows: data.items.slice(0, PAGE_SIZE).map(ghRecord), partial: data.incomplete_results === true};
      });
    } else if (key === 'hn') {
      requests = HN_QUERIES.map(async query => {
        const params = new URLSearchParams({
          query, tags: 'story', numericFilters: 'created_at_i>=' + Math.floor(cutoff / 1000),
          hitsPerPage: PAGE_SIZE,
        });
        const data = await request('https://hn.algolia.com/api/v1/search_by_date?' + params);
        if (!Array.isArray(data?.hits)) throw new Error('Hacker News 回應格式錯誤');
        return {rows: data.hits.slice(0, PAGE_SIZE).map(hnRecord)};
      });
    } else {
      throw new Error('未知的資料來源');
    }

    const results = await Promise.allSettled(requests);
    const successes = results.filter(result => result.status === 'fulfilled');
    if (!successes.length) throw results[0].reason;
    const rows = successes.flatMap(result => result.value.rows);
    const partial = results.some(result => result.status === 'rejected' || result.value.partial);
    const seen = new Set();
    const items = rows.filter(item => {
      if (!validItem(item, key) || seen.has(item.id)) return false;
      const time = Date.parse(item.date);
      if (time < cutoff || time > now) return false;
      seen.add(item.id);
      return true;
    });
    if (!items.length) throw new Error('沒有可用的近 14 天資料');
    return {items, partial};
  }

  const api = {fetchSource, validItem, sourceNames, normalizeItem, classifyTags, storyText, publishers, validRelease};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.InsightSources = api;
})();
