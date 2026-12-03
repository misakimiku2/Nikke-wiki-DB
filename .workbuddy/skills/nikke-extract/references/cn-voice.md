# 国服中文语音（中配）提取

国服客户端在本工程里**只有一个用途：补中文配音**。国服后续不再单独出专属角色，
所以「国服专属角色全量导出」已经降级为历史能力（§6），日常只跑 §1 那一条命令。

## 一、一条命令

```bash
cd E:/test/nikke-web

# 全量（日/中/英/韩四语，国服中配自动带上）
python build/export_char_voices.py

# 只补某几个角色
python build/export_char_voices.py --only 102,352

# 跳过国服中配（只跑国际服三语）
python build/export_char_voices.py --no-cn
```

前置：`FFMPEG` 环境变量指向 ffmpeg.exe（`set FFMPEG=E:\test\ffmpeg\...\bin\ffmpeg.exe`），
且 `staticdata/CharacterVoiceGroupTable.mpk` 与 `decrypted/` 已是最新版本
（见 SKILL.md 的更新日链路）。国服根目录可用 `NIKKE_CN_ROOT` 覆盖，默认：

```
C:/Program Files/GAME/胜利女神：新的希望(2002017)/nikke_Data/runtime_data/saus/zh_cn
```

## 二、声音从哪来

| 源 | 位置 | 形态 | 用途 |
|---|---|---|---|
| 语音分组表 | `staticdata/CharacterVoiceGroupTable.mpk` | 变长表 | 每条语音 = 说明 key + 语音 ID + 台词 key 三连 |
| 台词文本 | `decrypted/*.dec` → `Locale_Character` | SQLite | zh-CN / ja / en / ko 文本 |
| 分类说明 | `decrypted/` → `Locale_System` | SQLite | 「在大厅点击时I」这类分类名 |
| 国际服语音 | `<patch>/{ja,en,ko}/chunk/store.cdb` | catalog + chunk | AudioClip 名就是语音 ID |
| **国服中配** | `<国服根>/ab/*.nab` | **明文 UnityFS** | 不需要 NKAB 解密，UnityPy 直接读 |
| 国服文本 | `<国服根>/../lss/Locale_Character.lss` | 明文 SQLite | 国服自己的翻译（与国际服 zh-CN 可能不一致） |

关键点：**中配在 `saus/zh_cn/ab/*.nab`，是明文**。这是整条链路最省事的地方——
不需要碰 NKAB v4、不需要国服静态表。

国服还有个 `ja/ab` 池（客户端按语音语言整池切换时才有），结构与 zh_cn 相同，脚本用它兜底。

## 三、输出与前端消费

```
public/voice/<角色id>.ogg       主雪碧图（有中配用中配，否则日语）
public/voice/<角色id>.zh.ogg    中文
public/voice/<角色id>.en.ogg    英文
public/voice/<角色id>.ko.ogg    韩文
public/data/char_voices.json    索引
```

索引按角色 → 分类 → 条目三级，每条带四语的起止秒数：

```jsonc
"102": {
  "f": "/voice/102.ogg", "fz": "/voice/102.zh.ogg",
  "fe": "/voice/102.en.ogg", "fk": "/voice/102.ko.ogg",
  "n": 42, "zc": 38, "ec": 42, "kc": 42,
  "cats": [{ "k": "lobby", "n": "大厅", "v": [
    { "id": "c102_Lobby_Touch_1", "t": "在大厅点击时I",
      "x": "中文台词", "j": "日文台词", "xe": "English", "xk": "한국어",
      "s": 0.0, "e": 2.25,       // 主轨（= 实际播放语言）
      "zs": 0.0, "ze": 2.1,      // 中文
      "es": 0.0, "ee": 2.0,      // 英文
      "ks": 0.0, "ke": 1.9 } ] } ]
}
```

**一个角色一种语言一条 ogg**，前端按 `s`/`e` 定位播放——不要改成上万个小文件，
也不要按条目单独 fetch。`zc`/`ec`/`kc` 是该语言实际有音频的条数，前端据此判断
某条能否切到该语言；**中文缺失时回退日语**，这是设计行为不是 bug。

## 四、五个必知的坑

1. **国服语音混用 44.1k 与 48k**。ffmpeg 的 concat demuxer 不逐段重采样，混采样率会把
   后面所有分段的时间轴推歪（症状：开头带上上一句、尾音被掐）。脚本的 `normalize_wav()`
   统一转 48k / 单声道 / 16bit，并用实际采样数算时长，不信任 `AudioClip.m_Length`。
   Python 3.13 移除了 `audioop`，这里用 numpy 做解码/混单/重采样。
2. **国服版本落后国际服**。按语音 ID 能对上多少提多少，`zc < n` 是常态。不要为了
   凑数去猜 ID。
3. **联动角色没有中配**。2B / 千束 / Persona 等联动，国服语音池里放的是日语原声，
   `cv_zh_cn` 也直接沿用日配声优名。`clean_cv()` 的判定：声优名与日配相同或为「暂无」
   → 视为无中配，不要生成 `.zh.ogg`。
