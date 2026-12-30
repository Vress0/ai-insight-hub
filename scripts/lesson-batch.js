'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {readFeed}=require('../feed');
const guides=require('../guides');
const reader=require('../reader');
const stories=require('../video-story');
const format=require('../lesson-format');
const {isId}=require('../video-voice');
const {compose,reserve,requestBody,promptVersion}=require('./lesson-openai');
const translations=require('../guides/zh-TW.json'),readmes=require('../readme/zh-TW.json'),notes=require('../guides/lessons.json');
const cap=20*4000000;
const slots=192;
const featured=['tw-b644a3372d27082ed5a4','official-cafa28babd98a68fd2cb','hn-51089914',
  'tw-b4135ab18ec8d1d87c8c','research-dc6c7af1d21c13136bdb','hn-51112857','gh-138552196',
  'research-6792515fdd87e35fc127','official-2270658696fa7f50e7b7','gh-224908244','tw-31ccb500161877f66ec8','hn-51113290'];
const month=now=>new Date(now+8*3600000).toISOString().slice(0,7);
const dollars=units=>'$'+(units/4000000).toFixed(5);
const read=name=>JSON.parse(fs.readFileSync(name,'utf8'));
const write=(name,data)=>fs.writeFileSync(name,JSON.stringify(data)+'\n');
const fresh=()=>({version:1,enabled:false,pilot:[],months:{},tries:{},published:{}});
function available(ledger,now){
  const used=ledger.months[month(now)]??0;
  if(ledger.version!==1||!Number.isSafeInteger(used)||used<0)throw Error('Invalid spend ledger');
  // Avoid starting work across a Taipei month boundary.
  return month(now+32*60000)!==month(now)?0:Math.max(0,Math.floor((cap-used)/reserve));
}
async function candidates(feed,ledger,now){
  const list=[];
  for(const part of Object.values(feed.sources)){
    for(const article of part.items){
      if(!isId(article.id)||article.source==='manual')continue;
      const x=guides.localize(article,translations);
      const base=stories.build(x,guides.view(x,translations),reader.translatedReadme(x,readmes),notes);
      if(!base||base.headlineOnly||!base.points.some(p=>p.label!=='延伸練習'))continue;
      const key=await format.sourceKey(x,base);
      if(ledger.published[x.id]===key)continue;
      const past=ledger.tries[key];
      // A revised writing brief can resolve validation failures sooner.
      // Keep the three-attempt ceiling across every revision.
      if(past&&(past.count>=3||(past.promptVersion===promptVersion&&now-past.time<10*60000)))continue;
      const rank=featured.indexOf(x.id);
      const job={x,base,key,rank:rank<0?100:rank};
      requestBody(job); // Enforce the input bound before any reservation.
      list.push(job);
    }
  }
  return list.sort((a,b)=>a.rank-b.rank||(b.x.firstSeenAt||0)-(a.x.firstSeenAt||0)||
    Date.parse(b.x.date)-Date.parse(a.x.date)||a.x.id.localeCompare(b.x.id));
}
function plan(ledger,jobs,action,now){
  if(!['pilot','activate','batch','pause'].includes(action))throw Error('Unknown action');
  if(action==='pause'){ledger.enabled=false;return []}
  if(action==='activate'){
    if(ledger.pilot.length<3||!ledger.pilot.every(id=>ledger.published[id]))throw Error('Validate three pilot articles first');
    ledger.enabled=true;
  }
  if(action==='batch'&&ledger.retryAfter>now)return [];
  delete ledger.retryAfter;
  const limit=action==='pilot'?Math.max(0,3-ledger.pilot.length):action==='activate'?8:ledger.enabled?slots:0;
  const queue=jobs.slice(0,Math.min(limit,available(ledger,now)));
  const current=month(now);
  // A cancelled runner leaves the entire reservation in place. Only articles
  // actually attempted should consume the content validation retry limit.
  ledger.months[current]=(ledger.months[current]||0)+queue.length*reserve;
  return queue;
}
function reserveJobs(store,work,action,initial,now=Date.now()){
  const file=path.join(store,'ledger.json');
  if(initial&&action!=='pilot'){
    console.log('No pilot has been commissioned.');
    return;
  }
  const ledger=initial?fresh():read(file);
  if(action==='batch'&&!ledger.enabled){console.log('Automatic lessons paused.');return}
  return candidates(readFeed(read(path.join(work,'feed.json'))),ledger,now).then(jobs=>{
    const queue=plan(ledger,jobs,action,now);
    write(file,ledger);
    if(queue.length)write(path.join(work,'queue.json'),{action,period:month(now),queue});
    console.log('Eligible:',jobs.length,'Reserved:',queue.length,'Maximum for run:',dollars(reserve*queue.length));
  });
}
async function complete(store,work,token,create=compose){
  const file=path.join(store,'ledger.json'),ledger=read(file);
  const {queue,period,action}=read(path.join(work,'queue.json'));
  if(!token||month(Date.now())!==period||queue.length>slots||ledger.months[period]<reserve*queue.length)
    throw Error('Missing key or invalid reservation');
  const dir=path.join(store,'cards');
  fs.mkdirSync(dir,{recursive:true});
  // Keep the public archive in sync with the reviewed pilot bundled on Pages.
  for(const row of Object.values(require('../guides/pilot.json'))){
    if(action==='activate'&&ledger.published[row.id]===row.key&&format.valid(row,row.id)){
      const {revision,...data}=row;
      write(path.join(dir,row.id+'.json'),data);
    }
  }
  let cursor=0,stop=false,disable=false,count=0,spent=0,rejected=0;
  const deadline=Date.now()+18*60000;
  async function worker(){
    while(!stop&&cursor<queue.length&&Date.now()<deadline){
      const job=queue[cursor++];
      let result;
      try{result=await create(job,token)}
      catch{result={error:'connection failed',cost:reserve,stop:true,temporary:true}}
      spent+=result.cost;
      if(result.row&&format.valid(result.row,job.x.id)){
        write(path.join(dir,job.x.id+'.json'),result.row);
        ledger.published[job.x.id]=job.key;
        delete ledger.tries[job.key];
        if(action==='pilot'&&!ledger.pilot.includes(job.x.id))ledger.pilot.push(job.x.id);
        count++;
      }else{
        console.warn('Skipped',job.x.id,result.error);
        if(result.stop){
          stop=true;
          if(!result.temporary)disable=true;
        }else{
          ledger.tries[job.key]={promptVersion,count:(ledger.tries[job.key]?.count||0)+1,time:Date.now()};
          if(++rejected>=5&&rejected>count)stop=disable=true;
        }
      }
    }
  }
  const parallel=action==='pilot'?1:action==='activate'?3:5;
  await Promise.all(Array.from({length:parallel},()=>worker()));
  ledger.months[period]+=spent-reserve*queue.length;
  // Back off on a provider or network outage without requiring the owner to
  // reactivate future scheduled runs. A concurrent hard failure still wins.
  if(disable)ledger.enabled=false;
  else if(stop){
    ledger.retryAfter=Date.now()+30*60000;
    console.warn('Temporary failure. Automatic batches will retry after a 30 minute cooldown.');
  }
  write(file,ledger);
  console.log('Validated:',count,'of',cursor,'Usage or maximum charged:',dollars(spent),
    'Month:',dollars(ledger.months[period]),'Enabled:',ledger.enabled);
  if(stop||!count||action==='pilot'&&ledger.pilot.length<3)write(path.join(work,'attention.json'),{stop,count});
}
function publish(store,rev){
  if(!format.revision.test(rev))throw Error('Invalid publication revision');
  const ledger=read(path.join(store,'ledger.json'));
  write(path.join(store,'index.json'),{version:format.version,revision:rev,ids:Object.keys(ledger.published)});
}
async function run(){
  const [command,store,work,arg,init]=process.argv.slice(2);
  if(command==='plan')await reserveJobs(store,work,arg,init==='first');
  else if(command==='generate')await complete(store,work,process.env.OPENAI_API_KEY);
  else if(command==='publish')publish(store,arg);
  else throw Error('Unknown stage');
}
if(require.main===module)run().catch(e=>{console.error('Lesson stage failed:',e.name);process.exitCode=1});
module.exports={fresh,cap,available,candidates,plan,reserveJobs,complete,publish,month};
