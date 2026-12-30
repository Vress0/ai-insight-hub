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

  const kinds={article:'原文導讀',abstract:'公開摘要',related:'延伸閱讀',context:'背景知識',lesson:'案例教學'};
  function match(x,catalog){
    const row=catalog?.[x?.id];
    if(!row||x.source==='manual'||row.sourceTitle!==x.title||row.sourceUrl!==x.url||!Object.hasOwn(kinds,row.kind))return;
    if(typeof row.title!=='string'||!chinese(row.title)||!Array.isArray(row.rows)||row.rows.length<2||row.rows.length>4)return;
    if(!row.rows.every(r=>Array.isArray(r)&&typeof r[0]==='string'&&typeof r[1]==='string'&&chinese(r[0])&&chinese(r[1])&&r[1].length<=80))return;
    try{
      const ref=new URL(row.url);
      if(ref.protocol!=='https:'||ref.username||ref.password)return;
    }catch{return}
    return row;
  }

  function build(x, guide, readme, catalog) {
    if (!x || !Object.hasOwn(sources,x.source) || !clean(x.id)) return null;
    let url;
    try { url=new URL(x.url); } catch { return null; }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;

    const lesson=match(x,catalog);
    if(lesson){
      const attribution=kinds[lesson.kind];
      const reference=lesson.url||x.url;
      return {id:x.id,title:lesson.title,source:attribution,domain:new URL(reference).hostname.replace(/^www\./,''),
        url:reference,automatic:false,kind:lesson.kind,chart:lesson.chart,
        points:lesson.rows.map(([label,text])=>({label,text}))};
    }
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
    const result={id:x.id,title,source:clean(x.sourceName)||sources[x.source],
      domain:url.hostname.replace(/^www\./,''),url:x.url,points,automatic,...(headlineOnly?{headlineOnly}: {})};
    return catalog&&!headlineOnly?teach(result,x):result;
  }

  // Short exercises are editorial examples, never quotations or measured results.
  // Only choose an exercise when the public material names the underlying topic.
  const exercises=[
    [/快取|cache/i,'假設一百次查詢有八十次能沿用答案，就能少跑八十次運算。再測一次資料更新後，舊答案是否還會出現。'],
    [/語音|逐字稿|錄音|辨識人聲/,'試著錄下「會議從週三改到週五」。檢查系統能否分辨取消的時間和最後確認的時間，別只看有沒有抄對每個字。'],
    [/記憶體|量化|顯示記憶體/,'舉例來說，十億個參數，每個占兩個位元組，光是權重約需兩 GB。實際執行還得為運算和對話留空間。'],
    [/搜尋|檢索|向量|RAG\b/,'可以用「取消訂單」搜尋只寫了「撤銷購買」的文件。再拿「取消訂閱」做對照，看系統能否找出同義詞，又排除無關內容。'],
    [/開發代理|程式碼|編輯器|程式設計/,'試著讓工具修正一個小錯誤。先寫一個能重現問題的測試，確認修正後能通過，再跑舊測試，看有沒有影響原本的功能。'],
    [/瀏覽器|網頁操作|電腦操作/,'可以用一張測試表單，先讓工具填入姓名，再把欄位順序對調一次。如果它只記得座標，第二次就可能填錯位置。'],
    [/記憶|上下文|脈絡/,'給助理一個虛構偏好，接著改口，再開新對話提問。能記住最新值、忽略舊值，才算通過這個小測試。'],
    [/摘要|會議|整理文件|文件分析/,'拿一份有「提案」和「決議」的會議紀錄測試。把討論中的想法誤寫成已決定的事項，就算句子通順，摘要也不可靠。'],
    [/翻譯|多語/,'拿「下週五前不用交」當例子。回頭核對日期、否定詞和截止條件，這三處只要錯一個，讀者就可能做出相反的決定。'],
    [/代理|自動化|MCP\b/i,'可以讓工具在測試清單加一筆待辦，然後重送相同的請求。如果出現兩筆，就要處理重試造成的重複操作。'],
    [/價格|費用|成本|定價|訂閱/,'假設試一百次花兩百元，只有八十次能直接採用。每次嘗試花兩元，但每個可用結果的成本是兩元半。'],
    [/圖片|影像|攝影|視覺/,'選同一張測試圖，分別裁切、調暗和縮小。每次只改一項，就能看出模型對哪一種變化特別敏感。'],
    [/基準|評測|正確率|準確率/,'假設一百題裡，九十題都是同一類。永遠猜這一類也能答對九成。請再看剩下十題答對幾題，才知道模型會漏掉什麼。'],
    [/推論|延遲|加速|吞吐/,'把計時拆成兩段。從送出問題到看到第一個字，衡量要等多久。從第一個字到最後一個字，衡量後續輸出的速度。'],
    [/訓練|資料集|樣本/,'可以把同一份文件的不同版本放在同一組，再切分訓練和測試資料。否則測試分數可能只是反映模型看過相近內容。'],
    [/課程|學習資源|教學|資源清單/,'選清單中的一個例子，先不看答案寫下你預期的結果，再改一個輸入重做一次。說得出差異，才知道自己理解了哪一步。'],
    [/安全|隱私|權限/,'試著列出這個功能需要讀取、修改和分享哪些資料。只需要讀取的工作，可以先用唯讀權限驗證是否足夠。']
  ];
  function teach(story,x){
    if(x.id==='hn-51112857')return story; // Preserve the existing recorded Marin lesson.
    const points=story.points;
    // Avoid repeating the project tagline when a README opens with a paraphrase.
    if(x.source==='gh'&&points.length>2&&points[0].label==='專案簡介'&&
       /定位|專案簡介|主要用途|服務定位|專案用途/.test(points[1].label)&&points[1].label!==points[2].label){
      points.splice(1,1);
    }
    if(points.length>=2)return story;
    const subject=[story.title,...points.map(p=>p.text)].join(' ');
    const prompt=exercises.find(([pattern])=>pattern.test(subject))?.[1];
    if(prompt)points.push({label:'延伸練習',text:prompt});
    else if(points.length===1){
      const exercise={
        gh:'驗證工具能不能用，可以準備一個知道正確答案的小例子，再試一次空白輸入。把兩次的輸出和錯誤提示各自記下來。',
        research:'讀論文時，可以先畫一張兩欄表。左邊記原本的方法，右邊記新方法。找出兩邊除了方法之外，資料量和測試條件有沒有改變。',
        official:'讀產品公告時，可以把「已經開放」和「預計推出」分開記，再確認適用地區、帳號方案和版本，避免把預告當成現成功能。',
        hn:'想檢驗這個說法，可以找一個符合描述的例子，再找一個可能不成立的例子。兩者差在哪裡，往往就是這個觀點的適用條件。',
        tw:'讀這類消息時，可以分兩欄記下已經發生的事和未來預測。再為每個預測記下時間點，方便日後回頭驗證。'
      }[x.source];
      if(exercise)points.push({label:'延伸練習',text:exercise});
    }
    return story;
  }


  const api={build,match,kinds};
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else globalThis.InsightVideoStory=api;
})();
