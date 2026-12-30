"""Exercise speech normalization even in CI jobs without the model installed."""
import runpy
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch


path = Path(__file__).resolve().parents[1] / "video-api" / "neural.py"
modules = {}
try:
    import sherpa_onnx
    import numpy
    import opencc
except ImportError:
    # These examples use only the characters common to both scripts.
    modules = {"sherpa_onnx": SimpleNamespace(), "numpy": SimpleNamespace(), "opencc": SimpleNamespace(
        OpenCC=lambda _: SimpleNamespace(convert=lambda text: text))}
with patch.dict(sys.modules, modules):
    spoken = runpy.run_path(str(path))["spoken"]


class MandarinNarrationTests(unittest.TestCase):
    def test_technical_names_split_after_dictionary_lookup(self):
        self.assertEqual(spoken("OpenAI、PyTorch、ChatGPT、API", set()),
                         "open AI，pie torch，chat G P T，A P I")
        self.assertEqual(spoken("「GitHub」和DeepSeek", set()), "git hub和deep seek")

    def test_unknown_terms_are_not_silently_dropped(self):
        self.assertEqual(spoken("XQZ, DataStore", {"data", "store"}), "X Q Z, Data Store")

    def test_years_cardinals_and_decimal_places(self):
        self.assertEqual(spoken("2026 年 1,200 件", set()), "二零二六年1200件")
        self.assertEqual(spoken("32.58％", set()), "百分之32点五八")
        self.assertEqual(spoken("0.05%", set()), "百分之零点零五")

    def test_model_names_and_minus_signs(self):
        self.assertEqual(spoken("GPT-5.4", set()), "G P T 5点四")
        self.assertEqual(spoken("12 - 5 = 7", set()), "12减5等于7")
        self.assertEqual(spoken("-12.5%", set()), "负百分之12点五")

    def test_units(self):
        self.assertEqual(spoken("15ms、12 kg", set()), "15毫秒，12公斤")


if __name__ == "__main__":
    unittest.main()
