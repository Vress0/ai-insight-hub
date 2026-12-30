"""Offline contract tests for the public article reader."""
from email.message import Message
import gzip
from io import BytesIO
import socket
import unittest
from unittest.mock import Mock, patch

from scripts import public_web as web


HOST = 'example.org'
URL = 'https://example.org/posts/one'
ROBOTS = 'https://example.org/robots.txt'
DEADLINE = 30


def response(body=b'', status=200, content_type='text/html', **headers):
    """Use the same case-insensitive, multi-value headers as an HTTP response."""
    result = Mock(status=status, length=len(body), headers=Message())
    result.headers['Content-Type'] = content_type
    for key, value in headers.items():
        result.headers[key.replace('_', '-')] = value
    result.read1.side_effect = BytesIO(body).read1
    return result


class OfflineTest(unittest.TestCase):
    def setUp(self):
        # Even a missing mock must never cause a real DNS lookup or connection.
        self.dns = self.enterContext(patch.object(socket, 'getaddrinfo',
                                                  side_effect=AssertionError('unexpected DNS')))
        self.dial = self.enterContext(patch.object(socket, 'create_connection',
                                                   side_effect=AssertionError('unexpected socket')))
        self.clock = self.enterContext(patch.object(web, 'time'))
        self.clock.monotonic.return_value = 10


class PublicTargetTest(OfflineTest):
    def test_normalize_url(self):
        self.assertEqual(web.target('http://EXAMPLE.ORG.:443/posts/one#comments'), URL)
        self.assertEqual(web.target('https://example.org'), 'https://example.org/')
        self.assertEqual(web.target('https://example.org/文?a=b&n=%23'),
                         'https://example.org/%E6%96%87?a=b&n=%23')

    def test_reject_nonpublic_or_credentialed_links_before_dns(self):
        for url in (
            'file:///story', 'ftp://example.org/file', '//example.org/article',
            'https://localhost', 'https://example.local/', 'https://host.internal/',
            'https://127.0.0.1/', 'https://[::1]/', 'https://example.org:8080/',
            'https://user:pass@example.org/', URL + '?access_token=example',
            URL + '?page=1&API-Key=example', URL + '?X-Amz-Signature=example',
            URL + '\n', URL + ' bad', URL + '\\bad', URL + 'x' * 2048,
        ):
            with self.subTest(url=url[:80]), self.assertRaisesRegex(web.Unavailable, '^unsupported$'):
                web.target(url)
        self.dns.assert_not_called()

    def records(self, *ips):
        self.dns.side_effect = None
        self.dns.return_value = [
            (socket.AF_INET6 if ':' in address else socket.AF_INET,
             socket.SOCK_STREAM, 0, '', (address, 443))
            for address in ips
        ]

    def test_all_resolved_addresses_must_be_public(self):
        self.records()
        with self.assertRaises(web.Unavailable):
            web.resolve(HOST)
        for ip in ('127.0.0.1', '192.168.1.2', '169.254.0.2', '100.64.0.1',
                   '224.0.0.1', '::1', 'fc00::1', 'fe80::1', 'ff02::1', '::ffff:8.8.8.8'):
            with self.subTest(address=ip):
                self.records('8.8.8.8', ip)
                with self.assertRaises(web.Unavailable):
                    web.resolve(HOST)
        self.dial.assert_not_called()

    def test_tls_uses_validated_address_with_original_hostname(self):
        self.records('2606:4700:4700::1111')
        self.dial.side_effect = None
        connection = web.PinnedConnection(HOST, timeout=4, context=web.TLS)
        with patch.object(web.TLS, 'wrap_socket') as wrap:
            connection.connect()
            self.dns.assert_called_once_with(HOST, 443, type=socket.SOCK_STREAM)
            self.dial.assert_called_once_with(('2606:4700:4700::1111', 443), 4)
            wrap.assert_called_once_with(self.dial.return_value, server_hostname=HOST)
            self.assertIs(connection.sock, wrap.return_value)
        connection.close()

    def test_failed_tls_handshake_closes_socket(self):
        self.records('8.8.8.8')
        self.dial.side_effect = None
        connection = web.PinnedConnection(HOST, timeout=4, context=web.TLS)
        with patch.object(web.TLS, 'wrap_socket', side_effect=web.ssl.SSLError('handshake')):
            with self.assertRaises(web.ssl.SSLError):
                connection.connect()
        self.dial.return_value.close.assert_called_once()


