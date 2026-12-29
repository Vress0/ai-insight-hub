import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from scripts import translate


class TranslationTest(unittest.TestCase):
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
