'use strict';
// Prepare a small, editorial selection for devices without a GitHub account.
// Only locally synthesized, public scripts go into this directory.
const fs=require('node:fs/promises');
const path=require('node:path');
const {pack}=require('./pack.js');
const {resolveStory}=require('./cloud.js');

async function samples(dir){
  const feed=JSON.parse(await fs.readFile(path.join(dir,'feed.json'),'utf8'));
  const selected=JSON.parse(await fs.readFile(path.join(dir,'samples.json'),'utf8'));
  const index=[];
  const out=path.join(__dirname,'..','voices');
  await fs.mkdir(out,{recursive:true});
  for(const {id,key,lines} of selected){
    const {story}=await resolveStory({id,expected:key,voice:'studio',feed});
    if(story.points.length+1!==lines.length)throw Error('Invalid selection');
    const clips=await Promise.all(lines.map((_,i)=>fs.readFile(path.join(dir,key+'-'+i+'.pcm'))));
    const audio=await pack(clips);
    await fs.writeFile(path.join(out,key+'.json'),JSON.stringify(audio));
    index.push(key);
  }
  await fs.writeFile(path.join(out,'index.json'),JSON.stringify(index));
}
if(require.main===module)samples(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1});
