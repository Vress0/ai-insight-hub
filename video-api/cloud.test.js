'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {resolveStory}=require('./cloud.js');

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
