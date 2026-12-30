// Owner-only, single-article jobs. The short-lived GH credential is kept in
// this closure and sent exclusively to api.github.com. No OpenAI key in Pages.
(()=>{
  'use strict';
  const owner='Vress0',repo=owner+'/ai-insight-hub';
  const api='https://api.github.com/repos/'+repo+'/actions/';
  const workflow='workflows/video.yml/dispatches';
  const runURL=id=>'https://github.com/'+repo+'/actions/runs/'+id;
  const sessionKey=key=>'insight.movie.'+key;
  let token='';
  const authorized=()=>!!token;
  const logout=()=>{token=''};
  const jobs=new Map(),pending=new Map();
  function remember(key,run){
    if(run)jobs.set(key,run);else jobs.delete(key);
    try{
      if(run)sessionStorage.setItem(sessionKey(key),JSON.stringify(run));
      else sessionStorage.removeItem(sessionKey(key));
    }catch{}
  }
  function previous(key){
    let task=jobs.get(key);
    try{task??=JSON.parse(sessionStorage.getItem(sessionKey(key)))}catch{}
    return Number.isSafeInteger(task?.id)&&task.id>0&&Date.now()-task.at<23*3600000?task:null;
  }
  async function request(path,{signal,body,file=false}={}){
    const result=await fetch(api+path,{
      method:body?'POST':'GET',
      credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',
      redirect:file?'follow':'error',
      headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json',
        'X-GitHub-Api-Version':'2026-03-10',...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined,
      signal:AbortSignal.any([signal,AbortSignal.timeout(file?90000:25000)])
    });
    if(result.status===401||result.status===403){
      logout();
      throw Error('GitHub 授權失效或沒有 Actions 讀寫權限，請重新授權。');
    }
    if(!result.ok)throw Error('GitHub 回應 '+result.status+'，請檢查執行紀錄。');
    return file?result.blob():result.json();
  }
  async function authorize(value,signal){
    if(!/^github_pat_[A-Za-z0-9_]{30,240}$/.test(value))throw Error('請使用此專案的 GitHub 細部權杖，請勿貼入 OpenAI 金鑰。');
    const r=await fetch('https://api.github.com/user',{
      headers:{Authorization:'Bearer '+value},referrerPolicy:'no-referrer',
      redirect:'error',credentials:'omit',cache:'no-store',
      signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])
    });
    if(!r.ok||(await r.json()).login?.toLowerCase()!==owner.toLowerCase())throw Error('請確認權杖有效且屬於網站擁有者。');
    signal.throwIfAborted();
    token=value;
  }
  const wait=signal=>new Promise((resolve,reject)=>{
    const stop=()=>{clearTimeout(timer);reject(signal.reason)};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve()},5500);
    signal.addEventListener('abort',stop,{once:true});
    if(signal.aborted)stop();
  });
  async function generate({story,hash,voice,signal,report}){
    if(!authorized()||!InsightVoice.isId(story.id)||!['studio',...InsightVoice.voices].includes(voice)||
        await InsightVoice.key(story)!==hash)throw Error('請重新開啟文章並確認授權。');
    const key=hash+voice;
    let task=previous(key);
    if(!task){
      report('正在送出這篇文章的配音工作…');
      // Never retry POST on a timeout, since a job may already be running.
      signal.throwIfAborted();
      if(!pending.has(key)){
        // Closing the dialog stops polling. Preserve the run ID if GitHub
        // accepts a request while the user is closing or reopening it.
        const submit=request(workflow,{signal:AbortSignal.timeout(25000),body:{ref:'main',inputs:{
          article_id:story.id,voice,script_key:hash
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
    const end=Date.now()+14*60000;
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
    if(!Number.isSafeInteger(artifact?.id)||artifact.size_in_bytes>36*1024*1024)throw Error('請從 GitHub 執行紀錄下載影片。');
    try{
      const file=await request('artifacts/'+artifact.id+'/zip',{signal,file:true});
      if(file.size<1024||file.size>36*1024*1024||await file.slice(4,8).text()!=='ftyp')throw Error();
      return file.slice(0,file.size,'video/mp4');
    }catch{
      signal.throwIfAborted();
      report('影片已完成，請在 GitHub 登入後下載。',url+'/artifacts/'+artifact.id);
      return null;
    }
  }
  globalThis.InsightCloud={authorize,authorized,logout,previous,generate};
})();
