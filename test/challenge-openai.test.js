'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {challenge,validate,requestBody}=require('../scripts/challenge-openai');
const {model}=require('../lesson-format');
const {charge,maxRequestBytes,reserve,outputLimit}=require('../scripts/lesson-openai');
const row=Object.values(require('../guides/pilot.json'))[0];
const job={x:{id:row.id,notes:'private notes'},row,key:row.key};
const usage={input_tokens:1800,output_tokens:1090};
const quizzes=[
  {question:'假設相同工時下，掃描成功的件數多了兩成。若想知道漏掃率，還缺哪一欄？',
    right:'這段時間送入的商品總數',wrong:'這段時間掃描器啟動次數',third:'前一天掃描成功的件數',
    why:'先用送入總數減掉成功件數，再除以送入總數。',
    whyWrong:'同一件商品可能重試，啟動次數不等於商品總數。',
    whyThird:'昨天的成功量無法告訴你今天有多少商品待掃。'},
  {question:'假設舊流程每小時漏掃八件。新流程處理量加倍、漏掃率減半，每小時要補掃幾件？',
    right:'每小時八件',wrong:'每小時四件',third:'每小時十六件',
    why:'處理量乘二、漏掃率除二，相乘後要補掃的件數不變。',
    whyWrong:'只把八除以二，漏算了進貨量也加倍。',
    whyThird:'只把八乘以二，漏算了每件漏掃的機率已減半。'},
  {question:'假設報表顯示掃描成功一百次，入庫卻只有九十件。要驗證是否重複計數，先做哪項檢查？',
    right:'依商品唯一編號彙整當次紀錄',wrong:'比較前後兩天每小時成功量',third:'比對不同班次的人工補掃件數',
    why:'同一編號若有多筆成功紀錄，就能查出重複計數。',
    whyWrong:'每天的進貨量會變動，總數差異無法定位重複紀錄。',
    whyThird:'補掃量反映漏掃情況，查重還得看成功紀錄的編號。'}
];
const answer=(quizzes,usage)=>Response.json({usage,status:'completed',output:[{type:'message',role:'assistant',
  content:[{type:'output_text',text:JSON.stringify({quizzes})}]}]});

test('one metered call produces three independent scenarios without exposing notes, previous answers or storyboard metadata',async()=>{
  let calls=0;
  const result=await challenge(job,'mock',async(url,options)=>{
    calls++;
    assert.equal(url,'https://api.openai.com/v1/responses');
    assert.equal(options.redirect,'error');
    const body=JSON.parse(options.body),input=JSON.parse(body.input);
    assert(Buffer.byteLength(options.body)<=maxRequestBytes);
    assert.equal(body.model,model);assert.equal(body.store,false);
    assert.equal(body.service_tier,'default');
    assert(body.max_output_tokens<=outputLimit);
    assert.equal(body.text.format.strict,true);
    assert.deepEqual(Object.keys(input),['hook','goal','quick','principle','practice']);
    assert.deepEqual(input.quick,row.plan.brief);
    assert.deepEqual(input.principle,row.plan.scenes.slice(0,6).map(s=>s.text));
    assert.deepEqual(input.practice,row.plan.scenes.slice(6).map(s=>s.text));
    assert(!options.body.includes('private notes'));
    assert(!body.input.includes(row.plan.quizzes[0].question));
    return answer(quizzes,usage);
  });
  assert.equal(calls,1);
  assert.deepEqual(result,{quizzes,cost:charge(usage)});
  for(const pilot of Object.values(require('../guides/pilot.json'))){
    assert(Buffer.byteLength(requestBody({x:{id:pilot.id},row:pilot,key:pilot.key}))<=maxRequestBytes);
  }
});

test('invalid or stale lessons never dispatch',async()=>{
  let calls=0;
  for(const candidate of [{...job,key:'other'},{...job,x:{id:'hn-7332'}},{...job,row:null}]){
    await assert.rejects(challenge(candidate,'mock',async()=>{calls++}),/Invalid public lesson/);
  }
  await assert.rejects(challenge(job,'',async()=>{calls++}),/No API credential/);
  assert.equal(calls,0);
});

test('reject duplicate choices, copy-pasted explanations, labels, boilerplate and unsafe or incomplete fields',async()=>{
  assert(validate(quizzes));
  assert(!validate(quizzes.slice(0,2)));
  for(const patch of [{question:quizzes[1].question},{wrong:quizzes[0].right+'。'},
    {third:'以上皆非'},{right:'Ａ、這段時間送入的商品總數'},{whyWrong:quizzes[0].whyThird},
    {whyThird:'選項 B 的資料不夠充分。'},{why:'短句。'},{question:'請你仔細閱讀這一段話再看下一句。'},
    {whyWrong:'這裡想告訴你一個，'},{third:'新的'.repeat(14)},{right:'<script>'},
    {why:'參考 https://example.org 網站。'},{other:'多餘資料'}]){
    const bad=structuredClone(quizzes);Object.assign(bad[0],patch);
    assert.equal(validate(bad),false,JSON.stringify(patch));
  }
  const invalid=await challenge(job,'mock',async()=>answer([],usage));
  assert.deepEqual(invalid,{error:'challenge format',cost:charge(usage)});
});

test('failed requests never retry here and preserve billing and outage behavior',async()=>{
  for(const [status,code,temporary] of [[429,'insufficient_quota',false],[401,'invalid_api_key',false],
    [429,'rate_limit_exceeded',true],[503,'unavailable',true]]){
    const result=await challenge(job,'mock',async()=>Response.json({error:{code}},{status}));
    assert.equal(result.cost,reserve);assert.equal(result.stop,true);assert.equal(result.temporary,temporary);
  }
  const failure=await challenge(job,'mock',async()=>{throw Error('sensitive transport detail')});
  assert.deepEqual(failure,{error:'connection failed',cost:reserve,stop:true,temporary:true});
  assert.equal((await challenge(job,'mock',async()=>answer(quizzes))).cost,reserve);
  const refusal=await challenge(job,'mock',async()=>Response.json({status:'completed',usage,output:[
    {type:'message',role:'assistant',content:[{type:'refusal'}]}]}));
  assert.deepEqual(refusal,{cost:charge(usage),error:'refusal'});
});
test('a selective rewrite preserves other modes and replaces the targeted misconception',async()=>{
  const {weak}=require('../scripts/challenge-openai');
  const bad={...quizzes[1],third:'所有商品都會掃到'};
  assert(weak(bad,1));assert(!weak(quizzes[1],1));
  const revision={...job,row:{...row,challenges:[quizzes[0],bad,quizzes[2]]},review:[1]};
  const result=await challenge(revision,'mock',async(url,{body})=>{
    const request=JSON.parse(body);
    assert.equal(request.text.format.schema.properties.quizzes.minItems,1);
    assert.equal(request.text.format.schema.properties.quizzes.maxItems,1);
    assert.match(request.instructions,/本次只出 principle/);
    return answer([quizzes[1]],usage);
  });
  assert.deepEqual(result.quizzes,quizzes);
  const badCount=await challenge(revision,'mock',async()=>answer(quizzes,usage));
  assert.equal(badCount.error,'review format');
});
