#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""角色数据一键刷新 + 体检（NIKKE 自建 wiki）。

跑完整链路：本地化字符串 → 技能表 → 技能图标 → 属性曲线 → 角色元数据，
最后打印体检报告，指出哪些角色缺技能 / 缺属性 / 缺图标。

    python refresh_char_data.py                    # 全流程 + 汇总体检
    python refresh_char_data.py --check-only       # 只体检，不构建
    python refresh_char_data.py --only 522,34      # 额外详细打印指定角色
    python refresh_char_data.py --skip-static      # 已知 staticdata/decrypted 是新的

路径可用环境变量覆盖：NIKKE_SRC（解包工程）、NIKKE_WEB（wiki 工程）、NIKKE_PY（python）。
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

SRC = Path(os.environ.get("NIKKE_SRC", r"E:/test/nikke_extract"))
WEB = Path(os.environ.get("NIKKE_WEB", r"E:/test/nikke-web"))
PY = os.environ.get("NIKKE_PY", sys.executable)
STATIC = SRC / "staticdata"
DECRYPTED = SRC / "decrypted"
PACK = Path(os.environ.get(
    "NIKKE_STATIC_PACK",
    Path(os.environ.get("LOCALAPPDATA", "")) / "Temp/com_proximabeta/NIKKE/StaticData.pack"))
WEB_DATA = WEB / "public" / "data"
SKILLICON = WEB / "public" / "skillicon"

SEP = "=" * 62

# 有技能/属性数据但游戏内不可招募的剧情、NPC、敌方单位：没有元素属性，
# 不应计入「缺 element」告警，也不该为了消警硬填一个错的属性。
#   13  玛丽安          主线剧情形态（玩家持有的是「玛丽安：女王」）
#   610 机甲神谢芙蒂     剧情/活动用机甲形态
#   901 舒恩            NPC
#   907 谢芙蒂          NPC（方舟技术人员）
#   993 机甲谢芙蒂       剧情/活动用机甲形态
# 判定依据：这些 id 从未进入招募池，也没有站姿 Spine（char_spine.json 无条目）。
# 新角色如果确实可抽可练，照常补 ELEMENT_MANUAL；只有确认是 NPC 才加到这里。
NON_COMBAT_IDS = {"13", "610", "901", "907", "993"}


def rel_time(p: Path) -> str:
    if not p.exists():
        return "缺失"
    return time.strftime("%m-%d %H:%M", time.localtime(p.stat().st_mtime))


def newest_mtime(d: Path, pattern: str = "*.mpk") -> float:
    if not d.exists():
        return 0.0
    return max((f.stat().st_mtime for f in d.glob(pattern)), default=0.0)


def newest_tree_mtime(d: Path) -> float:
    if not d.exists():
        return 0.0
    return max((f.stat().st_mtime for f in d.rglob("*") if f.is_file()), default=0.0)


def run(label: str, cmd: list[str], cwd: Path) -> tuple[bool, str]:
    print(f"  → {label} …", end="", flush=True)
    t0 = time.time()
    try:
        r = subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=1800)
    except Exception as exc:  # noqa: BLE001
        print(f" 失败：{exc}")
        return False, str(exc)
    dt = time.time() - t0
    if r.returncode != 0:
        print(f" 失败（{dt:.1f}s）")
        tail = (r.stderr or r.stdout or "").strip().splitlines()[-12:]
        for line in tail:
            print("     " + line)
        return False, "\n".join(tail)
    last = [ln for ln in (r.stdout or "").strip().splitlines() if ln.strip()][-2:]
    print(f" 完成（{dt:.1f}s）")
    for line in last:
        print("     " + line.strip())
    return True, r.stdout


# ---------------------------------------------------------------- 前置检查

def preflight(skip_static: bool) -> list[str]:
    print(SEP)
    print("前置检查")
    warn: list[str] = []
    print(f"  解包工程 {SRC}  {'OK' if SRC.exists() else '缺失'}")
    print(f"  wiki 工程 {WEB}  {'OK' if WEB.exists() else '缺失'}")
    if not SRC.exists() or not WEB.exists():
        sys.exit("工程路径不对，用 NIKKE_SRC / NIKKE_WEB 覆盖")

    s_mt = newest_mtime(STATIC)
    p_mt = PACK.stat().st_mtime if PACK.exists() else 0
    print(f"  staticdata/ 最新表 {rel_time(STATIC)}   客户端 pack {rel_time(PACK)}")
    if not skip_static:
        if p_mt > s_mt + 60:
            warn.append("客户端缓存 pack 比 staticdata/ 新 → 先跑 "
                        "`python scripts/fetch_staticdata.py`（见 nikke-extract skill）")
        elif s_mt == 0:
            warn.append("staticdata/ 为空 → 先跑 `python scripts/fetch_staticdata.py`")

    d_mt = newest_tree_mtime(DECRYPTED)
    print(f"  decrypted/ {rel_time(DECRYPTED)}")
    if d_mt and s_mt and d_mt < s_mt - 86400:
        warn.append("decrypted/ 明显早于 staticdata/ → 建议重跑 `decrypt_nkdb_batch.py`")

    for f in ("build/build_characters.py", "build/export_char_skills.py"):
        if not (WEB / f).exists():
            warn.append(f"缺少 {f}，wiki 工程结构可能变了")

    for w in warn:
        print(f"  ! {w}")
    return warn


# ---------------------------------------------------------------- 构建