class ResponseTest(OfflineTest):
    def setUp(self):
        super().setUp()
        self.connection = self.enterContext(patch.object(web, 'PinnedConnection')).return_value

    def fetch(self, reply, robots=False):
        self.connection.getresponse.return_value = reply
        self.connection.close.reset_mock()
        try:
            return web.request(ROBOTS if robots else URL, DEADLINE, robots=robots)
        finally:
            self.connection.close.assert_called_once()

    def test_incomplete_or_concatenated_streams_must_not_truncate_robots(self):
        first = gzip.compress(b'User-agent: *')
        incomplete = response(b'User-agent: *')
        incomplete.length += 10
        for reply in (incomplete, response(first + gzip.compress(b'Disallow: /'), Content_Encoding='gzip')):
            with self.assertRaises(web.Unavailable):
                self.fetch(reply, robots=True)

    def test_get_has_no_credentials_or_cookies(self):
        reply = response('公開資料'.encode('big5'), content_type='text/plain; charset=big5')
        self.assertEqual(self.fetch(reply), (None, '<article><p>公開資料</p></article>'))
        args, kwargs = self.connection.request.call_args
        self.assertEqual(args, ('GET', '/posts/one'))
        headers = {k.lower(): v for k, v in kwargs['headers'].items()}
        self.assertEqual(headers['user-agent'], web.USER_AGENT)
        self.assertTrue({'authorization', 'cookie', 'proxy-authorization'}.isdisjoint(headers))

    def test_relative_redirect_and_target_validation(self):
        for code in (301, 302, 303, 307, 308):
            with self.subTest(status=code):
                reply = response(status=code, Location='../new#section')
                self.assertEqual(self.fetch(reply), ('https://example.org/new', ''))
                reply.read1.assert_not_called()
        for location in ('https://localhost/private', '//127.0.0.1/', '/?token=example'):
            with self.subTest(location=location), self.assertRaises(web.Unavailable):
                self.fetch(response(status=302, Location=location))

    def test_denied_and_error_pages_are_not_read(self):
        for status in (401, 402, 403, 451, 404, 410, 429, 500, 503, 302, 206):
            expected = 'restricted' if status in (401, 402, 403, 451) else 'unavailable'
            reply = response(b'<p>Not available</p>', status=status)
            with self.subTest(status=status), self.assertRaisesRegex(web.Unavailable, '^' + expected + '$'):
                self.fetch(reply)
            reply.read1.assert_not_called()

    def test_unsupported_format_or_restricted_reuse(self):
        for reply in (response(content_type='application/pdf'), response(Content_Encoding='br')):
            with self.assertRaisesRegex(web.Unavailable, '^unsupported$'):
                self.fetch(reply)
        for tag in ('noindex', 'none', 'NOAI', 'googlebot: nosnippet', 'max-snippet: 0'):
            reply = response(X_Robots_Tag='follow')
            reply.headers['x-robots-tag'] = tag
            with self.subTest(tag=tag), self.assertRaisesRegex(web.Unavailable, '^restricted$'):
                self.fetch(reply)
            reply.read1.assert_not_called()

    def test_known_and_streamed_size_limits(self):
        with patch.object(web, 'MAX_BODY', 64):
            for length in (None, 65):
                reply = response(b'a' * 65)
                reply.length = length
                with self.subTest(length=length), self.assertRaisesRegex(web.Unavailable, '^oversize$'):
                    self.fetch(reply)
                if length is not None:
                    reply.read1.assert_not_called()
            self.assertEqual(self.fetch(response(b'a' * 64)), (None, 'a' * 64))

    def test_gzip_limits_and_incomplete_stream(self):
        with patch.object(web, 'MAX_BODY', 128):
            data = gzip.compress(b'a' * 128)
            self.assertEqual(self.fetch(response(data, Content_Encoding='gzip')), (None, 'a' * 128))
            with self.assertRaisesRegex(web.Unavailable, '^oversize$'):
                self.fetch(response(gzip.compress(b'a' * 4096), Content_Encoding='gzip'))
            with self.assertRaisesRegex(web.Unavailable, '^unavailable$'):
                self.fetch(response(data[:-3], Content_Encoding='gzip'))

    def test_robots_http_policy_and_separate_size_limit(self):
        for code in (404, 410):
            self.assertEqual(self.fetch(response(status=code), robots=True), (None, ''))
        for code in (403, 429, 500):
            with self.subTest(code=code), self.assertRaises(web.Unavailable):
                self.fetch(response(status=code), robots=True)
        with self.assertRaisesRegex(web.Unavailable, '^oversize$'):
            self.fetch(response(gzip.compress(b'a' * 530_000), Content_Encoding='gzip'), robots=True)


