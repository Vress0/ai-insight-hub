'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {draw,illustrate,timeline}=require('../video-render');
const {layouts,subjects}=require('../lesson-format');

// The publisher runs node --test before installing Chromium. Check the actual
// drawing commands and caption positions without depending on installed fonts.
function recording(width=624,height=524){
  let depth=0;
  const tape=[],labels=[];
  const ctx={
    canvas:{width,height},
    measureText(text){return {width:Array.from(text).length*32}},
    save(){depth++},
    restore(){assert.ok(depth>0);depth--},
    fillText(text,x,y){labels.push(text);tape.push(['text',text,x,y,this.measureText(text).width])}
  };
  for(const method of ['beginPath','roundRect','fillRect','rect','stroke','fill',
    'lineTo','arc','moveTo','ellipse','bezierCurveTo','quadraticCurveTo','closePath',
    'translate','scale','rotate','transform','clip']){
    ctx[method]=(...args)=>{
      assert.ok(args.every(a=>typeof a!=='number'||Number.isFinite(a)),method);
      tape.push([method,...args]);
    };
  }
  return {ctx,tape,labels,depth:()=>depth};
}
const visual={layout:'process',subject:'robot',a:'送入商品',b:'掃描成功',c:'另箱待查',focus:1};
const story={id:'tw-demo',title:'機器人怎麼找到條碼？',domain:'example.org',source:'原文導讀',visual,
  points:[{label:'計算效率',text:'先確認比較的是每小時掃描的商品數。',visual:{
    ...visual,layout:'compare',a:'原先',b:'推理後',c:'每小時多六十件'
  }}]};

test('all storyboard subjects and layouts paint the three captions, including ten-character labels',()=>{
  for(const subject of subjects)for(const layout of layouts){
    const scene={...visual,layout,subject,a:'輸入一張陌生商品照片',b:'模型運算',c:'列出結果'};
    const {ctx,labels,tape,depth}=recording();
    assert.equal(illustrate(ctx,{id:'example',visual:scene},0,1),true);
    assert.equal(labels.join(''),scene.a+scene.b+scene.c);
    for(const [,text,x,y,max] of tape.filter(r=>r[0]==='text')){
      assert.ok(text.length&&x-max/2>=0&&x+max/2<=624&&y>=18&&y<=465);
    }
    assert.equal(depth(),0);
  }
});

test('the drawing is animated, seekable and seeded by the article, with no stale scene on legacy stories',()=>{
  function frame(id,t){
    const {ctx,tape}=recording();
    illustrate(ctx,{...story,id},0,t);
    return tape;
  }
  const first=frame('a',1.5);
  assert.notDeepEqual(first,frame('b',1.5));
  assert.notDeepEqual(first,frame('a',4.7));
  assert.deepEqual(first,frame('a',1.5));
  const {ctx,tape}=recording();
  assert.equal(illustrate(ctx,{},0,0),false);
  assert.equal(tape.length,0);
});

test('offline video uses the same scene as mobile, with an explicit source chart taking priority',()=>{
  const t=timeline(story)[1].start+.6;
  const {ctx,depth,labels}=recording(720,1280);
  draw(ctx,story,t);
  assert.equal(depth(),0);
  assert.ok(labels.includes('原先')&&labels.includes('推理後'));
  assert.ok(!labels.includes('送入商品'));
  labels.length=0;
  draw(ctx,{...story,chart:{title:'查核掃描量',at:1,a:['原本',54],b:['調整後',114],unit:'件',note:'每小時增加六十件'}},t);
  assert.ok(labels.includes('查核掃描量')&&labels.includes('114 件'));
  assert.ok(!labels.includes('推理後'));
  assert.equal(depth(),0);
});
