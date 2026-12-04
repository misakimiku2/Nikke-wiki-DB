# 活动剧情 ↔ 换装角色 映射调查（2026-12-04）

## 结论

**不需要人工判定**。客户端有一张官方表 `ScenarioCharacterSettingTable.mpk`，
就是剧情系统加载对话立绘时用的「立绘 id → 角色」设置表，每行同时给出：

| 字段 | 含义 | 例 |
|---|---|---|
| `portrait_id` | 剧情表引用的立绘资源名 | `quiry_w` |
| `name_key` | 说话人的**本体**角色号 | `Locale_Character:33_name`（基里） |
| `char_id` | 该立绘实际对应的**角色档案 id** | `34`（基里：眼花驯鹿） |
| `spine` | 立绘用的站姿模型 | `spine/standing/c034/00_HD` |

即 `cid != 本体号` ⇒ 换装角色；`cid == 本体号` ⇒ 本体/纯外观换装。
改名不换档案的 NPC 伪装行（`maria-*` → 玛丽安模型）`name_key` 是 `npc_*`，可直接排除。

行结构（小端字节）：`[str portrait_id][str name_key][u32 char_id][str "default"][u32 0][str spine][str var?][u8 07]`，
spine 有两种：`spine/standing/cXXX/NN`（立绘）与 `spine/events/EventScene_*`（活动场景复用）。

## 覆盖率

- `story_lines.portrait_id` 去重 1239 个，官方映射命中 **1219（98.4%）**；
  未命中的 20 个全是 NPC/机械类（`field_npc_*`、机器人、`6000d` 等），无换装角色。
- 角色档案 318 条中 55 个换装角色（名字带「：」），其中 51 个能靠立绘自动归位。
- 2 个从未以换装立绘出现：c43 D：杀手妻子（映射表里有 `d_w`→43，剧情尚未用到）、
  c226 长发公主：纯洁恩典（表里无专属立绘行）。
- 主线身份差分也在这张表里：`marian_p/q/f`→神罚 c260、`dorothy_g`→桃乐丝：异端
  （客户端号 474 → 站点档案 9200，需按 `code` 对齐）、`noah_i`→诺雅：新生（235→9201）。

## 工具

- `build/scenario_char_map.mjs` — 解析表 → `build/scenario_char_map.json`（1627 行）。
- `build/event_skin_report.py` — 映射 × `story_lines.portrait_id` × `character_entries`
  → 报告 + `build/event_skin_cast.json`（按 unit 分组的 skins/identity 两档，带台词行数）。

## 活动剧情 → 换装角色（按台词行数排序，完整版见 event_skin_cast.json）

