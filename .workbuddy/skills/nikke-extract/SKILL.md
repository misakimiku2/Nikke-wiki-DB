---
name: nikke-extract
description: 离线解包《胜利女神：NIKKE》客户端并产出可用素材与数据——catalog.ndb 解密、bundle 按 chunk 重建、UnityPy 读对象、剧情文本、静态/动态 CG、技能 cut-in、活动主视觉合成、分层立绘（BG 场景层 / FG 前景层，如更衣帘）、角色数据（技能 / 属性 / 元数据 / 图标）、国服中文语音（中配提取与时长对齐）。当任务涉及 NIKKE 资源提取、版本更新后抓新活动素材、剧情或 CG 上站、角色页数据补全、分层立绘与第二形态切换、国服中配语音时使用。
agent_created: true
---

# NIKKE 资源与数据提取

一个入口，七条主线。目标不是「把图导出来」，而是**可复现地产出与游戏内一致的素材**，并接到 `nikke-web` 上。

| # | 主线 | 入口 reference | 关键脚本 |
|---|---|---|---|
| 1 | 版本更新自检、新增资源盘点 | 本文件 + `scripts-map.md` | `preflight.py` / `find_new_bundles.py` |
| 2 | 剧情文本（主线/活动/个人/咨询/支线） | `story-and-cg.md` | `export_mainstory.py` / `export_rest.py` |
| 3 | CG（静态插画 / 动态 Spine / cut-in） | `story-and-cg.md` | `export_cg_v2.py` / `export_spine_cg.py` |
| 4 | 活动主视觉、UI prefab 合成 | `story-and-cg.md` §5 | `render_ui_prefab.py` / `compose_*.py` |
| 5 | 角色数据（技能/属性/meta/图标） | `character-data.md` | `refresh_char_data.py` |
| 6 | 分层立绘（BG/FG）与第二形态 | `layered-spine.md` | `extract_layered_spine.py` |
| 7 | 国服中文语音（中配） | `cn-voice.md` | `export_char_voices.py` |

格式细节在 `pool-and-formats.md`，全量脚本清单在 `scripts-map.md`，踩坑在 `pitfalls.md`，实战在 `cases.md`。

## 环境

| 项 | 值 |
|---|---|
| 工程根 | `E:/test/nikke_extract`（`NIKKE_BASE` 覆盖） |
| 资源池 | `F:/NIKKE/Unity/com_proximabeta_NIKKE/com.shiftup.patch`（`NIKKE_PATCH`） |
| 客户端缓存 | `%LOCALAPPDATA%/Temp/com_proximabeta/NIKKE/StaticData.pack`（`NIKKE_STATIC_PACK`） |
| 网站工程 | `E:/test/nikke-web`（`NIKKE_WEB`） |
| Python | 3.10+，`UnityPy 1.25.4` / `pillow 13` / `zstandard 0.25` / `pycryptodome` |
| Node | 22.x（Spine 静态渲染 `动态CG/runtime/render_static.mjs`、网站构建） |

池子：`core dp en ja ko fd saus`，各自独立 catalog。**CG / Spine / 技能 cut-in 基本在 `core`；角色立绘与战斗姿态在 `dp`；中文文本本地化在 `saus` 与各语言池。**

脚本默认路径已写死为上表，换机器用环境变量覆盖；`scripts/` 下四个脚本都能直接跑。

## 心智模型：三层

```
<pool>/catalog.ndb                     NKDB 加密的 SQLite（清单）
  files_chunktype   file_id → key      资源名（含 .bundle）
  chunk_file_map    file_id → 分片顺序 (file_offset)
  chunks            chunk_id → hash / size
        ↓  nkdb.py 解密
<pool>/chunk/store.cdb.idx             28B/条：hash12 + offset + segment + size
<pool>/chunk/store.cdb                 CBLB + 连续 zstd 帧（真实字节）
        ↓  rebuild(): 按 file_offset 逐片解压回填
bundle (UnityFS)  →  UnityPy.load()  →  Texture2D / TextAsset / Sprite / MonoBehaviour
```

