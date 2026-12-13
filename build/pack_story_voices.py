#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把逐段语音雪碧图打包成少量大文件，规避 Cloudflare Pages 的 20000 文件上限。

export_all_story_voices.py 每个段落每种语言产出一个小 ogg（约 3~5 MB），
全站 1775 段 × 3 种语言 ≈ 5300 个文件，而 Pages 单次部署上限 20000 个文件
（全站素材本来就占 1.9 万）。这里把同一单元、同一语言的若干段落按顺序
拼进一个不超过 20 MiB 的包（字节级直拼，不重新编码），索引里记录每段在
包内的字节偏移和长度；前端把包整取一次缓存进内存，再按偏移切片解码。
（Cloudflare Pages 不处理 Range 请求，所以不做按段拉取。）

  python build/pack_story_voices.py            # 生成包并改写索引
  python build/pack_story_voices.py --keep-src # 保留逐段 ogg（默认打包后删除）
"""
import argparse
import json
import os
import shutil
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public")
VOICE = os.path.join(PUB, "story_voice")
PACK = os.path.join(VOICE, "pack")
INDEX = os.path.join(PUB, "data", "story_voices")
CAP = 20 * 1024 * 1024
LANGS = ("ja", "en", "ko", "zh")
PACK_PREFIX = "/story_voice/pack/"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--keep-src", action="store_true", help="打包后保留逐段 ogg")
    args = ap.parse_args()

    if not os.path.isdir(INDEX):
        sys.exit(f"找不到 {INDEX}，先跑 export_all_story_voices.py")
    os.makedirs(PACK, exist_ok=True)

    made = 0
    groups_packed = 0
    total = 0
    missing = 0
    src_dirs = {lang: os.path.join(VOICE, lang) for lang in LANGS}

    for fn in sorted(os.listdir(INDEX)):
        if not fn.endswith(".json"):
            continue
        bucket = fn[:-5]
        path = os.path.join(INDEX, fn)
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        for lang in LANGS:
            # 已打包进 pack 的条目不再处理（增量补语言时保护 ja/en/ko 既有条目）
            entries = [(g, v[lang]) for g, v in data.get("groups", {}).items()
                       if lang in v and not str(v[lang].get("f", "")).startswith(PACK_PREFIX)]
            if not entries:
                continue
            attempted = {g for g, _ in entries}
            # 按顺序装包，单包不超过 CAP
            parts: list[list[tuple[str, str, int]]] = []
            cur: list[tuple[str, str, int]] = []
            cur_size = 0
            for g, _ref in entries:
                src = os.path.join(src_dirs[lang], f"{g}.ogg")
                if not os.path.exists(src):
                    missing += 1
                    continue
                size = os.path.getsize(src)
                if cur and cur_size + size > CAP:
                    parts.append(cur)
                    cur, cur_size = [], 0
                cur.append((g, src, size))
                cur_size += size
            if cur:
                parts.append(cur)

            packed: set[str] = set()
            for pi, part in enumerate(parts):
                name = f"{bucket}.{lang}.{pi}.ogg"
                dst = os.path.join(PACK, name)
                offset = 0
                with open(dst, "wb") as out:
                    for g, src, size in part:
                        with open(src, "rb") as f:
                            shutil.copyfileobj(f, out)
                        data["groups"][g][lang] = {
                            "f": f"/story_voice/pack/{name}", "o": offset, "l": size,
                        }
                        offset += size
                        packed.add(g)
                        groups_packed += 1
                made += 1
                total += offset
            # 源文件缺失的段落从索引里摘掉，避免删掉逐段目录后指向不存在的路径
            for g in list(data["groups"]):
                if lang in data["groups"][g] and g in attempted and g not in packed:
                    del data["groups"][g][lang]
                    if not data["groups"][g]:
                        del data["groups"][g]
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))

    print(f"打包 {groups_packed} 个段落 → {made} 个包，{total / 1048576:.1f} MB"
          + (f"，缺失 {missing} 个源文件" if missing else ""))

    if not args.keep_src:
        for _lang, d in src_dirs.items():
            if os.path.isdir(d):
                n = sum(len(fs) for _, _, fs in os.walk(d))
                shutil.rmtree(d, ignore_errors=True)
                print(f"  删除逐段目录 {d}（{n} 个文件）")
        old = os.path.join(VOICE, "acpuhohoholdit")
        if os.path.isdir(old):
            n = sum(len(fs) for _, _, fs in os.walk(old))
            shutil.rmtree(old, ignore_errors=True)
            print(f"  删除旧版目录 {old}（{n} 个文件）")


if __name__ == "__main__":
    main()
