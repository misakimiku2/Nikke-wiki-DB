#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""导出 OVER ZONE 活动小游戏 WHITE MEMORY（白雪记忆）的音频到 public/whitememory_audio/。

数据来源分两类：

1. **表内 key**：`staticdata/EventTextAdventureSelectOptionTable.mpk` 的 128 条选项记录里，
   82 条带 `sfx_*` 字段（22 个不同 key）。本脚本运行时直接扫这张表，key 与引用次数、
   「选项 → sfx」映射都从表里现算，不写死。
2. **表外 key**（静态表没有、由 prefab / 客户端代码驱动）：
   - BGM：`event_bgm_wm_{forest,riverside,outskirts,grassland}(_alt)` + 四个结局
     `{badend,nmend,trueend,hiddenend}`，曲名/作曲由 `JukeboxListTable.mpk` 反查；
     另有 `event_bgm_overzone`（活动主题曲）作为主菜单候选。均无表内引用，属候选。
   - UI：`uis_event_wm_*`（13 条，`UIButtonSoundData_WhiteMemory` 的 Keys
     Inventory/Start_Explore/Move-p/btn/Papertap/Paperpin 正好对上其中的
     inventory/startexp/movep/btn/paper_*/pin）、`uis_whitememory_{main,main_tab,intro,firstselect}`、
     通用 `nv_{buttonentry,select,needselect}`。
   - 打字音：`nv_textwriter`（全游戏剧情通用，52ms 极短单音）。
   - 环境床：`ambient_scn_coldwind` / `ambient_scn_wind` 仅作候选（表内零引用，录屏也无法对上）。

音频来源全部是 `audiogroup*_assets_<key>_<md5>.bundle`：
BGM 在 dp 池，SFX / UI 在 core 池。做法与姊妹小游戏 FADING AFFECTION 的
`build/export_fading_audio.py` 一致：按 `_assets_<key>_` 在已解密 catalog 里精确查
file_id → `v2.rebuild` 重建 bundle → UnityPy 取 `AudioClip.samples`（FSB5 直接解出 WAV）
→ ffmpeg libvorbis 编 ogg。

用法：
  set FFMPEG=C:\\Users\\...\\imageio_ffmpeg\\binaries\\ffmpeg-win-x86_64-v9.0.2.exe
  python build/export_whitememory_audio.py                 # 只补缺失（幂等）
  python build/export_whitememory_audio.py --force         # 全部重导
  python build/export_whitememory_audio.py --only sfx_wm_move,event_bgm_wm_forest
  python build/export_whitememory_audio.py --list          # 只打印 key 清单

FFMPEG 环境变量必须指向 ffmpeg.exe（PATH 里通常没有）。

输出：
  public/whitememory_audio/<key>.ogg
  public/data/whitememory_audio.json
    { "version", "generated", "items": {key: {...}}, "optionSfx": {...},
      "optionsWithoutSfx": [...], "recommendation": {...} }
