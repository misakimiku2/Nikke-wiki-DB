# 分层立绘（BG / FG）与第二形态

站点角色页默认只用 `public/spine_char/<名>/` 单个 Spine 模型。本模块处理两类扩展：

1. **第二形态切换**：把成套的变体动画（`idle_02`/`idle_alt`）抽成形态①/②按钮，
   有过渡动画（`expression_0`/`_alt`）时先播变身动画。
2. **分层立绘**：个别皮肤的立绘拆成三层 Spine（BG 场景 + 角色 + FG 前景），
   三层共用相机、切形态时同步播同名动画。

已接入站点的分层立绘：

| 主模型 | 角色 | 分层 | 内容 |
|---|---|---|---|
| `c515_00` | 灰姑娘：琉璃波光 | bg + fg | BG 更衣室（镜子/衣架/植物）、**FG 顶部圆形导轨帘子** |
| `c280_02` | 罗珊娜：纱隐牡丹 | bg | 钢琴 / 屏风 / 黑猫，纯背景层（只有 `bg_idle`） |
| `c017_01` | 阿妮斯：超级巨星 星光 | bg | 舞台霓虹字牌 / 灯效 |
| `c017_02` | 阿妮斯：超级巨星 T.T. STAR | bg | 舞台阶梯 / 购物袋 |
| `c019_01` | 玛丽安：女王 最后的爱恋 | bg | 婚礼拱门 / 蓝玫瑰 / 光幕 |
| `c262_01` | 莉贝雷利奥 梦境湖 | bg | 水面 / 水母 / 白色长椅 |
| `c471_01` | 白雪公主：重型武装 垂泪之日 | bg | 棺椁 / 烛台 / 百合 |
| `c513_03` | 小美人鱼 珍珠贝公主 | bg + fg | 海底贝壳场景、FG 气泡 / 花瓣 |
| `c580_01` | 潘托姆 圣洁怪盗 | bg | 月亮 / 怪盗剪影 |

**怎么找「缺背景」的皮肤**：`costume_texts.json` 的 `desc` 含「通过时装抽取获得」的就是转盘皮肤，
再与 `extract_layered_spine.py --list` 的候选取交集，交集里没登记进 `LAYERED_MODELS` 的
就是「游戏里有背景层、站点没接」。2026-12 盘点：38 个转盘皮肤中只有上表 7 个带 decadent 背景层，
其余是单层立绘补不了；`c515_00` 同样是转盘皮肤并已接入。活动 / PASS 皮肤另有 16 个带层
（`c034_00 c103_00 c105_00 c223_02 c441_00 c450_03 c451_03 c511_03 c582_01 c600_00
c601_00 c870_02 c871_00 c871_01 c871_02 c872_00`），目前按需求只接转盘皮肤。

## 一、定位：catalog 里搜不到 ≠ 不存在

**症状**：想找某个演出特效（如更衣帘），在 catalog 里用 `curtain` / `change` / `transition`
搜只出来音效（`sfx_scn_curtainopen`），于是误判「视觉资源没导出、做不了」。

**真相**：额外图层**不在 `spine/standing/` 或 `spineeventscenesgroup` 里**，而在 dp 池
`spinestandingprefabgroup` 的 `*_decadent` prefab bundle 里。上游 `export_char_standing.py`
只按 `spinestandingcharactergroup(hd)` 取主模型，完全不碰 prefab bundle。

正确排查顺序：

1. catalog 搜关键词只有音效 → **不要下结论**，去翻 prefab bundle 的对象结构。
2. 定位：`key like '%spinestandingprefabgroup%spine/standing/<cid>/<variant>_decadent%'`。
   注意 `(hd)` 在 key **前半段**（`spinestandingprefabgroup(hd)_assets_...`），
   SQL pattern 里别把 `%hd%` 写到末尾，会匹配不到。
3. `export_cg_v2.rebuild()` 重组 → `UnityPy.load()` → 遍历：
   - `TextAsset` 名形如 `<名>_fg.atlas` / `<名>_fg.skel` / `<名>_bg.*`
   - `Texture2D` 名形如 `<名>_fg` / `<名>_bg`，`read().image` 取图
