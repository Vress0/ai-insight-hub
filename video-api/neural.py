"""Render local Mandarin voice tracks from public, reviewed article scripts."""
import argparse
import json
import re
import sys
import unicodedata
from pathlib import Path

import numpy as np
import sherpa_onnx
from opencc import OpenCC


# The voice model expects Simplified Chinese characters. Keep the Taiwanese
# vocabulary and all original Traditional Chinese display text unchanged.
to_simplified = OpenCC("t2s").convert
words = {"github": "git hub", "openai": "open AI", "chatgpt": "chat G P T",
         "javascript": "java script", "typescript": "type script", "pytorch": "pie torch",
         "youtube": "you tube", "llama": "llama", "nvidia": "nvidia",
         "macos": "mac O S", "ios": "I O S", "arxiv": "archive",
         "huggingface": "hugging face", "readme": "read me", "cuda": "coo da",
         "onnx": "on nix", "iphone": "I phone", "ipad": "I pad", "py": "pie",
         "deepseek": "deep seek", "openclaw": "open claw", "vulkan": "vulcan",
         "kubernetes": "coo burr net ease", "json": "jason", "figma": "fig ma",
         "reddit": "red dit", "polymarket": "poly market", "tiktok": "tick talk",
         "scikit": "sigh kit", "agents": "agent S", "keras": "care ras"}
digits = str.maketrans("0123456789", "零一二三四五六七八九")


def spoken(text, lexicon):
    def token(name):
        lower = name.lower()
        if lower in words:
            return words[lower]
        if lower == "ai":
            return "AI"
        if lower in lexicon and not (name.isupper() and len(name) <= 5):
            return name
        # Without a lexicon entry, the engine can silently drop a project name.
        return " ".join(name.upper())

    def english(match):
        name = match.group()
        if name.lower() in words:
            return words[name.lower()]
        # Split mixed names only after checking pronunciations such as PyTorch.
        parts = re.split(r"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])", name)
        return " ".join(token(part) for part in parts)

    def number(match):
        whole, fraction, percent = match.groups()
        # Kokoro's number FST handles cardinal numbers well, but digits after
        # the decimal point and in years and version numbers are read singly.
        if (len(whole) == 4 and match.string[match.end():].lstrip().startswith("年")
                or whole.startswith("0") or len(whole) > 8):
            whole = whole.translate(digits)
        return (("百分之" if percent else "") + whole
                + ("点" + fraction.translate(digits) if fraction else ""))

    line = to_simplified(unicodedata.normalize("NFKC", text))
    line = re.sub(r'[「」『』《》“”"]', "", line).replace("〇", "零")
    # Spoken technical names and units. Do not let punctuation end the sentence
    # in the middle of a model version, package name, or decimal amount.
    line = line.replace("C++", "C plus plus").replace("C#", "C sharp")
    line = re.sub(r"(?<=\d)\s*(ms|Hz|kg|kW|km)(?![A-Za-z])",
                  lambda m: {"ms": "毫秒", "Hz": "赫兹", "kg": "公斤",
                             "kW": "千瓦", "km": "公里"}[m[1]], line)
    line = re.sub(r"(?<=\d),(?=\d{3}(?:\D|$))", "", line)
    line = re.sub(r"(?<=\d)\s+-\s+(?=\d)", "减", line)
    line = re.sub(r"(?<![A-Za-z0-9])[-−](?=\d)", "负", line)
    line = re.sub(r"(?<=\d)\s*[–~至]\s*(?=\d)", "到", line)
    line = re.sub(r"(\d+)(?:\.(\d+))?(\s*%)?", number, line)
    line = re.sub(r"(?<=[0-9零一二三四五六七八九])\.(?=\d)", "点", line)
    line = re.sub(r"(?<=[A-Za-z])\.(?=[A-Za-z])", " ", line)
    line = line.replace("×", "乘以").replace("÷", "除以").replace("=", "等于")
    line = re.sub(r"(?<=\d)\s*\+\s*(?=\d)", "加", line)
    line = re.sub(r"(?<=[A-Za-z])[-‑](?=[a-zA-Z\d])", " ", line)
    line = re.sub(r"(?<=[A-Za-z])(?=\d)|(?<=\d)(?=[A-Za-z])", " ", line)
    line = re.sub("[A-Za-z]+", english, line)
    line = re.sub(r"[_/|]+", " ", line)
    line = re.sub(r"[、;:]", "，", line)
    line = re.sub(r"\s+", " ", line)
    line = re.sub(r"(?<=[\u4e00-\u9fff\d])\s+(?=[\u4e00-\u9fff\d])", "", line)
    return line.strip()


