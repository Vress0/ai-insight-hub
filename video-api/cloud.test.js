'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {resolveStory,run}=require('./cloud.js');
const fs=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');

const item={id:'tw-12345678901234567890',source:'tw',title:'快訊',url:'https://example.com/story',
  desc:'這是第一段繁體中文內容。',notes:'personal note',comments:['personal comment']};
const req={id:item.id,voice:'studio',feed:{sources:{tw:{items:[item]}}}};

test('voice jobs accept only a public article, and bind the script to its revision',async()=>{
  const {story,hash}=await resolveStory(req);
  assert.match(hash,/^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(story),/personal/);
  for(const voice of ['marin','cedar','coral'])assert.equal((await resolveStory({...req,voice,expected:hash})).hash,hash);
  await assert.rejects(resolveStory({...req,expected:'different'}));
  await assert.rejects(resolveStory({...req,expected:hash,feed:{sources:{tw:{items:[{...item,title:'新文章'}]}}}}));
});
test('voice jobs reject arbitrary text, unrecognized IDs and unknown voices',async()=>{
  for(const id of ['manual-1','gh-00012','../../input',item.url,'hn-111'])await assert.rejects(resolveStory({...req,id}));
  for(const voice of ['__proto__','',null,'all'])await assert.rejects(resolveStory({...req,voice}));
});

test('no lookup is attempted for invalid lesson identifiers',async()=>{
  for(const patch of [{mode:'unknown'},{mode:['practice']},{mode:'practice',lessonKey:'short'},
    {mode:'practice',revision:'../archive'},{mode:'quick',revision:'f'.repeat(39)},
    {mode:'quick',expected:'x'.repeat(64)},{revision:'1'.repeat(40)}]){
    await assert.rejects(resolveStory({...req,...patch}),/Invalid lesson/);
  }
});

test('only the originally prepared public script may proceed to paid voice',async t=>{
  const work=await fs.mkdtemp(join(tmpdir(),'hub-cloud-test-'));
  t.after(()=>fs.rm(work,{recursive:true,force:true}));
  const now=Date.now(),failed={status:'failed',ts:0,items:[]};
  const record={...item,sourceName:'TechNews 科技新報',url:'https://technews.tw/example/',
    date:new Date(now).toISOString(),firstSeenAt:now,comments:0,metric:0,
    category:'開源工具',eventLabel:'報導'};
  const feed={version:1,generatedAt:now,sources:{hn:failed,gh:failed,tw:{status:'ok',ts:now,items:[record]}}};
  const filename=join(work,'verified-story.json');
  const env={ARTICLE_ID:record.id,VOICE:'marin'};
  await fs.writeFile(join(work,'feed.json'),JSON.stringify(feed));
  await run('prepare',work,env);
  const prepared=JSON.parse(await fs.readFile(filename));
  assert.doesNotMatch(JSON.stringify(prepared),/personal/);
  const jobs=JSON.parse(await fs.readFile(join(work,'jobs.json')));
  assert.equal(jobs[0].key,prepared.hash);
  await assert.rejects(run('openai',work,{...env,VOICE:'cedar'}),/selection changed/);
  await assert.rejects(run('openai',work,env),/OPENAI_API_KEY/);
  prepared.story.title='其他內容';
  await fs.writeFile(filename,JSON.stringify(prepared));
  await assert.rejects(run('openai',work,env),/Invalid prepared script/);
});

test('each mode selects its own public script and quiz, without fetching a lesson when no revision was set',async t=>{
  t.mock.method(require('../scripts/lesson-store.js'),'getLesson',()=>assert.fail('unnecessary archive lookup'));
  const hashes=new Set();
  for(const mode of ['quick','principle','practice']){
    const {story,hash}=await resolveStory({...req,mode});
    assert.equal(story.mode,mode);
    assert.ok(story.quiz?.length);
    assert.equal(story.sceneSeconds.length,story.points.length+1);
    assert.ok(story.points.every(p=>p.visual));
    assert.doesNotMatch(JSON.stringify(story),/personal/);
    hashes.add(hash);
  }
  assert.equal(hashes.size,3);
});

test('a mismatched published lesson cannot be silently replaced by a fallback before a charge',async t=>{
  const revision='2'.repeat(40);
  const get=t.mock.method(require('../scripts/lesson-store.js'),'getLesson',async()=>({key:'f'.repeat(64)}));
  await assert.rejects(resolveStory({...req,voice:'marin',mode:'principle',revision}),/Lesson unavailable/);
  assert.deepEqual(get.mock.calls[0].arguments,[item.id,revision]);
  get.mock.mockImplementation(async()=>undefined);
  await assert.rejects(resolveStory({...req,voice:'marin',mode:'practice',revision}),/Lesson unavailable/);
});

test('the runner uses the exact published scene plan and hash reviewed in the browser',async t=>{
  const format=require('../lesson-format.js'),lessons=require('../lessons.js');
  const base=(await resolveStory(req)).story;
  const row={id:item.id,key:await lessons.sourceKey(item,base),revision:'e'.repeat(40),
    version:format.version,model:format.model,plan:{
      hook:'兩種做法哪一種比較快？',goal:'學會用固定的工作量比較不同做法。',subject:'chart',
      boards:format.layouts.map((layout,i)=>({layout,a:'測試組'+i,b:'目標',c:'達標'})),
      scenes:format.roles.map((label,i)=>({label,text:'第'+i+'次記錄測試資料，這次工作量和之前相同。',board:i%5,focus:i%3})),
      brief:['先決定每次工作量。','計時三次比較結果。','最後確認工作品質。'],
      quizzes:[1,2,3].map(i=>({question:'第'+i+'次要控制什麼？',right:'工作量',wrong:'字體大小',why:'同樣的工作量才容易比較。'}))
    }};
  assert.equal(format.problem(row.plan),'');
  t.mock.method(require('../scripts/lesson-store.js'),'getLesson',async()=>row);
  const browser=lessons.build(item,base,'practice',row);
  const expected=await require('../video-voice.js').key(browser);
  const request={...req,mode:'practice',revision:row.revision,lessonKey:row.key,expected};
  const {story}=await resolveStory(request);
  assert.equal(story.generated,true);
  assert.deepEqual(story,browser);
  await assert.rejects(resolveStory({...request,lessonKey:'a'.repeat(64)}),/article changed/);
  await assert.rejects(resolveStory({...request,mode:'quick'}),/article changed/);
});
