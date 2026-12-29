'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const d=require('../discovery.js');
const {decode,backup,readBackup}=require('../storage.js');
const now=Date.parse('2026-12-29T12:00:00Z');
const hoursAgo=h=>new Date(now-3600000*h).toISOString();
const article={id:'hn-1',source:'hn',sourceName:'Hacker News',url:'https://example.org/a',title:'Claude Code',
  desc:'Hacker News 技術社群貼文。搜尋 API 未提供外部新聞全文，請開啟原始來源閱讀及核對。',date:hoursAgo(1),comments:3};
test('system prompts stay out of search and matching reports its field',()=>{
  for(const term of ['新聞','API','搜尋','社群','全文'])assert.equal(d.searchFor(term)(article),false);
  assert.equal(d.searchFor('API')({...article,desc:'Python API'}),'原文簡介');
  assert.equal(d.searchFor('SDK')({...article,release:{desc:'new SDK'}}),'版本說明');
});
test('news finds the actual news category and never the HN placeholder',()=>{
  const news={...article,source:'tw',sourceName:'TechNews 科技新報',desc:'新模型發表'};
  assert.equal(d.searchFor('新聞')(news),'來源類型');
  assert.equal(d.searchFor('新聞')(article),false);
  assert.equal(d.searchFor('論文')({...news,source:'research'}),'來源類型');
});
test('Traditional Chinese and equivalent English terms match the same evidence',()=>{
  for(const [zh,en] of [['大型語言模型','LLM'],['人工智慧','artificial intelligence'],['代理人','AI agent'],
    ['機器學習','machine learning'],['模型上下文協定','MCP'],['電腦視覺','computer vision']]){
    const x={...article,title:en};
    assert.equal(d.searchFor(zh)(x),'標題');
    assert.equal(d.searchFor(en)({...x,title:zh}),'標題');
  }
  assert.equal(d.searchFor('AI')({...article,title:'Email'}),false);
});
test('URL groups leave comment threads intact and retain distinct links',()=>{
  const items=[article,{...article,id:'hn-2',url:article.url+'?utm_source=x#intro'},
    {...article,id:'hn-3',url:article.url+'?id=2'}];
  assert.deepEqual(d.distinct(items),[items[0],items[2]]);
  assert.equal(items.length,3);
});
test('event labels, order and day filter use release and creation dates, not just pushes',()=>{
  const gh={id:'gh-1',source:'gh',date:hoursAgo(1),created:hoursAgo(380),metric:300000};
  const newProject={...gh,id:'gh-2',created:hoursAgo(5),metric:15,starGain:10};
  const release={...gh,id:'gh-3',release:{date:hoursAgo(28),tag:'v2'},starGain:2};
  assert.deepEqual([gh,newProject,release].map(x=>d.eventType(x,now)),['push','new','release']);
  assert.equal(d.eventTime(release,now),Date.parse(release.release.date));
  assert.equal(d.ranked([gh,newProject,release],'growth',now)[0],newProject);
  assert.equal(d.picks([gh,newProject,release],[],3,now).includes(release),false);
  assert.equal(d.picks([gh,newProject],[],1,now)[0],newProject);
});
test('digest is diverse and has no user-only records, duplicate links, or empty threads',()=>{
  const news={...article,source:'tw',id:'tw-1'};
  const items=[article,{...article,id:'hn-2'},{...article,id:'manual-1',source:'manual'},news,
    {...article,id:'hn-3',url:'https://example.com',comments:0}];
  assert.deepEqual(d.picks(items,[],3,now).map(x=>x.source).sort(),['hn','tw']);
});
test('model and topic preferences survive backups and old v2 imports',()=>{
  const profile=decode({interests:['模型／LLM','@claude']});
  assert.ok(d.follows(article,profile.interests));
  assert.ok(d.follows({tags:['模型／LLM']},profile.interests));
  assert.deepEqual(readBackup(backup(profile)).interests,profile.interests);
  assert.deepEqual(decode({}).interests,[]);
});

test('followed keywords use the same word boundaries, evidence and aliases as search',()=>{
  const records=[
    {...article,title:'Build an email with HTML'},
    {...article,title:'An AI release',release:{desc:'UI changes'}},
    {...article,title:'ML tools for LLMs'},
    {...article,title:'GPT‑6.2',zhBrief:'更新推論功能'},
  ];
  for(const term of ['UI','人工智慧','AI','ML','LLM','inference','GPT-6.2']){
    const results=records.filter(d.searchFor(term));
    assert.deepEqual(records.filter(d.followFilter(['@'+term])),results);
    assert.equal(results.length,1,term);
    assert.notEqual(results[0],records[0]);
  }
  assert.deepEqual(records.filter(d.followFilter(['@','@  '])),[]);
  assert.equal(d.searchFor('API')({...article,title:'Capital markets'}),false);
  assert.equal(d.searchFor('API')({...article,title:'Two APIs'}),'標題');
});

test('archived gains expire even if a reader keeps the page open',()=>{
  const sample={...article,commentGain:2,commentGainSince:now-86400000};
  assert.equal(d.gain(sample,now),2);
  assert.equal(d.gain(sample,now+1),undefined);
  assert.ok(!d.why(sample,now+1).includes('近期新增'));
  assert.equal(d.gain({source:'gh',starGain:4,starGainSince:now+1},now),undefined);
});

test('a project guide cannot stand in for the new release notes',()=>{
  const project={title:'example/app',desc:'A chat app',zhBrief:'聊天應用',zhSummary:'專案翻譯'};
  const release={desc:'### Fixes **Missing notes**',zhSummary:'版本機翻',tag:'2.0'};
  assert.deepEqual(d.eventSummary({...project,release}),{
    original:'Fixes Missing notes',brief:'',translation:'版本機翻'
  });
  assert.equal(d.eventSummary({...project,release:{...release,zhBrief:'修正筆記'}}).brief,'修正筆記');
  assert.equal(d.eventSummary({...project,release:{desc:''}}).original,'');
  assert.equal(d.eventSummary(project).brief,'聊天應用');
});
