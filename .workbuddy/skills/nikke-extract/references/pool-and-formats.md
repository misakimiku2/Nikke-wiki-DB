# 资源池与二进制格式

全部结论从本机客户端实测得出（2026-11 ~ 2026-12，客户端版本 qa-261203-12b / 588579）。

## 1. 资源池布局

```
<NIKKE_PATCH>/                        = F:/NIKKE/Unity/com_proximabeta_NIKKE/com.shiftup.patch
  core/ dp/ en/ ja/ ko/ fd/ saus/     资源池（每个池独立）
    catalog.ndb                       NKDB 加密的 SQLite 清单
    chunk/store.cdb                   CBLB 容器，真实字节（zstd 帧）
    chunk/store.cdb.idx               CIDX 索引
```

| 池 | 典型内容 |
|---|---|
| `core` | 静态 CG（`eventscene_*`）、动态 CG（`spineeventscenesgroup`）、技能 cut-in（`livewallpaperprefabs` / `spotskillcutscene`）、活动 UI（`eventui-*`）、动态壁纸 |
| `dp` | 角色立绘（`spinestandingcharactergroup(hd)`）、**分层立绘的 BG/FG（`spinestandingprefabgroup` 的 `*_decadent`）**、战斗姿态、UI 图标（`icons-*`）、珍藏品图标 |
| `en` / `ja` / `ko` | 各语言语音（AudioClip 名 = 语音 ID） |
| `saus` | 中文文本本地化 NKDB（`Locale_*` SQLite） |

## 2. NKDB 容器（catalog.ndb、台词库 .dec、*.lsc/*.cat/*.db）

```
头 32 字节:
  "NKDB" | version:u32 BE | aesKey:16B | segmentSize:u32 BE | segmentCount:u32 BE
随后 (segmentCount+1) 个大端偏移，每个 4 或 5 字节
  （seg_size * seg_count > 0xFFFFFFFF 时取 5 字节）
每段 = data[offsets[i] .. offsets[i+1]]
  解密: AES-128-OFB(key, iv = int32le(i) + int32le(offset & 0xFFFFFFFF) + 8 零字节)
        手写 OFB：ECB 加密 IV 得 keystream，循环异或
  解压: zlib
```

实现见 `scripts/nkdb.py`（约 40 行，无外部状态）。解密产物是 **SQLite**。

台词库文件名是 md5 风格（如 `4f4bdc30e957b0f8157a2ec7b399f545.dec` = `Locale_MainScenario`），
由 `decrypt_nkdb_batch.py` 批量刷新，同名覆盖。**文件名每次更新都会变**，所以下游脚本
一律走 `locale_db.py` 按表名动态定位，不要硬编码 hash。

## 3. catalog（manifest）表结构

| 表 | 列 | 用途 |
|---|---|---|
| `files_chunktype` | `file_id, key` | 资源名（key 含完整 bundle 路径与 40 位 hex 后缀） |
| `chunk_file_map` | `chunk_id, file_id, file_offset` | **权威拼接顺序**：同 file_id 按 file_offset 升序 |
| `chunks` | `chunk_id, hash:16B, original_size, compressed_size, pak_id, pak_offset` | hash 用于到 CIDX 查物理位置 |

```sql
-- 找资源
select file_id, key from files_chunktype where lower(key) like '%<子串>%';
-- 某资源的 chunk 顺序
select m.file_offset, k.hash, k.original_size
from chunk_file_map m join chunks k on k.chunk_id = m.chunk_id
where m.file_id = ? order by m.file_offset;
```

## 4. CIDX（store.cdb.idx）

- 头 16 字节，偏移 8 处的 u32 = 记录数 `n`
- 记录区从 16 开始，每条 **28 字节**：`hash:12B + offset:u32 + segment:u32 + size:u32 + crc:u32`
- 关联：`chunks.hash[4:16]`（后 12 字节）== CIDX 的 hash12
- **物理偏移 = segment * 4 GiB + offset**

## 5. CBLB（store.cdb）

256 字节头，其后是紧排的 zstd 帧，一帧一个 chunk。读取 = `seek(物理偏移)` → 读 size 字节
→ zstd 解压 → 按 `file_offset` 回填到 bundle 缓冲区。

校验：完整 bundle 以 `UnityFS` 开头；`missing > 0` 表示有 chunk 对不上（版本变更 / 池子没下全），
**必须放弃本次导出**，不要硬着头皮写半截文件。

## 6. bundle 内的对象形态（UnityPy 1.25）

| bundle 家族 | 内容 |
|---|---|
| 静态 CG（`eventscene_`） | `Texture2D EventScene_*`（成品图，直接 `.image` 存 PNG） |
| 动态 CG（`spineeventscenesgroup`） | `Texture2D <name>`（图集贴图）+ `TextAsset <name>.atlas/.skel`（Spine 4.1.x 二进制骨架） |
| 技能 cut-in | 同上，另可能含 `fx_*` 特效图集、`*_bg` 场景贴图、`*_bg_atlas` 多场景拼图（2×2 象限） |
| 活动 UI（`eventui-*`） | `GameObject/RectTransform` 层级 + `Sprite`/`Texture2D` + `MonoBehaviour`(Image/RawImage) + PlayableDirector/AnimationClip（Timeline） |
| 角色立绘（dp `spinestandingcharactergroup(hd)`） | Spine 三件套，透明底渲染 2048² |
| **分层立绘**（dp `spinestandingprefabgroup` 的 `*_decadent`） | 主模型之外的 `*_bg` / `*_fg` 两套独立 Spine，见 `layered-spine.md` |

