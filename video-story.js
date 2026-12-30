// Only use the reader's public, localized fields. In particular, neither a
// discussion nor its headline is evidence for an unavailable linked article.
(() => {
  'use strict';

  const sources = {gh:'GitHub', hn:'Hacker News', official:'官方公告', research:'研究論文', tw:'台灣科技新聞'};
  const clean = value => typeof value === 'string' ? value.replace(/\s+/g,' ').trim() : '';
  const chinese = value => /\p{Script=Han}/u.test(value);
  const key = value => value.toLowerCase().replace(/[\s。！？.!?]+$/u,'');
  const limit = 80;
  const segmenter = typeof Intl.Segmenter === 'function' ?
    new Intl.Segmenter('zh-Hant',{granularity:'sentence'}) : null;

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
    if (x.source==='hn' && (!guide?.rows?.length || (guide.external && !guide.linked))) return null;
    let url;
    try { url=new URL(x.url); } catch { return null; }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;

    const gh=x.source==='gh';
    const title=gh ? clean(x.title).split('/').pop() :
      [guide?.title,x.zhTitle,x.title].map(clean).find(chinese);
    if (!title) return null;
    const points=[], seen=new Set([key(title)]);
    let automatic=!!(guide?.automatic && title===clean(guide.title));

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
      outline(guide);
      if (!points.length && x.source!=='hn') brief(x,'文章重點');
      if (!points.length && x.source==='tw') add('報導重點',x.desc);
    }
    if (!points.length) return null;
    return {id:x.id,title,source:clean(x.sourceName)||sources[x.source],
      domain:url.hostname.replace(/^www\./,''),url:x.url,points,automatic};
  }

  const api={build};
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else globalThis.InsightVideoStory=api;
})();
