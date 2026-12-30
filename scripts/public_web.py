"""Small, credential-free HTTPS reader for untrusted public HN links."""
import http.client
from html import escape
import ipaddress
import re
import socket
import ssl
import threading
import time
import zlib
from urllib.parse import quote, urljoin, urlsplit, urlunsplit

from protego import Protego

BOT = 'AIInsightHub'
USER_AGENT = BOT + '/1.0 (+https://github.com/Vress0/ai-insight-hub)'
TLS = ssl.create_default_context()
MAX_BODY = 2_500_000
REDIRECTS = {301, 302, 303, 307, 308}
BLOCK = re.compile(r'\b(?:none|nosnippet|noindex|noai)\b|max-snippet\s*:\s*0\b', re.I)


class Unavailable(Exception):
    """A fixed status code, never a remote error message."""


def target(url):
    if len(url) > 2048 or re.search(r'[\x00-\x20\\\x7f]', url):
        raise Unavailable('unsupported')
    p = urlsplit(url)
    if p.scheme not in ('https', 'http') or p.username is not None or p.port not in (443, None):
        raise Unavailable('unsupported')
    host = (p.hostname or '').encode('idna').decode().lower().rstrip('.')
    if not re.fullmatch(r'(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,63}', host) or host.endswith(
            ('.internal', '.localhost', '.local', '.home.arpa', '.onion', '.test')):
        raise Unavailable('unsupported')
    if re.search(r'(?i)(?:^|&)(?:token|access_token|authorization|password|api[_-]?key|signature|x-amz-[^=]*)=', p.query):
        raise Unavailable('unsupported')
    # Upgrade legacy http links, never downgrade or follow non-HTTPS schemes.
    return urlunsplit(('https', host, quote(p.path or '/', safe="/%:@!$&'()*+,;=-._~"),
                       quote(p.query, safe="/?%:@!$&'()*+,;=-._~"), ''))


def resolve(host):
    records = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    addresses = [ipaddress.ip_address(r[4][0]) for r in records]
    if not addresses or any(not a.is_global or a.is_multicast or a.is_reserved or
                            (a.version == 6 and (a.ipv4_mapped or a.sixtofour or a.teredo))
                            for a in addresses):
        raise Unavailable('unsupported')
    return str(min(addresses, key=lambda a: a.version))


class PinnedConnection(http.client.HTTPSConnection):
    def connect(self):
        # Connect only to the checked address. Preserve the hostname for SNI,
        # verification and Host. No proxy, cookie jar, auth, script or subresource.
        address = resolve(self.host)
        sock = socket.create_connection((address, 443), self.timeout)
        try:
            self.sock = self._context.wrap_socket(sock, server_hostname=self.host)
        except Exception:
            sock.close()
            raise


def request(url, deadline, robots=False):
    p = urlsplit(url)
    limit = 525000 if robots else MAX_BODY
    conn = PinnedConnection(p.hostname, timeout=max(.1, min(7, deadline-time.monotonic())), context=TLS)
    try:
        path = p.path + ('?' + p.query if p.query else '')
        conn.request('GET', path, headers={'User-Agent': USER_AGENT, 'Accept-Encoding': 'gzip',
                     'Accept': 'text/plain,*/*;q=0.1' if robots else 'text/html,application/xhtml+xml,text/plain;q=0.8'})
        r = conn.getresponse()
        if r.status in REDIRECTS and r.headers.get('Location'):
            return target(urljoin(url, r.headers['Location'])), ''
        if robots and r.status in (404, 410):
            return None, ''
        if r.status != 200:
            raise Unavailable('restricted' if r.status in (401, 402, 403, 451) else 'unavailable')
        if not robots:
            if r.headers.get_content_type() not in ('text/html', 'application/xhtml+xml', 'text/plain'):
                raise Unavailable('unsupported')
            if BLOCK.search(','.join(r.headers.get_all('X-Robots-Tag', []))):
                raise Unavailable('restricted')
        if r.length is not None and r.length > limit:
            raise Unavailable('oversize')
        encoding = r.headers.get('Content-Encoding', 'identity').lower()
        if encoding not in ('gzip', 'identity'):
            raise Unavailable('unsupported')
        inflater = zlib.decompressobj(16 + zlib.MAX_WBITS) if encoding == 'gzip' else None
        size, expected = 0, r.length
        data = bytearray()
        while time.monotonic() < deadline:
            chunk = r.read1(65536)
            if not chunk:
                if expected is not None and size != expected:
                    raise Unavailable('unavailable')
                if inflater and (not inflater.eof or inflater.unused_data):
                    raise Unavailable('unavailable')
                charset = r.headers.get_content_charset()
                if charset not in ('utf-8', 'gb18030', 'gbk', 'big5', 'iso-8859-1', 'windows-1252'):
                    charset = 'utf-8'
                text = data.decode(charset, 'replace')
                if not robots and r.headers.get_content_type() == 'text/plain':
                    text = '<article><p>' + escape(text).replace('\n\n', '</p><p>') + '</p></article>'
                return None, text
            size += len(chunk)
            if size > limit:
                raise Unavailable('oversize')
            data.extend(inflater.decompress(chunk, limit+1-len(data)) if inflater else chunk)
            if len(data) > limit:
                raise Unavailable('oversize')
        raise Unavailable('unavailable')
    finally:
        conn.close()


class Reader:
    def __init__(self):
        self.locks = {}
        self.rules = {}
        self.earliest = {}
        self.guard = threading.Lock()

    def policy(self, host, deadline):
        if host not in self.rules:
            self.rules[host] = None  # fail closed, including on timeouts
            url = 'https://' + host + '/robots.txt'
            for _ in range(4):
                url, body = request(url, deadline, robots=True)
                if not url:
                    if re.search(r'<(?:html|!doctype)\b', body[:256], re.I):
                        raise Unavailable('restricted')
                    self.rules[host] = Protego.parse(body)
                    break
        return self.rules[host]

    def read(self, original, deadline):
        url = target(original)
        for _ in range(5):
            host = urlsplit(url).hostname
            with self.guard:
                lock = self.locks.setdefault(host, threading.Lock())
            with lock:
                if time.monotonic() >= deadline:
                    break
                policy = self.policy(host, deadline)
                if policy is None or not policy.can_fetch(url, BOT):
                    raise Unavailable('restricted')
                delay = max(.8, policy.crawl_delay(BOT) or 0)
                wait = self.earliest.get(host, 0) - time.monotonic()
                if wait > 0:
                    if time.monotonic() + wait >= deadline:
                        break
                    time.sleep(wait)
                self.earliest[host] = time.monotonic() + delay
                redirect, html = request(url, deadline)
                if not redirect:
                    return url, html
                url = redirect
        raise Unavailable('unavailable')
