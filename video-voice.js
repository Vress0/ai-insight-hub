// The key changes with the article text, even if the link remains unchanged.
(()=>{
  'use strict';
  const lines=story=>[story.title,...story.points.map(p=>p.text)];
  const voices=['marin','cedar','coral'];
  const isId=id=>typeof id==='string'&&/^(?:(?:gh|hn)-[1-9]\d{0,19}|(?:tw|official|research)-[a-f0-9]{20})$/.test(id);
  async function key(story){
    const payload=JSON.stringify(['v1',story.id,...lines(story)]);
    const value=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload));
    return Array.from(new Uint8Array(value),n=>n.toString(16).padStart(2,'0')).join('');
  }
  const api={key,lines,voices,isId};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else globalThis.InsightVoice=api;
})();
