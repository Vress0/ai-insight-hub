'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {build}=require('../video-story');
const {localize,view}=require('../guides');
const {translatedReadme}=require('../reader');

const article={id:'research-1',source:'research',sourceName:'arXiv',url:'https://www.arxiv.org/abs/1',
  title:'A research paper',zhTitle:'這是舊的暫譯標題',desc:'Original abstract.',notes:'私人筆記'};
const guide={title:'研究團隊比較兩種訓練方式',rows:[
  ['實驗設計','團隊用同一批資料訓練兩個模型。','原文不應出現在短片。'],
  ['觀察結果','其中一個模型的訓練時間縮短 12.5%。','One model was faster.'],
],automatic:false};

test('video data includes only localized highlights and public attribution',()=>{
  assert.deepEqual(build(article,guide),{
    id:article.id,title:guide.title,source:'arXiv',url:article.url,domain:'arxiv.org',automatic:false,
    points:[{label:'實驗設計',text:'團隊用同一批資料訓練兩個模型。'},
      {label:'觀察結果',text:'其中一個模型的訓練時間縮短 12.5%。'}],
  });
  assert.equal(build({...article,source:'manual'},guide),null);
  assert.equal(build({...article,source:'unknown'},guide),null);
  assert.equal(build({...article,url:'javascript:void(0)'},guide),null);
  assert.equal(build({...article,zhTitle:''},{...guide,title:'English only'}),null);
  assert.equal(build(article,{rows:[['測試','No translation.','這是原文。']]}),null);
});

test('HN title and comments cannot stand in for a missing article',()=>{
  const x={id:'hn-1',source:'hn',title:'Original',url:'https://example.com/article',
    discussion:'https://news.ycombinator.com/item?id=1',desc:''};
  const catalog={'hn-1':{sourceTitle:x.title,url:x.url,title:'這是摘要標題',brief:'只有分享資訊。',
    rows:[],comments:[{id:'2',author:'reader',text:'Personal opinion.',zh:'這只是讀者的意見。'}]}};
  const video=item=>build(localize(item,catalog),view(item,catalog));
  assert.equal(video(x),null);
  assert.equal(video({...x,linkedArticle:{url:x.url,status:'restricted',rows:guide.rows}}),null);
  const linked=video({...x,linkedArticle:{url:x.url,status:'ready',rows:guide.rows}});
  assert.equal(linked.automatic,true);
  assert.deepEqual(linked.points.map(p=>p.text),guide.rows.map(r=>r[1]));
  const post={...x,url:x.discussion,desc:'This is a post.',zhTitle:'使用心得',passages:{rows:guide.rows}};
  assert.equal(video(post).domain,'news.ycombinator.com');
});

test('project name, release and README keep their own translation provenance',()=>{
  const project={id:'gh-1',source:'gh',title:'owner/my-project',url:'https://github.com/owner/my-project',
    release:{zhBrief:'這次更新修正了通知延遲的問題。',desc:'Release notes.'},
    zhBrief:'這是一套開源的筆記工具。',desc:'An open source notes app.'};
  const record={repo:project.title,rows:[['同步方式','可以用區域網路同步筆記。','Sync over LAN.']]};
  const readme=translatedReadme(project,{'gh-1':record});
  const story=build(project,undefined,readme);
  assert.equal(story.title,'my-project');
  assert.equal(story.source,'GitHub');
  assert.equal(story.automatic,false);
  assert.deepEqual(story.points.map(p=>p.text),[project.release.zhBrief,project.zhBrief,record.rows[0][1]]);
  assert.equal(build(project,undefined,translatedReadme({...project,readme:record})).automatic,true);
  assert.equal(build({...project,release:undefined,zhBrief:undefined}),null);
});

test('Taiwan RSS extracts only complete sentences before a cut',()=>{
  const x={id:'tw-1',source:'tw',title:'新產品上市',url:'https://technews.tw/news',
    desc:'公司預計在下個月開放試用。這項產品主要服務 […]'};
  assert.deepEqual(build(x).points,[{label:'報導重點',text:'公司預計在下個月開放試用。'}]);
  assert.equal(build({...x,desc:'公司預計在下個月 […]'}),null);
  assert.equal(build({...x,desc:x.title+'。'}),null);
});

test('keep split sentences intact, skip duplicates and never strand half of a final sentence',()=>{
  const x={...article,source:'official',sourceName:'OpenAI'};
  const a='研究團隊'.repeat(11)+'，', b='測試樣本'.repeat(10)+'。';
  const one=['實驗方法',a+b,'Method'];
  const story=build(x,{...guide,rows:[one,one,...guide.rows,one]});
  assert.deepEqual(story.points.map(p=>p.text),[a,b,...guide.rows.map(r=>r[1])]);
  const rows=[...guide.rows,['這是一個過於冗長且不適合當作短片標籤的標題','新的研究結果。','Results'],one];
  const short=build(x,{rows,automatic:true});
  assert.equal(short.points.length,3);
  assert.ok(short.points.every(p=>p.label.length<=12));
  assert.equal(short.automatic,true);
  const separate=build(x,{rows:[['測試方式',a+'第一項測試。'+b,'Method']]});
  assert.deepEqual(separate.points.map(p=>p.text),[a+'第一項測試。',b]);
});
