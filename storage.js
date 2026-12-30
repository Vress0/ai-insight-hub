// Browser-only personal data. Keep v2 backups independent of disposable API caches.
(() => {
  'use strict';

  const inNode = typeof module !== 'undefined' && module.exports;
  const {validItem} = inNode ? require('./sources.js') : globalThis.InsightSources;
  const dictionary = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const isID = id => typeof id === 'string' && /^[a-z][a-z0-9]*-[A-Za-z0-9_-]+$/.test(id);
  const isList = ids => Array.isArray(ids) && ids.every(isID) && new Set(ids).size === ids.length;
  const isText = s => typeof s === 'string';
  const isURL = s => {
    try { return isText(s) && ['http:', 'https:'].includes(new URL(s).protocol); }
    catch { return false; }
  };

  function validArticle(x, id) {
    if (!dictionary(x) || !isID(id) || x.id !== id) return false;
    if (x.source !== 'manual') return validItem(x, x.source);
    return id.startsWith('manual-') && isText(x.title) && x.title.trim() &&
      isURL(x.url) && isText(x.date) && Number.isFinite(Date.parse(x.date)) &&
      isText(x.desc) && isText(x.category) && isText(x.sourceName) &&
      !x.release && !x.discussion && x.tags === undefined;
  }

  function decode(data) {
    if (!dictionary(data)) throw new Error('無法辨識個人資料格式。');
    const {manual = [], saved = [], notes = {}, snapshots = {}, reportIds = [], reportNotes = {},
      reportTitle = 'AI 雙週新知精選', reportIntro = '', guideSeen = false, interests = []} = data;
    if (!Array.isArray(interests) || !interests.every(isText) || !Array.isArray(manual) || !manual.every(x => x?.source === 'manual' && validArticle(x, x.id)) ||
        !isList(manual.map(x => x.id)) || !isList(saved) || !isList(reportIds) ||
        !isText(reportTitle) || !isText(reportIntro) ||
        ![notes, reportNotes].every(map => dictionary(map) &&
          Object.entries(map).every(([id, value]) => isID(id) && isText(value))) ||
        !dictionary(snapshots) || !Object.entries(snapshots).every(([id, x]) => validArticle(x, id))) {
      throw new Error('文章、筆記或精選資料不完整，未覆蓋原有內容。');
    }
    return {manual, saved: new Set(saved), notes, snapshots, reportIds, reportNotes,
      reportTitle, reportIntro, interests, guideSeen: Boolean(guideSeen)};
  }

  function encode(profile) {
    const {manual, saved, notes, snapshots, reportIds, reportNotes, reportTitle, reportIntro, guideSeen, interests} = profile;
    return {manual, saved:[...saved], notes, snapshots, reportIds, reportNotes, reportTitle, reportIntro, guideSeen, interests};
  }

  function readBackup(text) {
    const obj = JSON.parse(text);
    if (obj?.format !== 'AIInsightHubBackup' || obj.version !== 2 ||
        !Array.isArray(obj.data?.manual) || !Array.isArray(obj.data?.saved)) {
      throw new Error('請選擇 AI Insight Hub 的 v2 JSON 備份。');
    }
    const profile = decode(obj.data);
    const articles = new Set([...Object.keys(profile.snapshots), ...profile.manual.map(x => x.id)]);
    if ([...profile.saved, ...profile.reportIds, ...Object.keys(profile.notes).filter(k => profile.notes[k])]
      .some(id => !articles.has(id))) throw new Error('備份缺少文章快照，未覆蓋原有內容。');
    return profile;
  }

  function backup(profile) {
    const text = JSON.stringify({format:'AIInsightHubBackup',version:2,
      exportedAt:new Date().toISOString(),data:encode(profile)});
    // Never silently emit a backup our own importer would refuse.
    readBackup(text);
    return text;
  }

  function summary(oldData, newData) {
    function compare(label, entries) {
      const oldItems = new Map(entries(oldData)), next = new Map(entries(newData));
      const removed = [...oldItems.keys()].filter(id => !next.has(id)).length;
      const changed = [...next].filter(([id,x]) => oldItems.has(id) && x !== oldItems.get(id)).length;
      let result = label + '　' + oldItems.size + ' → ' + next.size + ' 筆';
      if (removed) result += '，移除 ' + removed + ' 筆';
      if (changed) result += '，更新 ' + changed + ' 筆';
      return result;
    }
    const rows = [
      compare('收藏', p => p.saved.entries()),
      compare('追蹤主題', p => new Set(p.interests).entries()),
      compare('筆記', p => Object.entries(p.notes).filter(([,text]) => text)),
      compare('雙週精選', p => p.reportIds.map((id, i) => [id, i + ':' + (p.reportNotes[id] || '')])),
      compare('手動文章', p => p.manual.map(x => [x.id, JSON.stringify(x)])),
    ];
    if (oldData.reportTitle !== newData.reportTitle || oldData.reportIntro !== newData.reportIntro) {
      rows.push('報告標題或前言也會變更。');
    }
    return rows.join('\n');
  }

  // Each action applies only its own changes to a freshly read document. A shared
  // lock also protects simultaneous read-modify-write operations across tabs.
  function create(key, getStorage = () => globalThis.localStorage, locks = globalThis.navigator?.locks) {
    const raw = () => getStorage().getItem(key);
    const locked = commit => locks ? locks.request(key, commit) : commit();
    function read() {
      const text = raw();
      return decode(text === null ? {} : JSON.parse(text));
    }
    function write(profile) {
      getStorage().setItem(key, JSON.stringify(encode(profile)));
      return profile;
    }
    async function update(change) {
      return locked(() => {
        const profile = read();
        change(profile);
        // Dropped bookmarks should not permanently consume storage, but old
        // snapshots still referenced by a note or a report must survive.
        const picks = new Set(profile.reportIds);
        for (const id of Object.keys(profile.snapshots)) {
          if (!profile.saved.has(id) && !picks.has(id) && !profile.notes[id] && !profile.reportNotes[id])
            delete profile.snapshots[id];
        }
        return write(profile);
      });
    }
    // Compare the original bytes even when the current document cannot be parsed.
    async function replace(expected, incoming) {
      return locked(() => {
        if (raw() !== expected) throw new Error('另一分頁更新了資料，請重新確認再還原。');
        return write(incoming);
      });
    }
    return {read, raw, update, replace};
  }

  function writeNote(profile, item, original, text) {
    if (item.source === 'manual') {
      item = profile.manual.find(row => row.id === item.id);
      if (!item) throw new Error('這篇手動文章已被刪除。');
    }
    const stored = profile.notes[item.id] || '';
    if (stored !== original && stored !== text) {
      throw new Error('另一個分頁已更新此筆記。請先核對兩個版本。');
    }
    if (text.trim()) {
      profile.notes[item.id] = text;
      profile.snapshots[item.id] = item;
    } else delete profile.notes[item.id];
  }

  const isHeading = key => key === 'reportTitle' || key === 'reportIntro';
  function reportValue(profile, key) {
    return isHeading(key) ? profile[key] : profile.reportNotes[key] || '';
  }
  function setReportValue(profile, key, text) {
    if (isHeading(key)) profile[key] = text;
    else profile.reportNotes[key] = text;
  }
  function writeReport(profile, key, original, text) {
    if (!isHeading(key) && !profile.reportIds.includes(key))
      throw new Error('這篇文章已從雙週精選移除。');
    const stored = reportValue(profile, key);
    if (stored !== original && stored !== text)
      throw new Error('另一分頁已更新這個欄位。請先核對兩個版本。');
    setReportValue(profile, key, text);
  }
  function editManual(profile, original, fields) {
    const item = profile.manual.find(row => row.id === original.id);
    if (!item) throw new Error('這篇手動文章已被刪除。');
    if (['title', 'url', 'category', 'desc'].some(key => item[key] !== original[key]))
      throw new Error('另一分頁已修改文章。請複製你的修改，重新開啟文章並核對。');
    Object.assign(item, fields);
    if (profile.snapshots[item.id]) profile.snapshots[item.id] = {...item};
  }

  function library(items, profile, {filter = 'all', query = '', archived = () => false} = {}) {
    const needle = query.trim().normalize('NFKC').toLowerCase();
    return items.filter(x => {
      const note = profile.notes[x.id], saved = profile.saved.has(x.id);
      if (!saved && !note) return false;
      if (filter === 'notes' && !note || filter === 'saved' && !saved ||
          filter === 'archive' && !archived(x)) return false;
      return !needle || [x.title, x.zhTitle, x.zhHighlights, x.zhBrief, x.zhSummary, x.sourceName, x.category, ...(x.tags || []), note]
        .some(s => isText(s) && s.normalize('NFKC').toLowerCase().includes(needle));
    });
  }

  const api = {create, decode, encode, backup, readBackup, summary, writeNote, library,
    reportValue, setReportValue, writeReport, editManual};
  if (inNode) module.exports = api;
  else globalThis.InsightStorage = api;
})();
