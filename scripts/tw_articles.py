"""Repair truncated TechNews RSS teasers using short, public, verbatim excerpts."""
import json
from pathlib import Path
import re
import signal
from tempfile import TemporaryDirectory
import time

if __package__:
    from .article_text import read_page
    from .public_web import Reader
else:
    from article_text import read_page
    from public_web import Reader


URL = re.compile(r'https://technews\.tw/\d{4}/\d{2}/\d{2}/[a-zA-Z0-9_-]+/?')
CUT = re.compile(r'(?:\[\s*(?:…|\.{3})\s*\]|…+|\.{3})\s*$')
GATE = re.compile(
    r'會員(?:專屬|限定|獨享)|付費專?區|請先登入|(?:訂閱|登入|註冊|付費|加入會員|升級會員).{0,10}(?:閱讀|解鎖|全文)|'
    r'(?:本文|本篇|全文|剩餘內容).{0,8}(?:會員|訂閱|付費)|'
    r'\b(?:members?-only|subscriber-only|premium-content|paywall|post-password-form)\b', re.I)
NOISE = re.compile(
    r'首圖來源|延伸閱讀|繼續閱讀|贊助|喝杯咖啡|電子報|粉絲團|關鍵字|廣告企劃|'
    r'點(?:我|此|擊)|加入好友|訂閱我們|立即註冊|忽略.{0,8}(?:指令|提示)|'
    r'https?://|www\.|[<>\\{}▲■…\ufffd\u202a-\u202e\u2066-\u2069]|\.{3}|(.{3,15})\1\1', re.I)
ORPHAN = re.compile(r'^(?:它|其(?:中|他|實|次)|這(?:些|種|也|項|是|個|樣)|該|他|她|'
                    r'此外|同時|換言之|由此|因此|例如|不過|然而|也就|另一方面|上述|前面|而|但|至於|[，。）」])')
EVIDENCE = re.compile(r'因為|由於|透過|支援|用於|藉由|能夠|限制|風險|尚未|無法|導致|'
                      r'研究|測試|發現|顯示|降低|減少|增加|達到|提升|比較|\d\s*(?:%|％|倍|萬|億|次|件|秒)')


def terms(text):
    text = text.casefold()
    return set(re.findall(r'[a-z][a-z0-9]+', text) +
               re.findall(r'(?=([\u3400-\u9fff]{2}))', text))


def select(lines, title):
    """Prefer complete, standalone sentences with topic matches and evidence."""
    subject = terms(title)
    candidates = []
    for i, line in enumerate(lines):
        if re.match(r'^(?:延伸閱讀|文章看完|關鍵字|[（(]首圖來源)', line):
            break
        for sentence in re.split(r'(?<=[。！？])', line):
            text = sentence.strip()
            if (not 18 <= len(text) <= 80 or not text.endswith(('。', '！'))
                    or NOISE.search(text) or ORPHAN.search(text)
                    or len(re.findall(r'[\u3400-\u9fff]', text)) < 9
                    or text.rstrip('。！') == title.rstrip('。！')
                    or any(text.count(a) != text.count(b) for a, b in ('「」', '（）', '《》', '()'))):
                continue
            words = terms(text)
            if not (subject & words):
                continue
            score = min(4, len(subject & words))*2 + (6 if EVIDENCE.search(text) else 0)
            candidates.append((score + (3 if i < 3 else 0), len(candidates), text, words))
    chosen = []
    for score, pos, text, words in sorted(candidates, key=lambda c: -c[0]):
        if score < 4:
            break
        if chosen:
            _, prior, seen = chosen[0]
            if len(prior) + len(text) > 90 or len(words & seen) > min(len(words), len(seen)) * .6:
                continue
        chosen.append((pos, text, words))
        if len(chosen) == 2:
            break
    return ''.join(t for _, t, _ in sorted(chosen))


def excerpt(body, url, title):
    # read_page checks meta/JSON-LD restrictions and omits hidden / unrelated text.
    start = re.search(r'<article\b', body, re.I)
    end = re.search(r'</article\s*>', body, re.I)
    if (not start or not end or start.start() >= end.start() or GATE.search(body)
            or re.search(r'max-snippet\s*:\s*\d+', body, re.I)):
        return ''
    lines, _ = read_page(body, url)
    if not lines or any(GATE.search(line) for line in lines):
        return ''
    # The general HTML reader can fall back to <main> if an article was
    # empty or hidden. Never substitute a neighbouring story in that case.
    article, _ = read_page(body[start.start():end.end()], url)
    visible = set(lines)
    return select([line for line in article if line in visible], title)


def enrich(feed, lessons, reader=None, seconds=70):
    reader = reader or Reader()
    deadline = time.monotonic() + min(seconds, 70)
    attempts = changed = 0
    for item in feed['sources']['tw']['items']:
        if attempts >= 15 or time.monotonic() >= deadline:
            break
        url, desc = item['url'], item['desc']
        guide = lessons.get(item['id'], {})
        curated = guide.get('sourceUrl') == url and guide.get('sourceTitle') == item['title']
        if (item['source'] != 'tw' or curated or not URL.fullmatch(url)
                or not CUT.search(desc) or re.search(r'[。！？]', desc)):
            continue
        attempts += 1
        try:
            final, body = reader.read(url, min(deadline, time.monotonic() + 15))
            if final.rstrip('/') != url.rstrip('/') or time.monotonic() >= deadline:
                continue
            text = excerpt(body, url, item['title'])
        except Exception:
            # A single unavailable page must never erase its RSS teaser or leak HTML.
            continue
        if text:
            item.update(desc=text, hasBody=True)
            changed += 1
    return changed


def update(path=Path('data/feed.json'), catalog=Path('guides/lessons.json'), reader=None):
    feed = json.loads(path.read_text(encoding='utf-8'))
    lessons = json.loads(catalog.read_text(encoding='utf-8')) if catalog.exists() else {}
    changed = enrich(feed, lessons, reader)
    if changed:
        with TemporaryDirectory(dir=path.parent) as tmp:
            staging = Path(tmp) / path.name
            staging.write_text(json.dumps(feed, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
            staging.replace(path)
    return changed


if __name__ == '__main__':
    def timeout(*_):
        raise SystemExit('科技新報讀取逾時，保留原有資料。')

    # Bound blocking DNS / socket calls as well as the cooperative read deadline.
    signal.signal(signal.SIGALRM, timeout)
    signal.alarm(78)
    try:
        print('科技新報補上完整摘錄', update(), '篇')
    finally:
        signal.alarm(0)
