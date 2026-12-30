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
ENGLISH = re.compile(
    r'\b(?:the|a|an|it|and|to|for|on|using|or|of|in|we|our|why|your|how|with|this|that|'
    r'can|are|from|without|by|is|at|new|into|makes|built|has|you|now|its|about|open.source|'
    r'faster|models?|tools?|improving|after|before|via|developer|inference|language|learning|'
    r'programming|agents?|software|development|launches|changes|prompts?|plugins?|'
    r'calculator|training|generative|memory|chatbots?)\b', re.I)
NON_ENGLISH = re.compile(r'\b(?:para|con|del|una|português|dans|avec|pour|für|und|untuk|yang|dan)\b', re.I)


def excerpt(raw):
    text = re.sub(r'(?:(?:Demo|Play|Website|Source|Details|Docs):\s*)?https?://\S+|[\x00-\x1f]', ' ', raw)
    text = re.sub(r'^(?:Ask|Tell|Show) HN:\s*', '', text)
    text = re.sub(r'[\U0001f000-\U0001ffff\u2600-\u27ff\ufe0f]', ' ', text)
    text = ' '.join(text.split()).strip(' ,')
    if not text or text.startswith(('Hacker News 技術社群貼文。', '此儲存庫沒有提供說明')):
        return ''
    if OTHER.search(text):
        # Some repositories provide English first and a second language afterwards.
        text = re.sub(r'(?<=[.!?])\s+(?=' + OTHER.pattern + r').*', '', text)
        if OTHER.search(text):
            return ''
    if len(text) > 220:
        # Preserve complete sentences, including the context after a short slogan.
        end = max((m.end() for m in re.finditer(r'[.!?](?=\s)|[。！？]', text[:220])), default=0)
        if end >= 30:
            text = text[:end]
        else:
            cut = text[:219]
            boundary = cut.rfind(' ')
            if boundary > 0 and not HAN.search(cut[boundary:]):
                cut = cut[:boundary]
            text = cut.rstrip(' ,，') + '…'
    if HAN.search(text):
        # For a bilingual description prefer the supplied Chinese paragraph.
        match = re.search(r'(?<=[.!?])\s+(?=[\u3400-\u9fff])', text)
        if match and len(HAN.findall(text[match.end():])) >= 8:
            text = text[match.end():]
        # Avoid passing the English half through an unrelated Chinese converter.
        if len(HAN.findall(text)) >= 8:
            text = re.split(r'(?<=[。！？])\s*(?=[a-zA-Z][a-zA-Z -]{12})', text, maxsplit=1)[0]
            return text
        text = re.sub(r'^.*[\u3400-\u9fff]\s*[–—:-]\s*(?=[A-Za-z].{20})', '', text)
        if HAN.search(text):
            return text
    if len(NON_ENGLISH.findall(text)) >= 2:
        return ''
    return text if ENGLISH.search(text) else ''


