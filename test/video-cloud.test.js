'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {runInNewContext}=require('node:vm');
const {readFileSync}=require('node:fs');
const {webcrypto}=require('node:crypto');
const InsightVoice=require('../video-voice');
const story={id:'hn-111',title:'公開標題',points:[{label:'重點',text:'公開摘要'}],notes:'private'};
const auth='github_pat_'+'y'.repeat(64);
function client({fail=false,device={},status,headers={},checkDispatch}={}){
  const calls=[],saved=new Map();
  const ctx={...device,AbortSignal,InsightVoice,Blob,setTimeout,clearTimeout,sessionStorage:{
    getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)
  },fetch:async(url,opts)=>{
    assert.equal(new URL(url).origin,'https://api.github.com');
    assert.equal(opts.headers.Authorization,'Bearer '+auth);
    calls.push(url);
    if(url.endsWith('/user'))return Response.json({login:'Vress0'},{headers});
    if(status)return Response.json({message:'denied'},{status,headers});
    if(url.endsWith('/dispatches')){
      assert.equal(opts.method,'POST');
      if(checkDispatch)checkDispatch(JSON.parse(opts.body));
      else assert.deepEqual(JSON.parse(opts.body),{ref:'main',inputs:{article_id:story.id,voice:'marin',script_key:await InsightVoice.key(story)}});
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
test('rejects an OpenAI key before network access and never writes a token to sessionStorage',async()=>{
  const {api,calls,saved}=client();
  await assert.rejects(api.authorize('sk-not-a-real-key',signal));
  await assert.rejects(request(api));
  assert.equal(calls.length,0);
  await api.authorize(auth,signal);
  assert(!api.isRemembered());
  const [a,b]=await Promise.all([request(api),request(api)]);
  assert.equal(a.type,'video/mp4');
  assert.equal(b.size,a.size);
  assert.equal((await request(api)).size,a.size);
  assert.equal(calls.filter(x=>x.endsWith('/dispatches')).length,1);
  assert(!JSON.stringify([...saved]).includes(auth));
  api.logout();
  assert(!api.authorized());
});

// Just the IDB calls used by the credential vault. Node structuredClone
// exercises Web Crypto's real CryptoKey serialization, including key usages.
function browser(){
  const entries=new Map(),storage=new Map();
  const device={crypto:webcrypto,TextEncoder,TextDecoder,location:{origin:'https://example.org'},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    indexedDB:{open(){
      const req={result:{close(){},transaction(){
        const tx={objectStore:()=>({
          get:k=>({result:structuredClone(entries.get(k))}),
          put:(value,k)=>entries.set(k,structuredClone(value)),
          delete:k=>entries.delete(k)
        })};
        queueMicrotask(()=>tx.oncomplete());
        return tx;
      }}};
      queueMicrotask(()=>req.onsuccess());
      return req;
    }}};
  return {device,entries,storage};
}

test('trusted device restores locally and forgets credentials on logout',async()=>{
  const {device,entries,storage}=browser();
  const {api}=client({device});
  await api.authorize(auth,signal,{remember:true});
  assert(api.isRemembered());
  const saved=entries.get('owner');
  assert.equal(saved.key.extractable,false);
  assert.equal(saved.key.algorithm.name,'AES-GCM');
  assert.equal(saved.iv.length,12);
  assert(!Buffer.from(saved.cipher).includes(auth));
  assert(!JSON.stringify([...entries,...storage]).includes(auth));
  const restored=client({device});
  await restored.api.ready;
  assert(restored.api.authorized()&&restored.api.isRemembered());
  assert.deepEqual(restored.calls,[]);
  assert.equal((await request(restored.api)).type,'video/mp4');
  const reopened=client({device});
  await reopened.api.ready;
  assert.equal((await request(reopened.api)).type,'video/mp4');
  assert(!reopened.calls.some(s=>s.endsWith('/dispatches')));
  assert(!JSON.stringify([...storage]).includes(auth));
  await restored.api.logout();
  assert.equal(entries.size,0);
  const next=client({device}).api;
  await next.ready;
  assert(!next.authorized());
});

test('opt-out, corrupt records and other origins cannot restore a login',async()=>{
  const {device,entries}=browser();
  const api=client({device}).api;
  await api.authorize(auth,signal,{remember:false});
  assert(api.authorized()&&!api.isRemembered());
  assert.equal(entries.size,0);
  await api.authorize(auth,signal,{remember:true});
  const foreign=client({device:{...device,location:{origin:'https://unrelated.example'}}}).api;
  await foreign.ready;
  assert(!foreign.authorized());
  entries.get('owner').cipher=new ArrayBuffer(3);
  const broken=client({device}).api;
  await broken.ready;
  assert(!broken.authorized());
});

test('explicitly expired credentials and login interrupted by logout cannot be retained',async()=>{
  const {device,entries}=browser();
  const expired=client({device,headers:{'github-authentication-token-expiration':'2021-01-01T00:00:00Z'}});
  await assert.rejects(expired.api.authorize(auth,signal),/已過期/);
  const {api}=client({device});
  const attempt=assert.rejects(api.authorize(auth,signal),/狀態已變更/);
  await api.logout();
  await attempt;
  assert(!api.authorized());
  assert.equal(entries.size,0);
});

test('temporary failures retain the credential, explicit denial removes it',async()=>{
  const {device,entries}=browser();
  await client({device}).api.authorize(auth,signal);
  for(const response of [{status:403,headers:{'retry-after':'30'}},{status:429},{fail:true},{status:503}]){
    const {api}=client({device,...response});
    await api.ready;
    await assert.rejects(request(api));
    assert(api.isRemembered());
    assert(entries.has('owner'));
  }
  for(const status of [401,403]){
    const {api}=client({device,status});
    await api.authorize(auth,signal);
    await assert.rejects(request(api),/重新授權/);
    assert(!api.authorized());
    assert(!entries.has('owner'));
  }
});
test('never automatically retries a paid submission after a network failure',async()=>{
  const {api,calls}=client({fail:true});
  await api.authorize(auth,signal);
  await assert.rejects(request(api),/timeout/);
  assert.equal(calls.filter(x=>x.endsWith('/dispatches')).length,1);
});
test('exports pin lesson revision and mode without disclosing source text, and cache only matching jobs',async()=>{
  const requests=[];
  const {api}=client({checkDispatch:data=>requests.push(data)});
  await api.authorize(auth,signal);
  const hash=await InsightVoice.key(story);
  const entry={...story,mode:'practice',lessonRevision:'1'.repeat(40),lessonKey:'e'.repeat(64)};
  const submit=patch=>api.generate({hash,story:{...entry,...patch},voice:'studio',signal,report(){}});
  for(const patch of [{mode:'unknown'},{lessonRevision:'latest'},{lessonKey:entry.title}])
    await assert.rejects(submit(patch));
  assert.deepEqual(requests,[]);
  await submit({});
  await submit({});
  await submit({mode:'principle'});
  assert.equal(requests.length,2);
  assert.deepEqual(requests[0],{ref:'main',inputs:{
    article_id:entry.id,voice:'studio',script_key:hash,mode:entry.mode,
    lesson_revision:entry.lessonRevision,lesson_key:entry.lessonKey
  }});
  assert.equal(requests[1].inputs.mode,'principle');
  assert.equal(api.previous(api.jobKey(entry,hash,'studio')).id,321);
  assert.equal(api.previous(api.jobKey(entry,hash,'marin')),null);
});
