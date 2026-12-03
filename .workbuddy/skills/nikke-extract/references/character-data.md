# 角色数据（技能 / 属性 / 元数据 / 图标）

把「客户端静态表 + 本地化库」变成 wiki 的角色数据：
`char_skills.json`（技能）、`char_stats.json`（HP/ATK/DEF 曲线）、
`char_meta.json`（职业/武器/爆裂/属性/装弹）、`public/skillicon/`（图标）。

## 一、一条命令

```bash
python C:/Users/Miku/.workbuddy/skills/nikke-extract/scripts/refresh_char_data.py --only 522,34
```

做三件事：**前置体检**（staticdata / decrypted 是否落后）→ **五步构建** → **汇总体检 + 指定角色明细**。
`--check-only` 只体检；`--skip-static` 跳过「静态表是否过期」的提示。
路径用 `NIKKE_SRC` / `NIKKE_WEB` / `NIKKE_PY` 覆盖。

## 二、前提：静态表必须已是当前版本

这是整条链路最容易死的地方，也最容易被误判成「要登录游戏」。

`StaticData.pack` 是三层加密，密钥 = `PBKDF2(固定密码, salt)`，而 **salt 每个版本都会变**：

```bash
cd E:/test/nikke_extract && python scripts/fetch_staticdata.py
```

走官方接口在线取 url + salt，**不需要启动游戏、不需要登录**（协议见 `pool-and-formats.md` §7）。
本地化库同理：`python scripts/decrypt_nkdb_batch.py`。

## 三、sid 编码 —— 决定角色能不能对上

```
sid = 前缀(1=伤害系 / 2=增益系) + 角色号 3 位 + 槽位(1=技能1 / 2=技能2 / 3=爆裂)
```

`export_char_skills.py` 拿 `characters.json` 里角色的 **id** 反推 sid，所以**角色条目必须先有正确 id**，
否则该角色技能恒为空（最常见的「弄不出来」）。

| 角色 | 站内 id | 技能 sid |
|---|---|---|
| 基里 | 33 | 20331 / 20332 / 10333 |
| 基里：眼花驯鹿 | 34 | 20341 / 20342 / 10343 |
| 布蕾德 | 520 | 25201 / 25202 / 15203 |
| 布蕾德：圣诞蛋糕 | 522 | 25221 / 25222 / 15223 |

「X：皮肤名」若是**独立角色卡**（圣诞/新年等限定），会分配独立 id 和独立技能，
不要当成纯皮肤复用本体。

国服先行角色 `uid=8004` 会让 sid 变成 6 位（`280041`），表里最大到 `712002` 量级，
**按位数判类型不可靠**，一律按上面的拼接规则反推。

## 四、唯一必须人工的一步：element

`element`（fire/water/wind/electric/iron → 燃烧/水冷/风压/电击/铁甲）**不在任何 mpk 里**，
只在加密的 IL2CPP 元数据中。必须手工加：

`E:/test/nikke-web/build/export_char_meta.mjs` → `ELEMENT_MANUAL` → 按**站内显示名**
（注意全角「：」）放进对应数组。`idByName` 用 `chars.map(c => [c.name, c.id])` 匹配，
名字对不上会**静默丢掉**。

属性去哪查：官方补丁说明的 `Code:` 字段 —— `nikke.gg` 或 `nikkers.cc` 的 patch notes，
角色介绍区会写 `Class / Weapon / Code / Manufacturer / Burst`，四项可以和导出的 meta 交叉校验。

## 五、分步执行（脚本不可用时）

| 步 | 命令 | 产出 |
|---|---|---|
| 1 | `python build/build_characters.py` | nikke.db 的 `characters` / `skill_strings`（从 decrypted 读 Locale_Skill） |
| 2 | `python build/export_char_skills.py` | `public/data/char_skills.json` |
| 3 | `python build/export_skill_icons.py` | `public/skillicon/*.webp`（只补缺的） |
| 4 | `nikke_extract/scripts/export_char_stats.py` → 拷 `staging/char_stats.json` 到 `public/data/` | HP/ATK/DEF 曲线 |
| 5 | `node build/export_char_meta.mjs` | `public/data/char_meta.json` |

漏了第 1 步的典型后果：技能名/描述全是上一版，甚至新角色技能整条不出现。

## 六、排查表

| 症状 | 原因 | 处置 |
|---|---|---|
| `decrypt.py` 报 `BadZipFile`，`layer1 head` 是随机字节 | salt 过期 | `python scripts/fetch_staticdata.py` |
| packinfo 请求返回 HTTP 567 + 7 KB HTML | 国内出口被拦 | 换海外代理出口 |
| packinfo 请求 TLS `server closed abruptly` | 只支持 TLS1.1 | Python OpenSSL 强降 TLS 版本 |
| 域名解析到 `0.0.1` | DNS 被黑洞 | 海外 DoH 取真实 IP 后 CONNECT |
| 新角色技能全空 | `characters.json` 里 id 不对/缺失 | 先补正确 id（见 §三） |
| 技能有条目但名字是上一版 | 没跑 `build_characters.py` | 重跑第 1 步 |
| 技能图标 404 | 新 icon 未导出 | `export_skill_icons.py` |
| `char_meta` 有角色但没 element | 人工表未补 | 改 `ELEMENT_MANUAL` |
| 角色页数值滑块空白 | 该 sid 在 SkillInfoTable 里没有逐级行 | 检查 staticdata 版本是否最新 |

