# WHITE MEMORY 小游戏还原文档

> 还原对象：NIKKE 活动 `event_overzone`（OVER ZONE）内的文字冒险小游戏「白色记忆 / WHITE MEMORY」
> 逆向与集成日期：2026-12-05
> 页面路由：`/game/whitememory`（选择页 `/game`）
> 上游工程：`E:\test\nikke_extract`，本站工程：`E:\test\nikke-web`

---

## 1. 这是什么

OVER ZONE 的剧情（`event_overzone_01`~）之外，还有一套独立的小游戏：白雪公主在废弃遗迹里探索，
用一支老式随身听记录旅程。玩家在四片区域里做分支选择，走到 NORMAL / BAD / TRUE / HIDDEN 结局，
收录到的结局可以在「回忆」里重看，沿途捡到的道具留在「随身物品」里，并且**跨周目保留**——
后三片区域的开启条件、以及草原的几个真结局，都要求带着前面周目拿到的结局 / 道具再来。

规模（档案馆版 `content = 101001`）：

| 项 | 数量 |
|---|---|
| 剧情页 | 115 |
| 选项 | 64 |
| 结局 | 21（NORMAL 5 / BAD 7 / TRUE 8 / HIDDEN 1） |
| 区域 | 4（丛林 / 河边 / 郊外 / 草原） |
| 道具 | 14（7 件剧情获得 + 7 件真结局纪念品） |
| 剧情 CG | 38 张（去重后的 `EventScene_WhiteMemory_*`，含地点封面与结局 CG） |
| 界面素材 | 96 张（`whitememory_ui/`）+ 2 套 Spine 立绘 |

---

## 2. 数据来源与逆向

### 2.1 数据表

全部来自本机客户端 `StaticData.pack` → `staticdata/`，文本来自解密后的 `Locale_Event`。

| 表 | 内容 |
|---|---|
| `EventTextAdventureManagerTable` | 两套内容（活动期 1001 / 档案馆 101001）、中断按钮落到的结局页 |
| `EventTextAdventureLocationTable` | 地点：名称 / 简介 / 图标 / 开场页 / 开放时间 / 解锁条件 |
| `EventTextAdventureEventPageTable` | 剧情页：正文 key、CG、下一页、**抵达本页授予的道具**、是否结局页 |
| `EventTextAdventureSelectOptionTable` | 选项：文本、条件（道具 / 结局）、未满足时是否显示「?」、目标页、音效 |
| `EventTextAdventureFirstSelectTable` | 地图页（FORKED ROAD）四张拍立得的静态配置 |
| `EventTextAdventureLootItemTable` | 14 件道具：图标、名称、描述 |
| `EventTextAdventureEndingTable` | 21 个结局：类型、编号、标题、提示、CG |

导出脚本：`nikke_extract/scripts/export_whitememory.py` → `public/data/whitememory.json`。

### 2.2 活动期版 vs 档案馆版

六张表里同一部剧情有两份：`content = 1001`（活动期）和 `101001`（档案馆）。
两套的正文、CG、分支逐字相同，差别只在规则：

- 活动期：地点按日期逐日开放、每周目「奖励次数」有限（`event_text_adventure_show_quick_end_open_condition`
  等文案都跟次数有关）；
- 档案馆：地点按**结局**解锁（`LocationTable.condType=2`），结局可无限收集。

用户录屏里全程是档案馆版（主菜单写「可无限收集结局」、地图直接看到四片地点），所以网站只做 101001，
`WM_CONTENT = 101001`（`web/src/whitememoryData.ts`）。选 101001 还有一个理由：它的页 / 选项 / 结局
id 都是 `10100xxxx` 段，跟 1001 段的 id 不会混。

### 2.3 真结局纪念品是推断出来的

`LootItemTable` 只有 id / 图标 / 文案，**没有任何「哪一页给」的字段**。道具 1~7 靠页面上的
`grantItem` 授予（铁丝、狩猎工具、陷阱、钓竿、食谱、相框、枯萎的白花）；8~14 在六张表里找不到来源。

