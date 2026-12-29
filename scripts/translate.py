"""Translate public headlines and short source excerpts locally. No user data or API keys."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import tempfile
import subprocess
import zipfile

MODEL = 'translate-en_zh-1_9'
URL = f'https://argos-net.com/v1/{MODEL}.argosmodel'
SHA = '433e7c4f034d87fbe2353161e05f18646d7999452f801a4e1f0378522b9850ab'
HAN = re.compile(r'[\u3400-\u9fff]')
OTHER = re.compile(r'[\u0400-\u052f\u0600-\u06ff\u3040-\u30ff\uac00-\ud7af]')
ENGLISH = re.compile(r'\b(?:the|a|an|it|and|to|for|on|using|or|of|in|we|our|why|your|how|with|this|that|can|are|from|without|by|is|at|new|into|makes|built|has|you|now|its|about|open.source|faster|models?|tools?|improving)\b', re.I)


def excerpt(raw):
    text = re.sub(r'https?://\S+|[\x00-\x1f]', ' ', raw)
    text = re.sub(r'^(?:Ask|Tell|Show) HN:\s*', '', text)
    text = re.sub(r'[\U0001f000-\U0001ffff\u2600-\u27ff\ufe0f]', ' ', text)
    text = ' '.join(text.split()).strip()
    if OTHER.search(text) or not text or text.startswith(('Hacker News 技術社群貼文。', '此儲存庫沒有提供說明')):
        return ''
    if len(text) > 220:
        choices = re.split(r'(?<=[.!?。！？])\s+', text)
        text = choices[0] if 30 < len(choices[0]) < 221 else text[:219].rsplit(' ', 1)[0] + '…'
    return text if HAN.search(text) or ENGLISH.search(text) else ''


FIGURES = re.compile(r'\d+(?:[.,]\d+)*(?:\s*[%％])?')
TERMS = re.compile(
    r'\b(?:MCP|OpenAI|Claude|Gemini|ChatGPT|LLMs?|GitHub|GPUs?|TensorFlow|Codex|'
    r'Rust|Python|PyTorch|TypeScript|Kubernetes|React|Llama|Daybreak|GPT|APIs?|SDKs?)\b',
    re.I,
)
NOISE = re.compile(r'(.{2,12})\1{3,}|<unk>|�|QQ|□|监狱|监禁|監獄|監禁|特工|墙壁时间|牆壁時間|天线流|天線流')


def usable(source, result):
    """Screen generated and cached translations against the same source excerpt."""
    if not source or len(HAN.findall(result)) < 3 or NOISE.search(result):
        return False
    if any(term.lower() not in result.lower() for term in TERMS.findall(source)):
        return False
    # A decimal, unit or changed order matters even when the digits match.
    def figures(value):
        return [re.sub(r'\s+', '', x).replace('％', '%') for x in FIGURES.findall(value)]
    if figures(source) != figures(result):
        return False
    for english, mistaken in [
        (r'\borchestrat\w*', r'管[弦絃]樂|管弦乐'),
        (r'\bforks?\b', r'叉子|餐叉'),
        (r'\bworkers?\b', r'工人|勞工'),
        (r'\bagents?\b', r'代理商|經銷商|人工智慧劑'),
        (r'\bPRs?\b|pull requests?', r'公關|公关'),
        (r'\bship(?:ping|ped)?\b', r'運走|运走|航運|装船|船舶'),
        (r'\bprompts?\b', r'迅速|及時|及时'),
        (r'\bself[- ]hosted\b', r'自辦|自办'),
        (r'\b(?:models?|training)\b', r'模特|培訓|培训'),
        (r'\b(?:generative|generation)\b', r'基因'),
    ]:
        if re.search(english, source, re.I) and re.search(mistaken, result):
            return False
    return True


def translate(strings, archive, directory):
    import ctranslate2
    import sentencepiece
    if not archive.is_file() or hashlib.sha256(archive.read_bytes()).hexdigest() != SHA:
        # The publisher rejects urllib's default HTTP client. Cache only verified downloads.
        download = directory / 'download.part'
        subprocess.run(['curl', '--fail', '--location', '--silent', '--show-error', '--retry', '2',
                        '--proto', '=https', '--max-time', '100', '--max-filesize', '100000000',
                        URL, '--output', str(download)], check=True)
        if hashlib.sha256(download.read_bytes()).hexdigest() != SHA:
            raise ValueError('下載的翻譯模型檢查失敗')
        archive.parent.mkdir(parents=True, exist_ok=True)
        archive.write_bytes(download.read_bytes())
    if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA:
        raise ValueError('翻譯模型檢查失敗')
    with zipfile.ZipFile(archive) as bundle:
        for name in ['sentencepiece.model','model/config.json','model/model.bin','model/shared_vocabulary.json']:
            bundle.extract(f'{MODEL}/{name}', directory)
    root = directory / MODEL
    sp = sentencepiece.SentencePieceProcessor(model_file=str(root / 'sentencepiece.model'))
    model = ctranslate2.Translator(str(root / 'model'), device='cpu', compute_type='int8', intra_threads=3)
    batches = model.translate_batch(sp.encode(strings, out_type=str), beam_size=3, max_batch_size=24,
                                    max_decoding_length=150, repetition_penalty=1.08)
    for result in batches:
        value = ''.join(result.hypotheses[0]).replace('▁', ' ').strip()
        value = re.sub(r'(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])', '', value)
        yield value


def save(path, feed):
    target = path.with_suffix('.translated.tmp')
    # Preserve old JSON strings with unpaired surrogate escapes without breaking UTF-8 output.
    data = json.dumps(feed, ensure_ascii=False, separators=(',', ':')) + '\n'
    target.write_bytes(data.encode('utf-8', errors='backslashreplace'))
    target.replace(path)


def enrich(path, model_zip=None):
    from opencc import OpenCC
    convert = OpenCC('s2twp').convert
    feed = json.loads(path.read_text(encoding='utf-8'))
    briefs = json.loads(Path(__file__).with_name('briefs.json').read_text(encoding='utf-8'))
    work = {}
    for key in ('official', 'tw', 'gh', 'research', 'hn'):
        items = feed['sources'].get(key, {}).get('items', [])
        releases = [x['release'] for x in items if x.get('release')]
        for item in releases + items:
            # Keep the publisher's original Traditional Chinese wording, even in older snapshots.
            if key == 'tw':
                item.pop('zhTitle', None)
                item.pop('zhSummary', None)
            if item.get('url') in briefs:
                item['zhBrief'] = briefs[item['url']]
                item.pop('zhSummary', None)
                item.pop('zhTitle', None)
                continue
            item.pop('zhBrief', None)
            if key == 'tw':
                continue
            for attr, field in [('title','zhTitle'), ('desc','zhSummary')]:
                if key == 'gh' and attr == 'title':
                    continue
                raw = item.get(attr, '')
                text = excerpt(re.sub(r'[\ud800-\udfff]', '', raw))
                cached = item.pop(field, None)
                if not text:
                    continue
                if HAN.search(text):
                    if convert(text) != raw:
                        item[field] = convert(text)
                elif cached and usable(text, cached):
                    item[field] = cached
                elif text in work or len(work) < 650:
                    work.setdefault(text, []).append((item, field))
    # Authored briefs and Chinese conversions are useful even when model delivery fails.
    save(path, feed)
    if work:
        with tempfile.TemporaryDirectory() as tmp:
            archive = model_zip or Path(tmp) / 'en_zh.zip'
            for text, result in zip(work, translate(list(work), archive, Path(tmp))):
                result = convert(result)
                if not usable(text, result):
                    continue
                for item, field in work[text]:
                    item[field] = result.replace('人工智慧代理', 'AI 代理').replace('暫存器打包','儲存庫打包')
    save(path, feed)
    print('英中導讀處理', len(work), '段')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('path', type=Path, default=Path('data/feed.json'), nargs='?')
    parser.add_argument('--model-zip', type=Path)
    args = parser.parse_args()
    enrich(args.path, args.model_zip)
