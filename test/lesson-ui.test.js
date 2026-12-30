'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const format=require('../lesson-format'),lessons=require('../lessons'),voice=require('../video-voice');

test('an old GitHub Raw index falls back to one public manifest for both missing and updated articles',async()=>{
  const plan=Object.values(require('../guides/pilot.json'))[0].plan;
  const first='hn-1000',second='hn-1001',old='a'.repeat(40),latest='b'.repeat(40);
  const base={title:'公開測試',points:[{label:'案例',text:'比較兩次不同的量測結果。'}]};
  const article=id=>({id,source:'hn',title:'測試文章',url:'https://example.org/'+id});
  let checks=0;
  const environment={
    InsightLessonFormat:format,InsightLessons:lessons,InsightVoice:voice,
    document:{addEventListener(){}},window:{addEventListener(){}},AbortSignal,
    baseVideoStory:()=>base,
    fetch:async(url,{headers})=>{
      if(url.startsWith('guides/'))return Response.json({});
      if(url.startsWith('https://api.github.com/')){
        checks++;
        assert.equal(Object.keys(headers).length,1);
        assert.equal(headers.Accept,'application/vnd.github.raw+json');
        return Response.json({version:1,revision:latest,ids:[first,second]});
      }
      if(url.endsWith('insight-lessons/index.json'))return Response.json({version:1,revision:old,ids:[first]});
      const id=url.split('/').at(-1).split('.')[0];
      const key=url.includes(latest)?await format.sourceKey(article(id),base):'f'.repeat(64);
      return Response.json({id,plan,key,model:format.model,version:1});
    }
  };
  const ui=vm.runInNewContext(fs.readFileSync(require.resolve('../lesson-ui'),'utf8')+'\nLessonUI',environment);
  const records=await Promise.all([second,first].map(id=>ui.ensure(article(id))));
  assert.deepEqual(records.map(r=>r.revision),[latest,latest]);
  assert.equal(await ui.ensure(article('hn-1002')),undefined);
  assert.equal(checks,1);
  assert.equal(ui.cached({...article(first),title:'文章已經改版'},base),undefined);
});
