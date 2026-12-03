---
name: npc-profile-writer
description: Write four-language NPC profiles from NIKKE story scripts and merge them into characters.json. Use when the user picks an NPC for a character intro or asks for 角色介绍 or 人物介绍.
---

# NPC Profile Writer

为游戏内缺少档案文本的剧情 NPC 撰写角色介绍，并接入网站角色详情页。

## 前置判断

1. 用户需要指定一个 NPC。若只给了名字，先解析出角色 ID。
2. 只处理 `character_entries.has_desc = 0` 的 NPC。若已有官方档案文本，停止并告知用户，不要覆盖。
3. 检查 `build/npc_profiles.json` 是否已有该 ID 的补充介绍。若已存在，先向用户确认是改写还是跳过。
4. 不修改 `data/nikke.db`，不覆盖游戏原有字段。介绍统一写入 `build/npc_profiles.json`。

## 流程

### 1. 定位角色并导出剧情

运行：

```powershell
python .trae/skills/npc-profile-writer/scripts/npc_context.py --name "角色名"
```

脚本会：

- 按中/英/日/韩名、code、speaker_id 模糊匹配；
- 打印候选角色及其 `has_desc`、台词数、分类覆盖；
- 唯一匹配时，把该角色出场的所有段落（含上下文）按段落边界分块导出；
- 同时导出别人提到该角色的段落；
- 生成 `manifest.txt`，列出分块、行数、首末行和分类覆盖。

如果返回多个候选，向用户确认角色 ID 后改用 `--id 9041`。如果角色有常用称号或别名，追加 `--alias`，例如：

```powershell
python .trae/skills/npc-profile-writer/scripts/npc_context.py --name "安德森" --alias "副司令"
```

别名只用于补充“他人提及”的搜索，不会改变角色定位。若某个称号可能同时指向多个角色，先不要加，读完出场段落后再决定是否补搜。

### 2. 读完剧情

先读 `manifest.txt`，再按清单顺序读完全部 `appearances_*.txt` 和 `mentions_*.txt`，不允许只读开头或抽样。

- 普通 NPC：直接分批 `Read` 全部文件。
- 重量级 NPC：按分块交给子智能体，每个子智能体只读一个文件，返回事实清单并报告首行、末行。
- 重点提取：身份、所属组织、与研究/计划的关系、关键行为、与他人的关系、动机、性格、结局去向。

### 3. 重量级 NPC

满足任一条件即按重量级处理：

- 出场段落 ≥ 15；
- 上下文总行数 ≥ 3000；
- 同时横跨 3 个以上分类（main / event / nikke / side_story / gaiden 等）。

典型角色：阿尼克、伯宁姆、安德森。

1. 先核对 manifest 的分类覆盖，确认主线、活动、个人/支线各读了多少单元，不能只读主线。
2. 每个分块单独交给一个子智能体，要求统一输出：该块涉及的身份/职务、关键行动、关系变化、立场变化、可引用台词，以及首行和末行原文。
3. 汇总成时间线，按分类回答：
   - 主线：在方舟权力结构中的位置、关键决策、与指挥官的关系；
   - 活动：补充了哪些侧面或前史；
   - 个人/支线：有哪些日常关系；
   - 提及段落：别人如何评价、畏惧或依赖这个角色。
4. 只取贯穿全剧的主干写简介：身份、职务、长期立场、核心关系、隐藏目的。不要按出场次数堆事件，也不要把某个活动的细节当成人物全貌。
5. 信息冲突时以主线最新进展为准；无法确认的设定不写。
6. 重量级 NPC 可用两段、100–140 字；只有身份和立场确实需要分开时才写第三段。

### 4. 写介绍文案

字段格式见 `build/npc_profiles.json`：

- `desc_zh`：两段，约 100–130 字。第一段写身份与主要行为，第二段写背景、动机与性格矛盾。不要写成剧情梗概。
- `desc_en`、`desc_ja`、`desc_ko`：与中文信息量对齐，不要额外加设定。
- `intro_zh`：一句能代表该角色的原文台词。如果数据库里已有正式台词引言，保留原引言，只补 `desc_*`，此时不要写 intro 字段。
- 如果原引言是占位符（如「.」）或只是身份描述、不是台词，可以显式提供 `intro_*` 覆盖；`export_web.py` 只会在 JSON 显式给出 intro 时覆盖。
- `intro_en`、`intro_ja`、`intro_ko`：必须使用游戏内官方翻译，不要机翻。用 `story_lines` 的 `text_zh` 找到对应行后，读取同一行的 `text_en`、`text_ja`、`text_ko`。

写作要求：

- 使用站内已有译名。专有名词先在 `story_lines` 里查中文原句，再取其他语言的平行翻译。
- 以身份、立场、动机为主，避免把结局、死亡、最终反转写进公开介绍。用户明确要求剧透时才写。
- 语气与现有角色档案一致：克制、信息密度高，不写“本章”“剧情中”等元叙述。
- 不编造原文没有的设定。不确定的内容删掉。

### 5. 写入并生成数据

在 `build/npc_profiles.json` 的 `items` 下按角色 ID 追加：

```json
"9041": {
  "desc_zh": "...",
  "desc_en": "...",
  "desc_ja": "...",
  "desc_ko": "...",
  "intro_zh": "...",
  "intro_en": "...",
  "intro_ja": "...",
  "intro_ko": "..."
}
```

然后运行：

```powershell
python build/export_web.py
```

`export_web.py` 只会填充为空的字段，不会覆盖官方档案。

### 6. 验证

确认 `public/data/characters.json` 中对应角色：

- `hasDesc` 为 `true`；
- `desc` 与 `intro` 已写入；
- `stats.json` 的 `charactersWithDesc` 增加。

开发服务器运行时，打开：

```text
http://localhost:5273/characters/<id>
```

检查引言、两段正文和四语切换是否正常。若没有开发服务器，至少确认 JSON 字段正确。

## 重量级 NPC 额外验收

- manifest 里每个分块都有阅读记录，且最后一个分块的末行与剧情原文一致。
- 主线、活动、个人/支线、提及段落都有自己的提炼，不能只覆盖出场最多的那一类。
- 简介写的是贯穿全剧的身份与立场，不是某一章或某个活动的剧情梗概。
- 没有把“他人提及”里的猜测、传闻或误认当成事实。
- 没有为了覆盖更多内容而把简介写长；信息密度优先于条目数量。

## 禁止事项

- 不要为已有官方介绍的 NPC 重写介绍。
- 不要修改数据库里的 `desc_zh` / `intro_zh`。
- 不要只读部分剧情就下结论。
- 不要用机翻替代游戏内官方台词翻译。
- 不要一次批量写多个 NPC，除非用户明确要求批量处理。
