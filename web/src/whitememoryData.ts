/** WHITE MEMORY（OVER ZONE 活动小游戏）的数据层。
 *  JSON 由 nikke_extract/scripts/export_whitememory.py 从 EventTextAdventure* 六张静态表导出。 */

import type { ContentLang } from './lang'

export type WmLang = 'zh-CN' | 'en' | 'ko' | 'ja'

/** 解锁条件：ending = 看过某个结局页；item = 持有某件道具 */
export type WmCond = {
  kind: 'ending' | 'item'
  id: number
  page: number | null
  name: string
  nameKey?: string | null
  icon?: string | null
  endingIndex?: number
  hidden: boolean
}

export type WmContent = {
  no: number
  content: number
  contentName: string
  /** 中断探索用的「哨所警戒」落到的结局页（normal end 1「结束探索」） */
  quickEndPage: number
  openTime: string
  timeFlag?: number
}

export type WmLocation = {
  id: number
  content: number
  no: number
  cg: string
  nameKey: string
  name: string
  descKey: string
  desc: string
  descLines: string[]
  icon: string
  startPage: number
  /** 1 = 按开放时间解锁（活动期间逐日开放） */
  timeFlag: number
  openTime: string
  condType: number
  condValue: number
  unlock: WmCond | null
}

export type WmPage = {
  id: number
  content: number
  locationId: number
  cg: string | null
  key: string
  text: string
  lines: string[]
  tailKind: 'page' | 'ending'
  next: number | null
  /** 抵达本页授予的道具 id */
  grantItem: number | null
  choices: number[]
  ending?: { title: string; titleKey: string; hint: string; hintKey: string | null; hintLines: string[] }
  endingKind?: 'normal' | 'bad' | 'true' | 'hidden'
  endingNo?: number
  /** 结算页左上角那枚编号（视频里的「07」） */
  endingIndex?: number
}

export type WmChoice = {
  id: number
  page: number
  content: number
  key: string
  text: string
  lines: string[]
  condType: number
  condValue: number
  condHidden: boolean
  dest: number | null
  sfx: string | null
  condition: WmCond | null
}

export type WmItem = {
  id: number
  no: number
  content: number
  icon: string
  nameKey: string
  name: string
  descKey: string
  desc: string
  descLines: string[]
}

export type WmEndingRow = {
  index: number
  kind: 'normal' | 'bad' | 'true' | 'hidden'
  no: number
  id: number
  title: string
  titleKey: string
  hint: string
  cg: string
}

export type WmData = {
  version: string
  event: string
  title: string
  subtitle: string
  contents: WmContent[]
  locations: WmLocation[]
  pages: Record<string, WmPage>
  choices: Record<string, WmChoice>
  items: WmItem[]
  /** content id → 结局清单（按结算页编号排序） */
  endings: Record<string, WmEndingRow[]>
  ui: { keys: string[]; text: Record<WmLang, Record<string, string[]>> }
  cgHashes: Record<string, string>
  locales: Record<string, Record<WmLang, string[]>>
}

const LANG: Record<ContentLang, WmLang> = { zh: 'zh-CN', en: 'en', ko: 'ko', ja: 'ja' }

export const wmLang = (lang: ContentLang): WmLang => LANG[lang]

const plainKey = (key: string | null | undefined): string =>
  key ? key.slice(key.indexOf(':') + 1) : ''

/** 按内容语言取某个本地化 key 的行；缺失回退简中，再缺失回退 fallback。 */
export function wmLines(data: WmData, key: string | null | undefined, lang: ContentLang, fallback: string[] = []): string[] {
  const k = plainKey(key)
  const row = k ? data.locales[k] : undefined
  return row?.[LANG[lang]] || row?.['zh-CN'] || fallback
}

export function wmText(data: WmData, key: string | null | undefined, lang: ContentLang, fallback = ''): string {
  return wmLines(data, key, lang).join('\n') || fallback
}

/** 界面文案（Locale 表）：key 不带表名前缀，值是行数组；{0} 之类的占位符用 vars 替换 */
export function wmUi(data: WmData, key: string, lang: ContentLang, vars?: Record<string, string | number>): string {
  const row = data.ui.text[LANG[lang]]?.[key] || data.ui.text['zh-CN']?.[key] || []
  let s = row.join('\n')
  if (vars) {
    for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v))
  }
  return s
}

export function wmCgSrc(data: WmData, name: string | null | undefined, tier: 's' | 'm' | 'l' = 'm'): string | null {
  if (!name) return null
  const h = data.cgHashes[name]
  return h ? `/img/${tier}/${h}.webp` : null
}

export const wmUiPng = (name: string): string => `/whitememory_ui/${name}.png`

/* ---------------- 派生视图（喂给推进引擎 / 界面） ---------------- */

