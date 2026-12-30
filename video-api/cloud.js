'use strict';
// One owner-initiated render. Only an ID, preset and revision identifiers
// are accepted from the site, never a URL or user-entered script.
const fs=require('node:fs/promises');
const path=require('node:path');
const {readFeed}=require('../feed.js');
const {lookup}=require('./server.js');
const {key,lines,voices,isId}=require('../video-voice.js');
const {render}=require('./render.js');
const {validMode,validRevision,checkScript}=require('./limits.js');

function checkRequest({id,voice,mode,revision,lessonKey,expected}){
  if(!isId(id)||!['studio',...voices].includes(voice))throw Error('Unknown article or voice.');
  if((mode!==undefined&&!validMode(mode))||
     (revision!==undefined&&(!mode||!validRevision(revision)))||
     (lessonKey!==undefined&&(!mode||typeof lessonKey!=='string'||!/^[a-f0-9]{16,64}$/.test(lessonKey)))||
     (expected!==undefined&&(typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected))))
    throw Error('Invalid lesson mode or revision.');
}

async function verify(story,{id,expected,mode,lessonKey}){
  if(!checkScript(story)||story.id!==id||story.mode!==mode)
    throw Error('Article missing or insufficient Chinese highlights.');
  const hash=await key(story);
  if((expected&&hash!==expected)||(lessonKey&&story.lessonKey!==lessonKey))
    throw Error('The article changed. Refresh before generating.');
  return {story,hash};
}

async function resolveStory(input){
  checkRequest(input);
  const {id,feed,mode,revision}=input;
  return verify(await lookup(id,feed,mode,revision),input);
}

async function run(action,work,env=process.env){
  const {ARTICLE_ID:id,VOICE:voice,OPENAI_API_KEY}=env;
  const input={id,voice,mode:env.LESSON_MODE||undefined,revision:env.LESSON_REVISION||undefined,
    lessonKey:env.LESSON_KEY||undefined,expected:env.SCRIPT_KEY||undefined};
  checkRequest(input);
  // Pin the verified story before loading a paid credential. The narration
  // and renderer read the very same scene data, even across archive updates.
  const pinned=path.join(work,'verified-story.json');
  let result;
  if(action==='prepare'||(!input.mode&&action==='render')){
    const feed=readFeed(JSON.parse(await fs.readFile(path.join(work,'feed.json'),'utf8')));
    result=await resolveStory({...input,feed});
  }else{
    const prepared=JSON.parse(await fs.readFile(pinned,'utf8'));
    if(prepared.voice!==voice||prepared.revision!==input.revision)
      throw Error('Lesson selection changed.');
    result=await verify(prepared.story,input);
    if(result.hash!==prepared.hash)throw Error('Invalid prepared script.');
  }
  const {story,hash}=result;
  const script=lines(story);
  const paths=script.map((_,i)=>path.join(work,hash+'-'+i+'.pcm'));
  if(action==='prepare'){
    await fs.writeFile(pinned,JSON.stringify({story,hash,voice,revision:input.revision}),{mode:0o600});
    await fs.writeFile(path.join(work,'jobs.json'),JSON.stringify([{key:hash,lines:script}]));
    return;
  }
  if(action==='openai'){
    if(!voices.includes(voice)||!OPENAI_API_KEY)throw Error('Check OPENAI_API_KEY and the selected voice.');
    const clips=await require('./narration.js').narrate(story,AbortSignal.timeout(490000),{voice});
    if(clips.length!==script.length)throw Error('Incomplete voice track');
    for(const [i,clip] of clips.entries())await fs.writeFile(paths[i],clip,{mode:0o600});
    return;
  }
  if(action!=='render')throw Error('Unknown command');
  const clips=await Promise.all(paths.map(name=>fs.readFile(name)));
  const movie=await render(story,AbortSignal.timeout(720000),clips);
  await fs.writeFile(path.join(work,'insight.mp4'),movie);
}

if(require.main===module)run(process.argv[2],process.argv[3]).catch(error=>{
  // Do not log response bodies, prompts or credentials from the remote service.
  console.error(process.argv[2]==='openai'?'OpenAI narration failed. Check key, quota and Realtime permissions.':error.message);
  process.exitCode=1;
});
module.exports={resolveStory,run};
