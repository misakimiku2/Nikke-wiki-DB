# 通用踩坑与验证

按「你会怀疑哪里出错」组织。分层立绘专属的坑在 `layered-spine.md`，格式细节在
`pool-and-formats.md`，具体事故在 `cases.md`。

## 一、验证网页效果

### 深链直接写路径，不要加 `#`

站点用 **`BrowserRouter`**（`web/src/main.tsx`），深链是 `http://127.0.0.1:5273/cg/<CG名>`、
`http://127.0.0.1:5273/characters/515`。加 `#` 会被当成首页哈希，路由不匹配、页面停在首页，
很容易误判成「代码坏了」。（旧记录说 HashRouter 是错的，2026-12 已核对源码。）

无头浏览器验证时先 `goto` 一个能渲染的页面再跳转更稳；直接 `goto` 深链也可以，
但 dev 模式首次编译较慢，要留足 `networkidle2` 之后的等待时间。

### 无头浏览器对 React 异步数据页不可靠

`--dump-dom` / `--screenshot` 会在模型/角色数据没加载完时就抓，DOM 里角色名为空、canvas 为 0。
用 CDP（`--remote-debugging-port` + Node 内置 WebSocket）导航后 `sleep` 再 `Runtime.evaluate`。

### 不要在无头浏览器里靠真实播放等动画

无头环境 rAF 推进极慢（6 秒实时只推进 0.1 秒动画），截图看不到转场完成。
正确做法：写独立测试页，用 `state.update(t)` 直接跳到关键帧再截图
（帘子合拢约 1.5s、形态②约 5.5s），验证完删掉测试页，别带进 `dist`。

### 一张图胜过十行日志

确认多层对齐/帘子效果最快的方式：独立 HTML + iife 版 spine-webgl
（`/node_modules/@esotericsoftware/spine-webgl/dist/iife/spine-webgl.js`，全局名 `spine`），
三层同一 camera，`state.update(t)` 到指定时间截图。

## 二、导出脚本都是幂等的

`export_cg_v2.py` / `export_spine_cg.py` / `extract_layered_spine.py` 重跑时跳过已有产物，
输出里 `already_exists` / `skipped_dynamic` 是常态，不是错误。判断「本次有没有新增」
看的是这些计数和新目录，不是总耗时。

重跑会刷新**所有**产出文件的 mtime，所以 mtime 不能用来判断新旧（见 §四）。

## 三、静默失败比报错更常见

| 现象 | 真正的原因 | 怎么发现 |
|---|---|---|
| 文本里中文位置全是日文/英文 | `decrypted/` 落后于版本 | `export_rest.py` 末尾的 `key lookup misses` 统计 |
| **某角色台词 0 / 异常少** | 说话人 id 短于 token 正则下限（历史 `{4,}` 漏 3 字符、1~2 字符一直漏） | `build_names()` 里查该 id 在不在；详见 story-and-cg.md §1 说话人提取 |
| 背景层/前景层不渲染 | atlas 有空行 → 178 页 / 0 region | Node 里 `pages`/`regions` 计数 |
| 角色技能整条不出现 | `characters.json` 里 id 不对，sid 拼不出来 | 手工算 sid 与 `skill_strings` 对 |
| `char_meta` 有角色但没 element | `ELEMENT_MANUAL` 没补 | 看 `char_meta.json` 该条目 |
| 动态 CG 数量不涨 | 没跑 `build_db.py --only=cg` | `stats.animated` 停在旧数字 |
| 剧情封面 404 | 没重跑 `build_story_covers.py` | `public/cover/<hash>.webp` 不存在 |
| 导出的 CG 是空白/错位 | bundle 重建 `missing > 0` 被吞 | 重建返回值里检查 `missing` |

## 四、判断「哪些文件是本次新增」

`CG/` `其他剧情/` `staticdata/` `staging/` `public/` 全在 `.gitignore` 里，`git status` 干净得像没动过。
而重跑会改所有文件 mtime。用**创建时间**：

```powershell
Get-ChildItem "E:\test\nikke_extract\其他剧情" -Recurse -File |
  Where-Object { $_.CreationTime -gt (Get-Date "2026-12-03 23:00") } |
  Select-Object FullName, Length
```

覆盖写入的旧文件 CreationTime 不变，只有真正新建的会出现。

## 五、删东西之前先 grep 引用

`dist/story/<id>/index.html` 看着像重复文件，其实是 `prerender_seo.mjs` 生成的 SEO 页（496 个）。
**清理任何批量产物前**，先 grep 构建脚本、router、sitemap 确认无引用；拿不准就问用户。

同理：素材目录里「看起来重复」的 `.png` 与 `.spine.png` 是两个不同东西（插画 vs 图集页），
`.png` 与 `_bg.png` 也是（插画 vs 场景层）。

## 六、不要过早下「资源不存在」的结论

catalog 搜关键词只有音效，很可能因为视觉资源在别的 bundle 家族（`*_decadent` prefab、
第二个 cut-in 家族、`livewallpaper` 而非 `eventscenesgroup`）。规则 2 和规则 8 都是这么来的。

排查顺序：搜清单 → 换关键词家族 → 翻 prefab/UI bundle 的对象结构 → 最后才判定缺失，
并在 `cases.md` 记一条「确认缺失」的结论（附排查范围），避免下次重复劳动。

## 六之二、说话人 id 短于 token 正则下限（台词 0 / 异常少）

文本导出的 token 流是「连续可打印 ASCII run」，正则下限决定哪些 speaker id 能被看到：

- **3~4 字符 id 曾经整段丢失**：`TOKEN` 曾是 `{4,}`，3 字符 id（`rei`/`ziz`/`bay`/
  `sky`/`d_w`/`lev`…）不可见 → 这些角色本体形态台词 speaker/portrait 全 NULL。
  现为 `{3,}`，统一定义在 `text_clean.py`。
- **1~2 字符 id（`d`=D、`k`=K、`mc`、`eh`…）正则永远看不见**，且不能降 `{2,}/{1,}`——
  二进制噪音会把 token 流淹没（单字节 `d` 遍地都是，全场台词误归 D）。
  解法：MPK 字符串字段定界 `[tag=-(len)-1][len u32][content]`（**8 字节头**），
  `text_clean.iter_tokens(buf, short_ids)` 逐字节精确合成短 id token，
  只命中孤立字段（长 run 内不命中）。`short_field_candidates(buf)` 收集候选。
- **判定信号**：角色台词 0 / 明显偏少 + `story_lines` 里该角色相关行 speaker 为 NULL。
  修 `TOKEN`/合成后必须全链路重跑（export_mainstory → export_rest → export_orphans →
  build_db → export_story → export_story_sms → export_web），并做 id→bucket 全量比对。
- 主线（export_mainstory）与活动/个人（export_rest）是**两份独立 TOKEN 定义**，改要一起改。

## 七、环境相关

- Python 3.13 移除了 `audioop`，语音处理用 numpy 做解码/混单/重采样。
- 构建/IDE 守护进程可能持有文件句柄，导致覆盖写失败（`PermissionError`）；先关掉相关进程。
- `.atlas` 是文本，读写都要显式 `encoding="utf-8"`，Windows 默认 GBK 会毁掉 region 名。
- 大贴图存 PNG 时注意 `Image.MAX_IMAGE_PIXELS`（2048² 没问题，拼图 4096² 以上要放开限制）。