但草原的 4 个结局全部要先持有某件「后面才拿得到」的东西（回忆胶囊 / 莉莉维丝花 / 军牌项链……），
所以 8~14 一定有一种获取途径。按道具描述、结局标题与剧情依赖链，能一一对上——**这是推断，不是表数据**：

| 结局页 | 结局 | 纪念品 |
|---|---|---|
| 101001931 | TRUE 1 埋在地下的回忆 | 回忆胶囊 |
| 101001932 | TRUE 2 复古连帽衫 | 卡式录音带 |
| 101001933 | TRUE 3 花无十日红 | 军用小刀 |
| 101001934 | TRUE 4 遮阳伞下的生活 | 遮阳伞 |
| 101001935 | TRUE 5 连害羞都让人怀念的友情 | 成人杂志 |
| 101001936 | TRUE 6 美丽的莉莉维丝 | 莉莉维丝花 |
| 101001938 | TRUE 8 驯服的缰绳 | 指挥官的军牌项链 |

映射写在 `WM_MEMENTOS`，按结局页 id 查。**可达性验证**：按「结局页发对应纪念品」的假设，
对 (页面, 持有道具) 做记忆化 DFS，21 个结局全部可达；不假设的话，草原的 4 个结局 + 两个依赖
莉莉维丝花的结局都进不去。这条验证是 `WM_MEMENTOS` 成立的主要依据。

### 2.4 「哨所警戒」与折返死路

- `quickEndPage` = 101001911（NORMAL END 1「结束探索」）。中断时选「哨所警戒」就直接收录这个结局，
  和活动期「扣一次奖励次数领保底」对应；档案馆没有次数，网站上的开放条件自定为「至少收录过 1 个结局」。
- `special17` 页（「折返回去」，`next = null`，也不是结局页）是**死路**：表里没有出口。
  网站的处置是显示「退回」按钮，点了回地图（对应 scenario prefab 里 `btn_game_return` 那个「退回」按钮）。

---

## 3. 界面素材与版式

### 3.1 素材

- `public/whitememory_ui/`：96 张 PNG，`nikke_extract/scripts/export_whitememory_ui.py` 导出。
  白稿（纯白 RGB + alpha 形状）在页面里用 CSS `mask` + `background-color` 染色，等同 Unity `Image.m_Color`。
  注意 `mask-image` 长属性只吃 `url()`，带 `center / 100% 100% no-repeat` 整条声明会被丢掉，必须拆成
  `mask-image/size/repeat/position` 四项写（或用 `mask` 简写）。
- `public/whitememory/spine/EventTitle_WhiteMemory_01|02/`：标题页立绘 / 主菜单坐着听随身听的立绘，
  atlas + skel + `.spine.webp`（预乘 alpha）。`WhiteMemorySpine.tsx` 负责按设计坐标把舞台相机对准
  骨骼原点（origin / unit 参数），并处理 pma 的 UNPACK 标记。
- `public/whitememory_audio/`：59 条 ogg（BGM 12 / 环境 3 / UI 20 / 剧情音效 23 / 打字音 1，按导出表分池），
  映射表 `public/data/whitememory_audio.json`（`items` 直接当 `FadingAudioMap` 用）。
  导出脚本 `nikke-web/build/export_whitememory_audio.py`（音频从客户端 bundle 里抽，按 JukeboxListTable
  / UIButtonSoundData 的注释对齐语义）。
- 版面：`nikke_extract/_update_check/whitememory_ui/layout/<screen>.json`，由
  `export_whitememory_layout.py` 从 prefab 抽出的轻量树（10 个界面：intro / main / firstselect /
  scenario / reward / recall / recall_popup / inventory / inventory_popup / quickend_popup）。

### 3.2 坐标与缩放