**不要按物理相邻猜顺序**：`store.cdb` 是内容寻址去重存储，老资源的 chunk 在文件里乱序。必须走 `chunk_file_map`。

## 十条硬规则（全是踩过的坑）

1. **先搜清单，再动手**。用 key 子串在 `files_chunktype` 里搜 `file_id`，不凭目录名猜。
2. **bundle 家族要扫全**。同一类资源常有多个命名家族，只认一个会整批漏。真实案例：技能 cut-in 同时在 `livewallpaperprefabs…cutscene_*` 与 `spotskillcutscene…cut_scene_*`，早期只扫第一个家族 → c530 思凯整只缺失。去重键 `(c\d{3}, 皮肤号)`。
3. **prefab 里的 RectTransform 是编辑期初始值**，不等于运行期构图。Timeline/Animator 会改位置缩放，直接按 prefab 排版会「人和背景空一大截」。要按游戏截图实测拟合，参数写进脚本常量。
4. **Spine 的 `.atlas` 第一行是贴图文件名**，改名必须同步改这一行；网页与查看器都按第一行解析。
5. **`Texture2D.m_Name` 通常不含扩展名**（`foo.png` → `foo`）。匹配贴图两种写法都试，最后兜底取面积最大的一张。
6. **导出静态 CG 要保护动态 CG**：同名已存在 `<name>.spine.png` 时跳过，否则图集会覆盖渲染好的插画。
7. **`TextAsset.m_Script` 可能是 `str`（surrogateescape）也可能是 `bytes`**。写盘前统一 `s.encode('utf-8','surrogateescape')`。
8. **catalog 里搜关键词只有音效 ≠ 资源不存在**。分层立绘的 FG/BG 层藏在 `spinestandingprefabgroup` 的 `*_decadent` prefab 里，而不是 `spine/standing/`。详见 `layered-spine.md`。
9. **素材目录全在 `.gitignore` 里**（`CG/` `其他剧情/` `staticdata/` `public/`），`git status` 看不出版本差异。判断「哪些是本次新增」用 PowerShell 的 `CreationTime`，不要用 mtime（重跑会刷新全部）。
10. **说话人 id 可能短于 token 正则下限**。文本 token 流最少 3 个可打印字符（`text_clean.TOKEN`），1~2 字符 id（d/k/eh/mc…）靠 MPK 字段定界合成（`iter_tokens`）。症状：某角色台词 0 或异常少——先查 `names` 里有没有该 id，再查映射。详见 `story-and-cg.md` §1 与 `pitfalls.md` §六之二。

另两条工程约定：产物一律 **2x 导出**（网页 CSS 尺寸的 2 倍，`STAGE_CSS_W * 2 / W`）；**部署/推送前必须问用户**，本地 commit 可以直接做。

## 版本更新日：全链路

```bash
cd E:/test/nikke_extract
python scripts/preflight.py                 # 池子/缓存是否就位
python scripts/find_new_bundles.py          # 新增了哪些 bundle → _update_check/added_bundles.txt
python scripts/fetch_staticdata.py          # 静态表（在线取 salt，不用开游戏）
python scripts/decrypt_nkdb_batch.py        # 本地化库 → decrypted/
python scripts/export_cg_v2.py              # 静态 CG（幂等，跳过已有）
python scripts/export_event_scene.py <活动名> # 动态 CG 的 Spine 三件套
python scripts/reorganize_cg.py --dry-run   # 预览入库计划，确认后去掉 --dry-run
python scripts/export_rest.py               # 活动/个人/咨询/支线文本
python scripts/build_cg_index.py            # 剧情 ↔ CG 对照索引

cd E:/test/nikke-web
python build/build_db.py                    # 全量重建 nikke.db（先备份 data/nikke.db）
python build/build_images.py                # CG 三档 webp
python build/export_cg.py                   # cg_index.json
python build/export_story.py                # story/<id>.json 分片
python build/export_web.py                  # story_index.json 等聚合
python build/build_story_covers.py --only <新单元id>   # 封面（改剧情后必须跑）
python build/build_spine_models.py          # 动态 CG 播放模型
python build/build_db.py --only=cg          # 有新增动态 CG 时补 cg_animations
python build/verify.py                      # 15 项校验
cd web && npm run build                     # dist（约 6 分钟，预渲染 ~3000 页）
```