def build_all() -> list[tuple[str, bool]]:
    print(SEP)
    print("构建")
    results: list[tuple[str, bool]] = []

    steps = [
        ("角色 / 技能字符串", [PY, "build/build_characters.py"], WEB),
        ("技能表 char_skills.json", [PY, "build/export_char_skills.py"], WEB),
        ("技能图标", [PY, "build/export_skill_icons.py"], WEB),
        ("属性曲线", [PY, str(SRC / "scripts" / "export_char_stats.py")], SRC),
        ("角色元数据", ["node", "build/export_char_meta.mjs"], WEB),
    ]
    for label, cmd, cwd in steps:
        if cmd[0] == "node" and shutil.which("node") is None:
            print(f"  → {label} 跳过：PATH 里没有 node")
            results.append((label, False))
            continue
        if not Path(cmd[1]).exists() and not (cwd / cmd[1]).exists():
            print(f"  → {label} 跳过：找不到 {cmd[1]}")
            results.append((label, False))
            continue
        ok, _ = run(label, cmd, cwd)
        results.append((label, ok))

    # export_char_stats.py 写的是 staging/，要搬到 public/data/
    src_stats = SRC / "staging" / "char_stats.json"
    dst_stats = WEB_DATA / "char_stats.json"
    if src_stats.exists():
        shutil.copy2(src_stats, dst_stats)
        print(f"  → 属性曲线已同步 {dst_stats.relative_to(WEB)}")
    return results


# ---------------------------------------------------------------- 体检

def load(p: Path, default=None):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return default


def audit(only: list[str]) -> int:
    print(SEP)
    print("体检")
    problems = 0

    chars = load(WEB_DATA / "characters.json", {}) or {}
    char_items = chars.get("items", []) if isinstance(chars, dict) else []
    skills = load(WEB_DATA / "char_skills.json", {}) or {}
    meta = load(WEB_DATA / "char_meta.json", {}) or {}
    stats = load(WEB_DATA / "char_stats.json", {}) or {}

    print(f"  characters.json  {len(char_items)} 条")
    print(f"  char_skills.json {skills.get('total', 0)} 角色 / "
          f"{sum(len(v) for v in skills.get('items', {}).values())} 条技能")
    print(f"  char_meta.json   {len(meta)} 条")
    print(f"  char_stats.json  {len(stats)} 条")

    # 漏图标的技能
    missing_icon = []
    for uid, arr in (skills.get("items") or {}).items():
        for s in arr:
            ic = s.get("icon") or ""
            if ic and not (SKILLICON / f"{ic}.webp").exists():
                missing_icon.append((uid, s.get("sid"), ic))
    if missing_icon:
        problems += 1
        print(f"\n  ! 缺技能图标 {len(missing_icon)} 个（跑 export_skill_icons.py）")
        for r in missing_icon[:8]:
            print(f"     uid={r[0]} sid={r[1]} icon={r[2]}")

    # 有角色条目但没技能
    no_skill = [c for c in char_items if str(c.get("id")) not in (skills.get("items") or {})]
    if no_skill:
        print(f"\n  · 无技能数据的角色 {len(no_skill)} 个"
              f"（NPC/未上线属正常，新角色要警惕）")
        names = "、".join(f"{c.get('name')}({c.get('id')})" for c in no_skill[:12])
        print(f"     {names}{' …' if len(no_skill) > 12 else ''}")

    # 缺属性 —— 只看「有技能的可战斗角色」，NPC 缺 element 是正常的，不报警
    skill_ids = set((skills.get("items") or {})) - NON_COMBAT_IDS
    name_of = {str(c.get("id")): c.get("name") for c in char_items}
    no_elem = [k for k, v in meta.items()
               if not (v or {}).get("element") and k in skill_ids]
    if no_elem:
        print(f"\n  · 可战斗角色缺 element {len(no_elem)} 个"
              f"（新角色八成在这里；补 build/export_char_meta.mjs 的 ELEMENT_MANUAL）")
        print("     " + "、".join(f"{name_of.get(k, '?')}({k})" for k in no_elem[:12])
              + (" …" if len(no_elem) > 12 else ""))
    else:
        print("\n  · 可战斗角色 element 全覆盖")

    # 缺属性曲线（只统计有技能的角色）
    no_stats = [k for k in skill_ids if k not in stats]
    if no_stats:
        print(f"\n  · 有技能但缺属性曲线 {len(no_stats)} 个（跑 export_char_stats.py）: "
              + "、".join(f"{name_of.get(k, '?')}({k})" for k in no_stats[:10]))
    else:
        print("  · 可战斗角色属性曲线全覆盖")

    # 指定角色详细
    for uid in only:
        print(f"\n  角色 {uid}:")
        arr = (skills.get("items") or {}).get(uid)
        if not arr:
            problems += 1
            print("     技能：**空** —— 检查 characters.json 的 id 是否正确、"
                  "Locale_Skill 里 {sid}_name 是否存在")
        else:
            for s in arr:
                print(f"     {s.get('sid')}  {s.get('kind')}  {s.get('name')}  "
                      f"levels={s.get('levels')}  icon={s.get('icon')}")
        m = meta.get(uid)
        print(f"     meta: {m}")
        if m and not m.get("element"):
            problems += 1
            print("     ! element 缺失（人工补 ELEMENT_MANUAL）")

    print()
    if problems:
        print(f"体检发现 {problems} 处硬问题（见上）")
    else:
        print("体检通过：技能/图标/属性无硬缺口")
    return problems


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check-only", action="store_true", help="只体检")
    ap.add_argument("--skip-static", action="store_true", help="不提示 staticdata 刷新")
    ap.add_argument("--only", default="", help="重点角色 id，逗号分隔，如 522,34")
    args = ap.parse_args()

    only = [x.strip() for x in args.only.split(",") if x.strip()]
    preflight(args.skip_static)

    if not args.check_only:
        results = build_all()
        bad = [label for label, ok in results if not ok]
        if bad:
            print(f"\n  ! 构建有失败项：{'、'.join(bad)}")

    return audit(only)


if __name__ == "__main__":
    sys.exit(main())