| 单元 | 活动 | 换装角色 |
|---|---|---|
| 54 | MIRACLE SNOW | 露菲：冬日购物狂 |
| 67/68 | VOLT ROAD / BLUEWATER ISLAND | 梅里：海湾女神、尼恩：蓝色海洋 |
| 70 | GOLDEN SHIP | 马斯特：浪漫的女仆、安克：天真的女仆 |
| 71 | SEA, YOU, AGAIN | 海伦：海蓝宝石、阿妮斯：闪耀夏日、尼恩：蓝色海洋、梅里：海湾女神 |
| 72 | FIRST AFFECTION | （身份）神罚 |
| 80/102/140 | RED ASH / NONSENSE RED / ARK GUARDIAN | 白雪公主：纯真年代、红莲：暗影 |
| 82/83 | SNOWFALL / NEVERLAND | 鲁德米拉：冬日之主、米卡：雪地伙伴 |
| 84 | NEW YEAR, NEW SWORD | 红莲：暗影 |
| 89/88 | PERFECT MAID / DESSERT RUSH | 普丽瓦蒂：不友善的女仆 |
| 96/130/157 | GOLDEN COIN RUSH / COINS IN RUSH / COIN RUSH SHOWDOWN | 兔女郎系列（索达/爱丽丝/爱德/米尔克/森/吉尔提） |
| 98 | BEAUTY FULL SHOT | 樱花：夏日绽放、罗珊娜：高雅海洋 + 夏组 |
| 104/121/155 | PHANTOM THIEF / ARCANE ARCHIVE / PERSONA | 坎西：逃生女王 |
| 109/110 | ICE DRAGON SAGA / DUNGEON RUN | 吉萝婷：寒冬杀手、梅登：冰玫瑰 |
| 111/132/146 | FOOTSTEP... / YES, MY COMMANDER / ENTER HEAVEN | 拉毗：小红帽 |
| 113/142/143 | ROMANTIC VALENTINE / FATAL MAID / LYCORIS RECOIL | 女仆系列（马斯特/安克/普丽瓦蒂） |
| 114/115 | EXNII1 / EXNII2 | 明日香：WILLE |
| 120 | UNBREAKABLE SPHERE | 米哈拉：羁绊锁链 |
| 126/127 | BOOM! THE GHOST! / BFG! CLEAN UP! | 伊莱格：BOOM与惊吓（+小红帽、桃乐丝：机缘巧遇） |
| 129 | ABSOLUTE | 战术升级三人组（银华/艾玛/贝斯蒂） |
| 134/144 | GO! NINJA THIEF! / CHOCOLATE, PLEASE! | 德尔塔：怪盗忍者 |
| 137/139/138 | BLANK TICKET / TERMINUS TICKET / AZX SERVICE TIME | 索林：霜之旅票、迪塞尔：冬日甜心、布丽德：静默轨道 |
| 145 | 2X2 LOVE | 阿尔卡娜：命运伴侣 |
| 147/152/156 | FOOL METAL PANIC! / ARK RANGER / GREAT VILLAIN UNION | 777/猎兔犬组英雄系列（究极英雄/终极反派/平凡技师） |
| 149/150 | STAR ANIS / BITTER SPICE | 阿妮斯：超级巨星（+透视之眼、小红帽） |
| 153 | WAVE TO YOU | 玛律恰那：海洋进修、灰姑娘：琉璃波光（+小红帽） |
| 154 | PROJECT MATIS | 麦斯威尔：平凡技师、拉普拉斯：究极英雄 |
| 158 | MOST BEAUTIFUL MAID | 灰姑娘：琉璃波光 |
| 160 | LITTLE WITCH TRICK | 贝洛塔：南瓜女巫、米卡：雪地伙伴 |
| 162/164 | A.C.P.U.! HO HO HOLD IT! PART1/PART2 | 基里：眼花驯鹿、布蕾德：圣诞蛋糕（+德尔塔：怪盗忍者） |
| 670 | Marian | （身份）玛丽安：女王 |

## 与现状的差异 / 决策点

1. **现有 `EVENT_IDENTITY`（手工）可被本映射整体替代**：A.C.P.U. 判定结果与手工
   登记完全一致（quiry→34 / bready→522），其余 59 个活动全部自动获得。
2. **本体立绘行的归属要定一个策略**：A.C.P.U. PART1 里基里既有皮肤立绘
   `quiry_w`(298 行) 也有本体立绘 `quiry`(126 行)。按立绘严格归
   ⇒ 本体卡与皮肤卡并存；按活动归属归 ⇒ 全并入皮肤卡（现状做法）。
   未决定前建议：皮肤卡为主，本体立绘行并入同活动的皮肤卡（与 A.C.P.U. 现行为一致）。
3. **客户端号 → 站点档案号**需按 `character_entries.code` 对齐（c474→9200、c235→9201），
   不能直接用 id 相等判断。
4. NPC 伪装行（`maria-*`，name_key=npc_*）与 ≥900 的剧情 NPC 不进 cast。
5. 身份差分（神罚/玛丽安：女王/战术升级等）与换装同表同结构，是否进活动 cast 与
   现有 `main_identity` 优先级合并，实施时再定。

