'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {tracks,bundle,name}=require('../voice-archive');
const {shards}=require('../video-api/voice-library');
test('gapless voice bundle round trips every chapter without aliasing its buffer',()=>{
  const audio=Array.from({length:9},(_,i)=>Buffer.alloc(400+i,128+i).toString('base64'));
  const result=bundle(audio),buffer=result.buffer.slice(result.byteOffset,result.byteOffset+result.length);
  const clips=tracks(buffer);
  assert.deepEqual(clips.map(c=>Buffer.from(c).toString('base64')),audio);
  assert.throws(()=>tracks(buffer.slice(0,-1)));
  new Uint8Array(buffer)[0]=0;
  assert.throws(()=>tracks(buffer));
  assert.throws(()=>name('../lesson'));
});
test('bounded voice shards publish each missing lesson exactly once and skip matching text',()=>{
  const rows=Array.from({length:734},(_,i)=>({key:i.toString(16).padStart(64,'0')}));
  const waiting=shards(rows,new Set([name(rows[0].key)]));
  assert.equal(waiting.length,18);
  assert.equal(new Set(waiting.flat()).size,733);
  assert(!waiting.flat().includes(rows[0]));
  assert.deepEqual(shards(rows,new Set(rows.map(r=>name(r.key)))),[]);
});
test('a changed quiz changes the audio key and all answer positions are reachable',async()=>{
  const r=structuredClone(Object.values(require('../guides/pilot.json'))[0]);
  const {build}=require('../lessons'),{key}=require('../video-voice');
  delete r.challenges;
  const old=build({id:r.id},{id:r.id},'principle',r);
  r.challenges=[{},{},{}];
  const next=build({id:r.id},{id:r.id},'principle',r);
  assert.notEqual(await key(old),await key(next));
  assert.equal(next.answers.length,3);
  assert.equal(new Set(next.answers).size,3);
  assert.equal(next.points.length,8);
  assert.match(next.quiz[0],/漏掃率/);
  const positions=new Set();
  for(let i=1;i<25;i++){
    const id='gh-'+i,s=build({id},{id},'principle',{...r,id});
    positions.add(s.answers.indexOf(s.quiz[1]));
  }
  assert.equal(positions.size,3);
});
test('pending articles are narrated from the exact public preview until a matching lesson is published',async()=>{
  const {previews}=require('../video-api/voice-library');
  const {candidates,fresh}=require('../scripts/lesson-batch');
  const ts=Date.parse('2026-05-01T00:00:00Z');
  const [id,entry]=Object.entries(require('../guides/lessons.json')).find(([k])=>k.startsWith('hn-'));
  const item={id,source:'hn',sourceName:'Hacker News',title:entry.sourceTitle,url:entry.sourceUrl,
    category:'工具',tags:['工具'],desc:'AI',hasBody:true,eventLabel:'更新',metric:10,comments:0,
    discussion:'https://news.ycombinator.com/item?id='+id.slice(3),date:new Date(ts).toISOString(),firstSeenAt:ts};
  const feed={version:1,generatedAt:ts,sources:{gh:{status:'failed',ts:0,items:[]},hn:{status:'ok',ts,items:[item]}}};
  const [{key,x,base}]=await candidates(feed,fresh(),ts);
  const story=require('../lessons').build(x,base,'principle');
  const [job]=await previews(feed,new Map([[id,'outdated']]));
  assert.equal(job.key,await require('../video-voice').key(story));
  assert.equal(job.advanced,false);
  assert.deepEqual(await previews(feed,new Map([[id,key]])),[]);
});
test('only a matching complete recording can supply unchanged chapters of a revised quiz',async()=>{
  const {reuse}=require('../video-api/voice-library');
  const job={key:'c'.repeat(64),before:'a'.repeat(64),lines:['標題','案例','新題目','新解說'],common:2};
  const audio=Array.from({length:4},(_,i)=>Buffer.alloc(500,1+i).toString('base64'));
  const updated=await reuse(job,async url=>{
    assert(url.endsWith(name(job.before)));
    return new Response(bundle(audio));
  });
  assert.deepEqual(updated.prefix,audio.slice(0,2));
  assert.deepEqual(updated.lines,job.lines.slice(2));
  assert.equal(await reuse(job,async()=>new Response(bundle(audio.slice(0,3)))),job);
  assert.equal(await reuse(job,async()=>new Response('Not ready',{status:404})),job);
  assert.equal(await reuse(job,async()=>{throw Error('timeout')}),job);
});
