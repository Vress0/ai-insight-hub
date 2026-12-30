'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {match,view,localize,currentComments}=require('../guides');
const catalog=require('../guides/zh-TW.json');
const {collectPassages}=require('../scripts/passages');
const {mergeItems}=require('../feed');
const {validItem}=require('../sources');

test('each highlight and comment pairs a Chinese rendering with its source',()=>{
  const sources=new Set();
  for(const [id,e] of Object.entries(catalog)){
    const source=id.split('-')[0];
    sources.add(source);
    const x={source,id,title:e.sourceTitle,url:e.url};
    assert.equal(match(x,catalog),e,id);
    assert.match(e.url,/^https?:\/\//);
    const v=view(x,catalog);
    assert.deepEqual(v.rows,e.rows,id);
    assert.deepEqual(v.comments,e.comments||[],id);
    assert.ok(source==='hn'||v.rows.length,id);
    assert.doesNotMatch(JSON.stringify(e),/�/);
    assert.equal(match({...x,title:x.title+' changed'},catalog),undefined);
    assert.equal(match({...x,url:x.url+'changed'},catalog),undefined);
    assert.equal(localize(x,catalog).zhTitle,v.title);
    assert.equal(JSON.stringify(localize(x,catalog)).includes('zhHighlights'),false);
    for(const [,zh,source] of v.rows)assert.notEqual(zh,source);
  }
  assert.deepEqual([...sources].sort(),['hn','official','research']);
});

test('check HN identity, text and author after reordering or deletion',()=>{
  const a={id:'1',author:'A',text:'Hello world…',zh:'你好，世界'};
  const b={id:'2',author:'B',text:'Thanks.',zh:'謝謝。'};
  const pairs=[a,b];
  assert.deepEqual(currentComments(pairs,[b,{...a,text:'Hello  world and friends.'}]),pairs);
  assert.deepEqual(currentComments(pairs,[{...b,author:'A'},{...a,text:'updated'},{...a,id:'3'}]),[]);
  assert.deepEqual(currentComments(pairs,[]),[]);
});

test('collect new discussion excerpts with fallback on failure and stable snapshots',async()=>{
  const date=new Date().toISOString();
  const item={source:'hn',id:'hn-123',title:'Show HN: Example',url:'https://example.org/',
    desc:'We built an application that lets users share recent papers with their colleagues.',
    sourceName:'Hacker News',comments:1,discussion:'https://news.ycombinator.com/item?id=123',
    eventLabel:'貼文',metric:1,category:'開發實務',date};
  const feed={sources:{hn:{items:[item]}}};
  const request=async()=>Response.json({id:123,children:[{id:456,author:'Reader',
    text:'The interface is surprisingly easy to use on mobile devices.'}]});
  const sample=(await collectPassages(feed,{},request))[item.id];
  assert.equal(sample.comments[0].id,'456');
  assert.equal(sample.rows[0][1],item.desc);
  assert.deepEqual((await collectPassages(feed,{},async()=>{throw Error()}))[item.id].rows,sample.rows);
  assert.deepEqual(await collectPassages(feed,{[item.id]:{sourceTitle:item.title,url:item.url,title:'分享最新論文'}},request),{});
  const passages={count:1,rows:[['用途','分享最新論文',item.desc]],comments:[{...sample.comments[0],zh:'手機介面很順手。'}]};
  const prior={...item,passages};
  assert.equal(validItem(prior,'hn'),true);
  assert.equal(validItem({...item,passages:{...passages,comments:[{}]}},'hn'),false);
  assert.deepEqual(await collectPassages({sources:{hn:{items:[prior]}}},{},request),{});
  assert.deepEqual(view(prior,{}).rows,passages.rows);
  assert.equal(view(prior,{}).automatic,true);
  assert.deepEqual(mergeItems([prior],[item],Date.now())[0].passages,passages);
  assert.equal(mergeItems([prior],[{...item,desc:'edited'}],Date.now())[0].passages,undefined);
});
