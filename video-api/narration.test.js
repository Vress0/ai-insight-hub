'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter, getEventListeners} = require('node:events');
const {narrate} = require('./narration.js');

const story = {title: '今日精選', points: [{text: '重點一。'}, {text: '重點二。'}], url: 'private'};
const failed = {code: 'NARRATION_FAILED'};

// Inject the transport before credentials or the ws dependency are accessed.
class Socket extends EventEmitter {
  sent = [];
  send(json) { this.sent.push(JSON.parse(json)); }
  message(event) { this.emit('message', Buffer.from(JSON.stringify(event))); }
  audio(bytes) {
    this.message({type: 'response.output_audio.delta', delta: Buffer.from(bytes).toString('base64')});
  }
  done(status = 'completed') { this.message({type: 'response.done', response: {status}}); }
  close() { this.closed = true; }
  terminate() { this.terminated = true; }
}

function setup(t, {open = true, timeoutMs = 1000, input = story} = {}) {
  const socket = new Socket();
  const controller = new AbortController();
  const result = narrate(input, controller.signal, {connect: () => socket, timeoutMs});
  if (open) socket.emit('open');
  t.after(() => {
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
    assert.equal(socket.listenerCount('message'), 0);
    assert.ok(socket.closed || socket.terminated);
  });
  return {socket, result, controller};
}

test('requests only one script at a time and returns ordered raw PCM clips', async t => {
  const {socket, result} = setup(t);
  const lines = [story.title, ...story.points.map(p => p.text)];
  for (const [index, text] of lines.entries()) {
    assert.equal(socket.sent.length, index + 1);
    const {type, response} = socket.sent[index];
    assert.equal(type, 'response.create');
    assert.equal(response.conversation, 'none');
    assert.match(response.instructions, /台灣華語/);
    assert.deepEqual(response.output_modalities, ['audio']);
    assert.deepEqual(response.audio.output.format, {type: 'audio/pcm', rate: 24000});
    assert.deepEqual(response.input, [{type: 'message', role: 'user', content: [{type:'input_text', text}]}]);
    socket.message({type: 'response.created'});
    socket.audio([index, 0]);
    socket.audio([2, 1]);
    socket.done();
  }
  assert.deepEqual(await result, lines.map((_, i) => Buffer.from([i, 0, 2, 1])));
  assert.equal(socket.closed, true);
});

test('invalid scripts and pre-cancelled jobs never connect', async () => {
  const options = {connect: () => assert.fail('unexpected connection')};
  for (const input of [{...story, title: ' '}, {...story, points: []},
    {...story, points: [{text: '字'.repeat(161)}]}, {...story, points: Array(5).fill({text:'一'})}]) {
    await assert.rejects(narrate(input, undefined, options), failed);
  }
  await assert.rejects(narrate(story, AbortSignal.abort(), options), {name: 'AbortError'});
});

test('cancellation interrupts a partially received clip', async t => {
  const {socket, controller, result} = setup(t);
  socket.audio([1, 2]);
  controller.abort();
  socket.done();
  await assert.rejects(result, {name: 'AbortError'});
  assert.equal(socket.sent.length, 1);
  assert.equal(socket.terminated, true);
});

test('timeout covers the handshake and tolerates a late socket error', async t => {
  const {socket, result} = setup(t, {open: false, timeoutMs: 5});
  await assert.rejects(result, {code: 'NARRATION_TIMEOUT'});
  socket.emit('error', new Error('connection aborted'));
  assert.equal(socket.terminated, true);
});

for (const [name, send] of [
  ['socket error', s => s.emit('error', new Error('upstream detail'))],
  ['early close', s => s.emit('close')],
  ['API error', s => s.message({type: 'error', error: {message: 'upstream detail'}})],
  ['invalid JSON', s => s.emit('message', '{')],
  ['incomplete response', s => { s.audio([1,2]); s.done('incomplete'); }],
  ['missing audio', s => s.done()],
  ['silence', s => { s.audio([0,0]); s.done(); }],
  ['odd byte count', s => { s.audio([1]); s.done(); }],
  ['bad base64', s => s.message({type: 'response.output_audio.delta', delta: '!!AQI='})],
  ['oversized clip', s => { s.audio(Buffer.alloc(30 * 48000, 1)); s.audio([1,2]); }]
]) {
  test('rejects ' + name + ' without exposing upstream errors', async t => {
    const {socket, result} = setup(t);
    send(socket);
    await assert.rejects(result, {...failed, message: failed.code});
    assert.equal(socket.terminated, true);
  });
}

test('the entire recording has a separate duration limit', async t => {
  const input = {...story, points: Array(3).fill({text: '重點'})};
  const {socket, result} = setup(t, {input});
  for (let i = 0; i < 4; i++) {
    socket.audio(Buffer.alloc(26 * 48000, 1));
    socket.done();
  }
  await assert.rejects(result, failed);
});
