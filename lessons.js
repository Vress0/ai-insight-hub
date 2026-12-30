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
  // Hand-checked transfer problems for the opening twelve lessons. Match the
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
,
    'bf2f2f20f7c759f434b2f01798fe3ad00c92c6ca3ee0c8880190af6c7dfc9cf8':{
      question:"模型有 8 個大小相同的專家。新版把每個專家對半拆成兩個。兩版都讓全員常駐，每次選 2 個。專家參數量怎麼變？",
      right:"常駐總量不變，每次用量減半",
      wrong:"常駐總量加倍，每次用量不變",
      third:"常駐總量不變，每次用量不變",
      why:"把舊版一位專家的參數算成一份。新版總共仍有八份，每次動用的量卻從兩份降到一份。",
      whyWrong:"你算了專家的人數變化，還要把每位專家縮小一半算進去。",
      whyThird:"每次選的專家數相同，但新版每位專家用的參數少了一半。"},
    '44e14a7567e92635ecbc18c18bbaacbb6e54da8a6d4abc83a10ba99f98fdf98b':{
      question:"動畫先算圖 16 秒，再轉檔 12 秒。只能讓算圖速度變成兩倍，或讓轉檔速度變成三倍。哪種先完工？",
      right:"兩種升級同時完工",
      wrong:"升級轉檔比較早完工",
      third:"升級算圖比較早完工",
      why:"升級算圖後是八秒加十二秒，升級轉檔則是十六秒加四秒。兩種都要二十秒。",
      whyWrong:"轉檔速度提高的倍數較大，但從十二秒縮到四秒，和算圖一樣省了八秒。",
      whyThird:"算圖原本最久，但加速後還要八秒。比較兩段各能省幾秒，才能決定哪個先完工。"},
    'cda944aeadee7a0654c00bb6222d0d17d2a8716e7d0c97914a04c848107a6fbf':{
      question:"主管說「這份報告還不夠有分量。」哪句回話能讓聽眾先會錯意，再回頭聽懂雙關？",
      right:"那我改用厚一點的紙印",
      wrong:"那我再補三年的調查數據",
      third:"那我把結論畫成四格漫畫",
      why:"主管嫌內容太薄弱，員工卻想把整疊紙變重。「分量」串起了兩種解讀。",
      whyWrong:"多補數據確實能加強論據，卻順著原本的期待走，沒有改變「分量」的意思。",
      whyThird:"改成漫畫很出人意料，但聽眾回頭想，找不到「分量」和漫畫有什麼關係。"},
    '27976e8cb537d9d4deea389577451ed5ff197ea0767152832465960da0ef3706':{
      question:"開局 2 分。第一局先加 2 分再翻倍，重播先翻倍再加 2 分。第三步都歸零。逐步比對分數，會看到什麼？",
      right:"第二步才不同，第三步又相同",
      wrong:"第一步就不同，第三步才相同",
      third:"前三步的分數都相同",
      why:"第一步都是四分。第二步，第一局翻倍得八分，重播加二得六分。歸零後差異就消失了。",
      whyWrong:"第一步的操作確實不同，但二加二和二乘二剛好都得四。要比的是每步結束時的分數。",
      whyThird:"兩局都加過分也都翻過倍，但只有先加的那兩分也會翻倍。歸零前再比一次就看得出來。"},
    '58978e77ef0372832e963d5c141c9dde3f40cbdf6ef6cfa59118288ca0e6acd8':{
      question:"開啟修剪時，模型漏讀長文中段的條款，移到開頭卻答對。要分辨是修剪造成的，還是模型本就容易漏看中段，該補測哪組？",
      right:"關閉修剪，條款放回中段",
      wrong:"關閉修剪，條款留在開頭",
      third:"開啟修剪，條款改放結尾",
      why:"拿中段原稿重測，只改修剪開關。若關掉後能穩定答對，才有證據指向修剪。",
      whyWrong:"這樣能測出修剪對開頭的影響，但漏答發生在中段，要用出錯的原稿做對照。",
      whyThird:"換到結尾能再測一種位置，卻還不知道沒修剪時，模型能不能讀懂中段的條款。"},
    'ecdcf8470b8be5e74cff5322690f8a95bfb96e8a43d009ef6a1925db6b2ccbcc':{
      question:"舊流程處理一批訂單要 15 分鐘。新流程匯入要 5 分鐘，每筆錯單再花 2 分鐘修正。要提早交付，最多能有幾筆錯單？",
      right:"最多四筆錯單",
      wrong:"最多五筆錯單",
      third:"最多七筆錯單",
      why:"四筆要修八分鐘，加上匯入共十三分鐘。多一筆就要十五分鐘，和舊流程打平。",
      whyWrong:"五筆剛好用完省下的十分鐘。目標是提早交付，所以還得少一筆。",
      whyThird:"七筆要修十四分鐘，看似還有一分鐘，但前面匯入已經花了五分鐘。"},
    '128cb647def9ced9f67e530d899fc9129bde7602124f3b9851ef5261ffc34921':{
      question:"升級後舊主程式無法啟動。重編後能跑，卻在載入舊外掛時報錯。想單獨測出外掛版本的影響，該怎麼比？",
      right:"都用重編的主程式，只換外掛版本",
      wrong:"都用原來的主程式，只換外掛版本",
      third:"都用原來的外掛，只換主程式版本",
      why:"兩次都要能走到載入外掛那一步。固定能啟動的主程式，再比新舊外掛，才看得出版本的影響。",
      whyWrong:"雖然只改了一項，但原來的主程式連啟動都過不了，兩次都測不到外掛。",
      whyThird:"這樣換的是主程式。即使錯誤訊息變了，也沒試過新版外掛能否載入。"},
    '59495b8949f6ec4948e2525c1fe602d7db0d439e219f26ec4744c0399e8f93a2':{
      question:"手機還有 20 億位元組可用，其中 8 億留給對話暫存。每個參數占 4 個位元，剩下的空間最多能放幾個參數？",
      right:"最多二十四億個參數",
      wrong:"最多四十億個參數",
      third:"最多三億個參數",
      why:"扣掉暫存剩十二億位元組。每個位元組有八個位元，能放兩個參數，共二十四億個。",
      whyWrong:"四十億個參數會把二十億位元組全用完。先扣掉對話暫存，再算能放幾個。",
      whyThird:"把十二億除以四，是把四個位元當成四個位元組了。四個位元只占半個位元組。"},
    '75a1701e54b5fff8efefb9eb9d9b7c2dfe300d0039887d8e835c861374e210b0':{
      question:"列印工具可設份數，也能按檔名或修改日期排序選檔，但讀不到內文。三份報價單用廠商名當檔名。哪件事得先讓助理規劃步驟？",
      right:"印出報價最低的那份",
      wrong:"印出最晚修改的那份",
      third:"按廠商名稱排序各印兩份",
      why:"得先讀出三份報價，比出最低金額，再把選中的檔名交給列印工具。",
      whyWrong:"找最新的一份也要比較，但工具已經能按修改日期選檔，助理可以一次下令。",
      whyThird:"排序和份數看似兩件事，但廠商名就是檔名，兩個條件都能在同一次列印時設定。"}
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
