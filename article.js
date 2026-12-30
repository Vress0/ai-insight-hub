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
  const clip=videoStoryFor(x);
  const gh=x.source==='gh',hn=x.source==='hn',manual=x.source==='manual';
  const parts=gh&&/^[\w.-]+\/[\w.-]+$/.test(x.title)?x.title.split('/'):[];
  const onHN=hn&&x.url===x.discussion;
  const author=parts[0]||((hn&&!onHN||manual)&&validUrl(x.url)?new URL(x.url).hostname.replace(/^www\./,''):'');
  const origin=gh?'開啟專案':onHN?'閱讀 HN 貼文':x.source==='research'?'閱讀論文':'閱讀原文';
  const guideInfo=storyGuide(x);
  const subtitle=!guideInfo&&!x.zhBrief&&x.zhTitle!==x.title?cleanSnippet(x.zhTitle):'';
  const machine=!guideInfo&&!x.zhBrief&&cleanSnippet(discoveryBrief(x));
  const guide=machine&&!InsightReader.overlaps(machine,x.title)&&machine!==readingDescription(x)&&machine!==subtitle?machine:'';
  const date=release?.date||x.date;
  return `<header class="article-cover${guideInfo?.linked?' linked-cover':''}" data-source="${html(x.source)}">
    ${guideInfo?.linked?'<div class="dispatch-art" aria-hidden="true"><i></i><i></i></div>':''}
    <div class="article-identity">${sourceLabel(x)}
      ${author?'<span class="article-author">'+html(author)+'</span>':''}
      ${x.category?'<span class="article-topic">'+html(x.category)+'</span>':''}
    </div>
    <div class="headline${parts[1]?.length>22?' long-name':''}">
      <h1 class="title" tabindex="-1" dir="auto">${parts.length?'<span class="sr-only">'+html(parts[0])+'/</span>'+html(parts[1]):html(displayTitle(x))}</h1>
      ${release?'<span class="release-tag">'+html(release.tag)+'</span>':''}
    </div>
    ${x.zhBrief&&!guideInfo?.lesson&&!guideInfo?.external&&x.zhBrief!==displayTitle(x)&&guideInfo?.rows.length!==1?'<p class="article-lead">'+html(x.zhBrief)+'</p>':''}
    ${guideInfo?.automatic&&guideInfo.title?'<small>標題為自動翻譯</small>':''}
    ${subtitle?'<p class="article-lead">'+html(subtitle)+'</p>':''}
    <p id="readerBrief" class="article-lead" ${guide?'':'hidden'}>${html(guide)}</p>
    ${subtitle||guide?'<small>自動翻譯或轉換，請對照原文</small>':''}
    <div class="article-facts">
      <span>${readingIcon('day',16)}${html(itemLabel(x))} · ${dateFmt(date)}</span>
      ${gh&&!x.countMissing?'<span aria-label="蒐集時 '+int(x.metric)+' 顆星">'+readingIcon('star',17)+int(x.metric)+'</span>':''}
      ${gh&&x.lang?'<span><i class="language-dot"></i>'+html(x.lang)+'</span>':''}
      ${hn?'<span>'+readingIcon('chat',16)+html(metricText(x))+'</span>':''}
    </div>
    <small id="clipNotice" ${clip?.headlineOnly?'':'hidden'}>這篇只能製作快訊，影片會交代來源和日期，沒有內文摘要。</small>
    <div class="reader-links">
      ${release?readerLink(release.url,'版本說明','primary'):''}
      ${readerLink(x.url,origin,release?'':'primary')}
      ${hn&&!onHN?readerLink(x.discussion,'看 HN 討論'):''}
      <button id="quickClip" class="btn" aria-haspopup="dialog" aria-controls="videoStudio" ${clip?'':'hidden'}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
          <path d="M11 5H5a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h13a3 3 0 0 0 3-3v-6"/><path fill="currentColor" stroke="none" d="M9 9v8l7-4zM18 0l1.6 4.4L24 6l-4.4 1.6L18 12l-1.6-4.4L12 6l4.4-1.6z"/>
        </svg>${InsightStudio.quickLabel()}
      </button>
      <button id="makeClip" class="btn" aria-label="影片設定與旁白試聽" aria-haspopup="dialog" aria-controls="videoStudio" ${clip?'':'hidden'}>
        影片設定
      </button>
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
  const trend=gh||hn?readingTrend(x):'';
  const facts=[
    gh&&x.created&&['建立日期',dateFmt(x.created)],
    gh&&['最近推送',dateFmt(x.date)],
    Number.isSafeInteger(x.firstSeenAt)&&x.firstSeenAt>0&&x.firstSeenAt<=now()+300000&&['首次收錄',taipeiTime.format(x.firstSeenAt)]
  ].filter(Boolean);
  const translate=x.source==='manual'||storyGuide(x)?.title?'':'https://translate.google.com/?'+new URLSearchParams({sl:'auto',tl:'zh-TW',text:x.title,op:'translate'});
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
    ${trend}
    ${facts.length?`<dl class="source-meta">${facts.map(([k,v])=>'<div><dt>'+html(k)+'</dt><dd>'+html(v)+'</dd></div>').join('')}</dl>`:''}
  </aside>`;
}

