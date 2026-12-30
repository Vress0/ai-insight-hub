'use strict';

const http = require('node:http');
const {timingSafeEqual, randomBytes} = require('node:crypto');
const {readFile} = require('node:fs/promises');
const {join} = require('node:path');
const guides = require('../guides.js');
const {translatedReadme} = require('../reader.js');
const {render} = require('./render.js');
const {storyboard} = require('../video-render.js');
const {isId} = require('../video-voice.js');
const {validMode, validRevision} = require('./limits.js');

const HOST = '127.0.0.1';
const PORT = 8787;
const MAX_BODY = 256;
const TIMEOUT = 12 * 60_000;
const VOICE_TIMEOUT = 21 * 60_000;
const speak = (story,signal) => require('./narration.js').narrate(story,signal);
// Use a separate, local credential for the paid operation. Never accept an
// OpenAI key as a browser credential or share one with the UI.
function authorized(req, token) {
  if (!token || token.length < 24 || token === process.env.OPENAI_API_KEY ||
      req.headersDistinct.authorization?.length !== 1) return false;
  const actual = Buffer.from(req.headers.authorization);
  const expected = Buffer.from('Bearer ' + token);
  return actual.length === expected.length && timingSafeEqual(actual,expected);
}
// Allow only flat string fields, in any order. Reject duplicate keys and
// escape sequences before JSON.parse can normalize an ambiguous request.
function parseInput(body) {
  if (!/^[\x20\t\r\n]*\{[a-zA-Z0-9_" ,:\t\r\n-]+\}[\x20\t\r\n]*$/.test(body)) return;
  let data;
  try { data = JSON.parse(body); } catch { return; }
  const fields = Object.keys(data);
  if (fields.length !== body.split(':').length - 1 ||
      fields.some(field => !['articleId', 'mode', 'lessonRevision'].includes(field)) ||
      !isId(data.articleId) || (data.mode !== undefined && !validMode(data.mode)) ||
      (data.lessonRevision !== undefined && !validRevision(data.lessonRevision))) return;
  return {articleId:data.articleId, mode:data.mode ?? 'principle', revision:data.lessonRevision};
}

// The desktop launcher can use the latest public snapshot for this run only.
// Pin one snapshot across script review and paid narration.
async function snapshot(refresh) {
  if (refresh) {
    try {
      const res = await fetch('https://raw.githubusercontent.com/Vress0/ai-insight-hub/insight-data/feed.json',
        {redirect:'error',signal:AbortSignal.timeout(10000)});
      if (res.ok) return require('../feed.js').readFeed(await res.json());
    } catch { /* Fall back to the user's local copy. */ }
    console.warn('無法取得最新文章，將使用電腦中的快照。');
  }
  return JSON.parse(await readFile(join(__dirname, '..', 'data', 'feed.json'), 'utf8'));
}

async function lookup(id, feed, mode, revision) {
  if (!isId(id) || (mode !== undefined && !validMode(mode)) ||
      (revision !== undefined && (!mode || !validRevision(revision)))) return;
  feed ??= await snapshot(false);
  const source = id.split('-')[0];
  const item = feed.sources[source]?.items?.find(x => x.id === id && x.source === source);
  if (!item) return undefined;
  const catalog = require('../guides/zh-TW.json');
  const localized = guides.localize(item, catalog);
  const guide = guides.view(localized, catalog);
  const readme = translatedReadme(localized, require('../readme/zh-TW.json'));
  const base = require('../video-story.js').build(localized, guide, readme, require('../guides/lessons.json'));
  // The collector uses the unexpanded public story as source material.
  if (!base || !mode) return base || null;
  // Only the specific lesson revision used for playback may drive an export.
  // Without a revision, match the browser's offline version without a fetch.
  const lessons = require('../lessons.js');
  const generated = revision ? await require('../scripts/lesson-store.js').getLesson(id, revision) : undefined;
  if (revision && (!generated || generated.key !== await lessons.sourceKey(localized, base)))
    throw Error('Lesson unavailable. Refresh before generating.');
  return lessons.build(localized, base, mode, generated) || null;
}

function localRequest(req, studioPage) {
  const host = req.headers.host;
  const port = req.socket.localPort;
  return req.socket.remoteAddress === HOST && req.headersDistinct.host?.length === 1 &&
    (host === HOST + ':' + port || host === 'localhost:' + port) &&
    (!req.headersDistinct.origin || (req.headersDistinct.origin.length === 1 &&
      req.headers.origin === 'http://' + host)) &&
    (studioPage || !req.headers['sec-fetch-site'] || ['none', 'same-origin'].includes(req.headers['sec-fetch-site']));
}

function createServer({findStory = (id, mode, revision) => lookup(id, undefined, mode, revision),
  encode = render, voice = speak, token, enabled = !!process.env.OPENAI_API_KEY} = {}) {
  let busy = false;
  const server = http.createServer({maxHeaderSize: 8192, headersTimeout: 5000, requestTimeout: 10000,
    connectionsCheckingInterval: 1000}, async (req, res) => {
    res.setHeader('Connection', 'close');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    const fail = (status, error) => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8'});
      res.end(JSON.stringify({error}));
    };

    const studioPage = req.method === 'GET' && req.url === '/studio';
    if (!localRequest(req,studioPage)) return fail(403, 'local_only');
    if (studioPage || (req.method === 'GET' && req.url === '/studio.js')) {
      try {
        const bytes = await readFile(join(__dirname,studioPage?'studio.html':'studio.js'));
        res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; media-src blob:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'");
        res.setHeader('Referrer-Policy','no-referrer');
        res.writeHead(200,{'Content-Type':(studioPage?'text/html':'text/javascript')+'; charset=utf-8'});
        return res.end(bytes);
      } catch { return fail(503,'setup_required'); }
    }
    const narrated = req.url === '/v1/narrated-videos';
    const scriptOnly = req.url === '/v1/storyboards';
    if (!scriptOnly && !narrated && req.url !== '/v1/videos') return fail(404, 'unknown_route');
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return fail(405, 'post_only');
    }
    if (narrated && !enabled) return fail(503,'openai_not_configured');
    if (narrated && !authorized(req,token)) return fail(401,'invalid_local_token');
    if (req.headersDistinct['content-type']?.length !== 1 || req.headersDistinct['content-encoding'] ||
        !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']))
      return fail(415, 'json_only');
    if (Number(req.headers['content-length']) > MAX_BODY) return fail(413, 'input_too_large');

    let body = '';
    try {
      for await (const chunk of req.iterator({destroyOnReturn: false})) {
        if (body.length + chunk.length > MAX_BODY) return fail(413, 'input_too_large');
        body += chunk.toString('latin1'); // All accepted keys and IDs are ASCII.
      }
    } catch { return fail(400, 'invalid_request'); }
    const input = parseInput(body);
    if (!input) return fail(400, 'invalid_article_id');
    const {articleId:id, mode, revision} = input;
    if (res.destroyed) return;
    if (busy) return fail(429, 'busy');

    busy = true;
    const job = new AbortController();
    const timeout = setTimeout(() => job.abort(), narrated ? VOICE_TIMEOUT : TIMEOUT);
    const disconnect = () => job.abort();
    res.once('close', disconnect);
    try {
      const story = await findStory(id, mode, revision);
      job.signal.throwIfAborted();
      if (story === undefined) return fail(404, 'article_not_found');
      if (story === null) return fail(422, 'insufficient_content');
      if (scriptOnly) {
        const json = JSON.stringify(storyboard(story));
        res.writeHead(200, {'Content-Type': 'application/json; charset=utf-8'});
        return res.end(json);
      }
      const clips = narrated ? await voice(story,job.signal) : undefined;
      job.signal.throwIfAborted();
      if (narrated && !Array.isArray(clips)) return fail(502,'narration_failed');
      const movie = await encode(story, job.signal, clips);
      job.signal.throwIfAborted();
      res.writeHead(200, {
        'Content-Type': 'video/mp4',
        'Content-Length': movie.length,
        'Content-Disposition': 'attachment; filename="' + id + '.mp4"'
      });
      res.end(movie);
    } catch (err) {
      if (job.signal.aborted) return fail(504, 'render_timeout');
      if (err.code === 'OPENAI_API_KEY_REQUIRED') return fail(503,'openai_not_configured');
      if (err.code === 'NARRATION_FAILED') return fail(502,'narration_failed');
      if (err.code === 'NARRATION_TIMEOUT') return fail(504,'narration_timeout');
      if (err.code === 'ENOENT' || err.code === 'MODULE_NOT_FOUND') return fail(503, 'setup_required');
      fail(500, 'render_failed');
    } finally {
      clearTimeout(timeout);
      res.off('close', disconnect);
      busy = false;
    }
  });
  server.maxConnections = 12;
  server.setTimeout(VOICE_TIMEOUT + 15000);
  return server;
}

async function start() {
  const token = process.env.VIDEO_API_TOKEN || 'vh_' + randomBytes(24).toString('hex');
  if (token.length < 24 || token.length > 256 || /^sk-/i.test(token) || token === process.env.OPENAI_API_KEY || !/^[A-Za-z0-9_-]+$/.test(token))
    throw new Error('請使用獨立的 VIDEO_API_TOKEN，至少 24 個英數字、底線或連字號。');
  const feed = await snapshot(process.argv.includes('--refresh'));
  const server = createServer({token,findStory:(id,mode,revision)=>lookup(id,feed,mode,revision)});
  server.listen(PORT, HOST, () => {
    console.log('影片 API 已啟動 http://' + HOST + ':' + PORT + '/v1/videos');
    if (!process.env.OPENAI_API_KEY) console.log('未設定 OPENAI_API_KEY，目前只開放無聲影片及分鏡。');
    else if (!process.env.VIDEO_API_TOKEN && process.stdout.isTTY) console.log('本機配音碼（僅本次有效）',token);
    else if (!process.env.VIDEO_API_TOKEN) console.log('請在互動式終端機啟動或設定 VIDEO_API_TOKEN 以使用配音。');
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    server.close();
    server.closeAllConnections();
  });
}

if (require.main === module) start().catch(err=>{
  console.error(err.code==='ENOENT'?'找不到文章快照，請參考 video-api/README.md。':err.message);
  process.exitCode=1;
});

module.exports = {createServer, lookup};