# Preserve product names and disambiguate technical noun phrases before inference.
# These entries are also checked when a previous translation is reused.
GLOSSARY = {
    'AI-powered': 'AI 驅動的', 'AI-driven': 'AI 驅動的', 'AI-assisted': 'AI 輔助的',
    'AI prompts?': 'AI 提示詞', 'AI chats?': 'AI 對話', 'embodied AI': '具身 AI',
    'agent memory': '代理記憶',
    'AI coding agents?': 'AI 程式設計代理', 'coding agents?': '程式設計代理',
    'coding tools?': '程式設計工具', 'AI agents?': 'AI 代理', 'subagents?': '子代理',
    'agentic AI': '代理式 AI', 'agent skills?': '代理技能', 'agent orchestration': '代理協調',
    'AI assistants?': 'AI 助理', 'code review': '程式碼審查', 'open[- ]source': '開源',
    'pull requests?': '合併請求', 'repositories|repository|repos?': '儲存庫',
    'self[- ]hosted': '自行架設的', 'local[- ]first': '本機優先', 'privacy[- ]first': '隱私優先',
    'open[- ]weights?': '開放權重', 'multi[- ]?modal': '多模態', 'red team': '紅隊',
    'machine learning': '機器學習', 'attention mechanisms?': '注意力機制',
    'speech[- ]to[- ]text': '語音轉文字', 'language models?': '語言模型',
    'computer vision': '電腦視覺', 'neural networks?': '神經網路',
    'prompt injection': '提示詞注入', 'tensors?': '張量', 'inference': '推論',
    'zero[- ]copy': '零拷貝', 'zero[- ]LLM': '不使用 LLM 的',
    'agent[- ]free': '不需代理', 'agents?': '代理', 'agentic': '代理式', 'orchestrators?': '協調器',
    'production[- ]grade': '正式環境等級', 'AI models?': 'AI 模型',
    'long[- ]lived': '長期運作的', 'model serving': '模型部署服務', 'cloud layer': '雲端層',
    'LLM serving': 'LLM 部署服務', 'secret redactors?': '機密資訊遮蔽工具',
    'credentials': '憑證', 'on the fly': '即時', 'long[- ]horizon': '長期',
    'runtimes?': '執行環境', 'clean architecture': '整潔架構', 'meta[- ]heuristic': '後設啟發式',
    'self[- ]host': '自行架設', 'circuit breakers?': '斷路器', 'dashboards?': '儀表板',
    'vulnerability intelligence': '漏洞情報', 'advisories': '安全公告',
    'core primitives?': '核心元件', 'pre[- ]trained': '預訓練', 'generative': '生成式',
    'live view': '即時預覽', 'browser tabs?': '瀏覽器分頁', 'mobile apps?': '行動應用程式',
    'power wall': '功耗瓶頸', 'shards?': '分片', 'redactors?': '遮蔽工具',
    'matmuls?': '矩陣乘法', 'prune': '修剪', 'prompts?': '提示詞', 'terminal': '終端機',
    'per month': '每月', 'per year': '每年', 'per day': '每天', 'per hour': '每小時',
    'weight[- ]space': '權重空間', 'pruning': '剪枝', 'tokens?': 'Token',
    'jobs? listings?': '職缺', 'job openings?': '職缺', 'job boards?': '徵才平台',
    'updated daily': '每日更新', 'world models?': '世界模型', 'autonomous driving': '自動駕駛',
    'operating systems?': '作業系統', 'pair program(?:ming)?': '結對程式設計',
    'vulnerability disclosure': '漏洞揭露', 'AI updates?': 'AI 更新',
    'access controls?': '存取控制', 'data masking': '資料遮蔽', 'shared memory': '共享記憶體',
    'long[- ]term memory': '長期記憶', 'memory layers?': '記憶層',
    'extensible': '可擴充的', 'distributed systems?': '分散式系統', 'cloud[- ]native': '雲端原生',
    'reinforcement learning': '強化學習', 'imitation learning': '模仿學習',
    'deadlines?': '截止日期', 'from scratch': '從頭開始', 'real[- ]time': '即時',
    'AI slop': 'AI 生成的低品質內容', 'sycophancy': '迎合行為',
    'fine[- ]tuning': '微調', 'honeypots?': '誘捕系統', 'orchestration': '協調管理',
}
NAMES = (
    r'Claude Code|Claude Desktop|VS Code|Visual Studio|Apple (?:Silicon|Metal)|Google (?:Docs|Workspace)|'
    r'MCP|OpenAI|Claude|Gemini|ChatGPT|LLMs?|GitHub|GPUs?|TensorFlow|Codex|'
    r'Rust|Python|PyTorch|TypeScript|Kubernetes|React|Llama|Daybreak|GPT|APIs?|SDKs?|'
    r'Kotlin|DeepSeek|Anthropic|Copilot|macOS|Linux|Windows|Android|NVIDIA|Jupyter|'
    r'Postman|Tailscale Funnel|Seedance|Swift|Cursor|Antigravity|'
    r'OpenCode|Skydive|Docker|Figma|WebKit|Kaggle|Colab|Transformers?|Ghidra|Markdown|Ruby')