设计画布 **1080×1920**，prefab 里没有 CanvasScaler，运行时由 View 壳按屏幕高度缩放居中。
网站同样：`.wm-stage` 1080×1920，`transform: translate(-50%,-50%) scale(k)`，
`k = min(根宽/1080, 根高/1920)`；所有子元素用设计像素绝对定位。用户录屏 3440×1440 超宽屏，
k = 0.75（画布 810×1440 居中），所以「录屏像素 ÷ 0.75 → 设计坐标」是校准时最常用的一步。

**prefab ≠ 运行时**的地方不少（layout group / 动画脚本在运行时才排版），以下位置都以录屏实测为准：

| 位置 | prefab | 录屏实测 / 网站取值 |
|---|---|---|
| 主菜单字标 | (312, 278.5) | **(312, 136)**（三帧一致，静态） |
| 主菜单随身听面板 | 不旋转 | **rotate(-6°)**（机壳、屏幕文字、按钮整体随外壳转；金属上沿拟合 −5.4°、素材匹配 −6° 最好） |
| 地图说明文字 | fs 28 | **fs 23**，单行 |
| 地图卡片名字 / 简介 | layout group | 名字盒 y 392、简介 y 448（相对 431×525 卡面） |
| 探索页块间距 | VerticalLayoutGroup（未记录 spacing） | 回显 / CG → 正文 **40**；正文 → 选项 **52**；正文 → 末页 **22** |
| 选项文字 | 150 高的按钮里居中（+75） | **+88**；带条件行时主文案 +57、条件 +103 |
| 结算页 BAD ENDING 字标 | (198.8, 109.7) 428.6×85.1 | 同 prefab（验证过视频 ink 与它吻合） |
| 主菜单 NEW 角标 | icn_w_new 74.4×46.3 | 同 prefab（绿字 + 黑描边，用「绿色遮罩 + 正片叠底」还原描边） |

标题页整屏压暗 36%（录屏里最亮处稳定在 162/255，`intro_dim` 黑图淡入后的稳态）——网站用
`.wm-title::after` 的黑色 0.36 蒙层还原，`TOUCH TO CONTINUE` 在黑条上、蒙层之上。

### 3.3 背景插画

`ele_whitememory_bg` / `bg_02` 的 prefab 框是 **(−860, −40) 2800×2000 + preserveAspect**，
图按原比例落成 2800×1920、贴住画面上下沿；比它更宽的屏幕两侧是黑底 + 上下网点，
原版不会把图拉宽铺满（超宽屏录屏里能直接看到左右黑边）。
四周压暗是 4 条黑色渐变（`img_gradi_t/b/l/r`，都只有 2800 宽），上下另有两条黑色网点
（`img_pattern_top/bottom`，周期约 8 设计像素、点径约 3.5）。

### 3.4 探索页版式（prefab `item_page`，1024 宽纵向布局）

| 块 | 尺寸 / 位置 | 说明 |
|---|---|---|
| 回显 | 1000×100 | `ele_arrow_01` 40×40 在 x=65；文案 fs 32 青色 `rgb(0,.811,.934)`，从 x≈116 起 |
| CG | 1000×750 | 撕边遮罩窗 (0,30) 1000×690（`ele_transition_mask` 软遮罩）；图 1024×750 顶对齐、左右各出 12 |
| 正文 | 960×≥120 | fs 36、行高 52、TopLeft；空行在数据里只是 `gap`，渲染时补一行 52 间距 |
| 分隔 | 1000×120 | 2px 灰线在 +49；雪花 `ele_miraclesnow_deco_snow` 54.5×54.5 居中，背后一块 185×54 深色垫 |
| 选项 | 1000×150，间隔 10 | 笔刷 `icn_w_select_bg_02` 1054×190 居中；锁住时换成 `icn_w_select_bg` 平涂；选过的盖 `icn_w_check` 209×43（相对按钮 (−23,50.5)） |
| 末页 | 1000×300 | 2px 亮线（两端 10×10 小方块）+ `- E N D -`（fs 32、字距 .62em）+ 绿色「点击画面查看结果。」 |

