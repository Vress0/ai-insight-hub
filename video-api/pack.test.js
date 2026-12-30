'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync, execFileSync} = require('node:child_process');
const {pack} = require('./pack.js');
const {childEnv} = require('./render.js');

const opts = {env: childEnv(), timeout: 10000};
const encoders = spawnSync('ffmpeg', ['-hide_banner','-encoders'], opts);
const skip = !encoders.stdout?.includes('libmp3lame') && 'ffmpeg with libmp3lame unavailable';
const silence = ms => Buffer.alloc(ms * 48);

// Deterministic, band-limited test noise. There is no external audio fixture.
function noise(ms, level) {
  const pcm = silence(ms);
  let seed = 17, value = 0;
  for (let i = 0; i < pcm.length; i += 2) {
    seed = Math.imul(1664525, seed) + 1013904223 | 0;
    value = 0.7 * value + 0.3 * level * seed / 2**31;
    pcm.writeInt16LE(Math.round(value), i);
  }
  return pcm;
}

function decode(encoded) {
  const input = Buffer.from(encoded, 'base64');
  assert.equal(input.toString('base64'), encoded);
  const output = execFileSync('ffmpeg', [
    '-v','error','-i','pipe:0','-f','s16le','pipe:1'
  ], {...opts, input, maxBuffer: 2000000});
  return output;
}

function levels(pcm, startMs, endMs) {
  const region = pcm.subarray(startMs * 48, endMs * 48);
  let peak = 0, sum = 0;
  for (let i = 0; i < region.length; i += 2) {
    const sample = region.readInt16LE(i);
    sum += sample * sample;
    peak = Math.max(peak, Math.abs(sample));
  }
  return {peak, rms: Math.sqrt(sum / (region.length / 2))};
}

test('rejects malformed, oversized or silent PCM before encoding', async () => {
  for (const invalid of [null, [], new Array(2), Array(31).fill(noise(20, 6000)),
    [Buffer.alloc(0)], [Buffer.alloc(7)], [silence(100)], [silence(35001)], ['abc']]) {
    await assert.rejects(pack(invalid), /clips|PCM|Silent/);
  }
});

test('encodes five clips in order with matched speech levels and peak headroom', {skip}, async () => {
  const tracks = [2500, 7000, 14000, 21000, 31000].map((amplitude, i) => {
    const pcm = noise(500 + i * 100, amplitude);
    pcm.writeInt16LE(32767, 2400);
    return pcm;
  });
  const packed = await pack(tracks);
  assert.equal(packed.length, 5);
  const volumes = packed.map((encoded, i) => {
    const audio = decode(encoded);
    assert.ok(Math.abs(audio.length - tracks[i].length) < 48 * 70);
    const {rms, peak} = levels(audio, 0, 480);
    assert.ok(peak < 32767 && rms > 1700);
    return rms;
  });
  assert.ok(Math.max(...volumes) / Math.min(...volumes) < 1.2, volumes.join(', '));
});

test('encodes all chapters of a long lesson in one bounded job', {skip}, async () => {
  const packed=await pack(Array(30).fill(noise(100,12000)));
  assert.equal(packed.length,30);
  assert.ok(decode(packed.at(-1)).length>=4800);
});

test('trims long edges only, preserving soft onsets, endings and an internal pause', {skip}, async () => {
  const input = Buffer.concat([silence(900), noise(140, 1400), noise(300, 15000),
    silence(700), noise(300, 15000), noise(140, 1400), silence(800)]);
  const [file] = await pack([input]);
  const audio = decode(file);
  const duration = audio.length / 48;
  assert.ok(duration >= 1850 && duration <= 1950, String(duration));
  assert.ok(levels(audio, 140, 220).rms > 100);
  assert.ok(levels(audio, 710, 1090).rms < 5);
  assert.ok(levels(audio, 1600, 1680).rms > 100);
});

test('accepts the full 35 seconds at the requested sample rate, channels and bitrate', {skip}, async t => {
  if (spawnSync('ffprobe', ['-version'], opts).status !== 0) return t.skip('ffprobe unavailable');
  const [file] = await pack([noise(35000, 12000)]);
  const input = Buffer.from(file, 'base64');
  assert.ok(Math.abs(input.length - 35 * 6000) < 2000);
  const info = execFileSync('ffprobe', ['-v','error','-count_packets','-show_entries',
    'stream=codec_name,channels,sample_rate,bit_rate','-of','json','pipe:0'], {...opts, input});
  const [stream] = JSON.parse(info).streams;
  assert.equal(stream.codec_name, 'mp3');
  assert.equal(stream.channels, 1);
  assert.equal(+stream.sample_rate, 24000);
  assert.equal(+stream.bit_rate, 48000);
});