4. **验证层内容**：atlas 的 region 名能直接看出是什么。c515 FG 含
   `s1_curtain_open1~8` + `s2_curtain_close1~17`（帘子），BG 含 `bg1/bg2/bg_grass`。
   不要只凭「有 FG 层」就认定是目标特效——c513/c582/c870 也有 FG atlas，但内容是别的特效，
   **全库只有 c515 的 FG 含 curtain**。

### 立绘三层结构（c515 实测）

| 层 | 资源 | 内容 | 骨骼/贴图 |
|---|---|---|---|
| Main | `spine_char/c515_00` | 角色本体换装 | 403 / 372 |
| BG | `spine_layer/c515_00_bg` | 更衣室场景 | 108 / 70 |
| FG | `spine_layer/c515_00_fg` | 浴帘 + 灯光 | 38 / 24 |

三层各有 26 个**同名**动画（`expression_0` 5.60s / `expression_0_alt` 2.00s 等），
切形态时同步播放。贴图几乎不重叠 → 叠加渲染不会互相覆盖。

## 二、提取

```bash
# 列出所有含 decadent prefab 的皮肤（不代表一定有 FG/BG 层）
python <skill>/scripts/extract_layered_spine.py --list

# 扫描某皮肤的层，不写盘
python <skill>/scripts/extract_layered_spine.py c515_00 --scan

# 正式提取到 public/spine_layer/
python <skill>/scripts/extract_layered_spine.py c515_00

# 批量扫全部候选，找出谁真有层（27 个候选，逐个约 10~20 秒）
for s in $(python <skill>/scripts/extract_layered_spine.py --list | tail -1 | tr ',' ' '); do
  echo "== $s"; python <skill>/scripts/extract_layered_spine.py "$s" --scan
done
```

2026-12 实测 `--list` 共 27 个候选：`c017_01 c017_02 c019_01 c034_00 c103_00 c105_00 c223_02
c262_01 c280_02 c441_00 c450_03 c451_03 c471_01 c472_00 c511_03 c513_03 c515_00 c580_01
c582_01 c600_00 c601_00 c870_02 c871_00 c871_01 c871_02 c872_00`。**有 prefab ≠ 有层**，
必须逐个 `--scan` 确认（c280_02 只有 bg，无 fg）。

> 手工探索时期留了一份 c515 的完整参考包：`C:/Users/Miku/c515_export/`
> （`01_官方立绘` … `10_前景帘子FG_背景BG_★关键`，含 `找到帘子了_说明.txt`）。
> 里面记录了「先误判帘子不存在、后来在 decadent prefab 里找到」的全过程与贴图名清单，
> 排查同类问题时可直接对照。该目录是历史产物，换机器可能不存在，别写进脚本依赖。

脚本会：从 dp 池找 decadent prefab → 取 `*_fg`/`*_bg` 的 atlas/skel/贴图 → PNG 转无损 WebP
→ atlas 首行改名 `.webp` → 打印 region 概览。产物写 `public/spine_layer/<名>_fg/`、`<名>_bg/`
（素材被 gitignore，不入库）。

脚本路径解析是「`NIKKE_EXTRACT` 环境变量 > 同级 `nikke_extract` 目录 > 向上回溯」，
换机器时设环境变量即可。

## 三、atlas 转换的两个要点

1. **atlas 首行的图片名必须同步改成 `.webp`**，否则播放器 fetch 404。
   `pma:true` 原样保留，**不要二次预乘 alpha**——半透明层会变灰（腮红变褐、发光变灰斑）。
2. **atlas 空行会让整层静默失效**。部分新皮肤的原始 atlas 在每个元素之间多一个空行
   （`页名\n\nsize:...\n\nfilter:...\n\nregion\n\nbounds:...`），spine runtime 把页头后的
   空行当成新页开头，解析成 **178 页 / 0 region**，背景层所有 mesh attachment 都找不到 region，
   整层不渲染。现象是「桌子/屏风/背景消失」，控制台只有一条
   `Region not found in atlas: bg (mesh attachment: bg)`。

   修复：`"\n".join(l.strip() for l in text.splitlines() if l.strip())`。脚本存盘时已自动压平，
   手工导出务必检查。快速自查（Node，无需浏览器）：用 `@esotericsoftware/spine-webgl` 的
   `new TextureAtlas(text, stub)` + `new SkeletonBinary().readSkeletonData(bytes)`，
   正常应有 `pages=1`、`regions>0`；报 `Region not found` 就是格式问题。

   > **别把 `fs.readFileSync` 的 Buffer 直接交给 `readSkeletonData`**：小于 8KB 的 skel
   > 会落在 Node 的共享缓冲区池里（`byteOffset ≠ 0`），spine-core 内部按整池起点建
   > `DataView`，会随机报 `boneData cannot be null`、版本号读成乱码。这是假故障，
   > 资源本身没坏；解析前先 `new Uint8Array(fs.readFileSync(p))` 拷一份。

