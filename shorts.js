'use strict';
// Native scroll snapping handles momentum. Only the current article and its
// neighbours keep full illustrations and typography in the document.
function setupShorts(){
  const list=$('reelList'),dock=$('reelDock'),track=$('reelTrack'),save=$('reelSave');
  const play=$('reelPlay'),sound=$('reelSound'),prev=$('reelPrev'),next=$('reelNext');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const paths={
    close:'M6 6l12 12M6 18 18 6',
    save:'M5 21V5q0-2 2-2h10q2 0 2 2v16l-7-4.4z',
    up:'M5 15l7-7 7 7',down:'M5 9l7 7 7-7',
    play:'M7 4v16l13-8z',pause:'M7 5h3v14H7zm7 0h3v14h-3z',
    mute:'M3 9h4l5-5v16l-5-5H3zM16 10l5 5m0-5-5 5',
    sound:'M3 9h4l5-5v16l-5-5H3zM16 9q3 3 0 6m3-9q6 6 0 12',
    setup:'M3 7h4m5 0h9M3 17h9m5 0h4M7 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0m5 10a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0'
  };
  function icon(button,name,label){
    button.innerHTML='<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="'+
      (['pause','play'].includes(name)?'currentColor':'none')+'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
    if(label)button.setAttribute('aria-label',label);
    button.title=button.getAttribute('aria-label');
  }
  icon($('reelClose'),'close');icon(save,'save');
  icon(prev,'up');icon(next,'down');icon($('reelSetup'),'setup');
  const themes=['#ffdb52','#89e5bd','#8cd5ff','#d9a3ff','#ff91b2','#a7adff'];
  let items=[],live=new Set(),index=-1,viewID,session=0,loading=false;
  let story,shots,segment=0,elapsed=0,frame,started,playing=false,last=0;
  function articles(){
    const entries=new Map(slideItems.map(x=>[x.id,x]));
    // Pin the narrated examples only when they are still in today's feed.
    const featured=['tw-b644a3372d27082ed5a4','official-cafa28babd98a68fd2cb','hn-51089914',
      'tw-b4135ab18ec8d1d87c8c','research-dc6c7af1d21c13136bdb','hn-51112857','gh-138552196','research-6792515fdd87e35fc127',
      'official-2270658696fa7f50e7b7','gh-224908244','tw-31ccb500161877f66ec8','hn-51113290'];
    const ordered=[];
    if(!slidesFiltered){
      for(const id of [...featured,...Object.keys(lessons||{}).sort((a,b)=>(lessons[a].kind==='lesson')-(lessons[b].kind==='lesson'))])if(entries.has(id)){
        ordered.push(entries.get(id));entries.delete(id);
      }
    }
    if(viewID&&!slideItems.some(x=>x.id===viewID)){
      const linked=lookup(viewID);
      if(linked&&linked.source!=='manual')ordered.unshift(linked);
    }
    return [...ordered,...entries.values()].filter(item=>baseVideoStory(item)).map(item=>({item}));
  }
  function lesson(i){
    const entry=items[i];
    if(!entry)return;
    if(entry.story?.mode!==LessonUI.mode)entry.story=videoStoryFor(entry.item);
    return entry.story;
  }
  function hydrate(entry){
    return entry.promise??=LessonUI.ensure(entry.item).then(()=>{
      entry.hydrated=true;
      entry.story=videoStoryFor(entry.item);
    });
  }
  function bookmark(){
    if(!story)return;
    const active=state.saved.has(story.id);
    save.setAttribute('aria-pressed',String(active));
    save.title=active?'取消收藏':'收藏文章';
  }
  function populate(i){
    const el=list.children[i];
    el.innerHTML='<div class="reel-art"><div class="reel-picture"></div>'+
      '<i></i><i></i></div><div class="reel-paper">'+
      '<div class="reel-meta"><b></b><span></span></div><div class="reel-copy"></div></div>';
    const test=document.createElement('button');
    test.className='quiz-entry';
    el.querySelector('.reel-meta').append(test);
    copy(i,0);
    live.add(i);
  }
  function copy(i,n){
    const s=lesson(i),el=list.children[i],box=el.querySelector('.reel-copy');
    el.querySelector('b').textContent=s.generated?'OpenAI 分鏡':s.headlineOnly?'延伸練習':'文章練習';
    el.querySelector('.reel-meta span').textContent=s.source+' · '+s.domain;
    const panel=InsightVideoRender.scenePanel(s,n);
    el.style.setProperty('--tint',themes[panel]);
    el.style.setProperty('--col',panel%3);
    el.style.setProperty('--row',Math.floor(panel/3));
    if(i===index)$('page-shorts').style.setProperty('--tint',themes[panel]);
    const label=document.createElement('h2'),body=document.createElement('p');
    label.textContent=n?s.points[n-1].label:s.title;
    body.textContent=n?s.points[n-1].text:s.goal;
    const art=el.querySelector('.reel-art');
    const diagram=s.chart?.at===n;
    const question=s.quizStart===n;
    const old=art.querySelector('.reel-quiz');
    if(!question)old?.remove();
    if(question&&!old){
      const card=LessonUI.quizCard(s);
      card.classList.add('reel-quiz');
      card.setAttribute('aria-label','換你試試');
      art.append(card);
    }
    if(question){
      label.textContent='換你試試';
      body.textContent='依照題目的條件做出選擇，再核對你的推理。';
    }
    const test=el.querySelector('.quiz-entry');
    test.textContent=question?'看解答':'小測驗';
    test.disabled=!items[i].hydrated;
    test.onclick=()=>{
      if(i!==index||!story)return;
      pause();
      jump(story.quizStart+(question?1:0),question);
    };
    let canvas=art.querySelector('canvas');
    if(!canvas){
      canvas=document.createElement('canvas');canvas.width=624;canvas.height=524;
      canvas.setAttribute('aria-hidden','true');art.prepend(canvas);
    }
    canvas.hidden=question;
    art.classList.add('has-plot');
    const g=canvas.getContext('2d');
    const age=reduced.matches?2:i===index?elapsed:2;
    if(diagram)InsightVideoRender.chart(g,s.chart,age);
    else if(!question)InsightVideoRender.illustrate(g,s,n,age);
    const reading=document.createElement('span');
    const active=n?body:label;
    reading.textContent=active.textContent;
    reading.className='reel-line';active.replaceChildren(reading);
    if(i===index){
      copyLine=reading;
      graphic=question?null:g;
    }
    box.classList.toggle('is-intro',!n);
    box.replaceChildren(label,body);
    // Keep complete text legible on short displays and for long source titles.
    box.style.removeProperty('--copy-size');
    let size=parseFloat(getComputedStyle(box).fontSize);
    function crowded(){
      // WebKit includes the hidden lines of a line-clamped teaser in scrollHeight.
      return body.offsetTop+body.offsetHeight>box.clientHeight+1;
    }
    while(crowded()&&size>14){
      box.style.setProperty('--copy-size',--size+'px');
    }
    if(!n&&crowded())body.hidden=true;
    box.style.overflow=crowded()?'auto':'hidden';
    box.scrollTop=0;
  }
  const narration=createReelAudio();
  let version=0,plan,ready=false,graphic,copyLine;
  function mode(value){
    const audible=value==='audio'||(value==='loading'&&!narration.muted);
    sound.setAttribute('aria-pressed',String(audible));
    icon(sound,audible?'sound':'mute',audible?'靜音':value==='unavailable'?'重新載入旁白':'開啟連續旁白');
    $('reelHint').textContent=({
      loading:'準備旁白…',mute:'靜音中 · 上下滑換篇',locked:'點喇叭開啟連續旁白',
      audio:'AI 旁白 · 上下滑換篇',lesson:'載入教學中…',
      unavailable:'暫無旁白 · 點喇叭重試',paused:'暫停中'
    })[value]||'上下滑換篇';
    sound.classList.toggle('needs-tap',value==='locked');
  }
  function pause(){
    version++;narration.stop();
    cancelAnimationFrame(frame);
    playing=false;
    list.classList.add('is-paused');
    icon(play,'play','播放重點');
    if(!ready)mode(narration.muted?'mute':'paused');
  }
  function progress(){
    const shot=shots[segment],ratio=Math.min(1,elapsed/(shot.end-shot.start));
    track.children[segment].style.setProperty('--pct',ratio);
    if(reduced.matches)return;
    if(graphic){
      if(segment!==story.quizStart&&story.chart?.at!==segment)InsightVideoRender.illustrate(graphic,story,segment,elapsed);
      else if(story.chart?.at===segment&&elapsed<1.75)InsightVideoRender.chart(graphic,story.chart,elapsed);
    }
    if(copyLine)copyLine.style.setProperty('--read',Math.min(100,ratio*110)+'%');
  }
  function speak(){
    started=performance.now()-elapsed*1000;
    const failure=narration.play(plan,segment,elapsed);
    if(failure){plan={mode:failure};mode(failure)}
  }
  function answered(){
    return !!list.children[index]?.querySelector('.reel-quiz .lesson-feedback')?.textContent;
  }
  function jump(n,reveal=false){
    if(!story)return;
    // Scrubbing, muting and resuming must not accidentally narrate the answer.
    let nextSegment=(shots.length+n)%shots.length;
    if(nextSegment>story.quizStart&&!reveal&&!answered())nextSegment=story.quizStart;
    list.children[index].querySelector('.reel-quiz')?.remove();
    segment=nextSegment;
    elapsed=0;
    copy(index,segment);
    for(const [j,button] of [...track.children].entries()){
      button.setAttribute('aria-pressed',String(j===segment));
      button.style.setProperty('--pct',j<segment?1:0);
    }
    const current=track.children[segment];
    track.scrollLeft=current.offsetLeft-track.children[0].offsetLeft-(track.clientWidth-current.offsetWidth)/2;
    $('reelLive').textContent=shots[segment].text;
    if(playing&&ready)speak();
    progress();
  }
  function tick(time){
    if(!playing||!ready)return;
    if(time-last>=40){
      last=time;
      elapsed=Math.max(0,(time-started)/1000);
      const shot=shots[segment],length=shot.end-shot.start;
      progress();
      if(elapsed>=length){
        if(segment===story.quizStart||segment+1===shots.length){pause();return}
        jump(segment+1);
      }
    }
    frame=requestAnimationFrame(tick);
  }
  async function start(){
    if(playing||!story||!items[index]?.hydrated||document.hidden||$('videoStudio').open)return;
    const ticket=++version;
    if(segment===story.quizStart){
      if(answered())jump(segment+1,true);
      else if(elapsed>=shots[segment].end-shots[segment].start)elapsed=0;
    }
    else if(elapsed>=shots[segment].end-shots[segment].start)jump(0);
    playing=true;ready=false;
    list.classList.remove('is-paused');
    icon(play,'pause','暫停');
    mode(narration.muted?'mute':'loading');
    const pending=narration.plan(story).catch(()=>({mode:'unavailable'}));
    const neighbor=items[index+1],current=story;
    if(neighbor&&!navigator.connection?.saveData)hydrate(neighbor).then(()=>{
      if(story===current&&playing)narration.prefetch(current,lesson(index+1));
    });
    const nextPlan=await pending;
    if(version!==ticket||!playing)return;
    plan=nextPlan;
    if(plan.mode==='audio'){
      // Follow the recorded cadence rather than leaving a silent gap where
      // the estimated caption reading time was longer than the narration.
      const sceneSeconds=plan.clips.map(clip=>Math.max(2.5,clip.duration+.65));
      shots=InsightVideoRender.timeline({...story,sceneSeconds});
    }else shots=InsightVideoRender.timeline(story);
    ready=true;
    mode(plan.mode);speak();
    frame=requestAnimationFrame(tick);
  }
  play.onclick=()=>{
    narration.unlock();
    if(ready&&plan?.mode==='locked'){pause();jump(0)}
    if(playing)pause();else start();
  };
  sound.onclick=()=>{
    if(!story)return;
    const mute=sound.getAttribute('aria-pressed')==='true';
    pause();
    narration.mute(mute);
    if(!mute)jump(0);
    start();
  };
  function select(i,rebuild=false){
    if((i===index&&!rebuild)||!items[i])return;
    pause();
    if(index>=0){
      list.children[index].setAttribute('aria-hidden','true');
      if(segment)copy(index,0);
    }
    index=i;
    for(const j of live)if(Math.abs(i-j)>2){
      list.children[j].replaceChildren();live.delete(j);
    }
    for(let j=Math.max(0,i-2);j<=Math.min(items.length-1,i+2);j++)if(!live.has(j))populate(j);
    list.children[i].removeAttribute('aria-hidden');
    const entry=items[i];
    story=lesson(i);
    if(rebuild)populate(i);
    shots=InsightVideoRender.timeline(story);
    $('reelCount').textContent=(i+1)+' / '+items.length;
    prev.disabled=!i;next.disabled=i===items.length-1;
    $('reelMake').textContent=InsightStudio.quickLabel();
    bookmark();
    ready=false;plan=null;
    play.disabled=sound.disabled=!entry.hydrated;
    narration.prepare(entry.hydrated?story:null);
    mode(narration.muted?'mute':'paused');
    track.replaceChildren(...shots.map((s,n)=>{
      const b=document.createElement('button');
      b.setAttribute('aria-label',n?'第 '+n+' 段，'+s.label:'回到標題');
      b.title=n?s.label:'標題';
      b.onclick=()=>jump(n);
      return b;
    }));
    jump(0);
    if(!entry.hydrated){
      mode('lesson');
      hydrate(entry).then(()=>{
        if(items[index]===entry&&story!==entry.story)select(i,true);
      });
    }else if(!reduced.matches)start();
    viewID=story.id;
    try{
      const options={};
      for(const key of [...Object.keys(filterIDs),'period','shown','search'])options[key]=state[key];
      history.replaceState({...history.state,view:'shorts',options},'','#shorts/'+viewID);
    }catch{ /* Some mobile browsers throttle history writes during fast scrolling. */ }
  }
  document.addEventListener('lessonmode',()=>{
    if(index<0||!story)return;
    for(const i of live)if(i!==index)populate(i);
    select(index,true);
  });
  // Avoid accumulating a rounded pixel on tall, fractional-height slides.
  const pageHeight=()=>list.getBoundingClientRect().height;
  function step(delta){
    if(items[index+delta])list.scrollTo({top:(index+delta)*pageHeight(),behavior:reduced.matches?'instant':'smooth'});
  }
  prev.onclick=()=>step(-1);next.onclick=()=>step(1);
  list.addEventListener('scroll',()=>{
    if(index<0||!list.clientHeight)return;
    select(Math.round(list.scrollTop/pageHeight()));
  },{passive:true});
  list.addEventListener('click',e=>{
    if(!story||e.target.closest('button,.reel-quiz')||!e.target.closest('.reel-item')||getSelection()?.toString())return;
    const bounds=list.getBoundingClientRect();
    const x=(e.clientX-bounds.left)/bounds.width;
    if(x<.3)jump(segment-1);
    else if(x>.7)jump(segment+1);
    else play.click();
  });
  const resize=new ResizeObserver(()=>{
    if(index<0||!list.clientHeight)return;
    list.scrollTop=index*pageHeight();
    for(const j of live)copy(j,j===index?segment:0);
    if(story)progress();
    const quiz=list.children[index]?.querySelector('.reel-quiz');
    if(quiz&&answered())quiz.scrollTop=quiz.scrollHeight;
  });
  resize.observe(list);
  function leave(){
    if(history.state?.from)history.back();
    else{
      history.replaceState({view:'explore'},'','#explore');
      switchView('explore');
    }
  }
  $('reelClose').onclick=leave;
  save.onclick=()=>{if(story)toggleSave(story.id)};
  $('reelRead').onclick=()=>{if(story)readerOpen(story.id)};
  function studio(quick){
    if(!story)return;
    pause();
    InsightStudio.open(items[index].item,quick);
  }
  $('reelMake').onclick=e=>studio(e.currentTarget);
  $('reelSetup').onclick=()=>studio(null);
  document.addEventListener('keydown',e=>{
    if(state.view!=='shorts'||document.querySelector('dialog[open]')||e.altKey||e.ctrlKey||e.metaKey)return;
    if(e.key==='Escape')leave();
    else if(e.key==='ArrowDown'||e.key==='PageDown')step(1);
    else if(e.key==='ArrowUp'||e.key==='PageUp')step(-1);
    else if(e.key==='ArrowRight')jump(segment+1);
    else if(e.key==='ArrowLeft')jump(segment-1);
    else if(e.key===' '&&!e.target.closest('button'))play.click();
    else return;
    e.preventDefault();
  });
  function suspend(){
    if(story){pause()}
  }
  window.addEventListener('pagehide',suspend);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend()});
  reduced.addEventListener?.('change',()=>{if(reduced.matches)suspend()});
  function close(){
    session++;
    suspend();
    narration.close();graphic=copyLine=null;ready=false;
    index=-1;loading=false;story=plan=null;
    items=[];live.clear();list.replaceChildren();
    $('reelCount').textContent='';
    dock.hidden=save.hidden=true;
    document.documentElement.classList.remove('has-reels');
    document.querySelector('.top').inert=false;
  }
  async function refresh(){
    if(state.view!=='shorts')return;
    if(story){bookmark();return}
    if(state.loading||loading)return;
    loading=true;
    const version=session;
    try{
      await Promise.all([InsightStudio.ready(),ensureVideoReadmes(),LessonUI.ready()]);
      if(session!==version)return;
      items=articles();
      if(!items.length){
        list.textContent=slidesFiltered?'這次篩選沒有可滑讀的公開文章。請返回探索調整條件。':'目前沒有可滑讀的文章。';
        return;
      }
      const cells=items.map(()=>{
        const el=document.createElement('article');
        el.className='reel-item';
        el.setAttribute('aria-hidden','true');
        return el;
      });
      const first=Math.max(0,items.findIndex(x=>x.item.id===viewID));
      await hydrate(items[first]);
      if(session!==version)return;
      dock.hidden=save.hidden=false;
      list.replaceChildren(...cells);
      list.scrollTop=first*pageHeight();
      select(first);
    }catch(error){
      if(version!==session)return;
      console.error(error);
      list.textContent='滑讀載入失敗，請返回探索再試一次。';
    }finally{if(version===session)loading=false}
  }
  function open(id){
    close();
    document.documentElement.classList.add('has-reels');
    document.querySelector('.top').inert=true;
    if(!reduced.matches)narration.unlock();
    viewID=id;
    list.textContent='正在準備插畫與重點…';
    refresh();
  }
  globalThis.InsightShorts={open,close,refresh};
}
