'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const {fetchSource, validItem, normalizeItem, storyText, classifyTags, topicNames} = require('../sources.js');
const {fetchRSS} = require('../scripts/rss.js');

const now = Date.parse('2026-05-20T12:00:00Z');
const date = '2026-05-20T11:00:00Z';
const repo = {
  id: 12, full_name: 'research/agents', html_url: 'https://github.com/research/agents',
  description: 'Open source agent framework', pushed_at: date, created_at: '2024-01-01T00:00:00Z',
  language: 'Python', stargazers_count: 29, private: false,
};
const story = {
  objectID: '123', title: 'New LLM benchmark', created_at: date, url: 'https://example.org/post',
  points: 23, num_comments: 4,
};
const response = data => ({ok: true, json: async () => data});

test('GitHub keeps public, recent repositories and exposes incomplete search results', async () => {
  const {items, partial} = await fetchSource('gh', {
    now, token: 'github-only',
    fetchImpl: async (url, options) => {
      const {origin, searchParams} = new URL(url);
      assert.equal(origin, 'https://api.github.com');
      assert.match(searchParams.get('q'), /is:public/);
      assert.match(searchParams.get('q'), /pushed:>=2026-05-06/);
      assert.equal(options.headers.Authorization, 'Bearer github-only');
      assert.equal(options.redirect, 'error');
      assert.ok(options.signal instanceof AbortSignal);
      return response({incomplete_results: true, items: [
        repo, repo, null, {...repo, id: 13, private: true}, {...repo, id: 14, visibility: 'internal'},
        {...repo, id: 15, archived: true}, {...repo, id: 16, pushed_at: '2026-05-06T11:59:59Z'},
        {...repo, id: 17, pushed_at: '2026-05-21T11:59:59Z'}, {...repo, id: 18, pushed_at: 'bad'},
        {...repo, id: 19, html_url: 'https://github.com.evil.test/research/agents'},
      ]});
    },
  });
  assert.equal(partial, true);
  assert.deepEqual(items, [{
    id: 'gh-12', source: 'gh', sourceName: 'GitHub', title: repo.full_name,
    url: repo.html_url, desc: repo.description, date, created: repo.created_at,
    hasBody: true, tags: ['AI Agent', '研究技術', '開源工具'],
    category: 'AI Agent', metric: 29, comments: 0, lang: 'Python', eventLabel: '最近推送', origin: '公開 API',
  }]);
});

test('new GitHub projects complement recent pushes without counting duplicates', async () => {
  const {items, partial} = await fetchSource('gh', {now, fetchImpl: async url => {
    const params = new URL(url).searchParams;
    if (params.get('sort') === 'updated') return response({items: [repo]});
    assert.equal(params.get('sort'), 'stars');
    assert.match(params.get('q'), /created:>=2026-05-06/);
    return response({items: [repo, {...repo, id: 22, full_name: 'ai/demo', html_url: 'https://github.com/ai/demo'}]});
  }});
  assert.equal(partial, false);
  assert.deepEqual(items.map(x => x.id), ['gh-12', 'gh-22']);
});

test('scheduled discovery also covers new LLM and AI agent projects without duplicate IDs', async () => {
  const queries = [];
  const {items} = await fetchSource('gh', {now, scheduled: true, fetchImpl: async url => {
    const params = new URL(url).searchParams;
    queries.push(params.get('q'));
    return response({items: [repo]});
  }});
  assert.equal(queries.length, 4);
  for (const topic of ['llm', 'ai-agents']) {
    assert.ok(queries.some(q => q.startsWith('topic:' + topic + ' ') && q.includes('created:>=2026-05-06')));
  }
  assert.equal(items.length, 1);
});

