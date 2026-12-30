'use strict';

(async()=>{
  if(!['127.0.0.1','localhost'].includes(location.hostname)||location.pathname!=='/studio')return;
  const $=id=>document.getElementById(id);
  const [articleId,query]=location.hash.slice(1).split('?');
  if(!articleId)return;
  const params=new URLSearchParams(query);
  const mode=params.get('mode')??'principle';
  const lessonRevision=params.get('lessonRevision')??undefined;
  const requestBody=JSON.stringify({articleId,mode,lessonRevision});
  const send=async(path,token)=>{
    const headers={'Content-Type':'application/json'};
    if(token)headers.Authorization='Bearer '+token;
    const res=await fetch('/v1/'+path,{method:'POST',headers,body:requestBody});
    if(!res.ok){
      const messages={
        openai_not_configured:'請在終端機設定 OPENAI_API_KEY 並重新啟動本機服務。',
        invalid_local_token:'本機配音碼有誤，請使用這次啟動服務時的配音碼。',
        article_not_found:'本機找不到這篇文章，請更新文章快照再試。',
        insufficient_content:'這篇文章的繁中內容不足。',
        busy:'本機已有影片正在製作，請稍候。',
        narration_failed:'無法完成旁白。請檢查金鑰、Realtime 模型權限、API 額度和連線。未完成的請求也可能計費。',
        narration_timeout:'旁白生成逾時，請先確認 API 用量再試。',
        setup_required:'請確認本機已安裝依賴及下載文章快照。'
      };
      const {error}=await res.json();
      throw Error(messages[error]||'製作失敗。請確認本機環境，重試前先查看 API 用量。');
    }
    return res;
  };
  const message=$('message'),make=$('make'),code=$('code');
  try{
    const script=await(await send('storyboards')).json();
    for(const {text} of script.scenes){
      const li=document.createElement('li');
      li.textContent=text;
      $('lines').append(li);
    }
    const label={quick:'快速新知',principle:'原理教學',practice:'實戰教學'}[mode];
    message.textContent=script.source+' · '+label+' · '+script.scenes.length+' 段旁白 · 直式 720p';
    $('review').hidden=false;
  }catch(err){message.textContent=err.message;return}
  make.onclick=async()=>{
    const token=code.value.trim();
    code.value='';
    if(!/^[A-Za-z0-9_-]{24,256}$/.test(token)||/^sk-/i.test(token)){
      message.textContent='請輸入終端機提供的本機配音碼。';
      code.focus();message.scrollIntoView();return;
    }
    make.disabled=true;
    message.textContent='正在合成旁白與動畫。請保持本頁開啟，可能需要幾分鐘。';
    message.scrollIntoView();
    try{
      const res=await send('narrated-videos',token);
      const file=URL.createObjectURL(await res.blob());
      $('review').hidden=true;
      $('player').src=$('download').href=file;
      $('download').download='insight-'+articleId+'-'+mode+'-voice.mp4';
      $('download').hidden=$('player').hidden=false;
      message.textContent='有聲影片已完成，旁白由 AI 合成。';
    }catch(err){message.textContent=err.message;make.disabled=false}
  };
})();
