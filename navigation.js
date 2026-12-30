'use strict';
const pages=['overview','explore','shorts','library','report','manage','about'];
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
function viewLibraryState(){
  return {search:$('librarySearch').value,filter:$('libraryFilter').value};
}
function rememberPosition(){
  const options=Object.fromEntries(Object.keys(filterIDs).map(key=>[key,state[key]]));
  const link=document.activeElement?.closest('[data-open]');
  const focus=link?.dataset.open;
  const origin=link?.closest('[id]')?.id;
  const control=link?.className;
  const digestItem=$('digest').querySelector('.digest-pages [aria-pressed=true]');
  const slide=digestItem?[...digestItem.parentNode.children].indexOf(digestItem):0;
  const filtersOpen=$('filterToggle').getAttribute('aria-expanded')==='true';
  const digestOpen=$('digest').querySelector('details')?.open;
  history.replaceState({...history.state,view:state.view,scroll:scrollY,focus,origin,control,digestOpen,slide,filtersOpen,
    library:viewLibraryState(),
    options:{...options,period:state.period,shown:state.shown,search:state.search}},'');
}
function switchView(view){
  if(!pages.includes(view)&&view!=='reader')return;
  const x=view==='reader'?lookup(state.itemId):null;
  if(!x&&typeof cancelReaderRequest==='function')cancelReaderRequest();
  const fromArticle=!routing&&view==='shorts'&&state.view==='reader'&&openArticle?.source!=='manual'&&openArticle?.id===state.itemId;
  const hash=x?articleHash(x):fromArticle?'#shorts/'+encodeURIComponent(state.itemId):'#'+view;
  if(!routing&&location.hash!==hash){
    rememberPosition();
    history.pushState({view,from:state.view,item:x?.id},'',hash);
  }
  if(state.view==='shorts'&&view!=='shorts')InsightShorts.close();
  if(state.view==='reader'&&view!=='reader')LessonUI.quiet();
  state.view=view;
  for(const section of document.querySelectorAll('.page'))section.classList.toggle('active',section.id==='page-'+view);
  for(const nav of document.querySelectorAll('[data-nav]')){
    const selected=nav.dataset.nav===view;
    nav.classList.toggle('active',selected);
    if(selected)nav.setAttribute('aria-current','page');else nav.removeAttribute('aria-current');
  }
  $('moreMenu').open=false;
  const headingLabel=document.querySelector('.page.active h1')?.textContent.trim();
  document.title=x?displayTitle(x)+'｜AI Insight Hub':view==='explore'||!headingLabel?initialTitle:headingLabel+'｜AI Insight Hub';
  if(view==='report')renderReport();
  if(view==='library')renderLibrary();
  if(view==='manage')renderManage();
  if(view==='overview')renderStats();
  if(view==='explore')renderExplore();
  if(view==='shorts'){
    renderExplore();
    InsightShorts.open(location.hash.split('/')[1]);
    document.title='插畫滑讀｜AI Insight Hub';
  }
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
  $('readerContent').innerHTML='<div class="empty"><h1 class="title">這篇文章已離開近期清單</h1><p>可能已超過保存期限，或來源暫時無法讀取。</p>'+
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
        if(state.period==='batch'&&!state.loading&&!state.collection.generatedAt)state.period='all';
      }
      if(page==='library'&&entry.library){
        $('librarySearch').value=entry.library.search;
        $('libraryFilter').value=entry.library.filter;
      }
      switchView(pages.includes(page)?page:'explore');
    }
    const details=$('digest').querySelector('details');
    if(details&&entry.digestOpen!==undefined)details.open=entry.digestOpen;
    if(page==='explore'){
      if(entry.filtersOpen!==undefined)$('filterToggle').setAttribute('aria-expanded',String(entry.filtersOpen));
      const list=$('digest').querySelector('.digest-list');
      const slide=list.children[entry.slide];
      if(slide&&list.scrollWidth>list.clientWidth)list.scrollTo({left:slide.offsetLeft,behavior:'instant'});
    }
    const links=entry.focus?[...document.querySelectorAll('.page.active [data-open]')].filter(el=>el.dataset.open===entry.focus&&el.getClientRects().length):[];
    const target=links.find(el=>el.className===entry.control&&el.closest('[id]')?.id===entry.origin)||links[0];
    if(target)target.focus({preventScroll:true});
    else if(page==='reader')document.querySelector('#readerContent .title')?.focus({preventScroll:true});
    window.scrollTo({top:entry.scroll||0,behavior:'instant'});
  }finally{routing=false}
}
async function startNavigation(){
  history.scrollRestoration='manual';
  if(!location.hash)history.replaceState({view:'explore'},'','#explore');
  $('readerBack').onclick=()=>history.state?.from?history.back():switchView('explore');
  window.addEventListener('popstate',restoreRoute);
  // On reload, pagehide can fire after the browser has copied the old history entry.
  const updateListEntry=()=>{
    if(!routing&&['explore','library'].includes(state.view)){
      try{rememberPosition()}catch(error){
        // Some browsers rate-limit history updates during rapid typing.
        if(error.name!=='SecurityError')throw error;
      }
    }
  };
  $('librarySearch').addEventListener('input',updateListEntry);
  $('libraryFilter').addEventListener('change',updateListEntry);
  $('homeBrand').addEventListener('click',updateListEntry);
  $('searchInput').addEventListener('input',updateListEntry);
  $('page-explore').addEventListener('change',updateListEntry);
  $('page-explore').addEventListener('click',event=>{
    if(event.target.closest('[data-period],#clearFilters,#moreBtn,[data-reset-search],#filterToggle'))updateListEntry();
  });
  const menu=$('moreMenu');
  document.addEventListener('click',event=>{
    if(!menu.contains(event.target)||event.target.closest('button'))menu.open=false;
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&menu.open){
      menu.open=false;
      menu.querySelector('summary').focus();
    }
  });
  document.addEventListener('focusin',event=>{
    if(!menu.contains(event.target))menu.open=false;
  });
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
  if(location.hash===initial&&(initial.startsWith('#reader')||history.state?.scroll||history.state?.options?.period==='batch'))restoreRoute();
}