test('Hacker News merges matches by ID and never receives the GitHub token', async () => {
  const calls = [];
  const {items, partial} = await fetchSource('hn', {
    now, token: 'github-only',
    fetchImpl: async (url, options) => {
      calls.push({url, options});
      return response({hits: [
        story, {...story, objectID: '145', title: 'Unrelated item'},
        {...story, objectID: 'xyz'}, {...story, objectID: '1234', created_at: null, created_at_i: 1e30},
        {...story, objectID: '456', title: 'Ask HN: AI tools?', url: 'javascript:alert(1)',
          story_text: '<p>Any <b>tools</b> for R&amp;D?</p><p>What&#x27;s new&#63;</p>',
          created_at: null, created_at_i: now / 1000, points: -1},
      ]});
    },
  });
  assert.equal(calls.length, 3);
  for (const {url, options} of calls) {
    assert.equal(new URL(url).origin, 'https://hn.algolia.com');
    assert.equal(new URL(url).searchParams.get('tags'), 'story');
    assert.doesNotMatch(JSON.stringify({url, options}), /github-only/);
  }
  assert.equal(partial, false);
  assert.deepEqual(items.map(item => item.id), ['hn-123', 'hn-456']);
  assert.equal(items[0].url, story.url);
  assert.equal(items[0].metric, 23);
  assert.equal(items[0].comments, 4);
  assert.equal(items[0].category, '模型／LLM');
  assert.equal(items[1].desc, "Any tools for R&D? What's new?");
  assert.equal(items[1].metric, 0);
  assert.equal(items[1].date, new Date(now).toISOString());
  assert.equal(items[1].url, 'https://news.ycombinator.com/item?id=456');
});

test('HN keeps successful searches and flags partial HTTP or malformed responses', async () => {
  const {items, partial} = await fetchSource('hn', {now, fetchImpl: async url => {
    const query = new URL(url).searchParams.get('query');
    if (query === 'LLM') return response({hits: [story]});
    if (query === 'AI agent') return {ok: false, status: 503};
    return response({hits: null});
  }});
  assert.equal(partial, true);
  assert.deepEqual(items.map(item => item.id), ['hn-123']);
});

test('failed, malformed and empty searches reject so the last snapshot can be retained', async () => {
  for (const key of ['gh', 'hn']) {
    for (const result of [null, {ok: false, status: 429}, response({}), response({hits: [], items: []})]) {
      await assert.rejects(fetchSource(key, {now, fetchImpl: async () => result}));
    }
  }
  await assert.rejects(fetchSource('unknown', {now, fetchImpl: async () => response({})}));
});

test('browser and Node use the same validation for persisted items', async () => {
  const context = {URL};
  vm.runInNewContext(readFileSync(require.resolve('../sources.js'), 'utf8'), context);
  const {items: [item]} = await fetchSource('hn', {now, fetchImpl: async () => response({hits: [story]})});
  for (const validate of [validItem, context.InsightSources.validItem]) {
    assert.equal(validate(item, 'hn'), true);
    assert.equal(validate(item, 'gh'), false);
    for (const change of [
      {id: 'hn-abc'}, {date: 'invalid'}, {title: ' '}, {desc: null}, {category: undefined},
      {url: 'data:text/html,unsafe'}, {url: 'https://user:password@example.org/'},
      {discussion: 'https://example.org/'}, {metric: Infinity}, {comments: -1},
    ]) assert.equal(validate({...item, ...change}, 'hn'), false);
  }
});

test('no HN post is represented as absence and real descriptions contribute multiple tags', async () => {
  const {items} = await fetchSource('hn', {now, fetchImpl: async () => response({hits: [
    story, {...story, objectID: '124', title: 'What changed?', story_text: 'A Claude AI agent SDK.'},
  ]})});
  assert.equal(items[0].hasBody, false);
  assert.equal(items[0].desc, '');
  assert.equal(items[1].hasBody, true);
  assert.deepEqual(items[1].tags, ['AI Agent', '模型／LLM', '開源工具']);
});

const xml = (url, description, extra = '') =>
  '<rss version="2.0"><channel><item><title><![CDATA[AI &amp; LLM]]></title><link>' + url +
  '</link><description>' + description + '</description><pubDate>Wed, 20 May 2026 11:00:00 GMT</pubDate>' +
  extra + '</item></channel></rss><!-- Publisher cache -->';

test('RSS reads only allowed publishers, strips markup, and preserves a working official publisher', async () => {
  const request = async (url, options) => {
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, undefined);
    if (new URL(url).hostname === 'openai.com') return new Response('offline', {status: 500});
    return new Response(xml('https://blog.google/ai/model', '&lt;img src="a"&gt;Product &amp; research'));
  };
  const run = () => fetchRSS('official', {now, fetchImpl: request});
  const {items, partial} = await run();
  assert.equal(partial, true);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'AI & LLM');
  assert.equal(items[0].desc, 'Product & research');
  assert.equal(items[0].sourceName, 'Google AI');
  assert.match(items[0].id, /^official-[0-9a-f]{20}$/);
  assert.equal(items[0].id, (await run()).items[0].id);
  for (const input of [xml('https://example.org/', 'wrong host'), '<html>blocked</html>',
    xml('https://technews.tw/ai', 'article').split('</channel>')[0]]) {
    await assert.rejects(fetchRSS('tw', {now, fetchImpl: async () => new Response(input)}));
  }
});

