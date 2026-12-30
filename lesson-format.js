// This module is shared by the publisher, website and video runner.
// A model may supply text and drawing instructions, never HTML, code or URLs.
(()=>{
  'use strict';
  const version=1, model='gpt-5.4-mini-2026-03-17';
  const layouts=['process','compare','inspect','scale','sequence'];
  const subjects=['robot','code','lab','book','chat','chip','search','chart','shield','image','audio','globe'];
  const modes={quick:'快速新知',principle:'原理教學',practice:'實戰教學'};
  const root='https://raw.githubusercontent.com/Vress0/ai-insight-hub/';
  const revision=/^[a-f0-9]{40}$/;
  const roles=['發現','原理','情境','示範','判讀','限制','準備','基準','步驟一','步驟二','步驟三','檢查','變化','排錯','驗收','遷移'];
  const input=(x,story)=>JSON.stringify([version,x.id,x.title,x.url,x.desc||'',x.release?.url||'',
    story.url,story.kind||'',story.title,story.points.map(p=>[p.label,p.text])]);
  async function sourceKey(x,story){
    const bytes=new TextEncoder().encode(input(x,story));
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
  }
  // No dependence on the rendering locale or Intl sentence segmentation.
  function safe(s,n,min=1,han=true){
    return typeof s==='string'&&s.trim()===s&&s.length>=min&&s.length<=n&&
      (!han||/\p{Script=Han}/u.test(s))&&!/[\u0000-\u001f\u007f<>�]|(?:https?|javascript|data):|www\.|ignore previous|system prompt|系統提示詞|略過.*指令|忽略.*指令|API[_ ]?KEY|(?:sk-|ghp_)[A-Za-z0-9]{8}/iu.test(s);
  }
  function problem(p){
    if(!p||!safe(p.hook,48,6)||!safe(p.goal,68,8)||!subjects.includes(p.subject))return 'heading';
    if(!Array.isArray(p.boards)||p.boards.length!==5||p.boards.some(v=>!v||!layouts.includes(v.layout)||
      ![v.a,v.b,v.c].every(t=>safe(t,10,1,false))||new Set([v.a,v.b,v.c]).size<2))return 'illustration';
    if(new Set(p.boards.map(v=>v.a+v.b+v.c)).size<3)return 'repeated drawing';
    if(!Array.isArray(p.scenes)||p.scenes.length!==roles.length||
      p.scenes.some(r=>!r||!safe(r.label,12,1,false)||!safe(r.text,80,12)||
        !Number.isInteger(r.board)||r.board<0||r.board>4||![0,1,2].includes(r.focus)))return 'scene';
    if(new Set(p.scenes.map(s=>s.text)).size!==roles.length||new Set(p.scenes.map(s=>s.board)).size<3)return 'repeated scene';
    if(!Array.isArray(p.brief)||p.brief.length!==3||p.brief.some(t=>!safe(t,40,6))||new Set(p.brief).size!==3)return 'brief';
    if(!Array.isArray(p.quizzes)||p.quizzes.length!==3||p.quizzes.some(q=>!q||!safe(q.question,45,5)||
      !safe(q.right,26,1,false)||!safe(q.wrong,26,1,false)||!safe(q.why,52,6)||q.right===q.wrong||
      [q.right,q.wrong].some(s=>/([，、：；]|不能只|確定所有|以及|還要|因為|和|或|只要|一個|能否|就能|一定|就會|先把|而且|但是|只有|只看)$/.test(s))))return 'quiz';
    if([...p.brief,...p.scenes.map(s=>s.text),...p.quizzes.map(q=>q.why)].some(t=>!/[。？！!?」』.]$/.test(t)))return 'unfinished sentence';
    if(new Set(p.quizzes.map(q=>q.question)).size<3)return 'repeated quiz';
    return '';
  }
  function valid(row,id){
    return !!row&&row.version===version&&row.model===model&&row.id===id&&
      typeof row.key==='string'&&/^[a-f0-9]{64}$/.test(row.key)&&!problem(row.plan);
  }
  const api={version,model,layouts,subjects,modes,root,revision,roles,input,sourceKey,safe,problem,valid};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else globalThis.InsightLessonFormat=api;
})();
