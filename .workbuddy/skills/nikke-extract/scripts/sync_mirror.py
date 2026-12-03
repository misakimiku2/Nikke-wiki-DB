#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 nikke-extract skill 从权威源同步到项目级镜像。

同一套 skill 放在两处：
  权威源  C:/Users/Miku/.workbuddy/skills/nikke-extract/          （user-level）
  镜像    E:/test/nikke-web/.workbuddy/skills/nikke-extract/      （project-level）

只改权威源，然后跑本脚本，不要手工两边改。

    python sync_mirror.py            # 同步（先清掉镜像里多余的文件）
    python sync_mirror.py --check    # 只比对，报告差异，不写盘

路径可用 SKILL_MIRROR_SRC / SKILL_MIRROR_DST 覆盖；镜像默认落在
%NIKKE_WEB%/.workbuddy/skills/nikke-extract。
"""
from __future__ import annotations

import argparse
import hashlib
import os
import shutil
import sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

HERE = Path(__file__).resolve()
SRC = Path(os.environ.get("SKILL_MIRROR_SRC", HERE.parents[1]))

_default_web = Path(os.environ.get("NIKKE_WEB", r"E:/test/nikke-web"))
DST = Path(os.environ.get(
    "SKILL_MIRROR_DST",
    _default_web / ".workbuddy" / "skills" / "nikke-extract",
))

SKIP_DIRS = {"__pycache__", ".pytest_cache", ".git"}
SKIP_SUFFIX = {".pyc", ".pyo"}


def want(p: Path) -> bool:
    if any(part in SKIP_DIRS for part in p.parts):
        return False
    return p.suffix.lower() not in SKIP_SUFFIX


def digest(p: Path) -> str:
    h = hashlib.md5()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def walk(root: Path) -> dict[str, Path]:
    if not root.is_dir():
        return {}
    return {
        str(p.relative_to(root)).replace("\\", "/"): p
        for p in root.rglob("*")
        if p.is_file() and want(p.relative_to(root))
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="只比对，不写盘")
    args = ap.parse_args()

    if not SRC.is_dir():
        sys.exit(f"权威源不存在：{SRC}")

    src_files = walk(SRC)
    dst_files = walk(DST)

    added = sorted(set(src_files) - set(dst_files))
    removed = sorted(set(dst_files) - set(src_files))
    changed = sorted(k for k in set(src_files) & set(dst_files)
                     if digest(src_files[k]) != digest(dst_files[k]))

    print(f"权威源 {SRC}")
    print(f"镜像   {DST}")
    print(f"源 {len(src_files)} 个文件 / 镜像 {len(dst_files)} 个")
    for label, items in (("新增", added), ("内容不同", changed), ("镜像多余", removed)):
        if items:
            print(f"  {label} {len(items)}:")
            for k in items:
                print(f"    {k}")
    if not (added or changed or removed):
        print("  两份一致。")
        return 0

    if args.check:
        print("\n--check 模式，未写盘。")
        return 1

    DST.mkdir(parents=True, exist_ok=True)
    for k in removed:
        dst_files[k].unlink()
        # 顺手清掉空目录，保持镜像干净
        parent = dst_files[k].parent
        while parent != DST and parent.is_dir() and not any(parent.iterdir()):
            parent.rmdir()
            parent = parent.parent
    for k in added + changed:
        target = DST / k
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src_files[k], target)

    print(f"\n已同步：{len(added)} 新增 / {len(changed)} 覆盖 / {len(removed)} 删除")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
