'use strict';

const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdtemp, readFile, rm, stat, writeFile} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {pipeline} = require('node:stream/promises');
const {timeline} = require('../video-render.js');
const {maxSeconds, maxBytes, maxScenes, validMode} = require('./limits.js');

const FPS = 24;
const SAMPLE_RATE = 24000;
const BYTES_PER_SECOND = SAMPLE_RATE * 2; // mono signed 16-bit little endian
const BYTES_PER_FRAME = BYTES_PER_SECOND / FPS;
const LEAD = BYTES_PER_SECOND * 0.2;
const TAIL = BYTES_PER_SECOND * 0.45;

function childEnv(source = process.env) {
  const keys = ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR', 'TMP', 'TEMP', 'SystemRoot',
    'USERPROFILE', 'LOCALAPPDATA', 'XDG_RUNTIME_DIR', 'XDG_CACHE_HOME', 'FONTCONFIG_PATH'];
  return Object.fromEntries(keys.filter(key => source[key] !== undefined).map(key => [key, source[key]]));
}

function narration(story, audio) {
  const scenes = timeline(story);
  if (!Array.isArray(audio) || audio.length !== scenes.length || scenes.length > maxScenes)
    throw Error('Missing narration');
  const limit = validMode(story.mode) ? maxSeconds : 120;
  // Use integer frames as the common clock. Exactly 1,000 PCM samples per frame.
  let count = 0;
  const offsets = [];
  const sceneSeconds = scenes.map(({start, end}, i) => {
    const clip = audio[i];
    if (!Buffer.isBuffer(clip) || !clip.length || clip.length % 2) throw Error('Invalid PCM');
    offsets.push(count * BYTES_PER_FRAME + LEAD);
    const frames = Math.max(Math.ceil((end - start) * FPS),
      Math.ceil((LEAD + clip.length + TAIL) / BYTES_PER_FRAME));
    count += frames;
    if (!Number.isSafeInteger(count) || count > limit * FPS)
      throw Error('Invalid duration');
    return frames / FPS;
  });
  const pcm = Buffer.alloc(count * BYTES_PER_FRAME);
  audio.forEach((clip, i) => clip.copy(pcm, offsets[i]));
  return {story: {...story, sceneSeconds, narrated: true}, pcm, count};
}

async function* frames(page, count, signal) {
  // Keep just a handful of JPEGs in memory, respecting the encoder's backpressure.
  for (let start = 0; start < count; start += 4) {
    signal.throwIfAborted();
    const batch = await page.evaluate(({start, end, fps}) => {
      const {canvas, ctx, story} = window.movie;
      const images = [];
      for (let i = start; i < end; i++) {
        window.InsightVideoRender.draw(ctx, story, i / fps);
        images.push(canvas.toDataURL('image/jpeg', 0.96).split(',')[1]);
      }
      return images;
    }, {start, end: Math.min(count, start + 4), fps: FPS});
    for (const data of batch) yield Buffer.from(data, 'base64');
  }
}

async function render(story, signal, audio) {
  signal.throwIfAborted();
  const track = audio === undefined ? null : narration(story, audio);
  const env = childEnv();
  const {chromium} = require('playwright');
  const dir = await mkdtemp(join(tmpdir(), 'ai-insight-'));
  const file = join(dir, 'video.mp4');
  const raw = join(dir, 'voice.pcm');
  let browser, encoder, closed, closing;
  const stop = () => {
    if (encoder && encoder.exitCode === null && encoder.signalCode === null) encoder.kill('SIGKILL');
    if (browser) closing ??= browser.close().catch(() => {});
  };
  signal.addEventListener('abort', stop, {once: true});
  try {
    signal.throwIfAborted();
    if (track) await writeFile(raw, track.pcm, {mode: 0o600, signal});
    signal.throwIfAborted();
    browser = await chromium.launch({headless: true, timeout: 15000, env,
      handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false});
    signal.throwIfAborted();
    const page = await browser.newPage({viewport: {width: 720, height: 1280}, locale: 'zh-TW',
      offline: true, serviceWorkers: 'block', acceptDownloads: false});
    await page.route('**/*', route => route.abort());
    await page.addScriptTag({path: join(__dirname, '..', 'video-render.js')});
    // Chromium stays offline. Use the same optional sheet as the mobile preview.
    const sheet = await readFile(join(__dirname, '..', 'art', 'press-sheet.webp'), 'base64')
      .catch(() => null);
    signal.throwIfAborted();
    // Data crosses the serialization boundary as an argument, never as HTML or JS.
    const seconds = await page.evaluate(async ({story, sheet}) => {
      const canvas = document.createElement('canvas');
      canvas.width = 720;
      canvas.height = 1280;
      const ctx = canvas.getContext('2d', {alpha: false});
      window.movie = {canvas, ctx, story};
      if (sheet) await window.InsightVideoRender.prepare('data:image/webp;base64,' + sheet);
      await document.fonts.ready;
      return window.InsightVideoRender.duration(story);
    }, {story: track?.story ?? story, sheet});
    const silentLimit = validMode(story.mode) ? 360 : 60;
    if (!Number.isFinite(seconds) || seconds <= 0 ||
        (track ? Math.abs(seconds * FPS - track.count) > 1e-6 : seconds > silentLimit))
      throw Error('Invalid duration');
    signal.throwIfAborted();
    const audioArgs = track ? [
      '-f', 's16le', '-ar', String(SAMPLE_RATE), '-ac', '1', '-i', raw,
      '-map', '0:v:0', '-map', '1:a:0', '-c:a', 'aac', '-b:a', '96k'
    ] : ['-an'];
    encoder = spawn('ffmpeg', [
      '-nostdin', '-hide_banner', '-loglevel', 'error',
      '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', 'pipe:0',
      ...audioArgs, '-vf', 'scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p',
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-c:v', 'libx264', '-threads', '3', '-preset', 'veryfast', '-crf', '17',
      // A sustained high-motion lesson can otherwise exceed the phone's
      // download limit before the final chapter. Leave space for AAC + muxing.
      ...(seconds > 100 ? ['-maxrate', '1400k', '-bufsize', '2800k'] : []),
      '-movflags', '+faststart', '-f', 'mp4', file
    ], {stdio: ['pipe', 'ignore', 'ignore'], env});
    closed = once(encoder, 'close');
    const [[code]] = await Promise.all([
      closed, pipeline(frames(page, track?.count ?? Math.ceil(seconds * FPS), signal), encoder.stdin, {signal})
    ]);
    signal.throwIfAborted();
    if (code !== 0) throw Error('Encoding failed');
    const {size} = await stat(file);
    if (!size || size > maxBytes) throw Error('Invalid output');
    return await readFile(file);
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
    await Promise.allSettled([closing, closed]);
    await rm(dir, {recursive: true, force: true});
  }
}

module.exports = {render, narration, childEnv};