const mapIcons = {
  action:'M4 3 20 12 13 13 10 20Z M13 13l7 7',
  summary:'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
  resume:'M3 5v5h5M3 10a9 9 0 1 1 2 8M12 7v5l4 2',
  protect:'M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6',
  stack:'m12 3 10 5-10 5L2 8ZM2 12l10 5 10-5M2 16l10 5 10-5',
  connect:'M8 4a3 3 0 1 0 0 .1M22 12a3 3 0 1 0 0 .1M8 20a3 3 0 1 0 0 .1M8 6l8 4M8 18l8-4',
  speed:'M4 19a10 10 0 1 1 16 0ZM12 14l5-6M12 4v2m-7 4 2 1m12 0 1-1',
  search:'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM16 16l6 6',
};
function topicIcon(label,index){
  const name=[
    [/記錄工具操作|操作方式|點選/,'action'],[/摘要|文件|清單|報告/,'summary'],
    [/接續|歷史|還原|恢復|回放/,'resume'],[/安全|保護|限制|隱私|權限|驗證/,'protect'],
    [/效能|成本|速度|效率|加速/,'speed'],[/搜尋|查詢|檢索|探索/,'search'],
    [/部署|架構|環境|儲存/,'stack'],[/連線|整合|協作|分工/,'connect']
  ].find(([pattern])=>pattern.test(label))?.[1]||['stack','connect','summary'][index%3];
  return `<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" fill="none"><path d="${mapIcons[name]}"/></svg>`;
}

function sourceQuote(label,source,short=false){
  return `<details class="source-drawer quote">
    <summary><span class="show-quote">查看原文</span><span class="hide-quote">收合原文</span><span class="sr-only">，${html(label)}</span></summary>
    <blockquote dir="auto" ${short?'aria-label="原文短摘"':''}>${html(source)}</blockquote>
  </details>`;
}

function caseStudy(lesson){
  if(lesson?.kind!=='lesson')return '';
  return `<details class="reader-fold lesson-transcript">
    <summary>${readingIcon('book',18)}影片講解 · ${html(lesson.title)}</summary>
    <p class="hint">依來源整理並加入教學示例。試算與練習僅供說明。</p>
    <ol class="highlights">${lesson.rows.map(([label,text],i)=>`
      <li class="highlight"><h3><span>${i+1}</span>${html(label)}</h3><p>${html(text)}</p></li>`).join('')}</ol>
    </details>`;
}

