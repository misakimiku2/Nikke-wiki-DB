# 实战案例与教训

每条 = 现象 → 根因 → 处置。遇到同类问题先来对号入座；确认「资源真的缺失」也记在这里，
附排查范围，避免下次重复劳动。

## A. 活动主视觉：按 prefab 合成，人和背景空一大截

**现象**：SKY ON THE ROCK（`eventui-skyontherock`，file_id 15257）按 RectTransform 合成，
人物与下方元素脱节，和游戏内截图对不上。

**根因**：prefab 存的是编辑期初始值，运行期 Timeline/Animator 会改位置与缩放；且主视觉实际是
**3:4（1080×1440）**，不是 9:16。

**处置**：以游戏截图为唯一构图真源实测拟合：

- 截图 985×1313 → 画布 1080×1440，`K = 1080/985 = 1.0964`
- 人物层 `scale = 1.5 × K = 1.6446`，`offset = (-299.3, -156.8)`
- 脸部模板多尺度匹配复核（`fit_face.py`）：score 0.975 → scale 1.50、(-273,-113)
- 参数写进 `compose_skyontherock.py` 常量

层处理细节：彩虹层整张 screen 会把气球糊成雾 → 只裁一角 `(250..495, 10..275)` 再 screen；
Logo 固定 `(300, 830)` 宽 320；前景云用对角线羽化遮罩。

**动效结论**：游戏内合成动效由 Timeline 驱动**组节点**（相机推拉），层与层之间没有独立绑定。
网页端不要手拼逐层 DOM 动画，改为单张海报 + CSS 缓慢推镜（`eh-drift`：scale 1.02→1.075 +
translate，42s alternate）。产物 `public/event/skyontherock/poster.webp`，2x 导出。

## B. 新角色大招 cut-in 整只缺失（c530 思凯）

**现象**：全量导出后 c530 的 cut-in 没有。

**根因**：cut-in 有两个命名家族，早期只扫 `livewallpaperprefabs%cutscene%`；
c530 只存在于 `spotskillcutscene_assets_c530_00_cut_scene_*`。

**处置**：两个家族并扫，按 `(c\d{3}, 皮肤号)` 去重、livewallpaper 优先（贴图页更全）。
单补某角色用 `export_char_cutins.py --bundle-id <file_id>`。

背景贴图：很多大招背景是 Unity 粒子 + 渐变板（复现不了），只认「名字以 bg 段结尾、接近不透明」
的贴图；例外表 `BG_SCENE_OVERRIDE`（c530 的四块场景拼在 `fx_c530_cutscene_bg_atlas` 一张 1024²
里，取左上象限）、`BG_SKIP`、`BG_CROP`。新增角色画面不对先查这三张表。

## C. 剧情封面 404（17 张）

**现象**：活动卡封面 404。

**根因**：改完剧情数据后没重跑 `build_story_covers.py`，`public/cover/` 里没有对应文件。
更隐蔽的一种：重跑顺序反了（先 `build_story_covers` 再 `export_web`），
`export_web` 把已选封面冲成 naive 版本，并留下未生成文件的 hash。

**处置**：`build_story_covers.py` 必须排在 `export_web.py` 之后；特殊封面用
`cg_cover_overrides.json` 指定（如 `"161": "skyontherock_cover"`）。清理 `dist/` 里不再引用的孤立封面。
规则：**改剧情 → 必须重跑封面构建，且顺序不能反**。

## D. 「冗余文件」误判

**现象**：`dist/story/<id>/index.html` 496 个，看着像冗余。

**根因**：那是 `prerender_seo.mjs` 生成的 SEO 静态页，有用。

**教训**：删除/清理批量产物前先 grep 引用（构建脚本、router、sitemap），确认无引用再动手；
拿不准就问用户。

## E. Spine 图集改名不同步

`.atlas` 第一行是图集贴图文件名，改名 `foo.png → bar.png` 时必须同步改首行，
否则查看器 / 渲染栈找不到贴图（渲染结果是一张空白或纯色）。

## F. 静态 CG 覆盖动态 CG

`export_cg_v2.py` 发现同名 `<name>.spine.png` 已存在就跳过。原因：动态 CG 的图集是零件摊平图，
直接导出会用它覆盖 `reorganize_cg.py` 渲染好的成品插画。新脚本处理 CG 时沿用这个保护。

