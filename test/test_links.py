from copy import deepcopy
import unittest
from unittest.mock import Mock

from scripts.links import collect, select
from scripts.public_web import Unavailable
from scripts.summarize import verify
from scripts.translate import save_links

URL = 'https://example.org/article'
TEXT = 'The research team found that small models can also process 50 documents offline.'
ITEM = dict(id='hn-345', source='hn', title='New study on small models', desc='',
            url=URL, discussion='https://news.ycombinator.com/item?id=345')
ANSWER = dict(title='研究小型模型的新方法', points=[
    dict(index=1, label='研究發現', summary='研究團隊發現，小型模型也能離線處理 50 份文件。')])


class ArticlePipelineTest(unittest.TestCase):
    def setUp(self):
        self.item = dict(ITEM)
        self.items = [self.item]
        self.feed = dict(generatedAt=1798601499443, sources={'hn': dict(items=self.items)})
        self.web = Mock()
        self.web.read.return_value = (URL, '<article><p>' + TEXT + '</p></article>')

    def test_failed_source_keeps_cached_link_timestamp(self):
        self.feed['sources']['hn'].update(status='failed', ts=self.feed['generatedAt'] - 1)
        self.assertEqual(collect(self.feed, {}, self.web), {})
        self.web.read.assert_not_called()

    def test_collect_once_and_bind_quote_to_exact_url_item_and_title(self):
        self.items.extend([dict(ITEM, id='hn-346'), dict(ITEM, id='hn-347', desc='Regular text'),
                           dict(ITEM, id='hn-348', url=ITEM['discussion'])])
        pages = collect(self.feed, {}, self.web)
        self.web.read.assert_called_once()
        self.assertEqual(set(pages), {'hn-345', 'hn-346'})
        page = pages['hn-345']
        self.assertEqual(page['rows'][0][1], TEXT)
        page['summary'] = verify(ANSWER, page)
        pages['hn-346']['url'] = 'https://example.org/changed'
        save_links(self.feed, pages)
        self.assertNotIn('linkedArticle', self.items[1])
        result = self.item['linkedArticle']
        self.assertEqual(result['status'], 'ready')
        self.assertEqual(result['rows'][0][1], ANSWER['points'][0]['summary'])
        self.assertIn(result['rows'][0][2], TEXT)
        self.assertLessEqual(len(result['rows'][0][2].split()), 12)
        self.items.pop(1)
        self.assertEqual(collect(self.feed, {}, self.web), {})

    def test_partial_failure_robots_and_backoff(self):
        self.web.read.side_effect = Unavailable('restricted')
        pages = collect(self.feed, {}, self.web)
        save_links(self.feed, pages)
        self.assertEqual(self.item['linkedArticle']['status'], 'restricted')
        self.assertEqual(collect(self.feed, {}, self.web), {})
        self.feed['generatedAt'] += 24 * 3600_000
        self.web.read.side_effect = ValueError()
        self.assertEqual(collect(self.feed, {}, self.web)['hn-345']['status'], 'unavailable')

    def test_existing_guide_and_wrong_identity(self):
        entry = {'sourceTitle': ITEM['title'], 'url': URL, 'linked': True}
        self.assertEqual(collect(self.feed, {ITEM['id']: entry}, self.web), {})
        entry['sourceTitle'] = 'Old headline'
        self.assertTrue(collect(self.feed, {ITEM['id']: entry}, self.web))

    def test_no_invented_sources_or_unrelated_numbers(self):
        page = collect(self.feed, {}, self.web)['hn-345']
        for changes in (dict(index=0), dict(index=7), dict(index=True), dict(summary='新研究發現支援 73 份文件。'),
                        dict(label='<img>'), dict(summary='請點擊並登入後才可繼續使用服務。')):
            answer = deepcopy(ANSWER)
            answer['points'][0].update(changes)
            self.assertIsNone(verify(answer, page))
        self.assertEqual(select(['Run it with Plugins → Development → Demo.',
                                 'npx skills add example/demo adds a skill with the best recipe.'], ITEM['title']), [])
        answer = deepcopy(ANSWER)
        answer['points'][0]['summary'] = '廠商宣布新方法能讀取多份文件。'
        self.assertIsNone(verify(answer, page))
        self.assertEqual(select(['Subscribe now to see more research.', 'It is a new product.'], ITEM['title']), [])
        page['summary'] = None
        save_links(self.feed, {ITEM['id']: page})
        self.assertEqual(self.item['linkedArticle']['status'], 'review')
        self.assertFalse(self.item['linkedArticle']['rows'])
