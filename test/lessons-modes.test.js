'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const lessons=require('../lessons'),format=require('../lesson-format');
const {storyboard}=require('../video-render'),{checkScript}=require('../video-api/limits');
const voice=require('../video-voice'),presets=require('../guides/pilot.json');
const {validate}=require('../scripts/challenge-openai');
const recorded=new Set(require('../voices/index.json'));
const base={source:'繁中導讀',title:'機器人怎麼處理新任務？',url:'https://example.org/',
  points:[{label:'觀察',text:'比較相同時間內的掃描結果。'}]};
test('published pilots have independent scenarios, illustration directions, quizzes and matching offline voice tracks',async()=>{
  for(const row of Object.values(presets)){
    assert(format.valid(row,row.id));
    const x={id:row.id,title:base.title,source:row.id.split('-')[0]};
    assert(validate(row.challenges));
    assert(format.revision.test(row.revision));
    const quizzes=new Set(),tracks=new Set(),exercises=[];
    for(const [mode,len,lo,hi] of [['quick',6,27,35],['principle',9,62,89],['practice',19,180,279]]){
      const s=lessons.build(x,{...base,id:x.id},mode,row),board=storyboard(s);
      assert(s.generated&&checkScript(s));
      assert.equal(s.lessonRevision,row.revision);
      assert.equal(board.mode,mode);
      assert.equal(board.scenes.length,len);
      assert(board.duration>=lo&&board.duration<=hi);
      assert.equal(board.scenes.at(-2).text,s.quiz[0]);
      assert(board.scenes.at(-1).text.includes(s.quiz[1]));
      const exercise=s.challenge;
      exercises.push(exercise);
      assert.deepEqual(s.quiz,[exercise.question,exercise.right,exercise.wrong,exercise.why]);
      assert.deepEqual(new Set(s.answers),new Set([exercise.right,exercise.wrong,exercise.third]));
      assert.equal(s.answers.length,3);
      assert.deepEqual(board.scenes.map(t=>t.text),voice.lines(s));
      assert.equal(voice.lines(s).at(-2),exercise.question);
      assert(voice.lines(s).at(-1).endsWith(exercise.why));
      assert.equal(s.quizStart,len-2);
      if(mode==='practice'){
        assert(s.chart?.at<s.quizStart);
        assert.deepEqual(board.scenes[s.chart.at].chart,s.chart);
      }
      assert(board.scenes.every(t=>t.visual?.subject===row.plan.subject&&t.visual.a&&t.end>t.start));
      if(mode!=='quick')assert.equal(board.scenes[3].text,row.plan.scenes[2].text);
      const key=await voice.key(s);
      assert(recorded.has(key));
      const clips=require('../voices/'+key+'.json');
      assert.equal(clips.length,len);
      assert(clips.every(clip=>Buffer.from(clip,'base64').length>400));
      quizzes.add(s.quiz[0]);tracks.add(key);
    }
    assert(validate(exercises));
    assert.equal(quizzes.size,3);assert.equal(tracks.size,3);
  }
});
test('articles default to principles and unverified or unavailable text cannot borrow another generated lesson',()=>{
  const row=Object.values(presets)[0];
  const x={id:'hn-1192',source:'hn',title:base.title};
  assert.equal(lessons.build(x,base).mode,'principle');
  assert.equal(lessons.build(x,base,'unknown'),null);
  assert.equal(lessons.build({...x,source:'manual'},base),null);
  assert.equal(lessons.build(x,base,'practice',row).generated,false);
  const s=lessons.build({...x,id:row.id},{...base,headlineOnly:true},'principle',row);
  assert(!s.generated&&s.headlineOnly);
  assert.equal(s.source,'延伸練習');
  for(const mode of Object.keys(lessons.modes)){
    const fallback=lessons.build(x,base,mode);
    assert(checkScript(fallback));
    assert(fallback.points.some(p=>/案例練習|舉個例子/.test(p.label)));
    assert(fallback.points.every(p=>p.visual?.layout));
    assert.equal(fallback.points.at(-2).text,fallback.quiz[0]);
  }
});
test('a complete sentence in the correct answer keeps one final stop',()=>{
  const row=structuredClone(Object.values(presets)[0]);
  const q=row.challenges[0];
  q.right='不能直接推論。';
  const story=lessons.build({id:row.id},base,'quick',row);
  assert.equal(story.points.at(-1).text,q.right+q.why);
});
test('each editorial case follows its exact source key and fits the narrated answer',()=>{
  const {worked}=lessons;
  const row=Object.values(presets)[0];
  const seen=new Set();
  for(const [key,q] of Object.entries(worked)){
    assert.match(key,/^[a-f0-9]{64}$/);
    assert(validate([row.challenges[0],q,row.challenges[2]]),key);
    assert(!seen.has(q.question));
    const snapshot={...row,key};
    const story=lessons.build({id:row.id},base,'principle',snapshot);
    assert.equal(story.challenge,q);
    assert.equal(story.answers.length,3);
    assert.equal(story.points.at(-2).text,q.question);
    assert(story.points.at(-1).text.endsWith(q.why));
    assert(checkScript(story));
    seen.add(q.question);
  }
  const changed=lessons.build({id:row.id},base,'principle',{...row,key:'a'.repeat(64)});
  assert.equal(changed.challenge,row.challenges[1]);
});
