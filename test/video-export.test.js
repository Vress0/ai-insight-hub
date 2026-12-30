'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {getEventListeners} = require('node:events');
const {readFileSync} = require('node:fs');
const {runInNewContext} = require('node:vm');
const source = readFileSync(require.resolve('../video-export.js'), 'utf8');

function recording(t, mode) {
  const window = new EventTarget(), document = new EventTarget();
  const controller = new AbortController();
  const frames = [], progress = [], attempts = [];
  let activeTracks = 0, clock = 0;

  class Canvas {
    getContext() { return {canvas:this} }
    captureStream() {
      activeTracks++;
      const track = {stop() { activeTracks-- }};
      return {getTracks:()=>[track], getVideoTracks:()=>[track]};
    }
  }
  class Recorder {
    static isTypeSupported() { return true }
    constructor(stream, {mimeType}) { this.mimeType = mimeType }
    start() {
      attempts.push(this.mimeType);
      if (!this.mimeType.startsWith('video/mp4')) return;
      if (mode === 'start failure') throw new Error('encoder unavailable');
      if (mode === 'async failure') queueMicrotask(() => this.onerror?.());
    }
    stop() {
      this.state = 'inactive';
      queueMicrotask(() => {
        if (mode !== 'empty') this.ondataavailable?.({data:new Blob(['video'])});
        this.onstop?.();
      });
    }
  }
  document.createElement = () => new Canvas();
  const browser = {
    window, document, Blob, DOMException, setTimeout, clearTimeout,
    HTMLCanvasElement:Canvas, MediaRecorder:Recorder,
    requestAnimationFrame:fn=>setImmediate(() => fn(clock += 40)),
    cancelAnimationFrame:clearImmediate,
    InsightVideoRender:{
      duration:()=>0.4,
      draw({canvas}, story, seconds) {
        assert.deepEqual([canvas.width, canvas.height], [720, 1280]);
        if (mode === 'draw failure' && seconds > 0) throw new Error('draw failed');
        frames.push(seconds);
      }
    }
  };
  runInNewContext(source, browser);
  const api = browser.InsightVideoExport;
  assert.equal(api.supported(), true);
  t.after(() => {
    assert.equal(activeTracks, 0);
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
    assert.equal(getEventListeners(document, 'visibilitychange').length, 0);
    assert.equal(getEventListeners(window, 'pagehide').length, 0);
  });
  const result = api.create({}, {signal:controller.signal, onProgress(p) {
    progress.push(p);
    if (!p) return;
    if (mode === 'abort') controller.abort();
    if (mode === 'hidden') {
      document.hidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
    }
  }});
  return {result, frames, progress, attempts};
}

for (const [mode, type] of [
  ['normal', 'video/mp4'], ['start failure', 'video/webm'], ['async failure', 'video/webm']
]) {
  test(`exports ${type} with first and last frames (${mode})`, async t => {
    const {result, frames, progress, attempts} = recording(t, mode);
    const blob = await result;
    assert.match(attempts[0], /^video\/mp4;codecs=avc1/);
    assert.equal(blob.type, type);
    assert.equal(await blob.text(), 'video');
    assert.equal(frames[0], 0);
    assert.equal(frames.at(-1), 0.4);
    assert.equal(progress[0], 0);
    assert.equal(progress.at(-1), 1);
    assert.ok(progress.some(p => p > 0 && p < 1));
    assert.deepEqual(progress, [...progress].sort((a,b) => a - b));
  });
}

for (const [mode, error] of [
  ['empty', /編碼失敗/], ['abort', {name:'AbortError'}], ['hidden', /背景/], ['draw failure', /繪製/]
]) {
  test(`rejects and releases video capture on ${mode}`, async t => {
    const {result, progress} = recording(t, mode);
    await assert.rejects(result, error);
    assert.ok(!progress.includes(1));
  });
}