## G. 「帘子根本不存在」的误判（c515 灰姑娘：琉璃波光）

**现象**：catalog 搜 `curtain` / `change` 只有音效 `sfx_scn_curtainopen`，
主模型 c515_00 的 30 个动画里没有任何帘子骨骼/贴图，于是结论是「视觉资源没导出，做不了」。

**根因**：立绘是**三层 Spine 叠加**，FG 帘子层在 dp 池 `spinestandingprefabgroup` 的
`00_decadent` prefab bundle 里，上游只导出主模型。三层各有 26 个同名动画，
切形态时同步播 `expression_0`（5.60s）/ `expression_0_alt`（2.00s）。

**处置**：写 `extract_layered_spine.py` 自动定位 decadent prefab 并抽 FG/BG；
`web/src/data.ts` 的 `LAYERED_MODELS` 登记后，`SpinePlayer` 的 `layerNames` 自动三層同步。
细节见 `layered-spine.md`。

**教训**：搜不到 ≠ 不存在。立绘相关的额外图层优先去 `*_decadent` prefab 找（规则 8）。

## H. 版本更新只导了一半（2026-12-03）

**现象**：新活动 A.C.P.U.! HO HO HOLD IT! 的 CG 已经在站点上了，但剧情文本还是上一版，
剧情列表里搜不到新活动。

**根因**：前一轮只跑了 CG 链路（`export_cg_v2` → `build_images` → `export_cg`），
没跑文本链路（`export_rest` → `build_db` → `export_story` → `export_web`）。
两条链共用 `nikke.db`，但入口是分开的，没有任何机制提醒「你少跑了一半」。

**处置**：按 `SKILL.md` 的「版本更新日：全链路」整段跑；`verify.py` 的单元数是最快的交叉校验
（活动单元数没涨就是文本没进去）。判断哪些是新增用 CreationTime（见 `pitfalls.md` §四）。

**教训**：CG 齐了不代表版本更新做完了。**文本与 CG 是两条独立的链**，都要走 `nikke.db` 才算接上。

## I. 国服中配的时间轴全歪

**现象**：中文语音雪碧图里，每条开头带上上一句的尾音，末尾被掐。

**根因**：国服语音混用 44.1k 与 48k 采样率，ffmpeg 的 concat demuxer 不逐段重采样，
混采样率会把后面所有分段的时间轴推歪。

**处置**：`normalize_wav()` 统一转 48k / 单声道 / 16bit，时长按实际采样数算（不信 `AudioClip.m_Length`）。
Python 3.13 没有 `audioop`，用 numpy 实现。详见 `cn-voice.md`。

## J. 杂项速查

- 客户端缺 sequence region 的模型（如 `EventScene_Chap_22_06`）加载不了骨架，只有图集与 atlas/skel——
  已知缺口，不要浪费时间排查。
- `EventScene_icedragonsaga_*` 有 17 个差分在客户端只有 SD 没有 HD，索引按「近似」标注。
- 影像/过场 mp4 未纳入工程；`ScenarioMovieTable` 里有 CDN 地址，需要时单独拉。
- 老角色在 `CharacterTable.mpk` 表尾用旧 schema（字符串 tag `-25/-23`），新角色 `-26/-24`，
  同一条解析路径兼容。
- 存档判断类问题与本工程无关（参考另一工程 cbjq-re：判定走服务器 gid 属性，不是本地 sav）。

## K. 活动首页背景板：把某一层放大了当成「第二扇窗」

**现象**：拼活动首页背景时，画面里出现两扇窗，以为是贴图里塞了两张图。

**真相**：`main_bg_02` **只有一扇窗**。所谓「第二扇」是把 `main_bg_01`（窗外雪夜，496×512）
当独立大图铺在画面中下部造成的——它自带的 alpha 边界在合成图里看起来就像一个窗框。

**教训**：合成出现「重复结构」时，先怀疑某一层的位置/尺寸放错了，而不是认定贴图里有多个。
验证方法：把该层单独铺在纯色底上渲染一次，看边界从哪来。

**顺带两个真坑**：

1. 这个 prefab 的 canvas 下没有 `board_camera` 的取景变换，`render_ui_prefab.py` 拿到的 box
   全是世界空间负数（-1600 级），输出纯白。**不是 render 脚本坏了**——先看 `layout.json`
   的 box 范围。
