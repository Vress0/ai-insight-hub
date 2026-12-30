'use strict';

const {execFile} = require('node:child_process');
const {mkdtemp, writeFile, readFile, rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {promisify} = require('node:util');
const {childEnv} = require('./render.js');
const {maxScenes} = require('./limits.js');

const run = promisify(execFile);
const RATE = 24000;
const FRAME = RATE / 100; // 10 ms

function prepare(pcm) {
  if (!Buffer.isBuffer(pcm) || !pcm.length || pcm.length % 2 || pcm.length > RATE * 2 * 35)
    throw Error('Invalid 24 kHz mono PCM');
  const length = pcm.length / 2;
  let start = length, stop = 0, sum = 0, samples = 0;
  for (let i = 0; i < length; i += FRAME) {
    const end = Math.min(length, i + FRAME);
    let energy = 0;
    for (let j = i; j < end; j++) {
      const value = pcm.readInt16LE(j * 2);
      energy += value * value;
    }
    // Preserve quiet consonants at the edges. Never cut interior pauses.
    if (energy < (end - i) * 32 ** 2) continue;
    start = Math.min(start, i);
    stop = end;
    sum += energy;
    samples += end - i;
  }
  if (!samples) throw Error('Silent narration');
  if (start > 25 * FRAME) start -= 12 * FRAME;
  else start = 0;
  if (length - stop > 30 * FRAME) stop += 18 * FRAME;
  else stop = length;

  // Match active speech at about -19 dBFS. Apply one fixed gain per clip so
  // pauses stay quiet. Leave peak headroom for the lossy MP3 conversion.
  const gain = Math.min(8, 3680 / Math.sqrt(sum / samples));
  return {pcm: pcm.subarray(start * 2, stop * 2), gain};
}

async function pack(clips) {
  if (!Array.isArray(clips) || clips.length < 1 || clips.length > maxScenes)
    throw Error('Invalid number of clips');
  const tracks = Array.from(clips, prepare);
  const cwd = await mkdtemp(join(tmpdir(), 'ai-voice-'));
  try {
    // Use a single encoder invocation for the whole article. Seekable outputs
    // let LAME record padding and encoder delay for gapless playback.
    const args = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-filter_threads', '1'];
    await Promise.all(tracks.map(({pcm}, i) =>
      writeFile(join(cwd, i + '.pcm'), pcm, {mode: 0o600})));
    tracks.forEach((_, i) => args.push('-f','s16le','-ar',String(RATE),'-ac','1','-i',i + '.pcm'));
    tracks.forEach(({gain}, i) => args.push(
      '-map', i + ':a:0', '-af', 'volume=' + gain + ',alimiter=limit=0.76:level=0:latency=1',
      '-c:a', 'libmp3lame', '-b:a', '48k', '-ar', String(RATE), '-ac', '1', i + '.mp3'
    ));
    await run('ffmpeg', args, {cwd, env: childEnv(), timeout: 30000, killSignal: 'SIGKILL'});
    return await Promise.all(tracks.map((_, i) => readFile(join(cwd, i + '.mp3'), 'base64')));
  } finally {
    await rm(cwd, {recursive: true, force: true});
  }
}

module.exports = {pack};
