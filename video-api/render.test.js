'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {childEnv, narration, render} = require('./render.js');
const {timeline} = require('../video-render.js');

const story = {
  title: '本週新知', source: '研究論文',
  points: [{label: '重點', text: '這是一段簡短的測試內容。'}]
};
const bytesPerSecond = 48000;
const bytesPerFrame = bytesPerSecond / 24;
const clip = Buffer.alloc(bytesPerSecond, 1);

test('short clips retain the original reading time, with silence before and after speech', () => {
  const plan = narration(story, [clip, clip]);
  assert.equal(plan.story.narrated, true);
  assert.equal(story.narrated, undefined);
  assert.equal(story.sceneSeconds, undefined);
  assert.deepEqual(plan.story.sceneSeconds, timeline(story).map(({start, end}) => end - start));
  assert.equal(plan.pcm.length, plan.count * bytesPerFrame);
  let cursor = 0;
  for (const seconds of plan.story.sceneSeconds) {
    const head = cursor + bytesPerSecond * 0.2;
    const end = cursor + seconds * bytesPerSecond;
    assert.ok(plan.pcm.subarray(cursor, head).every(n => n === 0));
    assert.deepEqual(plan.pcm.subarray(head, head + clip.length), clip);
    assert.ok(plan.pcm.subarray(head + clip.length, end).every(n => n === 0));
    cursor = end;
  }
  assert.equal(cursor, plan.pcm.length);
});

test('long clips extend only their own scene and place the next voice on its frame clock', () => {
  const long = Buffer.alloc(bytesPerSecond * 7 + 2, 2);
  const {pcm, count, story: adjusted} = narration(story, [long, clip]);
  const [first, second] = adjusted.sceneSeconds;
  const expected = Math.ceil((long.length + bytesPerSecond * 0.65) / bytesPerFrame);
  assert.equal(first * 24, expected);
  assert.equal(count, expected + second * 24);
  assert.deepEqual(pcm.subarray(9600, 9600 + long.length), long);
  const next = expected * bytesPerFrame + 9600;
  assert.deepEqual(pcm.subarray(next, next + clip.length), clip);
  assert.ok(pcm.subarray(9600 + long.length, next).every(n => n === 0));
  assert.equal(pcm.length, count * bytesPerFrame);
});

test('reject missing, malformed and excessive audio before starting Chromium', async () => {
  for (const audio of [null, [], [clip], [clip, clip, clip], [clip, null], new Array(2),
    [clip, Buffer.alloc(0)], [clip, Buffer.alloc(3)], [clip, 'audio.mp3']]) {
    await assert.rejects(render(story, new AbortController().signal, audio), /Missing narration|Invalid PCM/);
  }
  const minute = Buffer.alloc(bytesPerSecond * 60);
  assert.throws(() => narration(story, [minute, minute]), /Invalid duration/);
});

test('child processes receive only selected system variables', () => {
  assert.deepEqual(childEnv({PATH: '/bin', HOME: '/user', LANG: 'zh_TW.UTF-8',
    OPENAI_API_KEY: 'fake', OTHER_SECRET: 'private', NODE_OPTIONS: 'unexpected'}),
  {PATH: '/bin', HOME: '/user', LANG: 'zh_TW.UTF-8'});
});

test('a five-minute lesson preserves chapter timing through the last audio sample', () => {
  const lesson={...story,mode:'practice',points:Array(19).fill(story.points[0]),sceneSeconds:Array(20).fill(15)};
  const plan=narration(lesson,Array(20).fill(clip));
  assert.equal(plan.count,24*300);
  assert.equal(plan.pcm.length,bytesPerSecond*300);
  assert.equal(plan.pcm.at(285*bytesPerSecond+9600),1);
  assert.throws(()=>narration({...lesson,sceneSeconds:Array(20).fill(25)},Array(20).fill(clip)),/Invalid duration/);
});
