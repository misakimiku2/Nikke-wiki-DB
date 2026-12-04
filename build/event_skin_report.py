# -*- coding: utf-8 -*-
"""活动剧情 → 换装角色 报告生成器。

判定链：story_lines.portrait_id（剧情里实际显示的立绘）
        × build/scenario_char_map.json（官方 ScenarioCharacterSettingTable 映射）
        × character_entries（站点角色档案）

类型判定：
  cid != 本体号 且 cid < 900 且 name_zh 含「：」→ 换装角色（如 基里：眼花驯鹿）
  cid != 本体号 且 cid < 900 且 name_zh 不含「：」→ 身份差分/NPC 化角色（如 神罚、格拉维）
  cid >= 900 → 剧情专用 NPC，不计入

用法：python build/event_skin_report.py
"""
import io, sys, json, sqlite3, re, os
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(ROOT, "data", "nikke.db")
MAP = os.path.join(ROOT, "build", "scenario_char_map.json")

pmap = json.load(open(MAP, encoding="utf-8"))
db = sqlite3.connect(DB)
cur = db.cursor()

chars = {cid: {"zh": zh, "en": en, "code": code}
         for cid, code, zh, en in cur.execute(
             "SELECT id, code, name_zh, name_en FROM character_entries")}

def entry_of(cid):
    """客户端角色号 → 站点 character_entries 条目（先按 code 对齐，如 c235→9201）。"""
    if cid in chars:
        return chars[cid]
    return chars.get(cid) if False else None

def resolve(pid):
    r = pmap.get(pid)
    if not r:
        return None
    m = re.match(r"Locale_Character:(.+)_name$", r["name_key"])
    if not m:
        return None
    base_raw = m.group(1)
    mb = re.match(r"(?:npc_)?(\d+)$", base_raw)
    if not mb:
        return None  # npc_XXX 等非数字本体键（NPC 伪装行）直接不归属
    base = int(mb.group(1))
    is_npc_base = base_raw.startswith("npc_")
    return r["cid"], base, is_npc_base

def kind_of(cid, base, is_npc_base):
    """返回 'skin' / 'identity' / None（用 entry code 对齐站点档案，c235→9201）。"""
    e = None
    if cid in chars:
        e = chars[cid]
    else:
        for c in chars.values():
            if c["code"] == f"c{cid}":
                e = c
                break
    if e is None or cid >= 900:
        return None
    zh = e["zh"] or ""
    if "：" in zh:
        return "skin"
    # 身份差分：本体号是真实可扮演角色且非 npc 键（如 玛丽安13 → 神罚260）
    if is_npc_base or base is None or cid == base:
        return None
    if base in chars or any(c["code"] == f"c{base}" for c in chars.values()):
        return "identity"
    return None

# unit → cid → (行数, 类型, 显示名)
cast = {}
for uid, pid, n in cur.execute("""
        SELECT unit_id, portrait_id, COUNT(*) FROM story_lines
        WHERE portrait_id IS NOT NULL GROUP BY unit_id, portrait_id"""):
    r = resolve(pid)
    if not r:
        continue
    cid, base, is_npc_base = r
    k = kind_of(cid, base, is_npc_base)
    if k is None:
        continue
    # 显示名：优先站点档案 id，其次 code 对齐
    e = chars.get(cid) or next(
        (c for c in chars.values() if c["code"] == f"c{cid}"), None)
    if e is None:
        continue
    cast.setdefault(uid, {}).setdefault(cid, [0, k, e["zh"]])
    cast[uid][cid][0] += n

units = {uid: (t, cat) for uid, t, cat in cur.execute(
    "SELECT id, title, category FROM story_units")}

out = {}
print("=" * 96)
print("活动剧情 → 换装角色（换装=皮肤角色 / identity=身份差分，均按剧情显示立绘判定）")
print("=" * 96)
for uid, m in sorted(cast.items()):
    if uid not in units:
        continue
    title, cat = units[uid]
    if cat not in ("event",):
        continue
    skins = {c: v for c, v in m.items() if v[1] == "skin"}
    ident = {c: v for c, v in m.items() if v[1] == "identity"}
    row = {"title": title,
           "skins": {str(c): {"n": v[0], "zh": v[2]} for c, v in sorted(skins.items(), key=lambda x: -x[1][0])},
           "identity": {str(c): {"n": v[0], "zh": v[2]} for c, v in sorted(ident.items(), key=lambda x: -x[1][0])}}
    out[str(uid)] = row
    s_txt = " | ".join(f"c{c} {v[2]}({v[0]})" for c, v in sorted(skins.items(), key=lambda x: -x[1][0]))
    i_txt = " | ".join(f"c{c} {v[2]}({v[0]})" for c, v in sorted(ident.items(), key=lambda x: -x[1][0]))
    print(f"  [{uid:<4}] {title[:38]:<40} {s_txt}" + (f"   〔身份: {i_txt}〕" if i_txt else ""))

print(f"\n含换装/身份角色的活动剧情单元: {len(out)}")

# 从未以换装立绘登场的皮肤角色
skin_ids = [r[0] for r in cur.execute(
    "SELECT id FROM character_entries WHERE name_zh LIKE '%：%'" )]
appeared = set()
for pid in (r[0] for r in cur.execute(
        "SELECT DISTINCT portrait_id FROM story_lines WHERE portrait_id IS NOT NULL")):
    r = resolve(pid)
    if not r:
        continue
    cid = r[0]
    appeared.add(cid)  # 客户端号
    if not any(cid in chars or c["code"] == f"c{cid}" for c in chars.values()):
        continue
    # 记录站点档案 id（code 对齐：c474→9200）
    if cid in chars:
        appeared.add(cid)
    else:
        appeared.update(k for k, c in chars.items() if c["code"] == f"c{cid}")
never = [(cid, chars[cid]["zh"]) for cid in skin_ids if cid not in appeared]
print(f"\n皮肤角色 {len(skin_ids)} 个，其中从未以换装立绘出现在任何剧情里的 {len(never)} 个:")
for cid, nm in sorted(never):
    print(f"  c{cid} {nm}")

json.dump(out, open(os.path.join(ROOT, "build", "event_skin_cast.json"), "w", encoding="utf-8"),
          ensure_ascii=False, indent=1)
print("\nsaved -> build/event_skin_cast.json")