# Whole English words can touch Han characters. Do not mistake "AI" in "OpenAI" for AI.
TERMS = re.compile(r'(?<![a-zA-Z0-9])(?:'
                   + r'[a-zA-Z][a-zA-Z0-9.-]*\.(?:txt|md|js|cpp|py|ai|io)|'
                   + r'(?i:' + '|'.join(f'({term})' for term in GLOSSARY)
                   + '|' + NAMES + r')|[A-Z]{2,}s?|[a-zA-Z]*[a-z][A-Z][a-zA-Z]+|'
                   + r'^(?!(?:This|It|What|That|There|Here|How)\b)[A-Z][\w-]+(?= (?:[–—-] |is an? ))|'
                   + r'[$€£]\d+(?:[.,]\d+)*[KMGB]?)(?![a-zA-Z0-9])')
GLOSSARY_VALUES = list(GLOSSARY.values())
FIGURES = re.compile(r'(?:(?<![a-zA-Z0-9])[+−-])?[$€£]?\d+(?:[.,]\d+)*'
                     r'(?:\s*(?:[%％]|(?:[KMGT]i?B|[km]?[Ww]|[kmMGT]?Hz|ms|s|[KMGTB]b?|[x×])'
                     r'(?![A-Za-z])))?')
NOISE = re.compile(r'(.{2,12})\1{3,}|<unk>|�|QQ|□|监狱|监禁|監獄|監禁|特工|墙壁时间|牆壁時間|天线流|天線流|'
                   r'網際網路電影資料庫|漁獲物|神經病|開放量級|一噸的?數學|建什麼樓|零硝酸鹽|\bName$|完全在。|[，、：；,;:]$')


def terminology(match):
    # Every glossary alternative is a single capture. Product names have none.
    return GLOSSARY_VALUES[match.lastindex - 1] if match.lastindex else match.group()


def prepare(source):
    """Keep names and technical phrases intact even when the decoder reorders them."""
    values = []

    def substitute(match):
        values.append(terminology(match))
        return f'X{len(values)}'

    if re.search(r'(?<![A-Za-z])X\s*\d', source, re.I):
        return source, values
    return TERMS.sub(substitute, source), values


def restore(result, values):
    if not values:
        return result
    marker = re.compile(r'(?<![A-Za-z])X\s*(\d+)', re.I)
    if sorted(int(n) for n in marker.findall(result)) != list(range(1, len(values) + 1)):
        return ''
    return marker.sub(lambda m: values[int(m[1]) - 1], result)


