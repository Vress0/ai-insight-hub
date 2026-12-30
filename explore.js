'use strict';
const discover=InsightDiscovery;
const itemLabel=x=>discover.itemLabel(x);
const discoveryBrief=x=>typeof x.zhSummary==='string'?x.zhSummary:'';
const sortItems=(items,hot=false)=>discover.ranked(items,hot?'popular':'newest');
const taipeiTime=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const batchItem=x=>!!state.collection.generatedAt&&x.source!=='manual'&&x.firstSeenAt===state.collection.generatedAt;
const scheduleMs=6*3600000;
const tagsOf=x=>x.tags?.length?x.tags:[x.category];
let threads=new Map();
function relatedThreads(x){return (threads.get(discover.urlKey(x))||[]).filter(t=>t.id!==x.id)}
function updateThreads(items){
  threads=new Map();
  for(const x of items){
    if(x.source!=='hn')continue;
    const key=discover.urlKey(x);
    if(!threads.has(key))threads.set(key,[]);
    threads.get(key).push(x);
  }
}
function nextRun(ts){
  return Math.floor((ts-17*60000)/scheduleMs+1)*scheduleMs+17*60000;
}
function renderStatus(){
  const {sources,generatedAt,stale,feedFallback,statuses={}}=state.collection;
  const missing=!apiItems().length;
  const errors=Object.values(sources).some(p=>p.partial||p.error)||Object.values(statuses).some(s=>s&&s!=='ok');
  const delayed=stale||generatedAt&&now()-generatedAt>InsightUpdates.staleAfter;
  const live=Object.values(sources).some(p=>p.via==='live');
  const clock=generatedAt?taipeiTime.format(generatedAt):'';
  $('syncLabel').textContent=state.loading?'更新中…':missing?'暫時無法取得資料':delayed?'蒐集延遲 '+clock:
    errors?'部分來源未更新':feedFallback?'備援資料 '+clock:generatedAt?(live?'已補查 · ':'更新 ')+clock:live?'即時查詢':'顯示快取';
  $('status').classList.toggle('warning',!state.loading&&(missing||delayed||errors||feedFallback||!generatedAt));
  $('status').classList.toggle('busy',state.loading);
  $('sourceDetails').innerHTML=InsightFeed.keys.map(key=>{
    const p=sources[key],via={cache:'瀏覽器快取',live:'即時補查',feed:'蒐集檔'}[p.via];
    const label={ok:'蒐集成功',partial:'部分蒐集成功',failed:'本批蒐集失敗'}[statuses[key]];
    const info=[label,p.error?'即時查詢失敗':p.partial&&statuses[key]!=='partial'?'部分查詢成功':''].filter(Boolean);
    const items=p.items.filter(within14);
    return '<div class="source-row"><strong>'+html(InsightSources.sourceNames[key])+'</strong><span>'+int(items.length)+' 筆'+
      (generatedAt?'，新增 '+int(items.filter(batchItem).length)+' 筆':'')+'</span><span>'+info.join('，')+'</span><span>'+
      (p.ts?via+' '+taipeiTime.format(p.ts):'尚未取得')+'</span></div>';
  }).join('')+'<p>'+(clock?'上次蒐集 '+clock+'。':'尚未讀到蒐集檔。')+'台灣時間每 6 小時蒐集，下一次預定 '+taipeiTime.format(nextRun(now()))+'。即時更新會重新讀取蒐集檔並補查 GitHub 與 Hacker News，僅更新本機。</p>';
}
function metricText(x){
  if(x.source==='gh')return (x.countMissing?'星數未提供':'★ '+int(x.metric))+(x.lang?'　'+x.lang:'');
  if(x.source==='hn')return int(x.metric)+' 票 · '+(x.countMissing?'留言數未提供':int(x.comments)+' 則留言');
  return {manual:'自行收錄',research:'預印本',official:'官方來源',tw:'媒體報導'}[x.source]||'';
}
function external(url,label,cls='domain'){
  return validUrl(url)?'<a class="'+cls+'" href="'+cleanUrl(url)+'" target="_blank" rel="noopener noreferrer">'+html(label)+' ↗</a>':'';
}
function articleLink(x,label,cls=''){
  const props='class="'+cls+'" data-open="'+html(x.id)+'"';
  return x.source==='manual'?'<button '+props+'>'+html(label)+'</button>':
    '<a '+props+' href="'+html(articleHash(x))+'">'+html(label)+'</a>';
}
const openTranslations=new Set();
document.addEventListener('toggle',event=>{
  if(!event.target.matches?.('.card-translation'))return;
  const key=event.target.closest('.news-card')?.dataset.id;
  if(key&&event.target.isConnected){
    if(event.target.open)openTranslations.add(key);else openTranslations.delete(key);
  }
},true);
const sourceIcons={
  gh:'<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M8 18l-6-6 6-6m8 12 6-6-6-6m-2-3-4 18"/></svg>',
  hn:'<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16q2 0 2 2v10q0 2-2 2H9l-6 4V6q0-2 1-2ZM8 9h9m-9 4h5"/></svg>',
  research:'<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2h6M10 2v7L3 20q0 2 2 2h14q2 0 2-2L14 9V2M7 15h10"/></svg>',
  official:'<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h5l13-6v16l-13-5H3zM6 14l2 7h4l-2-6"/></svg>',
  tw:'<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h15v16H5q-2 0-2-2ZM18 20q3 0 3-3V8M7 8h7m-7 4h7m-7 4h4"/></svg>',
  manual:'<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4"/></svg>'
};
function sourceLabel(x){
  return `<span class="source-label src-${html(x.source)}">${sourceIcons[x.source]||''}${html(x.sourceName)}</span>`;
}
function card(x,options={}){
  const saved=state.saved.has(x.id),label=saved?'取消收藏':'加入收藏';
  const hn=x.source==='hn',gh=x.source==='gh',body=discover.description(x);
  const time=discover.eventTime(x),type=itemLabel(x);
  const others=hn?relatedThreads(x).length:0;
  const tags=tagsOf(x).slice(0,2);
  const {brief,original,translation}=discover.eventSummary(x);
  const entry=storyGuide(x);
  const lead=entry?.lesson?entry.rows[0][1]:entry?.linked?entry.rows[0][1]:brief||entry?.rows[0]?.[1]||'';
  const leadLabel=entry?.lesson?InsightVideoStory.kinds[entry.lesson.kind]:entry?.linked?(entry.articleAutomatic?'外站自動摘要':'外站重點'):
    entry?.external?'標題導讀':entry?.automatic&&!brief?'自動翻譯':'導讀';
  const translatedTitle=entry&&displayTitle(x)!==x.title;
  const projectHit=x.release&&options.match==='中文譯文';
  const translated=projectHit?discoveryBrief(x):brief&&options.match!=='中文譯文'?'':translation;
  const snippet=options.match==='原文簡介'?body:original;
  const expanded=options.match==='中文譯文'||options.match==='版本說明'||openTranslations.has(x.id);
  const growth=discover.gain(x),since=x.starGainSince||x.commentGainSince;
  const action=entry?.lesson?'看重點':entry?.linked?'讀文章重點':hn&&!body?x.comments?'看討論':'閱讀與筆記':x.release?'看版本':'看重點';
  const origin=hn&&!body&&!x.comments&&!entry?.linked?'讀原文':validUrl(x.url)?new URL(x.url).hostname.replace(/^www\./,''):'';
  return `<article class="news-card" data-id="${html(x.id)}">
    <div class="card-top">${sourceLabel(x)}
    <span class="event-time">${gh?html(type)+' · ':''}<span>${Number.isFinite(time)?taipeiTime.format(time):'—'}</span></span>
    <button class="star-btn ${saved?'on':''}" data-save="${html(x.id)}" aria-label="${label} ${html(displayTitle(x))}" aria-pressed="${saved}" title="${label}">
    <svg viewBox="0 0 24 24" width="20" height="20" fill="${saved?'currentColor':'none'}" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V5q0-2 2-2h10q2 0 2 2v16l-7-4.4z"/></svg></button></div>
    <h3 dir="auto">${articleLink(x,displayTitle(x))}</h3>
    ${options.archived?'<small>已封存</small>':''}
    ${options.libraryNote?'<p class="note-preview">筆記 · '+html(options.libraryNote)+'</p>':''}
    ${x.release?external(x.release.url,x.release.tag+' 版本說明'):''}
    ${lead&&lead!==displayTitle(x)?'<p class="translated"><small>'+leadLabel+'</small> '+html(lead)+'</p>':''}
    ${entry&&(translatedTitle||snippet)?`<details class="card-translation" ${openTranslations.has(x.id)?'open':''}>
      <summary>查看原文</summary>${translatedTitle?'<p dir="auto"><strong>'+html(x.title)+'</strong></p>':''}
      ${entry.linked&&entry.rows[0]?.[2]?'<p dir="auto">…'+html(entry.rows[0][2])+'…</p>':snippet?'<p dir="auto">'+html(snippet)+'</p>':''}</details>`:''}
    ${!entry&&snippet&&(!brief||options.match==='版本說明'||options.match==='原文簡介')?'<p dir="auto">'+html(snippet)+'</p>':''}
    ${!entry&&translated?'<details class="card-translation" '+(expanded?'open':'')+'><summary>'+(projectHit?'專案簡介機翻':'繁中機翻')+'</summary><p>'+html(translated)+'</p></details>':''}
    ${hn||(!gh&&!x.release)?external(x.url,origin,hn&&!body&&!x.comments&&!entry?.linked?'direct-read':'domain'):''}
    ${others?articleLink(x,'同一篇文章有 '+(1+others)+' 個討論串','thread-count'):''}
    ${Number.isSafeInteger(growth)&&growth>0?'<small class="delta" title="'+taipeiTime.format(since)+' 至 '+taipeiTime.format(x.observedAt)+'">近期 +'+int(growth)+(gh?' 星':' 則留言')+'</small>':''}
    ${typeof options.match==='string'?'<small class="match">符合'+html(options.match)+'</small>':''}
    <div class="card-foot"><div class="tag-set">${tags.map(t=>'<span class="tag">'+html(t)+'</span>').join('')}</div>
    <small>${html(metricText(x))}</small>${articleLink(x,action,'read-link')}</div>
  </article>`;
}
let renderedDigest;
function renderDigest(items,filtered){
  const digest=$('digest');
  const picks=filtered?[]:discover.picks(items,state.interests,3,now(),discover.day,GLOSSARY);
  digest.hidden=!picks.length;
  if(!picks.length)return;
  const list=digest.querySelector('.digest-list'),pages=digest.querySelector('.digest-pages');
  const stories=picks.map((x,n)=>{
    const {brief,original}=discover.eventSummary(x);
    const entry=storyGuide(x);
    const summary=entry?.linked?entry.rows[0][1]:brief||entry?.rows[0]?.[1]||(entry?'':original)||discover.why(x);
    const title=(x.source==='gh'?x.title.split('/').pop():displayTitle(x))+(x.release?' '+x.release.tag:'');
    const context=x.source==='gh'?x.title.split('/')[0]:itemLabel(x);
    const meta=x.source==='hn'||x.source==='gh'?metricText(x):taipeiTime.format(discover.eventTime(x));
    return `<article>
      <a href="${html(articleHash(x))}" data-open="${html(x.id)}" aria-label="${html(displayTitle(x)+(x.release?' '+x.release.tag:''))}">
        <div class="cover-copy">
          <div class="byline">${sourceLabel(x)}<span class="context">${html(context)}</span></div>
          <h2 dir="auto">${html(title)}</h2>
          <p class="digest-translation">${html(summary)}</p>
          <span class="cover-link">${x.release?'閱讀版本重點':'閱讀重點'} <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16m-7-7 7 7-7 7"/></svg></span>
          <small>${html(meta)}</small>
        </div>
      </a>
    </article>`;
  }).join('');
  // Keep the current swipe position and keyboard focus on saves or note updates.
  if(renderedDigest===stories)return;
  renderedDigest=stories;
  list.innerHTML=stories;
  list.scrollLeft=0;
  pages.innerHTML=picks.length===1?'':picks.map((x,n)=>
    `<button type="button" aria-label="第 ${n+1} 則精選" aria-pressed="${n===0}"></button>`).join('');
  function offset(n){return list.children[n].offsetLeft-list.firstElementChild.offsetLeft}
  pages.onclick=e=>{
    const n=[...pages.children].indexOf(e.target);
    if(n>=0)list.scrollTo({left:offset(n)});
  };
  list.onscroll=()=>{
    const active=picks.length>1?Math.round(list.scrollLeft/(offset(1)||1)):0;
    [...pages.children].forEach((btn,n)=>btn.setAttribute('aria-pressed',String(n===active)));
  };
}

