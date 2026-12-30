'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const story=require('../video-story');
const voice=require('../video-voice');
const lessons=require('../guides/lessons.json');
const index=new Set(require('../voices/index.json'));

test('lessons need the original URL, title and id, with no fallback to a different article',()=>{
  const [id,row]=Object.entries(lessons)[0];
  const item={id,source:id.split('-')[0],title:row.sourceTitle,url:row.sourceUrl};
  assert.equal(story.match(item,lessons),row);
  for(const patch of [{id:'absent'},{source:'manual'},{title:'另一則新聞'},{url:item.url+'-2'}])
    assert.equal(story.match({...item,...patch},lessons),undefined);
  for(const patch of [{url:'invalid'},{rows:[]},{kind:'other'}])
    assert.equal(story.match(item,{[id]:{...row,...patch}}),undefined);
});

test('each lesson keeps its own provenance, displayable chapters, and matching audio when published',async()=>{
  for(const [id,row] of Object.entries(lessons)){
    const x={id,source:id.split('-')[0],title:row.sourceTitle,url:row.sourceUrl};
    const s=story.build(x,null,null,lessons);
    assert.equal(s?.kind,row.kind,id);
    assert.equal(s?.url,row.url,id);
    assert.equal(s.source,story.kinds[row.kind]);
    assert.deepEqual(voice.lines(s),[row.title,...row.rows.map(r=>r[1])]);
    if(row.extraUrl)assert.equal(new URL(row.extraUrl).protocol,'https:');
    if(row.quiz){
      assert.equal(row.quiz.length,4,id);
      assert.notEqual(row.quiz[1],row.quiz[2]);
    }
    if(row.chart){
      assert(row.chart.at>0&&row.chart.at<=s.points.length);
      for(const [,value] of [row.chart.a,row.chart.b])assert(Number.isFinite(value)&&value>=0);
    }
    const key=await voice.key(s);
    if(row.kind!=='lesson')assert(index.has(key),id);
    if(index.has(key)){
      const tracks=JSON.parse(fs.readFileSync(path.join(__dirname,'../voices',key+'.json'),'utf8'));
      assert.equal(tracks.length,s.points.length+1,id);
      assert(tracks.every(t=>Buffer.from(t,'base64').length>1500),id);
    }
  }
});

function browser(overrides={}){
  const env={AbortController,setTimeout,navigator:{userActivation:{hasBeenActive:true}},localStorage:{getItem(){},setItem(){}},
    InsightStudio:{sampleFor:async()=>null},...overrides};
  return vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../reel-audio.js'),'utf8')+'\ncreateReelAudio()',env);
}

test('missing narration keeps captions silent, even on a phone with a local Chinese voice',async()=>{
  let calls=0;
  const player=browser({
    SpeechSynthesisUtterance:class {},
    speechSynthesis:{getVoices:()=>[{lang:'zh-TW',localService:true}],speak:()=>calls++},
    AudioContext:class {state='running';async close(){}}
  });
  const article={points:[]};
  player.unlock();player.prepare(article);
  const plan=await player.plan(article);
  assert.equal(plan.mode,'unavailable');
  player.play(plan,0);
  assert.equal(calls,0);
  player.mute(true);
  assert.equal((await player.plan(article)).mode,'mute');
  player.close();
});

test('retrying narration can recover from a slow catalogue, and mute stops the source',async()=>{
  let tries=0,started=0,stopped=0;
  const player=browser({
    AudioContext:class {
      state='running'; currentTime=0;
      async decodeAudioData(){return {duration:3}}
      createBufferSource(){return {connect(){},disconnect(){},start(){started++},stop(){stopped++}}}
      async close(){}
    },
    InsightStudio:{sampleFor:async()=>++tries===1?null:{key:'existing',voice:'studio'},
      clipsFor:async()=>['intro','chapter'],unpack:t=>t}
  });
  const article={points:[{}]};
  player.unlock();player.prepare(article);
  assert.equal((await player.plan(article)).mode,'unavailable');
  const plan=await player.plan(article);
  assert.equal(plan.mode,'audio');
  player.play(plan,0,0);
  player.mute(true);player.play(plan,1,0);
  player.close();
  assert.equal(started,1);assert.equal(stopped,1);
});