export type WmPageView = {
  id: number
  lines: string[]
  cg: string | null
  ending: boolean
  next: number | null
}

export type WmChoiceView = {
  id: number
  text: string
  locked: boolean
  lockText: string | null
  /** 锁定原因需要的是道具还是结局（决定红字前是否带道具图标） */
  lockIcon: string | null
  sfx: string | null
  dest: number | null
  /** 未满足的隐藏条件：整条显示成「?」 */
  hidden: boolean
  condition: WmCond | null
}

/** 某一套内容（正篇 / 番外篇）里的地点，按 no 排序 */
export function wmLocationsOf(data: WmData, content: number): WmLocation[] {
  return data.locations.filter((l) => l.content === content).sort((a, b) => a.no - b.no)
}

export function wmItemsOf(data: WmData, content: number): WmItem[] {
  return data.items.filter((i) => i.content === content).sort((a, b) => a.no - b.no)
}

/** 页面视图：按内容语言取正文行（缺失回退导出时的简中 lines） */
/** 正文里的富文本标签只有 <color=#xxxxxx>…</color> 一种；打字按去掉标签后的字数算 */
export function wmStrip(line: string): string {
  return line.replace(/<[^>]+>/g, '')
}

export type WmRichSeg = { text: string; color?: string }

/** 把一行带 <color> 标签的正文拆成着色片段（没标签就是单段） */
export function wmRich(line: string): WmRichSeg[] {
  const out: WmRichSeg[] = []
  const re = /<color=(#[0-9a-fA-F]{6})>([\s\S]*?)<\/color>|([\s\S]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(line))) {
    if (m[3] != null) out.push({ text: m[3] })
    else out.push({ text: m[2], color: m[1] })
  }
  return out
}

export function wmPageView(data: WmData, pageId: number, lang: ContentLang): WmPageView | null {
  const p = data.pages[String(pageId)]
  if (!p) return null
  return {
    id: p.id,
    lines: wmLines(data, p.key, lang, p.lines).map(wmStrip),
    cg: p.cg,
    ending: p.tailKind === 'ending',
    next: p.choices.length || p.tailKind === 'ending' ? null : p.next,
  }
}

export type WmProgress = {
  endings: number[]
  items: number[]
  chosen: number[]
  visited: number[]
}

/* ---------------- 档案馆版：网站实际游玩的规则 ---------------- */

/** 六张表里同一部剧情有两份：1001 是活动期版本（地点按时间开放、奖励次数有限），
 *  101001 是档案馆版本（地点按结局解锁、结局可无限收集）。两份正文与 CG 逐字相同，
 *  用户录的也是档案馆版，所以网站只做这一份。 */
export const WM_CONTENT = 101001

/** 真结局授予的纪念品（结局页 id → 道具 id）。
 *  LootItem 表只有 id / 图标 / 文案，没有任何「哪一页给」的字段；道具 1~7 靠页面
 *  grantItem 授予，8~14 在六张表里找不到来源。但草原的 4 个结局全部要先持有
 *  回忆胶囊 / 莉莉维丝花 / 军牌项链才进得去，所以它们一定拿得到；按道具描述、
 *  结局标题和剧情依赖链能一一对上（见 docs/whitememory.md），这是推断而不是表数据。 */
export const WM_MEMENTOS: Record<number, number> = {
  101001931: 10100109, // TRUE 1 埋在地下的回忆 → 回忆胶囊
  101001932: 10100108, // TRUE 2 复古连帽衫 → 卡式录音带
  101001933: 10100110, // TRUE 3 花无十日红 → 军用小刀
  101001934: 10100111, // TRUE 4 遮阳伞下的生活 → 遮阳伞
  101001935: 10100112, // TRUE 5 连害羞都让人怀念的友情 → 成人杂志
  101001936: 10100113, // TRUE 6 美丽的莉莉维丝 → 莉莉维丝花
  101001938: 10100114, // TRUE 8 驯服的缰绳 → 指挥官的军牌项链
}

export type WmGame = {
  content: number
  locations: WmLocation[]
  items: WmItem[]
  /** 按结算页编号排序的 21 个结局 */
  endings: WmEndingRow[]
  pages: Record<string, WmPage>
  choices: Record<string, WmChoice>
  /** 「哨所警戒」直接落到的结局页（NORMAL END 1「结束探索」） */
  quickEndPage: number
}

