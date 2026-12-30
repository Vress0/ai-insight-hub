'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {runInNewContext}=require('node:vm');
const {readFileSync}=require('node:fs');
const InsightVoice=require('../video-voice');
const story={id:'hn-111',title:'公開標題',points:[{label:'重點',text:'公開摘要'}],notes:'private'};
const auth='github_pat_'+'y'.repeat(64);
function client({fail=false}={}){
  const calls=[],saved=new Map();
  const ctx={AbortSignal,InsightVoice,Blob,setTimeout,clearTimeout,sessionStorage:{
    getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)
  },fetch:async(url,opts)=>{
    assert.equal(new URL(url).origin,'https://api.github.com');
    assert.equal(opts.headers.Authorization,'Bearer '+auth);
    calls.push(url);
    if(url.endsWith('/user'))return Response.json({login:'Vress0'});
    if(url.endsWith('/dispatches')){
      assert.equal(opts.method,'POST');
      assert.deepEqual(JSON.parse(opts.body),{ref:'main',inputs:{article_id:story.id,voice:'marin',script_key:await InsightVoice.key(story)}});
      if(fail)throw Error('timeout');
      return Response.json({workflow_run_id:321});
    }
    if(url.endsWith('/runs/321'))return Response.json({status:'completed',conclusion:'success'});
    if(url.endsWith('/artifacts'))return Response.json({artifacts:[{id:12,name:'insight.mp4'}]});
    if(url.endsWith('/zip'))return new Response('0000ftyp'+'A'.repeat(1200));
    throw Error('unexpected route');
  }};
  runInNewContext(readFileSync(require.resolve('../video-cloud.js'),'utf8'),ctx);
  return {api:ctx.InsightCloud,calls,saved};
}
const signal=new AbortController().signal;
const request=async api=>api.generate({hash:await InsightVoice.key(story),story,voice:'marin',signal,report(){}});
test('rejects an OpenAI key before network access and never stores a GitHub token',async()=>{
  const {api,calls,saved}=client();
  await assert.rejects(api.authorize('sk-not-a-real-key',signal));
  await assert.rejects(request(api));
  assert.equal(calls.length,0);
  await api.authorize(auth,signal);
  const [a,b]=await Promise.all([request(api),request(api)]);
  assert.equal(a.type,'video/mp4');
  assert.equal(b.size,a.size);
  assert.equal((await request(api)).size,a.size);
  assert.equal(calls.filter(x=>x.endsWith('/dispatches')).length,1);
  assert(!JSON.stringify([...saved]).includes(auth));
  api.logout();
  assert(!api.authorized());
});
test('never automatically retries a paid submission after a network failure',async()=>{
  const {api,calls}=client({fail:true});
  await api.authorize(auth,signal);
  await assert.rejects(request(api),/timeout/);
  assert.equal(calls.filter(x=>x.endsWith('/dispatches')).length,1);
});
