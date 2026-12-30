'use strict';
// Use the lesson ledger, branch lock and reserve. A failed or interrupted
// settlement leaves the maximum possible cost on the remote branch.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const {available,month,publish}=require('./lesson-batch');
const {reserve}=require('./lesson-openai');
const {requestBody,challenge,validate,weak}=require('./challenge-openai');
const {isId}=require('../video-voice');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const write=(file,v)=>fs.writeFileSync(file,JSON.stringify(v)+'\n');
const amount=n=>(n/4000000).toFixed(5);
function pending(store,ledger,now){
  const jobs=[],reviews=[];
  const bundled=require('../guides/pilot.json');
  for(const [id,key] of Object.entries(ledger.published)){
    if(!isId(id))throw Error('Unknown article');
    let row=read(path.join(store,'cards',id+'.json'));
    if(row.key!==key)throw Error('Mismatched article');
    let review;
    if(validate(row.challenges)){
      if(row.challengeReviewed||bundled[id]?.key===key)continue;
      review=[0,1,2].filter(i=>weak(row.challenges[i],i));
      if(!review.length)continue;
    }
    const prev=ledger.challengeTries?.[key];
    if(prev&&(prev.count>=3||now-prev.time<4*60000))continue;
    if(bundled[id]?.key===key){
      const {revision,...pilot}=bundled[id];
      row=pilot;
    }
    const job={x:{id},key,row,review};
    requestBody(job);
    (review?reviews:jobs).push(job);
  }
  // Finish new articles before spending on optional rewrites.
  return jobs.concat(reviews);
}
async function run(store,token,git,create=challenge,limit=960){
  const file=path.join(store,'ledger.json');
  const ledger=read(file);
  // An operator can probe recovery with at most five jobs. A hard billing
  // failure still requires reactivation. Only successful probes clear backoff.
  if(!ledger.enabled||(ledger.retryAfter>Date.now()&&limit>5))return;
  const candidates=pending(store,ledger,Date.now()).slice(0,limit);
  console.log('Awaiting quizzes:',candidates.length);
  const deadline=Date.now()+22*60000;
  let stop=false,hard=false,failed=0,completed=0;
  while(candidates.length&&!stop&&Date.now()<deadline){
    const now=Date.now(),period=month(now);
    const jobs=candidates.splice(0,Math.min(ledger.challengePilot?192:5,available(ledger,now)));
    if(!jobs.length)break;
    if(!token)throw Error('Missing credential');
    ledger.months[period]=(ledger.months[period]||0)+jobs.length*reserve;
    write(file,ledger);
    git('Reserve '+jobs.length+' sets of application questions');
    let cursor=0,spent=0,done=0;
    ledger.challengeTries??={};
    async function worker(){
      while(!stop&&cursor<jobs.length&&Date.now()<deadline&&month(Date.now())===period){
        const job=jobs[cursor++];
        let reply;
        try{reply=await create(job,token)}
        catch{reply={stop:true,temporary:true,cost:reserve,error:'request failed'}}
        if(!Number.isSafeInteger(reply.cost)||reply.cost<0||reply.cost>reserve)throw Error('Invalid usage');
        spent+=reply.cost;
        if(validate(reply.quizzes)){
          const card={...job.row,challenges:reply.quizzes};
          if(job.review){
            card.challengeReviewed=true;
            // A revised question may reuse the identical, already narrated
            // opening scenes. The voice worker computes both hashes itself.
            if(job.review.includes(1))card.previousExercise=job.row.challenges[1];
          }
          write(path.join(store,'cards',job.x.id+'.json'),card);
          delete ledger.challengeTries[job.key];
          completed++;done++;
        }else if(reply.stop){
          stop=true;
          if(!reply.temporary)hard=true;
          console.warn('Stopping',reply.error);
        }else{
          failed++;
          const count=(ledger.challengeTries[job.key]?.count||0)+1;
          ledger.challengeTries[job.key]={count,time:Date.now()};
          console.warn('Retained prior questions',job.x.id,reply.error);
          if(failed>=5&&failed>completed)stop=true;
        }
      }
    }
    await Promise.all(Array.from({length:8},worker));
    ledger.months[period]+=spent-jobs.length*reserve;
    if(!ledger.challengePilot&&done<Math.min(3,jobs.length))stop=true;
    if(!stop&&done){
      ledger.challengePilot=true;
      delete ledger.retryAfter;
    }
    if(hard)ledger.enabled=false;
    else if(stop)ledger.retryAfter=Date.now()+30*60000;
    write(file,ledger);
    const rev=git('Publish '+done+' sets of reviewed application questions',false);
    publish(store,rev);
    git('Refresh the quiz index');
    console.log('Validated:',done,'of',cursor,'charged:',amount(spent),'Month:',amount(ledger.months[period]));
  }
  if(stop)throw Error('Generation paused');
}
if(require.main===module){
  const dir=process.argv[2],token=process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8'}).trim();
  run(dir,token,(message,push=true)=>{
    git('add','ledger.json','cards','index.json');
    git('commit','-qm',message);
    if(push)git('push','origin','HEAD:refs/heads/insight-lessons');
    return git('rev-parse','HEAD');
  },challenge,process.env.PILOT==='true'?5:960).catch(e=>{console.error('Quiz pipeline stopped:',e.name);process.exitCode=1});
}
module.exports={pending,run};
