// Use the same snapshot for the preview and recording. Load codecs on demand.
function setupVideo(load){
  const dialog=$('videoStudio'),canvas=$('filmCanvas'),play=$('filmPlay'),seek=$('filmSeek');
  const chapters=$('filmChapters'),status=$('filmStatus'),progress=$('filmProgress');
  const make=$('filmExport'),cancel=$('filmCancel'),save=$('filmDownload');
  const json=$('filmJson');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let pending,story,ctx,shots,duration,position=0,frame,job,download;
  const clock=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
  const ready=()=>pending??=Promise.all([load('video-render'),load('video-export'),load('video-cloud')])
    .then(()=>Promise.all([InsightCloud.ready,InsightVideoRender.prepare()]))
    .catch(error=>{pending=null;throw error});
  function pause(){
    cancelAnimationFrame(frame);
    frame=undefined;
    play.setAttribute('aria-label','播放預覽');
    play.querySelector('path').setAttribute('d','M6 3.5v17L21 12z');
  }
  function paint(t){
    position=Math.max(0,Math.min(t,duration));
    InsightVideoRender.draw(ctx,story,position);
    seek.value=position;
    $('filmTime').textContent=clock(position>=duration?Math.ceil(duration):position)+' / '+clock(Math.ceil(duration));
    seek.setAttribute('aria-valuetext',Math.floor(position)+' 秒，共 '+Math.ceil(duration)+' 秒');
    let current=shots.findIndex(s=>s.end>position);
    if(current<0)current=shots.length-1;
    if(chapters.dataset.shot!==String(current)){
      chapters.dataset.shot=current;
      Array.from(chapters.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===current)));
      const selected=chapters.children[current];
      if(chapters.scrollHeight>chapters.clientHeight&&chapters.clientHeight>0){
        chapters.scrollTop+=selected.getBoundingClientRect().top-chapters.getBoundingClientRect().top-
          (chapters.clientHeight-selected.offsetHeight)/2;
      }else if(chapters.scrollWidth>chapters.clientWidth){
        chapters.scrollLeft+=selected.getBoundingClientRect().left-chapters.getBoundingClientRect().left-
          (chapters.clientWidth-selected.offsetWidth)/2;
      }
    }
  }
  function start(){
    if(position>=duration)paint(0);
    const base=performance.now()-position*1000;
    play.setAttribute('aria-label','暫停預覽');
    play.querySelector('path').setAttribute('d','M5 4h5v16H5zm9 0h5v16h-5z');
    function tick(now){
      const time=(now-base)/1000;
      if(time-position>=1/30||time>=duration)paint(time);
      if(position>=duration)pause();
      else frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
  }
  const zoom=$('filmZoom');
  function expand(value){
    dialog.classList.toggle('film-large',value);
    zoom.setAttribute('aria-pressed',String(value));
    zoom.setAttribute('aria-label',value?'縮小預覽':'放大預覽');
    zoom.querySelector('path').setAttribute('d',value?
      'M9 3v6H3m12-6v6h6m-6 12v-6h6m-12 6v-6H3':'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6');
    dialog.scrollTop=0;
  }
  zoom.onclick=()=>expand(!dialog.classList.contains('film-large'));
  dialog.addEventListener('cancel',e=>{
    if(dialog.classList.contains('film-large')){e.preventDefault();expand(false)}
  });
  play.onclick=()=>frame===undefined?start():pause();
  seek.oninput=()=>{pause();paint(seek.valueAsNumber)};
  function buildChapters(){
    delete chapters.dataset.shot;
    chapters.replaceChildren(...shots.map((shot,i)=>{
      const button=document.createElement('button');
      const label=document.createElement('b'),time=document.createElement('span');
      label.textContent=i?shot.label:'片頭';
      time.textContent=clock(shot.start);
      const copy=document.createElement('span'),teaser=document.createElement('small');
      teaser.textContent=shot.text;
      copy.append(label,teaser);
      button.append(copy,time);
      button.title=shot.text;
      button.setAttribute('aria-label',label.textContent+'，'+time.textContent+'，'+shot.text);
      button.onclick=()=>{pause();paint(shot.start+.45)};
      return button;
    }));
  }
  const speaker=$('filmSpeaker'),listen=$('voiceListen'),result=$('filmResult'),runLink=$('filmRun');
  const access=$('cloudAccess'),connect=$('cloudConnect'),password=$('cloudCredential');
  let hash,prepared,base,previewAudio,login,cloudJob=false,recording,loadingVoice;
  const marinSample='6382f0159aa084f87dbf785c4c028b86811e79e7557fbe4e8e7748736a0853c0';
  let library;
  const catalogue=()=>library??=fetch('voices/index.json?v=20261230v9',{signal:AbortSignal.timeout(5500)})
    .then(r=>r.json()).then(rows=>{if(!Array.isArray(rows))throw Error();return rows})
    .catch(()=>{library=null;return []});
  async function sampleFor(article){
    const key=await InsightVoice.key(article);
    if(key===marinSample)return {key,voice:'marin'};
    if((await catalogue()).includes(key))return {key,voice:'studio'};
    return article.mode==='principle'?{key,voice:'library'}:null;
  }
  const voices={marin:'Marin',cedar:'Cedar',coral:'Coral'};
  function preferred(){
    try{
      const value=localStorage.getItem('insight.voice');
      if(value==='studio'||Object.hasOwn(voices,value))return value;
    }catch{}
    return '';
  }
  function quickLabel(value=preferred()){
    return voices[value]?voices[value]+' · 付費生成':'生成有聲影片';
  }
  function labels(){
    const quick=$('quickClip');
    if(quick)quick.lastChild.textContent=quickLabel();
    $('reelMake').textContent=quickLabel();
  }
  window.addEventListener('storage',e=>{if(e.key==='insight.voice'||!e.key)labels()});
  const cached=()=>speaker.value==='studio'&&prepared||speaker.value==='marin'&&hash===marinSample;
  const local=()=>speaker.value==='silent'||(cached()&&InsightVideoExport.supported(true));
  function stopSound(){
    previewAudio?.pause();
    if(previewAudio?.src?.startsWith('blob:'))URL.revokeObjectURL(previewAudio.src);
    previewAudio=null;
    listen.textContent='試聽';
  }
  function resetResult(){
    if(download){
      result.pause();
      result.removeAttribute('src');
      result.load();
      URL.revokeObjectURL(download);
    }
    download=null;
    save.removeAttribute('href');
    result.removeAttribute('poster');
    $('filmChapters').hidden=false;
    result.hidden=save.hidden=true;
    canvas.hidden=$('filmPlay').parentElement.hidden=false;
    runLink.hidden=true;
  }
  function showAccess(){
    const signed=InsightCloud.authorized();
    $('cloudTitle').textContent=signed?(InsightCloud.isRemembered()?'GitHub 已連接 · 已記住此裝置':'GitHub 已連接 · 僅限本分頁'):'站主專用 · 連接 GitHub';
    $('cloudSetup').hidden=signed;
    $('cloudDisconnect').hidden=!signed;
  }
  function updateChoice(){
    if(!base||!hash)return;
    const voice=speaker.value;
    const silent=voice==='silent',paid=InsightVoice.voices.includes(voice);
    const mode=$('voiceMode');
    const task=InsightCloud.previous(InsightCloud.jobKey(base,hash,voice));
    listen.hidden=!['studio','marin'].includes(voice);
    listen.setAttribute('aria-label',cached()?'試聽本文的片頭':'試聽範例聲線');
    showAccess();
    make.hidden=false;
    make.disabled=silent&&!InsightVideoExport.supported();
    if(local()){
      make.textContent=silent?'生成無聲影片':'生成有聲影片';
      mode.textContent=silent?'只保留字幕和動畫。':'已備好'+(voice==='marin'?' Marin ':' AI ')+'旁白，免登入、免 API 費用。';
      status.textContent=make.disabled?'此瀏覽器不支援匯出，請改用雲端配音。':'生成時請保持分頁在前景。';
    }else{
      const signed=InsightCloud.authorized();
      make.textContent=!signed?'連接 GitHub 以製作影片':task?'取回雲端影片':paid?'使用 OpenAI 生成有聲影片':'雲端生成有聲影片';
      mode.textContent=task?'已有雲端工作，取回影片不會重新計費。':paid?
        '付費配音與教材共用每月 US$20 額度。':'雲端合成中文旁白，免 OpenAI 費用。';
      status.textContent=signed?'一次製作一篇，GitHub 保留成片一天。':'新配音限站主製作，訪客可選無聲動畫。';
      if(task){
        runLink.href='https://github.com/Vress0/ai-insight-hub/actions/runs/'+task.id;
        runLink.hidden=false;
        runLink.textContent='查看雲端進度 ↗';
      }
    }
    if(base.headlineOnly)mode.textContent='僅含延伸練習，沒有內文摘要。'+mode.textContent;
  }
  function layout(version){
    story=version;
    shots=InsightVideoRender.timeline(story);
    duration=shots.at(-1).end;
    seek.max=duration;
    buildChapters();
    paint(0);
  }
  speaker.onchange=()=>{
    if(job||!base)return;
    pause();stopSound();resetResult();
    layout(base);updateChoice();
    if(speaker.value!=='silent')try{localStorage.setItem('insight.voice',speaker.value)}catch{}
    labels();
  };
  connect.onclick=async()=>{
    if(!hash||login)return;
    const ctrl=login=new AbortController();
    const value=password.value.trim();
    password.value='';
    if(!value){$('cloudMessage').textContent='請先輸入 GitHub 細部權杖。';return login=null}
    connect.disabled=true;
    $('cloudMessage').textContent='正在向 GitHub 確認身分…';
    try{
      const remember=$('cloudRemember').checked;
      await InsightCloud.authorize(value,ctrl.signal,{remember});
      if(ctrl.signal.aborted)return;
      const limited=remember&&!InsightCloud.isRemembered();
      $('cloudMessage').textContent=limited?'瀏覽器無法儲存授權，本次只能在這個分頁使用。':'';
      updateChoice();
      access.open=limited;
      if(limited)status.textContent=$('cloudMessage').textContent;
      make.focus({preventScroll:true});
      make.scrollIntoView({block:'nearest'});
    }catch(e){
      if(!ctrl.signal.aborted)$('cloudMessage').textContent=e.message;
    }finally{
      if(ctrl===login){login=null;connect.disabled=false}
    }
  };
  window.addEventListener('insight-cloud-authchange',()=>{
    if(!dialog.open)return;
    showAccess();
    if(!download&&!job)updateChoice();
  });
  $('cloudDisconnect').onclick=async()=>{
    password.value='';
    try{localStorage.removeItem('insight.voice')}catch{}
    labels();
    const cleared=await InsightCloud.logout();
    $('cloudMessage').textContent=cleared?'已登出。':'已登出，瀏覽器無法確認刪除紀錄，請清除網站資料。';
  };
  async function clipsFor(key,voice,cancel){
    const controller=new AbortController(),abort=()=>controller.abort();
    const timeout=setTimeout(abort,10000);
    cancel?.addEventListener('abort',abort,{once:true});
    try{
      if(cancel?.aborted)abort();
      const remote=voice==='library';
      const url=remote?InsightArchive.root+InsightArchive.name(key):
        'voices/'+(voice==='marin'?'marin-':'')+key+'.json?v=20261230v9';
      const response=await fetch(url,{signal:controller.signal,credentials:'omit',cache:remote?'default':'force-cache'});
      if(!response.ok||+response.headers.get('content-length')>InsightArchive.limit)throw Error('旁白載入失敗，請稍後重試。');
      return remote?InsightArchive.tracks(await response.arrayBuffer()):await response.json();
    }finally{
      clearTimeout(timeout);cancel?.removeEventListener('abort',abort);
    }
  }
  function unpack(text){
    if(text instanceof ArrayBuffer)return text.slice(0);
    return Uint8Array.from(atob(text),x=>x.charCodeAt(0)).buffer;
  }
  listen.onclick=async()=>{
    if(previewAudio){stopSound();return}
    pause();
    const sample=previewAudio=new Audio();
    listen.textContent='停止';
    sample.onended=()=>{if(previewAudio===sample)stopSound()};
    try{
      const id=cached()?hash:marinSample;
      const track=recording&&speaker.value==='studio'?recording[0]:(await clipsFor(id,speaker.value))[0];
      if(previewAudio!==sample)return;
      sample.src=URL.createObjectURL(new Blob([unpack(track)],{type:'audio/mpeg'}));
      await sample.play();
    }catch{
      if(previewAudio===sample){stopSound();status.textContent='目前無法試聽，請再試一次。'}
    }
  };

  function busy(value){
    for(const b of $('filmModes').children)b.disabled=value;
    play.disabled=seek.disabled=zoom.disabled=speaker.disabled=listen.disabled=value;
    for(const button of chapters.children)button.disabled=value;
    progress.hidden=cancel.hidden=!value;
    make.hidden=value||!!download;
    access.hidden=value;
  }
  function report(text,url){
    status.textContent=text;
    if(url){
      runLink.href=url;
      runLink.hidden=false;
      runLink.textContent=url.includes('/artifacts/')?'從 GitHub 下載 ↗':'查看雲端進度 ↗';
    }
  }
  make.onclick=async()=>{
    if(job||download||!base||!hash)return;
    pause();stopSound();
    cloudJob=!local();
    if(cloudJob&&!InsightCloud.authorized()){
      access.open=true;
      password.focus();
      password.scrollIntoView({block:'center'});
      return;
    }
    const work=job=new AbortController();
    let context;
    const signal=work.signal;
    cancel.textContent=cloudJob?'停止等候':'取消生成';
    if(cloudJob)progress.removeAttribute('value');
    else progress.value=0;
    busy(true);
    cancel.focus({preventScroll:true});
    try{
      let blob;
      if(cloudJob){
        blob=await InsightCloud.generate({story:base,hash,voice:speaker.value,signal,
          report:(text,url)=>{if(job===work)report(text,url)}});
      }else{
        let audio;
        if(cached()){
          report('正在載入中文旁白…');
          context=new AudioContext();
          await context.resume();
          const tracks=recording&&speaker.value==='studio'?recording:await clipsFor(hash,speaker.value,signal);
          signal.throwIfAborted();
          const clips=await Promise.all(tracks.map(track=>context.decodeAudioData(unpack(track))));
          signal.throwIfAborted();
          audio={clips,context};
          layout(InsightVideoExport.withAudio(base,clips));
          busy(true);
        }
        report('生成中，切換分頁會中斷。');
        blob=await InsightVideoExport.create(base,{audio,signal,onProgress:f=>{
          if(job!==work)return;
          progress.value=f;
          if(!reduced.matches&&(f===0||f===1||f*duration-position>=.1))paint(f*duration);
          const label='取消生成 · '+Math.floor(f*100)+'%';
          if(cancel.textContent!==label)cancel.textContent=label;
        }});
      }
      if(job!==work||!blob)return;
      download=URL.createObjectURL(blob);
      const type=blob.type.startsWith('video/mp4')?'mp4':'webm';
      save.download='insight-'+story.id+'-'+story.mode+'-'+speaker.value+'.'+type;
      save.href=download;
      save.textContent='下載 '+type.toUpperCase()+' · '+(blob.size/1048576).toFixed(1)+' MB';
      save.hidden=false;
      paint(0);
      result.poster=canvas.toDataURL('image/jpeg',.8);
      result.src=download;
      result.hidden=false;
      chapters.hidden=true;
      canvas.hidden=$('filmPlay').parentElement.hidden=true;
      status.textContent='影片完成，請先播放確認，再下載保存。';
      save.focus({preventScroll:true});
    }catch(error){
      if(job===work){
        status.textContent=error.name==='AbortError'?(cloudJob?'已停止等候，已送出的工作仍在執行。':'已取消，可以重新生成。'):
          error.name==='TimeoutError'||error.name==='TypeError'?'連線不穩，請檢查雲端進度後再試。':error.message;
      }
    }finally{
      context?.close().catch(()=>{});
      if(job===work){
        job=null;
        busy(false);
        if(download)for(const b of chapters.children)b.disabled=true;
        if(!download){
          const msg=status.textContent,href=runLink.href,label=runLink.textContent,visible=!runLink.hidden;
          updateChoice();
          status.textContent=msg;
          if(visible){runLink.href=href;runLink.textContent=label}
          make.focus({preventScroll:true});
        }
      }
    }
  };
  cancel.onclick=()=>job?.abort();
  function setupCommand(id){
    const api=$('filmApi'),code=$('filmCode'),copy=$('filmCopy');
    api.open=false;
    api.hidden=!/^(?:(?:gh|hn)-[1-9]\d{0,19}|(?:official|research|tw)-[a-f0-9]{20})$/.test(id);

    code.textContent=api.hidden?'':"curl --fail http://127.0.0.1:8787/v1/videos \\\n  -H 'Content-Type: application/json' \\\n  -d '"+JSON.stringify({articleId:id,mode:story.mode,lessonRevision:/^[a-f0-9]{40}$/.test(story.lessonRevision)?story.lessonRevision:undefined})+"' \\\n  -o "+id+".mp4";
    copy.textContent='複製指令';
    copy.onclick=async()=>{
      try{await navigator.clipboard.writeText(code.textContent);copy.textContent='已複製指令'}
      catch{
        const range=document.createRange();
        range.selectNodeContents(code);
        const sel=getSelection();
        sel.removeAllRanges();sel.addRange(range);
        copy.textContent='已選取，請手動複製';
      }
    };
  }
  function clear(){
    expand(false);
    story=null;
    pause();
    job?.abort();
    job=null;
    stopSound();
    login?.abort();login=null;
    password.value='';
    connect.disabled=false;
    $('cloudSetup').hidden=$('cloudDisconnect').hidden=true;
    $('cloudMessage').textContent='';
    access.open=false;
    access.hidden=false;
    loadingVoice?.abort();loadingVoice=null;recording=null;
    base=null;hash=null;prepared=false;
    resetResult();
    if(json.hasAttribute('href'))URL.revokeObjectURL(json.href);
    json.removeAttribute('href');
    json.hidden=true;
    save.removeAttribute('href');
    save.hidden=true;
    chapters.replaceChildren();
    ctx?.clearRect(0,0,canvas.width,canvas.height);
  }
  let editing;
  document.addEventListener('lessonmode',()=>{
    if(dialog.open&&editing&&!job)open(editing,null,true);
  });
  async function open(item=openArticle,quickButton=null,switchMode=false){
    if(dialog.open&&!switchMode)return;
    LessonUI.quiet();
    editing=item;
    // A different tab can change the preference between painting and tapping.
    // Never dispatch a paid job unless its voice and price warning were shown.
    const choice=switchMode?speaker.value:preferred();
    const quick=quickButton&&quickButton.textContent.trim()===quickLabel(choice);
    clear();
    let current=story=videoStoryFor(item);
    if(!current){notify('這篇文章暫時沒有足夠的繁中重點。');return}
    $('filmCredit').textContent='正在載入分鏡…';
    make.hidden=false;
    cancel.hidden=progress.hidden=true;
    play.disabled=seek.disabled=zoom.disabled=make.disabled=speaker.disabled=true;
    listen.hidden=true;
    $('voiceMode').textContent='';
    make.textContent='準備中…';
    seek.value=0;
    $('filmTime').textContent='';
    status.textContent='正在準備預覽…';
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
    try{
      await Promise.all([ready(),LessonUI.ensure(item)]);
      if(current!==story||!dialog.open)return;
      current=story=videoStoryFor(item)||current;
      setupCommand(story.id);
      $('filmCredit').textContent=LessonUI.bio(story)+' · '+(story.points.length+1)+' 個分鏡 · 預覽不含旁白';
      ctx=canvas.getContext('2d',{alpha:false});
      const script=InsightVideoRender.storyboard(story);
      const [digest,index]=await Promise.all([InsightVoice.key(current),catalogue()]);
      if(current!==story||!dialog.open)return;
      let audio;
      if(current.mode==='principle'&&!index.includes(digest)){
        loadingVoice=new AbortController();
        audio=await clipsFor(digest,'library',loadingVoice.signal).catch(()=>null);
        if(current!==story||!dialog.open)return;
      }
      hash=digest;
      recording=audio?.length===current.points.length+1?audio:null;
      prepared=!!recording||index.includes(hash);
      base=story;
      speaker.value=choice||(hash===marinSample&&InsightVideoExport.supported(true)?'marin':'studio');
      json.href=URL.createObjectURL(new Blob([JSON.stringify(script,null,2)],{type:'application/json'}));
      json.download='insight-'+story.id+'-'+story.mode+'.json';
      json.hidden=false;
      layout(base);
      busy(false);
      updateChoice();
      if(quick){
        make.click();
        if(job)cancel.scrollIntoView({block:'nearest'});
      }else if(!reduced.matches&&!document.hidden)start();
    }catch{
      if(current!==story)return;
      pause();
      status.textContent='無法載入影片預覽。請重新開啟或改用本機 API。';
    }
  }
  globalThis.InsightStudio={open,ready,quickLabel,sampleFor,clipsFor,unpack};
  $('readerContent').addEventListener('click',e=>{
    const quick=e.target.closest('#quickClip');
    if(quick||e.target.closest('#makeClip'))open(openArticle,quick);
  });
  dialog.addEventListener('close',()=>{if(!dialog.open)clear()});
  const dismiss=()=>{if(dialog.open){dialog.close();clear()}};
  window.addEventListener('pagehide',dismiss);
  window.addEventListener('popstate',dismiss);
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&dialog.open){pause();stopSound();result.pause()}});
  reduced.addEventListener?.('change',()=>{if(reduced.matches&&dialog.open)pause()});
}