## 四、网页接入

1. `web/src/data.ts` 的 `LAYERED_MODELS` 登记主模型 → 层名映射：

```ts
const LAYERED_MODELS: Record<string, { bg?: string; fg?: string }> = {
  c515_00: { bg: 'c515_00_bg', fg: 'c515_00_fg' },
  c280_02: { bg: 'c280_02_bg' },
}
```

2. `SpinePlayer` 已内置多图层（`layerNames` prop）：加载额外层、`setAnim`/`seek`/调速同步广播、
   按 z 序绘制、共用相机取景。`CharacterDetail` 传 `layerNames={layerConfigFor(current)}`，
   新角色自动生效，不用改组件。
3. **纯背景层**（只有 `bg_idle`，与主模型无同名动画）：同步广播永远不命中，会停在 setup pose。
   SpinePlayer 自动识别并固定循环它的 `bg_idle`（`fixedAnim`），猫/帘子等小件持续动，无需配置。

### 取景对齐是核心

三层是三套**独立的小骨架**，但共用同一游戏坐标系，**只要用同一个相机取景就能对齐，
不需要任何校准/偏移**（实测严丝合缝）。

- 用主模型的 `skeleton.getBounds(offset, size, [])` 算包围盒（offset/size 必须是 `spine.Vector2`，
  第三参传 `[]` 不是 null）。
- `fitScale = min(W/bw, H/bh)`，contain 不留 padding，才能和外层独立背景严格同框。
- camera 用 iife 版 API：`cam.position.set(cx,cy,0)`、`cam.viewportWidth = W/z`、
  `cam.viewportHeight = H/z`、`cam.update()`。**不是** `setZoom()/setViewport()`（别的版本才有）。
- 绘制顺序：BG(z=-1) → main → FG(z=+1)，每层各自 `state.apply` + `updateWorldTransform`。

### 同步广播（漏一个就穿帮）

- `setAnim` / `seek` / `setSpeed` 都要同步到额外层；额外层没有同名动画时跳过
  （FG 没有纯 `idle`，待机时停在 setup pose 是对的）。
- 播放循环里 `if (playing)` 同时 `state.update(dt)` 所有层的 state。
- 一次性过渡动画的「播完切目标」只看主层 `track.isComplete()`；触发 `setAnim(follow)`
  时会自动广播到额外层。
- 额外层加载失败要降级成单层，不能让整个播放器报错。

## 五、第二形态判定

### 数据规律

第二形态动画是同一批表情的双版本：`idle/idle_02`、`angry/angry_alt`、`idle/idle_blue`…
后缀不统一（`_02`/`_alt`/`_blue`/`_2`），**同一模型内部还会混用**
（桃乐丝 c233 的 idle 变体叫 `idle_alt`，angry 变体却叫 `angry_02`）。

判定规则（`web/src/data.ts` 的 `detectFormVariants`）：

- 变体名去掉一个后缀得「纯基础名」且基础名存在 → 配对；**禁止链式**
  （灰姑娘 c511 有 `idle_blue` 又有 `idle_blue_02`，后者不能再当形态②）。
- 有**双向过渡动画** `expression_0` + `expression_0_alt` → 直接认定有形态，
  即使只有 1 对变体（拉普拉斯 c100 只有 idle_alt，但有完整变身动画）。
- 否则要求 ≥3 对变体且含 idle 变体。

### 已知假阳性（`FORM_FALSE_POSITIVES`）

- c402/c403 坎西：`expression_0` 是 `action` 的**逐帧副本**（附件 100% 相同），不是变身动画。
- c470 小红帽：`expression_0` 把 `images_1/images_2` 分层差分图叠上去做「红眼」，
  没有 idle 变体；切到形态②后点别的动画会弹回形态①。

