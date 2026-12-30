// Only use public, localized fields. A headline can be attributed to its
// source, but it and the discussion must never substitute for a summary.
(() => {
  'use strict';

  const sources = {gh:'GitHub', hn:'Hacker News', official:'官方公告', research:'研究論文', tw:'台灣科技新聞'};
  const clean = value => typeof value === 'string' ? value.replace(/\s+/g,' ').trim() : '';
  const chinese = value => /\p{Script=Han}/u.test(value);
  const key = value => value.toLowerCase().replace(/[\s。！？.!?]+$/u,'');
  const limit = 80;
  const segmenter = typeof Intl.Segmenter === 'function' ?
    new Intl.Segmenter('zh-Hant',{granularity:'sentence'}) : null;
  const dateFormat = new Intl.DateTimeFormat('en-US',{
    timeZone:'Asia/Taipei',year:'numeric',month:'numeric',day:'numeric'
  });

  // A rejected machine translation must never turn into an invented headline.
  // Use the public source and category as a heading, preserving any full
  // translated passages. Do not narrate unverified claims or comments.
  function sourceHeading(x,url) {
    if (!clean(x.title) || !clean(x.category) || !clean(x.eventLabel) || !Number.isFinite(Date.parse(x.date))) return;
    const category=x.category==='AI Agent'?'AI 代理':x.category==='Computer Vision'?'電腦視覺':
      chinese(x.category)&&x.category!=='其他／未分類'?x.category:'';
    const source=x.source==='hn'?'Hacker News 分享':sources[x.source];
    return [source,category,url.hostname.replace(/^www\./,'')].filter(Boolean).join(' · ');
  }

  function headlinePoint(x,title) {
    const timestamp=Date.parse(x.date);
    if (!Number.isFinite(timestamp) || title.length>160 || /…|\.{3}|\uFFFD|<unk>|https?:\/\//iu.test(title) ||
        /^(?:未命名|無標題|標題待翻譯)$/u.test(title)) return null;
    // Identical wording across mobile and cloud locales is part of the audio key.
    const {year,month,day}=Object.fromEntries(dateFormat.formatToParts(timestamp).map(p=>[p.type,p.value]));
    const date=year+'年'+month+'月'+day+'日';
    let text;
    if (x.source==='hn' && x.url!==x.discussion) {
      // HN dates belong to the share, not necessarily the original publication.
      text=date+'，有人在 Hacker News 分享了這則連結。本站未收錄原文，詳情請看原始連結。';
    } else if (x.source==='tw') {
      const outlet=x.sourceName==='TechNews 科技新報'?'科技新報':'原始媒體';
      text=outlet+'在'+date+'刊出這則報導。本站未收錄完整原文，詳情請看原始報導。';
    } else {
      const event={gh:'專案推送',hn:'貼文發布',research:x.eventLabel==='預印本修訂'?'預印本修訂':'預印本公告',official:'公告發布'}[x.source];
      text=event+'日期為'+date+'。這則快訊只列出標題與來源，詳情請看原文。';
    }
    return {label:'標題快訊',text};
  }

  // A long sentence takes two consecutive cards or none. Prefer a clause
  // boundary near the middle, and never break up numbers or Latin names.
  function splitLong(text) {
    if (text.length > 2*limit) return [];
    let best, score = -Infinity;
    for (let i=text.length-limit; i<=limit; i++) {
      const a=text[i-1], b=text[i];
      if (!/[，、；：\s]/u.test(a) && !(chinese(a) && chinese(b))) continue;
      const left=text.slice(0,i).trim(), right=text.slice(i).trim();
      if (!chinese(left) || !chinese(right)) continue;
      const bonus = /[，；：]/u.test(a) ? 30 : /[、\s]/u.test(a) ? 12 : 0;
      const rank = bonus - Math.abs(i-text.length/2);
      if (rank>score) {
        score=rank;
        best=[left,right];
      }
    }
    return best || [];
  }

  function build(x, guide, readme) {
    if (!x || !Object.hasOwn(sources,x.source) || !clean(x.id)) return null;
    let url;
    try { url=new URL(x.url); } catch { return null; }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;

    const gh=x.source==='gh';
    const localized=gh ? clean(x.title).split('/').pop() :
      [guide?.title,x.zhTitle,x.title].map(clean).find(t=>chinese(t)&&t.length<=160&&
        !/…|\.{3}|\uFFFD|<unk>|https?:\/\//iu.test(t)&&!/^(?:未命名|無標題|標題待翻譯)$/u.test(t));
    const title=localized||(!gh&&sourceHeading(x,url));
    if (!title) return null;
    const points=[], seen=new Set([key(title)]);
    let automatic=!localized||!!(guide?.automatic && title===clean(guide.title));

    function add(label, value, machine=false) {
      const text=clean(value);
      if (!chinese(text) || points.length===4) return;
      const name=clean(label);
      label=chinese(name) && name.length<=12 ? name : '文章重點';
      const parts=segmenter ? Array.from(segmenter.segment(text), s=>s.segment) : text.split(/(?<=[。！？])/u);
      let current='';
      for (const part of parts) {
        const sentence=part.trim();
        // RSS teasers often end mid-sentence with […].
        if (!chinese(sentence) || /…|\.{3}|\uFFFD|<unk>|https?:\/\//iu.test(sentence) ||
            /[，、；：,;:]$/u.test(sentence) || seen.has(key(sentence))) continue;
        const line=current+part;
        if (current && line.trim().length<=limit) {
          current=line;
          points.at(-1).text=current.trim();
        } else {
          const cards=sentence.length<=limit ? [sentence] : splitLong(sentence);
          if (!cards.length || points.length+cards.length>4) break;
          for (const text of cards) points.push({label,text});
          current=cards.length===1 ? part : '';
        }
        automatic ||= !!machine;
        seen.add(key(sentence));
      }
    }
    function outline(entry) {
      if (!Array.isArray(entry?.rows)) return;
      for (const row of entry.rows) {
        if (Array.isArray(row)) add(row[0],row[1],entry.automatic || entry.articleAutomatic);
      }
    }
    function brief(item,label) {
      if (item?.zhBrief) add(label,item.zhBrief);
      else if (item?.zhSummary) add(label,item.zhSummary,true);
    }
    if (gh) {
      brief(x.release,'這次更新');
      brief(x,'專案簡介');
      outline(readme);
    } else {
      if (!(x.source==='hn' && guide?.external && !guide.linked)) outline(guide);
      if (!points.length && x.source!=='hn') brief(x,'文章重點');
      if (!points.length && x.source==='tw') add('報導重點',x.desc);
    }
    const headlineOnly=!points.length;
    if (headlineOnly) {
      const point=headlinePoint(x,title);
      if (!point) return null;
      if(!localized){
        point.label='來源快訊';
        point.text=point.text.split('。')[0]+'。標題尚未譯成中文，本站也沒有可供摘要的完整內文。請點開原始連結查看。';
      }
      points.push(point);
    }
    return {id:x.id,title,source:clean(x.sourceName)||sources[x.source],
      domain:url.hostname.replace(/^www\./,''),url:x.url,points,automatic,...(headlineOnly?{headlineOnly}: {})};
  }

  const api={build};
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else globalThis.InsightVideoStory=api;
})();
