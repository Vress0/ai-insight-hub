'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {translatedReadme} = require('../reader.js');
const {passages, collectReadmes} = require('../scripts/readmes.js');
const {mergeItems} = require('../feed.js');
const catalog = require('../readme/zh-TW.json');
const item = {source:'gh', id:'gh-1', title:'example/demo', url:'https://github.com/example/demo',
  date:'2026-01-23T00:00:00Z',desc:'Demo', metric:30};
const sentence = 'A background service stores a local copy of each document in the database.';
const translated = ['技術做法','背景服務會在本機資料庫中保存每份文件的副本。', sentence];
const readme = {repo:item.title,date:item.date,rows:[translated]};

test('every editorial entry has corresponding Traditional Chinese and an original for each point',()=>{
  const entries = Object.entries(catalog);
  assert.ok(entries.length);
  for (const [id,{repo,rows}] of entries) {
    assert.match(id,/^gh-[1-9]\d*$/);
    assert.match(repo,/^[\w-]+\/[\w.-]+$/);
    const entry = translatedReadme({...item,id,title:repo},catalog);
    assert.deepEqual(entry?.rows,rows,repo);
    assert.equal(entry.automatic,false);
    assert.equal(new Set(rows.map(r=>r[2])).size,rows.length,repo);
    for(const [label,zh,source] of rows) {
      assert.match(label,/\p{Script=Han}/u);
      assert.match(zh,/\p{Script=Han}/u);
      assert.doesNotMatch(zh,/\x00|�|<unk>|\*\*/);
      assert.ok(source.length>4);
    }
  }
});

test('edited highlights take priority over scheduled translations and stay bound to repo ID and owner',()=>{
  const record={...item,readme};
  const alternate={repo:item.title,rows:[['技術做法','內容保留在本機。','Content stays on this device.']]};
  assert.deepEqual(translatedReadme(record,{[item.id]:alternate}),{rows:alternate.rows,automatic:false});
  assert.deepEqual(translatedReadme(record,{}),{rows:readme.rows,automatic:true});
  assert.equal(translatedReadme({...record,title:'new-owner/demo'}, {[item.id]:alternate}),undefined);
  assert.equal(translatedReadme({...item,readme:{...readme,rows:[['內容',sentence,sentence]]}}),undefined);
  assert.equal(translatedReadme(item),undefined);
});

test('scheduled extraction avoids shell commands, sample code, duplicate descriptions and licensing',()=>{
  const md = '# Quick start\n\nRun npx example for a complete installation and setup.\n\n' +
    '## How it works\n\n'+sentence+'\n\n~~~js\nIt is a block of example source code. This should not be used here.\n~~~\n' +
    '\n## License\n\nThis software is a free library for use in all projects.';
  assert.deepEqual(passages(md,item),[['技術做法',sentence]]);
  assert.deepEqual(passages(md,{...item,desc:sentence}),[]);
});

test('collection skips known documents, tolerates missing files and stops when throttled',async()=>{
  const items=Array.from({length:6},(_,i)=>({...item,id:'gh-'+(i+1),title:'example/demo'+i}));
  items[1].readme={date:item.date};
  let n=0;
  const found=await collectReadmes(items,{'gh-1':{repo:'example/demo0'}},'',async(url,options)=>{
    assert.equal(options.redirect,'error');
    n++;
    if(n===1)return new Response('missing',{status:404});
    if(n===3)return new Response('slow down',{status:429});
    return new Response('## How it works\n\n'+sentence);
  });
  assert.equal(n,3);
  assert.deepEqual(found,{'gh-4':{repo:'example/demo3',date:item.date,rows:[['技術做法',sentence]]}});
});

test('a live refresh keeps a paired snapshot until the next successful translation',()=>{
  const now=Date.parse(item.date)+100;
  const updated=mergeItems([{...item,readme}],[item],now,false,true)[0];
  assert.deepEqual(updated.readme,readme);
});
