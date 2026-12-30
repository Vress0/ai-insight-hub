'use strict';

function candidates(){
  return discover.picks(currentItems(),state.interests,6,now(),InsightFeed.windowMs,GLOSSARY);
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
function reportEditor(key){
  return key==='reportTitle'||key==='reportIntro'?$(key):
    $('reportList').querySelector('[data-report-note="'+key+'"]');
}
let reportLayout='';
function renderReport(){
  const active=document.activeElement;
  const editing=active?.matches('#reportIntro,#reportTitle,[data-report-note]')?
    {key:active.dataset.reportNote||active.id,start:active.selectionStart,end:active.selectionEnd}:null;
  const chosen=chosenStories();
  $('suggestions').innerHTML=candidates().map(x=>{
    const added=state.reportIds.includes(x.id);
    return `<div class="suggestion"><div>${articleLink(x,displayTitle(x))}<small>${html(x.sourceName)} · ${html(discover.why(x))}</small></div>
      <button class="btn sm" ${added?'disabled':''} data-report-add="${html(x.id)}">${added?'已加入':'加入'}</button></div>`;
  }).join('')||'<p>可從閱讀頁加入文章。</p>';
  const layout=chosen.length?'<p class="hint">已選 '+chosen.length+' 篇 · '+html(breakdown(chosen,'category'))+'</p>'+chosen.map((x,i)=>`
    <div class="report-item"><h3>${i+1}. ${articleLink(x,displayTitle(x))}</h3>
      <p class="hint">${html(x.sourceName)} · ${dateFmt(discover.eventTime(x))} · ${html(itemLabel(x))}</p>
      <div class="buttons">
        <button class="btn sm" data-report-move="${html(x.id)}" data-direction="up" ${!i?'disabled':''}>上移</button>
        <button class="btn sm" data-report-move="${html(x.id)}" data-direction="down" ${i===chosen.length-1?'disabled':''}>下移</button>
        <button class="btn sm danger" data-report-remove="${html(x.id)}">移除</button>
      </div>
      <div class="field"><label for="observation-${i}">我的觀察</label>
        <textarea id="observation-${i}" class="control" maxlength="2500" data-report-note="${html(x.id)}" placeholder="${html(discover.suggestion(x)||'補充你的看法')}"></textarea></div>
    </div>`).join(''):'<p class="muted">從候選清單或閱讀頁加入文章。</p>';
  // Do not tear down an active text input when another tab saves an unrelated note.
  if(layout!==reportLayout){
    $('reportList').innerHTML=layout;
    reportLayout=layout;
  }
  for(const editor of $('page-report').querySelectorAll('#reportIntro,#reportTitle,[data-report-note]')){
    const key=editor.dataset.reportNote||editor.id;
    const value=InsightStorage.reportValue(state,key);
    editor.defaultValue=reportDrafts.get(key)?.original??value;
    if(editor.value!==value)editor.value=value;
  }
  if(editing){
    const editor=reportEditor(editing.key);
    if(editor&&editor!==active){
      editor.focus({preventScroll:true});
      editor.setSelectionRange(editing.start,editing.end);
    }
  }
  const preview=$('reportPreview');
  if(preview.value&&preview.value!==makeReport(true))preview.value='';
}
function makeReport(markdown=true){
  const arr=chosenStories(),h=markdown?'## ':'';
  const lines=[(markdown?'# ':'')+state.reportTitle,'產出日期　'+dateFmt(now()),'已選 '+arr.length+' 篇，含 '+arr.filter(x=>!within14(x)).length+' 篇較早收錄的文章。',''];
  if(state.reportIntro)lines.push(h+'我的整體觀察',state.reportIntro,'');
  if(!arr.length)return lines.join('\n')+'尚未挑選文章。';
  lines.push(h+'本期選題','主題分布　'+breakdown(arr,'category'),'來源分布　'+breakdown(arr,'sourceName'),'以上只統計本次選文。','');
  arr.forEach((x,i)=>{
    lines.push(h+(i+1)+'. '+displayTitle(x),x.sourceName+' · '+itemLabel(x)+' · '+dateFmt(discover.eventTime(x))+' · '+x.category,x.url);
    if(x.release)lines.push('版本 '+x.release.tag+'　'+x.release.url);
    if(x.discussion&&x.discussion!==x.url)lines.push('討論串　'+x.discussion);
    if(x.source==='manual')lines.push('待查證　這篇文章由使用者自行收錄。');
    const {brief,original,translation}=discover.eventSummary(x);
    const entry=storyGuide(x);
    if(entry){
      if(entry.automatic&&entry.title)lines.push('標題經自動翻譯，請核對原文。');
      if(brief&&!entry.rows.length&&brief!==displayTitle(x))lines.push('中文導讀　'+brief);
      if(entry.linked)lines.push('外站文章重點'+(entry.articleAutomatic?'（自動摘要，請核對原文）':''));
      for(const [label,zh] of entry.rows)lines.push(label+(entry.automatic&&!entry.linked?'（自動翻譯）':'')+'　'+zh);
    }else{
      if(original)lines.push('來源摘錄　'+original);
      if(brief)lines.push('中文導讀　'+brief);
      if(translation&&!brief)lines.push('機器翻譯，請對照原文　'+translation);
    }
    if(discover.gain(x)>0)lines.push('觀測增量　'+(x.source==='gh'?'星數':'留言')+' +'+discover.gain(x));
    if(state.reportNotes[x.id])lines.push('我的分析　'+state.reportNotes[x.id]);
    lines.push('');
  });
  lines.push('資料依公開來源和個人選文整理，重要資訊請查閱原文。');
  return lines.join('\n');
}
