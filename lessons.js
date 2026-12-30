// Assemble the same narrated lesson in the reader, Reels, exports and the runner.
(()=>{
  'use strict';
  const node=typeof module!=='undefined'&&module.exports;
  const fmt=node?require('./lesson-format'):globalThis.InsightLessonFormat;
  const examples=node?require('./lesson-fallback'):globalThis.InsightExamples;
  const modes=fmt.modes;
  function scene(label,text,visual){return {label,text,visual}}
  function check([question,right,wrong,why],visual){
    return [scene('換你試試',question,{...visual,layout:'inspect',focus:1}),
      scene('解題思路',(right+(/[。？！.!?]$/u.test(right)?'':'。')+why).slice(0,80),{...visual,layout:'sequence',focus:2})];
  }
  // Hand-checked transfer problems for the opening three lessons. Match the
  // exact public source so a later article revision cannot inherit a stale case.
  const worked={
    '07f9450aac92cca8346a1f30ade93782cc955424e385b821c5647420ecbed76e':{
      question:'倉庫每小時處理的商品增加五成，漏掃率從 6% 降到 4%。如果每件漏掃都要人工補處理，每小時工作量怎麼變？',
      right:'補掃件數不變',wrong:'補掃件數減少三分之一',third:'補掃件數增加五成',
      why:'假設原先每小時處理一百件，漏掃六件。現在處理一百五十件，乘上百分之四，還是六件。',
      whyWrong:'漏掃率降了三分之一，但進貨量也變了。先把兩個比例換成同一小時的件數。',
      whyThird:'商品量確實增加五成，但你沿用了舊的漏掃率。新流程只有百分之四要補掃。'},
    'b0d30b27d408beeaa1065f0a66e4acdf98d485944231ab6dcb8d6c1e2d2b42d0':{
      question:'一次審查要自動檢查 12 分鐘，再由人工複核 6 分鐘。新工具讓自動檢查速度變成 1.5 倍。整體工時縮短多少？',
      right:'約縮短 22%',wrong:'約縮短 33%',third:'約縮短 50%',
      why:'自動檢查縮短到八分鐘，加上複核共十四分鐘。用省下的四分鐘除以原本十八分鐘，約省兩成二。',
      whyWrong:'三分之一是自動檢查的省時比例。把不變的六分鐘放回分母，整體省時比例會更低。',
      whyThird:'速度提高五成不等於耗時減半。先用十二除以一點五，再加上人工複核時間。'},
    '5eb686425851bf64e97caa7532a7528f39cea5f322ad010ec2b9dc50232ebaeb':{
      question:'客服快取已按會員和問題分開。顧客剛改了收件地址，再問同一張訂單時仍收到舊地址。哪項修改最直接？',
      right:'地址更新時讓該訂單的快取失效',wrong:'把訂單編號也加入快取鍵',third:'把相似問題的比對門檻調高',
      why:'顧客、問題和訂單都沒變，變的是資料內容。更新時清掉舊答案，下次才會重新查詢。',
      whyWrong:'訂單編號可以區分兩張訂單，卻無法區分同一張訂單修改前後的地址。',
      whyThird:'兩次提問完全相同，提高比對門檻仍會命中。要處理的是答案過期。'}
  };
  function authored(p,mode,record){
    const visual=(i,focus)=>({...p.boards[i],subject:p.subject,focus});
    const points=mode==='quick'?p.brief.map((text,i)=>scene(['重點','舉個例子','怎麼判斷'][i],text,visual(i*2,i))):
      p.scenes.slice(0,mode==='practice'?16:6).map(r=>scene(r.label,r.text,visual(r.board,r.focus)));
    const n=Object.keys(modes).indexOf(mode);
    const exercise=record.challenges?.[n];
    const advanced=exercise&&mode==='principle'&&worked[record.key]||exercise;
    const q=advanced||p.quizzes[n];
    return {title:p.hook,goal:p.goal,visual:visual(0,0),points,challenge:advanced,quiz:[q.question,q.right,q.wrong,q.why]};
  }
  function preview(x,base,mode){
    const e=examples.example(x,base);
    const [a,b,c]=e.labels;
    const visual=(layout,focus)=>({layout,subject:e.subject,a,b,c,focus});
    const points=[];
    const add=(label,text,layout='process',focus=points.length%3)=>{
      if(text&&text.length<=80&&!points.some(p=>p.text===text))points.push(scene(label,text,visual(layout,focus)));
    };
    const hints=base.points.filter(p=>p.label!=='延伸練習');
    const first=hints[0];
    const project=x.source==='gh'&&!base.kind&&base.title.length<=40;
    const title=base.headlineOnly?e.hook:project?base.title+'｜'+e.hook:base.title;
    if(mode==='quick'){
      add(first.label,first.text.split(/(?<=[。！？])/u)[0],'inspect');
      add('舉個例子',e.scenario,'process');
      add('怎麼判斷',e.result,'compare');
    }else{
      for(const [i,p] of hints.slice(0,mode==='practice'?4:3).entries())add(p.label,p.text,['inspect','process','compare','sequence'][i],i%3);
      add('拆開來看',e.concept,'inspect');
      add('案例練習',e.scenario,'process');
      if(mode==='practice'){
        add('設定目標',e.goal,'inspect');
        e.steps.forEach((s,i)=>add(['準備資料','建立對照','試做一次','核對結果'][i],s,['process','compare','sequence','scale'][i],Math.min(i,2)));
      }else{
        add('試算一步',e.steps[0],'sequence');
      }
      add('結果怎麼讀',e.result,'compare',2);
      add('適用條件',e.caution,'inspect',2);
    }
    return {title,goal:e.goal,visual:visual('process',0),points,quiz:e.quiz};
  }
  function timing(story){
    const weights=[story.title,...story.points.map(p=>p.text)].map((text,index)=>{
      const units=Array.from(text).reduce((n,c)=>n+(c.charCodeAt(0)>255?1:.47),0);
      return Math.max(3,index?units/4.5+.75:units/5+.5);
    });
    const sum=weights.reduce((a,b)=>a+b,0);
    const [min,max]=story.mode==='quick'?[28,34]:story.mode==='principle'?[63,88]:[181,278];
    const target=Math.min(max,Math.max(min,sum));
    const floor=story.mode==='quick'?2:3;
    const scale=(target-floor*weights.length)/sum;
    return weights.map(n=>Math.round((floor+n*scale)*24)/24);
  }
  function build(x,base,mode='principle',generated){
    if(!x||!base||x.source==='manual'||!Object.hasOwn(modes,mode))return null;
    const ready=!base.headlineOnly&&fmt.valid(generated,x.id);
    const plan=ready?authored(generated.plan,mode,generated):preview(x,base,mode);
    const points=[...plan.points,...check(plan.quiz,plan.visual)];
    const answers=plan.quiz.slice(1,3);
    if(plan.challenge){
      answers.push(plan.challenge.third);
      // Keep options in sync across the reader, Reels and MP4.
      let seed=0;
      for(const letter of x.id+mode+plan.quiz[0])seed=(Math.imul(seed,31)+letter.charCodeAt(0))>>>0;
      for(let i=answers.length-1;i>0;i--){
        const j=seed%(i+1);seed=Math.floor(seed/(i+1));
        [answers[i],answers[j]]=[answers[j],answers[i]];
      }
    }else if((x.id.charCodeAt(x.id.length-1)+mode.length)%2)answers.reverse();
    const story={...base,...plan,mode,points,answers,generated:ready,quizStart:plan.points.length+1,
      source:base.headlineOnly?'延伸練習':base.source,automatic:ready||base.automatic};
    // Never attach a figure to an unrelated or reordered line.
    delete story.chart;
    if(!ready&&mode!=='quick'&&base.chart&&points[base.chart.at-1]?.text===base.points[base.chart.at-1]?.text)story.chart=base.chart;
    if(ready){
      // Editorial examples may add reviewed numbers to a specific scene.
      // No quantities or measurement units are inferred from model prose.
      if(mode==='practice'&&generated.practice){
        const {chart,shots}=generated.practice;
        if(chart?.at>0&&chart.at<story.quizStart)story.chart=chart;
        for(const [n,[layout,a,b,c]] of Object.entries(shots)){
          const point=points[n-1];
          if(point)point.visual={...point.visual,layout,a,b,c};
        }
      }
      story.lessonKey=generated.key;
      if(fmt.revision.test(generated.revision))story.lessonRevision=generated.revision;
    }
    story.sceneSeconds=timing(story);
    return story;
  }
  const api={modes,build,sourceKey:fmt.sourceKey};
  if(node)module.exports=api;
  else globalThis.InsightLessons=api;
})();
