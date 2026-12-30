"""Extract visible article paragraphs from HTML without network or script execution."""
from collections import defaultdict
from dataclasses import dataclass
from html.parser import HTMLParser
import re
from urllib.parse import urlsplit


_VOID = set('area base br col embed hr img input link meta param source track wbr'.split())
_SKIP = set(('head title script style noscript template svg canvas iframe object nav header '
             'footer aside dialog form button textarea select figure figcaption pre video audio '
             'h1 h2 h3 h4 h5 h6 time').split())
_BLOCK = (_SKIP - {'svg', 'time', 'script', 'style', 'button', 'noscript'}) | set((
    'html body main article section div p blockquote ul ol li dl dt dd '
    'address details summary table tr td th hr').split())
_NOISE = re.compile(
    r'(?:^|[\s_-])(?:ads?|advert(?:isement|ising)?s?|sponsored|banner|breadcrumb[s]?|'
    r'byline|author|share|sharing|social|cookie[s]?|consent|newsletter|subscribe|'
    r'comment[s]?|disqus|sidebar|related|recommend(?:ed|ations?)|promo|pagination|'
    r'toolbar|navigation|navbar|menu|toc|footer|copyright|metadata|sr-only|visually-hidden)'
    r'(?:$|[\s_-])', re.I)
_GATE = re.compile(
    r'\b(?:subscribe|sign in|log in|register|become a member|create an account) '
    r'(?:now |for free )?to (?:read|continue|keep reading|unlock|access)|'
    r'\b(?:verify (?:that )?you(?: are|.re) (?:a )?human|checking your browser|'
    r'enable javascript and cookies to continue|complete the captcha|'
    r'this (?:post|article) is for (?:paid )?(?:subscribers|members) only)\b|'
    r'(?:訂閱|登入|注册|登錄|註冊)(?:即可|以|後|才能)(?:繼續)?閱讀', re.I)
_ERROR = re.compile(
    r'^(?:(?:error|http)\s*[: ]?\s*)?(?:40[01349]\b|429\b|50[0-9]\b|'
    r'(?:page )?not found\b|access denied|forbidden\b|bad gateway|just a moment|'
    r'service unavailable|internal server error|request blocked|captcha\b|'
    r'are you (?:a )?(?:human|robot)|attention required!|找不到網頁)', re.I)
_JUNK = re.compile(
    r'^(?:advertisement\b|sponsored (?:by|content)|all rights reserved|©|'
    r'(?:this (?:website|site)|we) use cookies|accept all cookies|'
    r'(?:sign up|subscribe)(?:\b|$)|follow us|share this|read (?:more|next)|'
    r'related (?:articles|stories)|skip to|last updated[: ]|https?://)', re.I)


@dataclass
class _Frame:
    tag: str
    skip: bool = False
    scope: tuple = (0, 0)
    link: bool = False