### 潘托姆 c580 特例

第二形态只摘面具/换眼镜（附件差异仅 3 个），确实是形态，别按换装强度筛掉。
圣洁怪盗皮肤 `c580_01` 切形态②的默认落点必须是 **`idle_alt`** 而非 `idle_02`
（`ex1_leg` 等形态②附件在 idle_alt 里，是变身动画末帧；落 idle_02 会跳帧）。

## 六、多角色动态 CG（同一坐标系里的数个独立模型）

有些活动 CG 不是「一张图拆层」，而是**几个独立的角色 Spine 模型叠在同一世界坐标里**同步播 idle。
A.C.P.U.! HO HO HOLD IT! 的两个场景就是：

| 场景 | 主模型 | 额外层 | 说明 |
|---|---|---|---|
| `_02` | `EventScene_acpuhohoholdit_02_quiry`（基里） | `_02_bready`（布蕾德） | 基里在左、布蕾德在中右 |
| `_03` | `_03_kiri` | `_03_rosanna` | 下半活动，构图待截 |

**怎么认出来**：每个模型只有 **1 条 `idle` 动画**、时长一致（`_02` 两个都是 2.67s），
骨骼前缀是角色名（`bready_root`/`bready1..22`、`k_arm_*`）。对比 `_01`/`_09` 那种
完整场景模型：含 `bg_0` / `bg_effect_*` 背景骨骼、动画几十条。

确认坐标系是否一致（决定能不能直接叠加，不用配偏移）：

```js
// 在 web/ 下跑（spine-core 4.1 的 TextureAtlas 不接收 textureLoader，要手动挂 page.texture）
const atlas = new TextureAtlas(fs.readFileSync(`${n}.atlas`, 'utf8'))
for (const p of atlas.pages)
  p.texture = { getImage: () => ({ width: p.width, height: p.height }), setFilters() {}, setWraps() {} }
const d = new SkeletonBinary(new AtlasAttachmentLoader(atlas)).readSkeletonData(skelBytes)
console.log(d.x, d.y, d.width, d.height, d.animations.map(a => a.name))
```

`_02_quiry` bounds x≈-1268、`_02_bready` x≈-80 —— **两者在同一坐标系**，直接叠加就是游戏里的位置，
不需要任何 offset。如果两个 bounds 都以自身为中心（x 都从 0 起），那才需要按截图配偏移。

**接入步骤**（已实现，新 CG 照抄）：

1. 主模型留在 `public/spine/<name>/`（`build_spine_models.py` 常规产出）。
2. 其余角色模型**复制**一份到 `public/spine_layer/<name>/`（`SpinePlayer` 的层目录约定是
   `spine_layer`，`layerNames` 不会去 `spine/` 找）。
3. `web/src/pages/CgView.tsx` 的 `CG_LAYERS` 登记：`{ 主模型: { fg: '额外层' } }`。
4. 同一个组件传 `fitLayers`（本轮为 `SpinePlayer` 新增的 prop）：
   默认取景只按主模型的包围盒 fit，`_02` 会因此把布蕾德整块切出画面；
   `fitLayers` 把额外层的 bounds 一起并进取景框。

注意这层关系**不是** `LAYERED_MODELS`（那个是角色页立绘，按皮肤代号 → bg/fg，走
`layerConfigFor`）；CG 的组合播放在 `CG_LAYERS`，两者互不影响。

## 七、新增分层角色的完整清单

1. `extract_layered_spine.py <skin> --scan` 看有没有 FG/BG 层，**看 region 名确认内容**。
2. 有层则跑完整提取（写进 `public/spine_layer/`）。
3. `web/src/data.ts` 的 `LAYERED_MODELS` 加一条映射。
4. 确认主模型与额外层有同名动画；只有 `bg_idle` 的纯背景层不用处理。
5. 构建 + 角色页实测（深链是 `/characters/<id>`，不加 `#`；见 `pitfalls.md` §验证）。
6. 页面看不到层 → 先查 atlas 解析健康度（1 页 / >0 region），再看 `layerNames`
   是否命中当前皮肤代号（`cXXX_YY`）。

`public/` 素材不入库，CI / 换机器必须重跑提取脚本。
