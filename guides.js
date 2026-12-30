// A snapshot pairs every translation with its own source. Never zip a new
// discussion with older translations by rank: HN reorders comments often.
(() => {
  'use strict';
  const sources = new Set(['official','research','hn']);
  const zh = text => typeof text==='string' && text.length<=1400 && /\p{Script=Han}/u.test(text);
  const pair = r => Array.isArray(r) && r.length===3 && zh(r[0]) && r[0].length<=42 &&
    zh(r[1]) && typeof r[2]==='string' && r[2].length>0 && r[2].length<=1500;
  function match(x, catalog) {
    if (!sources.has(x.source)) return;
    const entry = catalog?.[x.id];
    if (entry?.sourceTitle===x.title && entry.url===x.url && zh(entry.title)) return entry;
  }
  function linkOnly(x) {
    return x.source==='hn' && x.url!==x.discussion && !String(x.desc||'').replace(/https?:\/\/\S+/g,'').trim();
  }
  function localize(x, catalog) {
    if (x.source==='gh') {
      const project=catalog?.[x.id];
      if (!project || project.sourceTitle!==x.title || project.url!==x.url) return x;
      const item={...x};
      if (zh(project.brief) && !item.zhBrief) {
        item.zhBrief=project.brief;
        delete item.zhSummary;
      }
      const r=project.release;
      if (r && x.release && r.url===x.release.url && r.desc===x.release.desc && zh(r.brief))
        item.release={...x.release,zhBrief:r.brief,zhSummary:undefined};
      return item;
    }
    const entry = match(x,catalog);
    if (!entry && !x.passages && !x.linkedArticle) return x;
    const item=entry?{...x,zhTitle:entry.title,zhBrief:entry.brief||x.zhBrief,
      zhSummary:undefined,passages:undefined}:{...x};
    if (entry?.category && x.category==='其他／未分類') {
      item.category=entry.category;
      item.tags=[entry.category];
    }
    // Search translated passages without copying the index into bookmarks.
    const guide=view(x,catalog);
    if(guide?.linked && guide.title)item.zhTitle=guide.title;
    const rows=guide?.rows||[];
    Object.defineProperty(item,'zhHighlights',{value:rows.map(([label,text])=>label+' '+text).join(' ')});
    return item;
  }
  function view(x,catalog) {
    if (!sources.has(x.source)) return;
    const entry = match(x,catalog);
    const sample = entry || x.passages;
    const external=linkOnly(x) && (entry?.linked===true || !entry?.rows?.length);
    const article=external && x.linkedArticle?.url===x.url ? x.linkedArticle : undefined;
    const edited=external && entry?.linked===true;
    const selected=external?(edited?entry.rows:article?.status==='ready'?article.rows:[]):
      entry?.linked?x.passages?.rows:sample?.rows;
    const rows = Array.isArray(selected)?selected.filter(pair).slice(0,external?2:5):[];
    const linked=external && rows.length>0;
    const comments = x.source==='hn' && Array.isArray(sample?.comments)?
      sample.comments.filter(c=>c && /^[1-9]\d*$/.test(c.id) && typeof c.author==='string' &&
        typeof c.text==='string' && c.text.length<=1000 && zh(c.zh)).slice(0,2):[];
    const title = entry?.title || (zh(article?.title)?article.title:zh(x.zhTitle)?x.zhTitle:'');
    if (!external && !rows.length && !entry && zh(x.zhSummary) && x.desc && x.desc!==x.zhSummary)
      rows.push([x.source==='research'?'摘要摘錄':x.source==='official'?'公告摘錄':'貼文摘錄',x.zhSummary,x.desc]);
    return {rows,comments,title,automatic:!entry,external,linked,
      articleAutomatic:linked&&!edited,status:external?(linked?'ready':article?.status||'pending'):'',
      origin:linked?x.url:''};
  }
  function currentComments(pairs,live) {
    if (!live) return pairs;
    const norm = t => t.replace(/\s+/g,'').replace(/…$/,'');
    return pairs.filter(p=>live.some(c=>c.id===p.id && c.author===p.author &&
      norm(c.text).includes(norm(p.text))));
  }
  const api = {view,match,localize,currentComments,linkOnly};
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else globalThis.InsightGuides=api;
})();
