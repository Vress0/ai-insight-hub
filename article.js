'use strict';
// Reader templates. Source text is escaped here or by the release renderer.
const readingIcons = {
  arrow: 'M6 18 18 6M7 6h11v11',
  bookmark: 'M5 21V5q0-2 2-2h10q2 0 2 2v16l-7-4.4z',
  link: 'M10 13a5 5 0 0 0 7.4.5l3-3a5 5 0 0 0-7-7l-1.8 1.8M14 11a5 5 0 0 0-7.4-.5l-3 3a5 5 0 0 0 7 7l1.8-1.8',
  pen: 'M5 16 17.2 3.8a2.2 2.2 0 0 1 3 3L8 19l-5 2zM14.5 6.5l3 3',
  star: 'm12 3 2.9 5.9 6.6 1-4.8 4.6 1.1 6.5-5.8-3.1L6.2 21l1.1-6.5-4.8-4.6 6.6-1z',
  day: 'M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3M7 3v4m10-4v4M3 10h18',
  update: 'M10 3Q10 12 2 13q8 1 8 9 1-8 9-9-8-1-9-10ZM19 2v6m-3-3h6',
  book: 'M12 6C9 4 6 4 2 4v15q6 0 10 2 4-2 10-2V4q-6 0-10 2v15',
  notes: 'M19 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7q0-2 2-2h6M8 16l1-4L18 3q1-1 2 0l1 1q1 1 0 2l-9 9z',
  copy: 'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2M4 16q-1 0-1-2V5q0-2 2-2h9q2 0 2 1',
  check: 'm5 12 4.5 4.5L19 7',
  plus: 'M5 12h14M12 5v14',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.2M3 12h.2M3 18h.2',
  file: 'M6 3h8l5 5v11q0 2-2 2H6q-2 0-2-2V5q0-2 2-2M14 3v6h5M8 12h7m-7 4h7',
  language: 'M2 5h12M8 2v3M4 9q2 5 7 8M12 5Q10 14 3 17M12 21l5-12 5 12m-8-4h6',
  chat: 'M5 4h14q2 0 2 2v10q0 2-2 2H9l-6 3V6q0-2 2-2ZM8 9h8m-8 4h5',
  glossary: 'M6 2h14v20H6q-3 0-3-3V5q0-3 3-3M3 19q0-3 3-3h14M8 7h7m-7 4h4',
  code: 'M8 7l-5 5 5 5m8-10 5 5-5 5m-2-14-4 18',
  info: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 11v5M12 8v.2',
};
function readingIcon(name,size=18){
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${readingIcons[name]}"/></svg>`;
}
function readerLink(url,label,style='',icon=''){
  if(!validUrl(url))return '';
  return `<a class="btn ${style}" href="${cleanUrl(url)}" target="_blank" rel="noopener noreferrer">
    ${icon?readingIcon(icon):''}${html(label)}${readingIcon('arrow',16)}</a>`;
}

function readingTools(x){
  const id=html(x.id),saved=state.saved.has(x.id);
  return `<div class="article-tools">
    ${x.source==='manual'?'<button data-edit="'+id+'">'+readingIcon('pen')+'編輯文章</button>':
       '<button id="copyReaderLink" aria-label="複製文章連結" title="複製文章連結">'+readingIcon('link')+'<span>複製連結</span></button>'}
    <button data-save="${id}" aria-pressed="${saved}">${readingIcon('bookmark')}<span>${saved?'已收藏':'收藏'}</span></button>
    <button class="note-jump" data-write-note>${readingIcon('notes')}寫筆記</button>
  </div>`;
}

