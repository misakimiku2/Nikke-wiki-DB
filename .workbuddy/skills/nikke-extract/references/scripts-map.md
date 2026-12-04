# 脚本清单

两个工程，命令都在各自根目录执行：

- `E:/test/nikke_extract/scripts/` —— 解包与导出（本表主区）
- `E:/test/nikke-web/build/` —— 数据入站与网站构建（§末尾）
- `<skill>/scripts/` —— 本 skill 自带的 4 个脚本（跨工程，可直接跑）

`scripts/legacy/` 是被取代的一次性脚本，仅留档，不要改。

## 基础设施

| 脚本 | 用途 |
|---|---|
| `config.py` | 集中路径（BASE / GAME_PATCH / STATIC_PACK / 各输出目录），支持 `NIKKE_BASE` / `NIKKE_PATCH` / `NIKKE_STATIC_PACK` |
| `nkdb.py` | NKDB 解密（CLI + 可 import） |
| `locale_db.py` | 按**表名**定位 `decrypted/*.dec`（文件名每次更新都变，禁止硬编码） |
| `preflight.py` | 更新后自检：客户端路径 / catalog / 缓存，并给出下一步命令 |
| `fetch_staticdata.py` | 在线取 packinfo（url + salt）→ 下载 → 解 → 展开 `staticdata/`；**不用开游戏** |
| `decrypt.py` | StaticData.pack → `staticdata/` + `data_raw/StaticData.zip`（salt 必须同版本） |
| `unpack_staticdata.py` | 只从 `StaticData.zip` 重建 `staticdata/` |
| `decrypt_nkdb_batch.py` | 批量解池内全部 NKDB（台词库等）→ `decrypted/` |
| `find_new_bundles.py` | 对比新旧 catalog，列新增资源 → `_update_check/added_bundles.txt` |
| `cg_paths.py` | CG 名 → 图库目录分类（`classify()`），`MIN_CG_SIDE=512` |
| `text_clean.py` | 文本清洗（`{AccountData.NickName}` → 指挥官）+ `speaker_of`/`record_type` 说话人判定 + 规范 `TOKEN`({3,}) 与短 id 合成 `iter_tokens`（所有文本导出必经；详见 story-and-cg.md §1） |

## bundle 探针

| 脚本 | 用途 |
|---|---|
| `export_cg_v2.py` | 核心库：`manifest_path()` / `cidx_map()` / `rebuild()`；全量静态 CG 导出 |
| `probe_bundle.py` | 按 file_id / key 子串看 bundle：`--list <子串>`、`--id N [--dump-textures DIR]` |
| `probe_ui_tree.py` | dump UI bundle 的 GameObject/RectTransform 层级（`--id 15257 [--max 400]`） |
| `probe_ui_images.py` | dump 每个 Image/RawImage 的 sprite 名 + 世界矩形 |
| `render_ui_prefab.py` | 遍历 RectTransform 合成 UI prefab 成 PNG；`--layer-dir` 出逐层 + `layout.json` |

## 剧情文本

| 脚本 | 用途 |
|---|---|
| `export_mainstory.py` | 主线 1–50 章 Markdown + JSON |
| `export_rest.py` | 活动 / 支线 / 个人 / 咨询 / 外传 / 短信 八类文本 |
| `export_story_v2.py` | 单活动文本（带说话人，zh-CN） |
| `export_orphans.py` | 兜底：不被 DialogTable 引用的剧情行（小游戏 / 文字冒险） |
| `event_registry.py` | 活动分组与命名规则（`EVENT_TITLES` 要人工补官方名） |
| `story_registry.py` | 个人 / 支线 / 外传 / 前哨基地的分组与命名 |
| `export_main_section_names.py` | 主线小节标题 |

## CG 与 Spine

| 脚本 | 用途 |
|---|---|
| `export_cg_v2.py` | 全量静态 CG（幂等，带动态 CG 保护） |
| `export_spine_cg.py` | 全量动态 CG → `staging/spine/` |
| `export_event_scene.py <子串>` | 按名字子串导出动态 CG 场景 → `动态CG/模型/` |
| `export_char_cutins.py` | 技能 cut-in（**两个 bundle 家族并扫** + 背景贴图启发式） |
| `reorganize_cg.py` | staging / 模型 → `CG/` 合并、改名图集、渲染插画（`--dry-run` 预览） |
| `build_cg_index.py` | 剧情 ↔ CG 对照索引（CSV/JSON） |
| `build_cg_gallery.py` | 缩略图 + 单文件 HTML 画廊 |
| `build_spine_viewer.py` | 单文件动态 CG 查看器 |
| `render_all_spine.py` | 离线动图渲染（**已下线**，需 `--legacy --force`） |
| `export_bg.py` / `export_bg_map.py` | 剧情背景图与映射 |
| `cleanup_temp.py` | 清理临时产物 |

