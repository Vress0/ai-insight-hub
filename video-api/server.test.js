'use strict';

// Only a loopback socket and mock stories. No feed, Chromium or ffmpeg required.
const test = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const http = require('node:http');
const {createServer} = require('./server.js');

const json = '{"articleId":"hn-51112857"}';
const fakeMP4 = Buffer.from([0, 0, 0, 24, 102, 116, 121, 112]);

async function setup(t, options = {}) {
  const server = createServer({
    findStory: id => ({id}),
    encode: async () => fakeMP4,
    ...options
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const port = server.address().port;
  return ({method = 'POST', path = '/v1/videos', headers = {}, body = json, signal} = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request({hostname: '127.0.0.1', port, method, path, signal, agent: false,
        headers: {'Content-Type': 'application/json', ...headers}}, async res => {
        try {
          const parts = [];
          for await (const part of res) parts.push(part);
          resolve({status: res.statusCode, headers: res.headers, data: Buffer.concat(parts)});
        } catch (error) { reject(error); }
      });
      req.on('error', reject);
      if (Array.isArray(body)) {
        for (const chunk of body) req.write(chunk);
        req.end();
      } else req.end(body);
    });
}

test('returns a downloadable MP4 only for the requested story', async t => {
  const request = await setup(t, {encode: async story => {
    assert.deepEqual(story, {id: 'hn-51112857'});
    return fakeMP4;
  }});
  const {status, headers, data} = await request({body: JSON.stringify(JSON.parse(json), null, 2)});
  assert.equal(status, 200);
  assert.equal(headers['content-type'], 'video/mp4');
  assert.equal(headers['content-disposition'], 'attachment; filename="hn-51112857.mp4"');
  assert.equal(headers['cache-control'], 'no-store');
  assert.deepEqual(data, fakeMP4);
});

test('denies foreign hosts, origins, unsupported methods, routes, and input before lookup', async t => {
  const findStory = t.mock.fn();
  const request = await setup(t, {findStory});
  for (const [options, status] of [
    [{headers: {Host: 'example.org'}}, 403],
    [{headers: {Origin: 'null'}}, 403],
    [{headers: {Origin: 'https://example.org'}}, 403],
    [{headers: {'Sec-Fetch-Site': 'cross-site'}}, 403],
    [{method: 'OPTIONS'}, 405],
    [{method: 'GET', body: ''}, 405],
    [{path: '/v1/videos?articleId=hn-51112857'}, 404],
    [{path: '/data/feed.json'}, 404],
    [{headers: {'Content-Type': 'text/plain'}}, 415],
    [{headers: {'Content-Encoding': 'gzip'}}, 415],
    [{body: 'x'.repeat(257)}, 413],
    [{body: ['x'.repeat(256), 'x']}, 413],
    ...['', 'null', '{}', '["hn-1"]', '{"articleId":"https://example.org"}',
      '{"articleId":"../config"}', '{"articleId":"manual-1"}', '{"articleId":"hn-1","script":"x"}',
      '{"articleId":"hn-2","articleId":"gh-1"}'].map(body => [{body}, 400])
  ]) {
    const result = await request(options);
    assert.equal(result.status, status, JSON.stringify(options));
    assert.equal(result.headers['access-control-allow-origin'], undefined);
  }
  assert.equal(findStory.mock.callCount(), 0);
});

test('the local studio defaults to principle and pins an optional lesson revision for all routes', async t => {
  const token='unit-test-local-only-authorization';
  const revision='b'.repeat(40);
  const findStory=t.mock.fn(id=>({id,title:'教學',source:'快訊',points:[{label:'例子',text:'試算。'}]}));
  const request=await setup(t,{findStory,token,enabled:true,voice:()=>[Buffer.alloc(2)]});
  assert.equal((await request()).status,200);
  assert.deepEqual(findStory.mock.calls[0].arguments,['hn-51112857','principle',undefined]);
  for(const path of ['/v1/storyboards','/v1/videos','/v1/narrated-videos']){
    const body=JSON.stringify({mode:'practice',articleId:'hn-51112857',lessonRevision:revision});
    assert.equal((await request({path,body,headers:{Authorization:'Bearer '+token}})).status,200);
    assert.deepEqual(findStory.mock.calls.at(-1).arguments,['hn-51112857','practice',revision]);
  }
  for(const body of ['{"articleId":"hn-1","mode":"quick","mode":"practice"}',
    '{"articleId":"hn-1","mode":"arbitrary"}','{"articleId":"hn-1","mode":null}',
    '{"articleId":"hn-1","lessonRevision":"main"}','{"articleId":"hn-1","lessonRevision":"../path"}']){
    assert.equal((await request({body})).status,400);
  }
  assert.equal(findStory.mock.callCount(),4);
});

test('missing articles, insufficient content, and rendering errors do not leak data', async t => {
  const request = await setup(t, {
    findStory: id => ({'gh-1': null, 'tw-0123456789abcdef0123': {id}})[id],
    encode: async () => { throw Error('private diagnostic'); }
  });
  for (const [articleId, status] of [['hn-1', 404], ['gh-1', 422], ['tw-0123456789abcdef0123', 500]]) {
    const result = await request({body: JSON.stringify({articleId})});
    assert.equal(result.status, status);
    assert.doesNotMatch(result.data.toString(), /private diagnostic/);
  }
});

test('rejects concurrent renders and aborts the job on disconnect', {timeout: 5000}, async t => {
  const started = Promise.withResolvers();
  const stopped = Promise.withResolvers();
  let calls = 0;
  const request = await setup(t, {encode: async (story, signal) => {
    if (++calls > 1) return fakeMP4;
    started.resolve();
    await once(signal, 'abort');
    stopped.resolve();
    signal.throwIfAborted();
  }});
  const client = new AbortController();
  const first = assert.rejects(request({signal: client.signal}), {name: 'AbortError'});
  await started.promise;
  assert.equal((await request()).status, 429);
  client.abort();
  await Promise.all([first, stopped.promise]);
  assert.equal((await request()).status, 200);
});

test('exports timed scenes without starting an encoder or exposing extra fields', async t => {
  const encode = t.mock.fn();
  const request = await setup(t, {
    findStory: id => ({id,title:'標題',source:'Hacker News',note:'私人資料',
      points:[{label:'實測',text:'文章中的繁中重點。',original:'source quote'}]}),
    encode
  });
  const result = await request({path:'/v1/storyboards'});
  assert.equal(result.status,200);
  const data = JSON.parse(result.data);
  assert.equal(data.articleId,'hn-51112857');
  assert.equal(data.language,'zh-TW');
  assert.equal(data.scenes[0].start,0);
  assert.equal(data.scenes[0].end,data.scenes[1].start);
  assert.equal(data.scenes[1].text,'文章中的繁中重點。');
  assert.equal(data.scenes[1].end,data.duration);
  assert.doesNotMatch(result.data.toString(),/source quote|私人資料/);
  assert.equal(encode.mock.callCount(),0);
});

test('charges require a separate local token and an explicit request for voice', async t => {
  const path='/v1/narrated-videos';
  const token='unit-test-local-only-authorization';
  const options={path,headers:{Authorization:'Bearer '+token}};
  const voice=t.mock.fn(()=>[Buffer.alloc(100)]);
  const encode=t.mock.fn(()=>fakeMP4);
  const disabled=await setup(t,{token,enabled:false,voice,encode});
  assert.equal((await disabled(options)).status,503);
  const request=await setup(t,{token,enabled:true,voice,encode});
  assert.equal((await request({path})).status,401);
  assert.equal((await request({path,headers:{Authorization:'Bearer '+token+'x'}})).status,401);
  assert.equal((await request({...options,headers:{...options.headers,Origin:'https://example.org'}})).status,403);
  const studio=await request({method:'GET',path:'/studio',body:'',headers:{'Sec-Fetch-Site':'cross-site'}});
  assert.equal(studio.status,200);
  assert.equal(studio.data.includes(token),false);
  assert.match(studio.headers['content-security-policy'],/frame-ancestors 'none'/);
  assert.equal((await request()).status,200);
  assert.equal(encode.mock.calls[0].arguments[2],undefined);
  assert.equal(voice.mock.callCount(),0);
  assert.equal((await request(options)).status,200);
  assert.equal(voice.mock.callCount(),1);
  assert.ok(Buffer.isBuffer(encode.mock.calls[1].arguments[2][0]));
});

test('voice errors do not leak credentials or return a silent movie', async t => {
  const token='unit-test-local-only-authorization';
  const encode=t.mock.fn();
  const request=await setup(t,{token,enabled:true,voice:()=>{
    throw Object.assign(new Error('sensitive details'),{code:'NARRATION_FAILED'});
  },encode});
  const result=await request({path:'/v1/narrated-videos',headers:{Authorization:'Bearer '+token}});
  assert.equal(result.status,502);
  assert.equal(encode.mock.callCount(),0);
  assert.deepEqual(JSON.parse(result.data),{error:'narration_failed'});
});
