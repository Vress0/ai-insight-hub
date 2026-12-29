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

test('Chinese punctuation and source-specific questions work without whitespace', () => {
  const entries = sentences('本文提出一套便於整理技術消息的工具。實驗結果顯示不同工具收錄範圍並不相同。', '研究摘要');
  assert.equal(entries.length, 2);
  assert.deepEqual(select({source:'research'}, entries).map(row => row.kind), ['what','results']);
  assert.deepEqual(select({source:'manual'}, entries), []);
  const news = sentences('本週宣布更新開發者工具的使用條件與支援範圍。', '公告');
  assert.equal(select({source:'official'}, news)[0].label, '更新內容');
  assert.equal(select({source:'tw'}, news)[0].label, '事件摘錄');
});
