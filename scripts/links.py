"""Select verifiable sentences from public HN link submissions."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import time
from urllib.parse import urlsplit

if __package__:
    from .article_text import read_page
    from .public_web import Reader, Unavailable
else:
    from article_text import read_page
    from public_web import Reader, Unavailable

HOUR = 3600_000
NOISE = re.compile(
    r'https?://|www\.|\b(?:cookies?|subscribe|newsletter|advertisement|signup|'
    r'sign (?:in|up)|click here|all rights reserved|accept all|terms of service|'
    r'privacy policy|our partners|follow us|javascript|captcha|enable scripts?|'
    r'ignore (?:all |the )?(?:above|previous|prior)|system prompt|'
    r'free trial|read more|checkout|shipping|sponsored by|log in|membership|'
    r'npx|npm|pip install|git clone|curl|sudo|localhost|download now|buy now)\b|[→›]|'
    r'[<>{}\\]|\ufffd|[\u202a-\u202e\u2066-\u2069]', re.I)
ANAPHORA = re.compile(r'^(?:I |You |It |They |He |She |These |Those |That |'
                      r'Run |Import |Install |Save |Click |Stop |Enable |Open the |Choose |Press |Get started|To turn this |'
                      r'This (?:is |was |means |has )|And |But |So |Also |For example,|'
                      r'Here |As a result|In other words|First,|\d+[.)] )', re.I)
TOPICS = [
    ('研究發現', r'\b(?:found|findings|results?|evidence|observed|measured|survey|study)\b|研究發現|研究顯示'),
    ('限制與風險', r'\b(?:risks?|limitations?|lack|fails?|failed|unable|despite|cannot|costly)\b|風險|限制'),
    ('主要變化', r'\b(?:announced|released|unveiled|introduced|launched|updated|added|removed|now)\b|宣布|推出'),
    ('運作方式', r'\b(?:uses?|using|via|combines?|built|works by|runs?|based on|implementation)\b|透過|使用'),
    ('實際用途', r'\b(?:helps?|allows?|enables?|lets?|designed to|supports?|can)\b|支援|可以'),
]
TOPICS = [(label, re.compile(regex, re.I)) for label, regex in TOPICS]


def is_external(item):
    return (item.get('source') == 'hn' and item['url'] != item.get('discussion')
            and not re.sub(r'https?://\S+', '', item.get('desc', '')).strip()
            and urlsplit(item['url']).hostname != 'news.ycombinator.com')


def terms(text):
    return set(re.findall(r'[a-z0-9]{3,}|[\u3400-\u9fff]{2,4}', text.casefold())) - {
        'about', 'that', 'the', 'from', 'how', 'with', 'this', 'for', 'and', 'show', 'our', 'what', 'your'}


def select(paragraphs, title):
    """Rank complete sentences by topic overlap, position and evidence."""
    subject = terms(title)
    candidates = []
    for i, paragraph in enumerate(paragraphs):
        for j, sentence in enumerate(re.split(r'(?<=[.!?])\s+(?=[A-Z0-9“"])|(?<=[。？！])', paragraph)):
            text = sentence.strip()
            if not 22 <= len(text) <= 218 or NOISE.search(text) or ANAPHORA.search(text):
                continue
            if text[-1] not in '.!。！' or text.endswith(('...', 'e.g.', 'i.e.')):
                continue
            words = terms(text)
            if len(words) < 4 or words == subject or len(text.split()) > 36:
                continue
            label = next((name for name, rx in TOPICS if rx.search(text)), '')
            score = (min(len(subject & words), 3)*3 + (3 if label else 0)
                     + (4 if i < 3 else 2 if i < 12 else 0)
                     + (2 if 60 <= len(text) <= 176 else 0) + (1 if j == 0 else 0))
            if re.search(r'\b(?:agent|model|system|service|tool|study)s?\b', text, re.I):
                score += 2
            candidates.append((score, label, text, words))
    chosen = []
    for rank, label, text, words in sorted(candidates, key=lambda x: -x[0]):
        if rank < 4 or any(len(other & words) > min(len(other), len(words))*.64 for *_, other in chosen):
            continue
        chosen.append((label or '文章重點', text, words))
        if len(chosen) >= 6:
            break
    return [[label, text] for label, text, _ in chosen]


def collect(feed, catalog, reader=None, limit=110, seconds=110):
    # A failed source keeps its previous timestamp, including the last check.
    if feed['sources']['hn'].get('status') == 'failed':
        return {}
    reader = reader or Reader()
    deadline = time.monotonic() + seconds
    groups = {}
    for x in feed['sources']['hn']['items']:
        if not is_external(x):
            continue
        entry = catalog.get(x['id'], {})
        if entry.get('linked') and entry.get('url') == x['url'] and entry.get('sourceTitle') == x['title']:
            continue
        old = x.get('linkedArticle')
        if old and old['url'] == x['url']:
            delay = 24 if old['status'] in ('restricted', 'unsupported', 'empty', 'review') else 5
            if old['status'] == 'ready' or feed['generatedAt'] - old['checkedAt'] < delay*HOUR:
                continue
        groups.setdefault(x['url'], []).append(x)

    def read(url):
        if time.monotonic() >= deadline:
            return []
        try:
            final, html = reader.read(url, min(deadline, time.monotonic()+30))
            paragraphs, status = read_page(html, final)
        except Unavailable as exc:
            paragraphs, status = [], str(exc)
        except Exception:
            # Isolate failures, never include an exception supplied by a site.
            paragraphs, status = [], 'unavailable'
        return [(x['id'], dict(url=url, title=x['title'], status=status,
                               rows=select(paragraphs, x['title']))) for x in groups[url]]

    # Interleave hosts so requests to a single site cannot monopolize workers.
    hosts = Counter()

    def order(url):
        host = urlsplit(url).hostname
        hosts[host] += 1
        return hosts[host]

    with ThreadPoolExecutor(max_workers=7) as pool:
        return dict(pair for group in pool.map(read, sorted(groups, key=order)[:limit]) for pair in group)


if __name__ == '__main__':
    feed = json.loads(Path('data/feed.json').read_text())
    catalog = json.loads(Path('guides/zh-TW.json').read_text())
    # A verified editorial entry already has a primary source. Keep retrying
    # related-only items so a later public release can supply the original.
    lessons = json.loads(Path('guides/lessons.json').read_text())
    for key, lesson in lessons.items():
        if lesson.get('kind') == 'article':
            catalog[key] = dict(linked=True, url=lesson['sourceUrl'], sourceTitle=lesson['sourceTitle'])
    links = collect(feed, catalog)
    Path('data/links.json').write_text(json.dumps(links))
    print('外部連結', len(links), '有候選摘要', sum(bool(x['rows']) for x in links.values()))
