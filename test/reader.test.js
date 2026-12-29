'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {excerpt, overlaps, sentences, select, studyPrompt} = require('../reader.js');
const {description} = require('../discovery.js');

const story = {source:'hn', title:'Show HN: Insight Hub'};
const lines = [
  'Insight Hub is an open-source project that gathers stories.',
  'It solves the problem of extracting relevant news faster.',
  'It uses a pipeline to index the content on a local server.',
  'It can be used to research recent AI and technology developments.',
];

test('one HN post can supply four different excerpts with stable identities', () => {
  const entries = sentences(lines.join(' '), 'HN 貼文');
  assert.deepEqual(entries.map(e => e.index), [0, 1, 2, 3]);
  const rows = select(story, entries);
  assert.deepEqual(rows.map(row => row.kind), ['what','why','how','where']);
  assert.deepEqual(rows.map(row => row.text), lines);
});

test('HN fallback reserves its opener and never invents missing answers', () => {
  const entries = sentences([lines[1], lines[1], lines[2]].join('\n'), 'HN');
  assert.equal(entries.length, 2);
  const rows = select(story, entries);
  assert.deepEqual(rows.map(row => row.text), [lines[1], lines[2]]);
  assert.equal(rows[0].label, '貼文開頭');
  assert.deepEqual(select(story, []), []);
  assert.equal(studyPrompt(story, ''), '');
});

test('stored placeholders are not descriptions and visible excerpts are not repeated', () => {
  for (const desc of ['', undefined, 'Hacker News 技術社群貼文。搜尋 API 未提供外部新聞全文，請開啟原始來源閱讀及核對。', '此儲存庫沒有提供說明，請開啟原始專案檢查。', '使用者自行收錄，未提供描述。']) {
    assert.equal(description({desc}), '');
  }
  const project = {source:'gh', title:'Insight Hub', desc:lines[0]};
  const entries = sentences(lines.join(' '), 'README');
  const rows = select(project, entries, [project.desc]);
  assert.ok(!rows.some(row => row.text === project.desc));
  assert.equal(rows.length, 3);
  assert.ok(overlaps(lines[1], lines[1].slice(0, 40) + '…'));
  assert.ok(!overlaps('', lines[1]));
  assert.ok(excerpt(lines[0], 45).length <= 46);
});

test('README highlights skip documentation directories and incomplete setup instructions', () => {
  const project = {source:'gh', title:'A/notebook'};
  const entries = [
    ['Architecture', 'Architecture Evolution - The journey from v3 to v5'],
    ['Architecture', 'Runtime Architecture — How the tool uses hooks.'],
    ['Architecture', 'See the architecture guide to learn how the service runs.'],
    ['Quick Start', 'For local setups (requires a background worker), run the following:'],
    ['Usage', 'You can run locally and send requests using the following example…'],
    ['README', 'Export this file (requires npm install) to run the test.'],
    ['License', 'The license is a legal document identifying the author of a work.'],
  ].map(([section, text], index) => ({section, text, index}));
  assert.deepEqual(select(project, entries), []);
  const method = {section:'How It Works', index:10, text:'Hooks send every action to a local worker for indexing.'};
  const scenario = {section:'Usage', index:11, text:'When a new session starts, the editor shows your recent activity.'};
  const limit = {section:'Limitations', index:12, text:'The service does not support offline synchronization.'};
  const rows = select(project, [...entries, method, scenario, limit]);
  assert.deepEqual(rows.map(r=>r.kind), ['how', 'where', 'limit']);
  assert.deepEqual(rows.map(r=>[r.text, r.source]), [method, scenario, limit].map(e=>[e.text, e.section]));
});

test('technical prerequisites are attributed to their section rather than inferred from command examples', () => {
  const text = 'JavaScript runtime: Node.js version 22.12 or later';
  const rows = select({source:'gh'}, [{text, section:'System Requirements', index:0}]);
  assert.deepEqual(rows, [{kind:'limit', label:'執行需求', text, source:'System Requirements'}]);
  const unsupported = '這個架構採用多個工作節點來執行任務。';
  assert.deepEqual(select({source:'gh'}, [{text:unsupported, section:'目錄', index:0}]), []);
  assert.equal(select({source:'gh'}, [{text:unsupported, section:'架構', index:0}])[0].kind, 'how');
});

test('Chinese punctuation and source-specific questions work without whitespace', () => {
  const entries = sentences('本文提出一套便於整理技術消息的工具。實驗結果顯示不同工具收錄範圍並不相同。', '研究摘要');
  assert.equal(entries.length, 2);
  assert.deepEqual(select({source:'research'}, entries).map(row => row.kind), ['what','results']);
  assert.deepEqual(select({source:'manual'}, entries), []);
  const news = sentences('本週宣布更新開發者工具的使用條件與支援範圍。', '公告');
  assert.equal(select({source:'official'}, news)[0].label, '更新內容');
  assert.equal(select({source:'tw'}, news)[0].label, '事件摘錄');
});

test('a clipped feed fragment or a description of prior work is not a research finding', () => {
  const text = [
    'Existing research results remain scattered across many fields.',
    'These libraries struggle to keep up with evolving architectures.',
    'The dataset includes a matrix step involving triangular solves.',
    'Our experiments show a reduction in memory requirements.',
    'We propose a method that addresses the limi…',
  ];
  const rows = select({source:'research'}, sentences(text.join(' '), '摘要'));
  assert.deepEqual(rows.map(r => [r.kind,r.text]), [['results', text[3]]]);
  assert.deepEqual(select({source:'tw'}, sentences('根據科技公司發布的年度報告，產業預計將在 […]', '報導')), []);
});

test('HN paragraphs stay separate, and a long excerpt includes the evidence for its label', () => {
  const text = 'This guide discusses several tools, e.g. notebooks and data viewers.\nA second paragraph describes why they are useful.';
  assert.equal(sentences(text,'HN').length, 2);
  const long = 'Many libraries have a large ecosystem. '.repeat(11)+'The runtime uses a dedicated scheduler to avoid long delays.';
  const rows = select({source:'gh'}, [{text:long,section:'Architecture',index:0}]);
  assert.equal(rows.length, 1);
  assert.match(rows[0].text, /runtime/);
  assert.ok(rows[0].text.length <= 312);
});

test('HN excludes removed comments, keeps nested replies, and marks truncated excerpts', () => {
  const {commentList}=require('../reader.js');
  const comments = commentList([
    {deleted:true, text:'Removed', children:[{id:52, author:'Ada', text:'Good point'}]},
    {author:'B', text:'[dead]'}, {author:'C', text:'[deleted]'},
    {id:28, text:'long comment '.repeat(160)},
  ], s => String(s || ''));
  assert.equal(comments.length, 2);
  assert.match(comments[0].text, /…$/);
  assert.equal(comments[1].text,'Good point');
  assert.equal(comments[1].id,'52');
});

test('README links support GitHub root paths, nested documents and fragment anchors', () => {
  const {readmeUrl}=require('../reader.js');
  const url = (path, image=false) => readmeUrl(path,'A','repo','docs/README.md',image);
  assert.equal(url('/A/repo/blob/main/LICENSE'),'https://github.com/A/repo/blob/main/LICENSE');
  assert.equal(url('./setup.md'),'https://github.com/A/repo/blob/HEAD/docs/setup.md');
  assert.equal(url('#usage'),'https://github.com/A/repo#usage');
  assert.equal(url('../images/demo.png',true),'https://raw.githubusercontent.com/A/repo/HEAD/images/demo.png');
  assert.equal(url('../../outside.md'),'');
  assert.equal(url('javascript:void(0)'),'');
});
