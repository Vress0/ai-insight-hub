'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {create, decode, encode, library, backup, readBackup, summary, writeNote} = require('../storage.js');

function item(n) {
  return {
    id:'gh-'+n, title:'ai/demo-'+n, source:'gh', sourceName:'GitHub', desc:'An open source tool',
    url:'https://github.com/ai/demo-'+n, category:'開源工具', metric:5, comments:0,
    date:'2026-01-03T14:00:00Z', eventLabel:'最近推送',
  };
}

function tabs() {
  let raw = null;
  const storage = {
    getItem: () => raw,
    setItem(key, value) {
      assert.equal(key, 'data');
      raw = value;
    },
  };
  let queue = Promise.resolve();
  const locks = {
    request(key, action) {
      assert.equal(key, 'data');
      const task = queue.then(action);
      queue = task.catch(() => {});
      return task;
    },
  };
  const tab = () => create('data', () => storage, locks);
  return {first:tab(), second:tab(), storage};
}

test('two tabs save different articles without replacing unrelated fields', async () => {
  const {first, second} = tabs();
  function save(n) {
    const x = item(n);
    return p => {p.saved.add(x.id); p.snapshots[x.id] = x;};
  }
  await Promise.all([first.update(save(1)), second.update(save(2))]);
  await first.update(p => writeNote(p,item(1),'','我的筆記'));
  await second.update(p => {p.reportIntro='第二個分頁';p.saved.delete('gh-1');});
  const latest = first.read();
  assert.deepEqual([...latest.saved],['gh-2']);
  assert.equal(latest.notes['gh-1'],'我的筆記');
  assert.equal(latest.reportIntro,'第二個分頁');
  assert.deepEqual(second.read(),latest);
});

test('overlapping edits to the same note are rejected until both versions are reviewed', async () => {
  const {first,second} = tabs();
  await first.update(p => writeNote(p,item(1),'','第一版'));
  await assert.rejects(second.update(p => writeNote(p,item(1),'','第二版')),/另一個分頁/);
  assert.equal(first.read().notes['gh-1'],'第一版');
  await second.update(p => writeNote(p,item(1),'第一版','合併版'));
  assert.equal(first.read().notes['gh-1'],'合併版');
});

test('quota failure rejects the write and preserves the previous note until retry', async () => {
  const {first,storage} = tabs();
  await first.update(p => writeNote(p,item(1),'','已存檔'));
  const original = storage.setItem;
  storage.setItem = () => {throw new DOMException('Full','QuotaExceededError');};
  const retry = () => first.update(p => writeNote(p,item(1),'已存檔','未儲存草稿'));
  await assert.rejects(retry(),{name:'QuotaExceededError'});
  assert.equal(first.read().notes['gh-1'],'已存檔');
  storage.setItem = original;
  await retry();
  assert.equal(first.read().notes['gh-1'],'未儲存草稿');
});

test('a note alone keeps its archived article searchable and exportable', () => {
  const profile=decode({});
  writeNote(profile,item(1),'','一個值得關注的 LLM 專案');
  const articles=Object.values(profile.snapshots);
  assert.deepEqual(library(articles,profile),articles);
  assert.deepEqual(library(articles,profile,{query:'ｌｌｍ',filter:'notes'}),articles);
  assert.deepEqual(library(articles,profile,{filter:'archive',archived:()=>true}),articles);
  assert.deepEqual(library(articles,profile,{filter:'saved'}),[]);
  writeNote(profile,item(1),profile.notes['gh-1'],' ');
  assert.deepEqual(library(articles,profile),[]);
});

test('v2 backups round-trip 61 ordered picks and large profiles without truncation', () => {
  const profile=decode({});
  for(let i=1;i<=1501;i++){
    const x=item(i);
    profile.saved.add(x.id);
    profile.snapshots[x.id]=x;
    profile.notes[x.id]='書'.repeat(500);
    if(i<=61)profile.reportIds.unshift(x.id);
  }
  profile.reportTitle='';
  profile.reportNotes['gh-61']='字'.repeat(2500);
  const record=backup(profile);
  assert.ok(Buffer.byteLength(record)>2*1024*1024);
  const restored=readBackup(record);
  assert.equal(restored.reportIds.length,61);
  assert.deepEqual(restored,profile);
  assert.match(summary(decode({}),restored),/雙週精選.*0 → 61 筆/);
  const legacy=JSON.parse(record);
  delete legacy.data.guideSeen;
  assert.deepEqual(readBackup(JSON.stringify(legacy)),profile);
});

test('malformed backups are rejected before writing, retaining the last good profile', async () => {
  const {first}=tabs();
  const profile=await first.update(p=>writeNote(p,item(1),'','已儲存'));
  const doc=JSON.parse(backup(profile));
  for(const change of [
    {snapshots:{}},
    {snapshots:{'gh-1':{...item(1),url:'javascript:void(0)'}}},
    {notes:{'gh-1':[]}},
    {reportIds:['gh-1','gh-1']},
    {manual:[{...item(2),source:'manual'}]},
  ]){
    const malformed=JSON.stringify({...doc,data:{...doc.data,...change}});
    assert.throws(()=>readBackup(malformed));
  }
  assert.deepEqual(first.read(),profile);
  const raw=encode(profile);
  assert.deepEqual(decode(JSON.parse(JSON.stringify(raw))),profile);
});

test('restore preview highlights replacements even when the number of records stays the same', () => {
  const current = decode({saved:['gh-1'],notes:{'gh-2':'舊筆記'}});
  const incoming = decode({saved:['gh-3'],notes:{'gh-2':'新筆記'}});
  const preview = summary(current,incoming);
  assert.match(preview,/收藏.*1 → 1 筆，移除 1 筆/);
  assert.match(preview,/筆記.*1 → 1 筆，更新 1 筆/);
});
