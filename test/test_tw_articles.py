import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from scripts.tw_articles import enrich, excerpt, select, update


URL = 'https://technews.tw/2026/12/28/scan-robot/'
TITLE = '機器人學會翻轉商品，掃描條碼速度翻倍'
RESULT = '機器人先判斷商品的條碼位置再翻轉，每小時成功掃描的件數增加一倍。'
LIMIT = '測試未提供整體失敗率，無法判斷有多少件商品被送去人工處理。'
PAGE = f'<article><p>{RESULT}</p><p>{LIMIT}</p></article>'


def feed(size=1):
    return {'sources': {'tw': {'items': [
        dict(id=f'tw-{i:020x}', source='tw', title=TITLE, desc='機器人學會翻轉商品 […]',
             url=URL.replace('robot/', f'robot-{i}/'),
             hasBody=True, date='2026-12-28T00:00:00Z') for i in range(size)]}}}


class Reader:
    def __init__(self, redirect=None):
        self.calls = []
        self.redirect = redirect

    def read(self, url, deadline):
        self.calls.append(url)
        return self.redirect or url, PAGE


class TechNewsTest(unittest.TestCase):
    def test_selects_complete_sentences_in_original_order(self):
        page = f'''<article>
          <p>覺得文章有幫助，何不請我們喝杯咖啡。</p>
          <p hidden>測試機器人翻轉商品的能力提高四倍，這是隱藏文字。</p>
          <p>{RESULT}{LIMIT}句尾還在介紹機器人的其他應用 […]</p>
          <p>前面提過，機器人每小時可以增加五百次動作。</p>
          <p>延伸閱讀，這篇報導也在說機器人掃描商品條碼。</p>
          <p>機器人透過大量的訓練來處理不同的商品。</p>
        </article>'''
        self.assertEqual(excerpt(page, URL, TITLE), RESULT + LIMIT)

    def test_rejects_broken_quotes_noise_duplicates_and_long_text(self):
        self.assertEqual(select(['「' + RESULT, RESULT[:-1], TITLE + '。',
                                 RESULT * 4, '機器人' * 36 + '。'], TITLE), RESULT)
        self.assertEqual(select(['測試機器人的任務' * 7 + '。', RESULT, LIMIT], TITLE), RESULT + LIMIT)
        self.assertEqual(select(['今年有不少令人感動的故事值得我們一起回味。'], TITLE), '')

    def test_unrelated_number_cannot_win_on_evidence_alone(self):
        self.assertEqual(select(['研究顯示，鳳梨產量今年比去年提高百分之二十。'], TITLE), '')

    def test_rejects_restricted_and_unrelated_pages(self):
        for marker in ('<p>請訂閱後閱讀全文</p>', '<p>會員專屬內容</p>',
                       '<section class="paywall">', '<meta name="robots" content="noai">',
                       '<meta name="robots" content="max-snippet: 10">',
                       '<script type="application/ld+json">{"isAccessibleForFree":false}</script>'):
            with self.subTest(marker=marker):
                self.assertEqual(excerpt(marker + PAGE, URL, TITLE), '')
        self.assertEqual(excerpt(f'<main>{RESULT}</main>', URL, TITLE), '')
        hidden = f'<main><article hidden><p>{LIMIT}</p></article><p>{RESULT}</p></main>'
        self.assertEqual(excerpt(hidden, URL, TITLE), '')
        for url in ('https://example.org/elsewhere/', URL + 'other/'):
            self.assertEqual(enrich(feed(), {}, Reader(url)), 0)

    def test_only_clipped_uncurated_items_on_allowed_host(self):
        data = feed(9)
        rows = data['sources']['tw']['items']
        rows[0]['desc'] = RESULT + ' 後續 […]'
        rows[1]['desc'] = '沒有完整句但也沒有截斷標記'
        rows[2]['url'] = 'https://technews.tw.example.org/2026/12/28/news/'
        rows[3]['url'] = 'https://technews.tw/2026/12/28/t/?token=secret'
        rows[4]['source'] = 'hn'
        rows[5]['desc'] = '原來的開頭…'
        rows[6]['desc'] = '稍早專訪 [...]'
        rows[7]['desc'] = '有完整的一句！後面剪斷了…'
        original = [dict(row) for row in rows]
        reader = Reader()
        lessons = {rows[8]['id']: {'sourceUrl': rows[8]['url'], 'sourceTitle': TITLE}}
        self.assertEqual(enrich(data, lessons, reader), 2)
        self.assertEqual(reader.calls, [rows[5]['url'], rows[6]['url']])
        for i in (5, 6):
            original[i].update(desc=RESULT + LIMIT, hasBody=True)
        self.assertEqual(rows, original)
        self.assertEqual(enrich(data, lessons, reader), 0)
        lessons[rows[8]['id']]['sourceTitle'] = '舊標題'
        self.assertEqual(enrich(data, lessons, reader), 1)

    def test_limits_attempts_even_on_failure(self):
        class Offline(Reader):
            def read(self, url, deadline):
                self.calls.append(url)
                raise TimeoutError()

        reader = Offline()
        data = feed(20)
        self.assertEqual(enrich(data, {}, reader, seconds=0), 0)
        self.assertFalse(reader.calls)
        self.assertEqual(enrich(data, {}, reader), 0)
        self.assertEqual(len(reader.calls), 15)
        self.assertEqual(data, feed(20))

    def test_persists_only_excerpts_and_leaves_unmodified_feed_untouched(self):
        with TemporaryDirectory() as tmp:
            path, catalog = Path(tmp)/'feed.json', Path(tmp)/'lessons.json'
            original = json.dumps(feed(), indent=2)
            path.write_text(original)
            row = feed()['sources']['tw']['items'][0]
            catalog.write_text(json.dumps({row['id']: {'sourceTitle': TITLE, 'sourceUrl': row['url']}}))
            self.assertEqual(update(path, catalog, Reader()), 0)
            self.assertEqual(path.read_text(), original)
            catalog.write_text('{}')
            self.assertEqual(update(path, catalog, Reader()), 1)
            saved = json.loads(path.read_text())
            expected = feed()
            expected['sources']['tw']['items'][0]['desc'] = RESULT + LIMIT
            self.assertEqual(saved, expected)
            self.assertEqual(len(list(Path(tmp).iterdir())), 2)
