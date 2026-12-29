// Release excerpts from the feed may have lost their line breaks. Only emit
// known formatting tags; source HTML, images and link targets stay inert.
(() => {
  'use strict';

  const entities = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};
  const escape = value => value.replace(/[&<>"']/g, c => entities[c]);

  function render(text) {
    if (typeof text !== 'string' || !text.trim()) return '';
    const code = [];
    // Protect code before looking for bullets and emphasis. Strip input
    // sentinels first, so only this pass can create a reference to a slot.
    const source = text.replace(/\0/g, '').replace(/\r\n?/g, '\n')
      .replace(/```([\s\S]*?)(?:```|$)|`([^`\n]+)(?:`|(?=\n|$))/g, (_, block, span) => {
        const fenced = block !== undefined;
        const body = fenced ? block.replace(/^(?:[\w.+-]+\n|(?:json|js|ts|sh|bash|python|yaml) )/, '') : span;
        const html = '<code>' + escape(body.trim()) + '</code>';
        const index = code.push(fenced ? '<pre tabindex="0">' + html + '</pre>' : html) - 1;
        const token = '\0' + index + '\0';
        return fenced ? '\n' + token + '\n' : token;
      })
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/!?\[([^\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, '$1')
      .replace(/[ \t]+(?=#{1,6}\s)/g, '\n');

    function inline(value) {
      return escape(value)
        .replace(/\*\*([^*]+?)(?:\*\*|(?=…$))/g, '<strong>$1</strong>')
        .replace(/\0(\d+)\0/g, (_, index) => code[index]);
    }

    const html = [];
    let list = false;
    for (const raw of source.split('\n')) {
      const line = raw.trim();
      if (!line) continue;
      const marked = /^(?:#{1,6}|[-+*])\s/.test(line);
      // Do not interpret ordinary dashes and arithmetic in prose as bullets.
      const breaks = marked ? /[ \t]+(?=[-+*]\s+\S)/g : /(?<=[.!?:。！？：])[ \t]+(?=[-+*]\s+\S)/g;
      for (const part of line.split(breaks)) {
        const bullet = /^[-+*]\s+/.exec(part);
        if (list && !bullet) html.push('</ul>');
        if (!list && bullet) html.push('<ul>');
        list = !!bullet;
        if (bullet) {
          html.push('<li>' + inline(part.slice(bullet[0].length)) + '</li>');
          continue;
        }
        const heading = /^#{1,6}\s+(.+)/.exec(part);
        if (heading) {
          // Recover a paragraph after a heading when a version, a PR
          // reference or a lead-in gives us a plausible sentence boundary.
          const title = heading[1];
          const split = title.search(/ (?=v?\d+\.\d+\.\d+ [a-z])|(?<=\)) (?=[A-Z])| (?=For [a-z].+:$)/);
          if (split >= 0 || title.length <= 100) {
            html.push('<h3>' + inline(split < 0 ? title : title.slice(0, split)) + '</h3>');
            if (split >= 0) html.push('<p>' + inline(title.slice(split + 1)) + '</p>');
            continue;
          }
        }
        const body = inline(heading ? heading[1] : part);
        html.push(body.startsWith('<pre ') ? body : '<p>' + body + '</p>');
      }
    }
    if (list) html.push('</ul>');
    return html.join('');
  }

  const api = {render};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.InsightRelease = api;
})();
