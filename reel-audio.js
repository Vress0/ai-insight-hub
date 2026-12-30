'use strict';
// A single user activation can unlock a whole reading session. Only use
// recordings matched to the exact script. No speech service runs on the phone.
function createReelAudio(){
  const cache=new Map();
  let ctx,node,active,muted=false,activation;
  try{muted=localStorage.getItem('insight.reels.muted')==='1'}catch{}
  function unlock(){
    if(muted||ctx?.state==='running')return;
    try{
      if(!ctx||ctx.state==='closed')ctx=new AudioContext();
      // On iOS resume() can stay pending until the first trusted tap.
      if(ctx.state!=='running')activation=Promise.race([
        ctx.resume().catch(()=>{}),new Promise(resolve=>setTimeout(resolve,450))
      ]);
    }catch{ /* Leave the captions available on unsupported devices. */ }
  }
  function stop(){
    if(node){
      try{node.stop()}catch{ /* Already ended or context interrupted. */ }
      node.disconnect();node=null;
    }
  }
  function retain(story){
    for(const [key,record] of cache)if(key!==story){
      record.controller.abort();
      cache.delete(key);
    }
  }
  function mute(value){
    stop();
    muted=value;
    try{localStorage.setItem('insight.reels.muted',value?'1':'0')}catch{}
    if(muted)retain(active);
    else unlock();
  }
  async function fetchAudio(story,signal){
    const sample=await InsightStudio.sampleFor(story);
    if(!sample||signal.aborted)return null;
    const tracks=await InsightStudio.clipsFor(sample.key,sample.voice,signal);
    if(!Array.isArray(tracks)||tracks.length!==story.points.length+1)throw Error('Missing chapter');
    return {tracks,voice:sample.voice};
  }
  function load(story){
    if(!cache.has(story)){
      const controller=new AbortController();
      const pending=fetchAudio(story,controller.signal).catch(()=>null).then(entry=>{
        if(!entry&&cache.get(story)?.controller===controller)cache.delete(story);
        return entry;
      });
      cache.set(story,{controller,pending});
    }
    return cache.get(story).pending;
  }
  function decode(entry){
    return entry.decoded??=Promise.all(entry.tracks.map(t=>ctx.decodeAudioData(InsightStudio.unpack(t))))
      .then(clips=>{
        if(clips.some(c=>!Number.isFinite(c.duration)||c.duration<=0))throw Error('Invalid chapter');
        return clips;
      });
  }
  // Wait for the next article's final lesson before requesting its voice.
  // Keep at most the current and next scripts in memory on mobile.
  async function prefetch(story,neighbor){
    if(!neighbor||muted||active!==story||navigator.connection?.saveData||!ctx)return;
    const current=cache.get(story);
    if(current)await current.pending;
    if(muted||active!==story||!ctx)return;
    const entry=await load(neighbor);
    if(!entry||muted||active!==story||ctx?.state!=='running'||neighbor.mode==='practice')return;
    try{await decode(entry)}catch{if(active===story)cache.delete(neighbor)}
  }
  function prepare(story){
    stop();active=story;
    retain(story);
    if(story&&ctx&&!muted)load(story);
  }
  async function plan(story){
    if(muted||active!==story)return {mode:'mute'};
    if(!ctx)return {mode:'unavailable'};
    if(ctx.state!=='running')await activation;
    if(muted||active!==story)return {mode:'mute'};
    if(ctx?.state!=='running')return {mode:'locked'};
    const entry=await load(story);
    if(active!==story||muted)return {mode:'mute'};
    if(entry)try{
      const clips=await decode(entry);
      if(active!==story||muted)return {mode:'mute'};
      return {mode:'audio',story,clips,voice:entry.voice};
    }catch{if(active===story)cache.delete(story)}
    return {mode:'unavailable'};
  }
  function play(plan,index,offset=0){
    if(plan.mode!=='audio'||muted||plan.story!==active)return;
    stop();
    if(ctx?.state!=='running')return 'locked';
    const clip=plan.clips[index];
    if(offset>=clip.duration+.2)return;
    try{
      node=ctx.createBufferSource();node.buffer=clip;
      node.connect(ctx.destination);
      node.start(ctx.currentTime+Math.max(.2-offset,0),Math.max(0,offset-.2));
    }catch{stop();return 'unavailable'}
  }
  function close(){
    stop();retain();active=null;activation=null;
    if(ctx){ctx.close().catch(()=>{});ctx=null}
  }
  return {unlock,mute,prepare,prefetch,plan,play,stop,close,get muted(){return muted}};
}
