'use strict';
const {execFileSync,execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {setTimeout:sleep}=require('node:timers/promises');
const fs=require('node:fs'),path=require('node:path');
const voice=require('../video-voice'),archive=require('../voice-archive');
const fmt=require('../lesson-format'),lessons=require('../lessons');
const {checkScript}=require('./limits'),{pack}=require('./pack');
const run=promisify(execFile);
const ref='refs/heads/insight-voice';
const temp=process.env.RUNNER_TEMP||process.cwd();
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:16*1024*1024,
  env:{...process.env,GIT_INDEX_FILE:path.join(temp,'voice.index')}}).trim();
function current(){
  // A partial fetch obtains only the public tree. No worker needs to download
  // all the previously synthesized audio to add one or two new lessons.
  if(!git('ls-remote','--heads','origin',ref))return '';
  git('fetch','--no-tags','--depth=1','--filter=blob:none','origin',ref);
  return git('rev-parse','FETCH_HEAD');
}
async function publish(files){
  if(!files.length)return;
  const objects=files.map(({name,file})=>[name,git('hash-object','-w',file)]);
  for(let attempt=0;attempt<20;attempt++){
    const head=current();
    if(head)git('read-tree',head);else git('read-tree','--empty');
    const existing=new Set(git('ls-files').split('\n'));
    const add=objects.filter(([name])=>!existing.has(name));
    if(!add.length)return;
    for(const [name,hash] of add)git('update-index','--add','--cacheinfo','100644',hash,name);
    const tree=git('write-tree','--missing-ok');
    const commit=git('commit-tree',tree,...(head?['-p',head]:[]),'-m','Publish '+add.length+' principle recordings');
    try{
      git('push','origin',commit+':'+ref);
      console.log('Published',add.length,'recordings');return;
    }catch{
      // Parallel workers can race on the tip. Retry the append with the same
      // bytes, never force-push or spend time synthesizing those tracks again.
      await sleep(1200+Math.random()*5000+attempt*500);
    }
  }
  throw Error('Failed to append recordings');
}
// Resolve the same public preview as the browser when a new article has no
// matching authored lesson yet (e.g. the monthly allowance is exhausted).
// Never request a paid generation or use a previous version's audio.
async function previews(feed,keys){
  const {readFeed}=require('../feed'),guides=require('../guides'),reader=require('../reader');
  const articles=require('../video-story'),tr=require('../guides/zh-TW.json');
  const readmes=require('../readme/zh-TW.json'),notes=require('../guides/lessons.json');
  const jobs=[];
  for(const part of Object.values(readFeed(feed).sources)){
    for(const item of part.items){
      if(!voice.isId(item.id)||item.source==='manual')continue;
      const x=guides.localize(item,tr),id=x.id;
      const base=articles.build(x,guides.view(x,tr),reader.translatedReadme(x,readmes),notes);
      if(!base||keys.get(id)===await fmt.sourceKey(x,base))continue;
      const story=lessons.build(x,base,'principle');
      if(!checkScript(story))continue;
      jobs.push({id,key:await voice.key(story),lines:voice.lines(story),advanced:false});
    }
  }
  return jobs;
}
async function catalog(dir,feed){
  const index=JSON.parse(fs.readFileSync(path.join(dir,'index.json')));
  const result=new Map(),keys=new Map();
  for(const id of new Set(index.ids)){
    if(!voice.isId(id))throw Error('Bad public id');
    const row=JSON.parse(fs.readFileSync(path.join(dir,'cards',id+'.json')));
    if(!fmt.valid(row,id))throw Error('Invalid lesson '+id);
    const story=lessons.build({id},{id},'principle',row);
    if(!checkScript(story)||!story.generated)throw Error('Invalid script '+id);
    keys.set(id,row.key);
    const job={id,key:await voice.key(story),lines:voice.lines(story),advanced:!!story.challenge};
    if(row.previousExercise&&story.challenge){
      const challenges=[...row.challenges];
      challenges[1]=row.previousExercise;
      const previous=lessons.build({id},{id},'principle',{...row,challenges});
      const prefix=voice.lines(previous).slice(0,story.quizStart);
      if(prefix.length===story.quizStart&&prefix.every((line,i)=>line===job.lines[i])){
        job.before=await voice.key(previous);
        job.common=prefix.length;
      }
    }
    result.set(id,job);
  }
  if(feed)for(const job of await previews(feed,keys))result.set(job.id,job);
  return [...result.values()];
}
function shards(rows,stored,max=18){
  const pending=rows.filter(r=>!stored.has(archive.name(r.key)));
  const parts=Math.min(max,Math.ceil(pending.length/3));
  const out=Array.from({length:parts},()=>[]);
  pending.forEach((item,n)=>out[n%parts].push(item));
  return out;
}
function localPath(job,i){return path.join(temp,job.key+'-'+i+'.pcm')}
async function synthesize(rows,part,speed){
  const queue=path.join(temp,'clips-'+part+'.json');
  fs.writeFileSync(queue,JSON.stringify(rows.map(({key,lines})=>({key,lines}))));
  await run('python',['video-api/neural.py','--model',path.join(temp,'kokoro-int8-multi-lang-v1_1'),
    '--jobs',queue,'--out',temp,'--threads','1','--speaker','22','--speed',String(speed)],
    {timeout:1500000,maxBuffer:8*1024*1024});
}
// Read only a known public bundle. If the old recording is unavailable or
// malformed, synthesize the whole script and publish under the new digest.
async function reuse(job,send=fetch){
  if(!job.before||job.before===job.key||job.common!==job.lines.length-2)return job;
  try{
    const r=await send(archive.root+archive.name(job.before),{redirect:'error',signal:AbortSignal.timeout(12000)});
    if(!r.ok||Number(r.headers.get('content-length'))>archive.limit)return job;
    const tracks=archive.tracks(await r.arrayBuffer());
    if(tracks.length!==job.lines.length)return job;
    const prefix=tracks.slice(0,job.common).map(b=>Buffer.from(b).toString('base64'));
    return {...job,lines:job.lines.slice(job.common),prefix};
  }catch{return job}
}
async function encode(job){
  const clips=job.lines.map((_,i)=>fs.readFileSync(localPath(job,i)));
  if(clips.some(buf=>buf.length<9600||buf.length>1440000))throw Error('Invalid waveform');
  const bytes=archive.bundle([...(job.prefix||[]),...await pack(clips)]);
  const file=path.join(temp,job.key+'.bin');
  fs.writeFileSync(file,bytes);
  clips.forEach((_,i)=>fs.unlinkSync(localPath(job,i)));
  return {name:archive.name(job.key),file};
}
async function main(){
  const [cmd,dir]=process.argv.slice(2);
  const feed=process.env.PUBLIC_ARTICLES;
  const rows=await catalog(dir,feed?JSON.parse(fs.readFileSync(feed)):undefined);
  if(cmd==='plan'){
    const head=current();
    const existing=new Set(head?git('ls-tree','-r','--name-only',head).split('\n'):[]);
    const groups=shards(process.env.READY_ONLY==='true'?rows.filter(r=>r.advanced):rows,existing);
    const matrix=groups.map((jobs,i)=>({i,ids:jobs.map(j=>j.id).join(',')}));
    console.log('Public scripts:',rows.length,'Queued:',groups.flat().length);
    fs.appendFileSync(process.env.GITHUB_OUTPUT,'matrix='+JSON.stringify(matrix)+'\n');
    return;
  }
  if(cmd!=='generate')throw Error('Unknown command');
  const ids=new Set(process.env.ARTICLE_IDS.split(','));
  const queue=rows.filter(row=>ids.has(row.id));
  if(queue.length!==ids.size)throw Error('Invalid voice job');
  const failed=[];
  while(queue.length){
    const batch=await Promise.all(queue.splice(0,queue.length===ids.size?4:8).map(job=>reuse(job)));
    await Promise.all(Array.from({length:Math.min(batch.length,4)},(_,n)=>
      synthesize(batch.filter((_,j)=>j%4===n),n,1.12)));
    const ready=[];
    for(const job of batch){
      try{
        if(job.lines.some((_,i)=>!fs.existsSync(localPath(job,i))))await synthesize([job],0,1.23);
        ready.push(await encode(job));
      }catch{failed.push(job.id)}
    }
    await publish(ready);
  }
  if(failed.length)throw Error('Retry on next pass: '+failed.join(', '));
}
if(require.main===module)main().catch(error=>{console.error(error.message.slice(0,600));process.exitCode=1});
module.exports={catalog,shards,publish,previews,reuse};
