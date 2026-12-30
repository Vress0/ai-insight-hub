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
  let sample,audio,clips,node;
  function articles(){
    const entries=new Map(slideItems.map(x=>[x.id,x]));
    // Pin the narrated examples only when they are still in today's feed.
    const featured=['hn-51112857','gh-138552196','research-6792515fdd87e35fc127',
      'official-2270658696fa7f50e7b7','gh-224908244','tw-31ccb500161877f66ec8','hn-51113290'];
    const ordered=[];
    if(!slidesFiltered){
      for(const id of featured)if(entries.has(id)){
        ordered.push(entries.get(id));entries.delete(id);
      }
    }
    if(viewID&&!slideItems.some(x=>x.id===viewID)){
      const linked=lookup(viewID);
      if(linked&&linked.source!=='manual')ordered.unshift(linked);
    }
    return [...ordered,...entries.values()].map(item=>({item,story:videoStoryFor(item)})).filter(x=>x.story);
  }
  function bookmark(){
    if(!story)return;
    const active=state.saved.has(story.id);
    save.setAttribute('aria-pressed',String(active));
    save.title=active?'取消收藏':'收藏文章';
  }
  function populate(i){
    const el=list.children[i],s=items[i].story;
    el.innerHTML='<div class="reel-art"><div class="reel-picture"></div>'+
      '<i></i><i></i></div><div class="reel-paper">'+
      '<div class="reel-meta"><b></b><span></span></div><div class="reel-copy"></div></div>';
    el.querySelector('b').textContent=s.source;
    el.querySelector('.reel-meta span').textContent=(s.headlineOnly?s.points[0].label+' · ':s.automatic?'自動整理 · ':'')+s.domain;
    copy(i,0);
    live.add(i);
  }
  function copy(i,n){
    const {story:s}=items[i],el=list.children[i],box=el.querySelector('.reel-copy');
    const panel=InsightVideoRender.scenePanel(s,n);
    el.style.setProperty('--tint',themes[panel]);
    el.style.setProperty('--col',panel%3);
    el.style.setProperty('--row',Math.floor(panel/3));
    if(i===index)$('page-shorts').style.setProperty('--tint',themes[panel]);
    const label=document.createElement('h2'),body=document.createElement('p');
    label.textContent=n?s.points[n-1].label:s.title;
    body.textContent=s.points[n?n-1:0].text;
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
  function stopNode(){
    if(node){node.stop();node.disconnect();node=null}
  }
  function silence(){
    stopNode();
    audio?.close().catch(()=>{});
    audio=clips=null;
    sound.disabled=false;
    sound.setAttribute('aria-pressed','false');
    icon(sound,'mute','播放現成 AI 旁白');
  }
  function speak(){
    stopNode();
    if(!clips||!playing||elapsed>=clips[segment].duration+.2)return;
    node=audio.createBufferSource();
    node.buffer=clips[segment];
    node.connect(audio.destination);
    node.start(audio.currentTime+Math.max(.2-elapsed,0),Math.max(0,elapsed-.2));
  }
  function pause(){
    cancelAnimationFrame(frame);
    stopNode();
    playing=false;
    list.classList.add('is-paused');
    icon(play,'play','播放重點');
  }
  function progress(){
    const shot=shots[segment],ratio=Math.min(1,elapsed/(shot.end-shot.start));
    track.children[segment].style.setProperty('--pct',ratio);
  }
  function jump(n){
    if(!story)return;
    segment=(shots.length+n)%shots.length;
    elapsed=0;
    started=performance.now();
    copy(index,segment);
    for(const [j,button] of [...track.children].entries()){
      button.setAttribute('aria-pressed',String(j===segment));
      button.style.setProperty('--pct',j<segment?1:0);
    }
    $('reelLive').textContent=shots[segment].text;
    speak();
  }
  function tick(time){
    if(!playing)return;
    if(time-last>=40){
      last=time;
      elapsed=Math.max(0,(time-started)/1000);
      const shot=shots[segment];
      progress();
      if(elapsed>=shot.end-shot.start){
        if(segment+1<shots.length)jump(segment+1);
        else{pause();return}
      }
    }
    frame=requestAnimationFrame(tick);
  }
  function start(){
    if(playing||!story||document.hidden||$('videoStudio').open)return;
    if(elapsed>=shots[segment].end-shots[segment].start)jump(0);
    playing=true;
    list.classList.remove('is-paused');
    started=performance.now()-elapsed*1000;
    icon(play,'pause','暫停');
    speak();
    frame=requestAnimationFrame(tick);
  }
  play.onclick=()=>playing?pause():start();
  sound.onclick=async()=>{
    if(!sample)return;
    if(audio){silence();return}
    pause();
    let ctx;
    sound.disabled=true;
    try{
      ctx=audio=new AudioContext();
      await ctx.resume();
      if(audio!==ctx)return;
      const tracks=await InsightStudio.clipsFor(sample.key,sample.voice);
      if(audio!==ctx)return;
      const decoded=await Promise.all(tracks.map(t=>ctx.decodeAudioData(InsightStudio.unpack(t))));
      if(audio!==ctx)return;
      shots=InsightVideoRender.timeline(InsightVideoExport.withAudio(story,decoded));
      clips=decoded;
      icon(sound,'sound','關閉 AI 旁白');
      sound.disabled=false;
      sound.setAttribute('aria-pressed','true');
      jump(0);start();
    }catch{
      if(!ctx||audio===ctx){silence();notify('無法播放旁白，請再試一次。')}
    }
  };
  function select(i){
    if(i===index||!items[i])return;
    pause();silence();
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
    const current=story=items[i].story;
    shots=InsightVideoRender.timeline(story);
    $('reelCount').textContent=(i+1)+' / '+items.length;
    prev.disabled=!i;next.disabled=i===items.length-1;
    $('reelMake').textContent=InsightStudio.quickLabel();
    bookmark();
    sample=null;
    sound.hidden=true;
    if(typeof AudioContext==='function')InsightStudio.sampleFor(story).then(voice=>{
      if(current!==story)return;
      sample=voice;
      sound.hidden=!voice;
    }).catch(()=>{});
    track.replaceChildren(...shots.map((s,n)=>{
      const b=document.createElement('button');
      b.setAttribute('aria-label',n?'第 '+n+' 段，'+s.label:'回到標題');
      b.title=n?s.label:'標題';
      b.onclick=()=>jump(n);
      return b;
    }));
    jump(0);
    if(!reduced.matches)start();
    viewID=story.id;
    try{
      const options={};
      for(const key of [...Object.keys(filterIDs),'period','shown','search'])options[key]=state[key];
      history.replaceState({...history.state,view:'shorts',options},'','#shorts/'+viewID);
    }catch{ /* Some mobile browsers throttle history writes during fast scrolling. */ }
  }
  function step(delta){
    if(items[index+delta])list.scrollTo({top:(index+delta)*list.clientHeight,behavior:reduced.matches?'instant':'smooth'});
  }
  prev.onclick=()=>step(-1);next.onclick=()=>step(1);
  list.addEventListener('scroll',()=>{
    if(index<0||!list.clientHeight)return;
    select(Math.round(list.scrollTop/list.clientHeight));
  },{passive:true});
  list.addEventListener('click',e=>{
    if(!story||!e.target.closest('.reel-item')||getSelection()?.toString())return;
    const bounds=list.getBoundingClientRect();
    const x=(e.clientX-bounds.left)/bounds.width;
    if(x<.3)jump(segment-1);
    else if(x>.7)jump(segment+1);
    else play.click();
  });
  const resize=new ResizeObserver(()=>{
    if(index<0||!list.clientHeight)return;
    list.scrollTop=index*list.clientHeight;
    for(const j of live)copy(j,j===index?segment:0);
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
    pause();silence();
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
    if(story){pause();silence()}
  }
  window.addEventListener('pagehide',suspend);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend()});
  reduced.addEventListener?.('change',()=>{if(reduced.matches)suspend()});
  function close(){
    session++;
    suspend();
    index=-1;loading=false;story=sample=null;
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
      await Promise.all([InsightStudio.ready(),ensureVideoReadmes()]);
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
      dock.hidden=save.hidden=false;
      list.replaceChildren(...cells);
      const first=Math.max(0,items.findIndex(x=>x.story.id===viewID));
      list.scrollTop=first*list.clientHeight;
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
    viewID=id;
    list.textContent='正在準備插畫與重點…';
    refresh();
  }
  globalThis.InsightShorts={open,close,refresh};
}