## 角色资源

| 脚本 | 用途 |
|---|---|
| `export_char_standing.py` | 站姿渲染（2048² 透明底）→ `staging/spine_stand/` |
| `export_char_combat.py` | 战斗姿态 Spine（aim / cover） |
| `export_char_stats.py` | 三项数值曲线（CharacterTable / CharacterStatTable 定长表） |
| `export_char_cn.py` | 国服角色全量导出（`--name 婴宁` / `--id 8005` / `--kinds all`） |
| `decrypt_nkab_cn.py` | 国服 NKAB v4 解密（`--update-keysets` 从客户端刷新密钥表） |
| `export_cubes.py` / `export_equip.py` / `export_favorites.py` | 魔方 / 装备 / 珍藏品数值 |
| `render_all_spine.py` | （见上） |

## 活动专项（写新活动脚本时的参照）

| 脚本 | 用途 |
|---|---|
| `export_skyontherock.py` | SKY ON THE ROCK 活动文本导出（新活动模板） |
| `export_skyontherock_layers.py` | 主视觉分层导出为 webp（2x，`STAGE_CSS_W=300`） |
| `fit_face.py` | 脸部模板匹配校准人物层变换 |
| `compose_skyontherock.py` | 按实测拟合参数合成整幅海报 |
| `export_fading_ui.py` / `export_fading_intro_spine.py` | 主页/开场 UI 与 Spine |
| `export_favorite_wallpapers.py` | 珍藏品壁纸 |

## 本 skill 自带（`<skill>/scripts/`）

| 脚本 | 用途 |
|---|---|
| `nkdb.py` | NKDB 解密独立版（自包含，无工程依赖） |
| `bundle_tool.py` | 自包含 bundle 探针：`--list` / `--info` / `--dump`，任何目录可跑 |
| `extract_layered_spine.py` | 分层立绘 BG/FG 提取（`--list` / `--scan` / 正式提取） |
| `refresh_char_data.py` | 角色数据一键刷新 + 体检（五步构建 + 排查表） |
| `sync_mirror.py` | user-level ↔ project-level 双份镜像同步（`--check` 只比对） |

## nikke-web/build（入站与构建）

| 脚本 | 用途 |
|---|---|
| `build_db.py` | 全量重建 `data/nikke.db`（`--only=story/cg/stats` 分部） |
| `build_images.py` | CG 三档 webp（l 2048 / m 1280 / s 400）→ `public/img` + `manifest.json` |
| `export_cg.py` | `public/data/cg_index.json`（CG ↔ 剧情段落的行级链接） |
| `export_story.py` | `public/data/story/<id>.json` 分片（含 CG 切换事件、四语台词） |
| `export_web.py` | `public/data/*.json` 聚合（**story_index.json 在这里生成**） |
| `build_story_covers.py` | 剧情卡封面选图 + `public/cover/`（**必须排 export_web 之后**） |
| `build_spine_models.py` | 动态 CG 播放模型 → `public/spine/`（atlas 首行改 webp、清全透明 RGB） |
| `build_char_spine.py` | 角色站姿/战斗/cut-in 入站（`--kind stand,combat,skillcut`） |
| `build_characters.py` | `characters` / `skill_strings` 两张表（角色数据第 1 步） |
| `export_char_skills.py` | `char_skills.json` |
| `export_skill_icons.py` | `public/skillicon/*.webp` |
| `export_char_meta.mjs` | `char_meta.json`（含 `ELEMENT_MANUAL` 人工表） |
| `export_char_voices.py` | 四语语音雪碧图 + `char_voices.json`（**含国服中配**） |
| `export_char_stories.py` | 好感剧情映射 |
| `export_counsel_flow.py` | 咨询分支流 |
| `export_search.py` | 搜索索引（含 FTS） |
| `verify.py` | 15 项产物校验 |
| `deploy_pages.sh` | 部署（**执行前先问用户**） |

## 新活动上线时的顺序

1. `preflight.py` → `find_new_bundles.py`
2. `fetch_staticdata.py` → `decrypt_nkdb_batch.py`
3. `export_rest.py` 拿文本（或仿写 `export_skyontherock.py`）
4. `probe_bundle.py --list <活动名>` 定位 UI/CG → `probe_ui_tree.py` 摸层级
5. `export_cg_v2.py` + `export_event_scene.py <活动名>` + `reorganize_cg.py`
6. 新角色：`export_char_cutins.py`（**务必检查两个家族**）+ `refresh_char_data.py`
7. 主视觉（可选）：分层导出 → 游戏截图拟合 → 合成单张海报
8. 网站侧按 `story-and-cg.md` §6 的顺序跑，最后 `verify.py` + `npm run build`