function recordings({load=async key=>[key],state='running',saveData=false}={}){
  const downloads=[],events=[],signals=[];
  let contexts=0,allowed=false;
  const player=browser({
    navigator:{connection:{saveData}},
    AudioContext:class {
      currentTime=0;
      constructor(){this.state=state;contexts++}
      async resume(){if(allowed)this.state='running'}
      async decodeAudioData(key){
        events.push('decode '+key);
        return {duration:3,key};
      }
      createBufferSource(){return {
        connect(){},disconnect(){},
        start(){events.push('play '+this.buffer.key)},stop(){events.push('stop '+this.buffer.key)}
      }}
      async close(){events.push('close')}
    },
    InsightStudio:{
      sampleFor:async s=>({key:s.key,voice:'library'}),
      clipsFor:async(key,voice,signal)=>{
        assert.equal(voice,'library');
        downloads.push(key);signals.push(signal);
        return load(key,signal);
      },
      unpack:t=>t
    }
  });
  return {player,downloads,events,signals,allow(){allowed=true},get contexts(){return contexts}};
}
const script=key=>({key,mode:'principle',points:[]});

test('the preloaded next story plays on the same unlocked context and shuts down immediately on departure',async()=>{
  const {player,downloads,events}=recordings();
  const a=script('A'),b=script('B');
  player.unlock();player.prepare(a);
  const plan=await player.plan(a);
  player.play(plan,0);
  await player.prefetch(a,b);
  assert.deepEqual(events,['decode A','play A','decode B']);
  player.prepare(b);
  assert.equal(events.at(-1),'stop A');
  player.play(await player.plan(b),0);
  player.play(plan,0); // A late reveal must not interrupt B.
  assert.deepEqual(downloads,['A','B']);
  assert.equal(events.at(-1),'play B');
  player.close();
  assert.deepEqual(events.slice(-2),['stop B','close']);
});

test('rapid swipes abort abandoned recording requests and cannot start stale audio',async()=>{
  let finish;
  const {player,events,signals}=recordings({load:key=>key==='A'?new Promise(resolve=>{finish=resolve}):[key]});
  const a=script('A'),b=script('B');
  player.unlock();player.prepare(a);
  const earlier=player.plan(a);
  await new Promise(resolve=>setImmediate(resolve));
  player.prepare(b);
  assert.equal(signals[0].aborted,true);
  player.play(await player.plan(b),0);
  finish(['A']);
  player.play(await earlier,0);
  assert.deepEqual(events,['decode B','play B']);
  player.close();
});

test('one tap unlocks subsequent stories after autoplay is denied',async()=>{
  const rec=recordings({state:'suspended'});
  const {player,events}=rec;
  const a=script('A'),b=script('B');
  player.unlock();player.prepare(a);
  assert.equal((await player.plan(a)).mode,'locked');
  rec.allow();player.unlock();
  player.play(await player.plan(a),0);
  player.prepare(b);
  player.play(await player.plan(b),0);
  assert.deepEqual(events,['decode A','play A','stop A','decode B','play B']);
  assert.equal(rec.contexts,1);
  player.close();
});

test('data saver skips the neighboring download and a failed match can retry on tap',async()=>{
  let attempts=0;
  const {player,downloads}=recordings({saveData:true,load:async key=>{
    if(++attempts===1)throw Error('Not ready');
    return [key];
  }});
  const a=script('A'),b=script('B');
  player.unlock();player.prepare(a);
  assert.equal((await player.plan(a)).mode,'unavailable');
  await player.prefetch(a,b);
  assert.deepEqual(downloads,['A']);
  assert.equal((await player.plan(a)).mode,'audio');
  player.close();
});