class ReaderTest(OfflineTest):
    def setUp(self):
        super().setUp()
        self.request = self.enterContext(patch.object(web, 'request'))
        self.reader = web.Reader()

    def test_disallowed_path_never_fetched_and_rules_cached(self):
        self.request.return_value = (None, 'User-agent: *\nDisallow: /posts/')
        for _ in range(2):
            with self.assertRaisesRegex(web.Unavailable, '^restricted$'):
                self.reader.read(URL, DEADLINE)
        self.request.assert_called_once_with(ROBOTS, DEADLINE, robots=True)

    def test_robots_redirect_and_per_host_delay(self):
        redirect = 'https://example.org/policy.txt'
        self.request.side_effect = [
            (redirect, ''), (None, f'User-agent: {web.BOT}\nCrawl-delay: 3\nAllow: /'),
            (None, 'First article'), (None, 'Second article'),
        ]
        self.assertEqual(self.reader.read(URL, DEADLINE), (URL, 'First article'))
        self.assertEqual(self.reader.read(URL, DEADLINE), (URL, 'Second article'))
        self.request.assert_any_call(redirect, DEADLINE, robots=True)
        self.clock.sleep.assert_called_once_with(3)

    def test_destination_robots_checked_on_cross_host_redirect(self):
        self.request.side_effect = [(None, ''), ('https://example.net/blocked', ''),
                                    (None, 'User-agent: *\nDisallow: /blocked')]
        with self.assertRaisesRegex(web.Unavailable, '^restricted$'):
            self.reader.read(URL, DEADLINE)
        self.request.assert_called_with('https://example.net/robots.txt', DEADLINE, robots=True)
        self.assertEqual(self.request.call_count, 3)

    def test_redirect_to_blocked_path_on_same_host(self):
        self.request.side_effect = [
            (None, 'User-agent: *\nDisallow: /blocked'),
            ('https://example.org/blocked', ''),
        ]
        with self.assertRaisesRegex(web.Unavailable, '^restricted$'):
            self.reader.read(URL, DEADLINE)
        self.assertEqual(self.request.call_count, 2)

    def test_crawl_delay_must_fit_in_remaining_time(self):
        self.request.side_effect = [(None, 'User-agent: *\nCrawl-delay: 60'), (None, 'First article')]
        self.reader.read(URL, DEADLINE)
        with self.assertRaises(web.Unavailable):
            self.reader.read(URL, DEADLINE)
        self.clock.sleep.assert_not_called()
        self.assertEqual(self.request.call_count, 2)

    def test_policy_failure_keeps_host_closed(self):
        for error in (web.Unavailable('unavailable'), (None, '<!doctype html><p>Sign in</p>')):
            with self.subTest(error=error):
                reader = web.Reader()
                self.request.reset_mock()
                self.request.side_effect = [error]
                for _ in range(2):
                    with self.assertRaises(web.Unavailable):
                        reader.read(URL, DEADLINE)
                self.request.assert_called_once_with(ROBOTS, DEADLINE, robots=True)

    def test_redirect_loop_and_deadline_are_bounded(self):
        with self.assertRaises(web.Unavailable):
            self.reader.read(URL, 9)
        self.request.assert_not_called()
        self.request.side_effect = [(None, '')] + [(URL, '')] * 5
        with self.assertRaisesRegex(web.Unavailable, '^unavailable$'):
            self.reader.read(URL, DEADLINE)
        self.assertEqual(self.request.call_count, 6)