function renderStats(){
  const items=currentItems(),stats=[['本期收錄',items.length,'近 14 天樣本'],['GitHub',items.filter(x=>x.source==='gh').length,'開源專案'],['Hacker News',items.filter(x=>x.source==='hn').length,'討論串'],['公告、新聞與論文',items.filter(x=>['official','research','tw'].includes(x.source)).length,'排程蒐集']];
  $('stats').innerHTML=stats.map(([label,n,h])=>'<div class="metric"><div class="metric-label">'+label+'</div><strong>'+int(n)+'</strong><small>'+h+'</small></div>').join('');
  const day=ms=>new Date(ms+28800000).toISOString().slice(0,10),days=new Map();
  for(const x of items){const d=day(discover.eventTime(x));days.set(d,1+(days.get(d)||0))}
  const counts=Array.from({length:14},(_,i)=>{const date=day(now()-(13-i)*discover.day);return {date,count:days.get(date)||0}});
  const max=Math.max(1,...counts.map(x=>x.count));
  $('dailyChart').innerHTML=counts.map(({date,count},i)=>`<div class="chart-col" role="img" aria-label="${date}，${count} 筆" title="${date}　${count} 筆"><div class="chart-bar" style="height:${count?Math.max(2,Math.round(count/max*100)):0}%"></div>${i%4===0?'<small>'+date.slice(5)+'</small>':''}</div>`).join('');
  $('topicBars').innerHTML=TOPICS.map(t=>[t,items.filter(x=>tagsOf(x).includes(t)).length]).filter(x=>x[1]).sort((a,b)=>b[1]-a[1]).map(([t,n])=>`<div class="meter"><div class="meter-line"><span>${html(t)}</span><span>${n} 筆</span></div><div class="meter-track"><div style="width:${n/items.length*100}%"></div></div></div>`).join('')||'尚未取得資料';
  $('featured').innerHTML=candidates().map(x=>card(x)).join('')||'尚未取得資料';
}

