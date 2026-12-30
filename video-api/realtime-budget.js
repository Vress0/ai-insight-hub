'use strict';
// One unit is $0.00000025, shared with lessons and quizzes. See
// https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini
// https://developers.openai.com/api/reference/resources/realtime/client-events#response.create
// https://developers.openai.com/api/reference/resources/realtime/server-events#response.done
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {month,cap}=require('../scripts/lesson-batch');
const {key,voices,isId}=require('../video-voice');
const {checkScript,maxScenes}=require('./limits');

// No history, tools, images or audio input. Bound every request by the entire
// 128k text context ($0.60/M) plus the enforced output cap at the costliest
// output rate ($20/M). The transcript and any reasoning are also covered.
const context=128000,maxOutput=1536;
const units=(input,audio,text)=>Math.ceil((input*12+audio*400+text*48)/5);
const perScene=units(context,maxOutput,0);
const number=n=>Number.isSafeInteger(n)&&n>=0;
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const save=(file,value)=>fs.writeFileSync(file,JSON.stringify(value)+'\n',{mode:0o600,flag:'wx'});
const show=n=>'$'+(n/4000000).toFixed(6);
const sameMonth=(period,now)=>period===month(now)&&period===month(now+12*60000);

function charge(usage){
  const input=usage?.input_tokens,output=usage?.output_tokens;
  const parts=usage?.input_token_details,details=usage?.output_token_details;
  if(!number(input)||!input||input>context||!number(output)||!output||output>maxOutput||
    (parts?.audio_tokens??0)!==0||(parts?.image_tokens??0)!==0||
    (usage.total_tokens!==undefined&&usage.total_tokens!==input+output))return perScene;
  // Price cached text at the full text rate. Incomplete output breakdowns
  // cannot earn the lower transcript price.
  const {audio_tokens:audio,text_tokens:text}=details||{};
  return number(audio)&&audio>0&&number(text)&&audio+text===output?
    units(input,audio,text):units(input,output,0);
}

function change(ledger,ticket,spent,now=Date.now()){
  const {version,months}=ledger;
  const {period,run,count}=ticket;
  const total=months?.[period]??0;
  if(version!==1||!months||Array.isArray(months)||typeof months!=='object'||
    !number(total)||!/^\d{4}-\d\d$/.test(period)||!/^\d+-\d+$/.test(run)||
    !number(count)||count<1||count>maxScenes)throw Error('Invalid monthly ledger or narration ticket');
  const amount=count*perScene;
  ledger.voiceHolds??={};
  if(typeof ledger.voiceHolds!=='object'||Array.isArray(ledger.voiceHolds))throw Error('Invalid voice ledger');
  if(spent===undefined){
    if(!sameMonth(period,now)||total+amount>cap||Object.hasOwn(ledger.voiceHolds,run))
      throw Error('Monthly voice allowance unavailable');
    ledger.voiceHolds[run]={period,amount};
    months[period]=total+amount;
  }else{
    const hold=ledger.voiceHolds[run];
    if(!number(spent)||!spent||spent>amount||hold?.period!==period||hold.amount!==amount||total<amount)
      throw Error('No matching reservation');
    months[period]=total-amount+spent;
    delete ledger.voiceHolds[run];
  }
  return ledger;
}

// A short-lived, one-use receipt is written only after the remote push
// succeeds. A runner crash or a rejected settlement retains the full hold.
async function ticket(story,voice,env=process.env,now=Date.now()){
  if(!checkScript(story)||!voices.includes(voice)||!isId(story.id)||story.id!==env.ARTICLE_ID||
    voice!==env.VOICE||!/^\d+$/.test(env.GITHUB_RUN_ID)||!/^\d+$/.test(env.GITHUB_RUN_ATTEMPT))
    throw Error('Invalid hosted voice request');
  return {run:env.GITHUB_RUN_ID+'-'+env.GITHUB_RUN_ATTEMPT,period:month(now),
    count:story.points.length+1,voice,hash:await key(story)};
}