滚动：内容比 1354 高的视口高时**自动滚到底**（原版也是瞬间贴底），打字过程中每出一行都贴底。

### 3.5 时序（录屏逐帧量出）

`WM_TIMING`（`whitememoryScenario.ts`）：

| 项 | 值 | 依据 |
|---|---|---|
| 每字 | 34ms | 中速正文一段按帧数出的速率 |
| 行间 | 40ms | 换行几乎不停顿 |
| 空行额外 | 45ms | 空行只多等一个字的时间 |
| CG 停留 | 0 | CG 与正文一起淡入 |
| 无选项页翻页 | 900ms | 正文出完到下一页 |
| 点选项后 | 180ms | 旧页收起、新页落下的间隔 |

换页：旧页整体淡出 ≈250ms，新页淡入与打字并行（`.wm-sheet-old` + `wm-fade`）。

---

## 4. 规则与实现

### 4.1 引擎（`web/src/whitememoryScenario.ts`）

与 React 解耦的纯逻辑：把「一页」展开成 block 序列（cg / line / choices），用一条 rAF 时间线推进
（嵌入式 / 后台窗口里定时器会被节流，按已耗时间推算进度才不会卡住）。

- `start(pageId)`：从地点开场页开局；
- `resume(history)`：按存档里走过的路把整卷日志补出来（不重打），停在最后一次未完成的选择上；
- `choose(i)`：锁定项返回 false，由界面弹「暂时无法选择。」；
- `skip()`：点正文把当前页补全；无选项页直接翻到下一页开头（下一页照常逐字打）。

`onArrive` 记「到过」并发道具、`onEnding` 收录结局（resume 补日志时不触发这两个回调，避免重放时重复发奖）。

### 4.2 存档（localStorage `nikke_wm_save_v1`）

```
endings / items / chosen / visited   —— 跨周目保留（回忆、随身物品、解锁条件都读它）
seenEndings / seenItems              —— 主菜单 NEW 角标：收录了但还没在对应界面看过
run: { locationId, trace: [{p, c}] } —— 「中断」保存的探索进度；有它时主菜单按钮变「继续」
```

`chosen` 记选过的选项 id（选项上盖 CHECKED 章）。所有写入都走 `commitSave`（ref + state + localStorage 三写）。

### 4.3 音效 / BGM

- BGM：主菜单 / 地图 = `event_bgm_wm_grassland`（**推断**：表里没有任何 BGM 字段，这只是这套小游戏自己的
  曲子里最像「坐着听随身听」的一首）；探索按地点换 `forest / riverside / outskirts / grassland`；
  结局页一次性放 7 秒短音（hidden 80 秒）。
- 环境：探索时叠 `ambient_scn_coldwind`（冷风）。
- 逐字音：`nv_textwriter`（70ms 限频）。
- 音量 / 静音沿用 FADING 的 `FadingAudio`，key `nikke_wm_mute` / `nikke_wm_volume_v1`。

### 4.4 站点级差异

- 工具条（静音 / 全屏 / 清档 / ← 小游戏）贴在根节点左下角，超宽屏时落在舞台外——原版的「返回 / 主页」
  系统按钮也在那儿。
- 「已收录的结局」在档案馆版照样能重看；结算页 REWARD 一栏在档案馆版没有实物奖励，显示 `EMPTY` +
  「在档案中无法获得奖励。」（文案取自 `no_reward_in_archive`）。
- 地图卡片百分比 / CHECKED 之外，prefab 里还有「※COMPLETE※」印章（`icn_w_complete`），
  网站没有实现这个状态：它对应的运行条件（看它是否等于「该区域所有结局都收齐」）在表里没有依据。

---

### 4.5 站内剧情目录里的原始文本单元

