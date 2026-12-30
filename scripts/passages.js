'use strict';
const fs = require('node:fs/promises');
const {readFeed} = require('../feed');
const {storyText} = require('../sources');
const {select, sentences, commentList, overlaps} = require('../reader');
const {match} = require('../guides');

function extract(x, post, children) {
  const entries=sentences(post,x.sourceName).filter(r=>r.text.length<=220);
  const rows=select(x,entries).slice(0,3).map(r=>[r.label,r.text]);
  if(!rows.length && entries.length) {
    const label={research:'研究摘要',official:'公告摘錄',hn:'貼文摘錄'}[x.source];
    rows.push([label,entries[0].text]);
  }
  const comments=[];
  if(x.source==='hn') for(const c of commentList(children,storyText)) {
    if(!c.id||overlaps(c.text,post))continue;
    const text=sentences(c.text,'').find(r=>r.text.length<=220)?.text;
    if(text)comments.push({id:c.id,author:c.author,text});
    if(comments.length===2)break;
  }
  return {title:x.title,url:x.url,rows,comments};
}

async function collectPassages(feed,catalog,request=fetch) {
  const result={};
  const deadline=Date.now()+75000;
  let remaining=85;
  for(const key of ['research','official','hn']) {
    for(const x of feed.sources[key]?.items||[]) {
      if(match(x,catalog))continue;
      const known=x.passages;
      if(known && (key!=='hn'||known.count===x.comments))continue;
      let post=x.desc,children;
      if(key==='hn' && x.comments && remaining>0 && Date.now()<deadline) {
        remaining--;
        try {
          const id=x.id.slice(3);
          const res=await request('https://hn.algolia.com/api/v1/items/'+id,
            {redirect:'error',signal:AbortSignal.timeout(5000)});
          if(res.status===429)remaining=0;
          if(res.ok && !(Number(res.headers.get('content-length'))>2500000)) {
            const story=await res.json();
            if(String(story.id)===id) {
              post=storyText(story.text||story.story_text)||post;
              children=story.children;
            }
          }
        } catch { /* The feed excerpt is still useful. */ }
      }
      const data=extract(x,post,children);
      if(data.rows.length||data.comments.length)result[x.id]=data;
    }
  }
  return result;
}
if(require.main===module)(async()=>{
  const feed=readFeed(JSON.parse(await fs.readFile('data/feed.json','utf8')));
  const result=await collectPassages(feed,require('../guides/zh-TW.json'));
  await fs.writeFile('data/passages.json',JSON.stringify(result));
  console.log('待翻譯的貼文、論文和公告',Object.keys(result).length);
})().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={extract,collectPassages};
