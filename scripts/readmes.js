'use strict';
// Scheduled jobs only. Do not execute Markdown or follow its links.
const fs = require('node:fs/promises');
const {select, clean, overlaps, sentences} = require('../reader.js');
const {readFeed} = require('../feed.js');

function passages(md, item) {
  let section = 'README';
  const entries = [];
  const blocks = md.replace(/\r/g, '').replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^ {0,3}(\x60{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*$/gm, '\n')
    .replace(/^ {0,3}(?=[#>*-] )/gm,'\n').split(/\n\s*\n|(?=^#{1,6} )/m);
  for (const block of blocks) {
    if (block.length > 3200 || /^\s*(?:[>|<]|\x60{3}|~{3})/.test(block)) continue;
    if (/^#{1,6} /.test(block)) {
      const nl = block.indexOf('\n');
      section = block.split('\n')[0].replace(/^#+ /,'').slice(0,80);
      if (nl < 0) continue;
    }
    const text = clean(block.replace(/^#{1,6} .*\n/, '').replace(/^[-*+] +/,'')
      .replace(/!\[[^\]\n]*\]\([^)\n]*\)|<[^>\n]+>/g, '')
      .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g,'$1').replace(/\x60|\*\*|__/g, ''));
    if (/^(?:license|contribut|sponsor|install|quick ?start|getting started|troubleshoot|setup|support|致謝|贊助|安裝)/i.test(section)) continue;
    for (const row of sentences(text, section)) {
      if (/\b(?:npm|pnpm|npx|curl|pip|git clone|sudo|brew|press enter|click here)\b|--[\w-]+/i.test(row.text)) continue;
      if (row.text.length > 220 || /[|{}<>]|https?:|^\W*\d+\. /.test(row.text) ||
          !/[.!?。！？]$/.test(row.text)) continue;
      entries.push({...row, index:entries.length});
    }
    if (entries.length >= 80) break;
  }
  const visible = [item.desc, item.release?.desc];
  const rows = select(item, entries, visible);
  // Plain-language introductions may lack one of the specific evidence
  // patterns. Keep complete explanatory sentences, never unrelated commands.
  if (rows.length < 3) for (const {text,section} of entries) {
    if (/licen[cs]e|contribut|prerequisit|install|support|sponsor/i.test(section) ||
        !/\b(?:allows?|helps?|supports?|provides?|lets?|stores?|includes?|uses?|can|offers?|runs?)\b|提供|支援|可以|透過|通过|支持/i.test(text) ||
        /^(?:run |see |install |click |read |if |use |you can |please |step |npm |pip )/i.test(text) ||
        [...visible, ...rows.map(r=>r.text)].some(s => overlaps(s, text))) continue;
    if (rows.some(r=>r.label==='功能介紹')) break;
    rows.push({label:'功能介紹',text});
    if (rows.length === 3) break;
  }
  return rows.slice(0,3).map(({label,text}) => [label,text]);
}


async function collectReadmes(items, catalog, token, request = fetch) {
  const found = {};
  const due = items.filter(x=>catalog[x.id]?.repo !== x.title && x.readme?.date !== x.date);
  // Prioritize new projects. Bound both API usage and total collection time.
  due.sort((a,b)=>Number(!!a.readme) - Number(!!b.readme) || b.firstSeenAt - a.firstSeenAt);
  const deadline = Date.now() + 115000;
  const headers = {Accept:'application/vnd.github.raw+json'};
  if (token) headers.Authorization = 'Bearer '+token;
  for (const x of due.slice(0,125)) {
    if (Date.now() > deadline) break;
    try {
      const res = await request('https://api.github.com/repos/'+x.title+'/readme',
        {headers,redirect:'error',signal:AbortSignal.timeout(5500)});
      if ([403,429].includes(res.status)) break;
      if (!res.ok || Number(res.headers.get('content-length')) > 1000000) continue;
      const rows = passages((await res.text()).slice(0,60000), x);
      if (rows.length) found[x.id] = {repo:x.title,date:x.date,rows};
    } catch {
      // An inaccessible or renamed project must not stop the other sources.
    }
  }
  return found;
}

if (require.main === module) (async()=>{
  const feed = readFeed(JSON.parse(await fs.readFile('data/feed.json','utf8')));
  const catalog = require('../readme/zh-TW.json');
  const found = await collectReadmes(feed.sources.gh.items,catalog,process.env.GITHUB_TOKEN);
  await fs.writeFile('data/readmes.json',JSON.stringify(found));
  console.log('已取得新 README 摘錄',Object.keys(found).length);
})().catch(error=>{console.error(error.message);process.exitCode=1});
module.exports = {passages,collectReadmes};