2. 窗框玻璃区是不透明黑，游戏里用 **RectMask** 把雪景裁进窗内；客户端不导出遮罩，
   所以「窗框叠在雪景上」这条路走不通。

**正确层序**（`scripts/compose_acpu_cg_bg.py`）：

```
bg_02  铺满当底（窗框 + 窗帘 + 木地板 + 窗外星空）
bg_04  右侧圣诞树
bg_01  ImageChops.screen 混合当飘雪 —— 只取亮部，暗部不压暗底图
chr_02 水手服小人
```

`screen` 是关键：直接覆盖会压暗底图并露出 bg_01 自己的边缘。

**坐标反推技巧**：prefab 的 RectTransform 不可信时，找同一角色的**静态替身**对**动态模型 bounds**：
`img_chr_k_glow` 537×979 @(-185,-29) vs `_02_quiry` bounds 1490×2503 @x-1268 ——
宽高比分别 2.775 / 2.557，取均值 2.67 就是 UI→世界的缩放，原点随之解出（≈ -29, 1151）。
两个角色互相校验能把误差压到 2% 以内。

## L. 多模型合成的场景 = 一张 CG，别当图集页

**背景**：活动首页那种「多角色 + 背景叠在一起」的画面，客户端里是多个 Spine 模型 + 若干
UI 贴图在运行时合成。站点的 `CgSceneStage` 按人工布局（`cg_scene_layout.json`）复现它，
宿主是其中一个模型的 CG 条目（如 `EventScene_acpuhohoholdit_02_quiry`）。

### 三个容易做错的地方

**1. 合成出来的条目不是「图集页素材」，是独立作品**

它的 manifest 尺寸是图集页的 2048²，实际作品是布局画布尺寸（1080²）；
它也没有剧情链接（剧情里引用的是那一帧的静态插画）。

用 `build/cg_overrides.json` 覆盖，`export_cg.py` 读取，**只改 cg_index.json，不动数据库**：

```json
"EventScene_acpuhohoholdit_02_quiry": {
  "w": 1080, "h": 1080,
  "storyFrom": "EventScene_acpuhohoholdit_02_1",
  "role": "scene",
  "imgHash": "2fc2084e43596ed1"
}
```

- `storyFrom` 复制另一条的 links（供「N 处剧情」计数与跳转）
- `role: scene` → `g=1`，查看器标签显示「动态场景」
- `imgHash` → 顶掉零件摊平图的 hash，图鉴缩略图才显示合成后的画面
  （三档图要自己生成：`public/img/{s,m,l}/<hash>.webp`，400/900/1080，
  hash 用 `md5('scene:<CG名>')[:16]`）

**2. 拼装用的部件模型要「完全隐藏」，不是「并入某集」**

`cg_merges.json` 里两种语义差别很大：

| 位置 | 图鉴/目录/搜索 | 所属集的「相似画集」 | 直接 URL |
|---|---|---|---|
| `MANUAL` 的成员 | 不显示 | **显示** | 可访问 |
| `_hidden` | 不显示 | 不显示 | 可访问 |

部件模型（`_02_bready` 这种透明底单人）属于后者。
实现上 `coverOf` / `setMembersOf` 必须跳过 `_` 开头的键，否则会把 `_hidden` 当成封面名；
`export_cg.py` 的 `load_merge_groups` 同理。

`gen_cg_merges.mjs` 的 `DROP` 集合也要记得加：历史 cg_merges.json 里的旧人工条目会被
`kept` 原样保留，光改 `MANUAL` 删不掉。

**3. 导出必须用 captureFrame，不能直接 drawImage(canvas)**

把 WebGL 的 `<canvas>` 当图片 `drawImage` 到合成画布，**拿到的是空白** —— drawing buffer
在两次绘制之间就被清掉了。第一次导出时四个角色只出来两个静态的，两个 Spine 全空。

正确做法：调 controller 的 `captureFrame(cb)`，让播放器在它自己那一帧导出 dataURL，
再拿回来当普通图片贴。

### 前端两个坑

