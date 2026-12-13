#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
导出前端消费的静态 JSON

  python build/export_web.py
输出到 public/data/
"""
import difflib
import json
import os
import re
import sqlite3
import sys
from collections import defaultdict

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(ROOT, "data", "nikke.db")
OUT = os.path.join(ROOT, "public", "data")
SRC = os.environ.get("NIKKE_SRC", r"E:/test/nikke_extract")


# ---------------- 四语标题（en/ko/ja；zh 一律沿用现有中文字段） ----------------

# decrypted 里与剧情标题相关的 Locale 表和 key 过滤器（减小扫描量）
LOCALE_TITLE_TABLES = {
    "Locale_Stage": ("chapter_name_%",),
    "Locale_MainScenario": ("%_title",),
    "Locale_SubScenario": ("%_title",),
    "Locale_NikkeEpisode": ("%_title",),
    "Locale_SuddenStory": ("%_title",),
    "Locale_SideStory": ("%_title",),
    "Locale_Counseling": ("%_title",),
    "Locale_SubQuest": ("sub_quest_description_%",),
    "Locale_Outpost": ("outpost_building_name_%",),
    "Locale_System": ("RECORD_EVENT_TITLE%", "STORY_DUNGEON_TITLE%"),
}


def load_locale_titles():
    """decrypted Locale 表里剧情标题相关 key 的四语值。

    返回 {lower(Key): {"zh","en","ko","ja"}}；同一 key 出现在多张表/多个 dec
    文件时先写入的非空值优先（与 build_db.backfill_line_locale 同规则）。
    """
    out = {}
    dec_dir = os.path.join(SRC, "decrypted")
    files = sorted(f for f in os.listdir(dec_dir) if f.endswith(".dec")) \
        if os.path.isdir(dec_dir) else []
    for fname in files:
        path = os.path.join(dec_dir, fname).replace("\\", "/")
        loc = None
        try:
            loc = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
            tables = {r[0] for r in loc.execute(
                "SELECT name FROM sqlite_master WHERE type='table'")}
            for table, conds in LOCALE_TITLE_TABLES.items():
                if table not in tables:
                    continue
                where = " OR ".join(["Key LIKE ?"] * len(conds))
                for key, en, ko, ja, zh in loc.execute(
                        f'SELECT Key, en, ko, ja, "zh-CN" FROM "{table}" WHERE {where}',
                        conds):
                    if not (en or ko or ja or zh):
                        continue
                    slot = out.setdefault(key.lower(), {})
                    for lang, v in (("en", en), ("ko", ko), ("ja", ja), ("zh", zh)):
                        if v and not slot.get(lang):
                            slot[lang] = v.strip()
        except Exception:
            pass
        finally:
            if loc is not None:
                loc.close()
    return out


_NORM_RE = re.compile(r"[\W_]+", re.UNICODE)


def norm_title(s):
    """标题归一化（去标点/空白，保留 CJK），用于活动标题模糊对号。"""
    return _NORM_RE.sub("", s or "").lower()


def titles4(slot):
    """Locale 槽位 -> {en,ko,ja}；一个语言都没有则返回 None。"""
    if not slot:
        return None
    out = {k: slot[k] for k in ("en", "ko", "ja") if slot.get(k)}
    return out or None


# 支线任务的章节前缀各语言写法不同（zh【第2章】/ en Chapter 2 - / ko [2챕터] / ja「チャプター2」）
SUBQUEST_DESC_PREFIX = {
    "en": re.compile(r"^Chapter\s*\d+\s*[-–—]\s*"),
    "ko": re.compile(r"^\[\d+\s*챕터\]\s*"),
    "ja": re.compile(r"^「チャプター\d+」\s*"),
}
# 站内分类标签（与 web/src/ui.ts 的 cat_sub 行一致，非机翻）
SUBQUEST_LABEL = {"en": "Sub Quest", "ko": "서브 퀘스트", "ja": "サブクエスト"}

# 外传地点 slug 与 Locale_Outpost 的 key 差异（与上游 story_registry.OUTPOST_ALIASES 一致）
OUTPOST_ALIASES = {
    "cafe": "caffe", "clothingstore": "clothesstore", "command": "commandcenter",
    "maidcafe": "maidcaffe", "police": "policestation", "shopping": "shoppingmall",
    "tower": "radiotower",
}

# 咨询会话标题里皮肤名的语言差异（「与阿妮斯：超级巨星的咨询：01 /
# Advising Anis: Star: 01 / 아니스 : 스타와의 상담 : 01 / アニス：スターとの面談：01」）
COUNSEL_SKIN_SUFFIX = {
    "zh": re.compile(r"的?(?:咨询|追忆|回忆)$"),
    "ko": re.compile(r"(?:와|과|와 함께|과 함께)?의?\s*상담$"),
    "ja": re.compile(r"との面談$"),
}
NIKKE_TITLE_SEP = {"zh": "：", "en": ": ", "ko": " : ", "ja": "："}


def skin_of_counsel(loc, slug, slug_index=None):
    """从 Locale_Counseling 会话标题解析皮肤名的四语值；解析失败的语言为空串。

    slug_index：norm(slug)（去下划线） -> 真实 slug，用于 eleggboomandshock
    这类 bucket 与会话 slug 下划线写法不一致的兜底。
    """
    if slug_index:
        slug = slug_index.get(slug.replace("_", ""), slug)
    slot = None
    for i in range(1, 21):
        s = loc.get(f"d_counseling_{slug}_{i:02d}_title".lower())
        if s and s.get("zh"):
            slot = s
            break
    if not slot:
        return {}
    out = {}
    for lang in ("zh", "en", "ko", "ja"):
        t = (slot.get(lang) or "").strip()
        if not t:
            continue
        t = re.sub(r"\s*[:：]\s*\d+\s*$", "", t)          # 尾部会话编号
        if lang == "zh":
            t = re.sub(r"^与", "", t)
        elif lang == "en":
            t = re.sub(r"^Advising\s+", "", t, flags=re.I)
        suf = COUNSEL_SKIN_SUFFIX.get(lang)
        if suf:
            t = suf.sub("", t)
        parts = re.split(r"\s*[:：]\s*", t) if t else []
        skin = parts[-1].strip() if parts else ""
        out[lang] = skin if skin and len(parts) > 1 else ""
    return out


def dump(name, payload):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    print(f"  {name:24} {os.path.getsize(path)/1024:>7.1f} KB")


def main():
    con = sqlite3.connect(DB)

    # ---- 角色 ----
    chars = []
    for (cid, code, zh, en, ja, ko, tw, desc, desc_en, desc_ja, desc_ko,
         intro, intro_en, intro_ja, intro_ko, cv, lines, sp, has_desc) in con.execute("""
        SELECT id, code, name_zh, name_en, name_ja, name_ko, name_tw,
               desc_zh, desc_en, desc_ja, desc_ko, intro_zh, intro_en, intro_ja, intro_ko,
               cv, line_count, speaker_id, has_desc
        FROM character_entries ORDER BY line_count DESC, id
    """):
        chars.append({
            "id": cid, "code": code,
            "name": zh or en or code,
            "names": {"zh": zh, "en": en, "ja": ja, "ko": ko, "tw": tw},
            "desc": desc, "descEn": desc_en, "descJa": desc_ja, "descKo": desc_ko,
            "intro": intro, "introEn": intro_en, "introJa": intro_ja, "introKo": intro_ko,
            "cv": cv,
            "lines": lines or 0,
            "speaker": sp,
            "hasDesc": bool(has_desc),
        })

    # NPC 补充介绍：游戏内没有档案文本的剧情 NPC，按剧情原文整理
    npc_path = os.path.join(ROOT, "build", "npc_profiles.json")
    if os.path.exists(npc_path):
        with open(npc_path, encoding="utf-8") as f:
            profiles = json.load(f).get("items", {})
        by_id = {c["id"]: c for c in chars}
        for cid_s, p in profiles.items():
            c = by_id.get(int(cid_s))
            if not c:
                continue
            for key, col in (("desc_zh", "desc"), ("desc_en", "descEn"),
                             ("desc_ja", "descJa"), ("desc_ko", "descKo"),
                             ("intro_zh", "intro"), ("intro_en", "introEn"),
                             ("intro_ja", "introJa"), ("intro_ko", "introKo")):
                val = (p.get(key) or "").strip()
                # 介绍正文只补空；引言在显式提供时允许覆盖占位符/身份描述
                if val and (col.startswith("intro") or not c.get(col)):
                    c[col] = val
            if c["desc"]:
                c["hasDesc"] = True

    # characters.json 的 dump 移到剧情归属重算之后（见文末 story_cast 段），
    # "lines" 字段 = 台词按身份/形态归属到该档案的总数，与 story_cast 同一套逻辑。

    # ---- 技能 ----
    skills = []
    for key, kind, zh, en, ja, ko in con.execute(
            "SELECT key, kind, zh, en, ja, ko FROM skill_strings"):
        skills.append({"key": key, "kind": kind, "zh": zh, "en": en, "ja": ja, "ko": ko})
    dump("skills.json", {"total": len(skills), "items": skills})

    # ---- 剧情卡封面 ----
    # 保留已经选好的封面：export_web 重跑不能把 build_story_covers.py 的评分
    # 结果（以及 cg_cover_overrides.json 的手动指定）冲掉。只有封面文件确实
    # 还在时才沿用，避免把失效的 hash 一直带下去。
    prev_cover = {}
    idx_path = os.path.join(OUT, "story_index.json")
    if os.path.exists(idx_path):
        try:
            with open(idx_path, encoding="utf-8") as f:
                prev = json.load(f)
            cover_dir = os.path.join(ROOT, "public", "cover")
            img_dir = os.path.join(ROOT, "public", "img")
            for u in prev.get("items", []):
                h = u.get("cover")
                if not h:
                    continue
                if (os.path.exists(os.path.join(cover_dir, h + ".webp"))
                        or any(os.path.exists(os.path.join(img_dir, sub, h + ".webp"))
                               for sub in ("l", "m", "s"))):
                    prev_cover[u["id"]] = h
        except Exception:
            prev_cover = {}

    # 兜底：取该剧情里第一张静态 CG（跳过封面/纯背景图）
    cover_of = {}
    cg_items = []
    cg_path = os.path.join(OUT, "cg_index.json")
    if os.path.exists(cg_path):
        with open(cg_path, encoding="utf-8") as f:
            cg = json.load(f)
        cg_items = [it for it in cg.get("items", []) if not it["n"].endswith("_bg")]
        meta = {it["n"]: it for it in cg.get("items", [])}
        cand = defaultdict(list)
        for name, links in cg.get("links", {}).items():
            it = meta.get(name)
            if not it:
                continue
            for link in links:
                cand[link["u"]].append({
                    "i": link.get("i", 0), "h": it["h"], "n": name,
                    "k": it.get("k", 0), "d": it.get("d", 0),
                    "bg": name.endswith("_bg"),
                })
        for uid, arr in cand.items():
            arr.sort(key=lambda x: (x["i"], x["n"]))

            def pick(pred):
                for c in arr:
                    if pred(c):
                        return c["h"]
                return None

            cover = (pick(lambda c: not c["bg"] and not c["k"] and not c["d"])
                     or pick(lambda c: not c["bg"] and not c["k"])
                     or pick(lambda c: not c["bg"])
                     or pick(lambda c: True))
            if cover:
                cover_of[uid] = cover

    def norm_name(s):
        s = (s or "").lower()
        s = re.sub(r"^event_", "", s)
        s = re.sub(r"^d_(main|nikke|counseling|contents|ex)_", "", s)
        s = re.sub(r"eventscene", "", s)
        s = re.sub(r"[_\-.\s]+", "", s)
        s = re.sub(r"\d+", "", s)
        return s

    match_cache = {}

    def match_cover(bucket, title, min_r=0.80):
        """没有行级 CG 链接时，按活动名/CG 名做一次模糊匹配。"""
        key = norm_name(bucket)
        if len(key) < 3:
            key = norm_name(title)
        if len(key) < 3:
            return None
        if key in match_cache:
            return match_cache[key]
        best = best_k = None
        best_r = best_kr = 0.0
        for it in cg_items:
            nk = norm_name(it["n"])
            if not nk:
                continue
            r = difflib.SequenceMatcher(None, key, nk).ratio()
            if it.get("k"):
                if r > best_kr:
                    best_kr, best_k = r, it
            elif r > best_r:
                best_r, best = r, it
        val = None
        if best and best_r >= min_r:
            val = best["h"]
        elif best_k and best_kr >= 0.95:
            val = best_k["h"]  # 只有活动主视觉时，名字完全对上才用
        match_cache[key] = val
        return val

    # ---- 剧情目录 ----
    # 单元标题的四语数据（en/ko/ja；zh 沿用 title 字段本体）
    locale_titles = load_locale_titles()
    # 官方活动名（Locale_System 的 RECORD_EVENT_TITLE / STORY_DUNGEON_TITLE）
    event_titles = {}
    for key, slot in locale_titles.items():
        if key.startswith("record_event_title") or key.startswith("story_dungeon_title"):
            for nv in {norm_title(slot.get("zh")), norm_title(slot.get("en"))}:
                if nv:
                    event_titles.setdefault(nv, slot)
    # 中文名 -> 角色四语名（个人剧情单元标题 = 角色名 + 皮肤名）
    name4_of = {}
    for c in chars:
        zh = c["names"].get("zh")
        if zh and zh not in name4_of:
            name4_of[zh] = {k: c["names"].get(k) or "" for k in ("en", "ko", "ja")}
    # 咨询会话 slug 索引（去下划线归一），供 bucket 写法不一致的皮肤兜底
    counsel_slug_by_norm = {}
    for key in locale_titles:
        m = re.match(r"^d_counseling_(.+)_\d+_title$", key)
        if m:
            counsel_slug_by_norm.setdefault(m.group(1).replace("_", ""), m.group(1))

    def unit_titles4(cat, bucket, title, ch):
        """单元标题的 en/ko/ja（zh 沿用 title 本体）；查不到的语言不给，绝不机翻。"""
        loc = locale_titles
        if cat == "main" and ch is not None:
            return titles4(loc.get(f"chapter_name_{ch:02d}"))
        if cat == "event":
            return titles4(event_titles.get(norm_title(title)))
        if cat == "sub" and bucket.startswith("d_subquest_"):
            fam = bucket[len("d_subquest_"):]
            slot = None
            for i in range(10):
                s = loc.get(f"sub_quest_description_{fam}{i}")
                if s and s.get("zh"):
                    slot = s
                    break
            if not slot:
                return None
            out = {}
            for lang in ("en", "ko", "ja"):
                v = SUBQUEST_DESC_PREFIX[lang].sub("", slot.get(lang) or "").strip()
                if v:
                    out[lang] = f"{SUBQUEST_LABEL[lang]} · {v}"
            return out or None
        if cat == "side_story" and re.match(r"^s\d+$", bucket):
            slot = loc.get(f"{bucket}_01_title")
            if not slot:
                return None
            out = {}
            for lang in ("en", "ko", "ja"):
                v = re.sub(r"\s*[：:]\s*\d+\s*$", "", slot.get(lang) or "").strip()
                if v:
                    out[lang] = v
            return out or None
        if cat == "gaiden" and bucket.startswith("d_ex_") and bucket != "d_ex_redash":
            slug = bucket[len("d_ex_"):]
            slot = loc.get("outpost_building_name_" + OUTPOST_ALIASES.get(slug, slug))
            return titles4(slot)
        if cat in ("nikke", "favorite"):
            # 宝物剧情标题是站内组合名（「X · 宝物剧情」），没有官方四语名
            if bucket.startswith("treasurestory_"):
                if cat == "favorite":
                    char = title.split(" · ", 1)[0]
                    names = name4_of.get(char)
                    suffix = {"en": "Favorite Item Story", "ko": "컬렉션 스토리", "ja": "コレクションストーリー"}
                    if names and all(names.get(l) for l in suffix):
                        return {l: f"{names[l]} · {suffix[l]}" for l in suffix}
                return None
            rest, collab = title, ""
            if " · " in rest:
                collab, rest = rest.split(" · ", 1)
            # 先按标题全名查角色档案：部分角色的卡片名自带皮肤后缀
            # （安妮：奇迹仙女 这类独立抽卡角色没有基础卡），四语名直接来自角色档案
            names = name4_of.get(rest)
            skin4 = {}
            if names is None and "：" in rest:
                char_zh, skin_zh = rest.split("：", 1)
                names = name4_of.get(char_zh)
                if bucket.startswith("d_nikke_"):
                    skin4 = skin_of_counsel(loc, bucket[len("d_nikke_"):],
                                            counsel_slug_by_norm)
                    # 皮肤中文名与咨询标题解析对不上时不要硬拼
                    if skin4.get("zh") and skin4["zh"] != skin_zh:
                        skin4 = {}
            out = {}
            for lang in ("en", "ko", "ja"):
                cn = (names or {}).get(lang) or ""
                sn = skin4.get(lang) or ""
                if names is not None and not skin4:
                    v = cn          # 标题全名 / 纯角色名，直接用角色档案四语名
                elif cn and sn:
                    v = f"{cn}{NIKKE_TITLE_SEP[lang]}{sn}"
                else:
                    continue
                if not v:
                    continue
                out[lang] = f"{collab} · {v}" if collab else v
            return out or None
        return None

    # 剧情简介（通读全文后撰写，build/story_summaries.json）
    summaries = {}
    summ_path = os.path.join(ROOT, "build", "story_summaries.json")
    if os.path.exists(summ_path):
        with open(summ_path, encoding="utf-8") as f:
            for k, v in json.load(f).get("items", {}).items():
                s = (v.get("summary") or "").strip()
                if s:
                    summaries[int(k)] = s

    # 分支剧情映射：父活动 bucket -> 挂在详情页下方的子单元 bucket
    branches_cfg = {}
    br_path = os.path.join(ROOT, "build", "story_branches.json")
    if os.path.exists(br_path):
        with open(br_path, encoding="utf-8") as f:
            branches_cfg = json.load(f).get("branches", {})
    # 分支子单元（小游戏/外传卡）不硬凑封面：这些单元没有行级 CG 链接，
    # 模糊匹配只会凑出 SD 图集、谐音误配（dessertrush→Desert）或漂移残留
    # （mechapatroldrift→梅里大招图）。只认 cg_cover_overrides.json 的手动
    # 指定，没有就留空，卡片显示首字占位。
    child_buckets = {c["bucket"] for ch in branches_cfg.values() for c in ch}
    manual_cover = {}
    ov_path = os.path.join(ROOT, "build", "cg_cover_overrides.json")
    if os.path.exists(ov_path):
        with open(ov_path, encoding="utf-8") as f:
            for _k, _v in json.load(f).items():
                if _k == "_note":
                    continue
                try:
                    manual_cover[int(_k)] = _v if isinstance(_v, str) else _v.get("h")
                except (ValueError, TypeError):
                    continue

    units = []
    # 语音覆盖语言（build/export_cn_story_voices.py + pack_story_voices.py 产出的 manifest）
    voice_units = {}
    voice_manifest = os.path.join(OUT, "story_voices.json")
    if os.path.exists(voice_manifest):
        try:
            with open(voice_manifest, encoding="utf-8") as f:
                voice_units = json.load(f).get("units") or {}
        except Exception:
            voice_units = {}

    for (uid, cat, label, bucket, title, ch, segs, lines, source) in con.execute("""
        SELECT id, category, category_label, bucket, title, chapter_no,
               segment_count, line_count, source
        FROM story_units ORDER BY sort_order
    """):
        # 咨询对话已经集成到角色详情页底部，剧情目录里不再单独列一栏
        if cat == "counseling":
            continue
        # ANNIVERSARY 是 5 张相同占位表，各引用 FIRST AFFECTION 第 8 章同一句，
        # 不是独立剧情。只在导出层跳过，保留 DB 原 id，避免按 id 存的总和/封面整体错位。
        if bucket == "event_aniversary":
            continue
        # VOLT 同理：volt_01 表名与内容不符，4 句全是 QUEEN'S ORDER 第 04 章
        # （反击·后篇）开头战斗收尾的复制（line_key = event_queensorder_04_e_1..4）。
        if bucket == "event_volt":
            continue
        # RED ASH · 外传（gaiden 473）与 event_redash 主活动内嵌的 d_ex_redash
        # 19 段 100% 互拷（RE:DASH 活动页本就含外传章节），冗余卡不再展示；
        # DB 保留，直链仍可达。
        if bucket == "d_ex_redash":
            continue
        # 没有任何章节/台词的空单元（补充文本里的一批占位）不进目录
        if not segs or not lines:
            continue
        # 小游戏台词表（补充文本里的 whitememory）也不进目录：/game/whitememory 已经把
        # 六张 EventTextAdventure 表整段还原，这份 unit 只是同一批文本的平铺副本，
        # 留着只会在搜索 / CG 关联 / 预渲染里多出一条重复入口。
        if cat == "extra" and bucket == "whitememory":
            continue
        if bucket in child_buckets:
            # 小游戏分支卡：只认手动指定，绝不沿用 prev_cover / 模糊匹配。
            cover = manual_cover.get(uid)
        else:
            cover = prev_cover.get(uid) or cover_of.get(uid) or match_cover(bucket, title)
        unit = {
            "id": uid, "cat": cat, "label": label, "bucket": bucket,
            "title": title, "chapter": ch, "segments": segs,
            "lines": lines or 0, "source": source, "cover": cover,
        }
        titles = unit_titles4(cat, bucket, title, ch)
        if titles:
            unit["titles"] = titles
        if uid in summaries:
            unit["summary"] = summaries[uid]
        vinfo = voice_units.get(bucket)
        if vinfo and vinfo.get("langs"):
            unit["voice"] = vinfo["langs"]
        units.append(unit)

    # 分支挂接：子单元保留独立详情与直链，只在目录页隐藏；父单元拿 branches 数组
    by_bucket = {u["bucket"]: u for u in units}
    for parent_bucket, children in branches_cfg.items():
        parent = by_bucket.get(parent_bucket)
        if not parent:
            continue
        links = []
        for child in children:
            cu = by_bucket.get(child["bucket"])
            if not cu or cu is parent:
                continue
            cu["branchOf"] = parent["id"]
            links.append({
                "id": cu["id"], "cat": cu["cat"], "label": cu["label"],
                "title": cu["title"],
                "titles": cu.get("titles"),
                "kind": child.get("kind", "分支剧情"),
                "segments": cu["segments"], "lines": cu["lines"],
                "cover": cu.get("cover"), "summary": cu.get("summary"),
            })
        if links:
            parent["branches"] = links

    # 主线个别章节脚本里没有 CG（第1/5/18/25章），借相邻章节封面兜底
    for i, u in enumerate(units):
        if u["cat"] != "main" or u.get("cover"):
            continue
        for j in range(i - 1, -1, -1):
            if units[j]["cat"] == "main" and units[j].get("cover"):
                u["cover"] = units[j]["cover"]
                break
        if not u.get("cover"):
            for j in range(i + 1, len(units)):
                if units[j]["cat"] == "main" and units[j].get("cover"):
                    u["cover"] = units[j]["cover"]
                    break

    dump("story_index.json", {"total": len(units), "items": units})

    # ---- 剧情 → 登场角色：按说话人归并出每个单元的角色卡清单 ----
    # 同一角色的剧情 speaker 有多个变体（mary/mary_s、sephie/sephie_op、sky_op*），
    # 在 characters 表里是同名的多行；按 name_zh 回链角色档案即可全部归并，
    # 精确对上 character_entries.speaker_id 的行优先（咨询/剧情两套 speaker 并存时）。
    # 指挥官(Self)、？？？这类没有角色卡的说话人 join 不上，自然排除。
    sp2char = {}
    for sp, eid in con.execute("""
        SELECT c.speaker_id, e.id
        FROM characters c
        JOIN character_entries e ON e.name_zh = c.name_zh
        ORDER BY (e.speaker_id = c.speaker_id) DESC, e.line_count DESC
    """):
        sp2char.setdefault(sp, eid)

    # ---- 换装/身份差分：官方 ScenarioCharacterSettingTable（表驱动）-----------
    # build/scenario_char_map.json（build/scenario_char_map.mjs 生成）：
    #   portrait_id -> {cid: 客户端角色号, name_key: 本体号 locale 键}
    # 策略：说话人定归属、立绘定形态——
    #   立绘与说话人同族（base 一致）→ 归到立绘的档案（说话人穿着该形态，如
    #   露菲+rupee_w 立绘 → 露菲：冬日购物狂）；立绘是镜头切到的其他人 → 按说话人；
    #   说话人本身没有档案（如 安妮/npc_221）→ 立绘是唯一线索。
    # 客户端号 → 站点档案按 code 对齐（c474→9200 桃乐丝：异端、c235→9201 诺雅：新生）。
    # name_key 为 npc_* 的非换装行是 NPC 伪装（maria-* 借玛丽安模型），不采纳。
    entry_ids = {c["id"] for c in chars}
    entry_by_code = {c["code"]: c["id"] for c in chars}
    zh_of = {c["id"]: (c["names"]["zh"] or "") for c in chars}

    def client_entry(cid):
        if cid in entry_ids:
            return cid
        return entry_by_code.get(f"c{cid}")

    # 数据表无法关联的换装（剧情 NPC 称号档案 → 换装档案）手工补 base：
    # N102(c120) 是 MIRACLE SNOW 里安妮的机体编号档案，安妮：奇迹仙女(c121)
    # 在表里 base 是 npc_221，无显式链接（CV 同为佐藤聪美但 CV 不唯一）；剧情中同一人。
    SKIN_BASE_ALIAS = {121: 120}
    # 客户端 NPC 号 → 站点档案：长发公主的年轻祭司形态（Goddess Squad 期 /
    # 纯洁恩典）在客户端还是 NPC c966，个人剧情/咨询（d_nikke_rapunzel_puregrace）
    # 全部用 rapunzel_o 立绘；站点已有对应换装档案 c226，归并过去。
    CLIENT_ENTRY_ALIAS = {966: 226}

    def client_entry(cid):
        if cid in entry_ids:
            return cid
        if cid in CLIENT_ENTRY_ALIAS:
            return CLIENT_ENTRY_ALIAS[cid]
        return entry_by_code.get(f"c{cid}")

    scn_path = os.path.join(ROOT, "build", "scenario_char_map.json")
    scn_map = {}
    if os.path.exists(scn_path):
        with open(scn_path, encoding="utf-8") as f:
            scn_map = json.load(f)

    pid_info = {}   # portrait_id -> (档案 id, 本体档案 id or None)
    for pid, row in scn_map.items():
        m = re.match(r"Locale_Character:(.+)_name$", row.get("name_key") or "")
        cid = row.get("cid")
        if not m or not isinstance(cid, int):
            continue
        eid = client_entry(cid)
        if eid is None:
            continue
        base_raw = m.group(1)
        is_skin = "：" in (zh_of.get(eid) or "")
        if not is_skin and base_raw.startswith("npc_"):
            continue          # NPC 伪装行（maria-*），回退说话人名归并
        base_eid = None
        if base_raw.startswith("npc_"):
            # npc_* 是 NPC 索引不是角色号；换装行只认手工别名（如 anne→N102）
            if is_skin:
                base_eid = SKIN_BASE_ALIAS.get(eid)
        else:
            mb = re.match(r"(\d+)$", base_raw)
            if mb:
                base_eid = client_entry(int(mb.group(1)))
                if base_eid == eid:
                    base_eid = None
        pid_info[pid] = (eid, base_eid)
    print(f"  scenario_char_map: {len(scn_map)} rows, {len(pid_info)} usable portraits")

    # ---- 主线角色身份差分 --------------------------------------------------
    # 剧情里同一角色会换多个身份，但原始 speaker 的 name_zh 多半还写着旧身份
    # （rapi_red 也写作「拉毗」），按名字 join 会把新旧身份并到同一张卡。
    # 这里按「speaker 变体 + 主线章节阶段」纠正，让过渡章能同时出现两版角色。
    # 角色 id 来自 character_entries：10 拉毗 / 16 拉毗:小红帽、90/93 艾玛、
    # 91/94 贝斯蒂、92/95 银华、100/103 拉普拉斯、101/104 德雷克、
    # 102/105 麦斯威尔、12/17 阿妮斯、11/18 尼恩、13/260/19 玛丽安三阶段。
    MARIAN_SPEAKERS = {
        "marian", "marian_p", "marian_q", "marian_queen", "marian_f", "marian_d", "modenia",
    }

    main_chapter = {}   # unit_id -> d_main_NN 的数字部分（0-based）
    for uid, bk in con.execute(
            "SELECT id, bucket FROM story_units WHERE category='main'"):
        m = re.match(r"d_main_(\d+)", bk or "")
        main_chapter[uid] = int(m.group(1)) if m else -1

    def main_identity(uid, sp):
        """主线的身份覆盖；None 表示沿用默认 name_zh 映射。"""
        n = main_chapter.get(uid, -1)
        if n < 0:
            return None
        sp = sp or ""
        # 玛丽安：坠落/侵蚀=玛丽安，中段=神罚，d_main_47 起=女王
        if sp in MARIAN_SPEAKERS:
            return 13 if n <= 1 else (19 if n >= 47 else 260)
        # 新身份 speaker 变体：变体本身即代表升级身份（过渡章可与旧版并存）
        if sp.startswith("rapi_red"):
            return 16
        if sp.startswith("anis_i"):
            return 17
        # 继承（d_main_34）起：战术升级三人组整体切换
        if n >= 34:
            if sp.startswith("emma"):
                return 93
            if sp.startswith("vesti"):
                return 94
            if sp.startswith("eunhwa"):
                return 95
        # 对话（d_main_35）起：三人组即使 speaker 仍是旧名也算升级身份
        if n >= 35:
            if sp.startswith("laplace"):
                return 103
            if sp.startswith("drake"):
                return 104
            if sp.startswith("maxwell"):
                return 105
        # 行动（d_main_44）起：白雪公主重型武装、红莲弑神、长发公主圣域
        if n >= 44:
            if sp.startswith("snowwhite"):
                return 471
            if sp.startswith("hongryeon"):
                return 472
            if sp.startswith("rapunzel"):
                return 473
            # 钥匙（d_main_43）之后：尼恩换成透视之眼
            if sp.startswith("neon"):
                return 18
        # 开战（d_main_47）之后：桃乐丝异端、诺雅新生
        if n >= 48:
            if sp.startswith("dorothy"):
                return 9200
            if sp.startswith("noah"):
                return 9201
        return None

    unit_cat = dict(con.execute("SELECT id, category FROM story_units"))

    cast = defaultdict(lambda: defaultdict(int))   # unit_id -> char_id -> 台词行数
    for uid, sp, pid in con.execute(
            "SELECT unit_id, speaker_id, portrait_id FROM story_lines "
            "WHERE speaker_id IS NOT NULL"):
        if uid is None:
            continue
        if unit_cat.get(uid) == "main":
            # 主线：章节驱动的身份差分优先（过渡章需新旧身份并存）
            cid = main_identity(uid, sp)
            if cid is None:
                cid = sp2char.get(sp)
        else:
            # 非主线：说话人定归属、立绘定形态
            sp_base = sp2char.get(sp)
            info = pid_info.get(pid or "")
            if info and sp_base is None:
                # 说话人没有档案（如 安妮）：立绘是唯一线索
                cid = info[0]
            elif info and (info[0] == sp_base or info[1] == sp_base):
                # 立绘与说话人同族 → 说话人穿着该形态（换装/身份行归立绘档案）
                cid = info[0]
            else:
                # 立绘是镜头切到的别人（听话人特写）→ 按说话人归并
                cid = sp_base
        if cid:
            cast[uid][cid] += 1

    # ---- 换装卡归并：同单元内换装立绘行多于本体行时，本体行并入换装卡 ----
    # MIRACLE SNOW：露菲冬装 382 行 > 本体 161 行 → 只显示「露菲：冬日购物狂」；
    # A.C.P.U.：基里驯鹿 298 > 本体 126 → 与此前手工 EVENT_IDENTITY 行为一致；
    # Marian 活动：女王 49 行 < 本体 535 行 → 「玛丽安」与「玛丽安：女王」并存。
    base_skins = defaultdict(set)   # 本体档案 -> {换装档案...}
    for eid, base_eid in pid_info.values():
        if base_eid:
            base_skins[base_eid].add(eid)
    for uid, m in cast.items():
        if unit_cat.get(uid) == "main":
            continue
        for b, skins in base_skins.items():
            if b not in m:
                continue
            present = [s for s in skins if s in m]
            if not present:
                continue
            s = max(present, key=lambda x: m[x])
            if m[s] > m[b]:
                m[s] += m[b]
                del m[b]

    # 钥匙章（d_main_43）：剧情里尼恩同时以「尼恩」和「尼恩：透视之眼」登场，
    # 但 speaker 全是 neon，数据无法区分；手动补一张升级身份卡，与基础版并存。
    for uid, n in main_chapter.items():
        if n == 43 and cast[uid].get(11):
            cast[uid][18] = max(cast[uid].get(18, 0), cast[uid][11])

    # ---- 台词数重算：剧情台词 = 各单元按身份/形态归属到该档案的台词总数 ----
    # 与 story_cast.json 同一套归属（主线走章节身份差分，非主线走
    # 说话人定归属/立绘定形态）。例：神罚 = 主线 2~46 章玛丽安家族
    # （反派期 + 洗白归队期）+ 各活动；序章归玛丽安，47 章起归玛丽安：女王。
    # 覆盖 characters.json 的 lines 字段并写回 character_entries.line_count，
    # build_characters.py 的名字 join/立绘补 0 仅为缺省值。
    entry_lines = defaultdict(int)
    for m in cast.values():
        for cid, n in m.items():
            entry_lines[cid] += n
    for c in chars:
        if c["id"] in entry_lines:
            c["lines"] = entry_lines[c["id"]]
    db_changed = 0
    for cid, n in entry_lines.items():
        row = con.execute(
            "SELECT line_count FROM character_entries WHERE id=?", (cid,)).fetchone()
        if row is not None and row[0] != n:
            con.execute(
                "UPDATE character_entries SET line_count=? WHERE id=?", (n, cid))
            db_changed += 1
    con.commit()
    print(f"  台词数重算（按剧情归属）：{len(entry_lines)} 档案，DB 更新 {db_changed}")

    dump("characters.json", {
        "total": len(chars),
        "withDesc": sum(1 for c in chars if c["hasDesc"]),
        "items": chars,
    })
    # 每个单元内按台词行数降序——话最多的排最前面
    dump("story_cast.json", {
        "total": len(cast),
        "units": {str(uid): [cid for cid, _ in sorted(v.items(), key=lambda x: -x[1])]
                  for uid, v in cast.items()},
    })

    # ---- 首页统计 ----
    stats = {
        "characters": con.execute("SELECT COUNT(*) FROM character_entries").fetchone()[0],
        "charactersWithDesc": sum(1 for c in chars if c["hasDesc"]),
        "lines": con.execute("SELECT COUNT(*) FROM story_lines").fetchone()[0],
        "units": con.execute("SELECT COUNT(*) FROM story_units").fetchone()[0],
        "segments": con.execute("SELECT COUNT(*) FROM story_segments").fetchone()[0],
        "cg": con.execute(
            "SELECT COUNT(*) FROM cg_assets WHERE is_spine_atlas=0").fetchone()[0],
        "cgLinked": con.execute(
            "SELECT COUNT(*) FROM cg_assets WHERE link_count>0").fetchone()[0],
        "animated": con.execute("SELECT COUNT(*) FROM cg_animations").fetchone()[0],
        "builtAt": con.execute(
            "SELECT value FROM meta WHERE key='built_at'").fetchone()[0],
    }
    dump("stats.json", stats)
    print("\n  统计：", stats)


if __name__ == "__main__":
    main()