def polish(source, result):
    """Apply only source-supported vocabulary fixes to new and cached model output."""
    for english, mistaken, replacement in [
        (r'\bagents?\b', r'(?:人工智慧|AI)\s*(?:的)?(?:代理人?|探員|劑|特工)', 'AI 代理'),
        (r'\b(?:libra(?:ry|ries)|packages?)\b', r'圖書館|軟體庫', '程式庫'),
        (r'\bmulti[- ]?modal\b', r'多式聯運', '多模態'),
        (r'\b(?:AI|LLMs?|models?|code|software)\b', r'型號', '模型'),
        (r'\bquality\b', r'質量', '品質'),
        (r'\b(?:LLMs?|AI)\b.*\bmodels?\b', r'模式', '模型'),
        (r'\b(?:VS Code|extension)\b', r'副檔名', '擴充套件'),
        (r'\b(?:extension|app|service|website) is (?:now )?live\b', r'為直播|直播', '已上線'),
        (r'\b(?:computer|software|code|programming|Python|Rust|AI|LLM)\b.*\blibrary\b',
         r'(?<=[A-Za-z])\s*庫(?=\s*[,，。.]|$)', '程式庫'),
        (r'\bcomputers?\b', r'計算機(?!科學)', '電腦'),
        (r'\b(?:AI|LLMs?|models?)\b', r'安保', '安全'),
        (r'\bpull requests?\b', r'牽引請求|拉取請求', '合併請求'),
        (r'\b(?:repo|repository|repos|repositories)\b', r'暫存器打包', '儲存庫打包'),
        (r'\btraining\b', r'培訓', '訓練'),
        (r'\bimages?\b', r'影象', '影像'),
        (r'\bstock\s+(?=[A-Z]+\d+)', r'股票', '原廠的'),
        (r'\b(?:over|via) Bluetooth\b', r'藍芽上方', '透過藍牙'),
        (r'\b(?:proxy|proxies)\b', r'代理機', '代理伺服器'),
        (r'\bpapers?\b', r'(?<!報)紙和工具', '論文和工具'),
        (r'\b(?:LLMs?|models?)\b', r'死神經元', '失活神經元'),
        (r'\b(?:builds?|building|built)\b', r'構建', '建置'),
        (r'\b(?:code|coding|development)\b', r'編碼代理', '程式設計代理'),
        (r'\b(?:orchestration|orchestrator)\b', r'管[弦絃](?!樂)', '協調管理'),
    ]:
        if re.search(english, source, re.I):
            result = re.sub(mistaken, replacement, result)
    result = result.replace('平臺', '平台').replace('實時', '即時').replace('一箇', '一個')
    # Chinese punctuation, preserving decimals, grouped numbers, URLs and version names.
    result = re.sub(r'(?<=[A-Za-z0-9])\s*/\s*(?=[A-Za-z0-9])', '/', result)
    result = re.sub(r'(?<!\d),|,(?!\d)', '，', result)
    result = re.sub(r'(?<!\d):|:(?!\d)', '：', result)
    result = re.sub(r'\.\s+(?=txt\b|cpp\b|md\b|js\b|py\b)', '.', result)
    result = re.sub(r'\.(?=\s|$)', '。', result)
    result = result.translate(str.maketrans('!?;()', '！？；（）'))
    result = re.sub(r'\s*([，。！？：；、])\s*', r'\1', result)
    result = re.sub(r'\s*（\s*', '（', result)
    result = re.sub(r'\s*）\s*', '）', result)
    result = re.sub(r'(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])', '', result)
    result = re.sub(r'([\u3400-\u9fff])([A-Za-z0-9$])', r'\1 \2', result)
    result = re.sub(r'([A-Za-z0-9%％])([\u3400-\u9fff])', r'\1 \2', result)
    result = re.sub(r'（中文（簡體））。?$', '', result)
    return ' '.join(result.split())