- **「两个分开缩放」**：`.cv-scene` 只盖住静态层，滚轮/拖拽仍落在被盖住的 `.cv-still`
  上。修法：场景模式下给静态层加 `behind`（已有类：`opacity:0; pointer-events:none`），
  由 `CgSceneStage` 自己维护 `view={s,tx,ty}`，并把 `.cgscene-spine`/canvas/img 全设
  `pointer-events: none`。
- **`.cv-scene` 的 z-index 不能 ≥ 5**：`.cv-stage-top` 是 5，被压住后左上角的
  目录/信息按钮点不到，现象是「功能少了一块」。用 3（盖住静态层 1、单模型层 2 即可）。

## M. 小游戏过场图：没有台词 CG 标记也要归进活动

在 `dp` 池的 `icons-event-91_<活动>(hd)` 里，除了活动图标还常塞着一套 Q 版漫画过场
（`mechapatroldrift_cutscene_01~09`，512² RGBA）。它们**不在任何台词的 CG 转场标记里**，
所以 `build_db.py` 不会生成 `cg_links`，入库后图鉴会把它们丢进「未关联剧情」兜底组。

**让它进活动组的办法**：`build/cg_overrides.json` 的 `storyTo`，填小游戏剧情单元的 ID：

```json
"mechapatroldrift_cutscene_01": { "storyTo": 163 }
```

`export_cg.py` 会人工写一条 link（含四语回填），**只改 cg_index.json，不动数据库**。

**代码位置有个坑**：`storyTo` 的处理块必须夹在 `cg_overrides` 加载之后、
`manifest = json.load(...)` 之前。如果插在 `print(f"有关联的 CG...")` 前面，
会 `UnboundLocalError: cannot access local variable 'cg_overrides'`
—— 那个 print 在 overrides 定义之前执行。

**完整入库链**（少一步都会在图鉴里看不到）：

```
cp 过场图 → CG/01_活动剧情CG/<活动slug>/
python build/build_images.py          # 三档 webp + manifest
python build/build_db.py --only=cg    # cg_assets 表
python build/export_cg.py             # cg_index.json
python build/export_web.py            # 聚合统计
npm run build                          # dist（含预渲染详情页）
```

目录路径决定 `category` 和 `sub`（`build_images.py` 按 `CG/<category>/<sub>/<file>.png` 拆），
放对目录就等于归到了活动。

## N. 台词 0 / 异常少：说话人 id 短于 token 正则下限（2026-12-04）

**症状**：换装角色的「剧情台词」为 0（莱伊 13 / 思凯 53 / 贝伊 140 / 席兹 0 /
D：杀手妻子 0），本体形态台词在剧情里 speaker 全 NULL。用户逐个报告后深挖，
发现是**系统性**问题而非个案。

**根因（两层）**：
1. `export_rest.py` / `export_mainstory.py` 的 `TOKEN = [ -~]{4,}`——3 字符说话人 id
   （rei/ziz/bay/sky/d_w/lev…）不在 token 流里，本体形态台词 speaker/portrait 全 NULL。
   个人剧情主角行只有 speaker 一个 token（自己的故事里没有自己的立绘），所以主角台词全灭。
2. 1~2 字符 id（d=D/k=K/mc=主持人/eh=E.H.）正则永远看不见，且不能降 {2,}/{1,}
   （二进制噪音淹没 token 流，单字节 `d` 遍地都是 → 全场台词误归 D）。

**修复**：TOKEN 统一 `{3,}`（text_clean.py）；1~2 字符 id 走 MPK 字段定界合成
`[tag=-(len)-1 int32][len u32][content]`（`text_clean.iter_tokens`，只命中孤立字段）。
首版漏了 len 字段（字段头是 8 字节不是 4）导致扫描恒空——**MPK 字段头永远 tag+len+content**。

**结果**：莱伊 13→2,135、思凯 53→1,423、贝伊 140→2,017、席兹 0→850、D 4→1,281、
K 0→1,645、D：杀手妻子 0→1,798。全站有 speaker 台词 400,431/486,438（82.3%）。

**流程教训**：改完 TOKEN 全链路重跑（export_mainstory → export_rest → export_orphans →
build_db → export_story → export_story_sms → export_web），先做 id→bucket 快照比对
（678 单元零漂移）；换装/身份的台词归属走 `ScenarioCharacterSettingTable`
（详见 story-and-cg.md §1 说话人提取）。
