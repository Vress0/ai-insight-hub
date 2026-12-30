// Use the same snapshot for the preview and recording. Load codecs on demand.
function setupVideo(load){
  const dialog=$('videoStudio'),canvas=$('filmCanvas'),play=$('filmPlay'),seek=$('filmSeek');
  const chapters=$('filmChapters'),status=$('filmStatus'),progress=$('filmProgress');
  const make=$('filmExport'),cancel=$('filmCancel'),save=$('filmDownload');
  const json=$('filmJson');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let pending,story,ctx,shots,duration,position=0,frame,job,download;
  const clock=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
  const ready=()=>pending??=Promise.all([load('video-render'),load('video-export')])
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
      if(chapters.scrollWidth>chapters.clientWidth){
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
  function busy(value){
    play.disabled=seek.disabled=zoom.disabled=value;
    for(const button of chapters.children)button.disabled=value;
    progress.hidden=cancel.hidden=!value;
    make.hidden=value||!!download;
  }
  make.onclick=async()=>{
    if(job||download||!story)return;
    pause();
    const work=job=new AbortController();
    busy(true);
    cancel.focus({preventScroll:true});
    progress.value=0;
    status.textContent='生成中，切換分頁會中斷。';
    try{
      const blob=await InsightVideoExport.create(story,{signal:work.signal,onProgress:f=>{
        if(job!==work)return;
        progress.value=f;
        // While recording, limit the second canvas to 10 fps.
        if(!reduced.matches&&(f===0||f===1||f*duration-position>=.1))paint(f*duration);
        const label='取消生成 · '+Math.floor(f*100)+'%';
        if(cancel.textContent!==label)cancel.textContent=label;
      }});
      if(job!==work)return;
      download=URL.createObjectURL(blob);
      const type=blob.type.startsWith('video/mp4')?'mp4':'webm';
      save.download='insight-'+story.id+'.'+type;
      save.href=download;
      save.textContent='下載 '+type.toUpperCase()+' · '+(blob.size/1048576).toFixed(1)+' MB';
      save.hidden=false;
      status.textContent='影片已完成。請在關閉前下載。';
      save.focus({preventScroll:true});
    }catch(error){
      if(job===work)status.textContent=error.name==='AbortError'?'已取消，可以重新生成。':error.message;
    }finally{
      if(job===work){
        job=null;
        busy(false);
        if(!download)make.focus({preventScroll:true});
      }
    }
  };
  cancel.onclick=()=>job?.abort();


  function setupCommand(id){
    const api=$('filmApi'),code=$('filmCode'),copy=$('filmCopy');
    api.open=false;
    api.hidden=!/^(?:(?:gh|hn)-[1-9]\d{0,19}|(?:official|research|tw)-[a-f0-9]{20})$/.test(id);
    if(!api.hidden)$('filmVoice').href='http://127.0.0.1:8787/studio#'+id;
    code.textContent=api.hidden?'':"curl --fail http://127.0.0.1:8787/v1/videos \\\n  -H 'Content-Type: application/json' \\\n  -d '"+JSON.stringify({articleId:id})+"' \\\n  -o "+id+".mp4";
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
    if(download)URL.revokeObjectURL(download);
    download=null;
    if(json.hasAttribute('href'))URL.revokeObjectURL(json.href);
    json.removeAttribute('href');
    json.hidden=true;
    save.removeAttribute('href');
    save.hidden=true;
    chapters.replaceChildren();
    ctx?.clearRect(0,0,canvas.width,canvas.height);
  }
  async function open(){
    if(dialog.open)return;
    clear();
    const current=story=videoStoryFor(openArticle);
    if(!current){notify('這篇文章暫時沒有足夠的繁中重點。');return}
    setupCommand(story.id);
    make.hidden=false;
    cancel.hidden=progress.hidden=true;
    play.disabled=seek.disabled=zoom.disabled=make.disabled=true;
    seek.value=0;
    $('filmTime').textContent='';
    status.textContent='正在準備預覽…';
    dialog.showModal();
    dialog.scrollTop=0;
    try{
      await ready();
      if(current!==story||!dialog.open)return;
      ctx=canvas.getContext('2d',{alpha:false});
      const script=InsightVideoRender.storyboard(story);
      shots=script.scenes;
      duration=script.duration;
      json.href=URL.createObjectURL(new Blob([JSON.stringify(script,null,2)],{type:'application/json'}));
      json.download='insight-'+story.id+'.json';
      json.hidden=false;
      seek.max=duration;
      buildChapters();
      paint(0);
      busy(false);
      make.disabled=!InsightVideoExport.supported();
      status.textContent=make.disabled?'目前只能預覽。請用新版 Safari、Chrome 或本機 API 生成影片。':'影片在此裝置生成，請保持分頁開啟。';
      if(!reduced.matches&&!document.hidden)start();
    }catch{
      if(current!==story)return;
      pause();
      status.textContent='無法載入影片預覽。請重新開啟或改用本機 API。';
    }
  }
  $('readerContent').addEventListener('click',e=>{if(e.target.closest('#makeClip'))open()});
  dialog.addEventListener('close',()=>{if(!dialog.open)clear()});
  const dismiss=()=>{if(dialog.open){dialog.close();clear()}};
  window.addEventListener('pagehide',dismiss);
  window.addEventListener('popstate',dismiss);
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&dialog.open)pause()});
  reduced.addEventListener?.('change',()=>{if(reduced.matches&&dialog.open)pause()});
}