4. **国服专属皮肤的语音套组不在国际服表里**。`CN_SKIN_SETS = ["c082_80", "c233_80", "c260_80"]`
   按本体角色同后缀条目克隆生成记录，音频仍来自国服 zh/ja 池。新增皮肤语音加进这个表。
   反例：`c010_01` 白色诺言**不要加**——实测其 42 条音频与本体拉毗逐字节相同，
   国服皮肤包只是重打包本体录音，挂上去纯属重复。判断依据就是逐字节比 md5。
5. **国服先行角色只有中文池**。`CN_FIRST_CHARS`（c8004 婴宁 / c8005 画皮）在国际服
   数据里完全不存在，主雪碧图直接用中文配音（zhOnly）。要挂到站点，必须先把角色
   加进 `public/data/char_images.json`，否则前端没有入口。

## 五、验收

```bash
# 抽一个角色看产出
ls -l public/voice/102*.ogg
python -c "
import json; d=json.load(open('public/data/char_voices.json',encoding='utf-8'))
c=d['items']['102']; print(c['n'], c['zc'], c['zc']/c['n'])"
```

`zc/n` 明显低于同批角色 → 先去国服池确认该角色是否真有中配（多半是联动或新版本，
国服还没配）。数值为 0 就该走回退逻辑，而不是继续加提取规则。

## 六、历史能力：国服专属角色全量导出（低频）

只在「需要直接读国服 cache」时才用。国际服工具链（catalog.ndb + store.cdb）在国服
完全用不上，两条链互不相干。

**国服客户端结构**（游戏根 `C:\Program Files\GAME\胜利女神：新的希望(2002017)\`）：

| 位置 | 内容 | 格式 |
|---|---|---|
| `nikke_Data/runtime_data/cache/<outer>/<哈希>` | 主资源池（3.1 万条） | NKAB v4（个别 `__info/__data` 目录是明文 UnityFS） |
| `nikke_Data/runtime_data/saus/zh_cn/ab/*.nab` | UI / 语音池 | **明文 UnityFS** |
| `nikke_Data/runtime_data/saus/saus/lss/*.lss` | 本地化表 | 明文 SQLite |
| `nikke_Data/StreamingAssets/aa/settings.json` | KeySets 密钥表 | JSON |
| `%LOCALAPPDATA%Low/com_tencent/.../com.unity.addressables/*.json` | bundle 清单 | JSON |

- **cache 的二级目录名 = bundle 名末尾 32 hex 内容哈希**，直接查即可，不需要 URL/MD5 换算。
- addressables 有 7 份 JSON 是当前版（按 mtime 挑最新 7 个，旧版会残留）；`internalIds` 里
  的 `{NK.Addressable.HostConst.XxxLoadURL}` 前缀剥离后才是相对路径。
- 国服专属角色 ID 从 8000 起（8004 婴宁 / 8005 画皮）。

**NKAB v4 头部 132 字节**：`"NKAB" + u32 ver=4` + 6×u16 混淆字段 + 32B 密钥材料 + 16B Salt
+ 64B 签名区。混淆 = 存储值 + obf，**obf 在文件末 2 字节，且这 2 字节同时是最后一块密文**。

```
tableKey = KeySets[keyVersion][keyIndex]      # 32B，来自客户端 settings.json
aesKey   = SHA256(tableKey ‖ file[0x14:0x34])
逐 16B 块: flags & (0x8000>>idx) 置位的块 AES-256-ECB 解密（无 IV、无链接）
```

掩码 idx 从 **payload 起点**按 16B 网格数。`blockCount==0` → 全文件按掩码；否则 v3 式
头/尾分区（头 `>>8` 组、尾 `&0xFF` 组，每组 256B，中间明文）。

脚本：

```bash
python nikke_extract/scripts/decrypt_nkab_cn.py --update-keysets   # 刷新密钥表
python nikke_extract/scripts/export_char_cn.py --name 婴宁          # 全量导出到 staging
python nikke_extract/scripts/export_char_cn.py --id 8005 --kinds all
```

导出后 `build/build_char_spine.py --kind stand,combat,skillcut` 自动入站。

三个坑（都验证过）：

1. **cut_scene bundle 双角色串包**：c8004 的 bundle 里同时打了 c8004 和 c8005 两份 skillcut
   TextAsset，必须按 `c<id>_00_skillcut` 前缀过滤，否则两个角色的 atlas/skel 互相覆盖。
2. **obf 双重用途**：直接 `[:-2]` 会把最后一个 Unity 数据块切掉 2 字节 → LZ4 只挂最后一块，
   前 34 块都正常，极具迷惑性。做法：整个余部先按掩码解密，再按 UnityFS 头的 size
   字段（BE i64 @payload+0x1E）裁剪。
3. **国服 StaticData.pack 的 salt 只在启动时由 lobby 下发、本地不缓存**，离线解不了。
   需要活动 CG 时的替代法：对 CG 类组（eventscene/album/memorial）解密后扫角色 ID 字节
   （`cn_saus/find_char_cg.py`），3461 个 bundle 约 5 分钟。

**结论性事实**（别重复排查）：国服活动 CG 随版本轮换被 CDN 目录移除，过期活动本地取不到；
国服 lss 里的剧情文本是全的（`cn_saus/export_cn_texts.py` 一键导出）。
