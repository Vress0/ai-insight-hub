// Owner-only, single-article jobs. Only api.github.com receives credentials.
// OpenAI's key stays in Actions. Never put tokens in Web Storage, URLs or logs.
(()=>{
  'use strict';
  const owner='Vress0',repo=owner+'/ai-insight-hub';
  const api='https://api.github.com/repos/'+repo+'/actions/';
  const workflow='workflows/video.yml/dispatches';
  const runURL=id=>'https://github.com/'+repo+'/actions/runs/'+id;
  const sessionKey=key=>'insight.movie.'+key;
  const valid=value=>typeof value==='string'&&/^github_pat_[A-Za-z0-9_]{30,240}$/.test(value);
  const dbName='insight.cloud.'+repo,logoutKey=dbName+'.logout';
  let token='',remembered=false,expires=0,generation=0;
  const isRemembered=()=>authorized()&&remembered;
  function authorized(){
    if(token&&expires&&expires<=Date.now())void logout();
    return !!token;
  }
  function change(value='',saved=false,expiry=0){
    token=value;remembered=saved;expires=expiry;
    globalThis.dispatchEvent?.(new Event('insight-cloud-authchange'));
  }

  // Use a short transaction and close the connection after every operation.
  // A blocked/unavailable store must not prevent making a video in this tab.
  function record(action,value){
    return new Promise((resolve,reject)=>{
      let db,tx,done=false;
      function finish(ok,data){
        if(done)return;
        done=true;
        clearTimeout(timer);
        db?.close();
        if(ok)resolve(data);else reject(Error('此瀏覽器無法存取裝置授權。'));
      }
      const timer=setTimeout(()=>{try{tx?.abort()}catch{} finish(false)},3000);
      let open;
      try{open=indexedDB.open(dbName,1)}catch{return finish(false)}
      open.onupgradeneeded=()=>open.result.createObjectStore('login');
      open.onblocked=open.onerror=()=>finish(false);
      open.onsuccess=()=>{
        db=open.result;
        if(done){db.close();return}
        try{
          tx=db.transaction('login',action==='read'?'readonly':'readwrite');
          const store=tx.objectStore('login');
          const op=action==='read'?store.get('owner'):action==='save'?store.put(value,'owner'):store.delete('owner');
          tx.oncomplete=()=>finish(true,op.result);
          tx.onabort=tx.onerror=()=>finish(false);
        }catch{finish(false)}
      };
    });
  }
  function logoutStamp(){
    try{return localStorage.getItem(logoutKey)||''}catch{return ''}
  }
  // Web Crypto cannot export this key. Scripts running on this same origin
  // are still trusted and can use the key, so remembering a device is optional.
  const params=(iv,stamp)=>({name:'AES-GCM',iv,
    additionalData:new TextEncoder().encode(JSON.stringify([location.origin,repo,stamp]))});
  async function seal(value,expiry){
    const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const stamp=logoutStamp();
    const bytes=new TextEncoder().encode(JSON.stringify({value,expiry}));
    const cipher=await crypto.subtle.encrypt(params(iv,stamp),key,bytes);
    return {key,iv,stamp,cipher};
  }
  async function restore(){
    const version=generation;
    try{
      const saved=await record('read');
      if(!saved||saved.stamp!==logoutStamp()||saved.key?.extractable!==false)return;
      const clear=await crypto.subtle.decrypt(params(saved.iv,saved.stamp),saved.key,saved.cipher);
      const {value,expiry}=JSON.parse(new TextDecoder().decode(clear));
      if(version!==generation||saved.stamp!==logoutStamp()||!valid(value))return;
      if(expiry&&expiry<=Date.now()){await logout();return}
      change(value,true,expiry);
    }catch{ /* A private tab or inaccessible record can still sign in. */ }
  }
  const ready=restore();
  function forget(){
    generation++;
    change();
  }
  let channel;
  try{
    channel=new BroadcastChannel(dbName);
    channel.onmessage=event=>{if(event.data==='logout')forget()};
  }catch{}
  globalThis.addEventListener?.('storage',event=>{
    if(event.key===logoutKey||event.key===null)forget();
  });
  async function logout(){
    forget();
    // No credential or login data is shared between windows. The marker also
    // prevents a stale record being restored if the delete cannot commit.
    try{localStorage.setItem(logoutKey,crypto.randomUUID())}catch{}
    try{channel?.postMessage('logout')}catch{}
    try{await record('delete');return true}catch{return false}
  }
  const jobs=new Map(),pending=new Map();
  // Two modes can share spoken lines but differ in visuals and pacing.
  function jobKey(story,hash,voice){
    return hash+voice+(story?.mode?'.'+story.mode+'.'+(story.lessonKey||''):'');
  }
  const runHistoryKey=dbName+'.runs';
  const recent=task=>Number.isSafeInteger(task?.id)&&task.id>0&&Number.isFinite(task.at)&&
    task.at<=Date.now()&&Date.now()-task.at<23*3600000;
  // Remember only public run numbers and timestamps to avoid resubmitting a
  // job after the user closes the browser. Keys are script hashes plus voice.
  function history(){
    try{
      const all=JSON.parse(localStorage.getItem(runHistoryKey));
      return Object.fromEntries(Object.entries(all||{}).filter(([,v])=>recent(v)));
    }catch{return {}}
  }
  function remember(key,run){
    if(run)jobs.set(key,run);else jobs.delete(key);
    try{
      if(run)sessionStorage.setItem(sessionKey(key),JSON.stringify(run));
      else sessionStorage.removeItem(sessionKey(key));
    }catch{}
    if(!remembered)return;
    const all=history();
    if(run)all[key]=run;else delete all[key];
    try{localStorage.setItem(runHistoryKey,JSON.stringify(all))}catch{}
  }
  function previous(key){
    let task=jobs.get(key);
    try{task??=JSON.parse(sessionStorage.getItem(sessionKey(key)))}catch{}
    if(!recent(task)&&remembered)task=history()[key];
    return recent(task)?task:null;
  }
  async function limited(result){
    if(result.status===429)return true;
    if(result.status!==403)return false;
    if(result.headers.get('x-ratelimit-remaining')==='0'||result.headers.has('retry-after'))return true;
    try{return /rate limit/i.test((await result.json()).message)}catch{return false}
  }
  const slowDown='GitHub 暫時限制請求次數，請稍後再試。';
  async function request(path,{signal,body,file=false}={}){
    if(!authorized())throw Error('請先連接 GitHub。');
    const version=generation;
    const result=await fetch(api+path,{
      method:body?'POST':'GET',
      credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',
      redirect:file?'follow':'error',
      headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json',
        'X-GitHub-Api-Version':'2026-03-10',...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined,
      signal:AbortSignal.any([signal,AbortSignal.timeout(file?180000:25000)])
    });
    if(await limited(result))throw Error(slowDown);
    if(result.status===401||result.status===403){
      if(version===generation&&!result.redirected)await logout();
      throw Error('GitHub 授權已過期、撤銷或缺少 Actions 讀寫權限，請重新授權。');
    }
    if(!result.ok)throw Error('GitHub 回應 '+result.status+'，請檢查執行紀錄。');
    return file?result.blob():result.json();
  }
  async function authorize(value,signal,{remember=true}={}){
    if(!valid(value))throw Error('請使用此專案的 GitHub 細部權杖，請勿貼入 OpenAI 金鑰。');
    const version=++generation;
    function active(){
      signal.throwIfAborted();
      if(version!==generation)throw Error('授權狀態已變更。');
    }
    await ready;
    active();
    const r=await fetch('https://api.github.com/user',{
      headers:{Authorization:'Bearer '+value},referrerPolicy:'no-referrer',
      redirect:'error',credentials:'omit',cache:'no-store',
      signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])
    });
    if(await limited(r))throw Error(slowDown);
    if(!r.ok||(await r.json()).login?.toLowerCase()!==owner.toLowerCase())throw Error('請確認權杖有效且屬於網站擁有者。');
    active();
    const expiry=Date.parse(r.headers.get('github-authentication-token-expiration'))||0;
    if(expiry&&expiry<=Date.now())throw Error('GitHub 授權已過期。');
    let saved=false;
    if(remember){
      try{
        const sealed=await seal(value,expiry);
        active();
        await record('save',sealed);
        saved=true;
      }catch{ /* Session-only access remains available. */ }
    }
    if(!saved&&version===generation&&remembered)await record('delete').catch(()=>{});
    if(signal.aborted&&saved&&version===generation)await record('delete').catch(()=>{});
    active();
    change(value,saved,expiry);
  }
  const wait=signal=>new Promise((resolve,reject)=>{
    const stop=()=>{clearTimeout(timer);reject(signal.reason)};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve()},5500);
    signal.addEventListener('abort',stop,{once:true});
    if(signal.aborted)stop();
  });
  async function generate({story,hash,voice,signal,report}){
    await ready;
    const {mode,lessonRevision,lessonKey}=story;
    if(!authorized()||!InsightVoice.isId(story.id)||!['studio',...InsightVoice.voices].includes(voice)||
        (mode!==undefined&&!['quick','principle','practice'].includes(mode))||
        (lessonRevision!==undefined&&(!mode||typeof lessonRevision!=='string'||!/^[a-f0-9]{40}$/.test(lessonRevision)))||
        (lessonKey!==undefined&&(!mode||typeof lessonKey!=='string'||!/^[a-f0-9]{16,64}$/.test(lessonKey)))||
        await InsightVoice.key(story)!==hash)throw Error('請重新開啟文章並確認授權。');
    const key=jobKey(story,hash,voice);
    let task=previous(key);
    if(!task){
      report('正在送出這篇文章的配音工作…');
      // Never retry POST on a timeout, since a job may already be running.
      signal.throwIfAborted();
      if(!pending.has(key)){
        // Closing the dialog stops polling. Preserve the run ID if GitHub
        // accepts a request while the user is closing or reopening it.
        const submit=request(workflow,{signal:AbortSignal.timeout(25000),body:{ref:'main',inputs:{
          article_id:story.id,voice,script_key:hash,mode,lesson_revision:lessonRevision,lesson_key:lessonKey
        }}}).then(result=>{
          const id=result.workflow_run_id;
          if(!Number.isSafeInteger(id)||id<1)throw Error('請到 GitHub 確認工作是否已建立，避免重複扣款。');
          const entry={id,at:Date.now()};
          remember(key,entry);
          return entry;
        }).finally(()=>pending.delete(key));
        pending.set(key,submit);
      }
      task=await pending.get(key);
      signal.throwIfAborted();
    }
    const url=runURL(task.id);
    const end=Date.now()+34*60000;
    while(true){
      report('雲端製作中，可切換分頁。完成後會保留一天。',url);
      const run=await request('runs/'+task.id,{signal});
      if(run.status==='completed'){
        if(run.conclusion!=='success'){
          remember(key,null);
          throw Error('雲端製作未完成。請查看執行紀錄，確認原因和用量後再試。');
        }
        break;
      }
      if(Date.now()>end)throw Error('等候逾時。可以稍後回來取片。');
      await wait(signal);
    }
    report('正在取回影片…',url);
    const results=await request('runs/'+task.id+'/artifacts',{signal});
    const artifact=results.artifacts?.find(item=>item.name==='insight.mp4'&&!item.expired);
    if(!Number.isSafeInteger(artifact?.id)||artifact.size_in_bytes>96*1024*1024)throw Error('請從 GitHub 執行紀錄下載影片。');
    try{
      const file=await request('artifacts/'+artifact.id+'/zip',{signal,file:true});
      if(file.size<1024||file.size>96*1024*1024||await file.slice(4,8).text()!=='ftyp')throw Error();
      return file.slice(0,file.size,'video/mp4');
    }catch{
      signal.throwIfAborted();
      report('影片已完成，請在 GitHub 登入後下載。',url+'/artifacts/'+artifact.id);
      return null;
    }
  }
  globalThis.InsightCloud={ready,authorize,authorized,isRemembered,logout,jobKey,previous,generate};
})();