test('RSS separates preprint revisions from news and rejects stale publication dates', async () => {
  const article = xml('https://arxiv.org/abs/1234.56789', 'arXiv:1234.56789v2 Announce Type: replace Abstract: Learning',
    '<arxiv:announce_type>replace</arxiv:announce_type>');
  const run = when => fetchRSS('research', {now: when, fetchImpl: async () => new Response(article)});
  const {items: [paper]} = await run(now);
  assert.equal(paper.category, '研究技術');
  assert.equal(paper.eventLabel, '預印本修訂');
  assert.equal(paper.desc, 'Learning');
  assert.deepEqual((await run(now + 14 * 86400000)).items, []);
  const tw = xml('https://technews.tw/model', '<![CDATA[<p>AI 助理與模型訓練</p>]]>');
  const news = await fetchRSS('tw', {now, fetchImpl: async () => new Response(tw)});
  assert.equal(news.items[0].desc, 'AI 助理與模型訓練');
  assert.deepEqual(news.items[0].tags, ['模型／LLM', 'AI 工具', '研究技術']);
});

test('clipped excerpts and old snapshots stay valid Unicode for the Python translator', async () => {
  const hits = [{...story, story_text: 'A'.repeat(239) + '🤔'}];
  const {items: [hn]} = await fetchSource('hn', {now, fetchImpl: async () => response({hits})});
  assert.ok(hn.desc.isWellFormed());
  assert.ok(hn.desc.endsWith('…'));
  assert.ok(normalizeItem({...hn, desc: 'LLM\uD83D'}).desc.isWellFormed());
  assert.equal(normalizeItem({...hn, desc: 'a'.repeat(235) + ' puzz'}).desc, 'a'.repeat(235) + '…');
  assert.equal(storyText('a'.repeat(499) + '🤔', 500), 'a'.repeat(499) + '…');
  const article = xml('https://technews.tw/model', 'A'.repeat(418) + '🤔' + 'B'.repeat(8));
  const {items: [tw]} = await fetchRSS('tw', {now, fetchImpl: async () => new Response(article)});
  assert.ok(tw.desc.isWellFormed());
  assert.ok(storyText('&#xD83D;').isWellFormed());
});

test('escaped mathematical comparisons survive RSS markup removal', async () => {
  const article = xml('https://arxiv.org/abs/1234.56789', 'x &lt; 0.1 and y &gt; 2 in experiments.');
  const {items: [paper]} = await fetchRSS('research', {now, fetchImpl: async () => new Response(article)});
  assert.equal(paper.desc, 'x < 0.1 and y > 2 in experiments.');
});

test('repeated RSS permalinks do not crowd other stories out of the 25-item sample', async () => {
  const entry = suffix => xml('https://technews.tw/' + suffix, 'AI').match(/<item>.*<\/item>/)[0];
  const feed = '<rss><channel>' + entry('same').repeat(25) + entry('last') + '</channel></rss>';
  const {items} = await fetchRSS('tw', {now, fetchImpl: async () => new Response(feed)});
  assert.deepEqual(items.map(x => x.url), ['https://technews.tw/same','https://technews.tw/last']);
});

test('older unclassified items can be tagged from multilingual headlines before supporting text', () => {
  const old = {source:'hn', category:'其他／未分類', tags:['其他／未分類'], hasBody:true, desc:'AI companies'};
  assert.deepEqual(normalizeItem({...old, title:'Intel GPU for AI models'}).tags,
    ['模型／LLM', '產業動態', '研究技術']);
  assert.equal(normalizeItem({...old, title:'AI prompts and assistants'}).category, 'AI 工具');
  assert.equal(normalizeItem({...old, title:'新一代代理式 AI'}).category, 'AI Agent');
  assert.equal(normalizeItem({...old, source:'tw', title:'臺積電的半導體技術', desc:''}).category, '產業動態');
});

