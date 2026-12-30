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
  // Keep existing saved interest names and display order independent of match priority.
  const unclassified = '其他／未分類';
  const topicNames = Object.freeze([
    'AI Agent', '模型／LLM', 'Computer Vision', '開源工具', 'AI 工具', '研究技術', '產業動態',
    '社會與倫理', '資安與隱私', '開發實務', unclassified,
  ]);
  const categories = [
    ['AI Agent', /\b(agents?|agentic|autonomous(?![- ](?:driving|vehicles?|cars?))|multi[- ]?agents?|mcp|autogpt|model context protocol)\b|代理人|智能體|AI\s*代理|代理式\s*AI/i],
    ['模型／LLM', /\b(llms?|(?:language|ai|generative) models?|transformers?|(?:chat)?gpt[-\d.]*|llama|qwen|gemini|claude|deepseek|inference|reasoning models?|multimodal|rag)\b|語言模型|多模態|推論|AI\s*模型|生成式\s*AI|模型(?:訓練|部署|發布|龍頭)/i,
      /\b(?:openai|anthropic)\b.{0,48}\b(?:testing|releases?|launches?) (?:an? |new )?models?\b/i],
    ['Computer Vision', /\b(vision|image recognition|object detection|yolo|segmentation|text.to.image|image generation)\b|電腦視覺|影像辨識|圖片生成/i],
    ['資安與隱私', /\b(cyber[- ]?(?:attacks?|security|defen[cs]e|threats?)|(?:application|code|data|network)[- ]security|security (?:reviews?|audits?|breaches?|vulnerabilities)|privacy|surveillance|data (?:leaks?|breaches?)|vulnerability disclosure|phishing|ransomware|prompt injection|zero[- ]trust)\b|資安|隱私|個資|網路攻擊|資料外洩|安全漏洞/i,
      /\b(?:ai|artificial intelligence)\b.{0,56}\brecord(?:ing|s)? (?:our conversations|what we say)\b/i],
    ['社會與倫理', /\b(ai (?:slop|ethics|apocalypse|personhood|concerns|bias)|existential risk|sentient (?:ai|artificial intelligence)|human (?:judge?ment|sovereignty|oversight)|employment tribunals?|parliamentary speeches|job displacement|deepfakes?)\b|倫理|司法|法院|勞工權益|社會影響|工作權|深偽|深度偽造/i,
      /\b(?:(?:books about|consequences of|negative about|attitudes (?:toward|to)) (?:ai|artificial intelligence)|doomerism.{0,48}\bai)\b/i],
    ['產業動態', /\b(funding|acquisition|regulation|partnership|startups?|industry|compan(?:y|ies)|lawsuit|investments?|polic(?:y|ies)|chips?|data centers?|nvidia|copyright|ai (?:market|infrastructure|adoption)|(?:ai|ml)[- ]jobs|gpu commitments?|shopping deals?|tsmc|asics?)\b|融資|併購|合作|監管|法規|投資|晶片|資料中心|[台臺]積電|半導體|記憶體價格|上市|科技企業|AI\s*(?:產品|經濟|產業|沙皇|政策)/i,
      /\b((?:customers|businesses|enterprises) using ai|deploy(?:ing)? ai in|(?:openai|anthropic|ai) competitors?|hardware costs|traffic (?:away from|to) publishers)\b/i],
    ['AI 工具', /\b(tools?|apps?|assistants?|copilot|workflows?|image generator|video generator|chatbots?|codex|plugins?|coding|productivity|automation|editor|ai (?:chats?|coded|video api|prompts?|mode))\b|工具|助手|助理|工作流|應用程式|提示詞/i,
      /\bai(?:[- ]powered)? (?:pendants?|traffic lights?|wearables?)\b|\bai\b.{0,56}\beditable animations?\b|AI\s*(?:穿戴裝置|交通號誌|動畫生成)/i],
    ['研究技術', /\b(arxiv|research|world models?|papers?|benchmarks?|datasets?|preprint|training method|machine learning|deep learning|neural networks?|fine.tuning|quantization|embeddings?|retrieval|robotics|mlperf|gpus?|ai safety|safety cases|scientific (?:stagnation|discovery|progress))\b|論文|研究|訓練|深度學習|機器學習|資料集|機器人|實體\s*AI|具身智慧/i],
    ['開源工具', /\b(open[- ]source|repository|framework|library|sdk|github)\b|開源|套件/i],
    ['開發實務', /\b(programming languages?|software (?:development|engineering|with ai)|code reviews?|unit tests?|web servers?|unikernels?|os development|operating systems?|wrote an os|debugging|devops)\b|程式語言|軟體開發|程式碼審查|單元測試|作業系統|網頁伺服器/i],
  ];

  // Some HN headlines omit the subject. Limit editorial tags to the reviewed
  // article itself, never other posts with the same headline or domain.
  const reviewedTopics = new Map([
    ['https://openwisdom.substack.com/p/an-urgent-message-on-artificial-intelligence', '社會與倫理'],
    ['https://www.theguardian.com/technology/2026/dec/26/artificial-intelligence-economy', '產業動態'],
    ['https://www.theverge.com/ai-artificial-intelligence/1056947/narcissus-died-you-know', '社會與倫理'],
    ['https://www.theverge.com/ai-artificial-intelligence/1056752/metr-ai-conceal-tasks-research', '研究技術'],
    ['https://news.ycombinator.com/item?id=51096438', '社會與倫理'], // Generated books, not language design.
  ]);

  function matchedTopics(text) {
    const normalized = text.normalize('NFKC').replace(/[‐‑‒–—]/g, '-').replace(/_/g, ' ');
    return categories.filter(([, ...patterns]) => patterns.some(pattern => pattern.test(normalized)))
      .map(([name]) => name);
  }

  function classifyTags(text, fallback = unclassified) {
    const tags = matchedTopics(text);
    return tags.length ? tags : [fallback];
  }

  // Older snapshots put these UI strings into desc, which polluted search and exports.
  const placeholders = {
    gh: '此儲存庫沒有提供說明，請開啟原始專案檢查。',
    hn: 'Hacker News 技術社群貼文。搜尋 API 未提供外部新聞全文，請開啟原始來源閱讀及核對。',
  };
  // A UTF-16 cut through an emoji leaves a lone surrogate. That JSON value
  // cannot be written as UTF-8 by the translation job. Repair old snippets too.
  const cleanUnicode = text => text.replace(/[\uD800-\uDFFF]/gu, '');
  function snippet(text, limit) {
    // Older versions cut snippets exactly at the limit without indicating a cut.
    if (text.length < limit || (text.length === limit && /[.!?。！？…]$/.test(text))) {
      return cleanUnicode(text);
    }
    const head = cleanUnicode(text.slice(0, limit - 1));
    const end = /\w/.test(text[limit - 1]) ? head.replace(/\s+[\w'-]{1,28}$/, '') : head;
    return end.trimEnd() + '…';
  }
  function normalizeItem(item) {
    if (!item || !Object.hasOwn(sourceNames, item.source)) return item;
    const desc = item.desc === placeholders[item.source] ? '' :
      item.source === 'hn' ? snippet(item.desc, 240) : cleanUnicode(item.desc);
    if (item.release) {
      const body = snippet(item.release.desc, 500);
      if (body !== item.release.desc) item = {...item, release: {...item.release, desc: body}};
    }
    // Preserve custom categories in imported records. Re-evaluate standard
    // categories from original text so cached and newly collected items agree.
    if (item.tags?.length && item.category && !topicNames.includes(item.category)) {
      return {...item, desc, hasBody: !!desc};
    }
    const reviewed = reviewedTopics.get(item.url);
    const paper = item.source === 'research' ||
      /^https?:\/\/arxiv\.org\/(?:abs|pdf|html)\/\d{4}\.\d{4,5}(?:v\d+)?(?:\.pdf)?(?:[?#]|$)/i.test(item.url);
    const primary = paper ? '研究技術' : matchedTopics(item.title)[0];
    // A publisher's own product roundup has a clear context that a generic
    // "AI news" headline on a forum lacks. Prefer specific matches if present.
    const roundup = item.source === 'official' && /\b(?:ai (?:news|updates|launches)|announcements|roundup|recap)\b/i.test(item.title + ' ' + desc);
    const fallback = primary || (item.source === 'gh' ? '開源工具' : roundup ? '產業動態' : unclassified);
    let tags = classifyTags(item.title + ' ' + desc, fallback);
    if (primary && tags[0] !== primary) tags = [primary, ...tags.filter(t => t !== primary)];
    if (reviewed) tags = [reviewed];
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
    const prefix = repoUrl + '/releases/tag/';
    if (!r || !nonempty(r.tag) || !webUrl(r.url) || !r.url.startsWith(prefix)) return false;
    try {
      const url = new URL(r.url);
      if (!url.href.startsWith(prefix) || url.search || url.hash || decodeURIComponent(url.href.slice(prefix.length)) !== r.tag) return false;
    } catch {
      return false;
    }
    return nonempty(r.date) && Number.isFinite(Date.parse(r.date)) &&
      typeof r.title === 'string' && typeof r.desc === 'string' &&
      (r.zhBrief === undefined || typeof r.zhBrief === 'string') &&
      (r.zhSummary === undefined || typeof r.zhSummary === 'string');
  }

  function validLinkedArticle(p,x) {
    return x.source==='hn' && p && p.url===x.url && x.url!==x.discussion &&
      !x.desc.replace(/https?:\/\/\S+/g,'').trim() && isCount(p.checkedAt) &&
      ['ready','empty','pending','review','restricted','unsupported','oversize','unavailable'].includes(p.status) &&
      (p.title===undefined || (typeof p.title==='string' && p.title.length<=160)) &&
      Array.isArray(p.rows) && (p.status==='ready'?p.rows.length>0:!p.rows.length) &&
      p.rows.length<=2 && p.rows.every(row=>Array.isArray(row) && row.length===3 &&
        row.every(nonempty) && row[0].length<=42 && row[1].length<=1400 &&
        /\p{Script=Han}/u.test(row[1]) && row[2].length<=300);
  }

  function validPassages(p,key) {
    return ['hn','research','official'].includes(key) && p && isCount(p.count) &&
      Array.isArray(p.rows) && p.rows.length<=3 && p.rows.every(row=>
        Array.isArray(row) && row.length===3 && row.every(nonempty)) &&
      Array.isArray(p.comments) && p.comments.length<=(key==='hn'?2:0) &&
      p.comments.every(c=>c && typeof c.id==='string' && /^[1-9]\d*$/.test(c.id) &&
        nonempty(c.author) && nonempty(c.text) && nonempty(c.zh));
  }

  // Also used to validate persisted snapshots. Recency is checked separately.
  function validItem(x, key) {
    if (!x || x.source !== key || !nonempty(x.id) || !nonempty(x.title) ||
        typeof x.desc !== 'string' || !nonempty(x.category) || !nonempty(x.eventLabel) ||
        !nonempty(x.date) || !Number.isFinite(Date.parse(x.date)) ||
        !isCount(x.metric) || !isCount(x.comments) || !webUrl(x.url)) return false;
    if ((x.tags !== undefined && (!Array.isArray(x.tags) || !x.tags.every(nonempty))) ||
        (x.hasBody !== undefined && x.hasBody !== !!x.desc) ||
        (x.linkedArticle !== undefined && !validLinkedArticle(x.linkedArticle,x)) ||
        (x.passages !== undefined && !validPassages(x.passages,key)) ||
        (x.zhTitle !== undefined && typeof x.zhTitle !== 'string') ||
        (x.zhBrief !== undefined && typeof x.zhBrief !== 'string') ||
        (x.zhSummary !== undefined && typeof x.zhSummary !== 'string') ||
        (x.countMissing !== undefined && typeof x.countMissing !== 'boolean') ||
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
        (x.created === undefined || x.created === '' || (nonempty(x.created) && Number.isFinite(Date.parse(x.created)))) &&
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
      ...(!isCount(r.stargazers_count) && {countMissing: true}),
      eventLabel: r.pushed_at ? '最近推送' : '最近更新', origin: '公開 API',
    });
  }

  // Produce a short plain-text excerpt without requiring a DOM in Node.
  function storyText(raw, limit = 8192) {
    if (!nonempty(raw)) return '';
    const entities = {amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' '};
    const text = raw.slice(0, 8192).replace(/<\/?[a-z][\w:-]*(?:\s[^<>]*)?\/?>/gi, ' ')
      .replace(/&(amp|quot|apos|lt|gt|nbsp|#\d+|#x[\da-fA-F]+);/g, (match, code) => {
        if (code[0] !== '#') return entities[code];
        const n = code[1] === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
        return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : match;
      }).replace(/\s+/g, ' ').replace(/ ([.,!?。！？、，])/g, '$1').trim();
    return snippet(text, limit);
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
      desc: text,
      url: webUrl(r.url) ? r.url : thread, discussion: thread, date,
      metric: count(r.points), comments: count(r.num_comments),
      ...(!isCount(r.num_comments) && {countMissing: true}),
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

  const api = {fetchSource, validItem, sourceNames, topicNames, normalizeItem, classifyTags, storyText, publishers, validRelease};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.InsightSources = api;
})();
