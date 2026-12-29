'use strict';

function candidates(){
  return discover.picks(currentItems(),state.interests,6,now(),InsightFeed.windowMs);
}
function chosenStories(){
  const index=new Map(allItems(true).map(x=>[x.id,x]));
  return state.reportIds.map(id=>index.get(id)).filter(Boolean);
}
function breakdown(items,key){
  const totals=new Map();
  for(const x of items)totals.set(x[key],(totals.get(x[key])||0)+1);
  return [...totals].sort((a,b)=>b[1]-a[1]).map(([k,v])=>k+' '+v+' 篇').join('、');
}
function renderReport(){
  const chosen=chosenStories();
  $('suggestions').innerHTML=candidates().map(x=>{
    const added=state.reportIds.includes(x.id);
    return `<div class="suggestion"><div>${articleLink(x,x.title)}<small>${html(x.sourceName)} · ${html(discover.why(x))}</small></div>
      <button class="btn sm" ${added?'disabled':''} data-report-add="${html(x.id)}">${added?'已加入':'加入'}</button></div>`;
  }).join('')||'<p>可從閱讀頁加入文章。</p>';
  $('reportList').innerHTML=chosen.length?'<p class="hint">已選 '+chosen.length+' 篇 · '+html(breakdown(chosen,'category'))+'</p>'+chosen.map((x,i)=>`
    <div class="report-item"><h3>${i+1}. ${articleLink(x,x.title)}</h3>
      <p class="hint">${html(x.sourceName)} · ${dateFmt(discover.eventTime(x))} · ${html(itemLabel(x))}</p>
      <div class="buttons">
        <button class="btn sm" data-report-move="${html(x.id)}" data-direction="up" ${!i?'disabled':''}>上移</button>
        <button class="btn sm" data-report-move="${html(x.id)}" data-direction="down" ${i===chosen.length-1?'disabled':''}>下移</button>
        <button class="btn sm danger" data-report-remove="${html(x.id)}">移除</button>
      </div>
      <div class="field"><label for="observation-${i}">我的觀察</label>
        <textarea id="observation-${i}" class="control" maxlength="2500" data-report-note="${html(x.id)}" placeholder="${html(discover.suggestion(x)||'補充你的看法')}">${html(state.reportNotes[x.id]||'')}</textarea></div>
    </div>`).join(''):'<p class="muted">從候選清單或閱讀頁加入文章。</p>';
  $('reportTitle').value=state.reportTitle;
  $('reportIntro').value=state.reportIntro;
  $('reportPreview').value='';
}
function makeReport(markdown=true){
  const arr=chosenStories(),h=markdown?'## ':'';
  const lines=[(markdown?'# ':'')+state.reportTitle,'產出日期　'+dateFmt(now()),'已選 '+arr.length+' 篇，含 '+arr.filter(x=>!within14(x)).length+' 篇較早收錄的文章。',''];
  if(!arr.length)return lines.join('\n')+'尚未挑選文章。';
  lines.push(h+'本期選題','主題分布　'+breakdown(arr,'category'),'來源分布　'+breakdown(arr,'sourceName'),'以上只統計本次選文。','');
  if(state.reportIntro)lines.push(h+'我的整體觀察',state.reportIntro,'');
  arr.forEach((x,i)=>{
    lines.push(h+(i+1)+'. '+x.title,x.sourceName+' · '+itemLabel(x)+' · '+dateFmt(discover.eventTime(x))+' · '+x.category,x.url);
    if(x.release)lines.push('版本 '+x.release.tag+'　'+x.release.url);
    if(x.discussion&&x.discussion!==x.url)lines.push('討論串　'+x.discussion);
    const body=x.release?.desc||discover.description(x);
    if(body)lines.push('來源摘錄　'+body);
    if(x.release?.zhBrief||x.zhBrief)lines.push('中文導讀　'+(x.release?.zhBrief||x.zhBrief));
    if(x.zhTitle||x.zhSummary)lines.push('機器翻譯，請對照原文　'+[x.zhTitle,x.zhSummary].filter(Boolean).join(' '));
    if(discover.gain(x)!==undefined)lines.push('觀測增量　'+(x.source==='gh'?'星數':'留言')+' +'+discover.gain(x));
    if(state.reportNotes[x.id])lines.push('我的分析　'+state.reportNotes[x.id]);
    lines.push('');
  });
  lines.push('資料依公開來源和個人選文整理，重要資訊請查閱原文。');
  return lines.join('\n');
}
