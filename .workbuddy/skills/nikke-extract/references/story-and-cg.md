# 剧情文本与 CG

## 1. 文本导出

| 目标 | 命令 | 产物 |
|---|---|---|
| 主线 1–50 章 | `python scripts/export_mainstory.py` | `主线剧情/` |
| 活动/个人/咨询/支线/外传/短信 | `python scripts/export_rest.py` | `其他剧情/<8 类>/` |
| 兜底（不被 DialogTable 引用的行） | `python scripts/export_orphans.py` | 小游戏 / 文字冒险文本 |

`export_rest.py` 一次跑完 8 类（8562 张 DialogTable，约 1 分钟，46 万行）。每类产出：

```
其他剧情/<类>/<bucket>.md           人读版（**说话人**：台词，🖼 CG 标记）
其他剧情/<类>/<类>_全量.json        机器版（行级 cg/cgd/cgb 字段，索引与网站的唯一源）
其他剧情/<类>/00_目录.md            该类总目录（活动 id / 行数 / 有名词数）
```

导出前确保 `decrypted/` 是最新版本（`decrypt_nkdb_batch.py`）。本地化缺失时不会报错，
只会表现为「中文位置全是日文/英文」——统计输出里的 `key lookup misses` 是唯一信号。

### 活动名要人工补，否则标题是 slug 大写

`event_registry.EVENT_TITLES` 是手工表。新活动没登记时，标题会退化成 `ACPUHOHOHOLDIT1`。

官方名去哪找（按可靠度排序）：

1. `Locale_System` 里的活动专属键，如 `ACPU_HOHOHOLDIT_PART1_NAME = A.C.P.U.! HO HO HOLD IT!：PART1`
2. `USERTITLE_NAME_<活动KEY>` / `USERTITLE_CONTENTS_DESC_<活动KEY>` —— 称号描述里常直接写
   「在剧情活动【XXX】的活动商店中购买」，活动全名就在括号里
3. `RECORD_EVENT_TITLE_<n>` —— 注意**这张表不一定收录新活动**（2026-12 只到 60 = BLANK TICKET，
   而当期活动 A.C.P.U.! HO HO HOLD IT! 完全不在表里）。不要只看这一张就断定「没有官方名」

多部曲（PART1/PART2）在 `export_rest` 里是**两个独立 bucket**（`acpuhohoholdit1` / `acpuhohoholdit2`），
但 CG 目录是合并的（`acpuhohoholdit`）——因为 CG 资源名不带部数。这是正常的，不是漏配。

### 说话人提取（text_clean.py）：token 流与短 id

每条记录在 localkey 前存 `[portrait_id, speaker_marker, …]`。`speaker_of()` 要求 ≥2 个
已知角色 token（最后一个为说话人），`record_type()` 按行类型纠正
（0=角色台词 / 1,2=旁白 / 4=指挥官 / 5=选项）。个人剧情主角行只有 speaker 一个 token
（自己的故事里没有自己的立绘）——能命中靠的是 speaker id 本身可见。

**token 流正则的最小长度是说话人覆盖面的隐藏开关**，`TOKEN = [ -~]{3,}` 统一定义在
`text_clean.py`。历史事故：曾是 `{4,}`，3 字符说话人 id（`rei`=莱伊 / `ziz`=席兹 /
`bay`=贝伊 / `sky`=思凯 / `d_w`=D：杀手妻子 / `lev`…）整段不可见，这些角色**本体形态**
台词的 speaker/portrait 全 NULL——症状是「该角色台词 0 或异常少」。

1~2 字符 id（`d`=D / `k`=K / `eh`=E.H. / `mc`=主持人 / `pd`=制作人 / `x` / `iv`）正则
永远看不到，且**不能**把正则降到 `{2,}/{1,}`（二进制噪音淹没 token 流，单字节 `d`
遍地都是，全场台词会误归 D）。解法是**结构化合成**：MPK 字符串字段定界 =
`[tag = -(len)-1 int32][len u32][content]`（**8 字节头，别只写 4 字节 tag**），
`iter_tokens(buf, short_ids)` 对已知短 id 逐字节精确匹配、按位置归并进 token 流；
只命中不被更长可打印 run 覆盖的孤立字段（`idle` 里夹的 `d` 不会误命中）。
`build_names()` 返回 `(names, short_ids)`，`parse()` / `parse_group()` 接收 `short_ids`；
export_mainstory 的 `parse_group` 内部沿用 `(offset, string)` 二元组约定，入口转换。

`names` 的唯一来源是 `ScenarioCharacterSettingTable.mpk`（相邻 token 配对：
`[portrait_id][Locale_Character:X_name][角色号 u32]`）。这张表同时给出
**立绘 id → 客户端角色号 → 本体号** 的官方三层映射（换装角色如 `quiry_w`→c034
基里：眼花驯鹿、本体 c033；`snowwhite_op`→c224 纯真年代），nikke-web 侧的登场角色
（story_cast）与台词数归属重算都以它为准。`name_key` 为 `npc_*` 的是 NPC 伪装行
（`maria-*` 借玛丽安模型），不归属到角色。个别换装的客户端号仍是 NPC
（`rapunzel_o`→c966 而站点档案为 c226 纯洁恩典），需要 `CLIENT_ENTRY_ALIAS` 类别名。

## 2. 静态 CG

```bash
python scripts/export_cg_v2.py          # 全量，幂等，跳过已有
```