class _Reader(HTMLParser):
    def __init__(self, url):
        super().__init__()
        page = urlsplit(url)
        self.github = page.hostname in ('github.com', 'www.github.com')
        self.abstract = (page.hostname in ('arxiv.org', 'www.arxiv.org', 'export.arxiv.org')
                         and page.path.startswith('/abs/'))
        self.stack = [_Frame('')]
        self.groups = defaultdict(list)
        self.blocked = False
        self.parts = []
        self.link_chars = 0
        self.serial = 0
        self.title = []

    def handle_starttag(self, tag, attrs):
        a = {k: v or '' for k, v in attrs}
        identity = (a.get('class', '') + ' ' + a.get('id', '')).strip().lower()
        role = a.get('role', '').lower()
        if tag == 'meta':
            name = a.get('name', '').lower()
            value = a.get('content', '').lower()
            if name in ('robots', 'googlebot', 'bingbot', 'googlebot-news', 'aiinsighthub') and re.search(
                    r'\b(?:nosnippet|none|noindex|noai)\b|max-snippet\s*:\s*0\b', value):
                self.blocked = True
            if a.get('itemprop', '').lower() == 'isaccessibleforfree' and value == 'false':
                self.blocked = True
        if re.search(r'(?:^|\s)(?:paywall|captcha|g-recaptcha|h-captcha|cf-challenge|challenge-form)(?:$|[\s_-])', identity):
            self.blocked = True
        parent = self.stack[-1]
        if tag in _BLOCK and not parent.skip:
            self.flush()
        if tag in _VOID:
            if tag == 'br' and not parent.skip:
                self.parts.append(' ')
            return
        if len(self.stack) >= 256:
            raise ValueError('excessive HTML nesting')
        skip = (parent.skip or tag in _SKIP or 'hidden' in a or 'data-nosnippet' in a
                or a.get('aria-hidden', '').lower() == 'true'
                or role in ('navigation', 'banner', 'contentinfo', 'dialog', 'complementary')
                or (tag not in ('html', 'body', 'main', 'article') and role not in ('article', 'main')
                    and _NOISE.search(identity.replace('flex-wrap-footer', '')) is not None)
                or bool(re.search(r'(?:display\s*:\s*none|visibility\s*:\s*hidden)', a.get('style', ''), re.I)))
        rank = 0
        if self.abstract and tag == 'blockquote' and 'abstract' in identity.split():
            rank = 5
        elif self.github and ('markdown-body' in identity.split() or tag == 'article'):
            rank = 5
        elif tag == 'article' or role == 'article':
            rank = 3
        elif a.get('itemprop', '').lower() == 'articlebody' or re.search(
                r'\b(?:article|entry|post|story)[-_]?(?:body|content|text)\b', identity):
            rank = 2
        elif tag == 'main' or role == 'main':
            rank = 1
        scope = parent.scope
        if rank > scope[0]:
            self.serial += 1
            scope = (rank, self.serial)
        self.stack.append(_Frame(tag, skip, scope, parent.link or tag == 'a'))

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                if tag in _BLOCK and not self.stack[i].skip:
                    self.flush()
                del self.stack[i:]
                break

    def handle_data(self, data):
        frame = self.stack[-1]
        if frame.tag == 'title':
            self.title.append(data)
        if frame.tag == 'h1' and (_ERROR.search(data.strip()) or _GATE.search(data)):
            self.blocked = True
        if frame.tag == 'script' and re.search(
                r'"isAccessibleForFree"\s*:\s*"?false\b', data, re.I):
            self.blocked = True
        if frame.skip:
            return
        self.parts.append(data)
        if frame.link:
            self.link_chars += len(data.strip())

    def flush(self):
        text = ' '.join(''.join(self.parts).split())
        links = self.link_chars
        self.parts = []
        self.link_chars = 0
        if _GATE.search(text):
            self.blocked = True
        if self.abstract:
            text = re.sub(r'^Abstract\s*:\s*', '', text, flags=re.I)
        if (not 12 <= len(text) <= 12000 or links > len(text) * 0.65
                or _JUNK.search(text) or sum(c.isalpha() for c in text) < 8):
            return
        self.groups[self.stack[-1].scope].append(text)

    def result(self):
        self.flush()
        title = ' '.join(''.join(self.title).split())
        if self.blocked or _ERROR.search(title) or _GATE.search(title):
            return []
        minimum = 5 if self.abstract or self.github else 0
        choices = [(rank, sum(map(len, lines)), lines)
                   for (rank, _), lines in self.groups.items() if rank >= minimum]
        if not choices:
            return []
        lines = max(choices, key=lambda entry: entry[:2])[2]
        if _ERROR.search(lines[0]):
            return []
        out = []
        size = 0
        for line in dict.fromkeys(lines):
            if len(out) >= 80 or size + len(line) > 24000:
                break
            out.append(line)
            size += len(line)
        return out


def read_page(html: str, url: str):
    """Use a single article region, retaining inline text and whole paragraphs."""
    if not html or '<' not in html:
        return [], 'empty'
    try:
        reader = _Reader(url)
        reader.feed(html)
        reader.close()
        lines = reader.result()
        return lines, 'restricted' if reader.blocked else 'empty'
    except (ValueError, AssertionError):
        # Malformed declarations, character references or excessive nesting.
        return [], 'empty'


def extract(html: str, url: str) -> list[str]:
    return read_page(html, url)[0]
