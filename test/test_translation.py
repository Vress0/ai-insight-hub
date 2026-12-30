import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from scripts import translate


class TranslationTest(unittest.TestCase):
    def test_passages_keep_sources_and_skip_untranslated_comments(self):
        item = dict(id='hn-123', title='Story', url='https://example.com', comments=3)
        feed = dict(sources={'hn': dict(items=[item])})
        text = 'We built a tool for managing multiple conversations.'
        sample = dict(title=item['title'], url=item['url'], rows=[['用途', text]],
                      comments=[dict(id='45', author='A', text='This works well for my team.'),
                                dict(id='46', author='B', text='https://example.com')])
        work = {}
        pending = translate.queue_passages(feed, {'hn-123': sample}, work, str)
        self.assertEqual(len(work), 2)
        for source, fields in work.items():
            for row, field in fields:
                row[field] = '這套工具能管理多段對話。' if source == text else '很適合我們團隊。'
        translate.save_passages(pending)
        self.assertEqual(item['passages']['rows'][0][2], text)
        self.assertEqual(item['passages']['comments'], [dict(sample['comments'][0], zh='很適合我們團隊。')])
        sample['title'] = 'Another story'
        self.assertEqual(translate.queue_passages(feed, {'hn-123': sample}, {}, str), [])

    def test_context_of_job_and_research_roundups(self):
        self.assertFalse(translate.usable('Jobs with salaries from every crawled listing',
                                          '從每個爬行的上市中分類，並帶有薪水。'))
        self.assertTrue(translate.usable('Job listings updated daily', '每日更新職缺'))
        self.assertEqual(translate.prepare('World Models for Autonomous Driving')[1],
                         ['世界模型', '自動駕駛'])

    def test_reviewed_brief_catalog_has_unique_source_urls_and_readable_text(self):
        path = Path(translate.__file__).with_name('briefs.json')
        entries = json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=list)
        self.assertEqual(len(dict(entries)), len(entries))
        for url, brief in entries:
            with self.subTest(url=url):
                self.assertRegex(url, r'^https?://\S+$')
                self.assertRegex(brief, translate.HAN)
                self.assertEqual(brief.strip(), brief)
                self.assertNotIn('�', brief)

    def test_memory_and_access_terms_have_distinct_translations(self):
        labels = translate.prepare('Agent memory with access control and data masking')[1]
        self.assertEqual(labels, ['代理記憶', '存取控制', '資料遮蔽'])
        self.assertTrue(translate.usable('Extensible cloud-native runtime', '可擴充的雲端原生執行環境'))
        self.assertFalse(translate.usable('Sovereign agents', '君主代理'))

    def test_preserve_figures_units_and_order(self):
        source = 'Improve speed by 1.5% from 2 to 3'
        self.assertTrue(translate.usable(source, '速度提高 1.5％，從 2 到 3'))
        for value in ('速度提高 1.5，從 2 到 3', '速度提高 1.5%，從 3 到 2',
                      '速度提高 1. 5%，從 2 到 3'):
            self.assertFalse(translate.usable(source, value))

    def test_ambiguous_technical_terms_and_dropped_names(self):
        for source, result in [
            ('An agent orchestrator', '代理管弦樂團'),
            ('Not a fork', '不是叉子'),
            ('The worker responds', '工人回答'),
            ('Codex PRs', 'Codex 公關'),
            ('Rust for inference', '用於推論的鐵鏽'),
            ('How to ship features', '如何把功能運走'),
        ]:
            self.assertFalse(translate.usable(source, result))

    def test_preserve_units_currency_and_frequency(self):
        source = 'Run on 8 GB for $12.50 per month at 2.5W'
        good = '在 8 GB 上執行，每月 $12.50，功耗 2.5 W'
        self.assertTrue(translate.usable(source, good))
        for before, after in [('GB', 'MB'), ('$', ''), ('每月', '每年'), ('W', '')]:
            with self.subTest(unit=before):
                self.assertFalse(translate.usable(source, good.replace(before, after)))
        self.assertFalse(translate.usable('A change of -1.5%', '變動幅度為 1.5%'))

    def test_protect_technical_phrases_and_reject_broken_markers(self):
        source = 'SkyCanvasPro for AI Agents using Claude Code and llama.cpp'
        masked, values = translate.prepare(source)
        self.assertEqual(masked, 'X1 for X2 using X3 and X4')
        result = translate.restore('使用 X3 和 X4 的 X2 適用的 X1', values)
        self.assertEqual(result, '使用 Claude Code 和 llama.cpp 的 AI 代理 適用的 SkyCanvasPro')
        self.assertTrue(translate.usable(source, translate.polish(source, result)))
        for broken in ('X1 X3 X4', 'X1 X2 X2 X3 X4', 'X1 X2 X3 X5'):
            self.assertEqual(translate.restore(broken, values), '')
        self.assertEqual(translate.prepare('X1 for Rust'), ('X1 for Rust', []))
        self.assertEqual(translate.prepare('Multimodal inference')[1], ['多模態', '推論'])

    def test_detect_omissions_invented_names_and_untranslated_text(self):
        for source, result in [
            ('AI for software', '適合開發軟體的 OpenAI'),
            ('Using Claude Code to write software', '用 Claude 寫軟體'),
            ('AI agents for science', '適合科學研究的 AI 代理（IMDb）'),
            ('How to build a new tool to help with writing', '新工具'),
            ('Improve speed when building a new tool', '開發工具 when building a new tool'),
        ]:
            with self.subTest(result=result):
                self.assertFalse(translate.usable(source, result))

    def test_clean_chinese_punctuation_without_damaging_versions_or_file_names(self):
        source = 'A Python library for llama.cpp 1.5 with 1,000 downloads'
        result = translate.polish(source, 'Python圖書館, 用於 llama.cpp 1.5 (1,000次下載).')
        self.assertEqual(result, 'Python 程式庫，用於 llama.cpp 1.5（1,000 次下載）。')
        self.assertTrue(translate.usable(source, result))
        self.assertEqual(translate.polish(source, result), result)
        self.assertEqual(translate.polish('Python library', 'Python庫, 可重用.'), 'Python 程式庫，可重用。')

    def test_excerpt_language_and_complete_sentences(self):
        short = 'LLM beats specialized software'
        self.assertEqual(translate.excerpt('Show HN: ' + short), short)
        self.assertEqual(translate.excerpt('Guia em português para a AWS AI Practitioner'), '')
        self.assertEqual(translate.excerpt('An AI tool. 开源的个人知识管理工具。'), '开源的个人知识管理工具。')
        intro = 'Built for teams. An open-source app for AI agents.'
        self.assertEqual(translate.excerpt(intro + ' Another' * 30), intro)
        self.assertEqual(translate.excerpt(intro + ' Demo: https://example.org'), intro)
        self.assertEqual(len(translate.excerpt('AI ' + '文字' * 120)), 220)

    def test_cache_and_model_share_normalization_and_tw_keeps_original(self):
        feed = {'sources': {
            'gh': {'items': [
                {'desc': 'A Python library for AI agents', 'zhSummary': '供AI探員使用的Python圖書館.'},
                {'desc': 'A tool for AI agents', 'zhSummary': '提供給代理商的工具'},
            ]},
            'tw': {'items': [{'desc': '保留中文原文', 'zhSummary': '舊的機翻'}]},
        }}
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'test.json'
            translate.save(path, feed)
            with patch.object(translate, 'translate', return_value=iter(['供X1使用的工具.'])) as model:
                translate.enrich(path)
            self.assertEqual(model.call_args.args[0], ['A tool for X1'])
            sources = json.loads(path.read_text())['sources']
            first, second = sources['gh']['items']
            self.assertEqual(first['zhSummary'], '供 AI 代理使用的 Python 程式庫。')
            self.assertEqual(second['zhSummary'], '供 AI 代理使用的工具。')
            self.assertEqual(sources['tw']['items'], [{'desc': '保留中文原文'}])
            with patch.object(translate, 'translate') as model:
                translate.enrich(path)
                model.assert_not_called()

    def test_cached_text_is_rechecked_before_model_failure(self):
        feed = {'sources': {'gh': {'items': [
            {'url':'https://github.com/gruntas/gruntas','desc':'A coding agent orchestrator',
             'zhSummary':'代理管弦樂團'},
            {'url':'https://example.org/new','desc':'A tool for Rust','zhSummary':'用於鐵鏽的工具'},
        ]}}}
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'test.json'
            translate.save(path, feed)
            with patch.object(translate, 'translate', side_effect=RuntimeError('offline')):
                with self.assertRaisesRegex(RuntimeError, 'offline'):
                    translate.enrich(path)
            first, second = json.loads(path.read_text())['sources']['gh']['items']
            self.assertTrue(first.get('zhBrief'))
            self.assertNotIn('zhSummary', first)
            self.assertNotIn('zhSummary', second)

    def test_legacy_truncated_surrogate_still_writes_valid_utf8(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'test.json'
            translate.save(path, {'desc':'test' + chr(0xd83d)})
            self.assertTrue(json.loads(path.read_text())['desc'].startswith('test'))

    def test_readme_translates_pairs_and_filters_failed_or_stale_output(self):
        sample = {'repo':'a/demo','date':'2026-12-01','rows':[
            ['專案定位','A tool for AI agents.'], ['功能介紹','This app supports 30 devices.'],
            ['使用情境','这个项目可以帮助开发者学习。']]}
        feed = {'sources':{'gh':{'items':[
            {'id':'gh-1','title':'a/demo','date':sample['date']},
            {'id':'gh-2','title':'b/demo','date':sample['date']},
            {'id':'gh-3','title':'a/demo','date':'2026-12-02'}
        ]}}}
        with tempfile.TemporaryDirectory() as tmp:
            path, source = Path(tmp)/'feed.json', Path(tmp)/'readmes.json'
            translate.save(path,feed)
            translate.save(source,{item['id']:sample for item in feed['sources']['gh']['items']})
            with patch.object(translate,'translate',return_value=['供 X1 使用的工具。','支援 300 台裝置。']):
                translate.enrich(path,readmes=source)
            a,b,c = json.loads(path.read_text())['sources']['gh']['items']
            rows = a['readme']['rows']
            self.assertEqual(len(rows),2)
            self.assertEqual(rows[0],['專案定位','供 AI 代理使用的工具。','A tool for AI agents.'])
            self.assertIn('學習',rows[1][1])
            self.assertNotIn('readme',b)
            self.assertNotIn('readme',c)
