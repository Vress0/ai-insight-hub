// Search and editorial selection must use source content, never status messages.
(() => {
  'use strict';
  const day=86400000;
  const aliases=[
    ['人工智慧','人工智能','AI','artificial intelligence'],
    ['機器學習','machine learning','ML'],['深度學習','deep learning'],
    ['大型語言模型','大語言模型','語言模型','LLM','large language model'],
    ['AI 代理人','AI代理','人工智慧代理','代理人','智能體','AI Agent','agent','agentic'],
    ['模型上下文協定','模型脈絡協定','MCP','model context protocol'],
    ['檢索增強生成','RAG','retrieval augmented generation'],
    ['電腦視覺','計算機視覺','computer vision'],
    ['推理','推論','inference'],['生成式 AI','生成式人工智慧','generative AI','GenAI'],
    ['開源','開放原始碼','open source'],['提示詞','prompt'],['微調','fine tuning','finetuning'],
  ];
  const normalize=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[\s_\u2010-\u2015\u2212-]+/g,' ').trim();
  function synonyms(term,glossary=[]) {
    const key=normalize(term),matches=new Set([key]);
    for (const entry of aliases) {
      if (entry.some(v=>normalize(v)===key)) entry.forEach(v=>matches.add(normalize(v)));
    }
    for (const [en,,definition] of glossary) {
      const zh=normalize(definition.split('：')[0]);
      if (matches.has(normalize(en)) || matches.has(zh)) {
        matches.add(zh); matches.add(normalize(en));
      }
    }
    return [...matches].filter(Boolean);
  }
  function description(x) {
    const raw=String(x.desc||'').trim();
    return /^(Hacker News 技術社群貼文。搜尋 API 未提供|此儲存庫沒有提供說明，請開啟|使用者自行收錄，未提供描述。)/.test(raw)?'':raw;
  }
  function searchFor(term,glossary) {
    return normalize(term)?matcher([term],glossary):()=>true;
  }
  // Match abbreviations as words, so "UI" cannot match "build" and "ML" cannot match "HTML".
  function matcher(terms,glossary) {
    const tests=[...new Set(terms.flatMap(term=>synonyms(term,glossary)))].map(s=>{
      if(['ai','ml','rag','ui','git','cli','sql','mcp'].includes(s))return new RegExp('\\b'+s+'\\b');
      if(['api','llm','gpu','sdk','agent'].includes(s))return new RegExp('\\b'+s+'s?\\b');
      return s;
    });
    return x=>{
      if (!tests.length) return false;
      const fields=[
        ['標題',x.title],['原文簡介',description(x)],['中文譯文',[x.zhTitle,x.zhSummary].join(' ')],
        ['繁中重點',x.zhHighlights],['中文導讀',[x.zhBrief,x.release?.zhBrief].join(' ')],
        ['版本說明',[x.release?.tag,x.release?.title,x.release?.desc,x.release?.zhSummary].join(' ')],
        ['主題',[x.category,...(x.tags||[])].join(' ')],['來源',x.sourceName],['程式語言',x.lang],
        ['來源類型',({tw:'台灣科技新聞',research:'研究論文 預印本',official:'官方公告'})[x.source]],
      ];
      for (const [field,value] of fields) {
        const text=normalize(value);
        if(tests.some(t=>typeof t==='string'?text.includes(t):t.test(text)))return field;
      }
      return false;
    };
  }
  function eventType(x,now=Date.now()) {
    if (x.source!=='gh')return x.source;
    const recent=t=>Date.parse(t)>=now-14*day && Date.parse(t)<=now;
    if(recent(x.release?.date))return 'release';
    return recent(x.created)?'new':'push';
  }
  const labels={manual:'自行收錄',hn:'社群討論',official:'官方公告',tw:'科技新聞',research:'論文預印本',
    release:'版本發布',new:'新專案',push:'專案推送'};
  function itemLabel(x,now) {return labels[eventType(x,now)]||x.eventLabel}
  function eventTime(x,now) {
    const type=eventType(x,now);
    return Date.parse(type==='release'?x.release.date:type==='new'?x.created:x.date);
  }
  function urlKey(x) {
    if(x.source!=='hn')return x.id;
    try {
      const url=new URL(x.url);
      url.hash='';
      for(const name of [...url.searchParams.keys()]) {
        if(/^(utm_.*|fbclid|gclid)$/i.test(name))url.searchParams.delete(name);
      }
      return url.href;
    }catch{return x.id}
  }
  function distinct(items) {
    const seen=new Set();
    return items.filter(x=>{
      const key=urlKey(x);
      if(seen.has(key))return false;
      seen.add(key);
      return true;
    });
  }
  // The repository description and a specific release are different evidence.
  function eventSummary(x) {
    const source=x.release||x;
    const original=x.release?String(source.desc||'').replace(/(?:^|\s)#{1,6}\s+/g,' ').replace(/[*\x60]+/g,'').trim():description(x);
    return {brief:source.zhBrief||'',original,
      translation:[source.zhTitle,source.zhSummary].filter(Boolean).join(' ')};
  }
  function gain(x,now=Date.now()) {
    // An archived snapshot can outlive the rolling window by months.
    const since=x.source==='gh'?x.starGainSince:x.commentGainSince;
    if(since!==undefined&&(since<now-day||since>now))return undefined;
    return x.source==='gh'?x.starGain:x.source==='hn'?x.commentGain:undefined;
  }
  function ranked(items,sort='newest',now=Date.now()) {
    const delta=(a,b)=>(gain(b,now)??-1)-(gain(a,now)??-1);
    return [...items].sort((a,b)=>
      (sort==='growth'?delta(a,b):sort==='popular'?(b.metric||0)-(a.metric||0):0)||
      eventTime(b,now)-eventTime(a,now)||a.id.localeCompare(b.id));
  }
  function followFilter(topics,glossary) {
    const wanted=new Set(topics.filter(t=>!t.startsWith('@')));
    const match=matcher(topics.filter(t=>t.startsWith('@')).map(t=>t.slice(1)),glossary);
    return x=>(x.tags||[x.category]).some(tag=>wanted.has(tag))||!!match(x);
  }
  function follows(x,topics,glossary) {return followFilter(topics,glossary)(x)}
  function score(x,follow,now) {
    const type=eventType(x,now),age=(now-eventTime(x,now))/day;
    const priority={release:12,official:10,research:7,tw:8,new:8,push:0,hn:3}[type]||0;
    const proof=description(x)?2:0;
    const followed=follow(x)?9:0;
    const growth=Math.min(5,Math.log2(1+(gain(x,now)||0)));
    const discussion=type==='hn'?Math.min(3,Math.log2(1+x.comments)):0;
    return priority+proof+followed+growth+discussion-Math.max(0,age)*3;
  }
  function picks(items,topics=[],size=3,now=Date.now(),span=day,glossary) {
    const follow=followFilter(topics,glossary);
    const pool=items.filter(x=>x.source!=='manual' && eventTime(x,now)>=now-span &&
      eventTime(x,now)<=now && (x.source!=='hn'||description(x)||x.comments>0));
    const grouped=new Set(),out=[];
    const sorted=distinct(pool.map(x=>({x,v:score(x,follow,now)})).sort((a,b)=>b.v-a.v).map(r=>r.x));
    for(const x of sorted) {
      if(grouped.has(x.source))continue;
      grouped.add(x.source);out.push(x);
      if(out.length===size)return out;
    }
    return out.concat(sorted.filter(x=>!out.includes(x))).slice(0,size);
  }
  function why(x,now) {
    const type=eventType(x,now);
    if(type==='release')return '已發布 '+x.release.tag+'，可查閱版本差異';
    if(type==='new')return x.countMissing?'近 14 天建立，尚無星數資料':'近 14 天建立，已有 '+x.metric+' 顆星';
    if(type==='push')return gain(x,now)?'觀測期間新增 '+x.starGain+' 顆星':'近期有人推送程式碼，版本變更待確認';
    if(type==='hn')return gain(x,now)?'近期新增 '+x.commentGain+' 則留言':x.comments?'已有 '+x.comments+' 則留言，可比較不同觀點':'作者提供了貼文內容';
    return {official:'可直接核對發布方的公告',research:'可查閱論文摘要、方法與實驗',tw:'可直接閱讀繁中報導',manual:'由你自行收錄'}[type]||x.eventLabel;
  }
  function suggestion(x) {
    const copy=[x.title,description(x)].join(' ');
    if(/benchmark|evaluat|評測|基準/i.test(copy))return '比較模型時，先核對測試資料、基準和硬體條件。';
    if(/vision|video|image|圖片|影像/i.test(copy))return '做影像應用時，先檢查輸入格式、解析度與失敗案例。';
    if(/\bmcp\b|model context protocol/i.test(copy))return '串接工具前，確認伺服器提供哪些操作與權限。';
    if(/agents?|agentic|代理人/i.test(copy))return '設計自動化流程時，先找出需要人工確認的步驟。';
    if(/train|fine.tun|微調|訓練/i.test(copy))return '規劃模型訓練時，可核對資料來源、算力與評估方法。';
    if(/inference|latency|gpu|推論/i.test(copy))return '部署模型前，先比較延遲、吞吐量與記憶體需求。';
    if(/pricing|prices?|cost|費用|成本/i.test(copy))return '評估導入成本時，先查明計價單位與適用範圍。';
    if(x.release)return '準備升級時，先確認相容性與遷移步驟。';
    return {gh:'選用套件時，可從文件核對支援環境與授權條件。',hn:'參與討論前，先比較原文與留言中的證據。',research:'閱讀研究時，先核對實驗設計、數據與限制。',official:'評估新功能時，先確認開放對象與可用時間。',tw:'追蹤產業消息時，可交叉核對報導引用的一手資料。'}[x.source]||'';
  }
  const api={description,searchFor,synonyms,eventType,itemLabel,eventTime,urlKey,distinct,ranked,picks,why,suggestion,gain,day,follows,followFilter,eventSummary};
  if(typeof module!=='undefined' && module.exports)module.exports=api;
  else globalThis.InsightDiscovery=api;
})();