function readerCover(x,release){
  const gh=x.source==='gh',hn=x.source==='hn',manual=x.source==='manual';
  const parts=gh&&/^[\w.-]+\/[\w.-]+$/.test(x.title)?x.title.split('/'):[];
  const onHN=hn&&x.url===x.discussion;
  const author=parts[0]||((hn&&!onHN||manual)&&validUrl(x.url)?new URL(x.url).hostname.replace(/^www\./,''):'');
  const origin=gh?'開啟專案':onHN?'閱讀 HN 貼文':x.source==='research'?'閱讀論文':'閱讀原文';
  const subtitle=!x.zhBrief&&x.zhTitle!==x.title?cleanSnippet(x.zhTitle):'';
  const machine=!x.zhBrief&&cleanSnippet(discoveryBrief(x));
  const guide=machine&&!InsightReader.overlaps(machine,x.title)&&machine!==readingDescription(x)&&machine!==subtitle?machine:'';
  const date=release?.date||x.date;
  return `<header class="article-cover" data-source="${html(x.source)}">
    <div class="article-identity">${sourceLabel(x)}
      ${author?'<span class="article-author">'+html(author)+'</span>':''}
      ${x.category?'<span class="article-topic">'+html(x.category)+'</span>':''}
    </div>
    <div class="headline${parts[1]?.length>22?' long-name':''}">
      <h1 class="title" tabindex="-1" dir="auto">${parts.length?'<span class="sr-only">'+html(parts[0])+'/</span>'+html(parts[1]):html(x.title)}</h1>
      ${release?'<span class="release-tag">'+html(release.tag)+'</span>':''}
    </div>
    ${x.zhBrief?'<p class="article-lead">'+html(x.zhBrief)+'</p>':''}
    ${subtitle?'<p class="article-lead">'+html(subtitle)+'</p>':''}
    <p id="readerBrief" class="article-lead" ${guide?'':'hidden'}>${html(guide)}</p>
    ${subtitle||guide?'<small>自動翻譯或轉換，請對照原文</small>':''}
    <div class="article-facts">
      <span>${readingIcon('day',16)}${html(itemLabel(x))} · ${dateFmt(date)}</span>
      ${gh&&!x.countMissing?'<span aria-label="蒐集時 '+int(x.metric)+' 顆星">'+readingIcon('star',17)+int(x.metric)+'</span>':''}
      ${gh&&x.lang?'<span><i class="language-dot"></i>'+html(x.lang)+'</span>':''}
      ${hn?'<span>'+readingIcon('chat',16)+html(metricText(x))+'</span>':''}
    </div>
    <div class="reader-links">
      ${release?readerLink(release.url,'版本說明','primary'):''}
      ${readerLink(x.url,origin,release?'':'primary')}
      ${hn&&!onHN?readerLink(x.discussion,'看 HN 討論'):''}
    </div>
  </header>`;
}

function releasePanel(release){
  if(!release)return '';
  const guide=release.zhBrief||release.zhSummary;
  const version=release.title&&release.title!==release.tag?release.title:release.tag;
  return `<section class="release-panel">
    <div class="block-title">${readingIcon('update',23)}<h2>這次更新</h2>
      <span class="source-caption">${html(version)}</span></div>
    ${guide?`<p>${release.zhBrief?'':'<small>自動翻譯</small> '}${html(guide)}</p>`:''}
    ${release.desc?`<details class="source-drawer" ${guide?'':'open'}>
      <summary>版本說明原文</summary>
      <div class="release-body" dir="auto">${InsightRelease.render(release.desc)}</div>
      ${readerLink(release.url,'完整版本說明','text-link')}
    </details>`:''}
  </section>`;
}

function readerAside(x){
  const id=html(x.id),gh=x.source==='gh',hn=x.source==='hn';
  const gain=discover.gain(x),since=gh?x.starGainSince:x.commentGainSince;
  const facts=[
    gh&&x.created&&['建立日期',dateFmt(x.created)],
    gh&&['最近推送',dateFmt(x.date)],
    (gh||hn)&&Number.isSafeInteger(gain)&&gain>0&&Number.isSafeInteger(since)&&
      ['自 '+taipeiTime.format(since)+' 起','+'+int(gain)+(gh?' 星':' 則留言')],
    Number.isSafeInteger(x.firstSeenAt)&&x.firstSeenAt>0&&x.firstSeenAt<=now()+300000&&['首次收錄',taipeiTime.format(x.firstSeenAt)]
  ].filter(Boolean);
  const translate=x.source==='manual'?'':'https://translate.google.com/?'+new URLSearchParams({sl:'auto',tl:'zh-TW',text:x.title,op:'translate'});
  return `<aside class="reading-aside" aria-label="筆記與閱讀工具">
    <section class="notepad">
      <div class="block-title">${readingIcon('notes',22)}<h2><label for="readerNote">我的筆記</label></h2></div>
      <p id="readerStudy" hidden></p>
      <div class="paper">
        <textarea id="readerNote" maxlength="5000" aria-describedby="noteHint" placeholder="寫下想法、疑問或下一步…"></textarea>
        <div class="note-bar"><span id="noteCount"></span><button class="btn primary" data-save-note="${id}">${readingIcon('check',16)}儲存筆記</button></div>
      </div>
      <p id="noteHint">儲存於此瀏覽器，可在「我的收藏」找回。</p>
    </section>
    <div class="reading-tools">
      <button class="btn" data-report-add="${id}">${readingIcon('plus')}<span>加入雙週精選</span></button>
      <button class="btn" id="readerCopy" data-copy-summary="${id}" hidden>${readingIcon('copy')}複製摘要提示詞與摘錄</button>
      ${readerLink(translate,'翻譯標題','text-link','language')}
    </div>
    ${facts.length?`<dl class="source-meta">${facts.map(([k,v])=>'<div><dt>'+html(k)+'</dt><dd>'+html(v)+'</dd></div>').join('')}</dl>`:''}
  </aside>`;
}
