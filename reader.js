// Extract only quoted text. The Chinese labels and study prompts are UI copy.
(() => {
  'use strict';

  const clean = value => String(value || '').replace(/[\s\u00a0]+/g, ' ').trim();

  function excerpt(text, limit = 310) {
    text = clean(text);
    if (text.length <= limit) return text;
    const head = text.slice(0, limit);
    const stop = Math.max(head.lastIndexOf('. '), head.lastIndexOf('。'), head.lastIndexOf('；'));
    const sentence = stop > limit * .52 ? head.slice(0, stop + 1) : head.replace(/\s+\S*$/, '');
    return sentence.trim() + '…';
  }

  // Keep the sentence containing the evidence, even in multi-sentence README paragraphs.
  function evidenceExcerpt(text, pattern) {
    const lead = excerpt(text);
    if (!pattern || pattern.test(lead)) return lead;
    const offset = text.search(pattern);
    if (offset < 0) return lead;
    const before = text.slice(0, offset);
    const stop = Math.max(before.lastIndexOf('. '), before.lastIndexOf('。'));
    let start = Math.max(0, stop + 1, offset - 110);
    if (start > stop + 1) {
      const space = text.indexOf(' ', start);
      if (space >= 0 && space < offset) start = space + 1;
    }
    return (start ? '…' : '') + excerpt(text.slice(start), 309);
  }

  function commentList(children, plainText, limit = 10) {
    const queue = Array.isArray(children) ? children.slice() : [], out = [];
    for (let i = 0; i < queue.length && out.length < limit; i++) {
      const c = queue[i];
      if (!c) continue;
      if (Array.isArray(c.children)) queue.push(...c.children.slice(0,20));
      if (c.deleted || c.dead) continue;
      const text = plainText(c.text);
      if (!text || /^\[(dead|deleted)\]$/i.test(text)) continue;
      const id = /^[1-9]\d*$/.test(c.id) ? String(c.id) : '';
      out.push({id, author:String(c.author || '匿名'), text:text.length > 1600 ? text.slice(0,1599) + '…' : text});
    }
    return out;
  }

  function readmeUrl(path, owner, repo, basePath = '', image = false) {
    const raw = String(path || '').trim();
    if (!raw || /[\\\x00-\x1F]/.test(raw)) return '';
    try {
      if (/^https?:\/\//i.test(raw) || raw.startsWith('/')) {
        const u = new URL(raw,'https://github.com');
        if (u.username || u.password || (image && u.protocol !== 'https:')) return '';
        return u.href;
      }
      if (/^[a-z][a-z\d+.-]*:/i.test(raw)) return '';
      if (raw.startsWith('#')) return image ? '' : 'https://github.com/' + owner + '/' + repo + raw;
      const root = (image ? 'https://raw.githubusercontent.com/' : 'https://github.com/') +
        owner + '/' + repo + (image ? '/HEAD/' : '/blob/HEAD/');
      const folder = basePath.slice(0,basePath.lastIndexOf('/') + 1);
      const u = new URL(raw,root + folder);
      return u.href.startsWith(root) ? u.href : '';
    } catch { return ''; }
  }

  // A feed description often contains only the beginning of a longer passage.
  function overlaps(a, b) {
    const key = text => clean(text).toLowerCase().replace(/[.。…\s]+$/, '');
    const left = key(a), right = key(b);
    if (!left || !right) return false;
    return left === right || (Math.min(left.length, right.length) >= 32 &&
      (left.includes(right) || right.includes(left)));
  }

  function sentences(raw, section) {
    const result = [];
    for (const part of String(raw || '').split(/(?<=[.!?])(?<!\b(?:e\.g|i\.e|et al|vs|dr|mr|ms)\.)\s+|(?<=[。！？])\s*|\n+/i)) {
      const text = clean(part);
      if (text.length < (/\p{Script=Han}/u.test(text) ? 12 : 35) || text.length > 900 || /(?:…|\.{3})\]?$/.test(text)) continue;
      if (result.some(entry => overlaps(entry.text, text))) continue;
      result.push({text, section, index: result.length});
      if (result.length === 40) break;
    }
    return result;
  }

  const evidence = {
    what: /\b(?:is (?:a|an) |provides (?:a|an) |turns .{3,80} into |introduces? (?:a|an) |we present|we propose)|是(?:一個|一套|一款)|本文提出/i,
    why: /\b(?:solves?|problem|challenge|without (?:having|requiring|needing)|no longer need|instead of|rather than|reduces? (?:time|cost|effort|complexity)|avoids?|eliminates?|makes it easier to|unlike (?:other|traditional))|解決|困難|挑戰|減少|降低/i,
    how: /\b(?:architecture|under the hood|pipeline|algorithm|protocol|agent server|dependency graph|runtime|backend|rest api|graph execution|orchestrat(?:ion|es)|model inference|implemented (?:with|using)|our method)|演算法|架構|工作流程|實作方式|採用/i,
    where: /\b(?:use cases?|example applications?|used (?:for|in|to)|designed for|can (?:be used to|run on|deploy|automate)|integrates? with|workflows? (?:for|such as)|for example|for instance|run (?:locally|on a server|in the cloud))|應用於|適用於|可用來|使用情境/i,
    results: /\b(?:results?|experiments?|findings?|outperforms?|we show|we find)|實驗|結果|研究發現/i,
    limit: /\b(?:limitations?|constraints?|requires?|restricted|unsupported|only available|cannot)|限制|不支援|僅適用/i,
    change: /\b(?:added|introducing|announc(?:ed|ing)|released|now available|launched|improved|updated|fixed)|宣布|推出|發布|上線|開放|新增|更新|改善/i,
  };
  // A mention of existing results, an architecture or a requirement is not a
  // finding, method or limitation of this paper. Leave ambiguous text in the abstract.
  const researchEvidence = {
    what: /\b(?:we|this (?:paper|work)) (?:present|propose|introduce|develop)s?\b|本文提出/i,
    why: /\b(?:open problems?|challenge[sd]?|bottlenecks?|remain(?:s)? (?:difficult|unclear|unknown|unresolved))\b|困難|挑戰|瓶頸/i,
    how: /\b(?:our (?:method|approach|framework|algorithm)|we (?:use|employ|construct|implement|train|design))\b|我們採用|本研究採用/i,
    results: /\b(?:we (?:show|find|demonstrate|observe|report|achieve)|(?:experiments?|results?|findings?) (?:show|demonstrate|indicate|reveal)s?)\b|實驗結果|結果顯示|研究發現/i,
    limit: /\b(?:limitations? of (?:our|this)|our (?:method|approach|model) (?:requires|cannot|fails))\b|研究限制|本文限制/i,
  };
  const headings = {
    what: /overview|introduction|what is|about|description|簡介/i,
    why: /motivation|why|problem|challenge|rationale|benefits|動機/i,
    how: /architecture|how it works|technical design|implementation|internals|pipeline|algorithm|架構/i,
    where: /use cases|usage|integrations|applications|examples|deployment|workflows|用法/i,
  };
  // README paragraphs also include link directories, installation steps and
  // fragments introducing a code sample. Keep those in the full document.
  function readmeProse({text, section}) {
    if (/^(?:(?:contributing|contributors|sponsors?|licen[cs]e|support|bug reports?|troubleshooting|table of contents)\b|相關連結|目錄|授權)/i.test(section)) return false;
    if (/(?:[:：,，;；…]|\.{3}|[-–—|→])[\])）]?$/.test(text)) return false;
    if (/^(?:see |refer to |read (?:the|our) |for (?:more )?details|make sure |install |run |restart |click |npm |npx |pip |curl |請參閱|詳見)/i.test(text)) return false;
    if (/^.{1,55}\s[-–—]\s/.test(text) && (!/[.!?。！？]$/.test(text) || /^.{1,55}\s[-–—]\s(?:how |the journey|see |learn )/i.test(text))) return false;
    return !/^(?:https?:\/\/|[\x60$#>]|[^\p{L}\p{N}]*\p{Extended_Pictographic})/u.test(text);
  }
  const requirements = /\b(?:system requirements|prerequisites|runtime requirements)\b|系統需求|必要條件/i;
  const versionRequirement = /\b(?:or later|or newer|or higher|at least|minimum version)\b|以上版本|至少需要/i;
  function readmeEvidence(kind, entry) {
    const {text, section} = entry;
    const requirement = requirements.test(section);
    if (requirement) return kind === 'limit' && (versionRequirement.test(text) || evidence.limit.test(text));
    if (kind === 'limit') {
      // A command required for one optional step is not a project limitation.
      if (/\b(?:setup|installation|quick start|getting started|tutorial|example|proof it works)\b|安裝步驟|快速開始/i.test(section)) return false;
      if (/(?:\(|\b(?:which|that)\s+)requires?\b|\b(?:npm|npx|pip) install\b/i.test(text)) return false;
      return /\b(?:cannot|unsupported|only available|does not support|not supported|incompatible with|restricted to|limited to|requires? (?:at least|a minimum))\b|不支援|僅適用|目前無法/i.test(text) ||
        (/\blimitations?\b|限制/i.test(section) && evidence.limit.test(text));
    }
    if (kind === 'how') {
      // A component name or documentation link alone is not an explanation.
      const mechanism = /\b(?:uses?|using|runs?|implemented|built|calls?|manages?|executes?|stores?|dispatches?|generates?|processes?|receives?|hands?|sends?|retrieves?|combines?|consists?|orchestrates?|relies|writes?|is based on)\b|透過|運作|執行|實作|採用|使用/i;
      return (headings.how.test(section) || evidence.how.test(text)) && mechanism.test(text);
    }
    if (kind === 'where' && /\b(?:supports? multiple workflows?|when (?:a |the |your )?(?:new )?(?:session|project|build|workflow) starts?, )/i.test(text)) return true;
    return evidence[kind].test(text);
  }
  const topics = {
    gh: [['what','專案定位'],['why','解決的問題'],['how','技術做法'],['where','使用情境'],['limit','使用限制']],
    hn: [['what','貼文主旨'],['why','討論焦點'],['how','實作方式'],['where','應用例子']],
    research: [['why','研究問題'],['what','研究主張'],['how','研究方法'],['results','作者報告的結果'],['limit','研究限制']],
    official: [['change','更新內容'],['where','使用情境'],['limit','使用條件']],
    tw: [['change','事件摘錄'],['why','背景'],['where','應用例子']],
  };

  function select(item, entries, visible = []) {
    const topic = topics[item.source] || [];
    const used = new Set();
    const seen = [item.title, ...visible];
    const rows = [];
    const github = item.source === 'gh';
    const candidates = entries.filter(entry =>
      (!github || readmeProse(entry)) &&
      !/(?:read the docs|check out our|sign up|download now|install now|click here|join us|industry.leading|best in class|revolutionary|most powerful|state.of.the.art)/i.test(entry.text));
    for (const [kind, label] of topic) {
      const available = candidates.filter(e => !used.has(e.index) && !seen.some(t => overlaps(t, e.text)));
      const score = e => (headings[kind]?.test(e.section) ? 8 : 0) + (e.text.length <= 350 ? 2 : 0);
      const pattern = item.source === 'research' ? researchEvidence[kind] : evidence[kind];
      const matching = available.filter(e => github ? readmeEvidence(kind, e) : pattern.test(e.text));
      let best = matching.sort((a, b) => score(b) - score(a) || a.index - b.index)[0];
      // Reserve the fallback too. A later question must not reuse the opener.
      const opener = !best && kind === 'what' && item.source === 'hn';
      if (opener) best = available[0];
      if (!best) continue;
      used.add(best.index);
      seen.push(best.text);
      const prerequisite = github && kind === 'limit' && requirements.test(best.section);
      rows.push({kind, label: opener ? '貼文開頭' : prerequisite ? '執行需求' : label,
        text: evidenceExcerpt(best.text, pattern), source: best.section});
    }
    return rows;
  }

  // Questions, never claims about an item's quality or performance.
  function studyPrompt(item, text) {
    if (!clean(text)) return '';
    if (item.source === 'research') return '找出論文的比較基準、測試資料和限制。換一組資料，結論還成立嗎？';
    if (item.source === 'official') return '核對公告的適用版本、開放時間與使用條件，哪些改變會影響你的工作流程？';
    if (item.source === 'tw') return '找出報導引用的第一手來源。哪些資訊已經確認，哪些還是預期？';
    if (item.source === 'hn') return '從討論中挑一個可以驗證的說法，對照原始資料，記下支持或反對的證據。';
    if (item.source !== 'gh') return '';
    if (item.release) return '對照新舊版本說明，哪些變更需要調整現有程式或重新測試？';
    const subject = item.title + ' ' + text.slice(0, 1250);
    const examples = [
      [/\b(?:agentic|agents?|autogpt|openhands|mcp)\b/i, '挑一個實際任務，列出代理會用到的工具、需要的權限，以及哪些步驟應保留人工確認。'],
      [/\b(?:roadmap|courses?|tutorials?|lessons?|learning path)\b|課程|教程/i, '從教材選一個主題，列出要先懂的概念，再設計一個能檢查自己是否學會的小練習。'],
      [/\b(?:retrieval|rag|vector search|embeddings?)\b/i, '用三個知道答案的問題檢查檢索結果，看看哪一段文件真正支持回答。'],
      [/\b(?:computer vision|detection|segmentation|yolo|image recognition)\b/i, '選一組不同光線或角度的影像，記錄哪一種情況最容易判斷錯誤。'],
      [/\b(?:notebooks?|jupyter|marimo)\b/i, '找出範例的資料來源與運算順序，從頭執行和逐段修改會得到相同結果嗎？'],
      [/\b(?:inference|model training|transformer|fine.tuning|model quantization)\b/i, '從文件找出模型的輸入與輸出，並記下比較速度、記憶體用量與結果品質時要固定的條件。'],
    ];
    return examples.find(([rule]) => rule.test(subject))?.[1] || '';
  }

  // Pairs are stored together. A translated line must never be paired with
  // the current document by position, since maintainers can reorder sections.
  function translatedReadme(item, catalog) {
    if (item.source !== 'gh') return;
    const edited = catalog?.[item.id];
    for (const record of [edited, item.readme]) {
      if (!record || record.repo !== item.title || !Array.isArray(record.rows)) continue;
      const rows = record.rows.filter(row => Array.isArray(row) && row.length === 3 &&
        row.every(s => typeof s === 'string' && s.trim() && s.length <= 1200) &&
        row[0].length <= 36 && /\p{Script=Han}/u.test(row[1])).slice(0, 3);
      if (rows.length) return {rows, automatic: record !== edited};
    }
  }

  const api = {clean, excerpt, overlaps, sentences, select, studyPrompt, commentList, readmeUrl, translatedReadme};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.InsightReader = api;
})();