def usable(source, result):
    """Screen generated and cached translations against the same source excerpt."""
    if not source or len(HAN.findall(result)) < 3 or NOISE.search(result):
        return False
    folded = result.casefold()
    for term in TERMS.finditer(source):
        expected = terminology(term).casefold()
        if expected == 'ai' and '人工智慧' in result:
            continue
        if not re.search(r'(?<![a-z0-9])' + re.escape(expected) + r'(?![a-z0-9])', folded):
            return False
    # Reject untranslated passages and gross omissions even when names survive.
    original = source.casefold()
    for word in re.findall(r'[a-z]{4,}', folded):
        if word not in original:
            return False
    if re.search(r'\b[a-z]{3,}(?: [a-z]+){3}\b', result):
        return False
    if len(result) < len(source) * .2 and len(source) > 32:
        return False

    def figures(value):
        return [re.sub(r'\s+', '', x).replace('％', '%').replace('−', '-') for x in FIGURES.findall(value)]

    if figures(source) != figures(result):
        return False
    for english, mistaken in [
        (r'\borchestrat\w*', r'管[弦絃]樂|管弦乐'),
        (r'\bforks?\b', r'叉子|餐叉|實際叉'),
        (r'\bworkers?\b', r'工人|勞工'),
        (r'\bagents?\b', r'代理商|經銷商|人工智慧劑|探員|試劑|編碼劑'),
        (r'\bPRs?\b|pull requests?', r'公關|公关'),
        (r'\bship(?:s|ping|ped)?\b', r'運走|运走|航運|装船|船舶|啟動船'),
        (r'\bprompts?\b', r'迅速|及時|及时'),
        (r'\bself[- ]hosted\b', r'自辦|自办'),
        (r'\b(?:models?|training)\b', r'模特|培訓|培训'),
        (r'\b(?:generative|generation)\b', r'基因'),
        (r'\b(?:library|libraries)\b', r'圖書館'),
        (r'\b(?:models?|LLMs?)\b', r'重量|變壓器|多式聯運'),
        (r'\b(?:payment|pays?)\b', r'鐵路'),
        (r'\b(?:security|secrets?)\b', r'全權證書'),
        (r'\bon the fly\b', r'蒼蠅'),
        (r'\bsovereign\b', r'君主'),
        (r'\b(?:jobs?|salaries|careers?)\b', r'爬行的上市|爬行的列表|工作日更新'),
        (r'\boverwhelm\b', r'覆蓋'),
        (r'\bmade[- ]up\b', r'化妝'),
        (r'\bagent[- ]free\b', r'代理免費'),
        (r'\b(?:sentient|sentience)\b', r'靈敏'),
        (r'\b(?:justice|judiciary)\b', r'股份|份額'),
        (r'\b(?:agents?|desktop)\b', r'飛行您的桌面|牽引裝置'),
        (r'\b(?:models?|AI)\b', r'溝渠矩陣|溝槽矩陣'),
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


def queue_pair(row, work, convert):
    source = row['source']
    text = excerpt(source)
    if not text or text != source:
        return
    if HAN.search(text):
        if len(HAN.findall(text)) >= max(8, len(text) / 4):
            row['zh'] = convert(text)
    elif text in work or len(work) < 650:
        work.setdefault(text, []).append((row, 'zh'))


def queue_passages(feed, candidates, work, convert):
    pending = []
    for key in ('research', 'official', 'hn'):
        for item in feed['sources'].get(key, {}).get('items', []):
            sample = candidates.get(item['id'])
            if not sample or sample['url'] != item['url'] or sample['title'] != item['title']:
                continue
            rows = [dict(label=label, source=source) for label, source in sample['rows'][:3]]
            comments = [dict(id=c['id'], author=c['author'], source=c['text'])
                        for c in sample['comments'][:2]] if key == 'hn' else []
            for row in rows + comments:
                queue_pair(row, work, convert)
            pending.append((item, rows, comments))
    return pending


def save_passages(pending):
    for item, rows, comments in pending:
        points = [[r['label'], r['zh'], r['source']] for r in rows if r.get('zh')]
        quotes = [dict(id=c['id'], author=c['author'], text=c['source'], zh=c['zh'])
                  for c in comments if c.get('zh')]
        if quotes or points:
            item['passages'] = {'rows': points, 'comments': quotes,
                                'count': item['comments'] if quotes else 0}


def short_quote(text):
    if HAN.search(text):
        return text[:24]
    tokens = list(re.finditer(r'\S+', text))
    return text[:tokens[min(12, len(tokens))-1].end()] if tokens else ''


def save_links(feed, candidates):
    count = 0
    for item in feed['sources'].get('hn', {}).get('items', []):
        page = candidates.get(item['id'])
        if (not page or page['url'] != item['url'] or page['title'] != item['title']
                or item.get('discussion') == item['url']
                or re.sub(r'https?://\S+', '', item.get('desc', '')).strip()):
            continue
        summary = page.get('summary') or {}
        evidence = {text for _, text in page['rows']}
        points = [[label, zh, short_quote(text)] for label, zh, text in summary.get('rows', [])[:2]
                  if text in evidence and text.strip()]
        status = page['status']
        if page['rows']:
            status = 'review' if 'summary' in page else 'pending'
        if points:
            status = 'ready'
            if summary.get('title'):
                item['zhTitle'] = summary['title']
            count += 1
        item['linkedArticle'] = dict(url=item['url'], checkedAt=feed['generatedAt'], status=status,
                                     title=summary.get('title', '') if points else '', rows=points)
    print('已整理外站重點', count, '/', len(candidates))


def queue_readmes(feed, candidates, work, convert):
    pending = []
    for item in feed['sources'].get('gh', {}).get('items', []):
        sample = candidates.get(item['id'])
        if not sample or (sample['repo'], sample['date']) != (item['title'], item['date']):
            continue
        rows = []
        for label, source in sample['rows'][:3]:
            row = {'label': label, 'source': source}
            queue_pair(row, work, convert)
            rows.append(row)
        pending.append((item, rows))
    return pending


def save_readmes(pending):
    count = 0
    for item, candidates in pending:
        rows = [[row['label'], row['zh'], row['source']] for row in candidates
                if row.get('zh') and len(HAN.findall(row['zh'])) >= 5]
        if rows:
            item['readme'] = {'repo': item['title'], 'date': item['date'], 'rows': rows}
            count += 1
    return count


def enrich(path, model_zip=None, readmes=None, passages=None, links=None):
    from opencc import OpenCC
    convert = OpenCC('s2twp').convert
    feed = json.loads(path.read_text(encoding='utf-8'))
    briefs = json.loads(Path(__file__).with_name('briefs.json').read_text(encoding='utf-8'))
    work = {}
    for key in ('official', 'tw', 'gh', 'research', 'hn'):
        items = feed['sources'].get(key, {}).get('items', [])
        releases = [x['release'] for x in items if x.get('release')]
        for item in releases + items:
            if item.get('url') in briefs:
                item['zhBrief'] = briefs[item['url']]
                item.pop('zhSummary', None)
                item.pop('zhTitle', None)
                continue
            item.pop('zhBrief', None)
            for attr, field in [('title','zhTitle'), ('desc','zhSummary')]:
                cached = item.pop(field, None)
                if key == 'tw' or (key == 'gh' and attr == 'title'):
                    continue
                raw = item.get(attr, '')
                text = excerpt(re.sub(r'[\ud800-\udfff]', '', raw))
                if not text:
                    continue
                if HAN.search(text):
                    if convert(text) != text:
                        item[field] = convert(text)
                    continue
                if cached:
                    cached = polish(text, cached)
                    if usable(text, cached):
                        item[field] = cached
                        continue
                if text in work or len(work) < 650:
                    work.setdefault(text, []).append((item, field))
    pending = []
    if readmes and readmes.is_file():
        pending = queue_readmes(feed, json.loads(readmes.read_text(encoding='utf-8')), work, convert)
    stories = []
    if passages and passages.is_file():
        stories = queue_passages(feed, json.loads(passages.read_text(encoding='utf-8')), work, convert)
    # Authored briefs and Chinese conversions are useful even when model delivery fails.
    save(path, feed)
    if work:
        with tempfile.TemporaryDirectory() as tmp:
            archive = model_zip or Path(tmp) / 'en_zh.zip'
            prepared = [prepare(text) for text in work]
            strings = [value for value, _ in prepared]
            for text, (_, values), result in zip(work, prepared, translate(strings, archive, Path(tmp))):
                result = polish(text, restore(convert(result), values))
                if not usable(text, result):
                    continue
                for item, field in work[text]:
                    item[field] = result
    if links and links.is_file():
        save_links(feed, json.loads(links.read_text(encoding='utf-8')))
    save_passages(stories)
    if pending:
        print('新增繁中 README 重點', save_readmes(pending), '個專案')
    save(path, feed)
    print('英中導讀處理', len(work), '段')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('path', type=Path, default=Path('data/feed.json'), nargs='?')
    parser.add_argument('--links', type=Path)
    parser.add_argument('--passages', type=Path)
    parser.add_argument('--readmes', type=Path)
    parser.add_argument('--model-zip', type=Path)
    args = parser.parse_args()
    enrich(args.path, args.model_zip, args.readmes, args.passages, args.links)