## 下一步（待确认后实施）

- `export_web.py` 的 cast 逻辑改为表驱动：`story_cast.json` 的活动部分用
  `scenario_char_map.json` 覆盖 `sp2char`，替换手工 `EVENT_IDENTITY`。
- 角色页（换装角色）可反向列出「登场活动」（读 event_skin_cast.json 反索引）。

---

## 实施记录（2026-12-04 晚，已上线）

`export_web.py` 的 cast 逻辑已改为表驱动，手工 `EVENT_IDENTITY` 退役：

1. **策略：说话人定归属、立绘定形态**。立绘与说话人同族（base 一致）→ 归到立绘的
   档案（换装/身份行）；立绘是镜头切到的听话人 → 按说话人；说话人无档案（安妮）→
   立绘是唯一线索。主线（category=main）保持原有章节身份差分不变。
2. **换装卡归并**：同单元内换装立绘行 > 本体行 → 本体行并入换装卡
   （MIRACLE SNOW 露菲冬装 382>161 → 单卡；Marian 女王 49<535 → 两卡并存）。
   身份差分（神罚等）按立绘归档但不参与归并。
3. **手工别名** `SKIN_BASE_ALIAS = {121: 120}`：N102(c120) ↔ 安妮：奇迹仙女(c121)，
   官方表无链接（anne 的本体键是 npc_221，CV 同佐藤聪美但 CV 不唯一）；剧情证实同一人。
4. 产物：`public/data/story_cast.json`（dist 已同步）；verify 15 过 0 失败。

### 用户样例验证

- MIRACLE SNOW [54]：露菲：冬日购物狂 + 安妮：奇迹仙女（N102 卡消失）✓
- COINS IN RUSH [130]：爱德：特工兔女郎列第 2，该单元她 376 行全部为 `ade_b*`
  兔女郎立绘、零本体立绘（用户确认全程兔女郎）✓
- A.C.P.U. P1/P2 [162/164]：基里：眼花驯鹿 + 布蕾德：圣诞蛋糕，与旧手工映射一致 ✓

### 子智能体剧情原文抽检（4 组 20 活动）

- 兔女郎/票券组：GOLDEN COIN RUSH 索达/爱丽丝兔女郎全程 ✓；COIN RUSH SHOWDOWN
  森/吉尔提/玛娜/芙罗拉全程 ✓（玛娜/芙罗拉无换装档案，出本体卡）；TERMINUS TICKET
  三人全程 ✓；BLANK TICKET 索林仅末章换装 → 本体+换装两卡并存（立绘忠实）；ICE DRAGON
  SAGA 吉萝婷/梅登全程 ✓；LITTLE WITCH TRICK 贝洛塔/米卡全程 ✓。
- 圣诞组：MIRACLE SNOW 证实 N102 与 安妮：奇迹仙女同一人（中段换装后说话人标签
  N102→安妮），单卡合理 ✓；A.C.P.U. 基里驯鹿/布蕾德圣诞全程、德尔塔忍者皮贯穿 ✓；
  Marian 篇正篇主角实为玛丽亚博士与克隆系列（玛丽亚-2/-3/-n 是不同人），玛丽安仅尾声
  暗物质形态出场 → 新 cast（玛丽亚博士第一 + 玛丽安 + 玛丽安：女王）比旧的更忠实。
- 夏/冬组：SEA,YOU,AGAIN 海伦/阿妮斯/尼恩中段换泳装 ✓（梅里的"海湾女神"文本证据
  弱、以立绘为准）；BLUEWATER ISLAND 梅里/尼恩全程泳装 ✓；BEAUTY FULL SHOT 樱花/
  罗珊娜中段换装、两形态并存 ✓；RED ASH 全程年轻形态（纯真年代/暗影）✓；SNOWFALL
  原文无换装描写，以立绘为准。

---