/** 取档案馆版那一套内容 */
export function wmArchive(data: WmData): WmGame {
  const content = WM_CONTENT
  const pages: Record<string, WmPage> = {}
  const choices: Record<string, WmChoice> = {}
  for (const [k, p] of Object.entries(data.pages)) if (p.content === content) pages[k] = p
  for (const [k, c] of Object.entries(data.choices)) if (c.content === content) choices[k] = c
  const manager = data.contents.find((c) => c.content === content)
  return {
    content,
    locations: wmLocationsOf(data, content),
    items: wmItemsOf(data, content),
    endings: data.endings[String(content)] ?? [],
    pages,
    choices,
    quickEndPage: manager?.quickEndPage ?? 0,
  }
}

/** 存档（localStorage）。endings / items / chosen / visited 跨周目保留——主菜单上就有
 *  「随身物品」入口，且郊外的结局要带着本区域更早一次探索拿到的相框才进得去。 */
export type WmSave = WmProgress & {
  /** 回忆 / 随身物品里各看过几条，用来点亮主菜单的 NEW 角标 */
  seenEndings: number
  seenItems: number
  /** 「中断」保存下来的探索进度，有了它开始按钮就变成「继续」 */
  run: { locationId: number; trace: { p: number; c: number | null }[] } | null
}

export const WM_EMPTY_SAVE: WmSave = {
  endings: [], items: [], chosen: [], visited: [], seenEndings: 0, seenItems: 0, run: null,
}

/** 地点卡上的百分比：这片区域到过的故事页 / 全部故事页（口径是自定的，原版没有对应字段） */
export function wmLocationProgress(game: WmGame, locationId: number, visited: number[]): { done: number; total: number; pct: number } {
  let total = 0
  let done = 0
  const seen = new Set(visited)
  for (const p of Object.values(game.pages)) {
    if (p.locationId !== locationId || p.tailKind === 'ending') continue
    total++
    if (seen.has(p.id)) done++
  }
  return { done, total, pct: total ? Math.floor((done / total) * 100) : 0 }
}

/** 结局页 id → 纪念品道具（没有则为 null） */
export function wmMementoOf(game: WmGame, endingPageId: number): WmItem | null {
  const id = WM_MEMENTOS[endingPageId]
  return id ? game.items.find((i) => i.id === id) ?? null : null
}

/** 抵达某页时拿到的道具 */
export function wmGrantOf(game: WmGame, pageId: number): WmItem | null {
  const id = game.pages[String(pageId)]?.grantItem
  return id ? game.items.find((i) => i.id === id) ?? null : null
}

/** 结局类型字标图的素材名（BAD ENDING / NORMAL ENDING / …；白稿，界面自己染色） */
export function wmEndingLabel(kind: WmEndingRow['kind']): string {
  return `ele_${kind}_ending`
}

export function wmEndingKindText(data: WmData, kind: WmEndingRow['kind'], lang: ContentLang): string {
  return wmUi(data, `event_text_adventure_ending_${kind}`, lang)
}

function condMet(c: WmCond | null, progress: WmProgress): boolean {
  if (!c) return true
  if (c.kind === 'item') return progress.items.includes(c.id)
  return progress.endings.includes(c.id)
}

/** 选项视图：条件判定 + 锁定提示文案（文案取 Locale 表，{0} = 结局名 / 道具名） */
export function wmChoicesOf(data: WmData, pageId: number, lang: ContentLang, progress: WmProgress): WmChoiceView[] {
  const p = data.pages[String(pageId)]
  if (!p) return []
  return p.choices.map((cid) => {
    const c = data.choices[String(cid)]
    const name = c?.condition ? wmText(data, c.condition.nameKey, lang, c.condition.name) : ''
    const met = condMet(c?.condition ?? null, progress)
    return {
      id: c.id,
      text: wmStrip(wmLines(data, c.key, lang, c.lines).join('')) || c.text,
      locked: !met,
      // 结局条件的原文是「播放{0}结局」，录像里不带引号（播放毫无意义的幻象结局）
      lockText: met || !c.condition
        ? null
        : wmUi(data, c.condition.kind === 'item' ? 'event_text_adventure_require_lootitem' : 'event_text_adventure_require_ending', lang, { 0: c.condition.kind === 'item' ? `「${name}」` : name }),
      lockIcon: !met && c.condition?.kind === 'item' ? c.condition.icon ?? null : null,
      sfx: c.sfx,
      dest: c.dest,
      hidden: !met && c.condHidden,
      chosenBefore: progress.chosen.includes(c.id),
      condition: c.condition,
    }
  })
}

export function wmLocationUnlocked(l: WmLocation, progress: WmProgress): boolean {
  return condMet(l.unlock, progress)
}

let cache: WmData | null = null

export async function loadWhiteMemoryData(): Promise<WmData> {
  if (cache) return cache
  const r = await fetch('/data/whitememory.json', { cache: 'no-cache' })
  if (!r.ok) throw new Error(`whitememory.json ${r.status}`)
  const loaded: WmData = await r.json()
  cache = loaded
  return loaded
}
