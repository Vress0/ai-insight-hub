'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const {render} = require('../release.js');

// Short fixtures mirror the collector's whitespace-normalized GitHub feed.
test('claude-mem title, version paragraph, bold points and command stay distinct', () => {
  const input = '### Live capture keeps working with a large history 18.1.1 kept the worker answering. ' +
    '- **The worker no longer counts past turns by itself.** Run `npx claude-mem observer backfill-titans`. ' +
    '- **A count now takes breaks**, allowing capture. - Thanks to @AlexanderKrum6…';
  assert.equal(render(input),
    '<h3>Live capture keeps working with a large history</h3><p>18.1.1 kept the worker answering.</p>' +
    '<ul><li><strong>The worker no longer counts past turns by itself.</strong> Run ' +
    '<code>npx claude-mem observer backfill-titans</code>.</li>' +
    '<li><strong>A count now takes breaks</strong>, allowing capture.</li><li>Thanks to @AlexanderKrum6…</li></ul>');
});

test('AutoGPT keeps introductory prose out of headings and Vercel preserves commit references', () => {
  assert.equal(render('## In this release ### Organizations For accounts with organizations turned on: - **About your company.** An owner…'),
    '<h3>In this release</h3><h3>Organizations</h3><p>For accounts with organizations turned on:</p>' +
    '<ul><li><strong>About your company.</strong> An owner…</li></ul>');
  assert.equal(render('### Patch Changes - Updated dependencies [73e67bb] - ai@6.0.355'),
    '<h3>Patch Changes</h3><ul><li>Updated dependencies [73e67bb]</li><li>ai@6.0.355</li></ul>');
});

test('Sim sections close lists and OpenHands generated comments are omitted', () => {
  assert.equal(render('## Features - feat(credentials): OAuth (#11827) ## Bug Fixes - fix(sandbox): fallback - fix(moth…'),
    '<h3>Features</h3><ul><li>feat(credentials): OAuth (#11827)</li></ul>' +
    '<h3>Bug Fixes</h3><ul><li>fix(sandbox): fallback</li><li>fix(moth…</li></ul>');
  assert.equal(render('## 1.60.0 (2026-12-24) <!-- Release notes generated --> ### Features * feat: read * feat: save'),
    '<h3>1.60.0 (2026-12-24)</h3><h3>Features</h3><ul><li>feat: read</li><li>feat: save</li></ul>');
});

test('Repomix inline code and even an unfinished JSON fence keep their literal content', () => {
  assert.equal(render('### Match `.gitignore` (#400) Patterns in `--ignore`: ```json { "key": [".env.*"…'),
    '<h3>Match <code>.gitignore</code> (#400)</h3><p>Patterns in <code>--ignore</code>:</p>' +
    '<pre tabindex="0"><code>{ &quot;key&quot;: [&quot;.env.*&quot;…</code></pre>');
  assert.equal(render('Code:\r\n```js\n1 - 2\n// ### **foo**\n```\nAfter'),
    '<p>Code:</p><pre tabindex="0"><code>1 - 2\n// ### **foo**</code></pre><p>After</p>');
});

test('Freefall and unmarked prose remain paragraphs, including arithmetic and truncation', () => {
  const body = 'Freefall 0.4.0 delivers faster execution on macOS. 7 - 2 = 5. Answers are written on…';
  assert.equal(render(body), '<p>' + body + '</p>');
  assert.equal(render('   '), '');
  assert.equal(render(null), '');
});

test('browser and Node produce inert markup even with HTML, images, links, and forged markers', () => {
  const sandbox = {};
  vm.runInNewContext(readFileSync(require.resolve('../release.js'), 'utf8'), sandbox);
  const input = '## <b>text</b> - **<svg onload=alert(1)>** - `<script>…</script>` - ' +
    '[Open](javascript:alert(1)) ![icon](https://example.org/a.png) & \x000\x00';
  const result = render(input);
  assert.equal(sandbox.InsightRelease.render(input), result);
  assert.ok(result.includes('&lt;svg onload=alert(1)&gt;'));
  assert.ok(result.includes('Open icon &amp; 0'));
  assert.equal(result.split('<code>').length, 2);
  assert.doesNotMatch(result, /javascript:|example\.org|<(?:script|img|svg|a\s|b>)/i);
});
