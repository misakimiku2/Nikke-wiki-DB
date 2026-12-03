# -*- coding: utf-8 -*-
"""按 NPC 名字/ID 导出剧情上下文，供角色介绍撰写使用。

重量级 NPC（跨主线/活动/支线、出场段落多）会自动按段落边界分块，
并生成 manifest.txt，必须按清单顺序读完全部文件。

用法：
  python .trae/skills/npc-profile-writer/scripts/npc_context.py --name "玛丽亚博士"
  python .trae/skills/npc-profile-writer/scripts/npc_context.py --name "安德森" --alias "副司令"
  python .trae/skills/npc-profile-writer/scripts/npc_context.py --id 903 --chunk-lines 1500
"""
import argparse
import json
import shutil
import sqlite3
import sys
import tempfile
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parents[4]
DB = ROOT / "data" / "nikke.db"
OUT_ROOT = Path(tempfile.gettempdir()) / "nikke_npc"


def find_entries(con, name=None, cid=None):
    if cid is not None:
        return con.execute(
            "SELECT id, code, name_zh, name_en, name_ja, name_ko, speaker_id,"
            " line_count, has_desc FROM character_entries WHERE id=?", (cid,)
        ).fetchall()
    like = f"%{name}%"
    return con.execute(
        "SELECT id, code, name_zh, name_en, name_ja, name_ko, speaker_id,"
        " line_count, has_desc FROM character_entries"
        " WHERE name_zh LIKE ? OR name_en LIKE ? OR name_ja LIKE ? OR name_ko LIKE ?"
        " OR code=? OR speaker_id=?"
        " ORDER BY line_count DESC, id",
        (like, like, like, like, name, name),
    ).fetchall()


def speaker_ids_for(con, entry):
    speaker_id = entry[6]
    ids = {speaker_id} if speaker_id else set()
    for r in con.execute(
            "SELECT speaker_id FROM characters WHERE name_zh=? AND speaker_id IS NOT NULL",
            (entry[2],)):
        ids.add(r[0])
    for r in con.execute("SELECT DISTINCT speaker_id FROM story_lines WHERE speaker_id LIKE ?",
                         (f"{speaker_id}%",)):
        ids.add(r[0])
    return sorted(x for x in ids if x)


def collect_segments(con, ids, names):
    marks = ",".join("?" * len(ids))
    appearances = con.execute(
        f"SELECT DISTINCT s.id, s.unit_id, s.sort_order, s.title, u.category, u.title"
        f" FROM story_lines l"
        f" JOIN story_segments s ON s.id=l.segment_id"
        f" JOIN story_units u ON u.id=l.unit_id"
        f" WHERE l.speaker_id IN ({marks})"
        f" ORDER BY u.id, s.sort_order", ids
    ).fetchall()

    likes = " OR ".join("l.text_zh LIKE ?" for _ in names)
    mentions = con.execute(
        f"SELECT DISTINCT s.id, s.unit_id, s.sort_order, s.title, u.category, u.title"
        f" FROM story_lines l"
        f" JOIN story_segments s ON s.id=l.segment_id"
        f" JOIN story_units u ON u.id=l.unit_id"
        f" WHERE ({likes})"
        f" AND s.id NOT IN (SELECT segment_id FROM story_lines WHERE speaker_id IN ({marks}))"
        f" ORDER BY u.id, s.sort_order",
        (*[f"%{n}%" for n in names], *ids)
    ).fetchall()
    return appearances, mentions


def segment_blocks(con, segments):
    blocks = []
    for sid, uid, so, stitle, cat, utitle in segments:
        lines = [f"\n===== [{cat}] 单元 {uid}《{utitle}》 段落 {so}：{stitle} ====="]
        for sp, txt in con.execute(
                "SELECT speaker, text_zh FROM story_lines WHERE segment_id=? ORDER BY seq", (sid,)):
            lines.append(f"[{sp or '旁白'}] {(txt or '').replace(chr(10), ' ')}")
        blocks.append(lines)
    return blocks


def split_chunks(blocks, limit):
    chunks, cur, n = [], [], 0
    for block in blocks:
        if cur and n + len(block) > limit:
            chunks.append(cur)
            cur, n = [], 0
        cur.extend(block)
        n += len(block)
    if cur:
        chunks.append(cur)
    return chunks


def write_chunks(chunks, prefix, outdir):
    written = []
    total = len(chunks)
    for i, content in enumerate(chunks, 1):
        body = "\n".join(content).strip("\n")
        text = f"# {prefix} {i}/{total} — {len(content)} 行\n\n{body}\n"
        path = outdir / f"{prefix}_{i:02d}.txt"
        path.write_text(text, encoding="utf-8")
        first = next((x.strip() for x in content if x.strip()), "")
        last = next((x.strip() for x in reversed(content) if x.strip()), "")
        written.append((path, len(content), first[:90], last[:90]))
    return written