注意：

- `Texture2D.m_Name` 不含扩展名；`TextAsset.m_Script` 可能是 `str`（surrogateescape）或 `bytes`。
- 大贴图 `min(w,h) >= 512` 才当插画；小于的多是图标 / 分块 / 粒子板。
- Timeline 动画数据在 `AnimationClip.m_MuscleClip.m_Clip.data.m_StreamedClip`（位压缩流），
  dense clip 通常为空。**Timeline 只驱动组节点**，贴图/部件刚性跟随父节点，不适合逐层重放（见 `cases.md` A）。

## 7. StaticData.pack（静态表）

`%LOCALAPPDATA%/Temp/com_proximabeta/NIKKE/StaticData.pack`，三层：

```
key1 = PBKDF2-HMAC-SHA256(PASSWORD, salt1, 10000, 32)
key2 = PBKDF2-HMAC-SHA256(PASSWORD, salt2, 10000, 32)   # PASSWORD 内嵌于 decrypt.py
外层: AES-128-CBC(key2[:16], iv=key2[16:32])  → ZIP，entry "data"（新版多一个 "sign"）
内层: AES-CTR (key1[:16], counter 初始 = key1[16:32]，大端递增) → StaticData.zip
解包: *.mpk / *.csv（约 9900 张）→ staticdata/
```

### salt 每版本会变，不要从磁盘缓存里找

`data_raw/_salt1.bin` / `_salt2.bin` 只对产出它们的那一版有效。游戏更新后旧 salt 直接解不出
（症状：`layer1 head` 是随机字节、`BadZipFile`）。salt 随 `ResStaticDataPackInfo` 下发，**在线取**：

```
POST https://global-lobby.nikke-kr.com/v1/get-static-data-pack-info-mpk
     Accept / Content-Type: application/octet-stream+protobuf，body 空
→ protobuf，实测字段：
   1 = url      pack 的 CDN 地址（prdenv/<env>/.../<version>/<build>/mpk/）
   2 = size     pack 字节数（与 %TEMP% 缓存比对，命中就不必重复下载）
   3 = token    未使用
   4 = salt1    **内层** AES-CTR 的 PBKDF2 salt
   5 = salt2    **外层** AES-CBC 的 PBKDF2 salt
   6 = path     data/<version>/<build>
```

字段顺序和 NikkeTools 的 `ResStaticDataPackInfo` 不完全一致：外层用 field 5、内层用 field 4，
用错的表现是「外层解得出 ZIP、内层解出来乱码」（`final[:2] != b"PK"`）。

**中国大陆网络的三个坑**（`fetch_staticdata.py` 已内置处理）：

1. `global-lobby.nikke-kr.com` 被 DNS 黑洞成 `black.nikke-kr.com → 0.0.1`，用海外 DoH 取真实 IP。
2. 接口只开 **TLS1.1**，Windows schannel（curl 8.x 默认）握手 `server closed abruptly`，
   必须用 Python OpenSSL：`minimum_version = maximum_version = TLSv1_1` + `set_ciphers("ALL:@SECLEVEL=0")`。
3. 国内出口即使 IP 正确也返回 **HTTP 567 + 腾讯云备案拦截页**（7 KB HTML），必须走海外代理。

### mpk 表的两种形态

- **定长表**：`4B 记录数 + 每条 N 字节`，常见首字节 flag `0x09`。已知布局：
  - `CharacterStatTable.mpk`：41B/条 = `1B flag + 10×int32`，`[0]组合ID [1]模板键 [2]等级 [3]HP [5]ATK [6]DEF`
  - `ItemHarmonyCubeLevelTable.mpk`：79B/条（18 魔方 × 15 级）
  - `FavoriteItemLevelTable.mpk`：62B/条（off 1=rowid, 5=fid, 13=等级, 26=ATK, 35=DEF, 44=HP）
- **变长表**：字段流 = `tag:int32`（负值 = 字符串字段：`uint32 长度 + utf-8`，旧 schema `-25/-23`、
  新 schema `-26/-24`）+ `int32 值`。定位记录常用技巧：正则搜 `Locale_Xxx:(\w+)_name` 的字节串，
  向前回溯 8 字节取 tag 确认。

### 剧情文本链路

```
ScenarioDialog.Group.csv（主线组顺序）/ EventScenarioDialog.Group.csv（活动）
  → ScenarioDialogTable.<group>.mpk（每行 speaker / portrait id）
  → decrypted/ 的 Locale_MainScenario / Locale_* SQLite（zh-CN 台词）
  → Locale_Character / Locale_Stage（说话人名、章节名）
```

导出前统一走 `text_clean.clean()`：`{AccountData.NickName}` → 指挥官。
分组与命名规则集中在 `event_registry.py`（活动）与 `story_registry.py`（个人/支线/外传）。

## 8. 本地化库定位（不要硬编码文件名）

```python
import locale_db
p = locale_db.find("Locale_MainScenario")     # Path | None
d = locale_db.load("Locale_System")            # {Key: zh-CN}
```

`locale_db` 扫 `decrypted/*.dec`，按**表名内容**建索引。历史教训：2026-11-19 版本刷新后
主线三个库的文件名全变了，硬编码 hash 的脚本静默失效。