## 七、SkillInfoTable.mpk 记录格式

变长表，字段流：

```
[0x0a][composite][sid i32][level i32][composite2][counter][icon*][name*][desc*][kind*][count][values]
```

`*` = int32 长度前缀的 UTF-8 字符串。

- `icon` 形如 `icn_skill_c522_ult`；`name`/`desc`/`kind` 都是 `Locale_Skill:<key>` 引用
- `kind` 引用 `skill_name_1001`(爆裂) / `1002`(技能1) / `1003`(技能2)，它的 locale 值就是技能位名
- 数值区：`[count i32][count × (0x01 + tag i32 [+ len i32 + bytes])]`，`tag == 0` 是空槽

解析技巧（`export_char_skills.py` 的实现）：

1. `snorkel()` 全表扫描「int32 长度 + 全可打印 ASCII」的串，得 `(位置, 文本)`；
2. 用 `^Locale_Skill:(\d+)_name$` 筛技能名引用，`sid = int(group)`；
3. 从 name 位置**向前 120 字节内**反向找 `struct.pack('<i', sid)`，其后 4 字节即 `level`（1~20）。
   窗口不能开大——文件里有不含 sid 的兄弟记录，会错配到上一条；
4. name 之后 **700 字节内**的前两个 `Locale_Skill:` 引用依次是 `desc_ref`、`kind_ref`；
5. 从 `kind_ref` 字符串结束处读数值区；
6. `icon` = name 引用紧邻的**上一条**字符串，且必须以 `icn_` 开头。

自检探针：

```python
import sys; sys.path.insert(0, r"E:/test/nikke-web/build")
import export_char_skills as m
info = m.parse_skill_info()          # {sid: {kind, desc_ref, icon, levels}}
print(len(info), 15223 in info)
```

2026-12-03 版本 `qa-261203-12b/588579` 得到 **792 个技能**。

## 八、输出结构

```jsonc
// public/data/char_skills.json
{ "total": 216,
  "items": { "522": [{
    "sid": 25221, "kind": "技能1", "kindEn": "Skill 1",
    "name": "欢乐快递", "nameEn": "Merry Delivery", "nameJa": "...", "nameKo": "...",
    "desc": "■战斗开始时及全爆裂时间结束时，…{description_value_01}…",
    "values": [["50","5.5","5"], …10 行],   // 行=等级，列=描述里的 value 序号
    "levels": 10, "icon": "icn_skill_heal_01" }] },
  "terms": {"10112": ["布蕾德：圣诞蛋糕的技能效果。"]} }
```

`desc` 保留 `{description_value_NN}` 占位符和 `<word_group=NNN>` 标签，前端按等级填值、
按 `terms` 渲染可点名词。`clean()` 只去 `<color>` 标签，不动这两类。

```jsonc
// public/data/char_meta.json
{"522": {"burst": 2, "corp": 3, "cls": 1, "weapon": "sr",
         "squad": "食用油部队", "ammo": 6, "element": "wind"}}
```

`corp`：1 极乐净土 / 2 米西利斯 / 3 泰特拉 / 4 朝圣者 / 5 反常（游戏枚举 7 导出时归入 5）；
`cls`：1 火力 / 2 防御 / 3 辅助；`burst`：1/2/3，5 = 全爆裂；`ammo` 来自 `CharacterShotTable` 字段 17 ÷ 256。

```jsonc
// public/data/char_stats.json
{ "id": { "id": 522, "name": "...", "template": ..., "rarity": ...,
          "stats": {"120": {"hp":..., "atk":..., "def":...}, …} } }
```

等级采样点：1/40/80/120/160/200/240/280/300/400/500/600/800/1000/1200/1400。

## 九、核对 SQL

```sql
-- 某角色的技能文本（decrypted 里任一个含 Locale_Skill 的 .dec）
SELECT Key, en, [zh-CN] FROM Locale_Skill
WHERE Key LIKE '25221%' OR Key LIKE '15223%';

-- 技能条目总数与最新 sid
SELECT COUNT(*) FROM skill_strings;
SELECT key FROM skill_strings WHERE key LIKE '2%_name' ORDER BY key DESC LIMIT 20;
```

## 十、验收

1. `refresh_char_data.py --only <id>` 打印 3 条技能、`levels=10`、`icon` 有对应 webp、meta 有 element；
2. `char_skills.json` 的 `total` 比上次多；
3. `cd E:/test/nikke-web/web && npm run build`（约 6 分钟，预渲染 ~3000 页）。

`public/` 整个目录在 `.gitignore` 里，数据文件不入库，只提交生成脚本的改动。
部署走 `build/deploy_pages.sh`，**执行前先问用户**。