六张表的文本在剧情库里也有一条平铺副本（story unit id 672，cat `extra`，bucket `whitememory`）。
它在剧情目录 / 搜索 / CG 页的「出现剧情」/ 角色登场剧情 / 预渲染 sitemap 里本来就是不可见的
（前端统一按 `isStoryUnitVisible`：`cat !== 'extra' && !branchOf`），但为了不让数据层再留一条
重复入口，`build/export_web.py` 现在在生成 `story_index.json` 时直接跳过它
（`cat == 'extra' and bucket == 'whitememory'`）。小游戏本体在 `/game/whitememory`，
剧情目录里挂的是 OVER ZONE 活动页下的 WHITE MEMORY 入口卡。

## 5. 已知近似 / 自定项

| 项 | 现状 | 依据 |
|---|---|---|
| 主菜单 BGM | 用 grassland | 推断，见 4.3 |
| 真结局纪念品 | 7 条映射 | 推断 + 可达性验证，见 2.3 |
| 哨所警戒开放条件 | 至少收录 1 个结局 | 自定；活动期是「有剩余奖励次数」 |
| 地点进度百分比 | 到过的故事页 / 全部故事页 | 自定；表里没有对应字段 |
| 死路「退回」按钮 | 图标（反转的 ele_arrow_01）+ 文字 | prefab 里 `btn_game_return.img_icn` 的贴图名为空，图标是猜的 |
| 「?」隐藏选项 | 锁图标 + 「?」 | 文案与图标取自 prefab 的 board_lock 状态；运行时的确切排版没有录屏 |
| 标题页压暗 36% | 蒙层 | 录屏稳态最亮处 162/255 |
| 音频电平 | 沿用 FADING 的 VOL / gains | 原版没有音量表 |

---

## 6. 文件清单

```
web/src/whitememoryData.ts        数据层：解析 / 本地化 / 档案馆版派生 / 纪念品 / 进度
web/src/whitememoryScenario.ts    推进引擎 + WM_TIMING（纯逻辑，可单测）
web/src/pages/WhiteMemory.tsx     容器：视图状态机、存档、音频、弹窗、工具条
web/src/pages/WhiteMemoryViews.tsx 各界面与弹窗的「画」（1080×1920 设计坐标）
web/src/pages/WhiteMemorySpine.tsx Spine 画布（标题 / 主菜单立绘）
web/src/pages/white-memory.css    样式与动画（.wm-* 前缀，全部在 .wm-root 下）
web/src/games.ts                  小游戏注册表（选择页 / 活动页入口卡）
web/src/pages/Games.tsx           选择页 /game
public/data/whitememory.json      六张表的导出
public/data/whitememory_audio.json 音频映射
public/data/whitememory_ui.json   素材清单（导出时生成）
public/whitememory_ui/            96 张界面素材
public/whitememory/spine/         2 套 Spine
public/whitememory_audio/         59 条 ogg
public/whitememory/cover.webp     600×800 海报（标题页截图裁 3:4）
```

## 7. 自动化验证

临时工具在 `.shots/snowwhite/`（不入库）：

- `shot.mjs`：puppeteer 截图探针，支持 `--click "sel@ms"`（点完等 ms）、`--settle`、`--save`（预置存档）、
  `--save` + `--track_audio`（打印 Audio 播放状态）、`--after "js"`（点完读状态）；
- `wmcmp.py`：录屏帧与舞台截图按设计坐标做同一项量测（颜色 bbox / 边缘扫描）；
- `overlay.py`：三联图 [录屏 | 我的 | 50% 叠合]，整幅平均差；
- `cropgrid.py`：按设计坐标裁帧叠网格（每 20 / 100 单位）；
- `fitart.py` / `match.py`：素材在录屏里的缩放 / 平移 / 旋转拟合；
- `test_scenario.mjs`：引擎断言（29 项，含 resume 各分支、instant 模式、缺页兜底）。

端到端路线（可复现结算页）：丛林 → 拿出步枪开枪 → 朝右边走 → 吃吃看 → 吃蘑菇 → 白花 → ……不能。
→ BAD ENDING 07「毫无意义的幻象」；途中 101001124 会发「铁丝」（道具 toast）、101001114 的「红花」
带结局条件（点击弹「暂时无法选择。」）。
