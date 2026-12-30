'use strict';
// Public files are fetched on demand. A missed archive fetch cannot dispatch
// a workflow or cause a generated script to be attached to a different source.
const LessonUI=(()=>{
  const fmt=InsightLessonFormat,labels=InsightLessons.modes;
  const times={quick:'約 30–45 秒',principle:'約 1–2 分鐘',practice:'3–5 分鐘'};
  let mode='principle',index,pilot,expires=0,recheck;
  const records=new Map(),pending=new Map();
  const asset=async(path,immutable=false,headers={})=>{
    const r=await fetch(path,{headers,signal:AbortSignal.timeout(4800),cache:immutable?'force-cache':'no-store'});
    if(!r.ok)throw Error('Lesson asset unavailable');
    return r.json();
  };
  function manifest(data){
    if(data?.version!==fmt.version||!fmt.revision.test(data.revision)||!Array.isArray(data.ids))throw Error();
    return {ids:new Set(data.ids),revision:data.revision};
  }
  function ready(){
    pilot??=asset('guides/pilot.json?v=20261230v8',true).catch(()=>{pilot=null;return {}});
    if(Date.now()>=expires){index=recheck=null;expires=Date.now()+300000}
    index??=asset(fmt.root+'insight-lessons/index.json').then(manifest).catch(()=>{expires=Date.now()+15000;return {ids:new Set()}});
    return pilot;
  }
  function cached(x,base){
    const prev=records.get(x.id);
    return prev&&prev.basis===fmt.input(x,base)?prev.record:undefined;
  }
  async function ensure(x){
    if(!x||x.source==='manual')return;
    if(x.source==='gh')await ensureVideoReadmes();
    const base=baseVideoStory(x);
    if(!base||base.headlineOnly)return;
    const already=cached(x,base);
    if(already)return already;
    const basis=fmt.input(x,base);
    if(pending.has(basis))return pending.get(basis);
    const work=(async()=>{
      try{
        const key=await fmt.sourceKey(x,base);
        let row=(await ready())[x.id];
        if(!row||row.key!==key||!row.challenges){
          const fallback=row?.key===key?row:undefined;
          try{
            if(!InsightVoice.isId(x.id))return;
            const load=async({revision})=>({...await asset(fmt.root+revision+'/cards/'+x.id+'.json',true),revision});
            const archive=await index;
            row=archive.ids.has(x.id)?await load(archive):undefined;
            // A newer feed can reach the reader before GitHub Raw expires its
            // index. Recheck missing or outdated articles once per cache window.
            if(row?.key!==key||!row.challenges){
              recheck??=asset('https://api.github.com/repos/Vress0/ai-insight-hub/contents/index.json?ref=insight-lessons',
                false,{Accept:'application/vnd.github.raw+json'}).then(manifest).catch(()=>null);
              const latest=await recheck;
              if(latest&&latest.revision!==archive.revision&&latest.ids.has(x.id)){
                index=Promise.resolve(latest);
                const replacement=await load(latest);
                if(replacement.key===key)row=replacement;
              }
            }
          }catch{ /* A cached pilot is still playable without the public branch. */ }
          if(row?.key!==key)row=fallback;
        }
        if(!fmt.valid(row,x.id)||!fmt.revision.test(row.revision)||row.key!==key)return;
        records.set(x.id,{basis,record:row});
        return row;
      }catch{ /* Continue with the original article and the offline lesson. */ }
    })();
    pending.set(basis,work);
    try{return await work}finally{pending.delete(basis)}
  }
  function make(tag,name,text){
    const el=document.createElement(tag);
    if(name)el.className=name;
    if(text)el.textContent=text;
    return el;
  }
  function pick(value){
    if(!Object.hasOwn(labels,value)||mode===value)return;
    mode=value;
    for(const b of document.querySelectorAll('.lesson-modes button'))b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
    document.dispatchEvent(new CustomEvent('lessonmode',{detail:mode}));
  }
  function controls(node,compact=false){
    node.classList.add('lesson-modes');
    node.setAttribute('role','group');
    node.setAttribute('aria-label','教學模式');
    for(const [key,text] of Object.entries(labels)){
      const b=make('button','');
      b.type='button';b.dataset.mode=key;
      const name=compact?{quick:'快訊',principle:'原理',practice:'實戰'}[key]:text;
      b.textContent=name;
      if(!compact)b.append(make('small','',times[key]));
      b.title=text+' · '+times[key];
      b.setAttribute('aria-label',b.title);
      b.setAttribute('aria-pressed',String(key===mode));
      b.onclick=()=>{if(!node.closest('dialog')?.querySelector('#filmCancel:not([hidden])'))pick(key)};
      node.append(b);
    }
  }
  function bio(s){
    return s.generated?'OpenAI 分鏡':s.headlineOnly?'未取得內文 · 延伸練習':'依文章整理 · 示範練習';
  }
  function quizCard(story){
    const [prompt,correct,wrong,why]=story.quiz;
    const exercise=story.challenge;
    const box=make('section','lesson-question');
    const choices=make('div','lesson-choices'),feedback=make('p','lesson-feedback');
    feedback.setAttribute('role','status');
    if(exercise){
      box.classList.add('case-question');
      box.append(make('small','question-level',{quick:'辨認關鍵線索',principle:'換個條件想一想',practice:'實戰判斷'}[story.mode]));
    }
    box.append(make('h3','',prompt),choices,feedback);
    for(const answer of story.answers){
      const b=make('button','',answer);
      b.type='button';
      b.dataset.letter='ABC'[choices.childElementCount];
      b.onclick=()=>{
        for(const child of choices.children){
          child.className=child.textContent===correct?'correct':'';
          child.setAttribute('aria-pressed',String(child===b));
        }
        const hit=answer===correct;
        if(!hit)b.className='incorrect';
        const tip=answer===wrong?exercise?.whyWrong:exercise?.whyThird;
        const summary=make('strong','',hit?'答對了！':tip?'這裡容易看錯':'再想一下');
        feedback.replaceChildren(summary);
        if(!hit&&tip)feedback.append(make('span','',tip));
        if(!hit)feedback.append(make('strong','','正解是「'+correct+'」'));
        feedback.append(make('span','',why));
        const reel=box.closest('.reel-quiz');
        if(reel&&reel.scrollHeight>reel.clientHeight)reel.scrollTop=reel.scrollHeight;
      };
      choices.append(b);
    }
    return box;
  }
  // Older short recordings have different text. Offer them separately with
  // their original transcript instead of playing them over the new subtitles.
  let reading;
  function quiet(){
    if(!reading)return;
    reading.ctx?.close().catch(()=>{});
    reading.button.textContent='播放原版導讀';
    reading=null;
  }
  window.addEventListener('pagehide',quiet);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)quiet()});
  async function recording(section,x){
    if(!globalThis.AudioContext)return;
    const original=baseVideoStory(x);
    if(!original)return;
    const sample=await InsightStudio.sampleFor(original);
    if(!sample||!section.isConnected)return;
    const box=make('details','lesson-notes');
    const b=make('button','lesson-watch','播放原版導讀');
    b.type='button';
    box.append(make('summary','','另聽原版導讀 · AI 旁白'),b,make('h3','',original.title));
    for(const point of original.points)box.append(make('p','',point.text));
    box.ontoggle=()=>{if(!box.open&&reading?.button===b)quiet()};
    section.append(box);
    b.onclick=async()=>{
      if(reading?.button===b){quiet();return}
      quiet();
      const item=reading={button:b};
      b.textContent='取消載入';
      try{
        const ctx=item.ctx=new AudioContext();
        await ctx.resume();
        const tracks=await InsightStudio.clipsFor(sample.key,sample.voice);
        if(reading!==item)return;
        const audio=await Promise.all(tracks.map(t=>ctx.decodeAudioData(InsightStudio.unpack(t))));
        if(reading!==item)return;
        b.textContent='停止播放';
        let start=ctx.currentTime+.05;
        for(const [i,clip] of audio.entries()){
          const src=ctx.createBufferSource();
          src.buffer=clip;src.connect(ctx.destination);
          if(i===audio.length-1)src.onended=()=>{if(reading===item)quiet()};
          src.start(start);start+=clip.duration+.35;
        }
      }catch{
        if(reading===item){quiet();notify('無法播放這段錄音，請稍後再試。')}
      }
    };
  }
  function reader(x){
    quiet();
    const mount=document.getElementById('lessonPanel');
    if(!mount||!x||x.source==='manual')return;
    mount.hidden=false;
    const bar=make('div','');
    controls(bar);
    const section=make('div','lesson-text');
    mount.replaceChildren(bar,section);
    function render(){
      if(!section.isConnected)return;
      const s=videoStoryFor(x);
      if(!s){mount.hidden=true;return}
      mount.hidden=false;
      const details=make('details','lesson-notes');
      const summary=make('summary','','看分鏡和練習');
      const list=make('ol','');
      for(const point of s.points.slice(0,s.quizStart-1)){
        const li=make('li','');
        li.append(make('strong','',point.label),make('p','',point.text));
        list.append(li);
      }
      details.append(summary,list,quizCard(s));
      const watch=make('button','lesson-watch','播放'+labels[s.mode]);
      watch.type='button';watch.onclick=()=>switchView('shorts');
      const actions=make('div','lesson-launch');
      actions.append(watch,make('small','',bio(s)));
      const open=section.querySelector('details')?.open;
      section.replaceChildren(make('h3','',s.title),make('p','',s.goal),actions,details);
      details.open=!!open;
    }
    render();
    mount.updateLesson=render;
    ensure(x).then(()=>{
      if(!section.isConnected)return;
      if(videoStoryFor(x)?.generated)render();
      recording(mount,x).catch(()=>{});
    });
  }
  document.addEventListener('lessonmode',()=>document.getElementById('lessonPanel')?.updateLesson?.());
  return {ready,pick,ensure,quiet,cached,controls,reader,quizCard,bio,get mode(){return mode}};
})();
