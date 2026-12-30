'use strict';
// One owner-initiated render. Only an ID and voice are accepted from the site.
// The current data branch supplies the script, never a URL or user-entered text.
const fs=require('node:fs/promises');
const path=require('node:path');
const {readFeed}=require('../feed.js');
const {lookup}=require('./server.js');
const {key,lines,voices,isId}=require('../video-voice.js');
const {render}=require('./render.js');

async function resolveStory({id,voice,expected,feed}){
  if(!isId(id)||!['studio',...voices].includes(voice))throw Error('Unknown article or voice.');
  const story=await lookup(id,feed);
  if(!story)throw Error('Article missing or insufficient Chinese highlights.');
  const hash=await key(story);
  if(expected&&hash!==expected)throw Error('The article changed. Refresh before generating.');
  return {story,hash};
}

async function run(action,work,{ARTICLE_ID:id,VOICE:voice,SCRIPT_KEY:expected,OPENAI_API_KEY}=process.env){
  const feed=readFeed(JSON.parse(await fs.readFile(path.join(work,'feed.json'),'utf8')));
  const {story,hash}=await resolveStory({id,voice,expected,feed});
  const script=lines(story);
  const paths=script.map((_,i)=>path.join(work,hash+'-'+i+'.pcm'));
  if(action==='prepare'){
    await fs.writeFile(path.join(work,'jobs.json'),JSON.stringify([{key:hash,lines:script}]));
    return;
  }
  if(action==='openai'){
    if(!voices.includes(voice)||!OPENAI_API_KEY)throw Error('Check OPENAI_API_KEY and the selected voice.');
    const clips=await require('./narration.js').narrate(story,AbortSignal.timeout(110000),{voice});
    if(clips.length!==script.length)throw Error('Incomplete voice track');
    for(const [i,clip] of clips.entries())await fs.writeFile(paths[i],clip,{mode:0o600});
    return;
  }
  if(action!=='render')throw Error('Unknown command');
  const clips=await Promise.all(paths.map(name=>fs.readFile(name)));
  const movie=await render(story,AbortSignal.timeout(240000),clips);
  await fs.writeFile(path.join(work,'insight.mp4'),movie);
}

if(require.main===module)run(process.argv[2],process.argv[3]).catch(error=>{
  // Do not log response bodies, prompts or credentials from the remote service.
  console.error(process.argv[2]==='openai'?'OpenAI narration failed. Check key, quota and Realtime permissions.':error.message);
  process.exitCode=1;
});
module.exports={resolveStory,run};