const filterIDs={source:'sourceSelect',topic:'categorySelect',sort:'sortSelect',event:'eventSelect'};
let slideItems=[],slidesFiltered=false;
function renderExplore(){
  const anchor=$('page-explore').querySelector('.toolbar');
  const top=anchor.getBoundingClientRect().top;
  const wasHidden=$('digest').hidden;
  const all=currentItems(),time=now(),match=discover.searchFor(state.search,GLOSSARY);
  updateThreads(all);
  const followed=discover.followFilter(state.interests,GLOSSARY);
  const results=all.filter(x=>(state.source==='all'||x.source===state.source)&&
    (state.topic==='all'||(state.topic==='followed'?followed(x):tagsOf(x).includes(state.topic)))&&
    (state.event==='all'||discover.eventType(x,time)===state.event)&&
    (state.sort!=='growth'||discover.gain(x)>0)&&match(x));
  const periods={all:results,day:results.filter(x=>discover.eventTime(x,time)>=time-discover.day),batch:results.filter(batchItem)};
  const filtering=!!state.search.trim()||state.topic!=='all'||state.source!=='all'||state.event!=='all'||state.sort!=='newest'||state.period!=='all';
  $('followLabel').textContent='追蹤主題'+(state.interests.length?' ('+state.interests.length+')':'');
  $('clearFilters').hidden=!filtering;
  renderDigest(all,filtering);
  const count=Object.values(filterIDs).filter(id=>$(id).selectedIndex>0).length;
  $('filterCount').textContent=count||'';
  $('batchBtn').disabled=!state.collection.generatedAt;
  $('batchBtn').title='本批首次收錄的項目，首次蒐集時包括全部項目';
  for(const button of document.querySelectorAll('[data-period]')){
    const key=button.dataset.period;
    button.setAttribute('aria-pressed',String(state.period===key));
    $(key+'Count').textContent=button.disabled?'—':int(discover.distinct(periods[key]).length);
  }
  const rows=periods[state.period],separate=state.sort!=='newest'&&state.source==='all';
  const groups=separate?[...InsightFeed.keys,'manual']:[null];
  slideItems=[];
  slidesFiltered=filtering;
  let content='',more=false,total=0;
  for(const key of groups){
    const list=discover.distinct(discover.ranked(key?rows.filter(x=>x.source===key):rows,state.sort,time));
    if(!list.length)continue;
    slideItems.push(...list.filter(x=>x.source!=='manual'));
    const limit=separate?state.shown/2:state.shown;
    if(key){
      const by=key==='gh'?state.sort==='growth'?'新增星數':'累積星數':key==='hn'?state.sort==='growth'?'新增留言':'票數':'最新優先';
      content+='<div class="source-title">'+(InsightSources.sourceNames[key]||'自行收錄')+' · '+by+'（'+int(list.length)+'）</div>';
    }
    content+=list.slice(0,limit).map(x=>card(x,{match:match(x)})).join('');
    more=more||list.length>limit;
    total+=list.length;
  }
  const load=state.loading&&!apiItems().length,needsTopics=state.topic==='followed'&&!state.interests.length;
  const late=state.period==='day'&&(!state.collection.generatedAt||time-state.collection.generatedAt>InsightUpdates.staleAfter);
  const message=load?'正在讀取資料…':needsTopics?'選擇想追蹤的主題':late?'蒐集尚未更新，近 24 小時可能缺少資料':
    !all.length?'目前沒有可用資料':state.sort==='growth'?'尚未觀測到星數或留言增加。成長比較需要至少兩次觀測。':state.period==='batch'?'本批沒有符合條件的新項目':'沒有符合條件的項目';
  const aliases=discover.synonyms(state.search,GLOSSARY).slice(1);
  $('exploreGrid').innerHTML=content||`<div class="empty"><b>${message}</b>
    ${aliases.length?'<p>已一併搜尋 '+html(aliases.join('、'))+'</p>':''}
    ${needsTopics?'<button class="btn" data-interests>設定主題</button>':''}
    ${!load&&(!all.length||late)?'<button class="btn" data-reload>重新查詢</button>':''}
    ${filtering?'<button class="link-btn" data-reset-search>查看近 14 天全部項目</button>':''}</div>`;
  $('slideFromResults').disabled=!slideItems.length;
  $('moreBtn').hidden=!more;
  $('searchCount').textContent='共 '+int(total)+' 篇'+(rows.length>total?'（合併 '+(rows.length-total)+' 則重複連結）':'');
  $('sampleNotice').textContent=state.sort==='growth'?'只列近 24 小時內有成長的項目，依來源排名':state.period==='batch'?'首次收錄，不代表首次發布':
    state.search&&aliases.length?'含 '+aliases.slice(0,3).join('、'):state.sort==='popular'?'各來源分開排名，公告與論文依日期排序':'依事件時間排序';
  if(state.view==='explore'&&wasHidden!==$('digest').hidden&&document.activeElement.closest('.toolbar,.periods,#refinements')){
    const delta=anchor.getBoundingClientRect().top-top;
    window.scrollBy({top:delta,behavior:'instant'});
  }
}
function clearFilters(){
  state.search=$('searchInput').value='';
  for(const [key,id] of Object.entries(filterIDs))state[key]=$(id).value=$(id).options[0].value;
  state.period='all';state.shown=12;
  renderExplore();
}
function setupExplore(){
  for(const topic of TOPICS){
    $('categorySelect').add(new Option(topic));
    $('manualTopic').add(new Option(topic));
  }
  const toggle=$('filterToggle');
  toggle.onclick=()=>toggle.setAttribute('aria-expanded',String(toggle.getAttribute('aria-expanded')!=='true'));
  $('searchInput').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)e.target.blur()};
  state.event='all';
  $('status').onclick=()=>{
    $('sourceDetails').hidden=!$('sourceDetails').hidden;
    $('status').setAttribute('aria-expanded',String(!$('sourceDetails').hidden));
  };
  $('refreshBtn').onclick=()=>refresh(true);
  $('homeBrand').onclick=e=>{
    if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
    e.preventDefault();clearFilters();switchView('explore');
  };
  $('moreBtn').onclick=()=>{
    const ids=new Set([...$('exploreGrid').querySelectorAll('.news-card')].map(x=>x.dataset.id));
    state.shown+=12;renderExplore();
    const first=[...$('exploreGrid').querySelectorAll('.news-card')].find(x=>!ids.has(x.dataset.id));
    // In grouped results new articles can appear far above the button.
    if(first){
      first.querySelector('[data-open]')?.focus({preventScroll:true});
      first.scrollIntoView({block:'start',behavior:'instant'});
    }
  };
  $('clearFilters').onclick=clearFilters;
  const follow=()=>{
    $('interestList').innerHTML=TOPICS.map(t=>'<label><input type="checkbox" name="topic" value="'+html(t)+'" '+(state.interests.includes(t)?'checked':'')+'> '+html(t)+'</label>').join('');
    $('watchWords').value=state.interests.filter(t=>t.startsWith('@')).map(t=>t.slice(1)).join('、');
    $('interestsDialog').showModal();
  };
  $('followBtn').onclick=follow;
  $('interestsForm').onsubmit=async e=>{
    e.preventDefault();
    const picks=new FormData(e.target).getAll('topic');
    const words=$('watchWords').value.split(/[,，、\n]/).map(t=>t.trim()).filter(Boolean);
    const distinct=new Map(words.map(word=>[word.normalize('NFKC').toLowerCase(),word]));
    picks.push(...[...distinct.values()].map(word=>'@'+word));
    if(await persist(p=>{p.interests=picks})){
      $('interestsDialog').close();
      if(!picks.length&&state.topic==='followed')state.topic=$('categorySelect').value='all';
      renderExplore();notify('已更新追蹤主題。');
    }
  };
  $('exploreGrid').onclick=e=>{
    if(e.target.closest('[data-reset-search]'))clearFilters();
    if(e.target.closest('[data-interests]'))follow();
    if(e.target.closest('[data-reload]'))refresh(true);
  };
  document.querySelectorAll('[data-period]').forEach(btn=>btn.onclick=()=>{
    state.period=btn.dataset.period;
    state.shown=12;renderExplore();
    if(state.period==='day'&&now()-(state.collection.generatedAt||0)>InsightUpdates.staleAfter)refresh();
  });
  $('searchInput').oninput=e=>{state.search=e.target.value;state.shown=12;renderExplore()};
  for(const [key,id] of Object.entries(filterIDs)){
    $(id).onchange=e=>{state[key]=e.target.value;state.shown=12;renderExplore()};
  }
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&now()-(state.collection.generatedAt||0)>InsightUpdates.staleAfter)refresh();
  });
}
