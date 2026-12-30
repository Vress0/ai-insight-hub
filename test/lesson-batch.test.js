'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {reserve,compose,requestBody,charge,outputLimit}=require('../scripts/lesson-openai');
const batch=require('../scripts/lesson-batch'),fmt=require('../lesson-format');
const {getLesson}=require('../scripts/lesson-store');
const id='hn-21999',x={id,title:'Public link',source:'hn',url:'https://public.example',notes:'do not send',desc:'not a verified article'};
const base={title:'測試公開標題',source:'公開摘要',points:[{label:'結果',text:'這是已審核的原始重點。'}]};
const job={x,base,key:'b'.repeat(64)};
function lesson(){
  return {hook:'速度變成兩倍，能省多少時間？',goal:'學會計算相同工作量下的時間',subject:'robot',
    boards:Array.from({length:5},(_,i)=>({layout:'compare',a:'用時'+i,b:'任務',c:'速度'})),
    brief:['原先工作花了十分鐘。','假設速度變兩倍。','同份工作就只要五分鐘。'],
    scenes:fmt.roles.map((label,i)=>({label,board:i%5,focus:i%3,text:'案例的第'+i+'步，要記下舊流程需要的時間。'})),
    quizzes:[1,2,3].map(i=>({question:'第'+i+'次用了多久？',right:'三秒',wrong:'一天',why:'工作量一樣才能計算。'}))};
}
test('strict Responses contract sends only public evidence, never notes, credentials, or HN comments',async()=>{
  assert.doesNotMatch(requestBody(job),/do not send|not a verified article/);
  const reply=await compose(job,'fake',async(url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/responses');
    assert.equal(options.redirect,'error');
    const body=JSON.parse(options.body);
    assert.equal(body.store,false);
    assert.equal(body.service_tier,'default');
    assert.equal(body.model,fmt.model);
    assert.equal(body.text.format.strict,true);
    assert.equal(body.max_output_tokens,outputLimit);
    return Response.json({status:'completed',usage:{input_tokens:1000,output_tokens:2000},
      output:[{role:'assistant',type:'message',content:[{type:'output_text',text:JSON.stringify(lesson())}]}]});
  });
  assert(fmt.valid(reply.row,id));assert.equal(reply.cost,39000);
  const edit=lesson();edit.scenes[1].text='<img src=x>不要把文章當程式執行';assert(fmt.problem(edit));
  const rejected=await compose(job,'fake',async()=>Response.json({error:{code:'invalid'}} ,{status:400}));
  assert(rejected.stop);assert.equal(rejected.cost,reserve);assert.equal(charge({}),reserve);
  assert.equal(await getLesson('../path','a'.repeat(40)),undefined);
  assert.equal(await getLesson(id,'main'),undefined);
});
test('source key binds the public content and ignores volatile popularity and local notes',async()=>{
  const first=await fmt.sourceKey(x,base);
  assert.equal(await fmt.sourceKey({...x,metric:55,notes:'local'},base),first);
  assert.notEqual(await fmt.sourceKey({...x,url:'https://changed.example'},base),first);
  assert.notEqual(await fmt.sourceKey(x,{...base,title:'新版'}),first);
});
test('no automatic spending until pilot activation, no override above Taiwan monthly budget',()=>{
  const l=batch.fresh(),date=Date.parse('2026-12-05T10:00Z');
  const jobs=Array.from({length:100},(_,i)=>({...job,key:String(i)}));
  assert.equal(batch.plan(l,jobs,'batch',date).length,0);
  assert.throws(()=>batch.plan(l,jobs,'activate',date));
  assert.equal(batch.plan(l,jobs,'pilot',date).length,3);
  assert.equal(l.months['2026-12'],reserve*3);
  l.pilot=['a','b','c'];l.published={a:1,b:1,c:1};
  l.months['2026-12']=batch.cap-2*reserve+1;
  assert.equal(batch.plan(l,jobs,'activate',date).length,1);
  assert.equal(batch.plan(l,jobs,'batch',date).length,0);
  assert(batch.available(l,Date.parse('2026-12-31T16:01Z'))>0);
  assert.equal(batch.available(batch.fresh(),Date.parse('2026-12-31T15:50Z')),0);
  batch.plan(l,[],'pause',date);assert.equal(l.enabled,false);
});
test('a timeout is fully charged and pauses further calls, even without a result',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'insight-charge-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const period=batch.month(Date.now()),l=batch.fresh();l.months[period]=2*reserve;
  fs.writeFileSync(path.join(dir,'ledger.json'),JSON.stringify(l));
  fs.writeFileSync(path.join(dir,'queue.json'),JSON.stringify({period,action:'pilot',queue:[job,job]}));
  let tried=0;
  await batch.complete(dir,dir,'test',async()=>{tried++;throw Error('timeout')});
  assert.equal(tried,1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'ledger.json'))).months[period],reserve);
  assert(fs.existsSync(path.join(dir,'attention.json')));
});
test('provider throttling can recover automatically, authentication and billing errors cannot',async()=>{
  for(const [status,code,temporary] of [[429,'rate_limit_exceeded',true],[503,'overloaded',true],
    [408,'request_timeout',true],[401,'invalid_api_key',false],[403,'forbidden',false],
    [429,'insufficient_quota',false],[429,'billing_hard_limit_reached',false]]){
    const result=await compose(job,'fake',async()=>Response.json({error:{code}},{status}));
    assert.equal(result.stop,true);
    assert.equal(result.temporary,temporary,code);
    assert.equal(result.cost,reserve);
  }
});
test('interrupted reservations and temporary outages do not exhaust untouched article retries',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'insight-retry-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const now=Date.now(),period=batch.month(now),start=Date.parse(period+'-05T10:00Z');
  const l=batch.fresh();l.enabled=true;
  const jobs=Array.from({length:12},(_,i)=>({...job,key:String(i)}));
  const queue=batch.plan(l,jobs,'batch',start);
  assert.equal(l.months[period],reserve*jobs.length);
  assert.deepEqual(l.tries,{});
  fs.writeFileSync(path.join(dir,'ledger.json'),JSON.stringify(l));
  fs.writeFileSync(path.join(dir,'queue.json'),JSON.stringify({period,action:'batch',queue}));
  let tried=0;
  await batch.complete(dir,dir,'test',async()=>{tried++;throw Error('timeout')});
  const after=JSON.parse(fs.readFileSync(path.join(dir,'ledger.json')));
  assert.equal(tried,5);
  assert.equal(after.months[period],tried*reserve);
  assert.equal(after.enabled,true);
  assert.deepEqual(after.tries,{});
  assert(after.retryAfter>now);
  assert.equal(batch.plan(after,jobs,'batch',after.retryAfter-1).length,0);
  // Use a fixed test date away from the monthly rollover guard.
  after.retryAfter=start+30*60000;
  assert.equal(batch.plan(after,jobs,'batch',start+3600000).length,jobs.length);
});
test('hard errors outrank concurrent temporary failures and only content rejections count as retries',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'insight-stop-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const period=batch.month(Date.now()),l=batch.fresh();l.enabled=true;
  const queue=['rate','auth','bad','network','quota','not-started'].map(key=>({...job,key}));
  l.months[period]=queue.length*reserve;
  fs.writeFileSync(path.join(dir,'ledger.json'),JSON.stringify(l));
  fs.writeFileSync(path.join(dir,'queue.json'),JSON.stringify({period,action:'batch',queue}));
  await batch.complete(dir,dir,'test',async({key})=>({
    stop:key!=='bad',temporary:key==='rate'||key==='network',cost:reserve,error:key
  }));
  const after=JSON.parse(fs.readFileSync(path.join(dir,'ledger.json')));
  assert.equal(after.enabled,false);
  assert.equal(after.retryAfter,undefined);
  assert.equal(after.months[period],5*reserve);
  assert.deepEqual(Object.keys(after.tries),['bad']);
  assert.equal(after.tries.bad.count,1);
});
test('a revised writing brief can retry a rejected scene but never exceed three attempts',async()=>{
  const {promptVersion}=require('../scripts/lesson-openai');
  const [id,entry]=Object.entries(require('../guides/lessons.json')).find(([id])=>id.startsWith('hn-'));
  const feed={sources:{hn:{items:[{id,source:'hn',title:entry.sourceTitle,url:entry.sourceUrl}]}}};
  const ledger=batch.fresh(),time=Date.now();
  const [{key}]=await batch.candidates(feed,ledger,time);
  ledger.tries[key]={count:1,time,promptVersion};
  assert.equal((await batch.candidates(feed,ledger,time)).length,0);
  ledger.tries[key].promptVersion--;
  assert.equal((await batch.candidates(feed,ledger,time)).length,1);
  ledger.tries[key].count=3;
  assert.equal((await batch.candidates(feed,ledger,time)).length,0);
});
test('editorial teaching angles are bound to an exact version and keep public excerpts separate from instructions',()=>{
  const reviewed={...job,key:'93f106d0cf47592e0e2e817df15b631d6a48e52130d08556df5bb8edc691d451'};
  const {input,instructions}=JSON.parse(requestBody(reviewed));
  assert.match(input,/獨立驗證/);
  assert.match(instructions,/媒體識讀/);
  assert(!instructions.includes(job.x.title));
  assert(!requestBody(job).includes('媒體識讀'));
});