def load_model(directory, threads):
    # Apache 2.0 Kokoro v1.1-zh converted to ONNX by the sherpa-onnx project.
    # https://k2-fsa.github.io/sherpa/onnx/tts/pretrained_models/kokoro.html
    en = directory / "lexicon-us-en.txt"
    with en.open(encoding="utf-8") as stream:
        lexicon = {line.partition(" ")[0] for line in stream}
    model = sherpa_onnx.OfflineTtsKokoroModelConfig(
        model=str(directory / "model.int8.onnx"),
        tokens=str(directory / "tokens.txt"),
        voices=str(directory / "voices.bin"),
        lexicon=f"{en},{directory / 'lexicon-zh.txt'}",
    )
    config = sherpa_onnx.OfflineTtsConfig(
        model=sherpa_onnx.OfflineTtsModelConfig(kokoro=model, num_threads=threads, provider="cpu"),
        rule_fsts=f"{directory / 'date-zh.fst'},{directory / 'number-zh.fst'}",
    )
    if not config.validate():
        raise ValueError("Invalid Kokoro v1.1-zh model")
    return sherpa_onnx.OfflineTts(config), lexicon


def pcm(engine, line, speaker, speed):
    if not line or len(line) > 400:
        raise ValueError("Invalid input length")
    audio = engine.generate(text=line, sid=speaker, speed=speed)
    samples = np.asarray(audio.samples, dtype=np.float32)
    if audio.sample_rate != 24000 or not 2400 <= len(samples) <= 30 * 24000:
        raise ValueError("Invalid sample rate or duration")
    peak = np.max(np.abs(samples))
    if not np.isfinite(peak) or peak < .001:
        raise ValueError("Invalid waveform")
    return np.rint(samples * (29000 / peak)).astype("<i2").tobytes()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--jobs", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--speaker", type=int, default=22)
    parser.add_argument("--speed", type=float, default=1.12)
    parser.add_argument("--threads", type=int, default=2)
    args = parser.parse_args()
    jobs = json.loads(args.jobs.read_text(encoding="utf-8"))
    if not isinstance(jobs, list):
        raise ValueError("Expected an array of jobs")
    args.out.mkdir(parents=True, exist_ok=True)
    if not jobs:
        return
    engine, lexicon = load_model(args.model, args.threads)
    for i, job in enumerate(jobs):
        try:
            key, lines = job["key"], job["lines"]
            if (not re.fullmatch("[0-9a-f]{64}", key) or not isinstance(lines, list)
                    or not 1 <= len(lines) <= 30
                    or any(not isinstance(line, str) or not line.strip() or len(line) > 160
                           for line in lines)):
                raise ValueError("Invalid job")
            clips = [pcm(engine, spoken(line, lexicon), args.speaker, args.speed) for line in lines]
            for j, clip in enumerate(clips):
                (args.out / f"{key}-{j}.pcm").write_bytes(clip)
            print(f"{i + 1}/{len(jobs)} {key[:12]}", flush=True)
        except Exception as exc:
            print(f"Skipped job {i + 1} ({type(exc).__name__})", file=sys.stderr, flush=True)


if __name__ == "__main__":
    main()
