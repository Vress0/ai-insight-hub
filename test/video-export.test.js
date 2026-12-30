'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {getEventListeners} = require('node:events');
const {readFileSync} = require('node:fs');
const {runInNewContext} = require('node:vm');
const source = readFileSync(require.resolve('../video-export.js'), 'utf8');

function recording(t, mode, voiced = false) {
  const window = new EventTarget(), document = new EventTarget();
  const controller = new AbortController();
  const frames = [], progress = [], attempts = [];
  let activeTracks = 0, clock = 0;
  const context = new EventTarget(), sources = [];
  const clips = [1, 5].map(duration => ({duration,numberOfChannels:1,
    getChannelData:()=>new Float32Array([0, mode === 'silent' ? 0 : .2])}));
  const track = kind => {
    activeTracks++;
    return {kind,stop() { activeTracks-- }};
  };
  Object.assign(context,{
    state:'running', sampleRate:48000,
    createMediaStreamDestination() {
      const tracks = mode === 'no track' ? [] : [track('audio')];
      return {stream:{getAudioTracks:()=>tracks,getTracks:()=>tracks},disconnect() {}};
    },
    createBuffer:()=>({silence:true}),
    createBufferSource() {
      const source = {
        connect(node) { assert.ok(node.stream.getAudioTracks().length) },
        start(time) { this.time = time },
        stop() { this.stopped = true },
        disconnect() { this.disconnected = true }
      };
      sources.push(source);
      return source;
    }
  });
  Object.defineProperty(context,'currentTime',{get:()=>clock/1000+2});

  class Canvas {
    getContext() { return {canvas:this} }
    captureStream() {
      const tracks = [track('video')];
      return {getTracks:()=>tracks, getVideoTracks:()=>tracks.slice(0,1),addTrack:t=>tracks.push(t)};
    }
  }
  class Recorder {
    static isTypeSupported() { return true }
    constructor(stream, {mimeType}) {
      this.mimeType = mimeType;
      assert.deepEqual(stream.getTracks().map(t=>t.kind),voiced ? ['video','audio'] : ['video']);
    }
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
      timeline:()=>[{start:0,end:3.5},{start:3.5,end:8}],
      duration:story=>story.sceneSeconds?.reduce((a,b)=>a+b) ?? (mode==='long lesson'?300:mode==='too long'?700:.4),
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
  assert.equal(api.supported(true), true);
  t.after(() => {
    assert.equal(activeTracks, 0);
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
    assert.equal(getEventListeners(document, 'visibilitychange').length, 0);
    assert.equal(getEventListeners(window, 'pagehide').length, 0);
    assert.equal(getEventListeners(context, 'statechange').length, 0);
    assert.ok(sources.every(node=>node.stopped && node.disconnected));
  });
  const audio = voiced ? {context,clips:mode==='missing' ? clips.slice(1) : clips} : undefined;
  const result = api.create({}, {audio,signal:controller.signal, onProgress(p) {
    progress.push(p);
    if (!p) return;
    if (mode === 'abort') controller.abort();
    if (mode === 'interruption') {
      context.state='interrupted';
      context.dispatchEvent(new Event('statechange'));
    }
    if (mode === 'hidden') {
      document.hidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
    }
  }});
  return {result, frames, progress, attempts, sources, clips, api};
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

for (const mode of ['normal','start failure','async failure']) {
  test('records a timed narration with a continuous audio track on '+mode, async t => {
    const {result,frames,attempts,sources,clips,api} = recording(t,mode,true);
    const blob = await result;
    assert.match(attempts[0], /^video\/mp4;codecs=avc1.+mp4a/);
    if (mode!=='normal') assert.equal(attempts.at(-1),'video/webm;codecs=vp8,opus');
    assert.equal(blob.type,mode==='normal'?'video/mp4':'video/webm');
    const original={title:'文章'};
    const timed=api.withAudio(original,clips);
    assert.equal(original.narrated,undefined);
    assert.equal(timed.narrated,true);
    assert.equal(timed.sceneSeconds[0],3.5);
    assert.ok(timed.sceneSeconds[1]>=5.65);
    assert.equal(frames.at(-1),3.5+timed.sceneSeconds[1]);
    const [first,second,pad]=sources.slice(-3);
    assert.equal(first.time,2.2);
    assert.equal(second.time,5.7);
    assert.equal(pad.loop,true);
    assert.equal(pad.buffer.silence,true);
  });
}
test('practice export runs through the five-minute mark and refuses runaway timelines', async t=>{
  const {frames,result}=recording(t,'long lesson');
  assert.equal((await result).type,'video/mp4');
  assert.equal(frames.at(-1),300);
  await assert.rejects(recording(t,'too long').result,/匯出範圍/);
});
for (const [mode,error] of [['abort',{name:'AbortError'}],['hidden',/背景/],
  ['interruption',/旁白/],['missing',/旁白/],['silent',/旁白/],['no track',/旁白/]]) {
  test('does not export a silent fallback on '+mode, async t=>{
    const {result,progress}=recording(t,mode,true);
    await assert.rejects(result,error);
    assert.ok(!progress.includes(1));
  });
}
