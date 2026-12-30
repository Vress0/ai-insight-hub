'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const {panel, scenePanel, prepare} = require('../video-render.js');

test('stories pick a stable cover by subject, then by source', () => {
  const stories = [
    {source: 'GitHub', title: 'my-tool'},
    {id: 'research-42', title: '實驗紀錄'},
    {source: '官方公告', title: '本月消息'},
    {source: 'GitHub', title: 'example', points: [{label: '專案簡介', text: '使用語音助理'}]},
    {source: 'Hacker News', title: 'JokeBench 用 904 則笑話評測語言模型'},
    {title: '新衛星進入太空'}
  ];
  stories.forEach((story, i) => {
    assert.equal(panel(story), i);
    assert.equal(panel({...story, narrated: true}), i);
  });
});

test('reading and video share the same shot list, including the JokeBench cover', () => {
  const story = {title: 'JokeBench', points: [
    {label: '人工拆解笑點', text: '逐一閱讀笑話。'},
    {label: '好笑的門檻', text: '32.5% 過關。'}
  ]};
  assert.deepEqual([0, 1, 2].map(index => scenePanel(story, index)), [4, 1, 4]);
});

test('the renderer works without an image decoder and shares successful browser loads', async () => {
  assert.equal(await prepare(), false);
  const requests = [];
  class Image {
    async decode() {
      requests.push(this.src);
      if (this.src === 'offline') throw Error('offline');
      this.naturalWidth = this.src === 'wrong-shape' ? 1024 : 1536;
      this.naturalHeight = 1024;
    }
  }
  const browser = {Image};
  vm.runInNewContext(readFileSync(require.resolve('../video-render.js'), 'utf8'), browser);
  const load = browser.InsightVideoRender.prepare;
  assert.equal(await load('wrong-shape'), false);
  assert.equal(await load('offline'), false);
  assert.equal(await load('offline'), false);
  const first = load();
  assert.equal(await load(), true);
  assert.equal(await first, true);
  assert.equal(await load(), true);
  assert.deepEqual(requests, ['wrong-shape', 'offline', 'offline', 'art/press-sheet.webp']);
});