def category_coverage(con, ids):
    marks = ",".join("?" * len(ids))
    return con.execute(
        f"SELECT u.category, COUNT(DISTINCT u.id), COUNT(*)"
        f" FROM story_lines l JOIN story_units u ON u.id=l.unit_id"
        f" WHERE l.speaker_id IN ({marks}) GROUP BY u.category"
        f" ORDER BY u.category", ids
    ).fetchall()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--name")
    ap.add_argument("--id", type=int)
    ap.add_argument("--alias", action="append", default=[],
                    help="其他称呼/称号，用于补充“他人提及”的搜索")
    ap.add_argument("--chunk-lines", type=int, default=2000)
    args = ap.parse_args()
    if not args.name and args.id is None:
        ap.error("需要 --name 或 --id")

    con = sqlite3.connect(DB)
    rows = find_entries(con, args.name, args.id)
    if not rows:
        print("未找到匹配角色")
        return 1
    if len(rows) > 1:
        print(f"匹配到 {len(rows)} 个角色，请用 --id 指定：")
        for r in rows:
            print(f"  id={r[0]}  code={r[1]}  {r[2]}  has_desc={r[8]}  lines={r[7]}")
        return 2

    entry = rows[0]
    cid, code, name_zh, name_en, name_ja, name_ko, speaker_id, lines, has_desc = entry
    print(f"目标：id={cid}  {name_zh}  has_desc={has_desc}  lines={lines}")
    if has_desc:
        print("该角色已有官方档案文本，按流程应停止。")
        return 3

    profile_path = ROOT / "build" / "npc_profiles.json"
    if profile_path.exists():
        profiles = json.loads(profile_path.read_text(encoding="utf-8")).get("items", {})
        if str(cid) in profiles:
            print("该角色已有补充介绍（build/npc_profiles.json）。如需改写，请先向用户确认。")

    ids = speaker_ids_for(con, entry)
    names = [name_zh] + [x for x in args.alias if x]
    appearances, mentions = collect_segments(con, ids, names)

    outdir = OUT_ROOT / f"npc_{cid}_{name_zh}"
    shutil.rmtree(outdir, ignore_errors=True)
    outdir.mkdir(parents=True, exist_ok=True)

    app_chunks = split_chunks(segment_blocks(con, appearances), args.chunk_lines)
    men_chunks = split_chunks(segment_blocks(con, mentions), args.chunk_lines)
    app_files = write_chunks(app_chunks, "appearances", outdir)
    men_files = write_chunks(men_chunks, "mentions", outdir)

    cov = category_coverage(con, ids)
    total_lines = sum(n for _, n, _, _ in app_files) + sum(n for _, n, _, _ in men_files)
    units = {x[1] for x in appearances}
    heavy = total_lines >= 3000 or len(appearances) >= 15 or len(cov) >= 3

    manifest = []
    manifest.append(f"角色：{name_zh} / {name_en} / {name_ja} / {name_ko}")
    manifest.append(f"ID：{cid}  code：{code}  speaker_id：{', '.join(ids)}")
    manifest.append(f"台词数：{lines}")
    manifest.append(f"出场段落：{len(appearances)}  提及段落：{len(mentions)}  出场单元：{len(units)}")
    manifest.append(f"上下文总行数：{total_lines}  分块上限：{args.chunk_lines}")
    manifest.append(f"判定：{'重量级 NPC，必须读完全部分块' if heavy else '普通 NPC'}")
    manifest.append("分类覆盖（该角色说话的单元/句数）：")
    for cat, nu, nl in cov:
        manifest.append(f"  {cat}: {nu} 单元 / {nl} 句")
    manifest.append("")
    manifest.append("阅读顺序：先读本清单，再按下列顺序逐块读，禁止抽样。")
    for label, files in (("出场", app_files), ("提及", men_files)):
        manifest.append(f"\n[{label}] {len(files)} 个文件")
        for path, n, first, last in files:
            manifest.append(f"- {path.name}  {n} 行")
            manifest.append(f"    首行内容：{first}")
            manifest.append(f"    末行内容：{last}")
    manifest_path = outdir / "manifest.txt"
    manifest_path.write_text("\n".join(manifest), encoding="utf-8")

    print(f"speaker_id：{', '.join(ids)}")
    print(f"出场段落：{len(appearances)}  提及段落：{len(mentions)}  出场单元：{len(units)}")
    print("分类覆盖：" + "；".join(f"{c} {u}单元/{n}句" for c, u, n in cov))
    print(f"输出目录：{outdir}")
    print(f"清单：{manifest_path}")
    print(f"分块：{len(app_files)} 个出场文件，{len(men_files)} 个提及文件")
    if heavy:
        print("HEAVYWEIGHT：必须按 manifest 顺序读完全部分块，并核对每条分类覆盖。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