- 输出 `CG/01_活动剧情CG/<活动>/EventScene_<名>.png … 07_珍藏品CG/`
- 分类规则在 `cg_paths.py` 的 `classify()`，`MIN_CG_SIDE = 512`
- **动态 CG 保护**：同名 `<name>.spine.png` 存在就跳过，避免图集覆盖渲染好的插画
- HD/SD 双份：客户端只下载本机画质层，SD chunk 全缺，所以导出的一定是 HD 原生分辨率
- 重跑代价很低（约 90 秒），`already_exists` 是常态

导出后立刻抽查：`ViewImage` 看构图是否完整。典型异常是「空白」「贴图错位」——
那通常是 bundle 重建时 `missing > 0` 被吞掉了。

## 3. 动态 CG（Spine）

```bash
python scripts/export_spine_cg.py                    # 全量 → staging/spine/
python scripts/export_event_scene.py <名字子串>       # 单个 → 动态CG/模型/EventScene_<名>/
```

`export_event_scene.py` 按子串匹配 `spineeventscenesgroup`，一次可以命中多个
（如 `acpuhohoholdit` 命中 6 个场景）。产物是三件套：`.atlas` / `.skel` / `png`。

然后入库：

```bash
python scripts/reorganize_cg.py --dry-run   # 先看计划：哪个模型 → 哪个活动目录
python scripts/reorganize_cg.py             # 正式跑，会渲染 spine 静态插画
```

入库后目录形态（以 `acpuhohoholdit` 为例）：

```
EventScene_acpuhohoholdit_01.png          插画（静态 bundle 导的成品图）
EventScene_acpuhohoholdit_01.atlas        图集定义
EventScene_acpuhohoholdit_01.skel         骨架
EventScene_acpuhohoholdit_01.spine.png    图集页（零件摊平图）
```

**`.spine.png` 是图集页，不是插画**，看起来是「零件摊平」属正常。插画是同名 `.png`。
如果 `reorganize_cg.py` 报 `! leftover in ...`，说明模型目录里有它不认的文件
（多图集页的副本），不影响入库结果，可以手工清理。

## 4. 技能 cut-in

```bash
python scripts/export_char_cutins.py                 # 全量
python scripts/export_char_cutins.py --bundle-id N   # 单补某角色
```

两个命名家族必须都扫：`livewallpaperprefabs…cutscene_*` 与 `spotskillcutscene…cut_scene_*`，
去重键 `(c\d{3}, 皮肤号)`，livewallpaper 优先（贴图页更全）。只扫一个家族会整批漏（案例 B）。

背景贴图靠启发式（名字以 bg 结尾、接近不透明），异常时查 `BG_SCENE_OVERRIDE` /
`BG_SKIP` / `BG_CROP` 三张表。

## 5. 活动主视觉（可选，重活）

主视觉是 UI prefab，不是一张图。流程：`probe_ui_tree.py` 摸层级 → `render_ui_prefab.py`
按 RectTransform 合成 → **按游戏截图实测拟合**人物层变换 → 合成单张海报。

结论性经验（案例 A）：prefab 的 RectTransform 是编辑期值，直接排版会「人和背景空一大截」。
主视觉实际是 **3:4（1080×1440）**，不是 9:16。拟合参数写进脚本常量（参考
`compose_skyontherock.py`），产物落 `public/event/<event>/poster.webp`，2x 导出。

网页端**只放一张整图 + CSS 缓慢推镜**（`eh-drift`）。不要做分层 DOM 动画——层间没有
游戏内绑定关系，动一点就穿帮。

## 6. 接到网站（顺序不能乱）

```bash
cd E:/test/nikke-web
cp data/nikke.db data/nikke.db.bak-$(date +%Y%m%d)   # 先备份

python build/build_db.py            # 全量：剧情 + CG + 角色
python build/build_images.py        # CG 三档 webp（l/m/s）
python build/export_cg.py           # cg_index.json
python build/export_story.py        # story/<id>.json
python build/export_web.py          # story_index.json 等聚合
python build/build_story_covers.py --only <新id>     # 封面
python build/build_spine_models.py  # 动态 CG 播放模型 → public/spine/
python build/build_db.py --only=cg  # 有新增动态 CG 时补 cg_animations
python build/export_cg.py && python build/export_story.py && python build/export_web.py  # 让 animated 计数生效
python build/verify.py              # 15 项校验
cd web && npm run build             # dist，约 6 分钟
```

依赖关系（踩过的坑）：

- `build_story_covers.py` **必须在 `export_web.py` 之后**。反过来会把选好的封面冲成 naive 版本，
  并留下指向未生成文件的 hash（17 张活动卡封面 404 就是这么来的）。
- 新增动态 CG 后，`cg_animations` 表只由 `build_db.py --only=cg` 刷新；不跑这一步，
  `stats.animated` 会一直停在旧数字（网页按这个判定「有没有动态版」）。
- `build_images.py` 不处理 `.spine.png`（图集页不该进画廊），所以入库后图数不变是正常的。
- 剧情封面必须重跑，否则 404。特殊封面用 `cg_cover_overrides.json` 指定。

## 7. 判断「哪些是本次新增」

`CG/` `其他剧情/` `public/` 全在 `.gitignore` 里，`git status` 一片干净；而重跑会刷新**所有**
文件的 mtime，也不能用 mtime。用创建时间：

```powershell
Get-ChildItem "E:\test\nikke_extract\其他剧情" -Recurse -File |
  Where-Object { $_.CreationTime -gt (Get-Date "2026-12-03 23:00") } |
  Select-Object FullName, Length
```

覆盖写入的旧文件 CreationTime 不变，只有真正新建的文件会出现在结果里。
