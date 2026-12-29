'use strict';
const pages=['overview','explore','library','report','manage','about'];
const initialTitle=document.title;
let routing=false;
function articleHash(x){
  const id=encodeURIComponent(x.id);
  if(x.source==='manual')return '#reader';
  const params=new URLSearchParams();
  if(x.source==='gh')params.set('repo',x.title);
  if(Object.hasOwn(InsightSources.publishers,x.source))params.set('url',x.url);
  return '#reader/'+id+(params.size?'?'+params:'');
}
function rememberPosition(){
  const options=Object.fromEntries(Object.keys(filterIDs).map(key=>[key,state[key]]));
  const focus=document.activeElement?.closest('[data-open]')?.dataset.open;
  history.replaceState({...history.state,view:state.view,scroll:scrollY,focus,
    options:{...options,period:state.period,shown:state.shown,search:state.search}},'');
}
function switchView(view){
  if(!pages.includes(view)&&view!=='reader')return;
  const x=view==='reader'?lookup(state.itemId):null;
  const hash=x?articleHash(x):'#'+view;
  if(!routing&&location.hash!==hash){
    rememberPosition();
    history.pushState({view,from:state.view,item:x?.id},'',hash);
  }
  state.view=view;
  for(const section of document.querySelectorAll('.page'))section.classList.toggle('active',section.id==='page-'+view);
  for(const nav of document.querySelectorAll('[data-nav]')){
    const selected=nav.dataset.nav===view;
    nav.classList.toggle('active',selected);
    if(selected)nav.setAttribute('aria-current','page');else nav.removeAttribute('aria-current');
  }
  $('moreMenu').open=false;
  document.title=x?x.title+'｜AI Insight Hub':initialTitle;
  if(view==='report')renderReport();
  if(view==='library')renderLibrary();
  if(view==='manage')renderManage();
  if(view==='overview')renderStats();
  if(view==='explore')renderExplore();
  const heading=document.querySelector('.page.active .title, .page.active h1');
  if(heading&&!routing){heading.tabIndex=-1;heading.focus({preventScroll:true})}
  if(!routing)window.scrollTo({top:0,behavior:'instant'});
}
function expiredArticle(id,params){
  let href='';
  const repo=params.get('repo')||'',source=id.split('-')[0];
  if(/^gh-\d+$/.test(id)&&/^[\w-]+\/[\w.-]+$/.test(repo))href='https://github.com/'+repo;
  if(/^hn-\d+$/.test(id))href='https://news.ycombinator.com/item?id='+id.slice(3);
  if(Object.hasOwn(InsightSources.publishers,source)){
    try{
      const url=new URL(params.get('url'));
      if(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&Object.hasOwn(InsightSources.publishers[source],url.hostname))href=url.href;
    }catch{}
  }
  state.itemId=null;
  $('readerContent').innerHTML='<div class="empty"><h2 class="title">這篇文章已離開近期清單</h2><p>可能已超過保存期限，或來源暫時無法讀取。</p>'+
    (href?external(href,'前往原始來源','btn'):'')+'<button class="btn" data-nav="explore">探索最新資訊</button></div>';
  switchView('reader');
}
function restoreRoute(){
  const [path,query]=location.hash.slice(1).split('?');
  const [page,rawID]=path.split('/');
  const entry=history.state||{};
  routing=true;
  try{
    if(page==='reader'&&(rawID||entry.item)){
      const id=rawID||entry.item;
      state.from=entry.from||'explore';
      if(lookup(id))readerOpen(id);else expiredArticle(id,new URLSearchParams(query));
    }else{
      if(entry.options){
        Object.assign(state,entry.options);
        $('searchInput').value=state.search;
        for(const [key,id] of Object.entries(filterIDs))$(id).value=state[key];
        if(state.period==='batch'&&!state.collection.generatedAt)state.period='all';
      }
      switchView(pages.includes(page)?page:'explore');
    }
    const target=[...document.querySelectorAll('.page.active [data-open]')].find(el=>el.dataset.open===entry.focus);
    target?.focus({preventScroll:true});
    window.scrollTo({top:entry.scroll||0,behavior:'instant'});
  }finally{routing=false}
}
async function startNavigation(){
  history.scrollRestoration='manual';
  if(!location.hash)history.replaceState({view:'explore'},'','#explore');
  $('readerBack').onclick=()=>history.state?.from?history.back():switchView('explore');
  window.addEventListener('popstate',restoreRoute);
  const initial=location.hash;
  const pending=refresh();
  renderAll();
  if(!initial.startsWith('#reader'))restoreRoute();
  else{
    routing=true;
    $('readerContent').innerHTML='<p role="status">正在載入文章…</p>';
    switchView('reader');routing=false;
  }
  await pending;
  if(location.hash===initial&&(initial.startsWith('#reader')||history.state?.scroll))restoreRoute();
}
