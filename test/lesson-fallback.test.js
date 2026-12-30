'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {example}=require('../lesson-fallback');
const {build}=require('../video-story');
const catalog=require('../guides/lessons.json');

function check(e){
  assert.match(e.subject,/^(robot|code|lab|book|chat|chip|search|chart|shield|image|audio|globe)$/);
  assert.equal(e.labels.length,3);
  assert.equal(e.steps.length,4);
  assert.equal(e.quiz.length,4);
  assert.equal(new Set(e.steps).size,4);
  assert.notEqual(e.quiz[1],e.quiz[2]);
  assert(e.quiz[1].length+e.quiz[3].length<80);
  for(const [size,fields] of [[8,e.labels],[34,[e.hook]],[64,[e.goal,e.concept,e.scenario,...e.steps,e.result,e.caution,...e.quiz]]]){
    for(const text of fields){
      assert.match(text,/\p{Script=Han}/u);
      assert(text.length<=size,text);
    }
  }
}

function curated(id){
  const row=catalog[id];
  const x={id,source:id.split('-')[0],title:row.sourceTitle,url:row.sourceUrl};
  return example(x,build(x,null,null,catalog));
}

test('curated previews teach with worked numbers and a separate exercise',()=>{
  const scanner=curated('tw-b644a3372d27082ed5a4');
  assert.match(scanner.result,/九成/);
  assert.match(scanner.caution,/試算.*報導/);
  assert.match(scanner.quiz[1],/總件數/);
  const qodo=curated('official-cafa28babd98a68fd2cb');
  assert.match(qodo.result,/十二分鐘.*八分鐘.*三分之一/);
  assert.equal(qodo.quiz[1],'六分鐘');
  const topics=new Set();
  for(const id of Object.keys(catalog)){
    const e=curated(id);
    check(e);
    topics.add(e.scenario);
  }
  assert(topics.size>=20);
});

const story=(title,text='文章重點')=>({title,points:[{label:'案例',text}]});
test('select a related exercise from the actual subject across sources',()=>{
  for(const [source,title,clue,subject] of [
    ['research','JokeBench 幽默評測','笑點','chat'],
    ['research','影像分割模型','標記','image'],
    ['tw','模型量化','參數','chip'],
    ['official','跨對話記憶','偏好','chat'],
    ['hn','語音辨識','語音','audio']
  ]){
    const e=example({source},story(title));
    check(e);
    assert.equal(e.subject,subject,title);
    assert(e.labels.join('').includes(clue),title);
  }
  const x={source:'gh',title:'author/tool',desc:'Speech recognition',notes:'私人筆記',comments:['留言']};
  const e=example(x,story('tool'));
  assert.equal(e.subject,'audio');
  assert.doesNotMatch(JSON.stringify(e),/私人筆記|留言|tool/);
  assert.equal(example({...x,desc:''},story('tool','練習做影像分割。')).subject,'image');
});

test('a headline or a background reference cannot license claims about the linked page',()=>{
  const x={id:'tw-b644a3372d27082ed5a4',source:'tw',title:'語音辨識'};
  const headline={...story(x.title),kind:'article',id:x.id,headlineOnly:true,quiz:['未證實','是','否','傳言']};
  const e=example(x,headline);
  check(e);
  assert.match(e.hook,/只有標題/);
  assert.doesNotMatch(JSON.stringify(e),/傳言|未證實|語音辨識|掃描/);
  assert.deepEqual(example(x,null),e);
  const reference={...story('背景資料','這裡介紹模型量化。'),kind:'related',id:x.id};
  assert.equal(example(x,reference).subject,'chip');
});

test('independent previews keep valid editorial questions and ignore malformed ones',()=>{
  const x={source:'official'},base=story('模型量化');
  const initial=example(x,base);
  const quiz=['每個參數所占的空間減半，參數總數不變，權重容量如何變化？','減半','加倍','把每個參數所占的空間乘以參數數量。'];
  const e=example(x,{...base,quiz});
  assert.deepEqual(e.quiz,quiz);
  e.steps[0]='修改'; e.labels.pop(); e.quiz.pop();
  assert.deepEqual(example(x,base),initial);
  assert.equal(quiz.length,4);
  for(const invalid of [quiz.slice(0,3),['題','是','是','重複'],['題','可以','不行','<script>']]){
    assert.deepEqual(example(x,{...base,quiz:invalid}),initial);
  }
});

test('standalone browser preview agrees with the Node renderer without network or storage',()=>{
  const env={};
  vm.runInNewContext(fs.readFileSync(require.resolve('../lesson-fallback'),'utf8'),env);
  const x={source:'hn'},base=story('快取');
  assert.deepEqual(JSON.parse(JSON.stringify(env.InsightExamples.example(x,base))),example(x,base));
});
