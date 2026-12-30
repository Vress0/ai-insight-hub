'use strict';
// One user activation unlocks one context. Keep it alive across swipes.
// Decoding a neighbouring clip must never start playback or call a paid API.
function createReelAudio(){
  const cache=new Map(),synth=globalThis.speechSynthesis;
  let ctx,node,utterance,serial=0,active,muted=false,activation;
  try{muted=localStorage.getItem('insight.reels.muted')==='1'}catch{}
  function unlock(){
    if(muted)return;
    try{
      if(!ctx||ctx.state==='closed')ctx=new AudioContext();
      if(ctx.state!=='running')activation=Promise.race([
        ctx.resume().catch(()=>{}),new Promise(resolve=>setTimeout(resolve,450))
      ]);
    }catch{ /* Browser speech is still available without Web Audio. */ }
  }
  function stop(){
    serial++;
    if(node){node.stop();node.disconnect();node=null}
    if(utterance){utterance=null;synth.cancel()}
  }
  function mute(value){
    stop();
    muted=value;
    try{localStorage.setItem('insight.reels.muted',value?'1':'0')}catch{}
    if(!muted)unlock();
  }
  async function fetchAudio(story){
    const sample=await InsightStudio.sampleFor(story);
    if(!sample)return null;
    const tracks=await InsightStudio.clipsFor(sample.key,sample.voice);
    if(tracks.length!==story.points.length+1)throw Error('Missing chapter');
    return {tracks,voice:sample.voice};
  }
  function load(story){
    if(!cache.has(story)){
      const pending=fetchAudio(story).catch(()=>null).then(entry=>{
        if(!entry&&cache.get(story)===pending)cache.delete(story);
        return entry;
      });
      cache.set(story,pending);
    }
    return cache.get(story);
  }
  function prepare(story,neighbor){
    stop();active=story;
    for(const k of cache.keys())if(k!==story&&k!==neighbor)cache.delete(k);
    if(!muted)load(story).then(()=>{
      if(active===story&&neighbor&&!muted&&!navigator.connection?.saveData)load(neighbor);
    });
  }
  function deviceVoice(){
    if(!synth||!globalThis.SpeechSynthesisUtterance)return;
    const voices=synth.getVoices().filter(v=>/^zh[-_]|^cmn/i.test(v.lang)&&!/HK|yue/i.test(v.lang));
    return voices.find(v=>/TW|Hant/i.test(v.lang)&&v.localService)||
      voices.find(v=>/TW|Hant/i.test(v.lang))||voices.find(v=>v.localService)||voices[0];
  }
  // Resolve to immutable audio data or a local speech plan. Nothing here
  // can dispatch a workflow, even if a paid export voice was selected.
  async function plan(story){
    if(muted)return {mode:'mute'};
    if(ctx&&ctx.state!=='running')await activation;
    if(ctx&&ctx.state!=='running')return {mode:'locked'};
    const entry=ctx&&await load(story);
    if(active!==story||muted)return {mode:'mute'};
    if(entry)try{
      entry.decoded??=Promise.all(entry.tracks.map(t=>ctx.decodeAudioData(InsightStudio.unpack(t))));
      const clips=await entry.decoded;
      return {mode:'audio',clips,voice:entry.voice};
    }catch{cache.delete(story)}
    if(!ctx&&!navigator.userActivation?.hasBeenActive)return {mode:'locked'};
    const voice=deviceVoice();
    if(voice||synth&&!synth.getVoices().length&&globalThis.SpeechSynthesisUtterance)return {mode:'device',voice};
    return {mode:'unavailable'};
  }
  function play(plan,index,text,offset,onEnd,onError){
    stop();
    const ticket=serial;
    if(muted)return;
    if(plan.mode==='audio'){
      if(ctx?.state!=='running'){onError();return}
      const clip=plan.clips[index];
      if(offset>=clip.duration+.2)return;
      node=ctx.createBufferSource();node.buffer=clip;
      node.connect(ctx.destination);
      node.start(ctx.currentTime+Math.max(.2-offset,0),Math.max(0,offset-.2));
    }else if(plan.mode==='device'){
      const u=utterance=new SpeechSynthesisUtterance(text);
      u.lang=plan.voice?.lang||'zh-TW';
      if(plan.voice)u.voice=plan.voice;
      u.rate=1;
      u.onend=()=>{if(ticket===serial&&utterance===u){utterance=null;onEnd()}};
      u.onerror=()=>{if(ticket===serial&&utterance===u){utterance=null;onError()}};
      try{synth.speak(u)}catch{u.onerror()}
    }
  }
  function close(){
    stop();cache.clear();active=null;
    if(ctx){ctx.close().catch(()=>{});ctx=null}
  }
  return {unlock,mute,prepare,plan,play,stop,close,get muted(){return muted}};
}
