'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {narrate}=require('./narration');
const {cap,fresh,month}=require('../scripts/lesson-batch');
const {key}=require('../video-voice');
const budget=require('./realtime-budget');

const now=Date.parse('2026-06-18T11:00:00Z'),period=month(now);
const story={id:'hn-1072',title:'測試',points:[{text:'看一個例子。'},{text:'檢查結果。'}]};
const voice='marin',env={ARTICLE_ID:story.id,VOICE:voice,GITHUB_RUN_ID:'1024',GITHUB_RUN_ATTEMPT:'1'};
const usage={input_tokens:200,output_tokens:130,total_tokens:330,
  input_token_details:{cached_tokens:80},output_token_details:{audio_tokens:100,text_tokens:30}};

test('full-input reservation, round-up prices, conservative charging on missing details',()=>{
  assert.equal(budget.perScene,430080);
  assert.equal(budget.charge(usage),8768);
  assert.equal(budget.charge({...usage,input_tokens:201,total_tokens:331}),8771);
  assert.equal(budget.charge({...usage,output_token_details:null}),10880);
  for(const patch of [{input_tokens:-1},{output_tokens:0},{total_tokens:4},{input_tokens:128001},
    {input_token_details:{audio_tokens:2}},{output_tokens:budget.maxOutput+1}]){
    assert.equal(budget.charge({...usage,...patch}),budget.perScene);
  }
  assert.equal(budget.charge(),budget.perScene);
});

test('one monthly shared cap, no double hold, no duplicate refund or month crossover',async()=>{
  const request=await budget.ticket(story,voice,env,now);
  const balance=fresh(),amount=budget.perScene*3;
  balance.months[period]=cap-amount;
  budget.change(balance,request,undefined,now);
  assert.equal(balance.months[period],cap);
  assert.throws(()=>budget.change(balance,request,undefined,now));
  assert.throws(()=>budget.change(balance,{...request,run:'1025-1'},undefined,now));
  assert.throws(()=>budget.change(balance,request,amount+1,now));
  assert.equal(balance.months[period],cap);
  budget.change(balance,request,12345,now);
  assert.equal(balance.months[period],cap-amount+12345);
  assert.throws(()=>budget.change(balance,request,12345,now));
  assert.throws(()=>budget.change(fresh(),request,undefined,Date.parse('2026-06-30T15:53:00Z')));
  assert.throws(()=>budget.change({...fresh(),months:{[period]:-1}},request,undefined,now));
});

test('runner binds receipt to voice, script, attempt, count and only authorizes after a successful push',async t=>{
  t.mock.method(Date,'now',()=>now);
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'voice-budget-'));
  t.after(()=>fs.rmSync(work,{force:true,recursive:true}));
  const local={...env,WORK:work},ledger=fresh();
  fs.writeFileSync(path.join(work,'verified-story.json'),JSON.stringify({story,hash:await key(story),voice}));
  const push=(_,ticket,spent)=>budget.change(ledger,ticket,spent,now);
  await assert.rejects(budget.run('reserve',local,()=>{throw Error('stale remote')}),/stale remote/);
  await assert.rejects(budget.begin(story,voice,local,now));
  await budget.run('reserve',local,push);
  const maximum=budget.perScene*3;
  assert.equal(ledger.months[period],maximum);
  await assert.rejects(budget.begin(story,voice,{...local,GITHUB_RUN_ATTEMPT:'2'},now));
  await assert.rejects(budget.begin(story,'coral',{...local,VOICE:'coral'},now));
  await assert.rejects(budget.begin({...story,title:'替換內容'},voice,local,now));
  await assert.rejects(budget.begin(story,voice,local,Date.parse('2026-06-30T15:57:00Z')));
  const meter=await budget.begin(story,voice,local,now);
  await assert.rejects(budget.begin(story,voice,local,now));
  meter.add(usage);
  assert.throws(()=>meter.finish());
  await assert.rejects(budget.run('settle',local,push));
  assert.equal(ledger.months[period],maximum);
  meter.add(usage);meter.add(undefined);meter.finish();
  await budget.run('settle',local,push);
  assert.equal(ledger.months[period],2*budget.charge(usage)+budget.perScene);
  await assert.rejects(budget.run('settle',local,push));
});

test('every request has a hard output ceiling, no history, tools, images or microphone input',async()=>{
  const socket=new EventEmitter(),sent=[];
  socket.send=s=>sent.push(JSON.parse(s).response);
  socket.close=socket.terminate=()=>{};
  const result=narrate(story,undefined,{connect:()=>socket,voice});
  socket.emit('open');
  for(let i=0;i<3;i++){
    const req=sent[i];
    assert.equal(req.max_output_tokens,budget.maxOutput);
    assert.equal(req.conversation,'none');
    assert.equal(req.tools,undefined);
    assert.deepEqual(req.input.flatMap(m=>m.content.map(c=>c.type)),['input_text']);
    socket.emit('message',JSON.stringify({type:'response.output_audio.delta',delta:'AQI='}));
    socket.emit('message',JSON.stringify({type:'response.done',response:{status:'completed',usage}}));
  }
  assert.equal((await result).length,3);
  assert.equal(sent.length,3);
});

test('studio workflow skips all budget and billable steps and exposes separate credentials',()=>{
  const workflow=fs.readFileSync(path.join(__dirname,'../.github/workflows/video.yml'),'utf8');
  const paid=workflow.split(/\n      - name: /).filter(block=>block.includes('voice !='));
  assert.equal(paid.length,3);
  assert.match(paid[0],/realtime-budget\.js reserve/);
  assert.match(paid[1],/cloud\.js openai/);
  assert.match(paid[2],/realtime-budget\.js settle/);
  assert(!paid[0].includes('OPENAI_API_KEY')&&!paid[2].includes('OPENAI_API_KEY'));
  assert(!paid[1].includes('GITHUB_TOKEN'));
  assert.match(workflow,/persist-credentials: false/);
});

test('hosted narration consumes the persisted authorization before opening even a test connection',async t=>{
  t.mock.method(Date,'now',()=>now);
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'hosted-meter-'));
  t.after(()=>fs.rmSync(work,{force:true,recursive:true}));
  const local={...env,WORK:work,REQUIRE_VOICE_BUDGET:'1'},ledger=fresh();
  for(const [name,value] of Object.entries(local)){
    const previous=process.env[name];
    t.after(()=>{if(previous===undefined)delete process.env[name];else process.env[name]=previous});
    process.env[name]=value;
  }
  const socket=new EventEmitter();
  let calls=0;
  const connect=()=>{
    calls++;
    queueMicrotask(()=>socket.emit('open'));
    return socket;
  };
  socket.close=socket.terminate=()=>{};
  socket.send=()=>queueMicrotask(()=>{
    socket.emit('message',JSON.stringify({type:'response.output_audio.delta',delta:'AQI='}));
    socket.emit('message',JSON.stringify({type:'response.done',response:{status:'completed',usage}}));
  });
  await assert.rejects(narrate(story,null,{voice,connect}));
  assert.equal(calls,0);
  fs.writeFileSync(path.join(work,'verified-story.json'),JSON.stringify({story,hash:await key(story),voice}));
  const push=(_,ticket,spent)=>budget.change(ledger,ticket,spent,now);
  await budget.run('reserve',local,push);
  const clips=await narrate(story,null,{voice,connect});
  assert.equal(clips.length,3);
  await assert.rejects(narrate(story,null,{voice,connect}));
  assert.equal(calls,1);
  await budget.run('settle',local,push);
  assert.equal(ledger.months[period],3*budget.charge(usage));
});