async function begin(story,voice,env=process.env,now=Date.now()){
  const expected=await ticket(story,voice,env,now);
  const pending=path.join(env.WORK,'voice-pending.json'),active=path.join(env.WORK,'voice-active.json');
  if(!sameMonth(expected.period,now)||JSON.stringify(read(pending))!==JSON.stringify(expected))
    throw Error('Voice reservation did not match');
  fs.renameSync(pending,active);
  const costs=[];
  return {
    add(usage){costs.push(charge(usage))},
    finish(){
      if(costs.length!==expected.count)throw Error('Incomplete voice usage');
      save(path.join(env.WORK,'voice-cost.json'),costs.reduce((a,b)=>a+b,0));
    }
  };
}

function publish(work,request,spent,token){
  if(!token)throw Error('Missing GitHub credential');
  // HTTP credentials live only in the two ledger steps, never the checkout,
  // command line, model process, job output or public repository.
  const env={...process.env,GIT_INDEX_FILE:path.join(work,'voice-ledger-index'),
    GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'http.https://github.com/.extraheader',
    GIT_CONFIG_VALUE_0:'AUTHORIZATION: basic '+Buffer.from('x-access-token:'+token).toString('base64')};
  delete env.GITHUB_TOKEN;
  delete env.OPENAI_API_KEY;
  const git=(args,input)=>execFileSync('git',args,{env,input,encoding:'utf8',stdio:'pipe',timeout:30000}).trim();
  const branch='refs/heads/insight-lessons';
  git(['fetch','--no-tags','--depth=1','origin',branch]);
  const parent=git(['rev-parse','FETCH_HEAD']);
  const [time,...message]=git(['show','-s','--format=%ct %s',parent]).split(' ');
  // Let an outstanding educational batch publish against its own parent.
  // A stale reservation stays charged even after the runner timeout.
  if(message[0]==='Reserve'&&Date.now()-Number(time)*1000<35*60000)
    throw Error('Education batch in progress');
  const ledger=JSON.parse(git(['show',parent+':ledger.json']));
  change(ledger,request,spent);
  const blob=git(['hash-object','-w','--stdin'],JSON.stringify(ledger)+'\n');
  git(['read-tree',parent]);
  git(['update-index','--add','--cacheinfo','100644,'+blob+',ledger.json']);
  const tree=git(['write-tree']);
  const verb=spent===undefined?'Hold':'Settle';
  const commit=git(['-c','user.name=github-actions[bot]','-c','user.email=41898282+github-actions[bot]@users.noreply.github.com',
    'commit-tree',tree,'-p',parent,'-m',verb+' hosted narration allowance']);
  // No force, rebase or retries. A competing writer invalidates this parent.
  git(['push','origin',commit+':'+branch]);
  console.log(verb,show(spent??request.count*perScene),'Month',show(ledger.months[request.period]));
}

async function run(action,env=process.env,write=publish){
  const work=env.WORK;
  if(action==='reserve'){
    const {story,voice,hash}=read(path.join(work,'verified-story.json'));
    const request=await ticket(story,voice,env);
    if(hash!==request.hash)throw Error('Invalid script');
    await write(work,request,undefined,env.GITHUB_TOKEN);
    save(path.join(work,'voice-pending.json'),request);
  }else if(action==='settle'){
    const request=read(path.join(work,'voice-active.json'));
    const spent=read(path.join(work,'voice-cost.json'));
    if(request.run!==env.GITHUB_RUN_ID+'-'+env.GITHUB_RUN_ATTEMPT||!number(spent))throw Error('Invalid usage receipt');
    await write(work,request,spent,env.GITHUB_TOKEN);
  }else throw Error('Unknown metering action');
}

if(require.main===module)run(process.argv[2]).catch(()=>{
  console.error(process.argv[2]==='reserve'?
    'Paid voice unavailable. Check the $20 monthly budget, month boundary and active lesson jobs. Standard voice is free.':
    'Settlement unavailable. Full reservation retained for safety.');
  process.exitCode=1;
});
module.exports={maxOutput,perScene,charge,change,ticket,begin,run};