"""
from __future__ import annotations

import argparse
import io
import json
import os
import re
import shutil
import sqlite3
import struct
import subprocess
import sys
import tempfile
import time
import wave
from collections import Counter
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parents[1]
SRC = Path(os.environ.get("NIKKE_SRC", r"E:/test/nikke_extract"))
sys.path.insert(0, str(SRC / "scripts"))
import export_cg_v2 as v2  # noqa: E402
import numpy as np  # noqa: E402
import UnityPy  # noqa: E402
import zstandard as zstd  # noqa: E402

OUT_DIR = ROOT / "public" / "whitememory_audio"
OUT_JSON = ROOT / "public" / "data" / "whitememory_audio.json"
STATIC = SRC / "staticdata"
OPTION_TABLE = STATIC / "EventTextAdventureSelectOptionTable.mpk"

# ---------- 表外 key ----------
# BGM：dp 池 audiogroup_assets_event_bgm_wm_*。曲名/作曲来自 JukeboxListTable.mpk
# （每行「音频 key → 曲名 → 作曲」，见报告）。静态表里没有任何 BGM 字段，
# 探索页按地点、结局页按结局类型播放，绑定在客户端代码里，所以这里全部标为候选。
BGM_KEYS = {
    "event_bgm_wm_forest": ("Glittering Leaves", "Simon jarc"),
    "event_bgm_wm_forest_alt": ("Glittering Leaves - Alt", "Simon jarc"),
    "event_bgm_wm_riverside": ("Dim-Flow", "Simon jarc"),
    "event_bgm_wm_riverside_alt": ("Dim-Flow - Alt", "Simon jarc"),
    "event_bgm_wm_outskirts": ("Remained Past", "Simon jarc"),
    "event_bgm_wm_outskirts_alt": ("Remained Past - Alt", "Simon jarc"),
    "event_bgm_wm_grassland": ("Liliweiss", "Cosmograph"),
    "event_bgm_wm_badend": ("White Memory - Bad Ending", "Simon jarc"),
    "event_bgm_wm_nmend": ("White Memory - Normal Ending", "Simon jarc"),
    "event_bgm_wm_trueend": ("White Memory - True Ending", "Simon jarc"),
    "event_bgm_wm_hiddenend": ("mind switch", "Cosmograph"),
    "event_bgm_overzone": ("OVER ZONE", "Cosmograph"),
}

# UI：core 池 audio groupui。前 13 个是 uis_event_wm_*（UIButtonSoundData_WhiteMemory
# 的 6 个按钮音键 Inventory / Start_Explore / Move-p / btn / Papertap / Paperpin 全部包含在内）。
UI_KEYS = {
    "uis_event_wm_btn": "UIButtonSoundData_WhiteMemory: btn；点选项/按钮",
    "uis_event_wm_inventory": "UIButtonSoundData_WhiteMemory: Inventory",
    "uis_event_wm_itemalreadyget": "资源池命名（道具已获得提示）",
    "uis_event_wm_itemget": "资源池命名（获得道具）",
    "uis_event_wm_iteminput": "资源池命名（道具放入/使用）",
    "uis_event_wm_movep": "UIButtonSoundData_WhiteMemory: Move-p（地图移动）",
    "uis_event_wm_paper_1": "UIButtonSoundData_WhiteMemory: Papertap 变体 1",
    "uis_event_wm_paper_2": "UIButtonSoundData_WhiteMemory: Papertap 变体 2",
    "uis_event_wm_paper_3": "UIButtonSoundData_WhiteMemory: Papertap 变体 3",
    "uis_event_wm_pin": "UIButtonSoundData_WhiteMemory: Paperpin（拍立得按钉）",
    "uis_event_wm_quickend": "资源池命名（快速结局）",
    "uis_event_wm_result": "资源池命名（结算）",
    "uis_event_wm_startexp": "UIButtonSoundData_WhiteMemory: Start_Explore（开始探索）",
    "uis_whitememory_main": "资源池命名：主菜单（进入/主界面音）",
    "uis_whitememory_main_tab": "资源池命名：主菜单页签",
    "uis_whitememory_intro": "资源池命名：开场",
    "uis_whitememory_firstselect": "资源池命名：首个地点选择",
    "nv_buttonentry": "adventure_scenario prefab 里有字面串；通用按钮进入音",
    "nv_select": "通用 UI 选择音（命名推断）",
    "nv_needselect": "通用 UI「需要选择」提示音（命名推断）",
}
TYPING_KEYS = {"nv_textwriter": "全游戏剧情通用打字机咔哒，52ms"}

# 环境床候选：表内零引用，录屏里也只是一层连续噪声、无法与任何 clip 对上，
# 因此只给「雪地/风」近义候选，前端若要用请自行试听。
AMBIENT_KEYS = {
    "ambient_chapter_overzone": "OVER ZONE 章节环境音（BGMTriggerTable 有 ambient_chapter_overzone），"
                                "与活动同场景，作为环境床候选",
    "ambient_scn_coldwind": "候选环境床（冷风）；无表内/代码证据",
    "ambient_scn_wind": "候选环境床（风）；无表内/代码证据",
}

FALLBACK_TABLE_KEYS = [
    "sfx_scn_snowwhiterifle", "sfx_wm_rifle", "sfx_wm_move", "sfx_wm_eat",
    "sfx_scn_crackle", "sfx_scn_heavytrip", "sfx_wm_camo", "sfx_wm_ghilliesuit",
    "sfx_wm_cutshort", "sfx_wm_cutlong", "sfx_wm_steelwire", "sfx_scn_splash",
    "sfx_wm_searchstones", "sfx_wm_doorcrash", "sfx_wm_book", "sfx_wm_putphotoframe",
    "sfx_wm_cookownself", "sfx_wm_cookrecipe", "sfx_wm_oldwoodenopen", "sfx_wm_take",
    "sfx_wm_stopmoving", "sfx_wm_keepmoving",
]

# 只有池里存在、表里没有的 wm 音效（UIButtonSoundData 之外的补充）
POOL_ONLY_SFX = {"sfx_wm_getitems": "资源池命名（获得道具音）"}


def evidence_for(meta: dict) -> str:
    ev = []
    if meta.get("table"):
        ev.append(f"表内引用：SelectOptionTable ×{meta['table']}")
    else:
        ev.append("表内无引用")
    if meta.get("title"):
        ev.insert(0, f"JukeboxListTable：{meta['title']} / {meta.get('composer')}")
    if meta.get("note"):
        ev.append(meta["note"])
    elif not meta.get("table") and not meta.get("title"):
        ev.append("仅资源池命名推断")
    return "；".join(ev)


def ffmpeg_exe() -> str:
    p = os.environ.get("FFMPEG") or shutil.which("ffmpeg")
    if not p:
        raise SystemExit("找不到 ffmpeg：请设置环境变量 FFMPEG 指向 ffmpeg.exe")
    return p


# ---------- 静态表：选项 → sfx ----------
def scan_option_table() -> tuple[dict, Counter, list] | None:
    """扫 EventTextAdventureSelectOptionTable。

    记录头固定 13 字节（flag1 + id4 + page4 + group4），随后是 tag=-(len+1) 的字符串字段。
    用「Locale_ 字符串往回 21 字节」定位记录起点，再用 tag/len 自洽校验，实测 128/128。
    """
    if not OPTION_TABLE.exists():
        return None
    raw = OPTION_TABLE.read_bytes()
    starts = []
    for m in re.finditer(rb"Locale_(?:SubScenario|Event|UI|Loot):", raw):
        s = m.start() - 21
        if s < 4:
            continue
        tag = struct.unpack_from("<i", raw, s + 13)[0]
        ln = struct.unpack_from("<I", raw, s + 17)[0]
        if tag >= 0 or ln != -tag - 1:
            continue
        starts.append(s)
    starts = sorted(set(starts))
    if not starts:
        return None

    def strings(st: int, end: int) -> list[str]:
        out, p = [], st
        while p + 8 <= end:
            tag = struct.unpack_from("<i", raw, p)[0]
            if -400 < tag < 0:
                ln = struct.unpack_from("<I", raw, p + 4)[0]
                if ln == -tag - 1 and p + 8 + ln <= end:
                    try:
                        s = raw[p + 8:p + 8 + ln].decode("utf-8")
                    except UnicodeDecodeError:
                        s = ""
                    if s:
                        out.append(s)
                        p += 8 + ln
                        continue
            p += 1
        return out

    option_sfx: dict[str, dict] = {}
    counts: Counter = Counter()
    no_sfx: list[dict] = []
    for k, st in enumerate(starts):
        end = starts[k + 1] if k + 1 < len(starts) else len(raw)
        rid = struct.unpack_from("<i", raw, st + 1)[0]
        page = struct.unpack_from("<i", raw, st + 5)[0]
        group = struct.unpack_from("<i", raw, st + 9)[0]
        ss = strings(st, end)
        text = next((s for s in ss if s.startswith("Locale_")), None)
        sfx = next((s for s in ss if re.match(r"(sfx|bgm|ambient|uis|nv)_", s)), None)
        rec = {"page": page, "opt": rid - page * 100, "group": group,
               "text": text, "sfx": sfx}
        if sfx:
            counts[sfx] += 1
            option_sfx[str(rid)] = rec
        else:
            no_sfx.append(rec)
    return option_sfx, counts, no_sfx


def needed_keys(option_sfx, counts) -> dict[str, dict]:
    keys: dict[str, dict] = {}
    for key, n in counts.items():
        keys[key] = {"kind": "sfx", "table": n}
    if not counts:  # 表解析失败时兜底
        for key in FALLBACK_TABLE_KEYS:
            keys[key] = {"kind": "sfx", "table": 0}
    for key, desc in POOL_ONLY_SFX.items():
        keys.setdefault(key, {"kind": "sfx", "note": desc})
    for key, (title, comp) in BGM_KEYS.items():
        keys[key] = {"kind": "bgm", "title": title, "composer": comp}
    for key, desc in UI_KEYS.items():
        keys[key] = {"kind": "ui", "note": desc}
    for key, desc in TYPING_KEYS.items():
        keys[key] = {"kind": "typing", "note": desc}
    for key, desc in AMBIENT_KEYS.items():
        keys[key] = {"kind": "ambient", "note": desc}
    return keys


# ---------- 资源池 ----------
def pools() -> list[str]:
    out = []
    for d in sorted(p.name for p in v2.ROOT.iterdir() if p.is_dir()):
        if (v2.ROOT / d / "chunk" / "store.cdb").exists():
            out.append(d)
    return out


def find_bundles(cat: sqlite3.Connection, key: str) -> list[tuple[int, str]]:
    """`_assets_<key>_` 子串匹配。注意 `..._forest_alt_` 也会命中 `..._forest_`，
    所以候选全部试一遍，由 pick_clip 按同名优先挑。"""
    return cat.execute(
        "select file_id, key from files_chunktype where instr(key, ?) > 0",
        (f"_assets_{key}_",),
    ).fetchall()


def clips_of(pool: str, bkey: str) -> dict[str, tuple[bytes, float, int, int]]:
    """重建 bundle，返回 {AudioClip 名: (WAV 字节, 秒数, 采样率, 声道)}。"""
    cat = sqlite3.connect(v2.manifest_path(pool))
    table = v2.cidx_map(pool)
    cdb = v2.ROOT / pool / "chunk" / "store.cdb"
    dec = zstd.ZstdDecompressor()
    try:
        row = cat.execute("select file_id from files_chunktype where key=?", (bkey,)).fetchone()
        if not row:
            return {}
        data, _, missing = v2.rebuild(cat, table, cdb, dec, row[0], cdb.stat().st_size)
    finally:
        cat.close()
    if missing or not data:
        return {}
    env = UnityPy.load(io.BytesIO(data))
    out: dict[str, tuple[bytes, float, int, int]] = {}
    for o in env.objects:
        if o.type.name != "AudioClip":
            continue
        try:
            name = o.peek_name()
        except Exception:
            continue
        d = o.read()
        if not d.samples:
            continue
        raw = next(iter(d.samples.values()))
        try:
            with wave.open(io.BytesIO(raw)) as w:
                sec = w.getnframes() / float(w.getframerate() or 1)
                sr, ch = w.getframerate(), w.getnchannels()
        except Exception:
            sec = float(getattr(d, "m_Length", 0.0) or 0.0)
            sr, ch = int(getattr(d, "m_Frequency", 0) or 0), int(getattr(d, "m_Channels", 0) or 0)
        out[name] = (raw, sec, sr, ch)
    return out


def resolve_aggregate(key: str, available: list[str]):
    """兜底：fd 池的聚合音频 bundle（audiogroup*_assets_all_*.bundle）里一个 bundle
    装了几百条 clip（环境音 572 条），bundle 名不带单个 key，只能按 AudioClip 名匹配。"""
    order = ["fd", "core", "dp"] + [p for p in available if p not in ("fd", "core", "dp")]
    for pool in order:
        try:
            cat = sqlite3.connect(v2.manifest_path(pool))
            cands = cat.execute(
                "select file_id, key from files_chunktype where key like '%audiogroup%assets_all%'"
            ).fetchall()
            cat.close()
        except sqlite3.OperationalError:
            continue
        for fid, bkey in cands:
            cat = sqlite3.connect(v2.manifest_path(pool))
            table = v2.cidx_map(pool)
            cdb = v2.ROOT / pool / "chunk" / "store.cdb"
            dec = zstd.ZstdDecompressor()
            try:
                data, _, missing = v2.rebuild(cat, table, cdb, dec, fid, cdb.stat().st_size)
            finally:
                cat.close()
            if missing or not data:
                continue
            env = UnityPy.load(io.BytesIO(data))
            for o in env.objects:
                if o.type.name != "AudioClip":
                    continue
                try:
                    if o.peek_name() != key:
                        continue
                except Exception:
                    continue
                d = o.read()
                if not d.samples:
                    continue
                raw = next(iter(d.samples.values()))
                try:
                    with wave.open(io.BytesIO(raw)) as w:
                        sec = w.getnframes() / float(w.getframerate() or 1)
                        sr, ch = w.getframerate(), w.getnchannels()
                except Exception:
                    sec = float(getattr(d, "m_Length", 0.0) or 0.0)
                    sr, ch = int(getattr(d, "m_Frequency", 0) or 0), int(getattr(d, "m_Channels", 0) or 0)
                return pool, fid, bkey, key, raw, sec, sr, ch
    return None


def resolve(key: str, available: list[str]):
    """在资源池里找音频 key，返回 (pool, file_id, bundle, clip名, wav, sec, sr, ch)。

    择优规则与姊妹脚本一致：同名 > `_loop` > 其它派生 > `_intro`，同级取更长。
    BGM 在 dp，SFX/UI 在 core；按 dp → core → 其余池的顺序扫。
    `_assets_<key>_` 精确命中失败时，回退到 fd 的聚合音频 bundle 按 clip 名找。
    """
    order = ["dp", "core"] + [p for p in available if p not in ("dp", "core")]
    best = None
    for pool in order:
        try:
            cat = sqlite3.connect(v2.manifest_path(pool))
            cands = find_bundles(cat, key)
            cat.close()
        except sqlite3.OperationalError:
            continue
        for idx, (fid, bkey) in enumerate(cands):
            try:
                clips = clips_of(pool, bkey)
            except Exception:
                continue
            for name, (raw, sec, sr, ch) in clips.items():
                if name != key and not name.startswith(key + "_"):
                    continue
                if name == key:
                    pri = 0
                elif name.endswith("_loop"):
                    pri = 1
                elif name.endswith("_intro"):
                    pri = 3
                else:
                    pri = 2
                cand = (pri, -sec, pool, fid, bkey, name, raw, sec, sr, ch)
                if best is None or cand[:2] < best[:2]:
                    best = cand
    if best is not None:
        _, _, pool, fid, bkey, name, raw, sec, sr, ch = best
        return pool, fid, bkey, name, raw, sec, sr, ch
    return resolve_aggregate(key, available)


# ---------- 编码 ----------
NORM = "loudnorm=I=-20:TP=-1.5:LRA=11"
LOOP_WINDOWS = (0.8, 1.2, 1.8, 2.5)
LOOP_CURVES = ("qsin", "tri")


def read_mono(path: Path) -> tuple[np.ndarray, int]:
    with wave.open(str(path)) as r:
        sr = r.getframerate()
        return np.frombuffer(r.readframes(r.getnframes()), dtype="<i2").astype(np.float32), sr


def seam_cost(y: np.ndarray, sr: int) -> float:
    """首尾相接后，接缝 ±33ms 的二阶差分相对全片中位数（≈1 表示接得住）。"""
    loop = np.concatenate([y, y])
    rough = np.abs(np.diff(loop, 2))
    c = len(y)
    m = max(1, int(sr * 0.033))
    return float(np.mean(rough[c - m:c + m]) / (np.median(rough) + 1e-9))


def crossfade(src: Path, dest: Path, ff: str, win: float, curve: str) -> None:
    fc = ("[0:a]asplit=2[a0][a1];"
          f"[a0]atrim=start={win},asetpts=PTS-STARTPTS[body];"
          f"[a1]atrim=duration={win},asetpts=PTS-STARTPTS[head];"
          f"[body][head]acrossfade=d={win}:c1={curve}:c2={curve}[out]")
    subprocess.run([ff, "-y", "-hide_banner", "-loglevel", "error", "-i", str(src),
                    "-filter_complex", fc, "-map", "[out]", "-c:a", "pcm_s16le", str(dest)],
                   check=True)


def wav_meta(raw: bytes) -> tuple[float, int, int, float]:
    """(秒数, 采样率, 声道, RMS dBFS)。"""
    with wave.open(io.BytesIO(raw)) as w:
        sr, ch = w.getframerate(), w.getnchannels()
        data = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float32) / 32768.0
        sec = w.getnframes() / float(sr or 1)
    rms = float(20 * np.log10(np.sqrt(np.mean(data ** 2)) + 1e-9))
    return sec, sr, ch, rms


def probe_seconds(path: Path, ff: str) -> float:
    p = subprocess.run([ff, "-hide_banner", "-i", str(path), "-f", "null", "-"],
                       capture_output=True, text=True)
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", p.stderr)
    if not m:
        return 0.0
    h, mi, s = m.groups()
    return int(h) * 3600 + int(mi) * 60 + float(s)


def encode(raw: bytes, dest: Path, ff: str, tmp: Path, kind: str) -> tuple[float, int, int, float, str]:
    """转 ogg，返回 (秒数, 采样率, 声道, RMS dBFS, 处理说明)。

    ambient：先 loudnorm 拉平响度，再把开头 F 秒叠到尾部做无缝循环（窗口/曲线按
    seam_cost 实测择优，「不拼」也参与比较）。顺序不能反：loudnorm 是动态增益。
    其它 kind 直接编，BGM 保留立体声、不做下混。
    short SFX（<1s）用 -q:a 4 省体积，其余 -q:a 5。
    """
    src = tmp / (dest.stem + ".wav")
    src.write_bytes(raw)
    sec, sr, ch, rms = wav_meta(raw)
    q = 4 if kind != "bgm" and sec < 1.0 else 5
    how = ""
    if kind != "ambient":
        subprocess.run([ff, "-y", "-hide_banner", "-loglevel", "error", "-i", str(src),
                        "-c:a", "libvorbis", "-q:a", str(q), str(dest)], check=True)
        src.unlink(missing_ok=True)
        return probe_seconds(dest, ff), sr, ch, rms, how

    # ---- 环境床 ----
    norm = tmp / (dest.stem + ".norm.wav")
    subprocess.run([ff, "-y", "-hide_banner", "-loglevel", "error", "-i", str(src),
                    "-af", NORM, "-ar", "44100", str(norm)], check=True)
    mono = tmp / (dest.stem + ".mono.wav")
    subprocess.run([ff, "-y", "-hide_banner", "-loglevel", "error", "-i", str(norm),
                    "-ac", "1", str(mono)], check=True)
    y, ysr = read_mono(mono)
    best = (seam_cost(y, ysr), 0.0, "none")
    for win in LOOP_WINDOWS:
        if win > len(y) / ysr * 0.35:
            continue
        for curve in LOOP_CURVES:
            cand = tmp / (dest.stem + f".try{win}.wav")
            crossfade(norm, cand, ff, win, curve)
            z, zsr = read_mono(cand)
            cost = seam_cost(z, zsr)
            cand.unlink(missing_ok=True)
            if cost < best[0]:
                best = (cost, win, curve)
    cost, win, curve = best
    body = norm if win == 0 else tmp / (dest.stem + ".loop.wav")
    if win:
        crossfade(norm, body, ff, win, curve)
    subprocess.run([ff, "-y", "-hide_banner", "-loglevel", "error", "-i", str(body),
                    "-c:a", "libvorbis", "-q:a", "5", str(dest)], check=True)
    rms = wav_meta(body.read_bytes())[3]
    how = (f"loop {win}s/{curve} {cost:.2f}x" if win else f"无需拼接 {cost:.2f}x")
    for p in (src, norm, mono, body):
        p.unlink(missing_ok=True)
    return probe_seconds(dest, ff), 44100, ch, rms, how


def safe(key: str) -> str:
    return re.sub(r"[^\w.-]+", "_", key)


# ---------- 建议 ----------
RECOMMENDATION = {
    "volumes": {"bgm": 0.75, "ambient": 0.5, "sfx": 0.85, "ui": 0.8, "typing": 0.45},
    "uiClick": ["uis_event_wm_btn", "uis_whitememory_main", "uis_whitememory_main_tab"],
    "uiStart": ["uis_whitememory_main", "uis_whitememory_intro"],
    "uiMapSelect": ["uis_whitememory_firstselect", "uis_event_wm_movep", "uis_event_wm_pin"],
    "uiInventory": ["uis_event_wm_inventory", "uis_event_wm_itemget",
                    "uis_event_wm_iteminput", "uis_event_wm_itemalreadyget",
                    "sfx_wm_getitems"],
    "uiEnding": ["uis_event_wm_result", "uis_event_wm_quickend"],
    "typing": "nv_textwriter",
    "exploreBgm": {"forest": "event_bgm_wm_forest", "riverside": "event_bgm_wm_riverside",
                   "outskirts": "event_bgm_wm_outskirts", "grassland": "event_bgm_wm_grassland",
                   "_alt": "同名 _alt 变体，可能是另一时段/番外篇"},
    "endingBgm": {"bad": "event_bgm_wm_badend", "normal": "event_bgm_wm_nmend",
                  "true": "event_bgm_wm_trueend", "hidden": "event_bgm_wm_hiddenend"},
    "menuBgmCandidates": ["event_bgm_overzone", "event_bgm_wm_grassland",
                          "event_bgm_wm_hiddenend"],
    "ambientCandidates": ["ambient_chapter_overzone", "ambient_scn_coldwind", "ambient_scn_wind"],
    "notes": [
        "BGM 全部是候选：静态表没有 BGM 字段，资源池里 event_bgm_wm_* 这套 key 明显是"
        "为本小游戏做的（forest/riverside/outskirts/grassland + badend/nmend/trueend/hiddenend），"
        "但主菜单曲没有对应的 wm key；event_bgm_overzone 是活动主题曲，作为主菜单候选。",
        "录屏音轨里没有任何可对上的游戏音频（BGM 全长互相关 r<0.04，41 条 SFX 的 r≈0），"
        "所以录屏不能用来确认 BGM/环境床。",
        "环境床 ambient_scn_coldwind / ambient_scn_wind 只是通用雪地/风候选，无表内引用。",
    ],
}


def write_manifest(items: dict) -> dict:
    return {
        "version": 1,
        "generated": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "source": {
            "pools": "core(UI/SFX) + dp(BGM) + fd(仅参考，未导出)",
            "naming": "audiogroup*_assets_<key>_<md5>.bundle",
            "table": "staticdata/EventTextAdventureSelectOptionTable.mpk",
            "jukebox": "staticdata/JukeboxListTable.mpk",
        },
        "items": items,
        "recommendation": RECOMMENDATION,
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="已存在的也重导")
    ap.add_argument("--only", help="逗号分隔的 key 白名单")
    ap.add_argument("--list", action="store_true", help="只打印 key 清单，不导出")
    args = ap.parse_args()

    scan = scan_option_table()
    if scan is None:
        print("警告：EventTextAdventureSelectOptionTable.mpk 解析失败，表内 key 用兜底清单",
              flush=True)
        option_sfx, counts, no_sfx = {}, Counter(), []
    else:
        option_sfx, counts, no_sfx = scan
        print(f"表扫描：{len(option_sfx) + len(no_sfx)} 条选项，{len(option_sfx)} 条带 sfx，"
              f"{len(counts)} 个不同 key，{len(no_sfx)} 条无 sfx", flush=True)

    keys = needed_keys(option_sfx, counts)
    if args.only:
        want = {k.strip() for k in args.only.split(",") if k.strip()}
        unknown = want - set(keys)
        if unknown:
            print("警告：以下 key 不在清单里：" + ", ".join(sorted(unknown)), flush=True)
        keys = {k: v for k, v in keys.items() if k in want}

    if args.list:
        for k, meta in sorted(keys.items()):
            print(f"  {meta['kind']:7} {k}")
        return

    ff = ffmpeg_exe()
    available = pools()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix="whitememory_audio_"))
    print(f"需要 {len(keys)} 个音频（" +
          " / ".join(f"{k} {sum(1 for v in keys.values() if v['kind'] == k)}"
                     for k in ("bgm", "sfx", "ui", "typing", "ambient")) +
          f"），资源池：{available}", flush=True)

    old = {}
    if OUT_JSON.exists():
        try:
            prev = json.loads(OUT_JSON.read_text(encoding="utf-8"))
            old = prev.get("items", prev) if isinstance(prev, dict) else {}
        except Exception:
            old = {}
    items: dict[str, dict] = dict(old)

    missing: list[str] = []
    t0 = time.time()
    for n, (key, meta) in enumerate(sorted(keys.items()), 1):
        kind = meta["kind"]
        dest = OUT_DIR / f"{safe(key)}.ogg"
        if dest.exists() and not args.force and key in items:
            items[key].update({"kind": kind, "evidence": evidence_for(meta)})
            if kind == "bgm":
                items[key]["title"] = meta.get("title")
                items[key]["composer"] = meta.get("composer")
            print(f"  [{n}/{len(keys)}] 跳过（已存在）：{key}", flush=True)
            continue
        try:
            hit = resolve(key, available)
        except Exception as e:
            hit = None
            print(f"  [{n}/{len(keys)}] 解析失败 {key}: {e}", flush=True)
        if not hit:
            missing.append(key)
            print(f"  [{n}/{len(keys)}] 找不到音轨：{key}", flush=True)
            continue
        pool, fid, bkey, clip, raw, src_sec, src_sr, src_ch = hit
        try:
            dur, sr, ch, rms, how = encode(raw, dest, ff, tmp, kind)
        except subprocess.CalledProcessError as e:
            missing.append(key)
            print(f"  [{n}/{len(keys)}] ffmpeg 失败 {key}: {e}", flush=True)
            continue
        ev = evidence_for(meta)
        item = {
            "key": key, "kind": kind,
            "f": f"/whitememory_audio/{dest.name}",
            "dur": round(dur or src_sec, 3), "sr": sr, "ch": ch,
            "rms": round(rms, 1), "bytes": dest.stat().st_size,
            "pool": pool, "file_id": fid, "bundle": Path(bkey).name,
            "clip": clip, "evidence": ev,
        }
        if kind == "bgm":
            item["title"] = meta.get("title")
            item["composer"] = meta.get("composer")
        if how:
            item["proc"] = how
        items[key] = item
        print(f"  [{n}/{len(keys)}] {key} <- {pool} {src_sec:.2f}s {src_sr}Hz/{src_ch}ch "
              f"{how} {dest.stat().st_size // 1024}KB", flush=True)

    shutil.rmtree(tmp, ignore_errors=True)
    items = {k: items[k] for k in sorted(items)}
    manifest = write_manifest(items)
    manifest["optionSfx"] = option_sfx
    manifest["optionsWithoutSfx"] = no_sfx
    manifest["tableSfxKeys"] = sorted(counts)
    OUT_JSON.write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n",
                        encoding="utf-8")
    total = sum(i.get("bytes", 0) for i in items.values())
    print(f"完成：写出 {len(items)} 条到 {OUT_DIR}（{total / 1048576:.2f} MB），"
          f"缺 {len(missing)} 条，{time.time() - t0:.0f}s", flush=True)
    if missing:
        print("缺失清单：" + ", ".join(missing), flush=True)


if __name__ == "__main__":
    main()
