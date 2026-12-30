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
  const env={navigator:{userActivation:{hasBeenActive:true}},localStorage:{getItem(){},setItem(){}},
    InsightStudio:{sampleFor:async()=>null},...overrides};
  return vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../reel-audio.js'),'utf8')+'\ncreateReelAudio()',env);
}

test('changing stories cancels the last utterance and ignores its late callbacks',async()=>{
  const calls=[],voice={lang:'zh-TW',localService:true};
  let utterance;
  const player=browser({
    SpeechSynthesisUtterance:class {},
    speechSynthesis:{getVoices:()=>[{lang:'zh-CN'},voice],speak:u=>{utterance=u},cancel:()=>calls.push('cancel')}
  });
  player.prepare('A');
  const plan=await player.plan('A');
  assert.equal(plan.mode,'device');
  player.play(plan,0,'晚到的語音',0,()=>calls.push('end'),()=>calls.push('error'));
  assert.equal(utterance.voice,voice);
  player.prepare('B');
  utterance.onend();utterance.onerror();
  assert.deepEqual(calls,['cancel']);
  player.mute(true);
  assert.equal((await player.plan('B')).mode,'mute');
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
  player.play(plan,0,'',0);
  player.mute(true);player.play(plan,1,'',0);
  player.close();
  assert.equal(started,1);assert.equal(stopped,1);
});