function readingOutline({rows,automatic,linked,origin,articleAutomatic,lesson,supplement},source='gh'){
  const title=lesson?InsightVideoStory.kinds[lesson.kind]:linked?'外站文章重點':({gh:'README 重點',hn:'貼文重點',research:'論文重點',official:'公告重點'})[source];
  const map=rows.length>1&&rows.length<=4?`<nav class="topic-map" aria-label="跳到${title}">
    ${rows.map(([label],i)=>`<button data-topic="${i}" aria-controls="point-${i}">
      <span>${topicIcon(label,i)}</span>${html(label)}</button>`).join('')}
  </nav>`:'';
  const caption=lesson?'繁中講解':linked?(articleAutomatic?'自動摘要':'繁中導讀'):automatic?'繁中 · 自動翻譯':'繁中導讀';
  return `<div class="block-title">${readingIcon(linked?'book':source==='hn'?'chat':source==='official'?'update':'book',22)}<h2>${title}</h2>
    <span class="source-caption">${caption}</span></div>
    ${supplement?.length?`<details class="reader-fold">
      <summary>${readingIcon('file',18)}外站自動摘要 · 查看另行取得的原文重點</summary>
      ${supplement.map(([label,text,quote])=>'<h3>'+html(label)+'</h3><p>'+html(text)+'</p>'+sourceQuote(label,quote,true)).join('')}
    </details>`:''}
    ${lesson?.kind==='related'?`<p class="article-availability">${supplement?.length?'':'未能核對原文。'}以下依相關資料說明「${html(lesson.title)}」，並非原報導的摘要。</p>`:
      lesson?.kind==='context'?'<p class="article-availability">未能取得原文。以下為相關概念與示例。</p>':
      lesson?.kind==='abstract'?'<p class="hint">依公開摘要或作者說明整理，內容可能未涵蓋全文。</p>':''}
    ${lesson?[...new Set([lesson.url,lesson.extraUrl].filter(validUrl))].map((url,i)=>'<div class="article-origin">'+
      readerLink(url,(i?'補充資料 · ':'查閱來源 · ')+new URL(url).hostname.replace(/^www\./,''))+'</div>').join(''):
      linked?`<div class="article-origin"><a href="${cleanUrl(origin)}" target="_blank" rel="noopener noreferrer">${readingIcon('link',16)}<span>${html(new URL(origin).hostname.replace(/^www\./,''))}</span>${readingIcon('arrow',15)}</a>
    ${rows.length>1?'<button data-compare aria-expanded="false" aria-controls="linked-points">全部對照</button>':''}</div>`:''}
    ${map}
    <ol class="highlights points" ${linked?'id="linked-points"':''}>${rows.map(([label,zh,source],i)=>`
      <li class="highlight" id="point-${i}" tabindex="-1">
        <h3><span aria-hidden="true">0${i+1}</span>${html(label)}</h3>
        <p lang="zh-Hant">${html(zh)}</p>
        ${source?sourceQuote(label,source,linked||!!lesson):''}
      </li>`).join('')}</ol>`;
}


// Use the actual observation intervals. Missing samples are never zeroes.
function readingTrend(item){
  const points=item.trend;
  if(!Array.isArray(points)||points.length<2||item.countMissing||
    !points.every((p,i)=>Array.isArray(p)&&p.length===2&&p.every(Number.isSafeInteger)&&
      p[0]>0&&p[0]<=now()+300000&&p[1]>=0&&(!i||p[0]>points[i-1][0])))return '';
  const [start,first]=points[0],[end,last]=points.at(-1);
  const values=points.map(p=>p[1]),lo=Math.min(...values),hi=Math.max(...values);
  const path=points.map(([t,n])=>[6+248*(t-start)/(end-start),lo===hi?31:54-46*(n-lo)/(hi-lo)]
    .map(x=>x.toFixed(1)).join(' ')).join(' L');
  const delta=last-first,title=item.source==='gh'?'星數變化':'留言數變化';
  return `<details class="history-chart">
    <summary>
      <span class="chart-head">${title} <b>${delta===0?'持平':(delta>0?'+':'')+int(delta)}</b></span>
      <svg viewBox="0 0 260 62" aria-hidden="true">
        <defs><linearGradient id="plotShade" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stop-color="currentColor" stop-opacity=".23"/>
          <stop offset="1" stop-color="currentColor" stop-opacity="0"/>
        </linearGradient></defs>
        <path d="M6 8H254 M6 31H254 M6 54H254" stroke="currentColor" opacity=".24" stroke-dasharray="2 4"/>
        <path d="M${path} V62H6Z" fill="url(#plotShade)"/>
        <path class="plot" pathLength="1" d="M${path}" fill="none" stroke-width="2.5" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round"/>
        ${path.split(' L').map(pair=>{const [x,y]=pair.split(' ');return `<circle cx="${x}" cy="${y}" r="3.1" stroke="currentColor" stroke-width="2" fill="var(--panel)"/>`}).join('')}
      </svg>
      <span class="chart-dates">${taipeiTime.format(start)} <span>${taipeiTime.format(end)}</span></span>
    </summary>
    <dl>${points.map(([t,n])=>`<div><dt>${taipeiTime.format(t)}</dt><dd>${int(n)}</dd></div>`).join('')}</dl>
  </details>`;
}