顺序有依赖：`build_images → export_cg → export_story → export_web → build_story_covers`。封面脚本**必须排在 `export_web` 之后**，否则选好的封面被冲成 naive 版本并留下 404 hash。

新活动还要补两处人工项：

- `nikke_extract/scripts/event_registry.py` 的 `EVENT_TITLES` 加官方名（否则标题是 slug 大写）。官方名去 `Locale_System` 查 `ACPU_HOHOHOLDIT_PART1_NAME` 这类键，或看 `USERTITLE_*` 里的活动全名；**`RECORD_EVENT_TITLE` 不一定收录新活动**。
- 新角色要补 `characters.json` 的 id 和 `ELEMENT_MANUAL` 的 element，见 `character-data.md`。

## 产物归档

| 目录 | 内容 | 可否重建 |
|---|---|---|
| `CG/01_活动剧情CG … 07_珍藏品CG` | 成品图库（插画 + spine 图集页） | 需资源池 |
| `staging/spine/`、`动态CG/模型/` | 动态 CG 的 atlas/skel/贴图 | 需资源池 |
| `staging/spine_stand/`、`spine_char/` | 站姿模型、技能立绘 | 需资源池，网站角色页唯一来源 |
| `主线剧情/`、`其他剧情/` | 文本 Markdown + JSON | 由 staticdata 重建 |
| `decrypted/`、`catalogs/`、`staticdata/` | 解密缓存 | 可重建 |
| `_update_check/` | 更新对比、临时探针 | 临时 |

## 接到网站

- 素材源 = 上表产物；构建脚本在 `nikke-web/build/`，前端在 `web/`（Vite + React），静态产物落 `public/`，构建后同步 `dist/`。
- 剧情封面走 `build_story_covers.py` + `cg_cover_overrides.json`；特殊封面用后者指定（如 `"161": "skyontherock_cover"`）。
- 活动主视觉放 `public/event/<event>/poster.webp`，前端只引一张图 + CSS 缓慢推镜（`eh-drift`）。**不要把可拆层做成分层 DOM 动画**——层间没有游戏内绑定关系，动一点就穿帮。
- 角色立绘/分层立绘走 `build_spine_models.py` 与 `public/spine_layer/`，见 `layered-spine.md`。
- 部署用 `build/deploy_pages.sh`；执行前先问用户。

## 双份镜像（维护约定）

同一套 skill 放在两处，内容必须一致：

- 权威源：`C:/Users/Miku/.workbuddy/skills/nikke-extract/`（user-level，任何项目可用）
- 镜像：`E:/test/nikke-web/.workbuddy/skills/nikke-extract/`（project-level，换 agent 时也能命中）

改完权威源后跑同步，不要手工两边改：

```bash
python C:/Users/Miku/.workbuddy/skills/nikke-extract/scripts/sync_mirror.py
```

`--check` 只比对不写盘，适合确认两份是否漂移。

## 深入

| 文件 | 什么时候读 |
|---|---|
| `references/pool-and-formats.md` | NKDB/CIDX/CBLB/manifest/StaticData.pack/mpk 布局，写新解析器时 |
| `references/story-and-cg.md` | 导剧情或 CG、做活动主视觉、接网站 |
| `references/character-data.md` | 补角色技能/属性/元数据/图标 |
| `references/layered-spine.md` | 分层立绘 BG/FG、第二形态、多图层渲染 |
| `references/cn-voice.md` | 国服中配语音：.nab 明文池、混采样率、联动无中配、NKAB v4 历史能力 |
| `references/pitfalls.md` | 形态判定假阳性、atlas 空行、无头浏览器验证 |
| `references/cases.md` | 遇到「同类问题以前怎么解」 |
| `references/scripts-map.md` | 找某个脚本干什么用 |