## 台词数全面重算（2026-12-04 深夜）

### 根因：导出脚本的 TOKEN 正则漏掉 3 字符说话人 id

`export_rest.py` / `export_mainstory.py` 的 `TOKEN = [ -~]{4,}` 最少 4 字符，
而 `ScenarioCharacterSettingTable` 里有 **36 个 ≤3 字符的说话人/立绘 id**
（`rei`/`ziz`/`bay`/`sky`/`lev`/`d_w`/`red`…）。这些角色的本体形态台词在导出时
speaker/portrait 整段丢失（NULL）——波及主线与全部个人剧情/咨询的主角行。

修复：两个脚本 TOKEN 改 `{3,}`（build_names 的配对不受影响：立绘与 name_key 相邻；
false token 不在 names 里、anchor 匹配是全等）。已验证：莱伊个人剧情主角行
（speaker=rei 44 行/章）、主线席兹 614 行全部复活。

### 全链路重跑（零漂移）

export_mainstory → export_rest → export_orphans → build_db → build_characters →
export_story → export_story_sms → export_web → verify 15 过 0 失败。
**id→bucket 全量比对：678 单元零漂移零新增**（快照 build/_unit_ids_before.json）。

### 台词数归属最终形态

`export_web.py` 在 cast 归并后按同一套逻辑重算所有档案台词数
（主线章节身份差分 + 非主线立绘形态），覆盖 characters.json 并写回
character_entries.line_count。新增 `CLIENT_ENTRY_ALIAS = {966: 226}`
（长发公主年轻祭司形态在客户端是 NPC c966，站点档案为 c226）。

| 档案 | 修复前 | 修复后 |
|---|---|---|
| c392 莱伊 | 13 | 2,135 |
| c530 思凯 | 53 | 1,423 |
| c550 贝伊 | 140 | 2,017 |
| c561 席兹 | 0 | 850（主线反派，之前全 NULL） |
| c226 长发公主：纯洁恩典 | 0 | 1,290 |
| c43 D：杀手妻子 | 0 | 1,506（d_w 3 字符同样被漏） |
| c260 神罚 | 204 | 1,425 |

换装角色 55/55 全部有台词数。RED ASH 登场角色现在是年代正确形态：
小红帽(c470)/莉莉维丝/长发公主：纯洁恩典(c226)/白雪公主：纯真年代(c224)/红莲：暗影(c225)。

已知残留：1~2 字符说话人 id（`d`=D 本体、`k`=K、`mc`=主持人、`pd`=制作人、`eh`、`iv`、`x`）
——已修复（见下）。

### 短 id 修复：结构化字段合成（2026-12-04 深夜二次修复）

正则不能降到 {2,}/{1,}（二进制噪音淹没 token 流），改为**结构化合成**：
MPK 字符串字段定界 = `[tag = -(len)-1 小端 int32][len u32][content]`，
对已知短 id 生成 `tag+len+content` 逐字节精确匹配，合成为 token 并按位置归并；
**只落在不被更长可打印 run 覆盖的孤立字段**（idle 里夹着的 d 不会命中）。

实现：`text_clean.py` 新增 `TOKEN({3,} 规范定义)` / `short_field_candidates()`
/ `iter_tokens(buf, short_ids)`；`export_rest.py` 与 `export_mainstory.py` 的
TOKEN 定义删除、`build_names()` 返回 `(names, short_ids)`（候选 = 换装表内全部
1~2 字符字段值）、`parse`/`parse_group` 接收 `short_ids` 并走 `iter_tokens`。
注意 mainstory 的 `parse_group` 内部沿用 `(offset, string)` 二元组约定。

全链路重跑 + 零漂移（678 单元）+ verify 15 过。结果：
**D 4→1,281、K 0→1,645、D：杀手妻子 1,506→1,798**；成年男子/成年女子等
NPC 说话人也补齐。全站有说话人台词 400,431 / 486,438（82.3%）。
