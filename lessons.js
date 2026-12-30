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
  function authored(p,mode){
    const visual=(i,focus)=>({...p.boards[i],subject:p.subject,focus});
    const points=mode==='quick'?p.brief.map((text,i)=>scene(['重點','舉個例子','怎麼判斷'][i],text,visual(i*2,i))):
      p.scenes.slice(0,mode==='practice'?16:6).map(r=>scene(r.label,r.text,visual(r.board,r.focus)));
    const q=p.quizzes[Object.keys(modes).indexOf(mode)];
    return {title:p.hook,goal:p.goal,visual:visual(0,0),points,quiz:[q.question,q.right,q.wrong,q.why]};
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
    const plan=ready?authored(generated.plan,mode):preview(x,base,mode);
    const points=[...plan.points,...check(plan.quiz,plan.visual)];
    const answers=plan.quiz.slice(1,3);
    if((x.id.charCodeAt(x.id.length-1)+mode.length)%2)answers.reverse();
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