test('topic rules distinguish concrete social, security, development and business coverage', () => {
  for (const [category, examples] of [
    ['社會與倫理', ['AI personhood and human judgement', 'The consequences of artificial intelligence',
      'AI slop and job displacement', '印度法院如何用 AI 改善審判效率？']],
    ['資安與隱私', ['AI records our conversations', 'AI and cyber‑attacks', 'Testing security reviews', '使用 AI 的個資風險']],
    ['開發實務', ['Show HN: A new programming language', 'A fast web_server', 'AI 與軟體開發']],
    ['產業動態', ['Customers using AI in new ways', 'Building an OpenAI competitor', '白宮公布ＡＩ政策']],
    ['AI 工具', ['AI-powered traffic lights', 'Using AI to create editable animations']],
    ['模型／LLM', ['OpenAI resumes testing model after a pause']],
    ['研究技術', ['AI and scientific discovery']],
  ]) {
    for (const text of examples) assert.equal(classifyTags(text)[0], category, text);
    assert.ok(topicNames.includes(category));
  }
  for (const text of ['AI news', 'An urgent message on Artificial intelligence', 'Show HN: A demo',
    'AI traffic report', 'AI breaks a record', 'AI security blanket', 'Books about air',
    'AI and national security', 'OpenAI hires a fashion model', 'AI in the OS']) {
    assert.deepEqual(classifyTags(text), ['其他／未分類'], text);
  }
});

test('article-specific tags apply only to the reviewed URL or an actual arXiv paper', () => {
  const item = {source: 'hn', title: 'An urgent message on Artificial intelligence', desc: '',
    category: '其他／未分類', tags: ['其他／未分類'], hasBody: false};
  const article = 'https://openwisdom.substack.com/p/an-urgent-message-on-artificial-intelligence';
  const tags = url => normalizeItem({...item, url}).tags;
  assert.deepEqual(tags(article), ['社會與倫理']);
  assert.deepEqual(tags(article + '-2'), ['其他／未分類']);
  assert.deepEqual(tags('https://arxiv.org/abs/2612.20301'), ['研究技術']);
  assert.deepEqual(tags('https://arxiv.org/pdf/2612.20301v2.pdf'), ['研究技術']);
  assert.deepEqual(tags('https://arxiv.org.example.org/abs/2612.20301'), ['其他／未分類']);
  assert.deepEqual(tags('https://arxiv.org/about'), ['其他／未分類']);
  assert.deepEqual(normalizeItem({...item, title: 'An LLM benchmark',
    url: 'https://arxiv.org/abs/2612.20301'}).tags, ['研究技術', '模型／LLM']);
});

test('live and cached records agree in Node and the browser without overwriting custom tags', async () => {
  const context = {URL};
  vm.runInNewContext(readFileSync(require.resolve('../sources.js'), 'utf8'), context);
  assert.deepEqual([...context.InsightSources.topicNames], topicNames);
  assert.equal(new Set(topicNames).size, topicNames.length);
  const hit = {...story, title: 'AI and cyberattacks', story_text: 'An LLM benchmark.'};
  const {items: [fresh]} = await fetchSource('hn', {now, fetchImpl: async () => response({hits: [hit]})});
  assert.deepEqual(fresh.tags, ['資安與隱私', '模型／LLM', '研究技術']);
  for (const category of ['其他／未分類', '模型／LLM']) {
    const cached = {...fresh, category, tags: [category]};
    assert.deepEqual(normalizeItem(cached), fresh);
    assert.deepEqual([...context.InsightSources.normalizeItem(cached).tags], fresh.tags);
    assert.deepEqual(cached.tags, [category]);
  }
  assert.deepEqual(normalizeItem(fresh), fresh);
  const imported = {...fresh, category: '工作筆記', tags: ['工作筆記']};
  assert.deepEqual(normalizeItem(imported), imported);
  const manual = {...fresh, source: 'manual', category: 'AI 工具', tags: ['AI 工具']};
  assert.deepEqual(normalizeItem(manual), manual);
});

test('monthly recaps require publisher context, specific topics still take precedence', () => {
  const news = {source: 'official', title: 'The latest AI news we announced in December',
    desc: 'Here are our AI updates', category: '其他／未分類', tags: ['其他／未分類']};
  assert.equal(normalizeItem(news).category, '產業動態');
  assert.equal(normalizeItem({...news, source: 'hn'}).category, '其他／未分類');
  assert.equal(normalizeItem({...news, desc: 'New image recognition features'}).category, 'Computer Vision');
  assert.deepEqual(classifyTags('World Models for Autonomous Driving'), ['研究技術']);
  assert.equal(classifyTags('AI and ML jobs updated daily')[0], '產業動態');
  assert.equal(classifyTags('A new approach to vulnerability disclosure')[0], '資安與隱私');
});
